"""PostgreSQL tests for Admin Dashboard APIs, RBAC, order transitions, and production hardening."""

from datetime import timedelta
from decimal import Decimal
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.cart.services import add_item_to_cart
from apps.catalog.models import Category, Product, ProductVariant
from apps.common.models import AdminAuditLog
from apps.orders.models import OrderStatus, PaymentProvider, PaymentStatus
from apps.orders.payments import process_sandbox_payment
from apps.orders.services import create_order_from_cart

pytestmark = pytest.mark.django_db

SHIPPING = {
    "full_name": "Alice Carter",
    "phone": "555-0101",
    "line1": "10 Oak Ave",
    "city": "Austin",
    "state": "TX",
    "postal_code": "78701",
    "country": "US",
}


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="customer@example.com",
        password="StrongPassword!123",
        first_name="Sam",
        last_name="Buyer",
    )


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_user(
        email="manager@example.com",
        password="StrongPassword!123",
        first_name="Ada",
        last_name="Manager",
        role="ADMIN",
        is_staff=True,
    )


@pytest.fixture
def superuser() -> User:
    return User.objects.create_superuser(
        email="root@example.com",
        password="StrongPassword!123",
        first_name="Root",
        last_name="Admin",
    )


@pytest.fixture
def inventory_setup():
    cat = Category.objects.create(name="Lighting", slug="lighting")
    lamp = Product.objects.create(
        category=cat,
        name="Solis Lamp",
        slug="solis-lamp",
        brand="Atelier Lumina",
        description="Machined aluminum luminaire.",
        base_price=Decimal("250.00"),
    )
    v_ok = ProductVariant.objects.create(
        product=lamp,
        sku="SOL-OK",
        label="Obsidian",
        price=Decimal("250.00"),
        stock_qty=10,
        is_default=True,
    )
    v_low = ProductVariant.objects.create(
        product=lamp,
        sku="SOL-LOW",
        label="Brass",
        price=Decimal("260.00"),
        stock_qty=3,
        is_default=False,
    )
    orb = Product.objects.create(
        category=cat,
        name="Halo Orb",
        slug="halo-orb",
        brand="Atelier Lumina",
        description="Travertine orb.",
        base_price=Decimal("180.00"),
    )
    v_out = ProductVariant.objects.create(
        product=orb,
        sku="HAL-OUT",
        label="Travertine",
        price=Decimal("180.00"),
        stock_qty=0,
        is_default=True,
    )
    return {"cat": cat, "lamp": lamp, "orb": orb, "v_ok": v_ok, "v_low": v_low, "v_out": v_out}


def test_admin_endpoints_deny_anonymous_and_customers(api_client, customer_user):
    endpoints = [
        reverse("admin-stats"),
        reverse("admin-audit-logs"),
        reverse("admin-order-list"),
        reverse("admin-user-list"),
        reverse("admin-product-list"),
        reverse("admin-category-list"),
    ]
    for url in endpoints:
        assert api_client.get(url).status_code == 401

    api_client.force_authenticate(user=customer_user)
    for url in endpoints:
        assert api_client.get(url).status_code == 403


def test_admin_variant_crud_inventory_filters_and_image_patch(
    api_client, admin_user, inventory_setup
):
    api_client.force_authenticate(user=admin_user)
    lamp = inventory_setup["lamp"]
    orb = inventory_setup["orb"]
    v_out = inventory_setup["v_out"]

    # Stock status & category slug/UUID filters + exact non-doubled total_stock on search
    out_resp = api_client.get(reverse("admin-product-list"), {"stock_status": "out"})
    assert [p["slug"] for p in out_resp.json()["results"]] == ["halo-orb"]

    low_resp = api_client.get(reverse("admin-product-list"), {"stock_status": "low"})
    assert [p["slug"] for p in low_resp.json()["results"]] == ["solis-lamp"]
    assert low_resp.json()["results"][0]["total_stock"] == 13

    in_resp = api_client.get(reverse("admin-product-list"), {"stock_status": "in"})
    assert [p["slug"] for p in in_resp.json()["results"]] == ["solis-lamp"]

    cat_slug_resp = api_client.get(reverse("admin-product-list"), {"category": "lighting"})
    assert cat_slug_resp.status_code == 200
    assert cat_slug_resp.json()["count"] == 2

    search_resp = api_client.get(reverse("admin-product-list"), {"search": "Solis"})
    assert search_resp.status_code == 200
    assert search_resp.json()["results"][0]["total_stock"] == 13

    # Create a new variant and update its stock
    v_create = api_client.post(
        reverse("admin-product-create-variant", kwargs={"pk": lamp.id}),
        {
            "sku": "SOL-SLV",
            "label": "Silver",
            "price": "270.00",
            "stock_qty": 2,
            "is_default": False,
        },
        format="json",
    )
    assert v_create.status_code == 201
    new_vid = v_create.json()["id"]

    v_patch = api_client.patch(
        reverse("admin-product-manage-variant", kwargs={"pk": lamp.id, "variant_id": new_vid}),
        {"stock_qty": 15},
        format="json",
    )
    assert v_patch.status_code == 200
    assert v_patch.json()["stock_qty"] == 15

    # Cannot delete the sole remaining variant on Halo Orb
    sole_del = api_client.delete(
        reverse("admin-product-manage-variant", kwargs={"pk": orb.id, "variant_id": v_out.id})
    )
    assert sole_del.status_code == 400

    # Deleting extra variant succeeds
    ok_del = api_client.delete(
        reverse("admin-product-manage-variant", kwargs={"pk": lamp.id, "variant_id": new_vid})
    )
    assert ok_del.status_code == 204

    # Upload valid image then patch metadata/primary flag
    buf = BytesIO()
    Image.new("RGB", (24, 24), color=(30, 50, 70)).save(buf, format="PNG")
    buf.seek(0)
    up = api_client.post(
        reverse("admin-product-upload-image", kwargs={"pk": lamp.id}),
        {"image": SimpleUploadedFile("solis.png", buf.read(), content_type="image/png")},
        format="multipart",
    )
    assert up.status_code == 201
    img_id = up.json()["id"]

    img_patch = api_client.patch(
        reverse("admin-product-delete-image", kwargs={"pk": lamp.id, "image_id": img_id}),
        {"is_primary": True, "alt_text": "Solis Primary"},
        format="json",
    )
    assert img_patch.status_code == 200
    assert img_patch.json()["is_primary"] is True
    assert img_patch.json()["alt_text"] == "Solis Primary"
    assert AdminAuditLog.objects.filter(action="VARIANT_CREATED").exists()


def test_admin_order_transitions_validation_and_restock_on_cancel(
    api_client, admin_user, customer_user, inventory_setup
):
    v_ok = inventory_setup["v_ok"]  # stock 10
    add_item_to_cart(user=customer_user, variant_id=v_ok.id, quantity=2)
    order, _ = create_order_from_cart(
        user=customer_user,
        shipping_data=SHIPPING,
        payment_provider=PaymentProvider.SANDBOX_SIMULATOR,
    )
    tx = order.transactions.first()
    v_ok.refresh_from_db()
    assert v_ok.stock_qty == 8

    api_client.force_authenticate(user=admin_user)
    status_url = reverse("admin-order-update-status", kwargs={"order_number": order.order_number})

    # Cannot jump PENDING_PAYMENT -> SHIPPED, PAID, or blind REFUNDED directly via admin status API
    assert api_client.patch(status_url, {"status": "SHIPPED"}, format="json").status_code == 400
    assert api_client.patch(status_url, {"status": "PAID"}, format="json").status_code == 400
    blind_refund = api_client.patch(status_url, {"status": "REFUNDED"}, format="json")
    assert blind_refund.status_code == 400
    assert "without payment gateway confirmation" in blind_refund.json()["error"]["message"].lower()

    # Complete payment legitimately via sandbox simulator
    process_sandbox_payment(user=customer_user, transaction_id=tx.id, action="succeed")

    # Valid fulfillment transitions PAID -> PROCESSING -> SHIPPED -> DELIVERED
    r1 = api_client.patch(
        status_url, {"status": "PROCESSING", "note": "Packed at studio"}, format="json"
    )
    assert r1.status_code == 200
    assert r1.json()["status"] == OrderStatus.PROCESSING

    r2 = api_client.patch(status_url, {"status": "SHIPPED"}, format="json")
    assert r2.status_code == 200
    assert r2.json()["status"] == OrderStatus.SHIPPED

    # Cannot cancel once SHIPPED
    assert api_client.patch(status_url, {"status": "CANCELLED"}, format="json").status_code == 400

    # Second paid order cancelled by admin -> restores stock and marks REFUNDED
    add_item_to_cart(user=customer_user, variant_id=v_ok.id, quantity=3)
    order2, _ = create_order_from_cart(
        user=customer_user,
        shipping_data=SHIPPING,
        payment_provider=PaymentProvider.SANDBOX_SIMULATOR,
    )
    process_sandbox_payment(
        user=customer_user, transaction_id=order2.transactions.first().id, action="succeed"
    )
    v_ok.refresh_from_db()
    assert v_ok.stock_qty == 5

    cancel_resp = api_client.patch(
        reverse("admin-order-update-status", kwargs={"order_number": order2.order_number}),
        {"status": "CANCELLED", "note": "Customer requested cancel"},
        format="json",
    )
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["status"] == OrderStatus.CANCELLED
    assert cancel_resp.json()["payment_status"] == PaymentStatus.REFUNDED
    v_ok.refresh_from_db()
    assert v_ok.stock_qty == 8


def test_admin_customer_management_restrictions_and_stats_accuracy(
    api_client, admin_user, superuser, customer_user, inventory_setup
):
    v_ok = inventory_setup["v_ok"]
    add_item_to_cart(user=customer_user, variant_id=v_ok.id, quantity=1)
    order, _ = create_order_from_cart(
        user=customer_user,
        shipping_data=SHIPPING,
        payment_provider=PaymentProvider.SANDBOX_SIMULATOR,
    )
    process_sandbox_payment(
        user=customer_user, transaction_id=order.transactions.first().id, action="succeed"
    )

    api_client.force_authenticate(user=admin_user)

    # Customer list shows accurate paid order_count & total_spent
    users_resp = api_client.get(reverse("admin-user-list"), {"search": "customer@example.com"})
    assert users_resp.status_code == 200
    cust_row = users_resp.json()["results"][0]
    assert cust_row["order_count"] == 1
    assert Decimal(cust_row["total_spent"]) == order.total_amount

    # Cannot deactivate self or superuser
    self_patch = api_client.patch(
        reverse("admin-user-detail", kwargs={"pk": admin_user.id}),
        {"is_active": False},
        format="json",
    )
    assert self_patch.status_code == 400

    super_patch = api_client.patch(
        reverse("admin-user-detail", kwargs={"pk": superuser.id}),
        {"is_active": False},
        format="json",
    )
    assert super_patch.status_code == 403

    # Suspending customer works and writes audit log
    cust_patch = api_client.patch(
        reverse("admin-user-detail", kwargs={"pk": customer_user.id}),
        {"is_active": False, "role": "ADMIN"},  # role ignored by AdminUserUpdateSerializer
        format="json",
    )
    assert cust_patch.status_code == 200
    assert cust_patch.json()["is_active"] is False
    assert cust_patch.json()["role"] == "CUSTOMER"

    # Dashboard stats accuracy
    stats_resp = api_client.get(reverse("admin-stats"), {"days": 7})
    assert stats_resp.status_code == 200
    stats = stats_resp.json()
    assert Decimal(stats["overview"]["total_revenue"]) == order.total_amount
    assert stats["overview"]["paid_orders"] == 1
    assert stats["overview"]["low_stock_count"] == 1  # v_low has stock_qty=3
    assert stats["overview"]["out_of_stock_count"] == 1  # v_out has stock_qty=0
    assert len(stats["revenue_series"]) == 7
    assert len(stats["low_stock_alerts"]) == 2

    # Invalid date range rejected
    today = timezone.now().date()
    bad_range = api_client.get(
        reverse("admin-stats"),
        {"start_date": today.isoformat(), "end_date": (today - timedelta(days=5)).isoformat()},
    )
    assert bad_range.status_code == 400

    audit_resp = api_client.get(reverse("admin-audit-logs"))
    assert audit_resp.status_code == 200
    assert audit_resp.json()["count"] >= 1


def test_readiness_endpoint_and_live_stripe_key_rejection(
    api_client, customer_user, inventory_setup
):
    ready_resp = api_client.get(reverse("readiness-check"))
    assert ready_resp.status_code == 200
    assert ready_resp.json()["status"] == "ready"
    assert ready_resp.json()["migrations_applied"] is True

    api_client.force_authenticate(user=customer_user)
    add_item_to_cart(user=customer_user, variant_id=inventory_setup["v_ok"].id, quantity=1)
    with override_settings(STRIPE_SECRET_KEY="sk_live_not_allowed_in_sandbox"):
        resp = api_client.post(
            reverse("order-list-create"),
            {"shipping_address": SHIPPING, "payment_provider": PaymentProvider.STRIPE_SANDBOX},
            format="json",
        )
        assert resp.status_code == 400
        assert resp.json()["error"]["code"] == "PAYMENT_NOT_CONFIGURED"
