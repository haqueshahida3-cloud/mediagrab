"""4.3.0 — mobile-download copy, the copyright line and the advanced loading bars.

Copy is part of the product here: the FAQ promise ("you can download a video on mobile") and the
footer's copyright line are both visible on every page, so they are pinned rather than left to a
template edit.
"""
from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


# ------------------------------------------------------------------ copyright
def test_footer_has_the_exact_copyright_line(client):
    year = time.gmtime().tm_year
    for path in ("/app", "/faq", "/extensions", "/feedback"):
        html = client.get(path).text
        assert f"Copyright © {year} by MediaGrab" in html, path
        assert "All Rights Reserved." in html, path
        assert "All rights reserved." not in html, path


def test_landing_page_uses_the_same_copyright_line(client):
    html = client.get("/").text
    year = time.gmtime().tm_year
    assert f"Copyright © <span id=\"lYear\">{year}</span> by MediaGrab" in html
    assert "All Rights Reserved." in html


def test_landing_asset_urls_are_versioned_for_the_current_release(client):
    html = client.get("/").text
    assert "__VERSION__" not in html
    assert f"?v={settings.version}" in html
    assert "?v=3.0.0" not in html


# ------------------------------------------------------------------ mobile answer
MOBILE_Q = "does this video downloader allow you to download a video on mobile?"


def test_faq_page_answers_the_mobile_question(client):
    html = client.get("/faq").text.lower()
    assert MOBILE_Q in html
    assert "safari on iphone" in html
    assert "downloads" in html  # where the file lands


def test_homepage_carries_the_mobile_answer_and_meta_description(client):
    html = client.get("/app").text
    assert "mobile" in html.lower()
    assert 'name="description"' in html
    # The home FAQ is client-rendered, so the exact question lives in the shipped i18n pack.
    i18n = (settings.static_dir / "js" / "i18n.js").read_text(encoding="utf-8")
    assert "Does this video downloader allow you to download a video on mobile?" in i18n
    assert "এই ভিডিও ডাউনলোডার কি মোবাইলে ভিডিও ডাউনলোড করতে দেয়?" in i18n


def test_how_to_page_explains_mobile_downloads(client):
    html = client.get("/how-to-use").text.lower()
    assert "download a video on mobile" in html
    assert "downloads/files" in html


# ------------------------------------------------------------------ loading engine
def test_app_serves_the_loading_engine(client):
    r = client.get("/static/js/loading.js")
    assert r.status_code == 200
    src = r.text
    for name in ("export class FastLoader", "export function processorHTML", "export function topStart",
                 "export function topDone", "export function topFail"):
        assert name in src


def test_top_progress_bar_is_in_the_shell(client):
    html = client.get("/app").text
    assert 'id="topProgress"' in html
    assert 'class="top-progress"' in html
    assert 'role="progressbar"' in html


def test_offline_shell_caches_the_loading_engine(client):
    sw = (settings.static_dir / "sw.js").read_text(encoding="utf-8")
    assert "/static/js/loading.js?v=${V}" in sw


def test_staged_processor_is_wired_into_the_skeleton_and_queue(client):
    src = (settings.static_dir / "js" / "app.js").read_text(encoding="utf-8")
    assert "from './loading.js'" in src
    assert "processorHTML(stages" in src
    assert "new FastLoader(" in src
    assert "function railHtml(j)" in src
    assert "pr.fast" in src
    assert "skeletonLoader?.complete" in src
    assert "skeletonLoader?.fail" in src

    css = (settings.static_dir / "css" / "mediagrab-ux-upgrade.css").read_text(encoding="utf-8")
    for selector in (".top-progress", ".proc-track", ".proc-step", ".q-rail", ".q-fast"):
        assert selector in css, selector


def test_loading_motion_respects_reduced_motion(client):
    css = (settings.static_dir / "css" / "mediagrab-ux-upgrade.css").read_text(encoding="utf-8")
    assert '[data-motion="reduce"] .proc-sheen' in css
    assert "@media (prefers-reduced-motion: reduce)" in css


def test_loading_copy_exists_in_both_server_languages(client):
    i18n = (settings.static_dir / "js" / "i18n.js").read_text(encoding="utf-8")
    for key in ("load.fast", "load.stage1", "load.stage2", "load.stage3", "load.ready", "load.failed",
                "pr.stepPrepare", "pr.stepTransfer", "pr.stepFinish", "pr.fast"):
        assert f"'{key}'" in i18n, key
    assert "Fast processing" in i18n and "দ্রুত প্রসেসিং" in i18n


# ------------------------------------------------------------------ small bug fixes
def test_page_has_only_one_x_default_hreflang(client):
    html = client.get("/app").text
    assert html.count('hreflang="x-default"') == 1


def test_quality_deep_link_is_accepted_and_stripped(client):
    html = client.get("/app", params={"url": "https://youtu.be/x", "quality": "1080", "source": "extension"}).text
    # The shell is the same page; the params are handled client-side, but the server must not 404.
    assert 'id="urlInput"' in html
    src = (settings.static_dir / "js" / "app.js").read_text(encoding="utf-8")
    assert "params.delete('quality')" in src  # never left in the address bar / share link
    assert "is-suggested" in src
    assert "mp3|m4a|audio" in src  # audio suggestions land on the audio button, not the best video
    assert "data-quality=\"best\"" in src
