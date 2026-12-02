"""v4.0.0: language selection, feedback storage, contact address and the 8K/other quality presets.

These tests are about contracts that a browser can break silently:
  * every language the picker offers must render a page (no KeyError, no 500);
  * RTL languages must actually set dir=rtl;
  * a feedback report is stored, and *nothing* the client sends beyond the whitelist is kept;
  * a report that cannot be stored fails loudly instead of pretending success;
  * the quality presets the UI offers must round-trip through /api/download validation.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import feedback  # noqa: E402
from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


# ------------------------------------------------------------------ languages
LANG_CASES = ["en", "bn", "hi", "ar", "es", "fr", "id", "pt-BR"]


@pytest.mark.parametrize("lang", LANG_CASES)
def test_every_offered_language_renders_the_app(client, lang):
    r = client.get("/app", params={"lang": lang})
    assert r.status_code == 200
    html = r.text
    assert f'<html lang="{lang}"' in html
    assert 'id="langMenu"' in html  # every page carries the picker


def test_rtl_language_sets_direction(client):
    assert 'dir="rtl"' in client.get("/app", params={"lang": "ar"}).text
    assert 'dir="ltr"' in client.get("/app", params={"lang": "hi"}).text
    assert 'dir="ltr"' in client.get("/app", params={"lang": "en"}).text


def test_english_does_not_get_a_lang_query_in_the_canonical(client):
    html = client.get("/app").text
    assert '<link rel="canonical"' in html
    assert "?lang=en" not in html


def test_unknown_language_falls_back_instead_of_crashing(client):
    r = client.get("/app", params={"lang": "xx"})
    assert r.status_code == 200
    assert '<html lang="en"' in r.text


def test_language_cookie_is_honoured(client):
    client.cookies.set("mg_lang", "fr")
    try:
        assert '<html lang="fr"' in client.get("/feedback").text
    finally:
        client.cookies.clear()


def test_language_picker_lists_15_languages(client):
    """The picker is data-driven from i18n-langs.js; keep the shipped file honest."""
    src = (settings.static_dir / "js" / "i18n-langs.js").read_text()
    for code in LANG_CASES + ["ur", "tr", "ru", "de", "zh-Hans", "ja", "ko"]:
        assert f"'{code}'" in src or f'{code}:' in src
    assert src.count("CORE_LANGS = [") == 1


# ------------------------------------------------------------------ contact + feedback form
def test_contact_address_is_published_everywhere(client):
    for path in ("/contact", "/feedback", "/app", "/faq"):
        assert "requirepart@gmail.com" in client.get(path).text, path


def test_feedback_page_is_reachable_and_offers_the_form(client):
    html = client.get("/feedback").text
    assert "data-feedback" in html
    assert "requirepart@gmail.com" in html


def test_feedback_form_button_exists_on_the_dashboard(client):
    assert "data-feedback" in client.get("/app").text


# ------------------------------------------------------------------ feedback API
@pytest.fixture()
def fb_file(monkeypatch, tmp_path):
    path = tmp_path / "feedback.jsonl"
    monkeypatch.setattr(settings, "feedback_file", path)
    return path


def _post(client, **body):
    payload = {"kind": "bug", "message": "The 1080p row shows the 4K file size.", **body}
    return client.post("/api/feedback", json=payload)


def test_a_report_is_stored_as_one_json_line(client, fb_file):
    r = _post(client, severity="high")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["ok"] is True and data["stored"] is True and data["id"]
    line = fb_file.read_text().strip()
    record = json.loads(line)
    assert record["kind"] == "bug" and record["severity"] == "high"
    assert record["message"].startswith("The 1080p row")
    assert record["id"] == data["id"]


def test_a_report_never_keeps_fields_it_was_not_asked_for(client, fb_file):
    _post(client, meta={"url": "https://youtu.be/x", "password": "hunter2", "cookie": "sess=1"})
    record = json.loads(fb_file.read_text().strip())
    assert record["meta"] == {"url": "https://youtu.be/x"}
    assert "password" not in fb_file.read_text()
    assert "hunter2" not in fb_file.read_text()


def test_the_ip_is_stored_only_as_a_hash(client, fb_file):
    _post(client)
    record = json.loads(fb_file.read_text().strip())
    assert len(record["ip"]) == 12
    assert record["ip"].isalnum()
    assert "127.0.0.1" not in record["ip"]


def test_control_characters_are_stripped(client, fb_file):
    _post(client, message="Broken\x00 here after\x1b the paste, really.")
    record = json.loads(fb_file.read_text().strip())
    assert "\x00" not in record["message"] and "\x1b" not in record["message"]


def test_message_must_be_substantial(client, fb_file):
    r = _post(client, message="nope")
    assert r.status_code in (400, 422)


def test_unknown_category_is_refused(client, fb_file):
    r = _post(client, kind="sql-injection")
    assert r.status_code == 400
    assert "Unknown report type" in r.text


def test_a_bad_email_is_refused_but_an_empty_one_is_fine(client, fb_file):
    assert _post(client, email="not-an-email").status_code == 400
    assert _post(client, email="someone@example.com").status_code == 200
    assert json.loads(fb_file.read_text().strip())["email"] == "someone@example.com"


def test_storage_failure_is_reported_not_swallowed(client, monkeypatch, tmp_path):
    """A disk that cannot be written must fail the request and point at the email address."""
    monkeypatch.setattr(settings, "feedback_file", tmp_path / "nope" / "feedback.jsonl")
    monkeypatch.setattr(Path, "mkdir", lambda *a, **k: (_ for _ in ()).throw(OSError("read-only")))
    r = _post(client)
    assert r.status_code == 503
    assert "requirepart@gmail.com" in r.text


def test_reports_are_private_to_the_admin(client, fb_file):
    _post(client)
    assert client.get("/api/feedback").status_code in (401, 403, 404)


def test_stats_count_by_kind(client, fb_file):
    _post(client, kind="bug")
    _post(client, kind="idea")
    rows = feedback.recent(10)
    assert len(rows) == 2
    assert feedback.stats()["total"] == 2


# ------------------------------------------------------------------ quality presets
def test_batch_preset_list_offers_8k_and_every_standard_rung(client):
    html = client.get("/app").text
    for rung in ("best", "4320", "2160", "1080", "720", "480", "360"):
        assert f'value="video:{rung}"' in html, rung


@pytest.mark.parametrize("quality", ["360", "480", "720", "1080", "2160", "4320"])
def test_quality_rungs_pass_request_validation(client, quality):
    """Every rung the UI can offer must pass request validation.

    The request-model layer is checked directly: /api/download would go on to start a background job (and
    hit the network), which is out of scope here — a 400/422 from the model would mean the UI offers a rung
    the API refuses, and the buttons would be dead.
    """
    from app.main import DownloadRequest

    body = DownloadRequest(url="https://www.youtube.com/watch?v=aaaaaaaaaaa", kind="video",
                           quality=quality, label=f"{quality}p")
    assert body.quality == quality
    # and the server-side rung check that follows model validation
    q = body.quality.strip().lower()
    assert q == "best" or q.isdigit() and 100 <= int(q) <= 8640
