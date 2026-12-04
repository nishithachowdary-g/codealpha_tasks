import os
from datetime import timedelta
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from django.core.exceptions import ImproperlyConfigured

try:
    from dotenv import load_dotenv
except ImportError:  # Optional until backend requirements are installed
    load_dotenv = None

# packages/backend/
BASE_DIR = Path(__file__).resolve().parent.parent
# relay-monorepo/
MONOREPO_ROOT = BASE_DIR.parent.parent

if load_dotenv is not None:
    load_dotenv(MONOREPO_ROOT / ".env")

def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("true", "1", "yes")


DEBUG = _env_bool("DJANGO_DEBUG", True)

_DEFAULT_DJANGO_SECRET = "django-insecure-change-me"
_DEFAULT_JWT_SECRET = "signaling-secret"

SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", _DEFAULT_DJANGO_SECRET if DEBUG else "")
JWT_SECRET = os.getenv("JWT_SECRET", _DEFAULT_JWT_SECRET if DEBUG else "")

if not DEBUG:
    if (
        not SECRET_KEY
        or SECRET_KEY.startswith("change-me")
        or SECRET_KEY.startswith("django-insecure-")
        or len(SECRET_KEY) < 32
    ):
        raise ImproperlyConfigured(
            "DJANGO_SECRET_KEY must be at least 32 characters and not a default placeholder when DJANGO_DEBUG is False."
        )
    if (
        not JWT_SECRET
        or JWT_SECRET.startswith("change-me")
        or JWT_SECRET == _DEFAULT_JWT_SECRET
        or len(JWT_SECRET) < 32
    ):
        raise ImproperlyConfigured(
            "JWT_SECRET must be at least 32 characters and not a default placeholder when DJANGO_DEBUG is False."
        )

_raw_hosts = os.getenv("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1" if DEBUG else "")
ALLOWED_HOSTS = [host.strip() for host in _raw_hosts.split(",") if host.strip()]

if not DEBUG and not ALLOWED_HOSTS:
    raise ImproperlyConfigured(
        "DJANGO_ALLOWED_HOSTS must be configured when DJANGO_DEBUG is False."
    )


# Application definition

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "myproject.users",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "myproject.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "myproject.wsgi.application"


# Database
# PostgreSQL via DATABASE_URL when configured; otherwise preserve the existing
# local SQLite database at packages/db.sqlite3.

_database_url = os.getenv("DATABASE_URL", "").strip()
if _database_url:
    _parsed_db = urlparse(_database_url)
    if _parsed_db.scheme not in ("postgres", "postgresql"):
        raise ImproperlyConfigured(f"Unsupported DATABASE_URL scheme: {_parsed_db.scheme}")
    _db_query = parse_qs(_parsed_db.query)
    _db_options = {}
    if _db_query.get("sslmode"):
        _db_options["sslmode"] = _db_query["sslmode"][0]
    elif not DEBUG:
        _db_options["sslmode"] = os.getenv("DB_SSLMODE", "require")
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": _parsed_db.path.lstrip("/"),
            "USER": unquote(_parsed_db.username or ""),
            "PASSWORD": unquote(_parsed_db.password or ""),
            "HOST": _parsed_db.hostname or "localhost",
            "PORT": str(_parsed_db.port or 5432),
            "OPTIONS": _db_options,
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR.parent / "db.sqlite3",
        }
    }


# Password validation

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]


# Internationalization

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True


# Static files & production HTTPS security

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

_raw_cors_origins = os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173" if DEBUG else "")
CORS_ALLOWED_ORIGINS = [
    origin.strip() for origin in _raw_cors_origins.split(",") if origin.strip()
]

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

if not DEBUG:
    SECURE_SSL_REDIRECT = _env_bool("DJANGO_SECURE_SSL_REDIRECT", True)
    SECURE_HSTS_SECONDS = int(os.getenv("DJANGO_SECURE_HSTS_SECONDS", "31536000"))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = _env_bool("DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS", True)
    SESSION_COOKIE_SECURE = _env_bool("DJANGO_SESSION_COOKIE_SECURE", True)
    CSRF_COOKIE_SECURE = _env_bool("DJANGO_CSRF_COOKIE_SECURE", True)
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_CONTENT_TYPE_NOSNIFF = True
else:
    SECURE_SSL_REDIRECT = False
    SESSION_COOKIE_SECURE = False
    CSRF_COOKIE_SECURE = False


# Django REST Framework & SimpleJWT

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_THROTTLE_CLASSES": (
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ),
    "DEFAULT_THROTTLE_RATES": {
        "anon": os.getenv("DRF_THROTTLE_ANON", "30/minute"),
        "user": os.getenv("DRF_THROTTLE_USER", "120/minute"),
        "auth_login": os.getenv("DRF_THROTTLE_LOGIN", "10/minute"),
        "auth_register": os.getenv("DRF_THROTTLE_REGISTER", "10/minute"),
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        seconds=int(os.getenv("JWT_ACCESS_TOKEN_LIFETIME", "900"))
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        seconds=int(os.getenv("JWT_REFRESH_TOKEN_LIFETIME", "2592000"))
    ),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "ALGORITHM": "HS256",
    "SIGNING_KEY": JWT_SECRET,
    "AUTH_HEADER_TYPES": ("Bearer",),
}
