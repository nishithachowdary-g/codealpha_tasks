"""Shared authorization permissions."""

from rest_framework.permissions import BasePermission


class IsAdminRole(BasePermission):
    """Allow access only to authenticated admin users."""

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and (getattr(user, "role", None) == "ADMIN" or user.is_staff)
        )


class IsOwnerOrAdmin(BasePermission):
    """Allow object access to its owner or an admin user."""

    def has_object_permission(self, request, view, obj) -> bool:
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if getattr(user, "role", None) == "ADMIN" or user.is_staff:
            return True
        return getattr(obj, "user_id", None) == user.id
