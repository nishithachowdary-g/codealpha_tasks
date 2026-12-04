"""URL routes for cart and wishlist."""

from django.urls import path

from .views import (
    CartItemCreateView,
    CartItemDetailView,
    CartMergeView,
    CartView,
    WishlistItemView,
    WishlistListView,
)

urlpatterns = [
    path("cart/", CartView.as_view(), name="cart-detail"),
    path("cart/items/", CartItemCreateView.as_view(), name="cart-item-add"),
    path("cart/items/<uuid:item_id>/", CartItemDetailView.as_view(), name="cart-item-detail"),
    path("cart/merge/", CartMergeView.as_view(), name="cart-merge"),
    path("wishlist/", WishlistListView.as_view(), name="wishlist-list"),
    path("wishlist/<uuid:product_id>/", WishlistItemView.as_view(), name="wishlist-item"),
]
