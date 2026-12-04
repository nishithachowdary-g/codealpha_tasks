"""Authentication token cookie and address management services."""

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.response import Response
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from .models import Address, User


def issue_tokens_for_user(user: User) -> dict[str, str]:
    """Generate a new JWT refresh and access token pair for a user."""
    refresh = RefreshToken.for_user(user)
    return {
        "access": str(refresh.access_token),
        "refresh": str(refresh),
    }


def set_refresh_cookie(response: Response, refresh_token: str) -> None:
    """Attach the refresh token in an HttpOnly cookie scoped to auth endpoints."""
    max_age = int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds())
    response.set_cookie(
        key=settings.AUTH_REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=max_age,
        httponly=True,
        secure=settings.AUTH_COOKIE_SECURE,
        samesite=settings.AUTH_COOKIE_SAMESITE,
        path=settings.AUTH_REFRESH_COOKIE_PATH,
    )


def clear_refresh_cookie(response: Response) -> None:
    """Expire and remove the refresh token cookie."""
    response.delete_cookie(
        key=settings.AUTH_REFRESH_COOKIE_NAME,
        path=settings.AUTH_REFRESH_COOKIE_PATH,
        samesite=settings.AUTH_COOKIE_SAMESITE,
    )


def rotate_refresh_token(raw_token: str) -> dict[str, str]:
    """Validate and rotate an incoming refresh token, blacklisting the old one."""
    if not raw_token:
        raise AuthenticationFailed("Refresh token cookie is missing.")

    serializer = TokenRefreshSerializer(data={"refresh": raw_token})
    try:
        serializer.is_valid(raise_exception=True)
    except (TokenError, ObjectDoesNotExist) as exc:
        raise AuthenticationFailed("Invalid or expired refresh token.") from exc

    return serializer.validated_data


def blacklist_refresh_token(raw_token: str | None) -> None:
    """Blacklist a refresh token if valid; ignore already-invalidated tokens."""
    if not raw_token:
        return
    try:
        token = RefreshToken(raw_token)
        token.blacklist()
    except TokenError:
        pass


@transaction.atomic
def save_user_address(
    *, user: User, validated_data: dict, instance: Address | None = None
) -> Address:
    """Create or update an address while maintaining a single default per user."""
    is_default = validated_data.get("is_default", False)
    if not user.addresses.exists() and instance is None:
        is_default = True
        validated_data["is_default"] = True

    if is_default:
        qs = Address.objects.filter(user=user, is_default=True)
        if instance is not None:
            qs = qs.exclude(pk=instance.pk)
        qs.update(is_default=False)

    if instance is None:
        return Address.objects.create(user=user, **validated_data)

    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance
