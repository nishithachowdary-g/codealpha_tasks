"""Validators for catalog media uploads."""

from django.core.exceptions import ValidationError
from PIL import Image, UnidentifiedImageError

MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}


def validate_uploaded_image(uploaded_file) -> None:
    """Validate uploaded image size and magic-byte format via Pillow."""
    if uploaded_file.size > MAX_IMAGE_SIZE_BYTES:
        raise ValidationError("Image file size must not exceed 5 MB.")

    try:
        img = Image.open(uploaded_file)
        img.verify()
        image_format = (img.format or "").upper()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValidationError("Uploaded file is not a valid image.") from exc
    finally:
        uploaded_file.seek(0)

    if image_format not in ALLOWED_IMAGE_FORMATS:
        raise ValidationError("Only JPEG, PNG, and WEBP images are allowed.")
