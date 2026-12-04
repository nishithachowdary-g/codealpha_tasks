"""Serializers for checkout, orders, payment transactions, and status history."""

from rest_framework import serializers

from .models import (
    Order,
    OrderItem,
    OrderStatus,
    OrderStatusHistory,
    PaymentProvider,
    PaymentTransaction,
    TransactionStatus,
)


class ShippingAddressInputSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=120)
    phone = serializers.CharField(max_length=30)
    line1 = serializers.CharField(max_length=200)
    line2 = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=100)
    state = serializers.CharField(max_length=100)
    postal_code = serializers.CharField(max_length=20)
    country = serializers.CharField(max_length=2, default="US")

    def validate_country(self, value: str) -> str:
        cleaned = value.strip().upper()
        if len(cleaned) != 2 or not cleaned.isalpha():
            raise serializers.ValidationError("Country must be a 2-letter ISO code.")
        return cleaned


class OrderCreateSerializer(serializers.Serializer):
    shipping_address = ShippingAddressInputSerializer()
    payment_provider = serializers.ChoiceField(
        choices=PaymentProvider.choices,
        default=PaymentProvider.SANDBOX_SIMULATOR,
    )


class RetryPaymentSerializer(serializers.Serializer):
    payment_provider = serializers.ChoiceField(
        choices=PaymentProvider.choices,
        default=PaymentProvider.SANDBOX_SIMULATOR,
    )


class SandboxPaymentConfirmSerializer(serializers.Serializer):
    transaction_id = serializers.UUIDField()
    action = serializers.ChoiceField(choices=["succeed", "fail", "require_action"])


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = [
            "id",
            "product_name",
            "product_slug",
            "variant_label",
            "sku",
            "image_url_snapshot",
            "unit_price",
            "quantity",
            "line_total",
        ]
        read_only_fields = fields


class PaymentTransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = PaymentTransaction
        fields = [
            "id",
            "provider",
            "provider_reference",
            "client_secret",
            "amount",
            "currency",
            "status",
            "failure_reason",
            "refund_reference",
            "refunded_at",
            "created_at",
        ]
        read_only_fields = fields

    def to_representation(self, instance: PaymentTransaction) -> dict:
        data = super().to_representation(instance)
        # Only expose client_secret while the order awaits initial client-side confirmation.
        if (
            instance.status != TransactionStatus.INITIATED
            or instance.order.status != OrderStatus.PENDING_PAYMENT
        ):
            data["client_secret"] = ""
        return data


class OrderStatusHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderStatusHistory
        fields = ["id", "from_status", "to_status", "note", "created_at"]
        read_only_fields = fields


class OrderListSerializer(serializers.ModelSerializer):
    item_count = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id",
            "order_number",
            "status",
            "payment_status",
            "subtotal",
            "shipping_cost",
            "tax_amount",
            "total_amount",
            "currency",
            "stock_restored",
            "item_count",
            "created_at",
        ]
        read_only_fields = fields

    def get_item_count(self, obj: Order) -> int:
        return sum(item.quantity for item in obj.items.all())


class OrderDetailSerializer(OrderListSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    transactions = PaymentTransactionSerializer(many=True, read_only=True)
    status_history = OrderStatusHistorySerializer(many=True, read_only=True)

    class Meta(OrderListSerializer.Meta):
        fields = OrderListSerializer.Meta.fields + [
            "shipping_snapshot",
            "items",
            "transactions",
            "status_history",
            "updated_at",
        ]
