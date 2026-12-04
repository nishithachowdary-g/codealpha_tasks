"""Admin customer management views."""

from decimal import Decimal

from django.db.models import Count, DecimalField, Q, Sum
from django.db.models.functions import Coalesce
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, viewsets
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.accounts.models import User
from apps.common.permissions import IsAdminRole
from apps.common.services import record_audit_log
from apps.orders.models import PaymentStatus


class AdminUserSerializer(serializers.ModelSerializer):
    """Admin-facing customer summary with order count and paid spend."""

    full_name = serializers.CharField(read_only=True)
    order_count = serializers.IntegerField(read_only=True)
    total_spent = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "full_name",
            "phone",
            "role",
            "is_active",
            "is_staff",
            "order_count",
            "total_spent",
            "last_login",
            "created_at",
        ]
        read_only_fields = fields


class AdminUserUpdateSerializer(serializers.ModelSerializer):
    """Restricted serializer allowing only safe account status toggling."""

    class Meta:
        model = User
        fields = ["is_active"]


class AdminUserViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Admin endpoints to inspect customers and activate/suspend accounts."""

    permission_classes = [IsAdminRole]
    http_method_names = ["get", "patch", "head", "options"]

    def get_serializer_class(self):
        return (
            AdminUserUpdateSerializer
            if self.action in {"partial_update", "update"}
            else AdminUserSerializer
        )

    def get_queryset(self):
        qs = User.objects.annotate(
            order_count=Count("orders", distinct=True),
            total_spent=Coalesce(
                Sum("orders__total_amount", filter=Q(orders__payment_status=PaymentStatus.PAID)),
                Decimal("0.00"),
                output_field=DecimalField(max_digits=12, decimal_places=2),
            ),
        ).order_by("-created_at")

        search = (self.request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(email__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
            )

        role = (self.request.query_params.get("role") or "").strip().upper()
        if role in {"CUSTOMER", "ADMIN"}:
            qs = qs.filter(role=role)

        is_active = self.request.query_params.get("is_active")
        if is_active in {"true", "false"}:
            qs = qs.filter(is_active=(is_active == "true"))

        return qs

    @extend_schema(
        request=AdminUserUpdateSerializer,
        responses={200: AdminUserSerializer},
        tags=["Admin Users"],
    )
    def partial_update(self, request, *args, **kwargs):
        target = self.get_object()
        serializer = AdminUserUpdateSerializer(target, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        next_active = serializer.validated_data.get("is_active", target.is_active)
        if target.id == request.user.id and not next_active:
            raise ValidationError({"is_active": "You cannot deactivate your own admin account."})
        if target.is_superuser and not next_active:
            raise PermissionDenied("Superuser accounts cannot be deactivated via the API.")

        if next_active != target.is_active:
            target.is_active = next_active
            target.save(update_fields=["is_active", "updated_at"])
            record_audit_log(
                actor=request.user,
                action="USER_STATUS_UPDATED",
                target_type="User",
                target_id=target.id,
                summary=f"Set user {target.email} is_active={target.is_active}",
                metadata={"is_active": target.is_active},
            )

        refreshed = self.get_queryset().get(id=target.id)
        return self.get_serializer_response(refreshed)

    def get_serializer_response(self, instance):
        from rest_framework.response import Response

        return Response(AdminUserSerializer(instance).data)
