"""Admin URL routes for orders."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .admin_views import AdminOrderViewSet

router = DefaultRouter()
router.register("orders", AdminOrderViewSet, basename="admin-order")

urlpatterns = [
    path("", include(router.urls)),
]
