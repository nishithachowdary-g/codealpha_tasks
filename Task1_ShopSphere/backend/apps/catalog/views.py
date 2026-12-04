"""Public and admin API views for catalog."""

import uuid

from django.conf import settings
from django.db import transaction
from django.db.models import (
    Avg,
    Count,
    Exists,
    IntegerField,
    OuterRef,
    ProtectedError,
    Q,
    Subquery,
    Sum,
)
from django.db.models.functions import Coalesce
from django.http import Http404
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import generics, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticatedOrReadOnly
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication

from apps.common.permissions import IsAdminRole
from apps.common.services import record_audit_log
from apps.common.throttles import CatalogBootstrapThrottle

from .bootstrap import execute_catalog_bootstrap, verify_bootstrap_secret
from .filters import ProductFilter
from .models import Category, Product, ProductImage, ProductVariant, Review
from .serializers import (
    AdminCategorySerializer,
    AdminProductImageUploadSerializer,
    AdminProductSerializer,
    AdminVariantWriteSerializer,
    CategorySerializer,
    ProductDetailSerializer,
    ProductListSerializer,
    ReviewSerializer,
)


class ConflictError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Operation conflicts with existing dependent records."
    default_code = "CONFLICT"


def _active_stock_subquery():
    return Subquery(
        ProductVariant.objects.filter(product=OuterRef("pk"), is_active=True)
        .order_by()
        .values("product")
        .annotate(stock_sum=Sum("stock_qty"))
        .values("stock_sum")[:1],
        output_field=IntegerField(),
    )


def _annotated_products_queryset(*, active_only: bool = True):
    qs = Product.objects.select_related("category", "category__parent").prefetch_related(
        "images", "variants"
    )
    if active_only:
        qs = qs.filter(is_active=True, category__is_active=True)

    return qs.annotate(
        total_stock=Coalesce(_active_stock_subquery(), 0),
        average_rating=Avg("reviews__rating"),
        review_count=Count("reviews", distinct=True),
    )


class CategoryListView(generics.ListAPIView):
    """List top-level active categories with their active subcategories."""

    serializer_class = CategorySerializer
    permission_classes = [AllowAny]
    pagination_class = None

    def get_queryset(self):
        return (
            Category.objects.filter(is_active=True, parent__isnull=True)
            .prefetch_related("children")
            .order_by("sort_order", "name")
        )


class ProductListView(generics.ListAPIView):
    """Search, filter, sort, and paginate active catalog products."""

    serializer_class = ProductListSerializer
    permission_classes = [AllowAny]
    filterset_class = ProductFilter
    ordering_fields = ["base_price", "created_at", "name", "average_rating"]
    ordering = ["-created_at"]

    def get_queryset(self):
        return _annotated_products_queryset(active_only=True)


class ProductDetailView(generics.RetrieveAPIView):
    """Retrieve full details for a single active product by slug."""

    serializer_class = ProductDetailSerializer
    permission_classes = [AllowAny]
    lookup_field = "slug"

    def get_queryset(self):
        return _annotated_products_queryset(active_only=True)


class ProductRecommendationsView(generics.ListAPIView):
    """Return up to 4 related products from the same category tree."""

    serializer_class = ProductListSerializer
    permission_classes = [AllowAny]
    pagination_class = None

    def get_queryset(self):
        product = get_object_or_404(Product, slug=self.kwargs["slug"], is_active=True)
        root_category_id = product.category.parent_id or product.category_id
        return (
            _annotated_products_queryset(active_only=True)
            .filter(Q(category_id=root_category_id) | Q(category__parent_id=root_category_id))
            .exclude(id=product.id)
            .order_by("-is_featured", "-created_at")[:4]
        )


class ProductReviewListCreateView(generics.ListCreateAPIView):
    """List reviews for a product or post a verified review when authenticated."""

    serializer_class = ReviewSerializer
    permission_classes = [IsAuthenticatedOrReadOnly]

    def _get_product(self) -> Product:
        return get_object_or_404(Product, slug=self.kwargs["slug"], is_active=True)

    def get_queryset(self):
        product = self._get_product()
        return Review.objects.filter(product=product).select_related("user")

    def get_serializer_context(self) -> dict:
        context = super().get_serializer_context()
        if getattr(self, "swagger_fake_view", False):
            return context
        context["product"] = self._get_product()
        return context


class AdminCategoryViewSet(viewsets.ModelViewSet):
    """Admin category management endpoints."""

    serializer_class = AdminCategorySerializer
    permission_classes = [IsAdminRole]
    pagination_class = None

    def get_queryset(self):
        return (
            Category.objects.select_related("parent")
            .annotate(product_count=Count("products", distinct=True))
            .order_by("sort_order", "name")
        )

    def perform_create(self, serializer):
        category = serializer.save()
        record_audit_log(
            actor=self.request.user,
            action="CATEGORY_CREATED",
            target_type="Category",
            target_id=category.id,
            summary=f"Created category '{category.name}'",
        )

    def perform_update(self, serializer):
        category = serializer.save()
        record_audit_log(
            actor=self.request.user,
            action="CATEGORY_UPDATED",
            target_type="Category",
            target_id=category.id,
            summary=f"Updated category '{category.name}'",
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        name = instance.name
        cat_id = instance.id
        try:
            response = super().destroy(request, *args, **kwargs)
        except ProtectedError as exc:
            raise ConflictError("Cannot delete a category that still contains products.") from exc
        record_audit_log(
            actor=request.user,
            action="CATEGORY_DELETED",
            target_type="Category",
            target_id=cat_id,
            summary=f"Deleted category '{name}'",
        )
        return response


class AdminProductViewSet(viewsets.ModelViewSet):
    """Admin product, variant, and image management endpoints."""

    serializer_class = AdminProductSerializer
    permission_classes = [IsAdminRole]
    ordering_fields = ["created_at", "base_price", "name", "total_stock"]
    ordering = ["-created_at"]

    def get_queryset(self):
        qs = (
            Product.objects.select_related("category")
            .prefetch_related("variants", "images")
            .annotate(total_stock=Coalesce(_active_stock_subquery(), 0))
        )

        search = (self.request.query_params.get("search") or "").strip()
        if search:
            sku_match = Exists(
                ProductVariant.objects.filter(product=OuterRef("pk"), sku__icontains=search)
            )
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(brand__icontains=search)
                | Q(slug__icontains=search)
                | sku_match
            )

        category = (self.request.query_params.get("category") or "").strip()
        if category:
            try:
                parsed_cat_id = uuid.UUID(category)
                qs = qs.filter(Q(category_id=parsed_cat_id) | Q(category__parent_id=parsed_cat_id))
            except ValueError:
                qs = qs.filter(Q(category__slug=category) | Q(category__parent__slug=category))

        is_active = self.request.query_params.get("is_active")
        if is_active in {"true", "false"}:
            qs = qs.filter(is_active=(is_active == "true"))

        stock_status = (self.request.query_params.get("stock_status") or "").strip().lower()
        if stock_status == "out":
            qs = qs.filter(total_stock=0)
        elif stock_status == "low":
            qs = qs.filter(
                Exists(
                    ProductVariant.objects.filter(
                        product=OuterRef("pk"),
                        is_active=True,
                        stock_qty__gte=1,
                        stock_qty__lte=5,
                    )
                )
            )
        elif stock_status == "in":
            qs = qs.filter(total_stock__gt=0)

        return qs

    def perform_create(self, serializer):
        product = serializer.save()
        record_audit_log(
            actor=self.request.user,
            action="PRODUCT_CREATED",
            target_type="Product",
            target_id=product.id,
            summary=f"Created product '{product.name}'",
        )

    def perform_update(self, serializer):
        product = serializer.save()
        record_audit_log(
            actor=self.request.user,
            action="PRODUCT_UPDATED",
            target_type="Product",
            target_id=product.id,
            summary=f"Updated product '{product.name}'",
        )

    def perform_destroy(self, instance):
        prod_id = instance.id
        name = instance.name
        instance.delete()
        record_audit_log(
            actor=self.request.user,
            action="PRODUCT_DELETED",
            target_type="Product",
            target_id=prod_id,
            summary=f"Deleted product '{name}'",
        )

    @extend_schema(
        request=AdminVariantWriteSerializer,
        responses={201: AdminVariantWriteSerializer},
        tags=["Admin Catalog"],
    )
    @action(detail=True, methods=["post"], url_path="variants")
    def create_variant(self, request, pk=None) -> Response:
        product = self.get_object()
        serializer = AdminVariantWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data.pop("id", None)

        with transaction.atomic():
            if data.get("is_default"):
                ProductVariant.objects.filter(product=product, is_default=True).update(
                    is_default=False
                )
            variant = ProductVariant.objects.create(product=product, **data)

        record_audit_log(
            actor=request.user,
            action="VARIANT_CREATED",
            target_type="ProductVariant",
            target_id=variant.id,
            summary=f"Added variant '{variant.sku}' to '{product.name}'",
        )
        return Response(AdminVariantWriteSerializer(variant).data, status=status.HTTP_201_CREATED)

    @action(
        detail=True,
        methods=["patch", "delete"],
        url_path=r"variants/(?P<variant_id>[^/.]+)",
    )
    def manage_variant(self, request, pk=None, variant_id=None) -> Response:
        product = self.get_object()
        variant = get_object_or_404(ProductVariant, id=variant_id, product=product)

        if request.method == "DELETE":
            if product.variants.count() <= 1:
                raise ValidationError({"variant": "A product must retain at least one variant."})
            sku = variant.sku
            variant.delete()
            record_audit_log(
                actor=request.user,
                action="VARIANT_DELETED",
                target_type="ProductVariant",
                target_id=variant_id,
                summary=f"Removed variant '{sku}' from '{product.name}'",
            )
            return Response(status=status.HTTP_204_NO_CONTENT)

        serializer = AdminVariantWriteSerializer(variant, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data.pop("id", None)

        with transaction.atomic():
            if data.get("is_default"):
                ProductVariant.objects.filter(product=product, is_default=True).exclude(
                    id=variant.id
                ).update(is_default=False)
            for field, val in data.items():
                setattr(variant, field, val)
            variant.save()

        record_audit_log(
            actor=request.user,
            action="VARIANT_UPDATED",
            target_type="ProductVariant",
            target_id=variant.id,
            summary=f"Updated variant '{variant.sku}' (stock={variant.stock_qty})",
            metadata={"stock_qty": variant.stock_qty, "price": str(variant.price)},
        )
        return Response(AdminVariantWriteSerializer(variant).data, status=status.HTTP_200_OK)

    @extend_schema(
        request=AdminProductImageUploadSerializer,
        responses={201: AdminProductImageUploadSerializer},
        tags=["Admin Catalog"],
    )
    @action(
        detail=True,
        methods=["post"],
        url_path="images",
        parser_classes=[MultiPartParser, FormParser],
    )
    def upload_image(self, request, pk=None) -> Response:
        product = self.get_object()
        serializer = AdminProductImageUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            if serializer.validated_data.get("is_primary"):
                ProductImage.objects.filter(product=product, is_primary=True).update(
                    is_primary=False
                )
            image = serializer.save(product=product)

        record_audit_log(
            actor=request.user,
            action="PRODUCT_IMAGE_UPLOADED",
            target_type="ProductImage",
            target_id=image.id,
            summary=f"Uploaded image for '{product.name}'",
        )
        return Response(
            AdminProductImageUploadSerializer(image, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=True,
        methods=["patch", "delete"],
        url_path=r"images/(?P<image_id>[^/.]+)",
    )
    def delete_image(self, request, pk=None, image_id=None) -> Response:
        product = self.get_object()
        image = get_object_or_404(ProductImage, id=image_id, product=product)

        if request.method == "PATCH":
            with transaction.atomic():
                is_primary = request.data.get("is_primary")
                if is_primary is True or str(is_primary).lower() == "true":
                    ProductImage.objects.filter(product=product, is_primary=True).update(
                        is_primary=False
                    )
                    image.is_primary = True
                if "alt_text" in request.data:
                    image.alt_text = str(request.data["alt_text"])[:200]
                if "sort_order" in request.data:
                    image.sort_order = max(0, int(request.data["sort_order"]))
                image.save()
            return Response(
                AdminProductImageUploadSerializer(image, context={"request": request}).data,
                status=status.HTTP_200_OK,
            )

        image.image.delete(save=False)
        image.delete()
        record_audit_log(
            actor=request.user,
            action="PRODUCT_IMAGE_DELETED",
            target_type="ProductImage",
            target_id=image_id,
            summary=f"Deleted image from '{product.name}'",
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class CatalogBootstrapSeedView(APIView):
    """Disabled-by-default one-time endpoint to seed empty production catalog cleanly."""

    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAdminRole]
    throttle_classes = [CatalogBootstrapThrottle]

    def initial(self, request, *args, **kwargs):
        if not getattr(settings, "CATALOG_BOOTSTRAP_ENABLED", False):
            raise Http404
        super().initial(request, *args, **kwargs)

    @extend_schema(request=None, responses={201: dict}, tags=["Admin Catalog"])
    def post(self, request) -> Response:
        verify_bootstrap_secret(request.headers.get("X-Catalog-Bootstrap-Token", ""))
        result = execute_catalog_bootstrap(actor=request.user)
        return Response(result, status=status.HTTP_201_CREATED)
