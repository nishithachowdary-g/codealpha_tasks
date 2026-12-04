"""Tests for MEDIA_ROOT serving and allowlisted seed asset fallback."""

from pathlib import Path

import pytest
from django.test import override_settings

from apps.catalog.media import ALLOWED_SEED_ASSET_FILENAMES


def test_media_returns_404_when_debug_and_serve_media_disabled(client):
    resp = client.get("/media/products/2026/11/solis-anodized-desk-lamp.webp")
    assert resp.status_code == 404


@override_settings(SERVE_MEDIA=True)
def test_media_serves_uploaded_file_from_media_root(client, settings, tmp_path):
    media_root = tmp_path / "media"
    target = media_root / "products" / "2026" / "11" / "custom-upload.webp"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(b"custom-uploaded-bytes")

    with override_settings(MEDIA_ROOT=media_root):
        get_resp = client.get("/media/products/2026/11/custom-upload.webp")
        assert get_resp.status_code == 200
        assert b"".join(get_resp.streaming_content) == b"custom-uploaded-bytes"
        assert "max-age=" in get_resp["Cache-Control"]
        get_resp.close()

        head_resp = client.head("/media/products/2026/11/custom-upload.webp")
        assert head_resp.status_code == 200
        head_resp.close()


@override_settings(SERVE_MEDIA=True)
def test_media_falls_back_to_allowlisted_seed_assets_when_missing(client, tmp_path):
    empty_media = tmp_path / "empty_media"
    empty_media.mkdir(parents=True, exist_ok=True)

    with override_settings(MEDIA_ROOT=empty_media):
        for filename in sorted(ALLOWED_SEED_ASSET_FILENAMES):
            url = f"/media/products/2026/11/{filename}"
            get_resp = client.get(url)
            assert get_resp.status_code == 200
            assert get_resp["Content-Type"] == "image/webp"
            assert get_resp["Cache-Control"] == "public, max-age=604800"
            body = b"".join(get_resp.streaming_content)
            assert len(body) > 1000
            get_resp.close()

            head_resp = client.head(url)
            assert head_resp.status_code == 200
            assert head_resp["Content-Type"] == "image/webp"
            assert head_resp["Cache-Control"] == "public, max-age=604800"
            head_resp.close()


@override_settings(SERVE_MEDIA=True)
@pytest.mark.parametrize(
    "bad_path",
    [
        "/media/unknown-file.webp",
        "/media/products/2026/11/unknown-file.webp",
        "/media/.env",
        "/media/../../.env",
        "/media/products/2026/11/../../../.env",
        "/media/products/../../solis-anodized-desk-lamp.webp",
        "/media/other/2026/11/solis-anodized-desk-lamp.webp",
        "/media/products/2026/solis-anodized-desk-lamp.webp",
        "/media/products/abcd/11/solis-anodized-desk-lamp.webp",
        "/media/products\\2026\\11\\solis-anodized-desk-lamp.webp",
    ],
)
def test_media_rejects_unknown_files_and_path_traversal(client, tmp_path, bad_path: str):
    empty_media = tmp_path / "empty_media"
    empty_media.mkdir(parents=True, exist_ok=True)

    with override_settings(MEDIA_ROOT=empty_media):
        resp = client.get(bad_path)
        assert resp.status_code == 404


@override_settings(SERVE_MEDIA=True)
def test_media_rejects_non_read_methods(client, tmp_path):
    empty_media = Path(tmp_path) / "empty_media"
    empty_media.mkdir(parents=True, exist_ok=True)

    with override_settings(MEDIA_ROOT=empty_media):
        resp = client.post("/media/products/2026/11/solis-anodized-desk-lamp.webp")
        assert resp.status_code == 405
