"""Feedback & bug reports.

A report is one JSON line in `settings.feedback_file` (append-only, never rewritten), so a single
`cat feedback.jsonl` on the server shows everything users sent — no database, no external service,
and nothing that survives a redeploy beyond that one file.

Design rules this module keeps:
  * a report is *stored*, never silently dropped — if the file cannot be written the request fails
    loudly and the UI falls back to the mailto address instead of pretending it was sent;
  * the browser's IP is stored only as a short hash (abuse triage), never in the clear;
  * fields are length-capped and the kind is whitelisted, so a report can never smuggle anything
    into an admin screen or a log line;
  * email is optional and only stored when the user types one.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from .config import settings
from .monitor import monitor

KINDS = {
    "bug": "Bug report",
    "idea": "Feature idea",
    "quality": "Wrong / missing quality",
    "slow": "Slow or stuck download",
    "ui": "Design or layout",
    "other": "Something else",
}
SEVERITIES = {"low", "normal", "high", "blocker"}
# Triage states for the owner. Reports themselves stay append-only; a report's state lives in a
# small sidecar file next to the JSONL, keyed by its id. Deleting the sidecar resets every report to "new".
STATUSES = {
    "new": "New",
    "reviewing": "Reviewing",
    "planned": "Planned",
    "fixed": "Fixed",
    "wontfix": "Won't fix",
    "spam": "Spam",
}
DEFAULT_STATUS = "new"
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_LOCK = threading.Lock()

MAX_MESSAGE = 4000
MAX_EMAIL = 254
MAX_URL = 2000
MAX_REPLY = 200


class FeedbackError(Exception):
    """Raised when a report cannot be stored. Carries a message safe to show the user."""


def _clip(value: str | None, limit: int) -> str:
    text = _CTRL.sub("", str(value or "")).strip()
    return text[:limit]


def _ip_hash(ip: str | None) -> str:
    """Short, stable, non-reversible tag for abuse triage — the raw IP is never written."""
    if not ip:
        return ""
    return hashlib.sha256(f"feedback:{settings.feedback_file}:{ip}".encode()).hexdigest()[:12]


def normalize(payload: dict, ip: str | None = None) -> dict:
    """Validate + clamp a report. Raises ValueError with a user-facing reason when unusable."""
    kind = _clip(payload.get("kind"), 20).lower() or "bug"
    if kind not in KINDS:
        raise ValueError("Unknown report type.")

    message = _clip(payload.get("message"), MAX_MESSAGE)
    if len(message) < 10:
        raise ValueError("Please write at least 10 characters so we can understand the problem.")

    email = _clip(payload.get("email"), MAX_EMAIL)
    if email and not EMAIL_RE.match(email):
        raise ValueError("That email address doesn't look right.")

    severity = _clip(payload.get("severity"), 12).lower() or "normal"
    if severity not in SEVERITIES:
        severity = "normal"

    meta = payload.get("meta") or {}
    if not isinstance(meta, dict):
        meta = {}
    safe_meta = {}
    for key in ("url", "platform", "quality", "job_status", "error_code", "page", "lang", "screen", "version"):
        val = _clip(meta.get(key), MAX_URL if key == "url" else 120)
        if val:
            safe_meta[key] = val

    return {
        "id": uuid.uuid4().hex[:12],
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "kind": kind,
        "severity": severity,
        "message": message,
        "email": email,
        "reply": bool(email and payload.get("reply")),
        "meta": safe_meta,
        "ip": _ip_hash(ip),
    }


def save(record: dict) -> None:
    """Append one record. Raises FeedbackError if the file cannot be written."""
    path: Path = settings.feedback_file
    line = json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n"
    started = time.perf_counter()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with _LOCK:
            with path.open("a", encoding="utf-8") as fh:
                fh.write(line)
                fh.flush()
    except OSError as exc:  # disk full, read-only mount, bad path…
        monitor.error("feedback", "feedback", "feedback_store_failed", str(exc)[:200])
        raise FeedbackError(
            "We couldn't save your report on the server right now. Please email us instead — "
            f"{settings.contact_email}."
        ) from exc
    monitor.count("feedback.stored")
    monitor.result("feedback", "feedback", True)
    monitor.spend("feedback.save", time.perf_counter() - started)


def submit(payload: dict, ip: str | None = None) -> dict:
    record = normalize(payload, ip)
    save(record)
    return {
        "ok": True,
        "id": record["id"],
        "created": record["created"],
        "stored": True,
        "email": settings.contact_email,
        "message": "Thanks — your report is saved. We read every one.",
    }


def recent(limit: int = 50) -> list[dict]:
    """Most recent reports, newest first (admin view). Never raises on a missing/corrupt file."""
    path = settings.feedback_file
    if not path.is_file():
        return []
    out: list[dict] = []
    try:
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    out.append(json.loads(line))
                except ValueError:
                    continue
    except OSError:
        return []
    out.sort(key=lambda r: r.get("created") or "", reverse=True)
    return out[: max(1, limit)]



# ------------------------------------------------------------------ owner triage
def _status_path() -> Path:
    """Where triage state lives. Derived at call time so a monkeypatched feedback file (tests,
    a deployment that moves DATA_DIR) always gets its own sidecar."""
    explicit = os.getenv("FEEDBACK_STATUS_FILE", "").strip()
    return Path(explicit) if explicit else Path(str(settings.feedback_file) + ".status.json")


def _load_statuses() -> dict[str, dict]:
    path = _status_path()
    if not path.is_file():
        return {}
    try:
        with path.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
        if not isinstance(data, dict):
            return {}
        return {str(k): v for k, v in data.items() if isinstance(v, dict)}
    except (OSError, ValueError):
        return {}


def _save_statuses(data: dict[str, dict]) -> None:
    path = _status_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with _LOCK:
        with tmp.open("w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=1)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)


def _decorate(record: dict, statuses: dict[str, dict]) -> dict:
    state = statuses.get(str(record.get("id")), {})
    status = state.get("status") if state.get("status") in STATUSES else DEFAULT_STATUS
    return {
        **record,
        "status": status,
        "status_note": state.get("note") or "",
        "status_updated": state.get("updated") or None,
    }


def list_reports(limit: int = 200, *, status: str | None = None, kind: str | None = None,
                 severity: str | None = None, query: str | None = None) -> list[dict]:
    """Reports newest first, each with its triage state, filtered for the admin screen.

    Filtering happens after decoration, so `status=new` also matches reports that never had a status
    written. `query` searches the message, email, id and the attached page/URL — case-insensitively.
    """
    statuses = _load_statuses()
    rows = [_decorate(r, statuses) for r in recent(10_000)]
    if status in STATUSES:
        rows = [r for r in rows if r["status"] == status]
    if kind and kind in KINDS:
        rows = [r for r in rows if r.get("kind") == kind]
    if severity and severity in SEVERITIES:
        rows = [r for r in rows if r.get("severity") == severity]
    needle = (query or "").strip().lower()
    if needle:
        def hay(r: dict) -> str:
            meta = r.get("meta") or {}
            return " ".join(str(x) for x in (
                r.get("id"), r.get("message"), r.get("email"), r.get("kind"),
                meta.get("page"), meta.get("url"), meta.get("platform"), meta.get("quality"),
            ) if x).lower()
        rows = [r for r in rows if needle in hay(r)]
    return rows[: max(1, min(int(limit or 200), 10_000))]


def set_status(report_id: str, status: str, note: str = "") -> dict:
    """Move one report to a triage state. Raises ValueError for an unknown report or state.

    The JSONL is never rewritten — only the sidecar. That keeps `cat feedback.jsonl` a faithful record of
    what users sent even after the owner has triaged it.
    """
    status = _clip(status, 20).lower()
    if status not in STATUSES:
        raise ValueError("Unknown feedback status.")
    rows = recent(10_000)
    record = next((r for r in rows if str(r.get("id")) == str(report_id)), None)
    if record is None:
        raise ValueError("No feedback report with that id.")
    note = _clip(note, 500)
    statuses = _load_statuses()
    statuses[str(report_id)] = {
        "status": status,
        "note": note,
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    _save_statuses(statuses)
    monitor.count("feedback.triaged")
    return _decorate(record, statuses)


def export_rows(rows: list[dict]) -> str:
    """CSV for a spreadsheet. One row per report; nested meta is flattened to `meta.<key>` columns."""
    meta_keys = sorted({k for r in rows for k in (r.get("meta") or {})})
    fields = ["id", "created", "status", "kind", "severity", "message", "email", "reply",
              "status_note", "status_updated", "ip", *[f"meta.{k}" for k in meta_keys]]
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for r in rows:
        flat = {k: r.get(k, "") for k in fields if not k.startswith("meta.")}
        for k in meta_keys:
            flat[f"meta.{k}"] = (r.get("meta") or {}).get(k, "")
        writer.writerow(flat)
    return out.getvalue()


def stats() -> dict:
    raw = recent(10_000)
    statuses = _load_statuses()
    rows = [_decorate(r, statuses) for r in raw]
    counts: dict[str, int] = {}
    by_severity: dict[str, int] = {}
    by_status: dict[str, int] = {k: 0 for k in STATUSES}
    for r in rows:
        counts[r.get("kind", "other")] = counts.get(r.get("kind", "other"), 0) + 1
        by_severity[r.get("severity", "normal")] = by_severity.get(r.get("severity", "normal"), 0) + 1
        by_status[r["status"]] = by_status.get(r["status"], 0) + 1
    today = datetime.now(timezone.utc).date().isoformat()
    return {
        "total": len(rows),
        "today": sum(1 for r in rows if str(r.get("created", "")).startswith(today)),
        "by_kind": counts,
        "by_severity": by_severity,
        "by_status": by_status,
        "open": by_status.get("new", 0) + by_status.get("reviewing", 0) + by_status.get("planned", 0),
        "needs_reply": sum(1 for r in rows if r.get("reply") and r["status"] in ("new", "reviewing")),
        "with_email": sum(1 for r in rows if r.get("email")),
        "last": rows[0]["created"] if rows else None,
        "updated": int(time.time()),
    }
