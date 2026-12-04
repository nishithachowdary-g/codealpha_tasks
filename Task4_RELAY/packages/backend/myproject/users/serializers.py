from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer


def _get_user_role(user: User) -> str:
    return "host" if user.is_staff else "attendee"


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    """Issue JWTs containing the claims required by the signaling server."""

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["userId"] = str(user.id)
        token["username"] = user.username
        token["role"] = _get_user_role(user)
        return token


class RegisterSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    password1 = serializers.CharField(write_only=True)
    password2 = serializers.CharField(write_only=True)

    def validate_email(self, value):
        return value.strip().lower()

    def validate(self, data):
        if data["password1"] != data["password2"]:
            raise serializers.ValidationError({"password": "Passwords do not match"})
        if User.objects.filter(username=data["username"]).exists():
            raise serializers.ValidationError({"username": "A user with that username already exists"})
        if User.objects.filter(email__iexact=data["email"]).exists():
            raise serializers.ValidationError({"email": "A user with that email already exists"})

        candidate_user = User(username=data["username"], email=data["email"])
        try:
            validate_password(data["password1"], user=candidate_user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})

        return data

    def create(self, validated_data):
        normalized_email = validated_data["email"].strip().lower()
        try:
            with transaction.atomic():
                if User.objects.filter(email__iexact=normalized_email).exists():
                    raise serializers.ValidationError({"email": "A user with that email already exists"})
                user = User.objects.create_user(
                    username=validated_data["username"],
                    email=normalized_email,
                    password=validated_data["password1"],
                )
        except IntegrityError:
            if User.objects.filter(email__iexact=normalized_email).exists():
                raise serializers.ValidationError({"email": "A user with that email already exists"})
            if User.objects.filter(username=validated_data["username"]).exists():
                raise serializers.ValidationError({"username": "A user with that username already exists"})
            raise serializers.ValidationError({"detail": "Unable to complete registration due to a conflict."})

        token = CustomTokenObtainPairSerializer.get_token(user)
        return {
            "user": {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "role": _get_user_role(user),
            },
            "access": str(token.access_token),
            "refresh": str(token),
        }
