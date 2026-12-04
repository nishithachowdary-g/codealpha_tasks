import os
import subprocess
import sys
from unittest.mock import patch

import jwt
from django.conf import settings
from django.contrib.auth.models import User
from django.core.cache import cache
from django.db import IntegrityError, OperationalError, transaction
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle


class HealthEndpointTests(APITestCase):
    def setUp(self):
        cache.clear()

    def test_health_endpoint_returns_expected_response(self):
        response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.json(),
            {
                "status": "ok",
                "message": "RELAY backend is running",
                "database": "ok",
            },
        )

    def test_health_endpoint_returns_503_when_database_unavailable(self):
        with patch("myproject.users.views.connection.cursor") as mock_cursor:
            mock_cursor.return_value.__enter__.return_value.execute.side_effect = OperationalError(
                "postgres://user:secret_password@db:5432/relay connection failed"
            )
            response = self.client.get("/api/health/")

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(
            response.json(),
            {
                "status": "error",
                "message": "Database unavailable",
                "database": "unavailable",
            },
        )
        self.assertNotIn("secret_password", response.content.decode("utf-8"))


class AuthenticationAPITests(APITestCase):
    def setUp(self):
        cache.clear()
        self.valid_password = "RelayTestPass#2026"
        self.register_payload = {
            "username": "alice",
            "email": "alice@example.com",
            "password1": self.valid_password,
            "password2": self.valid_password,
        }

    def _decode_jwt(self, token_str: str) -> dict:
        return jwt.decode(
            token_str,
            settings.JWT_SECRET,
            algorithms=[settings.SIMPLE_JWT["ALGORITHM"]],
        )

    def test_register_valid_user_hashes_password_and_returns_jwt_with_claims(self):
        response = self.client.post("/api/register/", self.register_payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        data = response.json()
        self.assertIn("user", data)
        self.assertIn("access", data)
        self.assertIn("refresh", data)
        self.assertNotIn("password", data["user"])

        user = User.objects.get(username="alice")
        self.assertNotEqual(user.password, self.valid_password)
        self.assertTrue(user.password.startswith("pbkdf2_"))
        self.assertTrue(user.check_password(self.valid_password))

        self.assertEqual(
            data["user"],
            {
                "id": user.id,
                "username": "alice",
                "email": "alice@example.com",
                "role": "attendee",
            },
        )

        access_claims = self._decode_jwt(data["access"])
        refresh_claims = self._decode_jwt(data["refresh"])
        for claims in (access_claims, refresh_claims):
            self.assertEqual(claims["userId"], str(user.id))
            self.assertEqual(claims["username"], "alice")
            self.assertEqual(claims["role"], "attendee")

    def test_register_rejects_weak_password(self):
        payload = {
            "username": "weakuser",
            "email": "weak@example.com",
            "password1": "123",
            "password2": "123",
        }
        response = self.client.post("/api/register/", payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("password", response.json())
        self.assertFalse(User.objects.filter(username="weakuser").exists())

    def test_register_rejects_mismatched_passwords(self):
        payload = {
            "username": "mismatchuser",
            "email": "mismatch@example.com",
            "password1": self.valid_password,
            "password2": "DifferentPass#2026",
        }
        response = self.client.post("/api/register/", payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("password", response.json())
        self.assertFalse(User.objects.filter(username="mismatchuser").exists())

    def test_register_normalizes_email_and_rejects_case_insensitive_duplicate(self):
        first_payload = {
            "username": "casealice",
            "email": "  Alice.MixedCase@Example.COM ",
            "password1": self.valid_password,
            "password2": self.valid_password,
        }
        first_response = self.client.post("/api/register/", first_payload, format="json")
        self.assertEqual(first_response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(username="casealice")
        self.assertEqual(user.email, "alice.mixedcase@example.com")
        self.assertEqual(first_response.json()["user"]["email"], "alice.mixedcase@example.com")

        duplicate_payload = {
            "username": "otheruser",
            "email": "ALICE.MIXEDCASE@example.com",
            "password1": self.valid_password,
            "password2": self.valid_password,
        }
        dup_response = self.client.post("/api/register/", duplicate_payload, format="json")
        self.assertEqual(dup_response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", dup_response.json())
        self.assertFalse(User.objects.filter(username="otheruser").exists())

    def test_register_handles_database_integrity_error_without_500(self):
        with patch("myproject.users.serializers.User.objects.create_user") as mock_create:
            mock_create.side_effect = IntegrityError("UNIQUE constraint failed")
            response = self.client.post("/api/register/", self.register_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_login_with_registered_credentials_issues_jwt_with_claims(self):
        reg_response = self.client.post("/api/register/", self.register_payload, format="json")
        self.assertEqual(reg_response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(username="alice")

        login_response = self.client.post(
            "/api/token/",
            {"username": "alice", "password": self.valid_password},
            format="json",
        )
        self.assertEqual(login_response.status_code, status.HTTP_200_OK)

        tokens = login_response.json()
        self.assertIn("access", tokens)
        self.assertIn("refresh", tokens)

        access_claims = self._decode_jwt(tokens["access"])
        refresh_claims = self._decode_jwt(tokens["refresh"])
        for claims in (access_claims, refresh_claims):
            self.assertEqual(claims["userId"], str(user.id))
            self.assertEqual(claims["username"], "alice")
            self.assertEqual(claims["role"], "attendee")

    def test_login_for_staff_user_sets_host_role_claim(self):
        staff = User.objects.create_user(
            username="hostuser",
            email="host@example.com",
            password=self.valid_password,
            is_staff=True,
        )
        response = self.client.post(
            "/api/token/",
            {"username": "hostuser", "password": self.valid_password},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        access_claims = self._decode_jwt(response.json()["access"])
        self.assertEqual(access_claims["userId"], str(staff.id))
        self.assertEqual(access_claims["username"], "hostuser")
        self.assertEqual(access_claims["role"], "host")

    def test_login_rejects_incorrect_credentials(self):
        User.objects.create_user(
            username="alice",
            email="alice@example.com",
            password=self.valid_password,
        )
        response = self.client.post(
            "/api/token/",
            {"username": "alice", "password": "WrongPassword#999"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_token_refresh_rotates_tokens_and_preserves_claims(self):
        user = User.objects.create_user(
            username="refresher",
            email="refresher@example.com",
            password=self.valid_password,
        )
        login_response = self.client.post(
            "/api/token/",
            {"username": "refresher", "password": self.valid_password},
            format="json",
        )
        self.assertEqual(login_response.status_code, status.HTTP_200_OK)
        refresh_token = login_response.json()["refresh"]

        refresh_response = self.client.post(
            "/api/token/refresh/",
            {"refresh": refresh_token},
            format="json",
        )
        self.assertEqual(refresh_response.status_code, status.HTTP_200_OK)
        refreshed = refresh_response.json()
        self.assertIn("access", refreshed)
        self.assertIn("refresh", refreshed)

        access_claims = self._decode_jwt(refreshed["access"])
        self.assertEqual(access_claims["userId"], str(user.id))
        self.assertEqual(access_claims["username"], "refresher")
        self.assertEqual(access_claims["role"], "attendee")

    @override_settings(DEBUG=False)
    def test_health_endpoint_works_with_debug_false_when_allowed_hosts_set(self):
        with override_settings(ALLOWED_HOSTS=["testserver"]):
            response = self.client.get("/api/health/")
            self.assertEqual(response.status_code, status.HTTP_200_OK)


class SecurityAndThrottlingTests(APITestCase):
    def setUp(self):
        cache.clear()

    def tearDown(self):
        cache.clear()

    def _run_settings_import(self, env_overrides: dict) -> subprocess.CompletedProcess:
        env = dict(os.environ)
        env.update(env_overrides)
        backend_dir = str(settings.BASE_DIR)
        script = (
            "import sys; "
            f"sys.path.insert(0, {backend_dir!r}); "
            "import myproject.settings as s; "
            "print('OK', s.SECURE_SSL_REDIRECT, getattr(s, 'SECURE_HSTS_SECONDS', 0), s.SESSION_COOKIE_SECURE, s.CSRF_COOKIE_SECURE)"
        )
        return subprocess.run(
            [sys.executable, "-c", script],
            env=env,
            capture_output=True,
            text=True,
        )

    def test_production_missing_jwt_secret_rejected(self):
        res = self._run_settings_import(
            {
                "DJANGO_DEBUG": "False",
                "DJANGO_SECRET_KEY": "a" * 50,
                "JWT_SECRET": "",
                "DJANGO_ALLOWED_HOSTS": "example.com",
            }
        )
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("ImproperlyConfigured", res.stderr)
        self.assertIn("JWT_SECRET", res.stderr)

    def test_production_short_jwt_secret_rejected(self):
        res = self._run_settings_import(
            {
                "DJANGO_DEBUG": "False",
                "DJANGO_SECRET_KEY": "a" * 50,
                "JWT_SECRET": "too-short-jwt-secret",
                "DJANGO_ALLOWED_HOSTS": "example.com",
            }
        )
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("ImproperlyConfigured", res.stderr)
        self.assertIn("at least 32 characters", res.stderr)

    def test_production_valid_secrets_enable_https_security_settings(self):
        res = self._run_settings_import(
            {
                "DJANGO_DEBUG": "False",
                "DJANGO_SECRET_KEY": "p" * 50,
                "JWT_SECRET": "q" * 40,
                "DJANGO_ALLOWED_HOSTS": "example.com",
            }
        )
        self.assertEqual(res.returncode, 0, msg=res.stderr)
        self.assertIn("OK True 31536000 True True", res.stdout)

    def test_development_configuration_keeps_http_functional(self):
        res = self._run_settings_import({"DJANGO_DEBUG": "True"})
        self.assertEqual(res.returncode, 0, msg=res.stderr)
        self.assertIn("OK False 0 False False", res.stdout)

    def test_anonymous_throttling_enforced_on_auth_endpoints(self):
        with patch.dict(AnonRateThrottle.THROTTLE_RATES, {"anon": "2/minute"}):
            for _ in range(2):
                res = self.client.post(
                    "/api/token/",
                    {"username": "nobody", "password": "wrong"},
                    format="json",
                )
                self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

            throttled = self.client.post(
                "/api/token/",
                {"username": "nobody", "password": "wrong"},
                format="json",
            )
            self.assertEqual(throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_authenticated_throttling_enforced(self):
        user = User.objects.create_user(
            username="throttled_user",
            email="throttled@example.com",
            password="RelayTestPass#2026",
        )
        self.client.force_authenticate(user=user)

        with patch.dict(UserRateThrottle.THROTTLE_RATES, {"user": "2/minute"}):
            for _ in range(2):
                res = self.client.get("/api/health/")
                self.assertEqual(res.status_code, status.HTTP_200_OK)

            throttled = self.client.get("/api/health/")
            self.assertEqual(throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_login_scoped_throttle_allows_10_and_blocks_11th(self):
        for _ in range(10):
            res = self.client.post(
                "/api/token/",
                {"username": "nobody", "password": "wrong"},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

        throttled = self.client.post(
            "/api/token/",
            {"username": "nobody", "password": "wrong"},
            format="json",
        )
        self.assertEqual(throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_register_scoped_throttle_allows_10_and_blocks_11th(self):
        for idx in range(10):
            res = self.client.post(
                "/api/register/",
                {
                    "username": f"user_{idx}",
                    "email": f"user_{idx}@example.com",
                    "password1": "RelayTestPass#2026",
                    "password2": "DifferentPass#2026",
                },
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

        throttled = self.client.post(
            "/api/register/",
            {
                "username": "user_10",
                "email": "user_10@example.com",
                "password1": "RelayTestPass#2026",
                "password2": "DifferentPass#2026",
            },
            format="json",
        )
        self.assertEqual(throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_database_enforces_case_insensitive_email_uniqueness(self):
        User.objects.create_user(
            username="dbuser1",
            email="Unique.Person@Example.COM",
            password="RelayTestPass#2026",
        )

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.create_user(
                    username="dbuser2",
                    email="unique.person@example.com",
                    password="RelayTestPass#2026",
                )

        other = User.objects.create_user(
            username="dbuser3",
            email="other.person@example.com",
            password="RelayTestPass#2026",
        )
        self.assertEqual(other.email, "other.person@example.com")

    def test_database_allows_multiple_empty_emails(self):
        u1 = User.objects.create_user(
            username="empty1",
            email="",
            password="RelayTestPass#2026",
        )
        u2 = User.objects.create_user(
            username="empty2",
            email="",
            password="RelayTestPass#2026",
        )
        self.assertEqual(u1.email, "")
        self.assertEqual(u2.email, "")

    def test_authenticated_logout_blacklists_refresh_token(self):
        payload = {
            "username": "alice_logout",
            "email": "alice_logout@example.com",
            "password1": "RelayTestPass#2026",
            "password2": "RelayTestPass#2026",
        }
        reg = self.client.post("/api/register/", payload, format="json")
        self.assertEqual(reg.status_code, status.HTTP_201_CREATED)
        tokens = reg.json()

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
        logout_res = self.client.post(
            "/api/logout/",
            {"refresh": tokens["refresh"]},
            format="json",
        )
        self.assertEqual(logout_res.status_code, status.HTTP_200_OK)

        # Blacklisted refresh token cannot be used to refresh
        self.client.credentials()
        refresh_res = self.client.post(
            "/api/token/refresh/",
            {"refresh": tokens["refresh"]},
            format="json",
        )
        self.assertEqual(refresh_res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_logout_requires_authentication(self):
        res = self.client.post("/api/logout/", {"refresh": "some-token"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_logout_rejects_missing_or_malformed_refresh_token(self):
        user = User.objects.create_user(
            username="logoutuser",
            email="logoutuser@example.com",
            password="RelayTestPass#2026",
        )
        self.client.force_authenticate(user=user)

        missing_res = self.client.post("/api/logout/", {}, format="json")
        self.assertEqual(missing_res.status_code, status.HTTP_400_BAD_REQUEST)

        malformed_res = self.client.post(
            "/api/logout/",
            {"refresh": "not-a-valid-jwt"},
            format="json",
        )
        self.assertEqual(malformed_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertNotIn("not-a-valid-jwt", malformed_res.content.decode("utf-8"))

    def test_logout_rejects_cross_user_refresh_token_without_blacklisting(self):
        alice_payload = {
            "username": "alice_cross",
            "email": "alice_cross@example.com",
            "password1": "RelayTestPass#2026",
            "password2": "RelayTestPass#2026",
        }
        alice_reg = self.client.post("/api/register/", alice_payload, format="json")
        self.assertEqual(alice_reg.status_code, status.HTTP_201_CREATED)
        alice_tokens = alice_reg.json()

        bob_reg = self.client.post(
            "/api/register/",
            {
                "username": "bob_cross",
                "email": "bob_cross@example.com",
                "password1": "RelayTestPass#2026",
                "password2": "RelayTestPass#2026",
            },
            format="json",
        )
        self.assertEqual(bob_reg.status_code, status.HTTP_201_CREATED)
        bob_tokens = bob_reg.json()

        # Alice attempts to blacklist Bob's refresh token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {alice_tokens['access']}")
        cross_res = self.client.post(
            "/api/logout/",
            {"refresh": bob_tokens["refresh"]},
            format="json",
        )
        self.assertEqual(cross_res.status_code, status.HTTP_403_FORBIDDEN)

        # Bob's refresh token must still work
        self.client.credentials()
        bob_refresh = self.client.post(
            "/api/token/refresh/",
            {"refresh": bob_tokens["refresh"]},
            format="json",
        )
        self.assertEqual(bob_refresh.status_code, status.HTTP_200_OK)
