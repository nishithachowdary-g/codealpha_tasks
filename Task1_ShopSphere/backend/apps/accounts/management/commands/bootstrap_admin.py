"""Idempotent management command to create or ensure an initial admin account from env vars."""

import os

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.accounts.models import User, UserRole


class Command(BaseCommand):
    help = "Idempotently bootstrap initial admin/superuser account from environment variables."

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset-password",
            action="store_true",
            help="Update password for an existing admin matching DJANGO_SUPERUSER_EMAIL.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        email = (os.environ.get("DJANGO_SUPERUSER_EMAIL") or "").strip().lower()
        password = os.environ.get("DJANGO_SUPERUSER_PASSWORD") or ""
        first_name = (os.environ.get("DJANGO_SUPERUSER_FIRST_NAME") or "Studio").strip()
        last_name = (os.environ.get("DJANGO_SUPERUSER_LAST_NAME") or "Admin").strip()

        if not email or not password:
            self.stdout.write(
                self.style.WARNING(
                    "Skipping admin bootstrap: DJANGO_SUPERUSER_EMAIL and "
                    "DJANGO_SUPERUSER_PASSWORD are not both set."
                )
            )
            return

        existing = User.objects.filter(email=email).first()
        if existing is not None:
            changed_fields: list[str] = []
            if existing.role != UserRole.ADMIN:
                existing.role = UserRole.ADMIN
                changed_fields.append("role")
            if not existing.is_staff:
                existing.is_staff = True
                changed_fields.append("is_staff")
            if not existing.is_superuser:
                existing.is_superuser = True
                changed_fields.append("is_superuser")
            if not existing.is_active:
                existing.is_active = True
                changed_fields.append("is_active")
            if options["reset_password"]:
                try:
                    validate_password(password, user=existing)
                except ValidationError as exc:
                    raise SystemExit("; ".join(exc.messages)) from exc
                existing.set_password(password)
                changed_fields.append("password")

            if changed_fields:
                existing.save(update_fields=[*changed_fields, "updated_at"])
                self.stdout.write(self.style.SUCCESS(f"Updated existing admin user: {email}"))
            else:
                self.stdout.write(self.style.SUCCESS(f"Admin user already configured: {email}"))
            return

        try:
            validate_password(password)
        except ValidationError as exc:
            raise SystemExit("; ".join(exc.messages)) from exc

        User.objects.create_superuser(
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
        )
        self.stdout.write(self.style.SUCCESS(f"Created initial admin superuser: {email}"))
