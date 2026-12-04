"""URL routes for admin analytics and audit logs."""

from django.urls import path

from .views import AdminAuditLogListView, AdminDashboardStatsView

urlpatterns = [
    path("stats/", AdminDashboardStatsView.as_view(), name="admin-stats"),
    path("audit-logs/", AdminAuditLogListView.as_view(), name="admin-audit-logs"),
]
