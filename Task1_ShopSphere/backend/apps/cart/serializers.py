"""Serializers for cart item mutations and guest cart merging."""

from rest_framework import serializers


class CartItemAddSerializer(serializers.Serializer):
    variant_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, default=1)


class CartItemUpdateSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=0)


class GuestCartItemSerializer(serializers.Serializer):
    variant_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, max_value=99)


class CartMergeSerializer(serializers.Serializer):
    items = GuestCartItemSerializer(many=True)
