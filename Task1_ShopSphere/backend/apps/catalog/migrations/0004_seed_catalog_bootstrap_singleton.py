"""Data migration creating the singleton CatalogBootstrapState lock row."""

from django.db import migrations


def create_bootstrap_singleton(apps, schema_editor):
    bootstrap_model = apps.get_model("catalog", "CatalogBootstrapState")
    bootstrap_model.objects.get_or_create(singleton_key=1)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("catalog", "0003_catalogbootstrapstate"),
    ]

    operations = [
        migrations.RunPython(create_bootstrap_singleton, noop_reverse),
    ]
