"""API views for checkout, orders, Stripe webhook, and sandbox payment confirmation."""

from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from drf_spectacular.utils import extend_schema
from rest_framework import generics, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.permissions import IsOwnerOrAdmin
from apps.common.throttles import CheckoutRateThrottle

from .models import Order
from .payments import handle_stripe_webhook, is_stripe_configured, process_sandbox_payment
from .serializers import (
    OrderCreateSerializer,
    OrderDetailSerializer,
    OrderListSerializer,
    RetryPaymentSerializer,
    SandboxPaymentConfirmSerializer,
)
from .services import (
    cancel_order,
    create_order_from_cart,
    preview_checkout,
    retry_order_payment,
)


class CheckoutPreviewView(APIView):
    """Compute server-side checkout summary and verify stock before order creation."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses={200: dict}, tags=["Checkout"])
    def post(self, request) -> Response:
        summary = preview_checkout(user=request.user)
        summary["payment_options"] = {
            "sandbox_simulator_enabled": bool(getattr(settings, "PAYMENT_SANDBOX_MODE", False)),
            "stripe_test_configured": is_stripe_configured(),
        }
        return Response(summary, status=status.HTTP_200_OK)


class OrderListCreateView(generics.ListCreateAPIView):
    """List user orders or atomically create a new order from the user's cart."""

    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        if self.request.method == "POST":
            return [CheckoutRateThrottle()]
        return super().get_throttles()

    def get_serializer_class(self):
        return OrderCreateSerializer if self.request.method == "POST" else OrderListSerializer

    def get_queryset(self):
        return (
            Order.objects.filter(user=self.request.user)
            .prefetch_related("items")
            .order_by("-created_at")
        )

    @extend_schema(
        request=OrderCreateSerializer, responses={201: OrderDetailSerializer}, tags=["Orders"]
    )
    def create(self, request, *args, **kwargs) -> Response:
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        idempotency_key = request.headers.get("Idempotency-Key")
        order, created = create_order_from_cart(
            user=request.user,
            shipping_data=serializer.validated_data["shipping_address"],
            payment_provider=serializer.validated_data["payment_provider"],
            idempotency_key=idempotency_key,
        )
        fresh = Order.objects.prefetch_related("items", "transactions", "status_history").get(
            id=order.id
        )
        return Response(
            OrderDetailSerializer(fresh).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class OrderDetailView(generics.RetrieveAPIView):
    """Retrieve full order snapshot, transactions, and status history."""

    serializer_class = OrderDetailSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrAdmin]
    lookup_field = "order_number"

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user).prefetch_related(
            "items", "transactions", "status_history"
        )


class OrderCancelView(APIView):
    """Cancel an eligible order and atomically restore inventory."""

    permission_classes = [IsAuthenticated, IsOwnerOrAdmin]

    @extend_schema(request=None, responses={200: OrderDetailSerializer}, tags=["Orders"])
    def post(self, request, order_number: str) -> Response:
        order = get_object_or_404(Order, order_number=order_number, user=request.user)
        self.check_object_permissions(request, order)
        updated = cancel_order(order=order, actor=request.user)
        fresh = Order.objects.prefetch_related("items", "transactions", "status_history").get(
            id=updated.id
        )
        return Response(OrderDetailSerializer(fresh).data, status=status.HTTP_200_OK)


class OrderRetryPaymentView(APIView):
    """Initiate a fresh payment attempt on an unpaid pending order."""

    permission_classes = [IsAuthenticated, IsOwnerOrAdmin]

    @extend_schema(
        request=RetryPaymentSerializer, responses={200: OrderDetailSerializer}, tags=["Orders"]
    )
    def post(self, request, order_number: str) -> Response:
        order = get_object_or_404(Order, order_number=order_number, user=request.user)
        self.check_object_permissions(request, order)
        serializer = RetryPaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        updated, _ = retry_order_payment(
            order=order,
            user=request.user,
            payment_provider=serializer.validated_data["payment_provider"],
        )
        fresh = Order.objects.prefetch_related("items", "transactions", "status_history").get(
            id=updated.id
        )
        return Response(OrderDetailSerializer(fresh).data, status=status.HTTP_200_OK)


class SandboxPaymentConfirmView(APIView):
    """Server-side sandbox payment confirmation endpoint (never trusts raw order status)."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        request=SandboxPaymentConfirmSerializer,
        responses={200: OrderDetailSerializer},
        tags=["Payments"],
    )
    def post(self, request) -> Response:
        serializer = SandboxPaymentConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order, _ = process_sandbox_payment(
            user=request.user,
            transaction_id=serializer.validated_data["transaction_id"],
            action=serializer.validated_data["action"],
        )
        fresh = Order.objects.prefetch_related("items", "transactions", "status_history").get(
            id=order.id
        )
        return Response(OrderDetailSerializer(fresh).data, status=status.HTTP_200_OK)


@method_decorator(csrf_exempt, name="dispatch")
class StripeWebhookView(APIView):
    """Verified Stripe test-mode webhook endpoint."""

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(request=None, responses={200: dict}, tags=["Payments"])
    def post(self, request) -> Response:
        sig_header = request.META.get("HTTP_STRIPE_SIGNATURE", "")
        result = handle_stripe_webhook(payload=request.body, sig_header=sig_header)
        return Response(result, status=status.HTTP_200_OK)
