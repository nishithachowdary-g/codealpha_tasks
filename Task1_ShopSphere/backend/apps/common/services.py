"""Shared audit logging helper."""

from .models import AdminAuditLog


def record_audit_log(
    *,
    actor,
    action: str,
    target_type: str,
    target_id: object,
    summary: str,
    metadata: dict | None = None,
) -> AdminAuditLog:
    """Persist an administrative action audit entry."""
    return AdminAuditLog.objects.create(
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        action=action[:64],
        target_type=target_type[:48],
        target_id=str(target_id)[:64],
        summary=summary[:255],
        metadata=metadata or {},
    )
