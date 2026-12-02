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

import hashlib
import json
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


def stats() -> dict:
    rows = recent(10_000)
    counts: dict[str, int] = {}
    for r in rows:
        counts[r.get("kind", "other")] = counts.get(r.get("kind", "other"), 0) + 1
    today = datetime.now(timezone.utc).date().isoformat()
    return {
        "total": len(rows),
        "today": sum(1 for r in rows if str(r.get("created", "")).startswith(today)),
        "by_kind": counts,
        "last": rows[0]["created"] if rows else None,
        "updated": int(time.time()),
    }
