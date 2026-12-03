"""4.3.0 — user feedback management.

The public form was already covered; these tests cover the owner side:

  * the list is admin-only and includes each report's triage state;
  * moving a report to Fixed/Reviewing/Won't fix never rewrites `feedback.jsonl` (append-only promise);
  * filters (status / kind / severity / search) and both exports agree with the list;
  * an unknown report or status is rejected instead of silently succeeding;
  * every state-changing call still requires the CSRF header.
"""
from __future__ import annotations

import csv
import io
import json

import pytest
from fastapi.testclient import TestClient

from app import feedback
from app.config import settings
from app.main import app
from app.ratelimit import limiter

TOKEN = "t" * 24
CSRF = {"X-Requested-With": "MediaGrab"}


@pytest.fixture()
def store(tmp_path, monkeypatch):
    path = tmp_path / "feedback.jsonl"
    monkeypatch.setattr(settings, "feedback_file", path)
    monkeypatch.setattr(settings, "admin_token", TOKEN)
    monkeypatch.delenv("FEEDBACK_STATUS_FILE", raising=False)
    return path


@pytest.fixture()
def client(store):
    # Every test signs in once; the login endpoint is deliberately rate-limited (5 / 5 min), so the
    # counters are reset between tests instead of letting the suite trip its own protection.
    limiter.reset()
    with TestClient(app) as c:
        assert c.post("/api/admin/login", json={"token": TOKEN}).status_code == 200
        yield c


def submit(client, **overrides):
    payload = {
        "kind": "bug", "severity": "normal", "message": "The download stalls at 80 percent",
        "email": "", "reply": False, "meta": {"page": "/app", "platform": "youtube"},
    }
    payload.update(overrides)
    r = client.post("/api/feedback", json=payload)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def items(client, query: str = ""):
    r = client.get(f"/api/admin/feedback{query}")
    assert r.status_code == 200, r.text
    return r.json()["items"]


# ------------------------------------------------------------------ access control
def test_feedback_list_is_admin_only(store):
    with TestClient(app) as anon:
        assert anon.get("/api/admin/feedback").status_code in (401, 403, 404)


def test_admin_login_is_needed_even_with_csrf(store):
    with TestClient(app) as anon:
        assert anon.get("/api/admin/feedback", headers=CSRF).status_code in (401, 403, 404)


def test_status_change_requires_csrf(client):
    rid = submit(client)
    r = client.post(f"/api/admin/feedback/{rid}", json={"status": "fixed"})
    assert r.status_code == 403


# ------------------------------------------------------------------ listing + triage
def test_reports_start_as_new_and_carry_their_context(client):
    rid = submit(client, email="user@example.com", reply=True, meta={"page": "/app", "url": "https://youtu.be/x", "platform": "youtube"})
    rows = items(client)
    assert len(rows) == 1
    row = rows[0]
    assert row["id"] == rid
    assert row["status"] == "new"
    assert row["meta"]["platform"] == "youtube"
    assert row["email"] == "user@example.com"

    stats = client.get("/api/admin/feedback").json()["stats"]
    assert stats["open"] == 1
    assert stats["needs_reply"] == 1
    assert stats["by_status"]["new"] == 1


def test_status_change_is_reflected_in_list_and_stats(client):
    rid = submit(client)
    r = client.post(f"/api/admin/feedback/{rid}", json={"status": "fixed", "note": "Fixed in 4.3.0"}, headers=CSRF)
    assert r.status_code == 200, r.text
    item = r.json()["item"]
    assert item["status"] == "fixed"
    assert item["status_note"] == "Fixed in 4.3.0"
    assert item["status_updated"]

    data = client.get("/api/admin/feedback").json()
    assert data["items"][0]["status"] == "fixed"
    assert data["stats"]["open"] == 0
    assert data["stats"]["by_status"]["fixed"] == 1


def test_append_only_jsonl_is_never_rewritten(client, store):
    rid = submit(client)
    before = store.read_bytes()
    assert client.post(f"/api/admin/feedback/{rid}", json={"status": "reviewing"}, headers=CSRF).status_code == 200
    assert store.read_bytes() == before  # the report file is untouched
    sidecar = store.with_name(store.name + ".status.json")
    assert sidecar.is_file()
    assert json.loads(sidecar.read_text())[rid]["status"] == "reviewing"


def test_defaults_apply_when_the_sidecar_does_not_mention_a_report(client, store):
    first = submit(client)
    second = submit(client)
    client.post(f"/api/admin/feedback/{first}", json={"status": "spam"}, headers=CSRF)
    rows = {r["id"]: r for r in items(client)}
    assert rows[first]["status"] == "spam"
    assert rows[second]["status"] == "new"


def test_unknown_report_and_status_are_rejected(client):
    rid = submit(client)
    assert client.post("/api/admin/feedback/doesnotexist", json={"status": "fixed"}, headers=CSRF).status_code == 404
    assert client.post(f"/api/admin/feedback/{rid}", json={"status": "shipped"}, headers=CSRF).status_code == 400


def test_note_longer_than_the_cap_is_rejected_by_validation(client):
    rid = submit(client)
    r = client.post(f"/api/admin/feedback/{rid}", json={"status": "fixed", "note": "x" * 501}, headers=CSRF)
    assert r.status_code == 422


# ------------------------------------------------------------------ filters + search
def test_filters_and_search(client):
    submit(client, kind="bug", severity="high", message="Video fails on iPhone Safari", meta={"page": "/app"})
    submit(client, kind="idea", severity="low", message="Please add a dark orange theme")
    submit(client, kind="quality", severity="normal", message="4K missing for this clip", meta={"url": "https://youtu.be/abc"})

    assert len(items(client, "?kind=bug")) == 1
    assert len(items(client, "?severity=high")) == 1
    assert len(items(client, "?q=iphone")) == 1
    assert len(items(client, "?q=youtu.be")) == 1
    assert len(items(client, "?kind=bug&severity=low")) == 0
    assert len(items(client, "?limit=2")) == 2


def test_filtering_by_status_uses_the_sidecar(client):
    one, two = submit(client), submit(client)
    client.post(f"/api/admin/feedback/{one}", json={"status": "wontfix"}, headers=CSRF)
    fixed = items(client, "?status=wontfix")
    assert [r["id"] for r in fixed] == [one]
    assert len(items(client, "?status=new")) == 1
    assert two not in {r["id"] for r in fixed}


# ------------------------------------------------------------------ exports
def test_csv_export_contains_status_and_meta(client):
    rid = submit(client, kind="slow", message="Stuck while preparing the file", meta={"page": "/app", "platform": "tiktok"})
    client.post(f"/api/admin/feedback/{rid}", json={"status": "reviewing", "note": "Asked for a link"}, headers=CSRF)
    r = client.post("/api/feedback/export?format=csv", headers=CSRF)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert len(rows) == 1
    assert rows[0]["id"] == rid
    assert rows[0]["status"] == "reviewing"
    assert rows[0]["status_note"] == "Asked for a link"
    assert rows[0]["meta.platform"] == "tiktok"


def test_json_export_still_works_and_includes_status(client):
    rid = submit(client)
    client.post(f"/api/admin/feedback/{rid}", json={"status": "planned"}, headers=CSRF)
    r = client.post("/api/feedback/export", headers=CSRF)
    assert r.status_code == 200
    assert "attachment" in r.headers["content-disposition"]
    rows = json.loads(r.text)
    assert rows[0]["id"] == rid
    assert rows[0]["status"] == "planned"


def test_export_is_admin_only(store):
    with TestClient(app) as anon:
        assert anon.post("/api/feedback/export").status_code in (401, 403, 404)


# ------------------------------------------------------------------ module-level helpers
def test_list_reports_clamps_limit_and_ignores_unknown_filters(client):
    submit(client)
    assert len(feedback.list_reports(0)) == 1
    assert len(feedback.list_reports(10, status="nonsense", kind="nonsense")) == 1


def test_export_rows_flattens_every_meta_key(client):
    submit(client, meta={"page": "/app", "platform": "x", "quality": "1080p", "job_status": "error"})
    rows = feedback.list_reports(10)
    text = feedback.export_rows(rows)
    header = text.splitlines()[0]
    for key in ("meta.page", "meta.platform", "meta.quality", "meta.job_status"):
        assert key in header
