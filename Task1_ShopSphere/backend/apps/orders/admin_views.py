"""Admin order inspection and status transition endpoints."""

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils.dateparse import parse_date
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.common.permissions import IsAdminRole
from apps.common.services import record_audit_log

from .models import (
    Order,
    OrderStatus,
    OrderStatusHistory,
    PaymentStatus,
    PaymentTransaction,
    TransactionStatus,
)
from .payments import execute_confirmed_refund
from .serializers import OrderDetailSerializer, OrderListSerializer
from .stock import restore_order_stock_once

ALLOWED_ADMIN_TRANSITIONS: dict[str, set[str]] = {
    OrderStatus.PENDING_PAYMENT: {OrderStatus.CANCELLED},
    OrderStatus.PAID: {
        OrderStatus.PROCESSING,
        OrderStatus.SHIPPED,
        OrderStatus.CANCELLED,
    },
    OrderStatus.PROCESSING: {
        OrderStatus.SHIPPED,
        OrderStatus.CANCELLED,
    },
    OrderStatus.SHIPPED: {OrderStatus.DELIVERED},
    OrderStatus.DELIVERED: set(),
    OrderStatus.CANCELLED: set(),
    OrderStatus.REFUNDED: set(),
}


class AdminOrderListSerializer(OrderListSerializer):
    customer_email = serializers.EmailField(source="user.email", read_only=True)
    customer_name = serializers.CharField(source="user.full_name", read_only=True)

    class Meta(OrderListSerializer.Meta):
        fields = OrderListSerializer.Meta.fields + ["customer_email", "customer_name"]


class AdminPaymentTransactionSerializer(serializers.ModelSerializer):
    """Admin view of payment attempts without buyer client_secret credentials."""

    class Meta:
        model = PaymentTransaction
        fields = [
            "id",
            "provider",
            "provider_reference",
            "amount",
            "currency",
            "status",
            "failure_reason",
            "refund_reference",
            "refunded_at",
            "created_at",
        ]
        read_only_fields = fields


class AdminOrderDetailSerializer(OrderDetailSerializer):
    customer_email = serializers.EmailField(source="user.email", read_only=True)
    customer_name = serializers.CharField(source="user.full_name", read_only=True)
    transactions = AdminPaymentTransactionSerializer(many=True, read_only=True)
    allowed_transitions = serializers.SerializerMethodField()

    class Meta(OrderDetailSerializer.Meta):
        fields = OrderDetailSerializer.Meta.fields + [
            "customer_email",
            "customer_name",
            "allowed_transitions",
        ]

    def get_allowed_transitions(self, obj: Order) -> list[str]:
        return sorted(ALLOWED_ADMIN_TRANSITIONS.get(obj.status, set()))


class AdminOrderStatusUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=OrderStatus.choices)
    note = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class AdminOrderRefundSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    restore_stock = serializers.BooleanField(default=True)


@transaction.atomic
def transition_order_status_by_admin(
    *, order: Order, actor, next_status: str, note: str = ""
) -> Order:
    """Validate and execute an admin-initiated order status transition."""
    locked = Order.objects.select_for_update().get(id=order.id)
    if next_status == locked.status:
        return locked

    if next_status == OrderStatus.REFUNDED:
        raise ValidationError(
            {
                "status": (
                    "Orders cannot be marked REFUNDED directly without payment gateway "
                    "confirmation. Use the verified refund endpoint or Stripe webhook."
                )
            }
        )

    allowed = ALLOWED_ADMIN_TRANSITIONS.get(locked.status, set())
    if next_status not in allowed:
        raise ValidationError(
            {
                "status": (
                    f"Cannot transition order from {locked.status} to {next_status}. "
                    f"Allowed: {sorted(allowed) or 'none'}."
                )
            }
        )

    prev_status = locked.status
    if next_status == OrderStatus.CANCELLED and prev_status != OrderStatus.CANCELLED:
        if locked.payment_status == PaymentStatus.PAID:
            _, refund_outcome, _ = execute_confirmed_refund(
                order=locked,
                reason=note.strip() or "Admin order cancellation",
                restore_stock=True,
            )
            locked.payment_status = (
                PaymentStatus.REFUNDED
                if refund_outcome == "succeeded"
                else PaymentStatus.REFUND_PENDING
            )

        restore_order_stock_once(locked)

        PaymentTransaction.objects.filter(
            order=locked,
            status__in=[TransactionStatus.INITIATED, TransactionStatus.REQUIRES_ACTION],
        ).update(status=TransactionStatus.CANCELLED)

    locked.status = next_status
    locked.save(update_fields=["status", "payment_status", "updated_at"])

    OrderStatusHistory.objects.create(
        order=locked,
        from_status=prev_status,
        to_status=next_status,
        changed_by=actor,
        note=note.strip() or f"Status updated from {prev_status} to {next_status} by admin.",
    )
    record_audit_log(
        actor=actor,
        action="ORDER_STATUS_UPDATED",
        target_type="Order",
        target_id=locked.order_number,
        summary=f"Order {locked.order_number}: {prev_status} -> {next_status}",
        metadata={"from_status": prev_status, "to_status": next_status, "note": note.strip()},
    )
    return locked


@transaction.atomic
def refund_order_by_admin(
    *, order: Order, actor, note: str = "", restore_stock: bool = True
) -> Order:
    """Issue a gateway-verified refund for a paid order with single-execution stock restoration."""
    locked = Order.objects.select_for_update().get(id=order.id)
    if locked.payment_status == PaymentStatus.REFUNDED and locked.status in {
        OrderStatus.REFUNDED,
        OrderStatus.CANCELLED,
    }:
        return locked

    if locked.payment_status not in {PaymentStatus.PAID, PaymentStatus.REFUND_PENDING}:
        raise ValidationError(
            {"payment": "Only orders with confirmed payment can be refunded."}
        )
    if locked.status not in {
        OrderStatus.PAID,
        OrderStatus.PROCESSING,
        OrderStatus.DELIVERED,
        OrderStatus.CANCELLED,
    }:
        raise ValidationError({"status": f"Order in status {locked.status} cannot be refunded."})

    _, refund_outcome, refund_ref = execute_confirmed_refund(
        order=locked,
        reason=note.strip() or "Admin verified refund",
        restore_stock=restore_stock,
    )
    prev_status = locked.status
    if refund_outcome == "succeeded":
        locked.payment_status = PaymentStatus.REFUNDED
        if locked.status != OrderStatus.CANCELLED:
            locked.status = OrderStatus.REFUNDED
    else:
        locked.payment_status = PaymentStatus.REFUND_PENDING

    locked.save(update_fields=["status", "payment_status", "updated_at"])

    restored_now = False
    if restore_stock:
        restored_now = restore_order_stock_once(locked)

    OrderStatusHistory.objects.create(
        order=locked,
        from_status=prev_status,
        to_status=locked.status,
        changed_by=actor,
        note=(
            note.strip()
            or f"Verified refund ({refund_outcome}, ref: {refund_ref or 'pending'})."
        )[:255],
    )
    record_audit_log(
        actor=actor,
        action="ORDER_REFUNDED",
        target_type="Order",
        target_id=locked.order_number,
        summary=f"Order {locked.order_number} refund {refund_outcome} ({refund_ref})",
        metadata={
            "refund_outcome": refund_outcome,
            "refund_reference": refund_ref,
            "stock_restored_now": restored_now,
            "note": note.strip(),
        },
    )
    return locked


class AdminOrderViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    """Admin endpoints for inspecting orders and advancing fulfillment status."""

    permission_classes = [IsAdminRole]
    lookup_field = "order_number"

    def get_serializer_class(self):
        return AdminOrderDetailSerializer if self.action == "retrieve" else AdminOrderListSerializer

    def get_queryset(self):
        qs = (
            Order.objects.select_related("user")
            .prefetch_related("items", "transactions", "status_history")
            .order_by("-created_at")
        )

        status_filter = (self.request.query_params.get("status") or "").strip().upper()
        if status_filter:
            qs = qs.filter(status=status_filter)

        payment_filter = (self.request.query_params.get("payment_status") or "").strip().upper()
        if payment_filter:
            qs = qs.filter(payment_status=payment_filter)

        search = (self.request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(order_number__icontains=search)
                | Q(user__email__icontains=search)
                | Q(user__first_name__icontains=search)
                | Q(user__last_name__icontains=search)
            )

        start_raw = self.request.query_params.get("start_date")
        end_raw = self.request.query_params.get("end_date")
        if start_raw:
            parsed_start = parse_date(start_raw)
            if parsed_start:
                qs = qs.filter(created_at__date__gte=parsed_start)
        if end_raw:
            parsed_end = parse_date(end_raw)
            if parsed_end:
                qs = qs.filter(created_at__date__lte=parsed_end)

        return qs

    @extend_schema(
        request=AdminOrderStatusUpdateSerializer,
        responses={200: AdminOrderDetailSerializer},
        tags=["Admin Orders"],
    )
    @action(detail=True, methods=["patch"], url_path="status")
    def update_status(self, request, order_number=None) -> Response:
        order = get_object_or_404(Order, order_number=order_number)
        serializer = AdminOrderStatusUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        updated = transition_order_status_by_admin(
            order=order,
            actor=request.user,
            next_status=serializer.validated_data["status"],
            note=serializer.validated_data.get("note", ""),
        )
        fresh = (
            Order.objects.select_related("user")
            .prefetch_related("items", "transactions", "status_history")
            .get(id=updated.id)
        )
        return Response(AdminOrderDetailSerializer(fresh).data, status=status.HTTP_200_OK)

    @extend_schema(
        request=AdminOrderRefundSerializer,
        responses={200: AdminOrderDetailSerializer},
        tags=["Admin Orders"],
    )
    @action(detail=True, methods=["post"], url_path="refund")
    def refund(self, request, order_number=None) -> Response:
        order = get_object_or_404(Order, order_number=order_number)
        serializer = AdminOrderRefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        updated = refund_order_by_admin(
            order=order,
            actor=request.user,
            note=serializer.validated_data.get("note", ""),
            restore_stock=serializer.validated_data.get("restore_stock", True),
        )
        fresh = (
            Order.objects.select_related("user")
            .prefetch_related("items", "transactions", "status_history")
            .get(id=updated.id)
        )
        return Response(AdminOrderDetailSerializer(fresh).data, status=status.HTTP_200_OK)
