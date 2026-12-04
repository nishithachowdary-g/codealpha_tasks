"""Transactional one-time catalog bootstrap service for shell-less production hosts."""

import hmac
import logging
from io import StringIO

from django.conf import settings
from django.core.management import call_command
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, PermissionDenied

from apps.common.services import record_audit_log

from .models import CatalogBootstrapState, Category, Product

logger = logging.getLogger(__name__)

MIN_BOOTSTRAP_SECRET_LENGTH = 32
_PLACEHOLDER_PREFIXES = ("replace-with-", "replace_me", "changeme")


class CatalogBootstrapConflictError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Catalog bootstrap cannot execute in the current state."
    default_code = "CATALOG_BOOTSTRAP_CONFLICT"


class CatalogBootstrapFailedError(APIException):
    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    default_detail = "Catalog bootstrap failed safely; all database changes were rolled back."
    default_code = "CATALOG_BOOTSTRAP_FAILED"


def _is_placeholder_secret(value: str) -> bool:
    lowered = value.strip().lower()
    return any(
        lowered.startswith(prefix) or lowered.endswith(prefix) for prefix in _PLACEHOLDER_PREFIXES
    )


def verify_bootstrap_secret(provided_token: str) -> None:
    """Validate separate bootstrap header secret using constant-time comparison."""
    configured = getattr(settings, "CATALOG_BOOTSTRAP_SECRET", "") or ""
    if len(configured) < MIN_BOOTSTRAP_SECRET_LENGTH or _is_placeholder_secret(configured):
        raise PermissionDenied("Catalog bootstrap credentials are not properly configured.")

    if not provided_token or not hmac.compare_digest(
        provided_token.encode("utf-8"),
        configured.encode("utf-8"),
    ):
        raise PermissionDenied("Invalid or missing catalog bootstrap credentials.")


def execute_catalog_bootstrap(*, actor) -> dict:
    """Lock the singleton state, verify empty catalog, run seed_catalog atomically, and lock."""
    try:
        with transaction.atomic():
            state = (
                CatalogBootstrapState.objects.select_for_update()
                .filter(singleton_key=1)
                .first()
            )
            if state is None:
                raise CatalogBootstrapConflictError(
                    "Catalog bootstrap lock state is missing; execution refused."
                )

            if state.completed_at is not None:
                raise CatalogBootstrapConflictError(
                    "Catalog bootstrap has already been completed and permanently locked."
                )

            if Product.objects.exists():
                raise CatalogBootstrapConflictError(
                    "Production catalog already contains products; bootstrap refused."
                )

            output_buffer = StringIO()
            call_command("seed_catalog", stdout=output_buffer, stderr=output_buffer)

            categories_count = Category.objects.count()
            products_count = Product.objects.count()

            state.completed_at = timezone.now()
            state.completed_by = actor
            state.save(update_fields=["completed_at", "completed_by", "updated_at"])

            record_audit_log(
                actor=actor,
                action="CATALOG_BOOTSTRAP_EXECUTED",
                target_type="CatalogBootstrapState",
                target_id=str(state.singleton_key),
                summary=f"One-time catalog bootstrap seeded {products_count} products.",
                metadata={
                    "categories_count": categories_count,
                    "products_count": products_count,
                },
            )

            return {
                "status": "seeded",
                "categories": categories_count,
                "products": products_count,
                "bootstrap_locked": True,
            }
    except APIException:
        raise
    except Exception as exc:
        logger.error(
            "Catalog bootstrap failed (%s); transaction rolled back for actor_id=%s",
            type(exc).__name__,
            getattr(actor, "id", None),
        )
        raise CatalogBootstrapFailedError() from exc
