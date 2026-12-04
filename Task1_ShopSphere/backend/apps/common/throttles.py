"""Scoped rate-limiting throttles."""

from rest_framework.throttling import AnonRateThrottle, UserRateThrottle


class LoginRateThrottle(AnonRateThrottle):
    scope = "auth_login"


class RegisterRateThrottle(AnonRateThrottle):
    scope = "auth_register"


class RefreshRateThrottle(AnonRateThrottle):
    scope = "auth_refresh"


class CheckoutRateThrottle(UserRateThrottle):
    scope = "checkout_create"


class CatalogBootstrapThrottle(UserRateThrottle):
    scope = "catalog_bootstrap"
