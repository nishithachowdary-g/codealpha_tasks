"""Production settings for ShopSphere."""

from urllib.parse import unquote, urlparse

from decouple import Csv
from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import MIDDLEWARE as BASE_MIDDLEWARE
from .base import config

DEBUG = config("DJANGO_DEBUG", default=False, cast=bool)
if DEBUG:
    raise ImproperlyConfigured("DJANGO_DEBUG must be False in production.")

MIDDLEWARE = [
    BASE_MIDDLEWARE[0],
    "whitenoise.middleware.WhiteNoiseMiddleware",
    *BASE_MIDDLEWARE[1:],
]

SECRET_KEY = config("DJANGO_SECRET_KEY", default="")
if not SECRET_KEY or SECRET_KEY.startswith("unsafe-") or len(SECRET_KEY) < 32:
    raise ImproperlyConfigured("A strong DJANGO_SECRET_KEY (>=32 chars) is required in production.")

ALLOWED_HOSTS = config("DJANGO_ALLOWED_HOSTS", cast=Csv())

_database_url = config("DATABASE_URL", default="")
if _database_url:
    _parsed = urlparse(_database_url)
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": _parsed.path.lstrip("/"),
            "USER": unquote(_parsed.username or ""),
            "PASSWORD": unquote(_parsed.password or ""),
            "HOST": _parsed.hostname or "",
            "PORT": str(_parsed.port or 5432),
            "CONN_MAX_AGE": 60,
            "OPTIONS": {"sslmode": config("DB_SSLMODE", default="require")},
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": config("DB_NAME"),
            "USER": config("DB_USER"),
            "PASSWORD": config("DB_PASSWORD"),
            "HOST": config("DB_HOST"),
            "PORT": config("DB_PORT", default="5432"),
            "CONN_MAX_AGE": 60,
            "OPTIONS": {"sslmode": config("DB_SSLMODE", default="require")},
        }
    }

CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = config("CORS_ALLOWED_ORIGINS", cast=Csv())
CSRF_TRUSTED_ORIGINS = config("CSRF_TRUSTED_ORIGINS", cast=Csv())
if "*" in CORS_ALLOWED_ORIGINS:
    raise ImproperlyConfigured("Wildcard '*' is not allowed in CORS_ALLOWED_ORIGINS.")

AUTH_COOKIE_SECURE = True
AUTH_COOKIE_SAMESITE = config("COOKIE_SAMESITE", default="None")
SESSION_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_SECURE = True
SECURE_SSL_REDIRECT = config("SECURE_SSL_REDIRECT", default=True, cast=bool)
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_BROWSER_XSS_FILTER = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
X_FRAME_OPTIONS = "DENY"
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

STORAGES = {
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
}

SERVE_MEDIA = config("SERVE_MEDIA", default=False, cast=bool)
PAYMENT_SANDBOX_MODE = False
CATALOG_BOOTSTRAP_ENABLED = config("CATALOG_BOOTSTRAP_ENABLED", default=False, cast=bool)
CATALOG_BOOTSTRAP_SECRET = config("CATALOG_BOOTSTRAP_SECRET", default="")
