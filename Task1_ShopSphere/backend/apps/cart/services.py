"""Transactional cart, guest-merge, and wishlist business logic."""

from decimal import Decimal

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import ValidationError

from apps.catalog.models import Product, ProductVariant

from .models import Cart, CartItem, WishlistItem


def get_or_create_user_cart(user) -> Cart:
    """Fetch or create a user's persistent cart."""
    cart, _ = Cart.objects.get_or_create(user=user)
    return cart


def _get_active_variant(variant_id) -> ProductVariant:
    variant = (
        ProductVariant.objects.select_related("product", "product__category")
        .filter(
            id=variant_id,
            is_active=True,
            product__is_active=True,
            product__category__is_active=True,
        )
        .first()
    )
    if variant is None:
        raise ValidationError({"variant_id": "Selected product edition is unavailable."})
    return variant


@transaction.atomic
def add_item_to_cart(*, user, variant_id, quantity: int) -> Cart:
    """Add quantity to an existing or new cart item, validating live stock."""
    if quantity < 1:
        raise ValidationError({"quantity": "Quantity must be at least 1."})

    cart = get_or_create_user_cart(user)
    variant = _get_active_variant(variant_id)
    if variant.stock_qty <= 0:
        raise ValidationError({"quantity": "This edition is currently out of stock."})

    item = CartItem.objects.select_for_update().filter(cart=cart, variant=variant).first()
    target_qty = (item.quantity + quantity) if item else quantity
    if target_qty > variant.stock_qty:
        raise ValidationError(
            {
                "quantity": (
                    f"Only {variant.stock_qty} unit(s) of {variant.product.name} "
                    f"({variant.label}) are available."
                )
            }
        )

    if item:
        item.quantity = target_qty
        item.save(update_fields=["quantity", "updated_at"])
    else:
        CartItem.objects.create(cart=cart, variant=variant, quantity=target_qty)
    return cart


@transaction.atomic
def update_cart_item_quantity(*, user, item_id, quantity: int) -> Cart:
    """Set exact quantity for a user-owned cart item (or delete when 0)."""
    cart = get_or_create_user_cart(user)
    item = get_object_or_404(
        CartItem.objects.select_related("variant", "variant__product"),
        id=item_id,
        cart=cart,
    )

    if quantity <= 0:
        item.delete()
        return cart

    if not item.variant.is_active or not item.variant.product.is_active:
        raise ValidationError({"quantity": "This item is no longer active."})

    if quantity > item.variant.stock_qty:
        raise ValidationError(
            {"quantity": f"Only {item.variant.stock_qty} unit(s) available in stock."}
        )

    item.quantity = quantity
    item.save(update_fields=["quantity", "updated_at"])
    return cart


@transaction.atomic
def remove_cart_item(*, user, item_id) -> Cart:
    """Remove a line item from the user's cart."""
    cart = get_or_create_user_cart(user)
    item = get_object_or_404(CartItem, id=item_id, cart=cart)
    item.delete()
    return cart


@transaction.atomic
def clear_user_cart(*, user) -> Cart:
    """Remove all items from the user's cart."""
    cart = get_or_create_user_cart(user)
    cart.items.all().delete()
    return cart


@transaction.atomic
def merge_guest_cart_items(*, user, guest_items: list[dict]) -> tuple[Cart, list[str]]:
    """Merge guest localStorage items into the authenticated user's DB cart.

    Quantities are combined with existing DB quantities and clamped to available stock.
    Unavailable or zero-stock items are skipped gracefully with descriptive notices.
    """
    cart = get_or_create_user_cart(user)
    notices: list[str] = []

    if not guest_items:
        return cart, notices

    requested_by_variant: dict = {}
    for entry in guest_items:
        vid = entry["variant_id"]
        qty = entry["quantity"]
        if qty > 0:
            requested_by_variant[vid] = requested_by_variant.get(vid, 0) + qty

    variants = {
        v.id: v
        for v in ProductVariant.objects.select_related("product", "product__category").filter(
            id__in=requested_by_variant.keys(),
            is_active=True,
            product__is_active=True,
            product__category__is_active=True,
        )
    }

    for vid, guest_qty in requested_by_variant.items():
        variant = variants.get(vid)
        if variant is None:
            notices.append("An unavailable item in your guest bag was skipped.")
            continue
        if variant.stock_qty <= 0:
            notices.append(f"{variant.product.name} ({variant.label}) is out of stock.")
            continue

        existing = CartItem.objects.select_for_update().filter(cart=cart, variant=variant).first()
        combined = (existing.quantity if existing else 0) + guest_qty
        clamped = min(combined, variant.stock_qty)
        if clamped < combined:
            notices.append(
                f"{variant.product.name} ({variant.label}) adjusted to {clamped} available unit(s)."
            )

        if existing:
            existing.quantity = clamped
            existing.save(update_fields=["quantity", "updated_at"])
        else:
            CartItem.objects.create(cart=cart, variant=variant, quantity=clamped)

    return cart, notices


def build_cart_payload(cart: Cart, *, request=None, notices: list[str] | None = None) -> dict:
    """Assemble server-calculated cart totals and item representations."""
    items_qs = (
        cart.items.select_related("variant", "variant__product", "variant__product__category")
        .prefetch_related("variant__product__images")
        .order_by("created_at")
    )

    serialized_items: list[dict] = []
    subtotal = Decimal("0.00")
    item_count = 0
    has_stock_issues = False

    for item in items_qs:
        variant = item.variant
        product = variant.product
        is_available = (
            variant.is_active
            and product.is_active
            and product.category.is_active
            and variant.stock_qty >= item.quantity
        )
        if not is_available:
            has_stock_issues = True

        line_total = (variant.price * item.quantity).quantize(Decimal("0.01"))
        subtotal += line_total
        item_count += item.quantity

        images = list(product.images.all())
        primary = next((img for img in images if img.is_primary), images[0] if images else None)
        image_url = None
        if primary and primary.image:
            image_url = (
                request.build_absolute_uri(primary.image.url) if request else primary.image.url
            )

        serialized_items.append(
            {
                "id": str(item.id),
                "variant_id": str(variant.id),
                "product_id": str(product.id),
                "product_slug": product.slug,
                "product_name": product.name,
                "brand": product.brand or product.category.name,
                "variant_label": variant.label,
                "sku": variant.sku,
                "unit_price": f"{variant.price:.2f}",
                "quantity": item.quantity,
                "line_total": f"{line_total:.2f}",
                "stock_qty": variant.stock_qty,
                "is_available": is_available,
                "image_url": image_url,
            }
        )

    payload = {
        "id": str(cart.id),
        "items": serialized_items,
        "item_count": item_count,
        "subtotal": f"{subtotal:.2f}",
        "has_stock_issues": has_stock_issues,
    }
    if notices is not None:
        payload["notices"] = notices
    return payload


def add_to_wishlist(*, user, product_id) -> WishlistItem:
    """Idempotently add an active product to the user's wishlist."""
    product = get_object_or_404(Product, id=product_id, is_active=True, category__is_active=True)
    item, _ = WishlistItem.objects.get_or_create(user=user, product=product)
    return item


def remove_from_wishlist(*, user, product_id) -> None:
    """Remove a product from the user's wishlist if present."""
    WishlistItem.objects.filter(user=user, product_id=product_id).delete()
