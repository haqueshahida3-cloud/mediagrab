"""4.3.0 — Chrome / Firefox extension packages.

These tests pin the promises the /extensions page makes:

  * one package per browser, built from the same reviewed sources;
  * a Manifest V3 file with minimal permissions and **no content script**;
  * the package points at the deployment it was downloaded from (never a hard-coded third party);
  * repeat downloads are byte-identical, so a cache or a checksum is meaningful.
"""
from __future__ import annotations

import io
import json
import zipfile

import pytest
from fastapi.testclient import TestClient

from app import extensions
from app.config import settings
from app.main import app

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
EXPECTED = {
    "manifest.json", "popup.html", "popup.css", "popup.js", "background.js",
    "config.js", "README.txt", "icons/icon16.png", "icons/icon32.png",
    "icons/icon48.png", "icons/icon128.png",
}


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def zip_of(client, browser: str) -> zipfile.ZipFile:
    r = client.get(f"/api/extensions/{browser}.zip")
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/zip"
    assert "attachment" in r.headers["content-disposition"]
    assert r.headers["x-extension-version"] == settings.version
    return zipfile.ZipFile(io.BytesIO(r.content))


# ------------------------------------------------------------------ page + catalogue
def test_extensions_page_offers_both_browsers(client):
    html = client.get("/extensions").text
    assert "Chrome" in html and "Firefox" in html
    assert "/api/extensions/chrome.zip" in html
    assert "/api/extensions/firefox.zip" in html
    assert "activeTab" in html and "contextMenus" in html and "storage" in html
    assert "no content script" in html.lower() or "কোনো content script নেই" in html


def test_extensions_page_is_in_the_sitemap(client):
    sitemap = client.get("/sitemap.xml").text
    assert "/extensions" in sitemap


def test_catalogue_matches_the_shipped_packages(client):
    data = client.get("/api/extensions").json()
    assert data["version"] == settings.version
    assert {b["id"] for b in data["browsers"]} == {"chrome", "firefox"}
    for b in data["browsers"]:
        assert b["permissions"] == ["activeTab", "contextMenus", "storage"]
        assert b["download"] == f"/api/extensions/{b['id']}.zip"


# ------------------------------------------------------------------ package contents
@pytest.mark.parametrize("browser", ["chrome", "firefox"])
def test_package_is_complete_and_manifest_v3(client, browser):
    zf = zip_of(client, browser)
    assert set(zf.namelist()) == EXPECTED
    manifest = json.loads(zf.read("manifest.json"))
    assert manifest["manifest_version"] == 3
    assert manifest["version"] == settings.version
    assert manifest["name"].startswith("MediaGrab")
    assert manifest["permissions"] == ["activeTab", "contextMenus", "storage"]
    assert "content_scripts" not in manifest
    assert "host_permissions" not in manifest
    assert manifest["action"]["default_popup"] == "popup.html"
    for icon in ("icons/icon16.png", "icons/icon32.png", "icons/icon48.png", "icons/icon128.png"):
        assert zf.read(icon).startswith(PNG_MAGIC)


def test_chrome_manifest_uses_a_service_worker(client):
    manifest = json.loads(zip_of(client, "chrome").read("manifest.json"))
    assert manifest["background"] == {"service_worker": "background.js"}
    assert manifest["minimum_chrome_version"]


def test_firefox_manifest_has_a_gecko_id_and_loads_config(client):
    zf = zip_of(client, "firefox")
    manifest = json.loads(zf.read("manifest.json"))
    gecko = manifest["browser_specific_settings"]["gecko"]
    assert gecko["id"] and "@" in gecko["id"]
    assert gecko["strict_min_version"]
    assert manifest["background"]["scripts"] == ["config.js", "background.js"]


def test_package_points_at_the_deployment_it_came_from(client):
    for browser in ("chrome", "firefox"):
        zf = zip_of(client, browser)
        config = zf.read("config.js").decode()
        assert 'globalThis.MG_DEFAULT_BASE = "http://testserver"' in config
        manifest = json.loads(zf.read("manifest.json"))
        assert manifest["homepage_url"] == "http://testserver/extensions"
        assert "Default MediaGrab address: http://testserver" in zf.read("README.txt").decode()


def test_public_base_url_wins_when_configured(client, monkeypatch):
    monkeypatch.setattr(settings, "public_base_url", "https://grab.example")
    zf = zip_of(client, "chrome")
    assert 'globalThis.MG_DEFAULT_BASE = "https://grab.example"' in zf.read("config.js").decode()
    assert json.loads(zf.read("manifest.json"))["homepage_url"] == "https://grab.example/extensions"


def test_same_package_twice_is_byte_identical(client):
    first = client.get("/api/extensions/chrome.zip").content
    second = client.get("/api/extensions/chrome.zip").content
    assert first == second


def test_unknown_browser_is_404(client):
    assert client.get("/api/extensions/edge.zip").status_code == 404
    assert client.get("/api/extensions/../etc/passwd").status_code in (400, 404)


# ------------------------------------------------------------------ builder guards
def test_builder_rejects_unknown_browser():
    with pytest.raises(ValueError):
        extensions.build_zip("opera")


def test_base_url_is_sanitised():
    assert extensions._clean_base("javascript:alert(1)") == "https://mediagrab.example"  # noqa: SLF001
    assert extensions._clean_base("https://user:pass@example.com/x") == "https://example.com/x"  # noqa: SLF001
    assert extensions._clean_base("http://localhost:8000/") == "http://localhost:8000"  # noqa: SLF001
