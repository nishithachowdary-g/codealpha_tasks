"""Idempotent management command to populate an initial realistic catalog."""

from decimal import Decimal
from pathlib import Path

from django.core.files import File
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.catalog.models import Category, Product, ProductImage, ProductVariant

SEED_ASSETS_DIR = Path(__file__).resolve().parents[2] / "seed_assets"

SEED_CATEGORIES = [
    {
        "name": "Lighting",
        "slug": "lighting",
        "description": "Architectural desk, ambient, and pendant lighting.",
        "sort_order": 1,
    },
    {
        "name": "Audio",
        "slug": "audio",
        "description": "Precision acoustic speakers and studio headphones.",
        "sort_order": 2,
    },
    {
        "name": "Workspace",
        "slug": "workspace",
        "description": "Tactile desk instruments and anodized organizers.",
        "sort_order": 3,
    },
    {
        "name": "Carry & Travel",
        "slug": "carry-travel",
        "description": "Weatherproof modular packs and daily carry.",
        "sort_order": 4,
    },
]

SEED_PRODUCTS = [
    {
        "category_slug": "lighting",
        "name": "Solis Anodized Desk Lamp",
        "slug": "solis-anodized-desk-lamp",
        "subtitle": "Machined aluminum task luminaire with stepless dimming",
        "brand": "Atelier Lumina",
        "description": (
            "Precision-milled from recycled aerospace aluminum with a high-CRI 97+ LED array, "
            "weighted brass pivot, and tactile rotary dimmer."
        ),
        "base_price": Decimal("249.00"),
        "compare_at_price": Decimal("289.00"),
        "is_featured": True,
        "variants": [
            {
                "sku": "LUM-SOL-BLK",
                "label": "Obsidian Matte",
                "price": Decimal("249.00"),
                "stock_qty": 18,
                "is_default": True,
            },
            {
                "sku": "LUM-SOL-SLV",
                "label": "Raw Silver",
                "price": Decimal("259.00"),
                "stock_qty": 9,
                "is_default": False,
            },
        ],
    },
    {
        "category_slug": "lighting",
        "name": "Halo Ambient Table Orb",
        "slug": "halo-ambient-table-orb",
        "subtitle": "Mouth-blown opal glass diffuser on travertine base",
        "brand": "Atelier Lumina",
        "description": (
            "Soft warm-glow ambient table light crafted with hand-finished opal glass and "
            "solid Italian travertine."
        ),
        "base_price": Decimal("185.00"),
        "compare_at_price": None,
        "is_featured": False,
        "variants": [
            {
                "sku": "LUM-HAL-TRV",
                "label": "Warm Travertine",
                "price": Decimal("185.00"),
                "stock_qty": 14,
                "is_default": True,
            },
        ],
    },
    {
        "category_slug": "audio",
        "name": "Klang Field Reference Monitor",
        "slug": "klang-field-reference-monitor",
        "subtitle": "Wireless hi-fi acoustic speaker with walnut baffle",
        "brand": "Klang Acoustics",
        "description": (
            "Tuned for neutral studio clarity with dual class-D amplifiers, lossless USB-C input, "
            "and oiled American walnut enclosure."
        ),
        "base_price": Decimal("429.00"),
        "compare_at_price": Decimal("479.00"),
        "is_featured": True,
        "variants": [
            {
                "sku": "KLG-FRM-WAL",
                "label": "Walnut / Charcoal",
                "price": Decimal("429.00"),
                "stock_qty": 11,
                "is_default": True,
            },
            {
                "sku": "KLG-FRM-ASH",
                "label": "Nordic Ash / Sand",
                "price": Decimal("429.00"),
                "stock_qty": 6,
                "is_default": False,
            },
        ],
    },
    {
        "category_slug": "audio",
        "name": "Vesper Planar Headphones",
        "slug": "vesper-planar-headphones",
        "subtitle": "Open-back magnetic planar headphones with lambskin pads",
        "brand": "Klang Acoustics",
        "description": (
            "Ultra-low distortion planar magnetic drivers housed in lightweight magnesium frames "
            "for effortless all-day listening."
        ),
        "base_price": Decimal("549.00"),
        "compare_at_price": None,
        "is_featured": True,
        "variants": [
            {
                "sku": "KLG-VSP-BLK",
                "label": "Graphite",
                "price": Decimal("549.00"),
                "stock_qty": 7,
                "is_default": True,
            },
        ],
    },
    {
        "category_slug": "workspace",
        "name": "Monolith Mechanical Keyboard",
        "slug": "monolith-mechanical-keyboard",
        "subtitle": "Gasket-mounted 75% CNC aluminum keyboard",
        "brand": "Forma Studio",
        "description": (
            "Hot-swappable 75% wireless mechanical keyboard with PBT dye-sub keycaps, "
            "brass weight, and QMK/VIA programmability."
        ),
        "base_price": Decimal("295.00"),
        "compare_at_price": None,
        "is_featured": True,
        "variants": [
            {
                "sku": "FRM-MON-TAC",
                "label": "Sandstone / Tactile",
                "price": Decimal("295.00"),
                "stock_qty": 16,
                "is_default": True,
            },
            {
                "sku": "FRM-MON-LIN",
                "label": "Slate / Linear",
                "price": Decimal("295.00"),
                "stock_qty": 0,
                "is_default": False,
            },
        ],
    },
    {
        "category_slug": "workspace",
        "name": "Meridian Valet Desk Tray",
        "slug": "meridian-valet-desk-tray",
        "subtitle": "Milled steel and vegetable-tanned leather catchall",
        "brand": "Forma Studio",
        "description": (
            "Keeps daily instruments, glasses, and cables grounded with a cork-lined base and "
            "full-grain saddle leather insert."
        ),
        "base_price": Decimal("95.00"),
        "compare_at_price": None,
        "is_featured": False,
        "variants": [
            {
                "sku": "FRM-MRD-COG",
                "label": "Cognac Leather",
                "price": Decimal("95.00"),
                "stock_qty": 25,
                "is_default": True,
            },
        ],
    },
    {
        "category_slug": "carry-travel",
        "name": "Nomad 24L Technical Pack",
        "slug": "nomad-24l-technical-pack",
        "subtitle": "Ballistic Cordura commuter backpack with suspended laptop sleeve",
        "brand": "Vektor Carry",
        "description": (
            "Engineered with YKK AquaGuard zippers, 1680D ballistic nylon, and magnetic sternum "
            "hardware for all-weather commuting."
        ),
        "base_price": Decimal("265.00"),
        "compare_at_price": Decimal("299.00"),
        "is_featured": False,
        "variants": [
            {
                "sku": "VEK-NMD-BLK",
                "label": "Jet Black",
                "price": Decimal("265.00"),
                "stock_qty": 12,
                "is_default": True,
            },
            {
                "sku": "VEK-NMD-OLV",
                "label": "Field Olive",
                "price": Decimal("265.00"),
                "stock_qty": 5,
                "is_default": False,
            },
        ],
    },
]


class Command(BaseCommand):
    help = "Seed initial categories, products, and variants idempotently."

    @transaction.atomic
    def handle(self, *args, **options):
        category_map = {}
        for cat_data in SEED_CATEGORIES:
            category, _ = Category.objects.update_or_create(
                slug=cat_data["slug"],
                defaults={
                    "name": cat_data["name"],
                    "description": cat_data["description"],
                    "sort_order": cat_data["sort_order"],
                    "is_active": True,
                },
            )
            category_map[category.slug] = category

        for prod_data in SEED_PRODUCTS:
            category = category_map[prod_data["category_slug"]]
            product, _ = Product.objects.update_or_create(
                slug=prod_data["slug"],
                defaults={
                    "category": category,
                    "name": prod_data["name"],
                    "subtitle": prod_data["subtitle"],
                    "brand": prod_data["brand"],
                    "description": prod_data["description"],
                    "base_price": prod_data["base_price"],
                    "compare_at_price": prod_data["compare_at_price"],
                    "is_featured": prod_data["is_featured"],
                    "is_active": True,
                },
            )
            for v_data in prod_data["variants"]:
                ProductVariant.objects.update_or_create(
                    sku=v_data["sku"],
                    defaults={
                        "product": product,
                        "label": v_data["label"],
                        "price": v_data["price"],
                        "stock_qty": v_data["stock_qty"],
                        "is_default": v_data["is_default"],
                        "is_active": True,
                    },
                )

            asset_path = SEED_ASSETS_DIR / f"{product.slug}.webp"
            if asset_path.exists() and not product.images.exists():
                with asset_path.open("rb") as fh:
                    ProductImage.objects.create(
                        product=product,
                        image=File(fh, name=f"{product.slug}.webp"),
                        alt_text=product.name,
                        is_primary=True,
                        sort_order=0,
                    )

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded {len(SEED_CATEGORIES)} categories and {len(SEED_PRODUCTS)} products."
            )
        )
