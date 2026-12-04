"""Admin dashboard analytics and audit log endpoints."""

from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, Q, Sum
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User, UserRole
from apps.catalog.models import Category, Product, ProductVariant
from apps.common.models import AdminAuditLog
from apps.common.permissions import IsAdminRole
from apps.orders.models import Order, OrderStatus, PaymentStatus

LOW_STOCK_THRESHOLD = 5


class AdminAuditLogSerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)

    class Meta:
        model = AdminAuditLog
        fields = [
            "id",
            "actor_email",
            "action",
            "target_type",
            "target_id",
            "summary",
            "metadata",
            "created_at",
        ]
        read_only_fields = fields


class AdminDashboardStatsView(APIView):
    """Aggregate sales, order, customer, and inventory health metrics."""

    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict}, tags=["Admin Analytics"])
    def get(self, request) -> Response:
        today = timezone.now().date()
        start_param = request.query_params.get("start_date")
        end_param = request.query_params.get("end_date")

        if start_param or end_param:
            start_date = parse_date(start_param) if start_param else today - timedelta(days=29)
            end_date = parse_date(end_param) if end_param else today
            if start_date is None or end_date is None:
                raise ValidationError({"date": "Dates must follow YYYY-MM-DD format."})
            if start_date > end_date:
                raise ValidationError({"date": "start_date cannot be after end_date."})
            if (end_date - start_date).days > 365:
                raise ValidationError({"date": "Date range cannot exceed 366 days."})
        else:
            raw_days = request.query_params.get("days", "30")
            try:
                days = int(raw_days)
            except ValueError as exc:
                raise ValidationError({"days": "days must be an integer."}) from exc
            if days < 1 or days > 365:
                raise ValidationError({"days": "days must be between 1 and 365."})
            end_date = today
            start_date = today - timedelta(days=days - 1)

        paid_orders_qs = Order.objects.filter(
            payment_status=PaymentStatus.PAID,
        ).exclude(status__in=[OrderStatus.CANCELLED, OrderStatus.REFUNDED])

        all_time_revenue = paid_orders_qs.aggregate(
            total=Coalesce(
                Sum("total_amount"),
                Decimal("0.00"),
                output_field=DecimalField(max_digits=12, decimal_places=2),
            )
        )["total"]
        paid_order_count = paid_orders_qs.count()
        total_orders = Order.objects.count()
        pending_orders = Order.objects.filter(status=OrderStatus.PENDING_PAYMENT).count()
        avg_order_value = (
            (all_time_revenue / paid_order_count).quantize(Decimal("0.01"))
            if paid_order_count > 0
            else Decimal("0.00")
        )

        period_orders_qs = Order.objects.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date,
        )
        period_paid_qs = paid_orders_qs.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date,
        )
        period_revenue = period_paid_qs.aggregate(
            total=Coalesce(
                Sum("total_amount"),
                Decimal("0.00"),
                output_field=DecimalField(max_digits=12, decimal_places=2),
            )
        )["total"]

        daily_agg = (
            period_orders_qs.annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(
                orders=Count("id"),
                revenue=Coalesce(
                    Sum(
                        "total_amount",
                        filter=Q(payment_status=PaymentStatus.PAID)
                        & ~Q(status__in=[OrderStatus.CANCELLED, OrderStatus.REFUNDED]),
                    ),
                    Decimal("0.00"),
                    output_field=DecimalField(max_digits=12, decimal_places=2),
                ),
            )
            .order_by("day")
        )
        by_day = {row["day"]: row for row in daily_agg}

        revenue_series = []
        cursor = start_date
        while cursor <= end_date:
            row = by_day.get(cursor)
            revenue_series.append(
                {
                    "date": cursor.isoformat(),
                    "orders": row["orders"] if row else 0,
                    "revenue": f"{(row['revenue'] if row else Decimal('0.00')):.2f}",
                }
            )
            cursor += timedelta(days=1)

        status_breakdown = list(
            period_orders_qs.values("status").annotate(count=Count("id")).order_by("status")
        )

        active_variants = ProductVariant.objects.select_related("product").filter(
            is_active=True,
            product__is_active=True,
        )
        low_stock_count = active_variants.filter(
            stock_qty__gte=1, stock_qty__lte=LOW_STOCK_THRESHOLD
        ).count()
        out_of_stock_count = active_variants.filter(stock_qty=0).count()

        low_stock_alerts = [
            {
                "variant_id": str(v.id),
                "product_id": str(v.product_id),
                "product_name": v.product.name,
                "product_slug": v.product.slug,
                "variant_label": v.label,
                "sku": v.sku,
                "stock_qty": v.stock_qty,
                "price": f"{v.price:.2f}",
            }
            for v in active_variants.filter(stock_qty__lte=LOW_STOCK_THRESHOLD).order_by(
                "stock_qty", "product__name"
            )[:15]
        ]

        return Response(
            {
                "date_range": {
                    "start_date": start_date.isoformat(),
                    "end_date": end_date.isoformat(),
                    "days": (end_date - start_date).days + 1,
                },
                "overview": {
                    "total_revenue": f"{all_time_revenue:.2f}",
                    "period_revenue": f"{period_revenue:.2f}",
                    "total_orders": total_orders,
                    "period_orders": period_orders_qs.count(),
                    "paid_orders": paid_order_count,
                    "pending_payment_orders": pending_orders,
                    "average_order_value": f"{avg_order_value:.2f}",
                    "total_customers": User.objects.filter(role=UserRole.CUSTOMER).count(),
                    "active_customers": User.objects.filter(
                        role=UserRole.CUSTOMER, is_active=True
                    ).count(),
                    "active_products": Product.objects.filter(is_active=True).count(),
                    "total_categories": Category.objects.filter(is_active=True).count(),
                    "total_variants": active_variants.count(),
                    "low_stock_count": low_stock_count,
                    "out_of_stock_count": out_of_stock_count,
                },
                "revenue_series": revenue_series,
                "status_breakdown": status_breakdown,
                "low_stock_alerts": low_stock_alerts,
            },
            status=status.HTTP_200_OK,
        )


class AdminAuditLogListView(generics.ListAPIView):
    """Paginated administrative audit log feed."""

    serializer_class = AdminAuditLogSerializer
    permission_classes = [IsAdminRole]

    def get_queryset(self):
        return AdminAuditLog.objects.select_related("actor").all()
