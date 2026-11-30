"""Regression tests for MediaGrab 3.1.1 — every assertion here pins a bug that was found and fixed.

Kept in a separate module so failures point straight at a regression instead of the general suite.
"""
import re

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.ytdl import humanize_error

HEAD_TARGETS = ["/app", "/tools", "/", "/about", "/platforms", "/api/health", "/api/config",
                "/sitemap.xml", "/robots.txt", "/sw.js", "/manifest.webmanifest", "/favicon.ico",
                "/static/css/style.css", "/static/js/app.js", "/no-such-page"]


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


# ---------------------------------------------------------------- HEAD requests (fixed in 3.1.1)
@pytest.mark.parametrize("path", HEAD_TARGETS)
def test_head_requests_succeed_without_a_body(client, path):
    """Starlette only adds HEAD to bare `Route`s, so every GET-only endpoint used to answer 405.

    A 405 is wrong for HEAD — and its JSON error body is itself illegal in a HEAD response.
    """
    get = client.get(path)
    head = client.head(path)
    assert head.status_code == get.status_code, f"{path}: HEAD {head.status_code} vs GET {get.status_code}"
    assert head.content == b"", f"{path}: HEAD must not return a body (got {len(head.content)} bytes)"
    assert head.headers.get("content-type", "").startswith(
        get.headers.get("content-type", "").split(";")[0]), path


def test_head_preserves_content_length(client):
    get = client.get("/api/health")
    head = client.head("/api/health")
    assert head.headers["content-length"] == str(len(get.content))


# ---------------------------------------------------------------- navigation (fixed in 3.1.1)
def test_sidebar_renders_grouped_navigation(client):
    html = client.get("/app").text
    labels = re.findall(r'class="side-group-label"[^>]*>([^<]+)<', html)
    assert labels == ["Home", "Tools", "Platforms", "Library", "More"]
    mobile = re.findall(r'class="mm-group"[^>]*>([^<]+)<', html)
    assert mobile == ["Home", "Tools", "Platforms", "Library", "More"]
    assert 'id="installBtn3"' in html, "the sidebar should offer the real install action"


def test_every_menu_destination_exists(client):
    """No menu entry may point at a route that does not exist (the old nav promised /dashboard etc.)."""
    html = client.get("/app").text
    paths = {h.split("#")[0] for h in re.findall(r'href="([^"]+)"', html)}
    nav_paths = {p for p in paths
                 if p.startswith("/") and not p.startswith(("/static", "/manifest", "/api"))}
    assert nav_paths, "expected navigation links"
    for path in nav_paths:
        assert client.get(path).status_code == 200, path


def test_dashboard_alias_redirects_to_the_app_shell(client):
    r = client.get("/dashboard", follow_redirects=False)
    assert r.status_code in (301, 302, 307, 308)
    assert r.headers["location"].endswith("/app#dashboard")


def test_platform_page_exposes_deep_link_anchors(client):
    html = client.get("/platforms").text
    for platform in ("youtube", "facebook", "instagram", "twitter", "tiktok"):
        assert f'data-pf="{platform}"' in html, platform


def test_no_fake_premium_cta(client):
    """"Go Premium / Upgrade Now" promised features that do not exist and only linked to /contact."""
    html = client.get("/app").text
    assert "nav.premiumBtn" not in html
    assert "Unlock more features" not in html


# ---------------------------------------------------------------- error messages (fixed in 3.1.1)
@pytest.mark.parametrize("raw", [
    "ERROR: [generic] 'x' is not a valid URL",
    "ERROR: [generic] Unable to extract webpage",
])
def test_unhelpful_url_errors_are_humanised(raw):
    code, message = humanize_error(raw)
    assert code == "invalid_url"
    assert raw.lower() not in message.lower(), "raw extractor text must never reach the user"


def test_probe_reports_real_image_dimensions(client):
    """Metadata viewer: a still image comes back from ffprobe as a single-frame mjpeg video stream."""
    import shutil
    import subprocess

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg not installed")
    jpg = subprocess.run(
        [ffmpeg, "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x200", "-frames:v", "1",
         "-f", "mjpeg", "-"], capture_output=True, check=True).stdout
    assert jpg, "expected jpeg bytes"
    up = client.post("/api/tools/upload", content=jpg, headers={"X-Filename": "photo.jpg"})
    assert up.status_code == 200, up.text
    meta = up.json()
    assert meta["kind"] == "image", "upload sniffing should report the media kind"
    probe = client.post("/api/tools/probe", json={"upload_id": meta["upload_id"]})
    assert probe.status_code == 200, probe.text
    stream = probe.json()["streams"][0]
    assert stream["type"] == "video" and stream["codec"] == "mjpeg"
    assert (stream["width"], stream["height"]) == (320, 200)


def test_version_is_311(client):
    assert settings.version == "3.1.1"
    assert client.get("/api/health").json()["version"] == "3.1.1"
