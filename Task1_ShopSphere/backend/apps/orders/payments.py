"""Payment gateway adapters for Stripe Test Mode and the Sandbox Simulator."""

import logging
import uuid
from decimal import Decimal

import stripe
from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError

from .models import (
    Order,
    OrderStatus,
    OrderStatusHistory,
    PaymentProvider,
    PaymentStatus,
    PaymentTransaction,
    TransactionStatus,
)
from .stock import restore_order_stock_once

logger = logging.getLogger(__name__)


class PaymentConfigurationError(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "Payment provider is not configured."
    default_code = "PAYMENT_NOT_CONFIGURED"


class PaymentGatewayError(APIException):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_detail = "Payment gateway error occurred while processing the request."
    default_code = "PAYMENT_GATEWAY_ERROR"


def is_stripe_configured() -> bool:
    key = getattr(settings, "STRIPE_SECRET_KEY", "") or ""
    return bool(key and not key.endswith("replace_me") and key.startswith("sk_test_"))


def _is_webhook_configured() -> bool:
    secret = getattr(settings, "STRIPE_WEBHOOK_SECRET", "") or ""
    return bool(secret and not secret.endswith("replace_me") and secret.startswith("whsec_"))


def _stripe_resource_to_dict(resource) -> dict:
    """Convert a Stripe SDK resource object to a plain dictionary safely."""
    if isinstance(resource, dict):
        return resource
    if hasattr(resource, "to_dict"):
        return resource.to_dict()
    return dict(resource)


def initialize_payment_for_order(
    *,
    order: Order,
    provider: str,
    idempotency_key: str | None = None,
) -> PaymentTransaction:
    """Create a PaymentTransaction and external payment intent when applicable."""
    if provider == PaymentProvider.SANDBOX_SIMULATOR:
        if not getattr(settings, "PAYMENT_SANDBOX_MODE", False):
            raise PaymentConfigurationError("Sandbox payment simulator is disabled.")

        return PaymentTransaction.objects.create(
            order=order,
            provider=PaymentProvider.SANDBOX_SIMULATOR,
            provider_reference=f"sim_{uuid.uuid4().hex[:20]}",
            amount=order.total_amount,
            currency=order.currency,
            status=TransactionStatus.INITIATED,
            idempotency_key=idempotency_key or "",
            metadata={"mode": "sandbox_simulator"},
        )

    if provider == PaymentProvider.STRIPE_SANDBOX:
        raw_key = getattr(settings, "STRIPE_SECRET_KEY", "") or ""
        if raw_key.startswith("sk_live_"):
            raise PaymentConfigurationError(
                "Live Stripe keys are disabled. Configure Stripe test mode (sk_test_...)."
            )
        if not is_stripe_configured():
            raise PaymentConfigurationError(
                "Stripe test keys are not configured. Set STRIPE_SECRET_KEY in .env "
                "or use the Sandbox Payment Simulator."
            )

        stripe.api_key = settings.STRIPE_SECRET_KEY
        amount_cents = int((order.total_amount * Decimal("100")).to_integral_value())
        try:
            intent = stripe.PaymentIntent.create(
                amount=amount_cents,
                currency=order.currency.lower(),
                automatic_payment_methods={"enabled": True},
                metadata={
                    "order_id": str(order.id),
                    "order_number": order.order_number,
                },
                idempotency_key=f"shopsphere-{order.id}-{idempotency_key or 'init'}",
            )
        except stripe.InvalidRequestError as exc:
            logger.warning(
                "Stripe rejected PaymentIntent creation for order %s (%s).",
                order.order_number,
                type(exc).__name__,
            )
            raise ValidationError(
                {"payment": "Stripe could not initialize payment for this order."}
            ) from exc
        except stripe.StripeError as exc:
            logger.warning(
                "Stripe API error creating PaymentIntent for order %s (%s).",
                order.order_number,
                type(exc).__name__,
            )
            raise PaymentGatewayError(
                "Unable to reach the payment gateway to initialize payment. Please try again."
            ) from exc
        intent_data = _stripe_resource_to_dict(intent)
        return PaymentTransaction.objects.create(
            order=order,
            provider=PaymentProvider.STRIPE_SANDBOX,
            provider_reference=intent_data["id"],
            client_secret=intent_data.get("client_secret") or "",
            amount=order.total_amount,
            currency=order.currency,
            status=TransactionStatus.INITIATED,
            idempotency_key=idempotency_key or "",
            metadata={"livemode": bool(intent_data.get("livemode", False))},
        )

    raise ValidationError({"payment_provider": "Unsupported payment provider."})


def _mark_transaction_succeeded(
    tx: PaymentTransaction,
    *,
    actor=None,
    note: str,
) -> Order:
    """Idempotently transition a locked transaction and order to PAID."""
    order = Order.objects.select_for_update().get(id=tx.order_id)

    if tx.status == TransactionStatus.SUCCEEDED and order.payment_status == PaymentStatus.PAID:
        return order

    if order.status == OrderStatus.CANCELLED:
        raise ValidationError({"order": "Cannot mark a cancelled order as paid."})

    tx.status = TransactionStatus.SUCCEEDED
    tx.failure_reason = ""
    tx.save(update_fields=["status", "failure_reason", "updated_at"])

    prev_status = order.status
    order.payment_status = PaymentStatus.PAID
    if order.status == OrderStatus.PENDING_PAYMENT:
        order.status = OrderStatus.PAID
    order.save(update_fields=["payment_status", "status", "updated_at"])

    if prev_status != order.status:
        OrderStatusHistory.objects.create(
            order=order,
            from_status=prev_status,
            to_status=order.status,
            changed_by=actor,
            note=note,
        )
    return order


def _mark_transaction_failed(
    tx: PaymentTransaction,
    *,
    reason: str,
) -> Order:
    """Idempotently record payment failure while keeping order pending/retryable."""
    order = Order.objects.select_for_update().get(id=tx.order_id)
    if tx.status == TransactionStatus.SUCCEEDED:
        return order

    tx.status = TransactionStatus.FAILED
    tx.failure_reason = reason[:255]
    tx.save(update_fields=["status", "failure_reason", "updated_at"])

    if order.payment_status != PaymentStatus.PAID:
        order.payment_status = PaymentStatus.FAILED
        order.save(update_fields=["payment_status", "updated_at"])
    return order


@transaction.atomic
def process_sandbox_payment(
    *, user, transaction_id, action: str
) -> tuple[Order, PaymentTransaction]:
    """Process a server-verified sandbox simulator outcome."""
    if not getattr(settings, "PAYMENT_SANDBOX_MODE", False):
        raise PaymentConfigurationError("Sandbox payment simulator is disabled.")

    tx = get_object_or_404(
        PaymentTransaction.objects.select_for_update().select_related("order"),
        id=transaction_id,
        order__user=user,
        provider=PaymentProvider.SANDBOX_SIMULATOR,
    )

    if action == "succeed":
        if tx.status == TransactionStatus.FAILED:
            raise ValidationError(
                {"action": "Failed transactions cannot be confirmed. Retry payment first."}
            )
        order = _mark_transaction_succeeded(
            tx,
            actor=user,
            note="Payment confirmed via Sandbox Payment Simulator.",
        )
        tx.refresh_from_db()
        return order, tx

    if action == "require_action":
        if tx.status == TransactionStatus.INITIATED:
            tx.status = TransactionStatus.REQUIRES_ACTION
            tx.save(update_fields=["status", "updated_at"])
        return tx.order, tx

    if action == "fail":
        order = _mark_transaction_failed(
            tx,
            reason="Simulated card decline in sandbox test mode.",
        )
        tx.refresh_from_db()
        return order, tx

    raise ValidationError({"action": "Action must be 'succeed', 'fail', or 'require_action'."})


@transaction.atomic
def handle_stripe_webhook(*, payload: bytes, sig_header: str) -> dict:
    """Verify Stripe webhook HMAC signature and apply idempotent order state changes."""
    if not _is_webhook_configured():
        raise PaymentConfigurationError("Stripe webhook secret is not configured.")
    if not sig_header:
        raise ValidationError({"signature": "Missing Stripe-Signature header."})

    try:
        event = stripe.Webhook.construct_event(
            payload=payload,
            sig_header=sig_header,
            secret=settings.STRIPE_WEBHOOK_SECRET,
        )
    except (ValueError, stripe.SignatureVerificationError) as exc:
        raise ValidationError(
            {"signature": "Invalid Stripe webhook payload or signature."}
        ) from exc

    event_dict = _stripe_resource_to_dict(event)
    event_type = event_dict.get("type", "")
    data_object = event_dict.get("data", {}).get("object", {})
    lookup_intent_id = data_object.get("payment_intent") or data_object.get("id")
    if not lookup_intent_id:
        return {"received": True, "processed": False}

    tx = PaymentTransaction.objects.filter(
        provider=PaymentProvider.STRIPE_SANDBOX,
        provider_reference=lookup_intent_id,
    ).first()
    if tx is None:
        return {"received": True, "processed": False}

    # Lock Order before PaymentTransaction to match cancel_order / refund_order_by_admin
    # and prevent lock-order deadlocks under concurrent webhook delivery.
    Order.objects.select_for_update().get(id=tx.order_id)
    tx = PaymentTransaction.objects.select_for_update().get(id=tx.id)

    if event_type == "payment_intent.succeeded":
        _mark_transaction_succeeded(
            tx,
            note=f"Stripe webhook verified ({event_dict.get('id', 'evt')}).",
        )
        return {"received": True, "processed": True, "status": "PAID"}

    if event_type == "payment_intent.payment_failed":
        last_error = data_object.get("last_payment_error") or {}
        reason = last_error.get("message") or "Stripe payment attempt failed."
        _mark_transaction_failed(tx, reason=reason)
        return {"received": True, "processed": True, "status": "FAILED"}

    if event_type in {"charge.refunded", "refund.updated"}:
        refund_id = ""
        refund_succeeded = False
        if event_type == "charge.refunded":
            refunds_list = (data_object.get("refunds") or {}).get("data") or []
            latest_refund = refunds_list[0] if refunds_list else {}
            refund_id = latest_refund.get("id") or data_object.get("id") or ""
            refund_succeeded = bool(
                data_object.get("refunded") or (data_object.get("amount_refunded") or 0) > 0
            )
        else:
            refund_id = data_object.get("id") or ""
            refund_succeeded = data_object.get("status") == "succeeded"

        if refund_succeeded:
            should_restore_stock = bool((tx.metadata or {}).get("restore_stock_on_refund", True))
            _apply_confirmed_refund(
                tx=tx,
                refund_reference=refund_id,
                note=f"Stripe webhook refund verified ({event_dict.get('id', 'evt')}).",
                restore_stock=should_restore_stock,
            )
            return {"received": True, "processed": True, "status": "REFUNDED"}

    return {"received": True, "processed": False}


def _apply_confirmed_refund(
    *,
    tx: PaymentTransaction,
    refund_reference: str,
    actor=None,
    note: str,
    restore_stock: bool = True,
) -> Order:
    """Idempotently mark transaction/order refunded and restore stock at most once."""
    order = Order.objects.select_for_update().get(id=tx.order_id)
    now = timezone.now()

    if tx.status != TransactionStatus.REFUNDED:
        tx.status = TransactionStatus.REFUNDED
    if refund_reference and not tx.refund_reference:
        tx.refund_reference = refund_reference[:128]
    if tx.refunded_at is None:
        tx.refunded_at = now
    tx.save(update_fields=["status", "refund_reference", "refunded_at", "updated_at"])

    prev_status = order.status
    order.payment_status = PaymentStatus.REFUNDED
    if order.status != OrderStatus.CANCELLED:
        order.status = OrderStatus.REFUNDED
    order.save(update_fields=["payment_status", "status", "updated_at"])

    if restore_stock:
        restore_order_stock_once(order)

    if prev_status != order.status:
        OrderStatusHistory.objects.create(
            order=order,
            from_status=prev_status,
            to_status=order.status,
            changed_by=actor,
            note=note[:255],
        )
    return order


def execute_confirmed_refund(
    *,
    order: Order,
    reason: str = "",
    restore_stock: bool | None = None,
) -> tuple[PaymentTransaction, str, str]:
    """Execute or validate a payment-gateway refund before allowing REFUNDED state.

    Returns `(transaction, outcome, refund_reference)` where outcome is `"succeeded"` or
    `"pending"`. Raises on unconfigured Stripe keys, disabled sandbox refunds, or unpaid orders.
    """
    if order.payment_status == PaymentStatus.REFUNDED:
        refunded_tx = (
            order.transactions.filter(status=TransactionStatus.REFUNDED).first()
            or order.transactions.filter(status=TransactionStatus.SUCCEEDED).first()
        )
        if refunded_tx is not None and refunded_tx.refund_reference:
            return refunded_tx, "succeeded", refunded_tx.refund_reference

    tx = (
        PaymentTransaction.objects.select_for_update()
        .filter(order=order, status__in=[TransactionStatus.SUCCEEDED, TransactionStatus.REFUNDED])
        .order_by("-created_at")
        .first()
    )
    if tx is None:
        raise ValidationError(
            {"payment": "Cannot refund an order without a confirmed succeeded payment transaction."}
        )

    updated_metadata = dict(tx.metadata or {})
    if restore_stock is not None:
        updated_metadata["restore_stock_on_refund"] = bool(restore_stock)

    if tx.provider == PaymentProvider.SANDBOX_SIMULATOR:
        if not getattr(settings, "PAYMENT_SANDBOX_MODE", False):
            raise PaymentConfigurationError(
                "Sandbox payment simulator refunds are disabled in production."
            )
        refund_ref = tx.refund_reference or f"re_sim_{uuid.uuid4().hex[:18]}"
        tx.status = TransactionStatus.REFUNDED
        tx.refund_reference = refund_ref
        if tx.refunded_at is None:
            tx.refunded_at = timezone.now()
        updated_metadata["refund_reason"] = reason[:120]
        tx.metadata = updated_metadata
        tx.save(
            update_fields=["status", "refund_reference", "refunded_at", "metadata", "updated_at"]
        )
        return tx, "succeeded", refund_ref

    if tx.provider == PaymentProvider.STRIPE_SANDBOX:
        raw_key = getattr(settings, "STRIPE_SECRET_KEY", "") or ""
        if raw_key.startswith("sk_live_"):
            raise PaymentConfigurationError(
                "Live Stripe keys are disabled. Configure Stripe test mode (sk_test_...)."
            )
        if not is_stripe_configured():
            raise PaymentConfigurationError(
                "Stripe test keys are not configured to process refunds for Stripe orders."
            )

        stripe.api_key = settings.STRIPE_SECRET_KEY
        try:
            refund = stripe.Refund.create(
                payment_intent=tx.provider_reference,
                reason="requested_by_customer",
                metadata={"order_id": str(order.id), "order_number": order.order_number},
                idempotency_key=f"shopsphere-refund-{order.id}-{tx.id}",
            )
        except stripe.InvalidRequestError as exc:
            logger.warning(
                "Stripe rejected refund request for order %s (%s).",
                order.order_number,
                type(exc).__name__,
            )
            raise ValidationError(
                {
                    "payment": (
                        "Stripe rejected the refund request. "
                        "Verify the payment state before retrying."
                    )
                }
            ) from exc
        except stripe.StripeError as exc:
            logger.warning(
                "Stripe API error during refund for order %s (%s).",
                order.order_number,
                type(exc).__name__,
            )
            raise PaymentGatewayError(
                "Payment gateway error while processing the refund. "
                "No changes were saved; please try again."
            ) from exc

        refund_data = _stripe_resource_to_dict(refund)
        refund_id = refund_data.get("id") or ""
        refund_status = refund_data.get("status") or "pending"
        if refund_status == "failed" or refund_status == "canceled":
            raise ValidationError(
                {"payment": "Stripe declined the refund request. No changes were saved."}
            )
        tx.refund_reference = refund_id
        tx.metadata = updated_metadata
        if refund_status == "succeeded":
            tx.status = TransactionStatus.REFUNDED
            if tx.refunded_at is None:
                tx.refunded_at = timezone.now()
            tx.save(
                update_fields=[
                    "status",
                    "refund_reference",
                    "refunded_at",
                    "metadata",
                    "updated_at",
                ]
            )
            return tx, "succeeded", refund_id

        tx.save(update_fields=["refund_reference", "metadata", "updated_at"])
        return tx, "pending", refund_id

    raise ValidationError({"payment": "Unsupported payment provider for refund."})
