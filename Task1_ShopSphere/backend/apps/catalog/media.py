"""Media serving view with an explicit, read-only fallback for seeded catalog assets."""

from pathlib import Path

from django.conf import settings
from django.http import Http404, HttpResponseNotAllowed
from django.views.static import serve

SEED_ASSETS_DIR = (Path(__file__).resolve().parent / "seed_assets").resolve()

ALLOWED_SEED_ASSET_FILENAMES: frozenset[str] = frozenset(
    {
        "halo-ambient-table-orb.webp",
        "klang-field-reference-monitor.webp",
        "meridian-valet-desk-tray.webp",
        "monolith-mechanical-keyboard.webp",
        "nomad-24l-technical-pack.webp",
        "solis-anodized-desk-lamp.webp",
        "vesper-planar-headphones.webp",
    }
)


def _has_unsafe_path_segments(relative_path: str) -> bool:
    if not relative_path or "\\" in relative_path or "\x00" in relative_path:
        return True
    parts = [part for part in relative_path.split("/") if part]
    return not parts or any(part in {".", ".."} for part in parts)


def _is_safe_seed_asset_path(relative_path: str) -> str | None:
    """Return the allowlisted seed filename if relative_path strictly matches a seeded asset."""
    if _has_unsafe_path_segments(relative_path):
        return None

    parts = [part for part in relative_path.split("/") if part]
    filename = parts[-1]
    if filename not in ALLOWED_SEED_ASSET_FILENAMES:
        return None

    if len(parts) == 1:
        return filename

    if (
        len(parts) == 4
        and parts[0] == "products"
        and parts[1].isdigit()
        and len(parts[1]) == 4
        and parts[2].isdigit()
        and len(parts[2]) == 2
    ):
        return filename

    return None


def serve_catalog_media(request, path: str):
    """Serve MEDIA_ROOT uploads, falling back strictly to allowlisted committed seed assets."""
    if not (settings.DEBUG or getattr(settings, "SERVE_MEDIA", False)):
        raise Http404("Media serving is disabled.")

    if request.method not in {"GET", "HEAD"}:
        return HttpResponseNotAllowed(["GET", "HEAD"])

    if _has_unsafe_path_segments(path):
        raise Http404("Media file not found.")

    try:
        response = serve(request, path=path, document_root=settings.MEDIA_ROOT)
        response["Cache-Control"] = "public, max-age=86400"
        return response
    except Http404:
        seed_filename = _is_safe_seed_asset_path(path)
        if not seed_filename:
            raise

        candidate = (SEED_ASSETS_DIR / seed_filename).resolve()
        if candidate.parent != SEED_ASSETS_DIR or not candidate.is_file():
            raise Http404("Seed asset not found.") from None

        response = serve(request, path=seed_filename, document_root=SEED_ASSETS_DIR)
        response["Content-Type"] = "image/webp"
        response["Cache-Control"] = "public, max-age=604800"
        return response
