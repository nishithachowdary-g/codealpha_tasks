"""Test settings for ShopSphere."""

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import BASE_DIR, REST_FRAMEWORK, config

DEBUG = False
SECRET_KEY = "test-only-secret-key-not-used-in-production-32bytes"
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]

USE_POSTGRES_FOR_TESTS = config("TEST_USE_POSTGRES", default=False, cast=bool)

if USE_POSTGRES_FOR_TESTS:
    db_name = config("DB_NAME", default="shopsphere")
    db_user = config("DB_USER", default="")
    db_password = config("DB_PASSWORD", default="")
    if not db_user or not db_password or db_password.startswith("replace-with-"):
        raise ImproperlyConfigured(
            "TEST_USE_POSTGRES=True requires real DB_USER and DB_PASSWORD in .env or environment."
        )
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": db_name,
            "USER": db_user,
            "PASSWORD": db_password,
            "HOST": config("DB_HOST", default="127.0.0.1"),
            "PORT": config("DB_PORT", default="5432"),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": ":memory:",
        }
    }

MEDIA_ROOT = BASE_DIR / ".test_media"
MAILERS = {
    "default": {
        "BACKEND": "django.core.mail.backends.locmem.EmailBackend",
    }
}

PAYMENT_SANDBOX_MODE = True

# Disable global throttling in tests by default; throttle tests override explicitly.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_THROTTLE_CLASSES": [],
}
