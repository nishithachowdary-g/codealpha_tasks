"""Catalog models: Category, Product, ProductVariant, ProductImage, Review."""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from apps.common.models import TimeStampedUUIDModel

from .validators import validate_uploaded_image


class Category(TimeStampedUUIDModel):
    """Hierarchical product category."""

    parent = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="children",
    )
    name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=140, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "name"]
        verbose_name_plural = "categories"

    def __str__(self) -> str:
        return self.name


class Product(TimeStampedUUIDModel):
    """Canonical product listing."""

    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="products")
    name = models.CharField(max_length=180)
    slug = models.SlugField(max_length=200, unique=True)
    subtitle = models.CharField(max_length=220, blank=True)
    description = models.TextField()
    brand = models.CharField(max_length=100, blank=True, db_index=True)
    base_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    compare_at_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    is_featured = models.BooleanField(default=False, db_index=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["is_active", "category", "base_price"]),
            models.Index(fields=["is_active", "-created_at"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(base_price__gte=0),
                name="product_base_price_gte_0",
            ),
            models.CheckConstraint(
                condition=Q(compare_at_price__isnull=True) | Q(compare_at_price__gte=0),
                name="product_compare_price_gte_0",
            ),
        ]

    def __str__(self) -> str:
        return self.name


class ProductVariant(TimeStampedUUIDModel):
    """Purchasable SKU variant with independent price and stock count."""

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="variants")
    sku = models.CharField(max_length=64, unique=True)
    label = models.CharField(max_length=120, default="Standard")
    attributes = models.JSONField(default=dict, blank=True)
    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    stock_qty = models.PositiveIntegerField(default=0)
    is_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-is_default", "created_at"]
        indexes = [
            models.Index(fields=["is_active", "stock_qty"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(price__gte=0),
                name="variant_price_gte_0",
            ),
            models.CheckConstraint(
                condition=Q(stock_qty__gte=0),
                name="variant_stock_qty_gte_0",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.product.name} ({self.label})"


class ProductImage(TimeStampedUUIDModel):
    """Product gallery image."""

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="images")
    image = models.ImageField(upload_to="products/%Y/%m/", validators=[validate_uploaded_image])
    alt_text = models.CharField(max_length=200, blank=True)
    is_primary = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-is_primary", "sort_order", "created_at"]

    def __str__(self) -> str:
        return f"Image for {self.product.name}"


class Review(TimeStampedUUIDModel):
    """Customer product review."""

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="reviews")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="reviews",
    )
    rating = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(5)]
    )
    title = models.CharField(max_length=120, blank=True)
    comment = models.TextField(max_length=2000)
    is_verified_purchase = models.BooleanField(default=False)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=Q(rating__gte=1) & Q(rating__lte=5),
                name="review_rating_1_to_5",
            ),
            models.UniqueConstraint(
                fields=["product", "user"],
                name="unique_review_per_user_product",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.product.name} - {self.rating}/5"


class CatalogBootstrapState(models.Model):
    """Singleton row enforcing strict one-time execution of production catalog seeding."""

    singleton_key = models.PositiveSmallIntegerField(default=1, unique=True, editable=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="catalog_bootstraps",
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Catalog bootstrap state"
        verbose_name_plural = "Catalog bootstrap state"

    def __str__(self) -> str:
        state = f"completed at {self.completed_at.isoformat()}" if self.completed_at else "pending"
        return f"CatalogBootstrapState ({state})"
