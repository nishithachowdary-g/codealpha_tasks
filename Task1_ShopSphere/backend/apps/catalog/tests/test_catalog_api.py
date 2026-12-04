"""Tests for public catalog, filtering, reviews, seeding, and admin catalog RBAC."""

from decimal import Decimal
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.urls import reverse
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.catalog.models import Category, Product, ProductVariant

pytestmark = pytest.mark.django_db


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="shopper@example.com",
        password="StrongPassword!123",
        first_name="Sam",
        last_name="Buyer",
    )


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_superuser(
        email="admin@example.com",
        password="StrongPassword!123",
        first_name="Ada",
        last_name="Admin",
    )


@pytest.fixture
def sample_catalog():
    parent = Category.objects.create(name="Lighting", slug="lighting", sort_order=1)
    child = Category.objects.create(
        name="Desk Lamps", slug="desk-lamps", parent=parent, sort_order=2
    )

    lamp = Product.objects.create(
        category=child,
        name="Solis Desk Lamp",
        slug="solis-desk-lamp",
        brand="Lumina",
        description="Machined aluminum task light.",
        base_price=Decimal("240.00"),
        is_featured=True,
    )
    ProductVariant.objects.create(
        product=lamp,
        sku="SKU-LAMP-1",
        label="Black",
        price=Decimal("240.00"),
        stock_qty=5,
        is_default=True,
    )

    sconce = Product.objects.create(
        category=parent,
        name="Arc Wall Sconce",
        slug="arc-wall-sconce",
        brand="Lumina",
        description="Warm architectural wall light.",
        base_price=Decimal("120.00"),
        is_featured=False,
    )
    ProductVariant.objects.create(
        product=sconce,
        sku="SKU-SCONCE-1",
        label="Brass",
        price=Decimal("120.00"),
        stock_qty=0,
        is_default=True,
    )

    hidden = Product.objects.create(
        category=parent,
        name="Draft Prototype",
        slug="draft-prototype",
        brand="Lumina",
        description="Not published.",
        base_price=Decimal("99.00"),
        is_active=False,
    )
    ProductVariant.objects.create(
        product=hidden,
        sku="SKU-HIDDEN-1",
        label="Default",
        price=Decimal("99.00"),
        stock_qty=10,
        is_default=True,
    )
    return {"parent": parent, "child": child, "lamp": lamp, "sconce": sconce, "hidden": hidden}


def test_category_tree_returns_active_hierarchy(api_client, sample_catalog):
    Category.objects.create(
        name="Archived Child",
        slug="archived-child",
        parent=sample_catalog["parent"],
        is_active=False,
    )

    response = api_client.get(reverse("category-list"))
    assert response.status_code == 200
    results = response.json()
    assert len(results) == 1
    assert results[0]["slug"] == "lighting"
    assert [c["slug"] for c in results[0]["children"]] == ["desk-lamps"]


def test_product_list_filtering_search_and_sorting(api_client, sample_catalog):
    # Only active products are visible
    all_resp = api_client.get(reverse("product-list"))
    assert all_resp.status_code == 200
    assert all_resp.json()["count"] == 2

    # Parent category filter includes child category products
    parent_resp = api_client.get(reverse("product-list"), {"category": "lighting"})
    assert parent_resp.json()["count"] == 2

    # Stock filter excludes 0-stock sconce
    in_stock_resp = api_client.get(reverse("product-list"), {"in_stock": "true"})
    assert [p["slug"] for p in in_stock_resp.json()["results"]] == ["solis-desk-lamp"]

    # Price range + search + sorting
    sorted_resp = api_client.get(reverse("product-list"), {"ordering": "base_price"})
    assert [p["slug"] for p in sorted_resp.json()["results"]] == [
        "arc-wall-sconce",
        "solis-desk-lamp",
    ]

    search_resp = api_client.get(reverse("product-list"), {"search": "aluminum"})
    assert [p["slug"] for p in search_resp.json()["results"]] == ["solis-desk-lamp"]


def test_product_detail_and_recommendations(api_client, sample_catalog):
    detail_resp = api_client.get(reverse("product-detail", kwargs={"slug": "solis-desk-lamp"}))
    assert detail_resp.status_code == 200
    assert detail_resp.json()["total_stock"] == 5
    assert detail_resp.json()["in_stock"] is True

    hidden_resp = api_client.get(reverse("product-detail", kwargs={"slug": "draft-prototype"}))
    assert hidden_resp.status_code == 404

    rec_resp = api_client.get(
        reverse("product-recommendations", kwargs={"slug": "solis-desk-lamp"})
    )
    assert rec_resp.status_code == 200
    assert [p["slug"] for p in rec_resp.json()] == ["arc-wall-sconce"]


def test_product_reviews_auth_and_uniqueness(api_client, sample_catalog, customer_user):
    url = reverse("product-reviews", kwargs={"slug": "solis-desk-lamp"})
    anon_post = api_client.post(url, {"rating": 5, "comment": "Great"}, format="json")
    assert anon_post.status_code == 401

    api_client.force_authenticate(user=customer_user)
    ok_post = api_client.post(
        url, {"rating": 5, "title": "Sharp design", "comment": "Clean light output."}, format="json"
    )
    assert ok_post.status_code == 201

    dup_post = api_client.post(url, {"rating": 4, "comment": "Second try"}, format="json")
    assert dup_post.status_code == 400


def test_admin_catalog_rbac_crud_and_image_validation(
    api_client, sample_catalog, customer_user, admin_user
):
    prod_url = reverse("admin-product-list")
    assert api_client.get(prod_url).status_code == 401

    api_client.force_authenticate(user=customer_user)
    assert api_client.get(prod_url).status_code == 403

    api_client.force_authenticate(user=admin_user)
    assert admin_user.role == UserRole.ADMIN

    create_resp = api_client.post(
        prod_url,
        {
            "category": str(sample_catalog["parent"].id),
            "name": "Nordic Table Lamp",
            "description": "Minimalist table luminaire.",
            "brand": "Lumina",
            "base_price": "190.00",
            "variants": [
                {
                    "sku": "SKU-NORDIC-1",
                    "label": "Stone",
                    "price": "190.00",
                    "stock_qty": 8,
                    "is_default": True,
                }
            ],
        },
        format="json",
    )
    assert create_resp.status_code == 201
    created_id = create_resp.json()["id"]

    # Deleting a category with products returns 409 CONFLICT
    del_cat_resp = api_client.delete(
        reverse("admin-category-detail", kwargs={"pk": sample_catalog["parent"].id})
    )
    assert del_cat_resp.status_code == 409
    assert del_cat_resp.json()["error"]["code"] == "CONFLICT"

    # Valid PNG upload succeeds; invalid bytes fail
    upload_url = reverse("admin-product-upload-image", kwargs={"pk": created_id})
    bad_file = SimpleUploadedFile("fake.png", b"not-a-real-image", content_type="image/png")
    bad_upload = api_client.post(upload_url, {"image": bad_file}, format="multipart")
    assert bad_upload.status_code == 400

    buf = BytesIO()
    Image.new("RGB", (32, 32), color=(20, 40, 60)).save(buf, format="PNG")
    buf.seek(0)
    good_file = SimpleUploadedFile("lamp.png", buf.read(), content_type="image/png")
    good_upload = api_client.post(
        upload_url,
        {"image": good_file, "alt_text": "Nordic Lamp", "is_primary": "true"},
        format="multipart",
    )
    assert good_upload.status_code == 201
    image_id = good_upload.json()["id"]

    del_img = api_client.delete(
        reverse("admin-product-delete-image", kwargs={"pk": created_id, "image_id": image_id})
    )
    assert del_img.status_code == 204


def test_seed_catalog_command_is_idempotent():
    call_command("seed_catalog")
    first_cat_count = Category.objects.count()
    first_prod_count = Product.objects.count()

    call_command("seed_catalog")
    assert Category.objects.count() == first_cat_count == 4
    assert Product.objects.count() == first_prod_count == 7
