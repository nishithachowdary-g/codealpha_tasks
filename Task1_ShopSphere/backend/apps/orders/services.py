"""Transactional checkout, server-side pricing, stock locking, and order lifecycle services."""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError

from apps.cart.models import Cart, CartItem
from apps.cart.services import get_or_create_user_cart
from apps.catalog.models import ProductVariant

from .models import (
    Order,
    OrderItem,
    OrderStatus,
    OrderStatusHistory,
    PaymentProvider,
    PaymentStatus,
    PaymentTransaction,
    TransactionStatus,
)
from .payments import execute_confirmed_refund, initialize_payment_for_order
from .stock import restore_order_stock_once

FREE_SHIPPING_THRESHOLD = Decimal("250.00")
STANDARD_SHIPPING_COST = Decimal("18.00")
TAX_RATE = Decimal("0.08")
CENT = Decimal("0.01")


class InsufficientStockError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "One or more items no longer have sufficient stock."
    default_code = "INSUFFICIENT_STOCK"


def compute_order_totals(subtotal: Decimal) -> dict[str, Decimal]:
    """Compute shipping, tax, and grand total deterministically on the server."""
    clean_subtotal = subtotal.quantize(CENT, rounding=ROUND_HALF_UP)
    shipping_cost = (
        Decimal("0.00")
        if clean_subtotal == Decimal("0.00") or clean_subtotal >= FREE_SHIPPING_THRESHOLD
        else STANDARD_SHIPPING_COST
    )
    tax_amount = (clean_subtotal * TAX_RATE).quantize(CENT, rounding=ROUND_HALF_UP)
    total_amount = (clean_subtotal + shipping_cost + tax_amount).quantize(
        CENT, rounding=ROUND_HALF_UP
    )
    return {
        "subtotal": clean_subtotal,
        "shipping_cost": shipping_cost,
        "tax_amount": tax_amount,
        "total_amount": total_amount,
    }


def preview_checkout(*, user) -> dict:
    """Compute authoritative checkout pricing and validate stock without mutating inventory."""
    cart = get_or_create_user_cart(user)
    items = list(
        cart.items.select_related("variant", "variant__product", "variant__product__category")
        .prefetch_related("variant__product__images")
        .order_by("created_at")
    )
    if not items:
        raise ValidationError({"cart": "Your bag is empty."})

    subtotal = Decimal("0.00")
    line_items: list[dict] = []
    stock_errors: list[str] = []

    for item in items:
        variant = item.variant
        product = variant.product
        if not (variant.is_active and product.is_active and product.category.is_active):
            stock_errors.append(f"{product.name} ({variant.label}) is no longer available.")
        elif variant.stock_qty < item.quantity:
            stock_errors.append(
                f"Only {variant.stock_qty} unit(s) of {product.name} ({variant.label}) remain."
            )

        line_total = (variant.price * item.quantity).quantize(CENT, rounding=ROUND_HALF_UP)
        subtotal += line_total
        line_items.append(
            {
                "variant_id": str(variant.id),
                "product_name": product.name,
                "variant_label": variant.label,
                "sku": variant.sku,
                "unit_price": f"{variant.price:.2f}",
                "quantity": item.quantity,
                "line_total": f"{line_total:.2f}",
            }
        )

    if stock_errors:
        raise InsufficientStockError(detail=" ".join(stock_errors))

    totals = compute_order_totals(subtotal)
    return {
        "items": line_items,
        "subtotal": f"{totals['subtotal']:.2f}",
        "shipping_cost": f"{totals['shipping_cost']:.2f}",
        "tax_amount": f"{totals['tax_amount']:.2f}",
        "total_amount": f"{totals['total_amount']:.2f}",
        "free_shipping_threshold": f"{FREE_SHIPPING_THRESHOLD:.2f}",
        "currency": "USD",
    }


@transaction.atomic
def create_order_from_cart(
    *,
    user,
    shipping_data: dict,
    payment_provider: str = PaymentProvider.SANDBOX_SIMULATOR,
    idempotency_key: str | None = None,
) -> tuple[Order, bool]:
    """Create an order atomically from the user's cart with row-level stock locking."""
    clean_key = idempotency_key.strip()[:128] if idempotency_key else None

    # Lock the user's cart row to serialize concurrent duplicate checkout clicks by the same user
    cart, _ = Cart.objects.select_for_update().get_or_create(user=user)

    if clean_key:
        existing_order = (
            Order.objects.prefetch_related("items", "transactions", "status_history")
            .filter(user=user, idempotency_key=clean_key)
            .first()
        )
        if existing_order is not None:
            return existing_order, False

    cart_items = list(
        CartItem.objects.select_related("variant", "variant__product", "variant__product__category")
        .prefetch_related("variant__product__images")
        .filter(cart=cart)
        .order_by("variant_id")
    )
    if not cart_items:
        raise ValidationError({"cart": "Your shopping bag is empty."})

    # Lock all ProductVariant rows in deterministic primary-key order to avoid deadlocks
    variant_ids = sorted({item.variant_id for item in cart_items})
    locked_variants = {
        v.id: v
        for v in ProductVariant.objects.select_for_update()
        .select_related("product", "product__category")
        .filter(id__in=variant_ids)
        .order_by("id")
    }

    subtotal = Decimal("0.00")
    order_items_to_create: list[OrderItem] = []

    for cart_item in cart_items:
        variant = locked_variants.get(cart_item.variant_id)
        if variant is None or not (
            variant.is_active and variant.product.is_active and variant.product.category.is_active
        ):
            raise InsufficientStockError(
                detail=f"{cart_item.variant.product.name} is no longer available."
            )
        if variant.stock_qty < cart_item.quantity:
            raise InsufficientStockError(
                detail=(
                    f"Only {variant.stock_qty} unit(s) of {variant.product.name} "
                    f"({variant.label}) are available."
                )
            )

        variant.stock_qty -= cart_item.quantity
        variant.save(update_fields=["stock_qty", "updated_at"])

        line_total = (variant.price * cart_item.quantity).quantize(CENT, rounding=ROUND_HALF_UP)
        subtotal += line_total

        images = list(cart_item.variant.product.images.all())
        primary = next((img for img in images if img.is_primary), images[0] if images else None)
        image_snapshot = primary.image.url if (primary and primary.image) else ""

        order_items_to_create.append(
            OrderItem(
                variant=variant,
                product_name=variant.product.name,
                product_slug=variant.product.slug,
                variant_label=variant.label,
                sku=variant.sku,
                image_url_snapshot=image_snapshot,
                unit_price=variant.price,
                quantity=cart_item.quantity,
                line_total=line_total,
            )
        )

    totals = compute_order_totals(subtotal)
    order = Order.objects.create(
        user=user,
        status=OrderStatus.PENDING_PAYMENT,
        payment_status=PaymentStatus.PENDING,
        shipping_snapshot=shipping_data,
        subtotal=totals["subtotal"],
        shipping_cost=totals["shipping_cost"],
        tax_amount=totals["tax_amount"],
        total_amount=totals["total_amount"],
        currency="USD",
        idempotency_key=clean_key,
    )

    for oi in order_items_to_create:
        oi.order = order
    OrderItem.objects.bulk_create(order_items_to_create)

    OrderStatusHistory.objects.create(
        order=order,
        from_status="",
        to_status=OrderStatus.PENDING_PAYMENT,
        changed_by=user,
        note="Order created; awaiting payment confirmation.",
    )

    initialize_payment_for_order(
        order=order,
        provider=payment_provider,
        idempotency_key=clean_key,
    )

    cart.items.all().delete()
    return order, True


@transaction.atomic
def retry_order_payment(
    *,
    order: Order,
    user,
    payment_provider: str,
) -> tuple[Order, PaymentTransaction]:
    """Create a fresh payment attempt for an unpaid pending order without duplicating items."""
    locked_order = Order.objects.select_for_update().get(id=order.id)
    if locked_order.status != OrderStatus.PENDING_PAYMENT:
        raise ValidationError({"order": "Only pending-payment orders can retry payment."})
    if locked_order.payment_status == PaymentStatus.PAID:
        raise ValidationError({"order": "This order has already been paid."})

    PaymentTransaction.objects.filter(
        order=locked_order,
        status__in=[TransactionStatus.INITIATED, TransactionStatus.REQUIRES_ACTION],
    ).update(status=TransactionStatus.CANCELLED)

    tx = initialize_payment_for_order(
        order=locked_order,
        provider=payment_provider,
        idempotency_key=f"retry-{locked_order.transactions.count() + 1}",
    )
    locked_order.payment_status = PaymentStatus.PENDING
    locked_order.save(update_fields=["payment_status", "updated_at"])
    return locked_order, tx


@transaction.atomic
def cancel_order(*, order: Order, actor, reason: str = "") -> Order:
    """Cancel an eligible order, process gateway refund if paid, and restore stock once."""
    locked_order = Order.objects.select_for_update().get(id=order.id)
    if locked_order.status in {OrderStatus.SHIPPED, OrderStatus.DELIVERED}:
        raise ValidationError({"order": "Shipped or delivered orders cannot be cancelled."})
    if locked_order.status in {OrderStatus.CANCELLED, OrderStatus.REFUNDED}:
        return locked_order

    prev_status = locked_order.status
    note_suffix = ""
    if locked_order.payment_status == PaymentStatus.PAID:
        _, refund_outcome, refund_ref = execute_confirmed_refund(
            order=locked_order,
            reason=reason or "Order cancelled",
            restore_stock=True,
        )
        if refund_outcome == "succeeded":
            locked_order.payment_status = PaymentStatus.REFUNDED
            note_suffix = f" Refund confirmed ({refund_ref})."
        else:
            locked_order.payment_status = PaymentStatus.REFUND_PENDING
            note_suffix = f" Refund pending confirmation ({refund_ref})."

    restored_now = restore_order_stock_once(locked_order)
    locked_order.status = OrderStatus.CANCELLED
    locked_order.save(update_fields=["status", "payment_status", "updated_at"])

    PaymentTransaction.objects.filter(
        order=locked_order,
        status__in=[TransactionStatus.INITIATED, TransactionStatus.REQUIRES_ACTION],
    ).update(status=TransactionStatus.CANCELLED)

    stock_note = " Inventory restored." if restored_now else ""
    OrderStatusHistory.objects.create(
        order=locked_order,
        from_status=prev_status,
        to_status=OrderStatus.CANCELLED,
        changed_by=actor,
        note=(reason.strip() or f"Order cancelled.{stock_note}{note_suffix}")[:255],
    )
    return locked_order
