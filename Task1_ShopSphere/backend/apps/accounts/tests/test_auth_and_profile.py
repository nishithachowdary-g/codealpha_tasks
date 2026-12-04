"""Tests for registration, JWT cookie login/refresh/logout, profile, and addresses."""

import pytest
from django.conf import settings
from django.core.cache import cache
from django.core.management import call_command
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import Address, User, UserRole
from apps.common.throttles import LoginRateThrottle

pytestmark = pytest.mark.django_db


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="alice@example.com",
        password="StrongPassword!123",
        first_name="Alice",
        last_name="Carter",
    )


def test_register_creates_customer_with_argon2_and_refresh_cookie(api_client):
    payload = {
        "email": "NewUser@Example.com",
        "password": "StrongPassword!123",
        "first_name": "Nova",
        "last_name": "Reed",
        "role": "ADMIN",  # Must be ignored to prevent privilege escalation
    }
    response = api_client.post(reverse("auth-register"), payload, format="json")

    assert response.status_code == 201
    data = response.json()
    assert "access" in data
    assert data["user"]["email"] == "newuser@example.com"
    assert data["user"]["role"] == UserRole.CUSTOMER
    assert settings.AUTH_REFRESH_COOKIE_NAME in response.cookies
    assert response.cookies[settings.AUTH_REFRESH_COOKIE_NAME]["httponly"]

    created = User.objects.get(email="newuser@example.com")
    assert created.password.startswith("argon2")
    assert created.role == UserRole.CUSTOMER


def test_duplicate_email_register_returns_standard_error_envelope(api_client, customer_user):
    response = api_client.post(
        reverse("auth-register"),
        {
            "email": "ALICE@example.com",
            "password": "StrongPassword!123",
            "first_name": "Alice",
            "last_name": "Duplicate",
        },
        format="json",
    )

    assert response.status_code == 400
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "email" in body["error"]["details"]


def test_login_refresh_rotation_and_logout_blacklist(api_client, customer_user):
    login_resp = api_client.post(
        reverse("auth-login"),
        {"email": "alice@example.com", "password": "StrongPassword!123"},
        format="json",
    )
    assert login_resp.status_code == 200
    initial_refresh = login_resp.cookies[settings.AUTH_REFRESH_COOKIE_NAME].value
    assert "access" in login_resp.json()

    # Rotate refresh token using HttpOnly cookie
    api_client.cookies[settings.AUTH_REFRESH_COOKIE_NAME] = initial_refresh
    refresh_resp = api_client.post(reverse("auth-refresh"))
    assert refresh_resp.status_code == 200
    rotated_refresh = refresh_resp.cookies[settings.AUTH_REFRESH_COOKIE_NAME].value
    assert rotated_refresh != initial_refresh
    assert "access" in refresh_resp.json()

    # Reusing the blacklisted initial refresh token must fail
    api_client.cookies[settings.AUTH_REFRESH_COOKIE_NAME] = initial_refresh
    reuse_resp = api_client.post(reverse("auth-refresh"))
    assert reuse_resp.status_code == 401

    # Logout blacklists the current refresh token and clears cookie
    api_client.cookies[settings.AUTH_REFRESH_COOKIE_NAME] = rotated_refresh
    logout_resp = api_client.post(reverse("auth-logout"))
    assert logout_resp.status_code == 200
    assert logout_resp.cookies[settings.AUTH_REFRESH_COOKIE_NAME].value == ""

    api_client.cookies[settings.AUTH_REFRESH_COOKIE_NAME] = rotated_refresh
    after_logout_resp = api_client.post(reverse("auth-refresh"))
    assert after_logout_resp.status_code == 401


def test_refresh_with_deleted_user_returns_401_and_clears_cookie(api_client, customer_user):
    login_resp = api_client.post(
        reverse("auth-login"),
        {"email": "alice@example.com", "password": "StrongPassword!123"},
        format="json",
    )
    refresh_val = login_resp.cookies[settings.AUTH_REFRESH_COOKIE_NAME].value
    customer_user.delete()

    api_client.cookies[settings.AUTH_REFRESH_COOKIE_NAME] = refresh_val
    resp = api_client.post(reverse("auth-refresh"))
    assert resp.status_code == 401
    assert resp.cookies[settings.AUTH_REFRESH_COOKIE_NAME].value == ""


def test_login_rejects_inactive_user(api_client, customer_user):
    customer_user.is_active = False
    customer_user.save(update_fields=["is_active"])

    response = api_client.post(
        reverse("auth-login"),
        {"email": "alice@example.com", "password": "StrongPassword!123"},
        format="json",
    )
    assert response.status_code == 400


def test_me_profile_requires_auth_and_blocks_role_escalation(api_client, customer_user):
    anon_resp = api_client.get(reverse("auth-me"))
    assert anon_resp.status_code == 401

    api_client.force_authenticate(user=customer_user)
    patch_resp = api_client.patch(
        reverse("auth-me"),
        {"first_name": "Alicia", "role": "ADMIN"},
        format="json",
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["first_name"] == "Alicia"
    assert patch_resp.json()["role"] == UserRole.CUSTOMER


def test_change_password_and_verify_login(api_client, customer_user):
    api_client.force_authenticate(user=customer_user)
    bad_resp = api_client.post(
        reverse("auth-change-password"),
        {"current_password": "WrongPassword!1", "new_password": "AnotherStrongPassword!99"},
        format="json",
    )
    assert bad_resp.status_code == 400

    ok_resp = api_client.post(
        reverse("auth-change-password"),
        {"current_password": "StrongPassword!123", "new_password": "AnotherStrongPassword!99"},
        format="json",
    )
    assert ok_resp.status_code == 200

    api_client.force_authenticate(user=None)
    login_resp = api_client.post(
        reverse("auth-login"),
        {"email": "alice@example.com", "password": "AnotherStrongPassword!99"},
        format="json",
    )
    assert login_resp.status_code == 200


def test_address_crud_default_switching_and_idor_protection(api_client, customer_user):
    other_user = User.objects.create_user(
        email="bob@example.com",
        password="StrongPassword!123",
        first_name="Bob",
        last_name="Stone",
    )
    other_addr = Address.objects.create(
        user=other_user,
        label="Work",
        full_name="Bob Stone",
        phone="555-0100",
        line1="99 Pine St",
        city="Seattle",
        state="WA",
        postal_code="98101",
        country="US",
        is_default=True,
    )

    api_client.force_authenticate(user=customer_user)
    first = api_client.post(
        reverse("address-list"),
        {
            "label": "Home",
            "full_name": "Alice Carter",
            "phone": "555-0101",
            "line1": "10 Oak Ave",
            "city": "Austin",
            "state": "TX",
            "postal_code": "78701",
            "country": "us",
        },
        format="json",
    )
    assert first.status_code == 201
    assert first.json()["is_default"] is True
    assert first.json()["country"] == "US"

    second = api_client.post(
        reverse("address-list"),
        {
            "label": "Studio",
            "full_name": "Alice Carter",
            "phone": "555-0101",
            "line1": "20 Elm St",
            "city": "Austin",
            "state": "TX",
            "postal_code": "78702",
            "country": "US",
            "is_default": True,
        },
        format="json",
    )
    assert second.status_code == 201
    assert Address.objects.filter(user=customer_user, is_default=True).count() == 1

    # IDOR check: Alice cannot access Bob's address
    idor_resp = api_client.get(reverse("address-detail", kwargs={"pk": other_addr.id}))
    assert idor_resp.status_code == 404


def test_login_rate_throttle_enforced(api_client, customer_user, monkeypatch):
    cache.clear()
    monkeypatch.setitem(LoginRateThrottle.THROTTLE_RATES, "auth_login", "2/min")
    for _ in range(2):
        api_client.post(
            reverse("auth-login"),
            {"email": "alice@example.com", "password": "wrong"},
            format="json",
        )
    throttled = api_client.post(
        reverse("auth-login"),
        {"email": "alice@example.com", "password": "wrong"},
        format="json",
    )
    assert throttled.status_code == 429
    assert throttled.json()["error"]["code"] == "THROTTLED"


def test_bootstrap_admin_command_is_idempotent(monkeypatch):
    monkeypatch.setenv("DJANGO_SUPERUSER_EMAIL", "studio-boss@example.com")
    monkeypatch.setenv("DJANGO_SUPERUSER_PASSWORD", "VeryStrongAdminPass!2026")
    monkeypatch.setenv("DJANGO_SUPERUSER_FIRST_NAME", "Studio")
    monkeypatch.setenv("DJANGO_SUPERUSER_LAST_NAME", "Lead")

    call_command("bootstrap_admin")
    call_command("bootstrap_admin")

    assert User.objects.filter(email="studio-boss@example.com").count() == 1
    admin = User.objects.get(email="studio-boss@example.com")
    assert admin.role == UserRole.ADMIN
    assert admin.is_staff is True
    assert admin.is_superuser is True
    assert admin.check_password("VeryStrongAdminPass!2026")
