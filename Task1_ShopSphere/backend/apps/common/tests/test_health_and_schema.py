"""Tests for system health and OpenAPI schema generation."""

import pytest
from django.urls import reverse

pytestmark = pytest.mark.django_db


def test_health_check_returns_ok(client):
    response = client.get(reverse("health-check"))
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": True}


def test_openapi_schema_endpoint(client):
    response = client.get(reverse("api-schema"))
    assert response.status_code == 200
    assert "openapi" in response.content.decode("utf-8")
