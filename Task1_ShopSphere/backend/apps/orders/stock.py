"""Atomic, single-execution stock restoration helper for cancelled or refunded orders."""

from django.db import transaction
from django.utils import timezone

from apps.catalog.models import ProductVariant

from .models import Order


@transaction.atomic
def restore_order_stock_once(locked_order: Order) -> bool:
    """Restore inventory for an order at most once using deterministic row locks."""
    if locked_order.stock_restored:
        return False

    items = list(locked_order.items.filter(variant__isnull=False).order_by("variant_id"))
    variant_ids = sorted({item.variant_id for item in items if item.variant_id})
    locked_variants = {
        v.id: v
        for v in ProductVariant.objects.select_for_update()
        .filter(id__in=variant_ids)
        .order_by("id")
    }
    for item in items:
        variant = locked_variants.get(item.variant_id)
        if variant is not None:
            variant.stock_qty += item.quantity
            variant.save(update_fields=["stock_qty", "updated_at"])

    locked_order.stock_restored = True
    locked_order.stock_restored_at = timezone.now()
    locked_order.save(update_fields=["stock_restored", "stock_restored_at", "updated_at"])
    return True
