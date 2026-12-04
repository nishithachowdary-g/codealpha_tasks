"""Catalog serializers for public storefront and admin management."""

from django.db import transaction
from django.utils.text import slugify
from rest_framework import serializers

from .models import Category, Product, ProductImage, ProductVariant, Review


class CategorySummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "slug"]


class CategorySerializer(serializers.ModelSerializer):
    """Category tree serializer with active child categories."""

    children = serializers.SerializerMethodField()
    parent_slug = serializers.CharField(source="parent.slug", read_only=True, default=None)

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "description", "parent_slug", "sort_order", "children"]

    def get_children(self, obj: Category) -> list[dict]:
        active_children = [child for child in obj.children.all() if child.is_active]
        return CategorySummarySerializer(active_children, many=True).data


class ProductImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductImage
        fields = ["id", "image", "alt_text", "is_primary", "sort_order"]


class ProductVariantSerializer(serializers.ModelSerializer):
    in_stock = serializers.SerializerMethodField()

    class Meta:
        model = ProductVariant
        fields = [
            "id",
            "sku",
            "label",
            "attributes",
            "price",
            "stock_qty",
            "in_stock",
            "is_default",
        ]

    def get_in_stock(self, obj: ProductVariant) -> bool:
        return obj.is_active and obj.stock_qty > 0


class ProductListSerializer(serializers.ModelSerializer):
    """Compact product card representation for catalog listings."""

    category = CategorySummarySerializer(read_only=True)
    primary_image = serializers.SerializerMethodField()
    total_stock = serializers.IntegerField(read_only=True)
    in_stock = serializers.SerializerMethodField()
    average_rating = serializers.FloatField(read_only=True)
    review_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Product
        fields = [
            "id",
            "name",
            "slug",
            "subtitle",
            "brand",
            "category",
            "base_price",
            "compare_at_price",
            "primary_image",
            "total_stock",
            "in_stock",
            "average_rating",
            "review_count",
            "is_featured",
        ]

    def get_primary_image(self, obj: Product) -> dict | None:
        images = list(obj.images.all())
        if not images:
            return None
        primary = next((img for img in images if img.is_primary), images[0])
        return ProductImageSerializer(primary, context=self.context).data

    def get_in_stock(self, obj: Product) -> bool:
        return (getattr(obj, "total_stock", 0) or 0) > 0


class ProductDetailSerializer(ProductListSerializer):
    """Full product detail including description, images, and active variants."""

    variants = serializers.SerializerMethodField()
    images = ProductImageSerializer(many=True, read_only=True)

    class Meta(ProductListSerializer.Meta):
        fields = ProductListSerializer.Meta.fields + [
            "description",
            "variants",
            "images",
            "created_at",
        ]

    def get_variants(self, obj: Product) -> list[dict]:
        active_variants = [v for v in obj.variants.all() if v.is_active]
        return ProductVariantSerializer(active_variants, many=True).data


class ReviewSerializer(serializers.ModelSerializer):
    """Product review serializer."""

    author_name = serializers.SerializerMethodField()

    class Meta:
        model = Review
        fields = [
            "id",
            "author_name",
            "rating",
            "title",
            "comment",
            "is_verified_purchase",
            "created_at",
        ]
        read_only_fields = ["id", "author_name", "is_verified_purchase", "created_at"]

    def get_author_name(self, obj: Review) -> str:
        return obj.user.full_name or "ShopSphere Customer"

    def validate(self, attrs: dict) -> dict:
        request = self.context["request"]
        product = self.context["product"]
        if Review.objects.filter(product=product, user=request.user).exists():
            raise serializers.ValidationError("You have already reviewed this product.")
        return attrs

    def create(self, validated_data: dict) -> Review:
        from apps.orders.models import OrderItem, PaymentStatus

        product = self.context["product"]
        user = self.context["request"].user
        is_verified = OrderItem.objects.filter(
            order__user=user,
            order__payment_status=PaymentStatus.PAID,
            variant__product=product,
        ).exists()
        return Review.objects.create(
            product=product,
            user=user,
            is_verified_purchase=is_verified,
            **validated_data,
        )


class AdminCategorySerializer(serializers.ModelSerializer):
    """Admin CRUD serializer for categories."""

    slug = serializers.SlugField(required=False)
    parent_name = serializers.CharField(source="parent.name", read_only=True, default=None)
    product_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Category
        fields = [
            "id",
            "parent",
            "parent_name",
            "name",
            "slug",
            "description",
            "is_active",
            "sort_order",
            "product_count",
            "created_at",
        ]
        read_only_fields = ["id", "parent_name", "product_count", "created_at"]

    def validate(self, attrs: dict) -> dict:
        if not attrs.get("slug") and attrs.get("name"):
            attrs["slug"] = slugify(attrs["name"])
        parent = attrs.get("parent")
        if self.instance and parent and parent.id == self.instance.id:
            raise serializers.ValidationError({"parent": "A category cannot be its own parent."})
        return attrs


class AdminVariantWriteSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(required=False)

    class Meta:
        model = ProductVariant
        fields = [
            "id",
            "sku",
            "label",
            "attributes",
            "price",
            "stock_qty",
            "is_default",
            "is_active",
        ]


class AdminProductSerializer(serializers.ModelSerializer):
    """Admin CRUD serializer for products and their SKU variants."""

    slug = serializers.SlugField(required=False)
    category_name = serializers.CharField(source="category.name", read_only=True)
    variants = AdminVariantWriteSerializer(many=True, required=False)
    images = ProductImageSerializer(many=True, read_only=True)
    total_stock = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Product
        fields = [
            "id",
            "category",
            "category_name",
            "name",
            "slug",
            "subtitle",
            "description",
            "brand",
            "base_price",
            "compare_at_price",
            "is_featured",
            "is_active",
            "total_stock",
            "variants",
            "images",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "category_name",
            "total_stock",
            "images",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs: dict) -> dict:
        if not attrs.get("slug") and attrs.get("name") and self.instance is None:
            attrs["slug"] = slugify(attrs["name"])
        compare_at = attrs.get("compare_at_price")
        base_price = attrs.get("base_price", getattr(self.instance, "base_price", None))
        if compare_at is not None and base_price is not None and compare_at < base_price:
            raise serializers.ValidationError(
                {
                    "compare_at_price": (
                        "Compare-at price must be greater than or equal to base price."
                    )
                }
            )
        return attrs

    @transaction.atomic
    def create(self, validated_data: dict) -> Product:
        variants_data = validated_data.pop("variants", [])
        product = Product.objects.create(**validated_data)

        if not variants_data:
            ProductVariant.objects.create(
                product=product,
                sku=f"SS-{str(product.id)[:8].upper()}",
                label="Standard",
                price=product.base_price,
                stock_qty=0,
                is_default=True,
                is_active=True,
            )
        else:
            for idx, variant_data in enumerate(variants_data):
                variant_data.pop("id", None)
                if idx == 0 and not any(v.get("is_default") for v in variants_data):
                    variant_data["is_default"] = True
                ProductVariant.objects.create(product=product, **variant_data)
        return product

    @transaction.atomic
    def update(self, instance: Product, validated_data: dict) -> Product:
        variants_data = validated_data.pop("variants", None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()

        if variants_data is not None:
            for variant_data in variants_data:
                variant_id = variant_data.pop("id", None)
                if variant_id:
                    ProductVariant.objects.filter(id=variant_id, product=instance).update(
                        **variant_data
                    )
                else:
                    ProductVariant.objects.create(product=instance, **variant_data)
        return instance


class AdminProductImageUploadSerializer(serializers.ModelSerializer):
    """Serializer for uploading validated product images."""

    class Meta:
        model = ProductImage
        fields = ["id", "image", "alt_text", "is_primary", "sort_order"]
        read_only_fields = ["id"]
