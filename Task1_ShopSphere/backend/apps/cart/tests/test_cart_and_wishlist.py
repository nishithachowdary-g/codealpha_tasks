"""PostgreSQL integration tests for cart, guest cart merge, and wishlist APIs."""

import uuid
from decimal import Decimal

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.cart.models import CartItem, WishlistItem
from apps.catalog.models import Category, Product, ProductVariant

pytestmark = pytest.mark.django_db


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def user_a() -> User:
    return User.objects.create_user(
        email="alice@example.com",
        password="StrongPassword!123",
        first_name="Alice",
        last_name="Carter",
    )


@pytest.fixture
def user_b() -> User:
    return User.objects.create_user(
        email="bob@example.com",
        password="StrongPassword!123",
        first_name="Bob",
        last_name="Stone",
    )


@pytest.fixture
def catalog_items():
    cat = Category.objects.create(name="Lighting", slug="lighting")
    lamp = Product.objects.create(
        category=cat,
        name="Solis Lamp",
        slug="solis-lamp",
        brand="Atelier Lumina",
        description="Task luminaire.",
        base_price=Decimal("120.00"),
    )
    v_in_stock = ProductVariant.objects.create(
        product=lamp,
        sku="SOL-01",
        label="Obsidian",
        price=Decimal("120.00"),
        stock_qty=3,
        is_default=True,
    )
    v_sold_out = ProductVariant.objects.create(
        product=lamp,
        sku="SOL-02",
        label="Brass",
        price=Decimal("140.00"),
        stock_qty=0,
        is_default=False,
    )
    orb = Product.objects.create(
        category=cat,
        name="Halo Orb",
        slug="halo-orb",
        brand="Atelier Lumina",
        description="Glass orb.",
        base_price=Decimal("90.00"),
    )
    v_orb = ProductVariant.objects.create(
        product=orb,
        sku="HAL-01",
        label="Travertine",
        price=Decimal("90.00"),
        stock_qty=5,
        is_default=True,
    )
    return {
        "lamp": lamp,
        "orb": orb,
        "v_in_stock": v_in_stock,
        "v_sold_out": v_sold_out,
        "v_orb": v_orb,
    }


def test_cart_requires_authentication(api_client):
    assert api_client.get(reverse("cart-detail")).status_code == 401
    assert api_client.get(reverse("wishlist-list")).status_code == 401


def test_cart_crud_server_calculations_and_stock_validation(api_client, user_a, catalog_items):
    api_client.force_authenticate(user=user_a)
    v1 = catalog_items["v_in_stock"]
    v_zero = catalog_items["v_sold_out"]

    # Adding valid item computes server subtotal
    add_resp = api_client.post(
        reverse("cart-item-add"),
        {"variant_id": str(v1.id), "quantity": 2},
        format="json",
    )
    assert add_resp.status_code == 200
    assert add_resp.json()["item_count"] == 2
    assert add_resp.json()["subtotal"] == "240.00"
    item_id = add_resp.json()["items"][0]["id"]

    # Exceeding available stock is rejected
    over_resp = api_client.post(
        reverse("cart-item-add"),
        {"variant_id": str(v1.id), "quantity": 2},
        format="json",
    )
    assert over_resp.status_code == 400

    # Zero-stock variant cannot be added
    zero_resp = api_client.post(
        reverse("cart-item-add"),
        {"variant_id": str(v_zero.id), "quantity": 1},
        format="json",
    )
    assert zero_resp.status_code == 400

    # Patch quantity down to 1, then remove
    patch_resp = api_client.patch(
        reverse("cart-item-detail", kwargs={"item_id": item_id}),
        {"quantity": 1},
        format="json",
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["subtotal"] == "120.00"

    del_resp = api_client.delete(reverse("cart-item-detail", kwargs={"item_id": item_id}))
    assert del_resp.status_code == 200
    assert del_resp.json()["item_count"] == 0


def test_cart_item_idor_protection(api_client, user_a, user_b, catalog_items):
    api_client.force_authenticate(user=user_a)
    add_resp = api_client.post(
        reverse("cart-item-add"),
        {"variant_id": str(catalog_items["v_in_stock"].id), "quantity": 1},
        format="json",
    )
    item_id = add_resp.json()["items"][0]["id"]

    api_client.force_authenticate(user=user_b)
    idor_resp = api_client.patch(
        reverse("cart-item-detail", kwargs={"item_id": item_id}),
        {"quantity": 2},
        format="json",
    )
    assert idor_resp.status_code == 404


def test_guest_cart_merge_combines_and_clamps_to_stock(api_client, user_a, catalog_items):
    api_client.force_authenticate(user=user_a)
    v1 = catalog_items["v_in_stock"]  # stock = 3
    v_zero = catalog_items["v_sold_out"]  # stock = 0
    v_orb = catalog_items["v_orb"]  # stock = 5

    api_client.post(
        reverse("cart-item-add"),
        {"variant_id": str(v1.id), "quantity": 2},
        format="json",
    )

    merge_resp = api_client.post(
        reverse("cart-merge"),
        {
            "items": [
                {"variant_id": str(v1.id), "quantity": 4},  # 2 + 4 -> clamped to 3
                {"variant_id": str(v_zero.id), "quantity": 1},  # out of stock -> skipped
                {"variant_id": str(v_orb.id), "quantity": 2},  # added cleanly
                {"variant_id": str(uuid.uuid4()), "quantity": 1},  # unknown -> skipped
            ]
        },
        format="json",
    )
    assert merge_resp.status_code == 200
    data = merge_resp.json()
    assert data["item_count"] == 5
    assert data["subtotal"] == "540.00"  # 3*120 + 2*90
    assert len(data["notices"]) == 3
    assert CartItem.objects.get(cart__user=user_a, variant=v1).quantity == 3


def test_wishlist_persistence_and_user_isolation(api_client, user_a, user_b, catalog_items):
    lamp = catalog_items["lamp"]
    orb = catalog_items["orb"]

    api_client.force_authenticate(user=user_a)
    assert (
        api_client.post(reverse("wishlist-item", kwargs={"product_id": lamp.id})).status_code == 201
    )
    # Idempotent re-add
    assert (
        api_client.post(reverse("wishlist-item", kwargs={"product_id": lamp.id})).status_code == 201
    )
    assert (
        api_client.post(reverse("wishlist-item", kwargs={"product_id": orb.id})).status_code == 201
    )

    list_a = api_client.get(reverse("wishlist-list"))
    assert list_a.status_code == 200
    assert {p["slug"] for p in list_a.json()} == {"solis-lamp", "halo-orb"}

    api_client.force_authenticate(user=user_b)
    list_b = api_client.get(reverse("wishlist-list"))
    assert list_b.json() == []

    api_client.force_authenticate(user=user_a)
    assert (
        api_client.delete(reverse("wishlist-item", kwargs={"product_id": lamp.id})).status_code
        == 204
    )
    assert WishlistItem.objects.filter(user=user_a).count() == 1
