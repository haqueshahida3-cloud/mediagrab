"""Regression tests for MediaGrab — every assertion here pins a bug that was found and fixed.

3.1.1 section: HEAD/405, navigation, error messages, metadata probe.
3.4 section: extraction gate, duplicate submissions, queue rendering.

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


def test_version_is_current(client):
    """Version must be a real release number and the same everywhere it is reported."""
    assert re.fullmatch(r"\d+\.\d+\.\d+", settings.version), settings.version
    assert client.get("/api/health").json()["version"] == settings.version
    assert client.get("/api/config").json()["version"] == settings.version


# ---------------------------------------------------------------- 3.4: elite download experience engine
def test_extract_gate_respects_limit_and_is_fifo():
    """Metadata extraction must not be able to open an unbounded number of upstream connections."""
    import threading
    import time

    from app.ytdl import ExtractGate

    gate = ExtractGate(2)
    peak, active, order = 0, 0, []
    lock = threading.Lock()

    def work(name):
        nonlocal peak, active
        with gate.slot():
            with lock:
                active += 1
                peak = max(peak, active)
                order.append(name)
            time.sleep(0.01)
        with lock:
            active -= 1

    threads = [threading.Thread(target=work, args=(f"w{i}",)) for i in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert peak <= 2, f"gate let {peak} extractions run at once (limit 2)"
    assert order == [f"w{i}" for i in range(6)], f"waiters must be served in arrival order, got {order}"
    assert gate.active == 0


def test_extract_gate_releases_slot_on_error():
    from app.ytdl import ExtractGate

    gate = ExtractGate(1)
    with pytest.raises(RuntimeError):
        with gate.slot():
            raise RuntimeError("extractor blew up")
    # a leaked slot would deadlock every later extraction
    with gate.slot():
        assert gate.active == 1
    assert gate.active == 0
    # and the wait queue must not keep entries for callers that already finished
    assert getattr(gate, "_queue", []) == []


def test_extract_concurrency_is_configurable_and_bounded():
    from app.config import settings

    assert settings.max_concurrent_extract >= 2
    assert settings.max_concurrent_extract >= settings.max_concurrent_downloads


def test_job_listing_stays_lightweight(client):
    """/api/jobs is polled continuously: it must not carry the full metadata blob per job."""
    jobs = client.get("/api/jobs?ids=" + ",".join(["0" * 16] * 10)).json()
    assert set(jobs) == {"jobs", "missing"}
    assert jobs["jobs"] == [] and len(jobs["missing"]) == 10


# ---------------------------------------------------------------- Facebook long-caption quality selection
# Bug: a Facebook post whose caption is longer than 300 characters made every quality button fail with
# 422 "Invalid title: String should have at most 300 characters". The caption is the title in yt-dlp's
# Facebook extractor, it was passed through unmodified, and /api/download rejected the request *before*
# the handler could truncate it to the 200 characters the job actually stores.
FB_CAPTION = (
    "🎉✨ Our annual community meetup is BACK! ✨🎉\n\nJoin us this Saturday from 10am at the riverside "
    "pavilion for a full day of talks, workshops, food stalls and live music 🎶🍔\n\nBring the whole family "
    "— entry is free! Parking is limited so please carpool if you can 🚗🚗\n\nFull schedule and speaker list "
    "in the comments below. See you there! #community #meetup #weekend #family"
)


def _fb_raw(caption: str = FB_CAPTION, heights=(360, 480, 720, 1080)) -> dict:
    """A Facebook video post's info dict, shaped exactly like yt-dlp's Facebook extractor output."""
    return {
        "id": "1234567890", "title": caption, "description": caption, "duration": 92,
        "uploader": "Some Page", "extractor": "facebook", "extractor_key": "Facebook",
        "_mg_platform": "facebook", "webpage_url": "https://www.facebook.com/watch/?v=1234567890",
        "thumbnail": "https://scontent.xx.fbcdn.net/thumb.jpg",
        "formats": [
            {"format_id": str(h), "ext": "mp4", "height": h, "width": h * 16 // 9, "vcodec": "avc1.64001f",
             "acodec": "mp4a.40.2", "fps": 25, "tbr": h, "url": f"https://video.xx.fbcdn.net/v{h}.mp4"}
            for h in heights
        ],
    }


FB_URL = "https://www.facebook.com/watch/?v=1234567890"


@pytest.fixture()
def fb_client():
    """A client whose job manager is guaranteed to accept work.

    The app's shutdown closes the shared download executor, and every earlier TestClient in this module
    already ran one — so without this the very first /api/download here would fail with
    "cannot schedule new futures after shutdown" instead of exercising the bug under test.
    """
    from concurrent.futures import ThreadPoolExecutor

    from app.jobs import manager

    if getattr(manager.executor, "_shutdown", False):
        manager.executor = ThreadPoolExecutor(max_workers=max(1, settings.max_concurrent_downloads),
                                              thread_name_prefix="dl")
    with TestClient(app) as c:
        yield c


def test_facebook_long_caption_becomes_a_bounded_title():
    from app.media import build_any
    from app.utils import TITLE_MAX

    assert len(FB_CAPTION) > 300, "the fixture must be longer than the old limit to be a regression test"
    info = build_any({"raw": _fb_raw()}, FB_URL)
    assert 0 < len(info["title"]) <= TITLE_MAX
    assert "\n" not in info["title"] and "  " not in info["title"], "newlines/runs must be collapsed"
    assert info["title"].strip() == info["title"]


def test_facebook_caption_does_not_damage_other_metadata():
    from app.media import build_any

    raw = _fb_raw()
    info = build_any({"raw": raw}, FB_URL)
    # the full caption stays available as the description — truncating the title must not lose it
    assert len(info["description"]) == len(raw["description"])
    assert info["description"] == raw["description"]
    assert info["platform"] == "facebook"
    assert info["duration"] == 92
    assert info["uploader"] == "Some Page"
    assert info["id"] == "1234567890"
    assert {v["res"] for v in info["video"]} == {360, 480, 720, 1080}


@pytest.mark.parametrize("quality,expected", [("360", 360), ("480", 480), ("720", 720), ("1080", 1080)])
def test_facebook_quality_buttons_are_accepted(fb_client, quality, expected):
    """Every genuinely available Facebook quality must be selectable (was 422 for all of them)."""
    from app.media import build_any

    info = build_any({"raw": _fb_raw()}, FB_URL)
    body = {"url": FB_URL, "kind": "video", "quality": quality, "label": f"{expected}p",
            "title": info["title"], "thumbnail": info["thumbnail"]}
    res = fb_client.post("/api/download", json=body)
    assert res.status_code == 200, res.text
    job = res.json()
    assert job["quality"] == quality and job["label"] == f"{expected}p"
    assert len(job["title"]) <= 200


def test_facebook_over_long_title_is_normalised_not_rejected(fb_client):
    """Defence in depth: even a client that sends the raw 300+ char caption gets a job, not a 422."""
    res = fb_client.post("/api/download", json={"url": FB_URL, "kind": "video", "quality": "1080",
                                                "title": FB_CAPTION})
    assert res.status_code == 200, res.text
    stored = fb_client.get(f"/api/jobs/{res.json()['id']}").json()
    assert 0 < len(stored["title"]) <= 200
    assert stored["label"] == "1080p"


def test_title_validation_still_rejects_nonsense():
    """The limit was loosened in the right place — validation itself is still on."""
    from fastapi.testclient import TestClient

    # no `client` fixture here on purpose: these requests are rejected before a job is queued, but a
    # shared client would still fire the app shutdown at teardown and kill the job manager for later tests.
    with TestClient(app) as c:
        res = c.post("/api/download", json={"url": FB_URL, "kind": "video", "quality": "1080",
                                            "title": "x" * 5000})
    assert res.status_code == 422
    assert "title" in res.json()["error"]

    with TestClient(app) as c:  # a wrong type is a validation error, not silently coerced
        res = c.post("/api/download", json={"url": FB_URL, "kind": "video", "quality": "1080",
                                            "title": {"nope": 1}})
    assert res.status_code == 422
    # the manager must still accept work after those rejected requests
    from concurrent.futures import ThreadPoolExecutor

    from app.jobs import manager

    if getattr(manager.executor, "_shutdown", False):
        manager.executor = ThreadPoolExecutor(max_workers=max(1, settings.max_concurrent_downloads),
                                              thread_name_prefix="dl")


def test_normalize_title_never_splits_a_character():
    from app.utils import TITLE_MAX, normalize_title

    text = "a" * (TITLE_MAX - 1) + "😀😀🎉"
    out = normalize_title(text)
    assert len(out) <= TITLE_MAX
    out.encode("utf-8")  # would raise on a lone surrogate
    assert not any(0xD800 <= ord(c) <= 0xDFFF for c in out)
    assert normalize_title("  Hello   world  ") == "Hello world"
    assert normalize_title(None) == "" and normalize_title("") == ""
    assert normalize_title("x" * 5000) != "" and len(normalize_title("x" * 5000)) <= TITLE_MAX


def test_facebook_hd_only_and_sd_only_posts_offer_what_exists():
    """Quality availability comes from the formats the source actually has — no invented entries."""
    from app.media import build_any

    sd = build_any({"raw": _fb_raw(heights=(360,))}, FB_URL)
    assert [v["res"] for v in sd["video"]] == [360]
    hd = build_any({"raw": _fb_raw(heights=(720, 1080))}, FB_URL)
    assert [v["res"] for v in hd["video"]] == [1080, 720]
    silent = _fb_raw()
    for f in silent["formats"]:
        f["acodec"] = "none"
    assert build_any({"raw": silent}, FB_URL)["audio"] == [], "silent video must not claim audio tracks"
