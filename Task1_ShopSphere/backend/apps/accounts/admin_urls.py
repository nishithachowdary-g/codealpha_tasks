"""Admin URL routes for customer management."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .admin_views import AdminUserViewSet

router = DefaultRouter()
router.register("users", AdminUserViewSet, basename="admin-user")

urlpatterns = [
    path("", include(router.urls)),
]
