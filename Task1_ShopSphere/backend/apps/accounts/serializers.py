"""Serializers for authentication, user profiles, and addresses."""

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Address, User, UserRole
from .services import save_user_address


class UserSerializer(serializers.ModelSerializer):
    """Read-only representation of an authenticated user."""

    full_name = serializers.CharField(read_only=True)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "full_name",
            "phone",
            "role",
            "created_at",
        ]
        read_only_fields = fields


class RegisterSerializer(serializers.Serializer):
    """Validate and register a new customer account."""

    email = serializers.EmailField(max_length=255)
    password = serializers.CharField(
        write_only=True, min_length=8, style={"input_type": "password"}
    )
    first_name = serializers.CharField(max_length=80)
    last_name = serializers.CharField(max_length=80)
    phone = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return normalized

    def validate_password(self, value: str) -> str:
        validate_password(value)
        return value

    def create(self, validated_data: dict) -> User:
        return User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
            first_name=validated_data["first_name"].strip(),
            last_name=validated_data["last_name"].strip(),
            phone=validated_data.get("phone", "").strip(),
            role=UserRole.CUSTOMER,
        )


class LoginSerializer(serializers.Serializer):
    """Authenticate a user by email and password."""

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate(self, attrs: dict) -> dict:
        email = attrs["email"].strip().lower()
        password = attrs["password"]
        request = self.context.get("request")

        user = authenticate(request=request, username=email, password=password)
        if user is None:
            raise serializers.ValidationError("Invalid email or password.")
        if not user.is_active:
            raise serializers.ValidationError("This account is inactive.")

        attrs["user"] = user
        return attrs


class ProfileUpdateSerializer(serializers.ModelSerializer):
    """Allow updating safe profile fields only."""

    class Meta:
        model = User
        fields = ["first_name", "last_name", "phone"]

    def validate_first_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("First name cannot be blank.")
        return cleaned

    def validate_last_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Last name cannot be blank.")
        return cleaned


class ChangePasswordSerializer(serializers.Serializer):
    """Verify current password before applying a validated new password."""

    current_password = serializers.CharField(write_only=True, style={"input_type": "password"})
    new_password = serializers.CharField(
        write_only=True, min_length=8, style={"input_type": "password"}
    )

    def validate_current_password(self, value: str) -> str:
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("Current password is incorrect.")
        return value

    def validate_new_password(self, value: str) -> str:
        validate_password(value, user=self.context["request"].user)
        return value


class AddressSerializer(serializers.ModelSerializer):
    """Shipping address serializer scoped to the authenticated user."""

    class Meta:
        model = Address
        fields = [
            "id",
            "label",
            "full_name",
            "phone",
            "line1",
            "line2",
            "city",
            "state",
            "postal_code",
            "country",
            "is_default",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_country(self, value: str) -> str:
        cleaned = value.strip().upper()
        if len(cleaned) != 2 or not cleaned.isalpha():
            raise serializers.ValidationError("Country must be a 2-letter ISO code (e.g. US, IN).")
        return cleaned

    def create(self, validated_data: dict) -> Address:
        return save_user_address(user=self.context["request"].user, validated_data=validated_data)

    def update(self, instance: Address, validated_data: dict) -> Address:
        return save_user_address(
            user=self.context["request"].user,
            validated_data=validated_data,
            instance=instance,
        )
