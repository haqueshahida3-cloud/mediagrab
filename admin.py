"""Admin dashboard API — enabled only when ADMIN_TOKEN (≥12 chars) is set.

Login exchanges the token for a signed, HttpOnly, SameSite=Strict session cookie. Sessions are bound to the
current token (changing ADMIN_TOKEN logs everyone out) and expire after 8 hours.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from collections import Counter

import yt_dlp
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .config import settings
from .jobs import manager
from .monitor import monitor
from .ratelimit import limiter
from .security import is_https
from .utils import PLATFORM_HOSTS, sign, verify
from .ytdl import gallery_cache, has_cookies, info_cache, youtube_diagnostics, extract_info, MediaError, max_video_height
from starlette.concurrency import run_in_threadpool

router = APIRouter(prefix="/api/admin", tags=["admin"])
COOKIE = "mg_admin"
SESSION_TTL = 8 * 3600


def _binding() -> str:
    return hashlib.sha256(settings.admin_token.encode()).hexdigest()[:16]


def _new_session() -> str:
    payload = f"{int(time.time()) + SESSION_TTL}.{secrets.token_hex(8)}"
    return f"{payload}.{sign('admin:' + _binding() + ':' + payload)}"


def is_admin(request: Request) -> bool:
    if not settings.admin_enabled:
        return False
    parts = request.cookies.get(COOKIE, "").split(".")
    if len(parts) != 3 or not parts[0].isdigit() or int(parts[0]) < time.time():
        return False
    return verify("admin:" + _binding() + ":" + f"{parts[0]}.{parts[1]}", parts[2])


def require_admin(request: Request) -> None:
    if not settings.admin_enabled:
        raise HTTPException(404, "Not found")
    if not is_admin(request):
        raise HTTPException(401, "Admin login required")
    if request.method != "GET" and request.headers.get("x-requested-with") != "MediaGrab":
        raise HTTPException(403, "Missing CSRF header")


def _ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for") if settings.trust_proxy else None
    return (fwd.split(",")[0].strip() if fwd else None) or (request.client.host if request.client else "unknown")


class LoginBody(BaseModel):
    token: str = Field(..., min_length=1, max_length=256)


@router.get("/session")
async def session(request: Request):
    return {"enabled": settings.admin_enabled, "authenticated": is_admin(request)}


@router.post("/login")
async def login(body: LoginBody, request: Request, response: Response):
    if not settings.admin_enabled:
        raise HTTPException(404, "Not found")
    limiter.enforce(f"admin:{_ip(request)}", 5, 300)
    if not hmac.compare_digest(body.token.encode(), settings.admin_token.encode()):
        monitor.count("admin.login_failed")
        raise HTTPException(401, "Wrong admin token")
    response.set_cookie(COOKIE, _new_session(), max_age=SESSION_TTL, httponly=True, secure=is_https(request),
                        samesite="strict", path="/")
    monitor.count("admin.login")
    return {"ok": True}


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


# ------------------------------------------------------------------ comment providers
# Read-only status only. Tokens are never returned, stored or echoed: the only way to change them is to set an
# environment variable on the service and redeploy, which keeps them out of this app's data and logs entirely.
_PROVIDER_ENV = {
    "facebook": ("META_ACCESS_TOKEN", "FACEBOOK_ACCESS_TOKEN"),
    "instagram": ("INSTAGRAM_ACCESS_TOKEN", "META_ACCESS_TOKEN"),
    "tiktok": ("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"),
    "twitter": ("X_BEARER_TOKEN",),
}


def comment_provider_status() -> dict:
    import os
    out = {}
    for platform, vars_ in _PROVIDER_ENV.items():
        present = [v for v in vars_ if (os.getenv(v) or "").strip()]
        out[platform] = {
            "configured": len(present) == len(vars_),
            "vars": list(vars_),                    # names only — never values
            "set": present,
            "missing": [v for v in vars_ if v not in present],
        }
    return out


@router.get("/overview")
def overview(request: Request, response: Response):
    require_admin(request)
    response.headers["Cache-Control"] = "no-store"
    snap = monitor.snapshot()
    c = snap["counters"]

    def rate(area: str) -> float | None:
        ok, fail = c.get(f"{area}.ok", 0), c.get(f"{area}.fail", 0)
        return round(ok / (ok + fail) * 100, 1) if ok + fail else None

    try:
        import gallery_dl
        gdl = gallery_dl.version.__version__
    except Exception:  # noqa: BLE001
        gdl = None
    versions = monitor.versions()
    youtube_counts = snap["platforms"].get("youtube", {})
    youtube = youtube_diagnostics()
    titan = manager.titan_status()
    cutoff = time.time() - 900
    recent_errors = Counter(e["code"] for e in snap["errors"]
                            if e["platform"] == "youtube" and e["time"] >= cutoff
                            and e["code"] != "upstream_cooldown")
    successes = youtube_counts.get("download.ok", 0)
    downloads = successes + youtube_counts.get("download.fail", 0)
    cookie_status = "not_configured"
    if youtube["cookies_present"]:
        cookie_status = "rotation_warning" if "youtube_cookies" in snap["notices"] else "unverified"
    youtube.update(
        last_download_at=snap["youtube_last_download_at"],
        recent_failure_codes=dict(recent_errors),
        recurring_failure_codes=[code for code, count in recent_errors.items() if count >= 3],
        counts=youtube_counts,
        download_success_percent=round(100 * successes / downloads, 1) if downloads else None,
        cookie_status=cookie_status,
        workers=titan["concurrency"],
        health_status=("cooldown" if youtube["cooldown_seconds"] else
                       "preflight_required" if not youtube["challenge_dependencies_present"] or not versions.get("ffmpeg") else
                       "failures_observed" if recent_errors else
                       "download_observed" if successes else "awaiting_sample"),
    )
    return {
        "app": {"name": settings.app_name, "version": settings.version},
        "versions": {"yt_dlp": yt_dlp.version.__version__, "gallery_dl": gdl, **versions},
        "system": monitor.system(),
        "ffmpeg": {"ok": bool(versions.get("ffmpeg")), "version": versions.get("ffmpeg")},
        "jobs": {"counts": manager.counts(), "stats": {k: v for k, v in manager.stats.items() if k != "started_at"},
                 "list": manager.admin_list(), "workers": settings.max_concurrent_downloads},
        "success": {"info": rate("info"), "download": rate("download"), "gallery": rate("gallery"),
                    "convert": rate("convert")},
        "counters": c,
        "platforms": snap["platforms"],
        "titan": {**snap["titan"], **titan},
        "rate_limit": {"blocked": snap["rate_limited"], "tracked_clients": limiter.tracked(),
                       "limits": {"info": settings.rate_limit_info, "download": settings.rate_limit_download,
                                  "tools": settings.rate_limit_tools}},
        "cookies": {p: has_cookies(p) for p in PLATFORM_HOSTS},
        "youtube": youtube,
        "comments": comment_provider_status(),
        "notices": snap["notices"],
        "errors": snap["errors"][:100],
        "cache": {"info": len(info_cache), "gallery": len(gallery_cache)},
        "limits": {"max_filesize_mb": settings.max_filesize_mb, "max_duration_minutes": settings.max_duration_minutes,
                   "max_upload_mb": settings.max_upload_mb, "file_ttl_minutes": settings.file_ttl_minutes,
                   "auto_retries": settings.auto_retries},
    }


@router.post("/jobs/{job_id}/cancel")
async def admin_cancel(job_id: str, request: Request):
    require_admin(request)
    job = await run_in_threadpool(manager.cancel, job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    return {"ok": True, "status": job.status}


@router.post("/errors/clear")
async def clear_errors(request: Request):
    require_admin(request)
    with monitor.lock:
        monitor.errors.clear()
        monitor.notices.clear()
    return {"ok": True}


@router.post("/cache/clear")
async def clear_cache(request: Request):
    require_admin(request)
    for cache in (info_cache, gallery_cache):
        with cache._lock:  # noqa: SLF001
            cache._data.clear()  # noqa: SLF001
    return {"ok": True}


class YouTubeProbeBody(BaseModel):
    video_id: str = Field(..., pattern=r"^[A-Za-z0-9_-]{11}$")


@router.post("/youtube/probe")
async def youtube_probe(body: YouTubeProbeBody, request: Request):
    """Admin-only metadata probe on this deployment; never fetch an arbitrary URL or download a file."""
    require_admin(request)
    limiter.enforce('admin-youtube-probe:global', 1, 60)
    diagnostics = youtube_diagnostics()
    if not diagnostics['challenge_dependencies_present']:
        return {"ok": False, "code": "yt_runtime", "stage": "preflight", "diagnostics": diagnostics,
                "message": "Install the yt-dlp default extra (challenge package) and a supported Deno/Node runtime, then rebuild/restart this deployment."}
    try:
        info = await run_in_threadpool(extract_info, 'https://www.youtube.com/watch?v=' + body.video_id)
    except MediaError as exc:
        return {"ok": False, "code": exc.code, "stage": "extraction", "message": exc.message, "retry_after": exc.retry_after,
                "diagnostics": youtube_diagnostics()}
    formats = [f for f in info.get('formats', []) if f.get('url') and f.get('ext') != 'mhtml']
    return {"ok": bool(formats), "code": "ok" if formats else "no_formats", "stage": "extraction",
            "format_count": len(formats), "max_video_height": max_video_height(info),
            "diagnostics": diagnostics,
            "message": "Metadata probe only. A successful result does not verify downloading the media bytes."}
