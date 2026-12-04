"""URL routing for catalog and admin catalog endpoints."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AdminCategoryViewSet,
    AdminProductViewSet,
    CatalogBootstrapSeedView,
    CategoryListView,
    ProductDetailView,
    ProductListView,
    ProductRecommendationsView,
    ProductReviewListCreateView,
)

admin_router = DefaultRouter()
admin_router.register("categories", AdminCategoryViewSet, basename="admin-category")
admin_router.register("products", AdminProductViewSet, basename="admin-product")

urlpatterns = [
    path("categories/", CategoryListView.as_view(), name="category-list"),
    path("products/", ProductListView.as_view(), name="product-list"),
    path("products/<slug:slug>/", ProductDetailView.as_view(), name="product-detail"),
    path(
        "products/<slug:slug>/recommendations/",
        ProductRecommendationsView.as_view(),
        name="product-recommendations",
    ),
    path(
        "products/<slug:slug>/reviews/",
        ProductReviewListCreateView.as_view(),
        name="product-reviews",
    ),
    path(
        "admin/catalog/bootstrap-seed/",
        CatalogBootstrapSeedView.as_view(),
        name="admin-catalog-bootstrap-seed",
    ),
    path("admin/", include(admin_router.urls)),
]
