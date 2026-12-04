"""API views for user-scoped cart and wishlist management."""

from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.serializers import ProductListSerializer
from apps.catalog.views import _annotated_products_queryset

from .serializers import CartItemAddSerializer, CartItemUpdateSerializer, CartMergeSerializer
from .services import (
    add_item_to_cart,
    add_to_wishlist,
    build_cart_payload,
    clear_user_cart,
    get_or_create_user_cart,
    merge_guest_cart_items,
    remove_cart_item,
    remove_from_wishlist,
    update_cart_item_quantity,
)


class CartView(APIView):
    """Retrieve or clear the authenticated user's persistent cart."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict}, tags=["Cart"])
    def get(self, request) -> Response:
        cart = get_or_create_user_cart(request.user)
        return Response(build_cart_payload(cart, request=request), status=status.HTTP_200_OK)

    @extend_schema(responses={200: dict}, tags=["Cart"])
    def delete(self, request) -> Response:
        cart = clear_user_cart(user=request.user)
        return Response(build_cart_payload(cart, request=request), status=status.HTTP_200_OK)


class CartItemCreateView(APIView):
    """Add a product variant to the authenticated user's cart."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=CartItemAddSerializer, responses={200: dict}, tags=["Cart"])
    def post(self, request) -> Response:
        serializer = CartItemAddSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart = add_item_to_cart(
            user=request.user,
            variant_id=serializer.validated_data["variant_id"],
            quantity=serializer.validated_data["quantity"],
        )
        return Response(build_cart_payload(cart, request=request), status=status.HTTP_200_OK)


class CartItemDetailView(APIView):
    """Update quantity or remove a line item in the user's cart."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=CartItemUpdateSerializer, responses={200: dict}, tags=["Cart"])
    def patch(self, request, item_id) -> Response:
        serializer = CartItemUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart = update_cart_item_quantity(
            user=request.user,
            item_id=item_id,
            quantity=serializer.validated_data["quantity"],
        )
        return Response(build_cart_payload(cart, request=request), status=status.HTTP_200_OK)

    @extend_schema(responses={200: dict}, tags=["Cart"])
    def delete(self, request, item_id) -> Response:
        cart = remove_cart_item(user=request.user, item_id=item_id)
        return Response(build_cart_payload(cart, request=request), status=status.HTTP_200_OK)


class CartMergeView(APIView):
    """Merge guest cart items into the authenticated user's database cart."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=CartMergeSerializer, responses={200: dict}, tags=["Cart"])
    def post(self, request) -> Response:
        serializer = CartMergeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart, notices = merge_guest_cart_items(
            user=request.user,
            guest_items=serializer.validated_data["items"],
        )
        return Response(
            build_cart_payload(cart, request=request, notices=notices),
            status=status.HTTP_200_OK,
        )


class WishlistListView(APIView):
    """List all active products saved in the authenticated user's wishlist."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: ProductListSerializer(many=True)}, tags=["Wishlist"])
    def get(self, request) -> Response:
        qs = (
            _annotated_products_queryset(active_only=True)
            .filter(wishlisted_by__user=request.user)
            .order_by("-wishlisted_by__created_at")
        )
        serializer = ProductListSerializer(qs, many=True, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)


class WishlistItemView(APIView):
    """Add or remove a product from the authenticated user's wishlist."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses={201: dict}, tags=["Wishlist"])
    def post(self, request, product_id) -> Response:
        item = add_to_wishlist(user=request.user, product_id=product_id)
        return Response(
            {"product_id": str(item.product_id), "wishlisted": True},
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(responses={204: None}, tags=["Wishlist"])
    def delete(self, request, product_id) -> Response:
        remove_from_wishlist(user=request.user, product_id=product_id)
        return Response(status=status.HTTP_204_NO_CONTENT)
