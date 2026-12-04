"""PostgreSQL tests for one-time gated production catalog bootstrap endpoint."""

import importlib
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.apps import apps as django_apps
from django.core.cache import cache
from django.db import connections
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.catalog.models import CatalogBootstrapState, Category, Product, ProductImage
from apps.common.models import AdminAuditLog
from apps.common.throttles import CatalogBootstrapThrottle

_seed_migration = importlib.import_module(
    "apps.catalog.migrations.0004_seed_catalog_bootstrap_singleton"
)

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _ensure_clean_bootstrap_singleton(db):
    """Ensure singleton exists via data-migration function cleanly even across --reuse-db runs."""
    cache.clear()
    _seed_migration.create_bootstrap_singleton(django_apps, None)
    CatalogBootstrapState.objects.filter(singleton_key=1).update(
        completed_at=None, completed_by=None
    )
    yield
    cache.clear()
    _seed_migration.create_bootstrap_singleton(django_apps, None)
    CatalogBootstrapState.objects.filter(singleton_key=1).update(
        completed_at=None, completed_by=None
    )

STRONG_SECRET = "s3cure-onetime-catalog-bootstrap-token-2026-xyz"


@pytest.fixture
def bootstrap_url() -> str:
    return reverse("admin-catalog-bootstrap-seed")


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_superuser(
        email="bootstrap-admin@example.com",
        password="StrongAdminPassword!123",
        first_name="Studio",
        last_name="Admin",
    )


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="bootstrap-customer@example.com",
        password="StrongCustomerPassword!123",
        first_name="Sam",
        last_name="Buyer",
        role=UserRole.CUSTOMER,
    )


def _obtain_jwt(client: APIClient, email: str, password: str) -> str:
    resp = client.post(
        reverse("auth-login"),
        {"email": email, "password": password},
        format="json",
    )
    assert resp.status_code == 200
    return resp.json()["access"]


def test_bootstrap_returns_404_when_disabled_by_default(
    bootstrap_url: str, admin_user: User, customer_user: User
):
    anon_client = APIClient()
    assert anon_client.post(bootstrap_url).status_code == 404

    cust_client = APIClient()
    cust_token = _obtain_jwt(
        cust_client, "bootstrap-customer@example.com", "StrongCustomerPassword!123"
    )
    cust_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    assert (
        cust_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET).status_code
        == 404
    )

    with override_settings(
        CATALOG_BOOTSTRAP_ENABLED=False,
        CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
    ):
        admin_client = APIClient()
        admin_token = _obtain_jwt(
            admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
        )
        admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")
        resp = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)
        assert resp.status_code == 404
        assert Product.objects.count() == 0


@override_settings(
    CATALOG_BOOTSTRAP_ENABLED=True,
    CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
)
def test_bootstrap_requires_active_admin_jwt_and_valid_secret(
    bootstrap_url: str, admin_user: User, customer_user: User
):
    # Anonymous user -> 401
    anon_client = APIClient()
    assert (
        anon_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET).status_code
        == 401
    )

    # Customer JWT -> 403
    cust_client = APIClient()
    cust_token = _obtain_jwt(
        cust_client, "bootstrap-customer@example.com", "StrongCustomerPassword!123"
    )
    cust_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    assert (
        cust_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET).status_code
        == 403
    )

    # Active admin JWT with missing or wrong secret -> 403
    admin_client = APIClient()
    admin_token = _obtain_jwt(
        admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
    )
    admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")

    missing_secret = admin_client.post(bootstrap_url)
    assert missing_secret.status_code == 403

    wrong_secret = admin_client.post(
        bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN="wrong-bootstrap-secret-value-1234567890"
    )
    assert wrong_secret.status_code == 403
    assert STRONG_SECRET not in wrong_secret.content.decode("utf-8")

    # Deactivated admin token -> refused
    admin_user.is_active = False
    admin_user.save(update_fields=["is_active"])
    inactive_resp = admin_client.post(
        bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET
    )
    assert inactive_resp.status_code in {401, 403}


@override_settings(CATALOG_BOOTSTRAP_ENABLED=True)
def test_bootstrap_rejects_short_or_placeholder_configured_secret(
    bootstrap_url: str, admin_user: User
):
    admin_client = APIClient()
    admin_token = _obtain_jwt(
        admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
    )
    admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")

    with override_settings(CATALOG_BOOTSTRAP_SECRET=""):
        empty_resp = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)
        assert empty_resp.status_code == 403

    with override_settings(CATALOG_BOOTSTRAP_SECRET="too-short"):
        short_resp = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN="too-short")
        assert short_resp.status_code == 403
        assert "32" not in short_resp.content.decode("utf-8")

    placeholder = "replace-with-a-real-32-char-bootstrap-secret"
    with override_settings(CATALOG_BOOTSTRAP_SECRET=placeholder):
        placeholder_resp = admin_client.post(
            bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=placeholder
        )
        assert placeholder_resp.status_code == 403


@override_settings(
    CATALOG_BOOTSTRAP_ENABLED=True,
    CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
)
def test_bootstrap_fails_closed_if_singleton_record_missing(
    bootstrap_url: str, admin_user: User
):
    assert CatalogBootstrapState.objects.filter(singleton_key=1).exists()
    CatalogBootstrapState.objects.all().delete()

    admin_client = APIClient()
    admin_token = _obtain_jwt(
        admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
    )
    admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")

    resp = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)
    assert resp.status_code == 409
    assert Product.objects.count() == 0
    assert not CatalogBootstrapState.objects.exists()


@override_settings(
    CATALOG_BOOTSTRAP_ENABLED=True,
    CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
)
def test_bootstrap_refuses_when_catalog_already_populated(
    bootstrap_url: str, admin_user: User
):
    cat = Category.objects.create(name="Existing", slug="existing")
    Product.objects.create(
        category=cat,
        name="Existing Item",
        slug="existing-item",
        description="Already in catalog.",
        base_price=Decimal("50.00"),
    )

    admin_client = APIClient()
    admin_token = _obtain_jwt(
        admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
    )
    admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")

    resp = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)
    assert resp.status_code == 409
    state = CatalogBootstrapState.objects.get(singleton_key=1)
    assert state.completed_at is None
    assert not AdminAuditLog.objects.filter(action="CATALOG_BOOTSTRAP_EXECUTED").exists()


@override_settings(
    CATALOG_BOOTSTRAP_ENABLED=True,
    CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
)
def test_bootstrap_rolls_back_and_sanitizes_errors_on_failure(
    bootstrap_url: str, admin_user: User, caplog
):
    admin_client = APIClient()
    admin_token = _obtain_jwt(
        admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
    )
    admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")

    def failing_seed(*args, **kwargs):
        Category.objects.create(name="Partial Category", slug="partial-category")
        raise RuntimeError(
            "FATAL: postgresql://shopsphere_app:TopSecretDbPass!@10.0.0.5:5432/shopsphere"
        )

    with (
        caplog.at_level(logging.ERROR),
        patch("apps.catalog.bootstrap.call_command", side_effect=failing_seed),
    ):
        resp = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)

    assert resp.status_code == 500
    body_text = resp.content.decode("utf-8")
    assert "TopSecretDbPass" not in body_text
    assert "postgresql://" not in body_text
    assert STRONG_SECRET not in body_text
    assert resp.json()["error"]["code"] == "CATALOG_BOOTSTRAP_FAILED"

    log_text = "\n".join(rec.getMessage() for rec in caplog.records)
    assert "TopSecretDbPass" not in log_text
    assert STRONG_SECRET not in log_text

    # Entire DB transaction rolled back cleanly
    assert Category.objects.count() == 0
    assert Product.objects.count() == 0
    state = CatalogBootstrapState.objects.get(singleton_key=1)
    assert state.completed_at is None
    assert not AdminAuditLog.objects.filter(action="CATALOG_BOOTSTRAP_EXECUTED").exists()


@override_settings(
    CATALOG_BOOTSTRAP_ENABLED=True,
    CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
)
def test_bootstrap_succeeds_locks_self_and_records_audit_log(
    bootstrap_url: str, admin_user: User
):
    admin_client = APIClient()
    admin_token = _obtain_jwt(
        admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
    )
    admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")

    first = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)
    assert first.status_code == 201
    payload = first.json()
    assert payload == {
        "status": "seeded",
        "categories": 4,
        "products": 7,
        "bootstrap_locked": True,
    }
    assert Category.objects.count() == 4
    assert Product.objects.count() == 7
    assert ProductImage.objects.count() == 7

    state = CatalogBootstrapState.objects.get(singleton_key=1)
    assert state.completed_at is not None
    assert state.completed_by_id == admin_user.id

    audit = AdminAuditLog.objects.get(action="CATALOG_BOOTSTRAP_EXECUTED")
    assert audit.actor_id == admin_user.id
    assert audit.metadata["products_count"] == 7
    assert STRONG_SECRET not in str(audit.metadata)

    # Duplicate execution immediately refused by DB lock + populated catalog check
    second = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)
    assert second.status_code == 409
    assert AdminAuditLog.objects.filter(action="CATALOG_BOOTSTRAP_EXECUTED").count() == 1


@pytest.mark.django_db(transaction=True)
@override_settings(
    CATALOG_BOOTSTRAP_ENABLED=True,
    CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
)
def test_bootstrap_concurrent_multi_worker_requests_execute_strictly_once(
    bootstrap_url: str,
):
    # Ensure pristine state for PostgreSQL row-lock concurrency check
    AdminAuditLog.objects.filter(action="CATALOG_BOOTSTRAP_EXECUTED").delete()
    Product.objects.all().delete()
    Category.objects.all().delete()
    state, _ = CatalogBootstrapState.objects.get_or_create(singleton_key=1)
    state.completed_at = None
    state.completed_by = None
    state.save()

    admin = User.objects.create_superuser(
        email="concurrent-admin@example.com",
        password="StrongAdminPassword!123",
        first_name="Worker",
        last_name="Admin",
    )
    token_client = APIClient()
    jwt_token = _obtain_jwt(token_client, admin.email, "StrongAdminPassword!123")
    start_barrier = threading.Barrier(2)

    def worker_invoke(_idx: int) -> int:
        connections.close_all()
        try:
            client = APIClient()
            client.credentials(HTTP_AUTHORIZATION=f"Bearer {jwt_token}")
            start_barrier.wait(timeout=5)
            resp = client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN=STRONG_SECRET)
            return resp.status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(worker_invoke, [1, 2]))

    assert sorted(statuses) == [201, 409]
    assert Category.objects.count() == 4
    assert Product.objects.count() == 7
    assert AdminAuditLog.objects.filter(action="CATALOG_BOOTSTRAP_EXECUTED").count() == 1


@override_settings(
    CATALOG_BOOTSTRAP_ENABLED=True,
    CATALOG_BOOTSTRAP_SECRET=STRONG_SECRET,
)
def test_bootstrap_rate_throttle_enforced(bootstrap_url: str, admin_user: User, monkeypatch):
    from django.core.cache import cache

    cache.clear()
    monkeypatch.setattr(CatalogBootstrapThrottle, "THROTTLE_RATES", {"catalog_bootstrap": "1/hour"})
    admin_client = APIClient()
    admin_token = _obtain_jwt(
        admin_client, "bootstrap-admin@example.com", "StrongAdminPassword!123"
    )
    admin_client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")

    # Bypass test.py global throttle override temporarily using custom view throttle check
    first = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN="wrong-token-12345")
    assert first.status_code == 403

    throttled = admin_client.post(bootstrap_url, HTTP_X_CATALOG_BOOTSTRAP_TOKEN="wrong-token-12345")
    assert throttled.status_code == 429
