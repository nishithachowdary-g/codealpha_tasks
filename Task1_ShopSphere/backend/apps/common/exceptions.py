"""Standardized API exception formatting."""

from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.views import exception_handler

STATUS_ERROR_CODES = {
    status.HTTP_400_BAD_REQUEST: "VALIDATION_ERROR",
    status.HTTP_401_UNAUTHORIZED: "AUTHENTICATION_FAILED",
    status.HTTP_403_FORBIDDEN: "PERMISSION_DENIED",
    status.HTTP_404_NOT_FOUND: "NOT_FOUND",
    status.HTTP_405_METHOD_NOT_ALLOWED: "METHOD_NOT_ALLOWED",
    status.HTTP_409_CONFLICT: "CONFLICT",
    status.HTTP_429_TOO_MANY_REQUESTS: "RATE_LIMIT_EXCEEDED",
}


def _extract_message(data: Any) -> str:
    if isinstance(data, dict):
        if "detail" in data:
            return str(data["detail"])
        for value in data.values():
            return _extract_message(value)
    if isinstance(data, list) and data:
        return _extract_message(data[0])
    return str(data)


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    """Wrap DRF and Django validation errors in a consistent error envelope."""
    if isinstance(exc, DjangoValidationError):
        detail = exc.message_dict if hasattr(exc, "message_dict") else exc.messages
        return Response(
            {
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": _extract_message(detail),
                    "details": detail,
                }
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    response = exception_handler(exc, context)
    if response is None:
        return None

    default_code = STATUS_ERROR_CODES.get(response.status_code, "API_ERROR")
    code = getattr(exc, "default_code", default_code)
    if isinstance(exc, APIException) and hasattr(exc, "get_codes"):
        exc_codes = exc.get_codes()
        if isinstance(exc_codes, str):
            code = exc_codes.upper()
        else:
            code = default_code

    message = _extract_message(response.data)
    response.data = {
        "error": {
            "code": str(code).upper(),
            "message": message,
            "details": response.data,
        }
    }
    return response
