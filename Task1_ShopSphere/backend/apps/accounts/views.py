"""Authentication, profile, and address API views."""

from django.conf import settings
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.permissions import IsOwnerOrAdmin
from apps.common.throttles import LoginRateThrottle, RefreshRateThrottle, RegisterRateThrottle

from .models import Address
from .serializers import (
    AddressSerializer,
    ChangePasswordSerializer,
    LoginSerializer,
    ProfileUpdateSerializer,
    RegisterSerializer,
    UserSerializer,
)
from .services import (
    blacklist_refresh_token,
    clear_refresh_cookie,
    issue_tokens_for_user,
    rotate_refresh_token,
    set_refresh_cookie,
)


class RegisterView(APIView):
    """Register a new customer account and issue JWT credentials."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [RegisterRateThrottle]

    @extend_schema(request=RegisterSerializer, responses={201: dict}, tags=["Auth"])
    def post(self, request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        tokens = issue_tokens_for_user(user)

        response = Response(
            {"user": UserSerializer(user).data, "access": tokens["access"]},
            status=status.HTTP_201_CREATED,
        )
        set_refresh_cookie(response, tokens["refresh"])
        return response


class LoginView(APIView):
    """Authenticate credentials and return an access token + HttpOnly refresh cookie."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [LoginRateThrottle]

    @extend_schema(request=LoginSerializer, responses={200: dict}, tags=["Auth"])
    def post(self, request) -> Response:
        serializer = LoginSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        tokens = issue_tokens_for_user(user)

        response = Response(
            {"user": UserSerializer(user).data, "access": tokens["access"]},
            status=status.HTTP_200_OK,
        )
        set_refresh_cookie(response, tokens["refresh"])
        return response


class RefreshTokenView(APIView):
    """Rotate HttpOnly refresh cookie and return a fresh short-lived access token."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [RefreshRateThrottle]

    def get_authenticate_header(self, request) -> str:
        return "Bearer"

    @extend_schema(request=None, responses={200: dict}, tags=["Auth"])
    def post(self, request) -> Response:
        raw_refresh = request.COOKIES.get(settings.AUTH_REFRESH_COOKIE_NAME, "")
        try:
            rotated = rotate_refresh_token(raw_refresh)
        except Exception as exc:
            response = self.handle_exception(exc)
            clear_refresh_cookie(response)
            return response

        response = Response({"access": rotated["access"]}, status=status.HTTP_200_OK)
        if "refresh" in rotated:
            set_refresh_cookie(response, rotated["refresh"])
        return response


class LogoutView(APIView):
    """Blacklist the refresh cookie token and clear it from the client."""

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(request=None, responses={200: dict}, tags=["Auth"])
    def post(self, request) -> Response:
        raw_refresh = request.COOKIES.get(settings.AUTH_REFRESH_COOKIE_NAME)
        blacklist_refresh_token(raw_refresh)
        response = Response(
            {"detail": "Logged out successfully."},
            status=status.HTTP_200_OK,
        )
        clear_refresh_cookie(response)
        return response


class MeView(APIView):
    """Retrieve or update the authenticated user's profile."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: UserSerializer}, tags=["Auth"])
    def get(self, request) -> Response:
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)

    @extend_schema(request=ProfileUpdateSerializer, responses={200: UserSerializer}, tags=["Auth"])
    def patch(self, request) -> Response:
        serializer = ProfileUpdateSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)


class ChangePasswordView(APIView):
    """Allow an authenticated user to change their password."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=ChangePasswordSerializer, responses={200: dict}, tags=["Auth"])
    def post(self, request) -> Response:
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password", "updated_at"])
        return Response({"detail": "Password updated successfully."}, status=status.HTTP_200_OK)


class AddressViewSet(viewsets.ModelViewSet):
    """CRUD endpoints for the authenticated user's saved addresses."""

    serializer_class = AddressSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrAdmin]
    pagination_class = None

    def get_queryset(self):
        return Address.objects.filter(user=self.request.user)
