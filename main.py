"""MediaGrab — all-in-one media downloader (FastAPI + yt-dlp + FFmpeg + photo engine)."""
from __future__ import annotations

import asyncio
import io
import mimetypes
import os
from pathlib import Path
import re
import shutil
import time
from copy import copy
from uuid import uuid4
from contextlib import asynccontextmanager
from typing import Literal
from urllib.parse import quote, unquote, urlparse

import httpx
import yt_dlp
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.routing import APIRoute
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from starlette.background import BackgroundTask
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.concurrency import run_in_threadpool

from . import botguard, comment_analytics, comments, feedback, pages
from .admin import require_admin, router as admin_router
from .config import settings
from .detect import analyze
from .extras import download_subtitle
from .jobs import manager
from .keepalive import keep_awake_loop
from .media import AUDIO_PRESETS, build_any, nice_title
from .monitor import monitor
from .ratelimit import limiter
from .security import security_middleware
from .safe_fetch import fetch_image, ImageUnavailable
from .tools import CONVERT_TARGETS, delete_upload, get_upload, probe_upload, save_upload
from .utils import (
    PLATFORM_HOSTS,
    TITLE_INPUT_MAX,
    TITLE_MAX,
    InvalidURL,
    content_disposition,
    detect_platform,
    normalize_title,
    parse_timestamp,
    sign,
    validate_public_url,
    verify,
)
from .ytdl import MediaError, gallery_cache, has_cookies, info_cache

THUMB_REFERERS = {"cdninstagram.com": "https://www.instagram.com/", "fbcdn.net": "https://www.facebook.com/",
                  "tiktokcdn.com": "https://www.tiktok.com/", "tiktokcdn-us.com": "https://www.tiktok.com/",
                  "twimg.com": "https://x.com/"}
PREVIEW_WIDTHS = {240, 360, 480, 720, 1080}


async def _janitor() -> None:
    while True:
        await asyncio.sleep(60)
        try:
            await run_in_threadpool(manager.cleanup)
            limiter.prune()
        except Exception:  # noqa: BLE001
            pass


async def _capacity_loop() -> None:
    while True:
        await asyncio.sleep(2)
        await run_in_threadpool(manager.refresh_capacity)


@asynccontextmanager
async def lifespan(_: FastAPI):
    await run_in_threadpool(manager.start)
    await run_in_threadpool(manager.cleanup)
    task = asyncio.create_task(_janitor())
    capacity = asyncio.create_task(_capacity_loop()) if settings.titan_dynamic_concurrency else None
    keep_awake = asyncio.create_task(keep_awake_loop())
    try:
        yield
    finally:
        task.cancel()
        keep_awake.cancel()
        if capacity:
            capacity.cancel()
        await run_in_threadpool(manager.shutdown)


app = FastAPI(
    title=f"{settings.app_name} API",
    version=settings.version,
    description="Download videos, audio and photos from YouTube, Facebook, Instagram, X, TikTok and more.",
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)
app.middleware("http")(security_middleware)
# compress HTML/CSS/JS/JSON for slow mobile connections (media files are already compressed and excluded)
app.add_middleware(GZipMiddleware, minimum_size=800, exclude_content_types=DEFAULT_EXCLUDED_CONTENT_TYPES + (
    "video/*", "application/octet-stream", "image/heic", "application/x-subrip"))


# API correlation IDs are generated locally; never trust or log caller-supplied IDs.
@app.middleware("http")
async def api_request_trace(request: Request, call_next):
    if not request.url.path.startswith("/api/"):
        return await call_next(request)
    request.state.request_id = uuid4().hex
    response = await call_next(request)
    response.headers["X-Request-ID"] = request.state.request_id
    # Job status and API metadata must not be replayed from intermediary caches.
    # Preserve media streaming, thumbnail caching and existing explicit policies.
    if request.url.path in ("/api/health", "/api/config", "/api/jobs") or (
        request.url.path.startswith("/api/jobs/") and not request.url.path.endswith("/file")
    ):
        response.headers["Cache-Control"] = "no-store"
    return response


# ---------------------------------------------------------------------------- errors
@app.exception_handler(MediaError)
async def media_error_handler(_: Request, exc: MediaError):
    headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after is not None else None
    return JSONResponse({"error": exc.message, "code": exc.code}, status_code=exc.status, headers=headers)


@app.exception_handler(InvalidURL)
async def invalid_url_handler(_: Request, exc: InvalidURL):
    return JSONResponse({"error": str(exc), "code": "invalid_url"}, status_code=400)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException):
    if exc.status_code == 404 and not request.url.path.startswith("/api/"):
        return pages.not_found(request)
    return JSONResponse({"error": exc.detail, "code": f"http_{exc.status_code}"},
                        status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception):
    """Last line of defence: log the failure for operators and answer with the JSON error shape.

    Without this, an unexpected exception leaves a bare 500 that the UI cannot explain and that
    leaves nothing in the Render log stream beyond an ASGI traceback.
    """
    request_id = getattr(request.state, "request_id", None) or uuid4().hex
    route = request.scope.get("route")
    route_template = getattr(route, "path", "unknown")
    monitor.error("request", route_template, "unhandled", type(exc).__name__,
                  route_template, [f"request_id={request_id}"])
    return JSONResponse({"error": "Something went wrong on our side. Please try again in a moment.",
                         "code": "server_error", "request_id": request_id}, status_code=500,
                        headers={"X-Request-ID": request_id})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError):
    first = (exc.errors() or [{}])[0]
    field = ".".join(str(x) for x in first.get("loc", [])[1:]
                     if isinstance(x, int) or (isinstance(x, str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", x))) or "request"
    return JSONResponse({"error": f"Invalid {field}: check the supplied value", "code": "validation"},
                        status_code=422)


def client_ip(request: Request) -> str:
    if settings.trust_proxy:
        fwd = request.headers.get("x-forwarded-for")
        if fwd:
            return fwd.split(",")[0].strip()
        real = request.headers.get("x-real-ip")
        if real:
            return real.strip()
    return request.client.host if request.client else "unknown"


# ---------------------------------------------------------------------------- models
class InfoRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=4096)
    playlist: bool = False


class BatchInfoRequest(BaseModel):
    entries: list[InfoRequest] = Field(..., min_length=1, max_length=5)


class DownloadOptions(BaseModel):
    aspect_ratio: Literal["original", "16:9", "9:16", "1:1", "4:5"] = "original"
    tiktok_watermark: bool = False
    trim_start: str | None = Field(None, max_length=16)
    trim_end: str | None = Field(None, max_length=16)
    precise_cut: bool = False
    sponsorblock: bool = False
    embed_subs: bool = False
    sub_lang: str | None = Field(None, max_length=24)
    prefer_h264: bool = True
    embed_metadata: bool | None = None
    filename: str | None = Field(None, max_length=150)


class DownloadRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=4096)
    kind: Literal["video", "audio", "gallery"] = "video"
    quality: str = Field("best", max_length=16)
    label: str | None = Field(None, max_length=24)
    playlist_index: int | None = Field(None, ge=1, le=10000)
    items: list[int] | None = Field(None, max_length=500)
    title: str | None = Field(None, max_length=TITLE_MAX)
    thumbnail: str | None = Field(None, max_length=4096)
    options: DownloadOptions = Field(default_factory=DownloadOptions)

    @field_validator("title", mode="before")
    @classmethod
    def _normalize_title(cls, v: object) -> object:
        """Long captions are normalised, not rejected.

        A social post's caption is legitimately longer than any title we store (the job keeps 200 chars
        and the filename 120), and it used to fail with "Invalid title: String should have at most 300
        characters" — blocking 1080p on Facebook videos whose caption is long. Real captions are normalised
        here, before the length limit, so nothing that passes is longer than TITLE_MAX — while a payload
        that is absurdly long is still rejected rather than quietly swallowed.
        """
        if not isinstance(v, str):
            return v
        if len(v) > TITLE_INPUT_MAX:
            raise ValueError(f"String should have at most {TITLE_INPUT_MAX} characters")
        return normalize_title(v)


class ContentHint(BaseModel):
    """What the downloader already know about this link — used ONLY to refine the content type.

    Deliberately tiny: a client can influence the label it sees, never the records or the counts.
    """
    media_type: str | None = Field(None, max_length=24)
    entries: int | None = Field(None, ge=0, le=500)
    has_video: bool | None = None
    ext: str | None = Field(None, max_length=8)


class CommentsRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=2048)
    cursor: str | None = Field(None, max_length=512)
    limit: int = Field(25, ge=1, le=100)
    refresh: bool = False
    hint: ContentHint | None = None


class CommentRepliesRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=2048)
    comment_id: str = Field(..., min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_\-.]+$")
    limit: int = Field(25, ge=1, le=100)
    refresh: bool = False


class ProfilePostsRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=2048)


class FeedbackRequest(BaseModel):
    """A user report. Every field is clamped server-side too (feedback.normalize), not just here."""
    kind: str = Field("bug", max_length=20)
    severity: str = Field("normal", max_length=12)
    message: str = Field(..., min_length=10, max_length=4000)
    email: str = Field("", max_length=254)
    reply: bool = False
    meta: dict = Field(default_factory=dict)


class SubtitleRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=4096)
    lang: str = Field(..., min_length=1, max_length=24, pattern=r"^[A-Za-z0-9_\-]+$")
    auto: bool = False
    fmt: Literal["srt", "vtt"] = "srt"


class UploadRef(BaseModel):
    upload_id: str = Field(..., min_length=24, max_length=24, pattern=r"^[a-f0-9]{24}$")


class ConvertRequest(UploadRef):
    target: str = Field("mp3-320", max_length=16)


# ---------------------------------------------------------------------------- core API
@app.get("/api/health", tags=["system"])
async def health():
    ffmpeg_ok = bool(shutil.which("ffmpeg") or settings.ffmpeg_location)
    runtimes = [rt for rt in settings.js_runtimes if shutil.which(rt)]
    return {
        "status": "ok",
        "app": settings.app_name,
        "version": settings.version,
        "revision": os.getenv("RENDER_GIT_COMMIT", ""),
        "yt_dlp": yt_dlp.version.__version__,
        "photo_engine_revision": "native-share-cookies-2",
        "ffmpeg": ffmpeg_ok,
        "js_runtimes": runtimes,
        "jobs": manager.counts(),
        "stats": {k: v for k, v in manager.stats.items() if k != "started_at"},
        "uptime": int(time.time() - manager.stats["started_at"]),
        "cookies": {p: has_cookies(p) for p in PLATFORM_HOSTS},
    }


@app.get("/api/config", tags=["system"])
async def config():
    return {
        "app_name": settings.app_name,
        "version": settings.version,
        "max_duration_minutes": settings.max_duration_minutes,
        "max_playlist_items": settings.max_playlist_items,
        "max_gallery_items": settings.max_gallery_items,
        "max_filesize_mb": settings.max_filesize_mb,
        "max_upload_mb": settings.max_upload_mb,
        "max_concurrent_downloads": settings.max_concurrent_downloads,
        "file_ttl_minutes": settings.file_ttl_minutes,
        "platforms": list(PLATFORM_HOSTS),
        "audio_presets": [{"id": k, "label": v["label"], "quality": v["quality"]} for k, v in AUDIO_PRESETS.items()],
        "convert_targets": [{"id": k, "label": v["label"]} for k, v in CONVERT_TARGETS.items()],
        "admin": settings.admin_enabled,
    }


@app.get("/api/v1/capabilities", tags=["system"])
async def api_capabilities():
    """Discover the current API contract without probing external media services."""
    return JSONResponse({
        "contract_version": 1,
        "platforms": list(PLATFORM_HOSTS),
        "app_version": settings.version,
        "openapi": "/api/openapi.json",
        "config": "/api/config",
        "health": "/api/health",
        "media": {"info": "/api/info", "formats": "/api/formats", "subtitles": "/api/subtitles",
                  "batch_info": "/api/v1/media/batch-info", "batch_info_limit": 5},
        "jobs": {"create": "/api/download", "batch_create": "/api/v1/jobs/batch", "batch_limit": 5, "list": "/api/jobs",
                 "status": "/api/jobs/{job_id}", "actions": ["cancel", "pause", "resume", "retry"]},
        "format_size_status": ["exact", "estimated", "unknown"],
        "request_id_header": "X-Request-ID",
        "availability": "Source and format availability depend on upstream services.",
    }, headers={"Cache-Control": "no-store"})


@app.post("/api/info", tags=["media"])
async def api_info(body: InfoRequest, request: Request):
    """Detect what a link contains (video / audio / playlist / photo / carousel / album / mixed) and list
    every genuinely available download option."""
    limiter.enforce(f"info:{client_ip(request)}", settings.rate_limit_info)
    url = await run_in_threadpool(validate_public_url, body.url)
    result = await run_in_threadpool(analyze, url, body.playlist)
    return build_any(result, url)


@app.post("/api/v1/media/batch-info", tags=["media"])
async def api_batch_info(body: BatchInfoRequest, request: Request):
    """Inspect up to five links sequentially; never create download jobs."""
    results = []
    seen = set()
    for index, entry in enumerate(body.entries):
        key = (entry.url.strip(), entry.playlist)
        if key in seen:
            results.append({"index": index, "status": "duplicate"})
            continue
        seen.add(key)
        try:
            data = await api_info(entry, request)
            results.append({"index": index, "status": "ok", "data": data})
        except InvalidURL:
            results.append({"index": index, "status": "error", "code": "invalid_url"})
        except MediaError as exc:
            results.append({"index": index, "status": "error", "code": exc.code})
        except HTTPException as exc:
            if exc.status_code == 429:
                raise
            results.append({"index": index, "status": "error", "code": f"http_{exc.status_code}"})
    return JSONResponse({"results": results}, headers={"Cache-Control": "no-store"})


@app.post("/api/formats", tags=["media"])
async def api_formats(body: InfoRequest, request: Request):
    """Every raw format of a video (metadata viewer): resolution, codecs, bitrates, sizes, protocol."""
    limiter.enforce(f"info:{client_ip(request)}", settings.rate_limit_info)
    url = await run_in_threadpool(validate_public_url, body.url)
    result = await run_in_threadpool(analyze, url, False)
    raw = result.get("raw") or {}
    fmts = []
    for f in raw.get("formats") or []:
        w, h = f.get("width"), f.get("height")
        fmts.append({
            "id": f.get("format_id"), "ext": f.get("ext"), "note": f.get("format_note"),
            "width": w, "height": h, "resolution": f"{w}×{h}" if (w and h) else (f.get("resolution") or None),
            "fps": f.get("fps"), "vcodec": None if f.get("vcodec") in (None, "none") else f.get("vcodec"),
            "acodec": None if f.get("acodec") in (None, "none") else f.get("acodec"),
            "tbr": f.get("tbr"), "vbr": f.get("vbr"), "abr": f.get("abr"), "asr": f.get("asr"),
            "channels": f.get("audio_channels"), "dynamic_range": f.get("dynamic_range"),
            "size": f.get("filesize") or f.get("filesize_approx"), "approx": not f.get("filesize"),
            "protocol": f.get("protocol"), "language": f.get("language"),
            "size_status": "exact" if f.get("filesize") else ("estimated" if f.get("filesize_approx") else "unknown"),
        })
    return {
        "id": raw.get("id"), "title": nice_title(raw) if raw else None, "duration": raw.get("duration"),
        "extractor": raw.get("extractor_key"), "platform": detect_platform(url), "formats": fmts,
        "gallery": bool(result.get("gallery")),
    }


@app.post("/api/download", tags=["jobs"])
async def api_download(body: DownloadRequest, request: Request):
    """Start a background job. kind = video | audio | gallery (photos/carousel items; several → ZIP)."""
    ip = client_ip(request)
    limiter.enforce(f"dl:{ip}", settings.rate_limit_download)

    quality = (body.quality or "best").strip().lower()
    items: list[int] = []
    if body.kind == "audio":
        if quality not in AUDIO_PRESETS:
            raise HTTPException(400, "Unknown audio format")
        label = AUDIO_PRESETS[quality]["tag"]
    elif body.kind == "gallery":
        if body.items is not None and (not body.items or any(i < 1 or i > settings.max_gallery_items for i in body.items)):
            raise HTTPException(400, "Invalid gallery selection; select at least one valid item")
        items = sorted(set(body.items or []))
        quality = "all" if not items else "items"
        label = ""
    else:
        if quality != "best" and not (re.fullmatch(r"[0-9]{1,4}", quality) and 100 <= int(quality) <= 8640):
            raise HTTPException(400, "Invalid video quality")
        label = (body.label or (f"{quality}p" if quality != "best" else "best")).strip()

    o = body.options
    try:
        start = parse_timestamp(o.trim_start)
        end = parse_timestamp(o.trim_end)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    if start is not None and end is not None and end <= start:
        raise HTTPException(400, "Trim end time must be after the start time")
    if o.sub_lang and not re.fullmatch(r"[A-Za-z0-9_\-]{1,24}", o.sub_lang):
        raise HTTPException(400, "Invalid subtitle language")

    url = await run_in_threadpool(validate_public_url, body.url)
    platform = detect_platform(url)

    if manager.active_count(ip) >= settings.max_jobs_per_ip:
        raise HTTPException(429, f"You already have {settings.max_jobs_per_ip} downloads in progress. "
                                 "Please wait for some to finish.")

    title = (body.title or "").strip()[:200]
    if body.kind == "gallery":
        g = gallery_cache.peek(url)
        if g:
            sel = [it for it in g["items"] if not items or it["index"] in items]
            if not sel:
                raise HTTPException(400, "Please select at least one item")
            kinds = {it["type"] for it in sel}
            if len(sel) == 1:
                label = {"image": "Photo", "video": "Video", "audio": "Sound"}[sel[0]["type"]]
            else:
                label = (f"{len(sel)} photos" if kinds == {"image"} else f"{len(sel)} files") + " · ZIP"
            title = title or (g.get("title") or "")[:200]
        else:
            label = "Photos"
    else:
        cached = None if body.playlist_index else info_cache.peek(url)
        if cached:
            if cached.get("is_live") or cached.get("live_status") in ("is_live", "is_upcoming"):
                raise MediaError("Live streams and upcoming premieres can't be downloaded until they end.", "live")
            dur = cached.get("duration") or 0
            if settings.max_duration_minutes and dur > settings.max_duration_minutes * 60 and start is None and end is None:
                raise MediaError(
                    f"Videos longer than {settings.max_duration_minutes} minutes aren't allowed on this server. "
                    "Use Trim to download a part of it.", "too_long")
            title = title or nice_title(cached)[:200]

    if o.tiktok_watermark and (platform != "tiktok" or body.kind != "video"):
        raise HTTPException(400, "Watermarked source is only available for TikTok video")
    if o.aspect_ratio != "original" and body.kind != "video":
        raise HTTPException(400, "Aspect ratio presets require video")

    options = {
        "aspect_ratio": o.aspect_ratio,
        "tiktok_watermark": o.tiktok_watermark,
        "trim_start_s": start,
        "trim_end_s": end,
        "precise_cut": o.precise_cut,
        "sponsorblock": o.sponsorblock,
        "embed_subs": o.embed_subs,
        "sub_lang": o.sub_lang,
        "prefer_h264": o.prefer_h264,
        "embed_metadata": o.embed_metadata if o.embed_metadata is not None else body.kind == "audio",
        "filename": (o.filename or "").strip() or None,
        "items": items,
    }
    thumb = body.thumbnail if (body.thumbnail or "").startswith("/api/thumb?") else None
    job = await run_in_threadpool(
        manager.create,
        url=url, platform=platform, kind=body.kind, quality=quality, options=options, client_ip=ip,
        playlist_index=body.playlist_index, title=title, thumbnail=thumb, label=label,
    )
    return manager.public(job)


class BatchDownloadRequest(BaseModel):
    entries: list[DownloadRequest] = Field(..., min_length=1, max_length=5)


@app.post("/api/v1/jobs/batch", tags=["jobs"])
async def api_batch_download(body: BatchDownloadRequest, request: Request):
    """Explicit batch submission; partial success is possible. Never replay automatically."""
    results = []
    seen = set()
    for index, entry in enumerate(body.entries):
        key = entry.model_dump_json(exclude={"title", "thumbnail", "label"})
        if key in seen:
            results.append({"index": index, "status": "duplicate"})
            continue
        seen.add(key)
        try:
            job = await api_download(entry, request)
            results.append({"index": index, "status": "created", "job": job})
        except (HTTPException, MediaError, InvalidURL) as exc:
            code = ("invalid_url" if isinstance(exc, InvalidURL) else
                    exc.code if isinstance(exc, MediaError) else f"http_{exc.status_code}")
            results.append({"index": index, "status": "error", "code": code})
            if getattr(exc, "status_code", getattr(exc, "status", None)) == 429:
                results.extend({"index": i, "status": "not_submitted"} for i in range(index + 1, len(body.entries)))
                break
    return JSONResponse({"results": results}, headers={"Cache-Control": "no-store"})


@app.get("/api/jobs", tags=["jobs"])
async def list_jobs(ids: str = Query("", max_length=4000)):
    wanted = [i for i in ids.split(",") if re.fullmatch(r"[a-f0-9]{16}", i)][:100]
    jobs, missing = [], []
    for jid in wanted:
        job = manager.get(jid)
        if job:
            jobs.append(manager.public(job))
        else:
            missing.append(jid)
    return {"jobs": jobs, "missing": missing}


def _job_or_404(job_id: str):
    job = manager.get(job_id) if re.fullmatch(r"[a-f0-9]{16}", job_id or "") else None
    if not job:
        raise HTTPException(404, "Job not found or expired")
    return job


@app.get("/api/jobs/{job_id}", tags=["jobs"])
async def get_job(job_id: str):
    return manager.public(_job_or_404(job_id))


@app.delete("/api/jobs/{job_id}", tags=["jobs"])
async def delete_job(job_id: str):
    job = _job_or_404(job_id)
    await run_in_threadpool(manager.remove, job_id)
    return {"ok": True, "status": job.status}


@app.post("/api/jobs/{job_id}/cancel", tags=["jobs"])
async def cancel_job(job_id: str):
    """Stop a job but keep it in the list (it can be retried). DELETE removes it entirely."""
    _job_or_404(job_id)
    return manager.public(await run_in_threadpool(manager.cancel, job_id))


@app.post("/api/jobs/{job_id}/pause", tags=["jobs"])
async def pause_job(job_id: str):
    _job_or_404(job_id)
    return manager.public(await run_in_threadpool(manager.pause, job_id))


@app.post("/api/jobs/{job_id}/resume", tags=["jobs"])
async def resume_job(job_id: str, request: Request):
    _job_or_404(job_id)
    limiter.enforce(f"dl:{client_ip(request)}", settings.rate_limit_download)
    return manager.public(await run_in_threadpool(manager.resume, job_id))


@app.post("/api/jobs/{job_id}/retry", tags=["jobs"])
async def retry_job(job_id: str, request: Request):
    _job_or_404(job_id)
    limiter.enforce(f"dl:{client_ip(request)}", settings.rate_limit_download)
    if manager.active_count(client_ip(request)) >= settings.max_jobs_per_ip:
        raise HTTPException(429, "Too many active downloads; wait before retrying.")
    return manager.public(await run_in_threadpool(manager.retry, job_id))


@app.get("/api/jobs/{job_id}/file", tags=["jobs"])
async def job_file(job_id: str, inline: int = 0):
    job = manager.get(job_id) if re.fullmatch(r"[a-f0-9]{16}", job_id or "") else None
    if not job:
        raise HTTPException(404, "This download has expired. Please download it again.")
    if job.status != "finished" or not job.filepath:
        raise HTTPException(409, "File is not ready yet")
    path = job.filepath
    try:
        if not manager._valid_output(Path(path), settings.download_dir / job.id):
            raise OSError("Invalid job file")
        open(path, "rb").close()
    except OSError:
        raise HTTPException(410, "This file has been cleaned up. Please download it again.") from None
    job.served += 1
    media_type = mimetypes.guess_type(job.filename or path)[0] or "application/octet-stream"
    response = FileResponse(
        path,
        media_type=media_type,
        headers={
            "Content-Disposition": content_disposition(job.filename or "media", inline=bool(inline)),
            "Cache-Control": "private, max-age=600",
        },
    )
    # Amortize file reads and ASGI sends for completed media transfers.
    response.chunk_size = 256 * 1024
    return response


# ---------------------------------------------------------------------------- comment intelligence
# Scope is deliberately Facebook / Instagram / TikTok / X only — YouTube is excluded from this feature and
# nothing in the downloader's YouTube path is touched. Every response says whether data came from a platform
# API, from public retrieval, or not at all; nothing is generated to fill a gap.
@app.get("/api/comments/support", tags=["comments"])
async def comments_support(request: Request, url: str = Query(..., min_length=4, max_length=2048)):
    """What can be done with this exact link.

    Normally answered without a network call. A short/share link is the one exception: its real target is only
    knowable by following the platform's own redirect, so we do that (and say so) instead of mistaking an
    opaque code for a post or a profile.
    """
    target = url
    resolved = None
    if comments.needs_redirect(url):
        try:
            info = await run_in_threadpool(comments.resolve_short_link, url)
            target = info.get("url") or url
            resolved = target if info.get("resolved") else None
        except comments.ProviderError as exc:
            # A short-link failure is classified exactly like any other: category + what the reader can do.
            return {"platform": comments.media_ref(url)["platform"], "supported": False, **exc.as_dict(),
                    "required": [], "features": {}, "content_type": "unknown", "content_label": None,
                    "resolved_url": None}
    out = comments.support_for(target)
    out["resolved_url"] = resolved
    # A post we cannot read still has a public preview. Fetching it costs one request and gives the reader
    # evidence the link is real, instead of a panel that only says "no".
    if not out.get("supported"):
        prev = await run_in_threadpool(comments.preview_for, target)
        if prev.get("image"):
            prev["src"] = f"/api/thumb?u={quote(prev['image'], safe='')}&s={sign(prev['image'])}&w=480"
        out["preview"] = prev
        out["third_party"] = comments.third_party_note(out.get("platform"), out)
    return out


def _hint_to_info(hint) -> dict | None:
    """Map the client's tiny content hint onto the shape ``refine_content`` reads."""
    if not hint:
        return None
    info: dict = {}
    if hint.entries:
        info["entries"] = [{}] * int(hint.entries)
    if hint.has_video:
        info["formats"] = [{"vcodec": "avc1"}]
    if hint.ext:
        info["ext"] = hint.ext
    if hint.media_type == "carousel":
        info["entries"] = info.get("entries") or [{}, {}]
    return info or None


@app.post("/api/comments", tags=["comments"])
async def comments_page(body: CommentsRequest, request: Request):
    """One page of real comments (cursor pagination)."""
    limiter.enforce(f"cm:{client_ip(request)}", settings.rate_limit_info)
    url = await run_in_threadpool(validate_public_url, body.url)
    if comments.needs_redirect(url):
        try:
            url = (await run_in_threadpool(comments.resolve_short_link, url)).get("url") or url
        except comments.ProviderError:
            pass    # the provider below reports the same failure with the platform's own wording
    info = _hint_to_info(body.hint)
    return await run_in_threadpool(
        lambda: comments.fetch(url, cursor=body.cursor, limit=body.limit, refresh=body.refresh, info=info))


@app.post("/api/comments/replies", tags=["comments"])
async def comment_replies(body: CommentRepliesRequest, request: Request):
    """Replies to one comment (one level down) — the result-panel viewer's "expand replies"."""
    limiter.enforce(f"cm:{client_ip(request)}", settings.rate_limit_info)
    url = await run_in_threadpool(validate_public_url, body.url)
    return await run_in_threadpool(
        lambda: comments.fetch_comment_replies(url, body.comment_id, limit=body.limit, refresh=body.refresh))


@app.post("/api/comments/profile", tags=["comments"])
async def profile_posts(body: ProfilePostsRequest, request: Request):
    """A profile link → the posts whose comments this server may read. Never scrapes the profile page."""
    limiter.enforce(f"cm:{client_ip(request)}", settings.rate_limit_info)
    url = await run_in_threadpool(validate_public_url, body.url)
    return await run_in_threadpool(lambda: comments.resolve_profile(url))


@app.get("/api/comments/analytics", tags=["comments"])
async def comments_analytics(request: Request,
                             url: str = Query(..., min_length=4, max_length=2048),
                             days: int | None = Query(None, ge=1, le=3650),
                             metric: str = Query("likes", max_length=16),
                             media_type: str | None = Query(None, max_length=24),
                             entries: int | None = Query(None, ge=0, le=500),
                             has_video: bool | None = Query(None),
                             refresh: bool = False):
    """The seven-feature report over the comments that were actually retrieved."""
    limiter.enforce(f"cm:{client_ip(request)}", settings.rate_limit_info)
    target = await run_in_threadpool(validate_public_url, url)
    resolved_url = None
    # Resolve a short/share link first: the platform's redirect is the only source of truth for the post id.
    if comments.needs_redirect(target):
        try:
            short = await run_in_threadpool(comments.resolve_short_link, target)
            target = short.get("url") or target
            resolved_url = target
        except comments.ProviderError as exc:
            return JSONResponse({"ok": False, **exc.as_dict(),
                                 "platform": comments.media_ref(target)["platform"], "support": None,
                                 "content_type": "unknown", "content_label": None, "retrieved": 0,
                                 "comments": [], "report": None, "resolved_url": None})
    if comments.media_ref(target)["kind"] == "profile":
        # A profile has no single comment list — list its readable posts instead of pretending it failed.
        profile = await run_in_threadpool(lambda: comments.resolve_profile(target))
        return JSONResponse({**profile, "report": None, "comments": [], "retrieved": 0,
                             "platform_total": None}, status_code=200)
    hint = _hint_to_info(ContentHint(media_type=media_type, entries=entries, has_video=has_video))
    payload = await run_in_threadpool(
        lambda: comments.fetch_all(target, limit=settings.comments_page_size,
                                   max_pages=settings.comments_max_pages, refresh=refresh, info=hint))
    if not payload.get("ok"):
        # A platform that cannot be read is reported as such — never as an empty analysis.
        return JSONResponse({
            # `fix` travels with every failure so the page can tell a credential problem from a dead link.
            "ok": False, "status": payload.get("status"), "reason": payload.get("reason"),
            "fix": payload.get("fix"), "title": payload.get("title"),
            "platform": payload.get("platform"), "support": payload.get("support"),
            "content_type": payload.get("content_type"), "content_label": payload.get("content_label"),
            "retrieved": 0, "comments": [], "report": None, "resolved_url": resolved_url,
        })
    report = comment_analytics.build_report(
        payload["comments"], days=days, top_metric=metric,
        platform_total=payload.get("platform_total"), support=payload.get("support"))
    return {
        "ok": True,
        "platform": payload.get("platform"),
        "content_type": payload.get("content_type"),
        "content_label": payload.get("content_label"),
        "retrieved": payload.get("retrieved"),
        "platform_total": payload.get("platform_total"),
        "has_more": payload.get("has_more"),
        "truncated": payload.get("truncated"),
        # The cursor that continues this collection. Without it "load more" could only repeat page one.
        "next_cursor": payload.get("next_cursor") if payload.get("has_more") else None,
        "replies_available": payload.get("replies_available"),
        "pages": payload.get("pages"),
        "support": payload.get("support"),
        "notice": payload.get("notice"),
        "reply_records_note": payload.get("reply_records_note"),
        "fetched_at": payload.get("fetched_at"),
        "resolved_url": resolved_url,
        "comments": payload["comments"],
        "report": report,
    }


@app.post("/api/feedback", tags=["system"])
async def api_feedback(body: FeedbackRequest, request: Request):
    """Store one feedback / bug report. No account, no email required, rate-limited per IP.

    Returns the stored id so the UI can say "report ab12cd34 is saved" instead of a vague thank-you.
    """
    ip = client_ip(request)
    limiter.enforce(f"fb:{ip}", settings.rate_limit_info)
    try:
        result = await run_in_threadpool(
            feedback.submit,
            {"kind": body.kind, "severity": body.severity, "message": body.message,
             "email": body.email, "reply": body.reply, "meta": body.meta},
            ip,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    except feedback.FeedbackError as exc:
        raise HTTPException(503, str(exc)) from None
    return result


@app.get("/api/feedback", tags=["system"])
async def api_feedback_read(request: Request, limit: int = Query(50, ge=1, le=500)):
    """Recent reports. Admin session required — the file itself never leaves the server otherwise."""
    require_admin(request)
    return {"items": feedback.recent(limit), "stats": feedback.stats()}


@app.post("/api/feedback/export", tags=["system"])
async def api_feedback_export(request: Request):
    """Download the whole feedback file as JSON (admin session + CSRF header, same as every admin POST)."""
    require_admin(request)
    rows = feedback.recent(10_000)
    body = json.dumps(rows, ensure_ascii=False, indent=2)
    return Response(body, media_type="application/json", headers={
        "Content-Disposition": content_disposition("feedback.json", "mediagrab-feedback"),
        "Cache-Control": "no-store",
    })


@app.post("/api/subtitles", tags=["media"])
async def api_subtitles(body: SubtitleRequest, request: Request):
    limiter.enforce(f"dl:{client_ip(request)}", settings.rate_limit_download)
    url = await run_in_threadpool(validate_public_url, body.url)
    path, name, tmp = await run_in_threadpool(download_subtitle, url, body.lang, body.auto, body.fmt)
    media_type = "application/x-subrip" if path.suffix == ".srt" else "text/vtt"
    return FileResponse(
        path,
        media_type=media_type,
        headers={"Content-Disposition": content_disposition(name)},
        background=BackgroundTask(shutil.rmtree, tmp, True),
    )


def _resize(content: bytes, width: int) -> tuple[bytes, str] | None:
    try:
        from PIL import Image
    except ImportError:
        return None
    try:
        img = Image.open(io.BytesIO(content))
        if img.format == "JPEG":
            img.draft("RGB", (width, width * 4))
        if img.width <= width:
            return None
        img = img.convert("RGB") if img.mode not in ("RGB", "RGBA") else img
        img.thumbnail((width, width * 4))
        out = io.BytesIO()
        img.save(out, "WEBP", quality=78, method=4)
        return out.getvalue(), "image/webp"
    except Exception:  # noqa: BLE001
        return None


@app.get("/api/thumb", tags=["media"])
async def thumbnail_proxy(u: str = Query(..., max_length=4096), s: str = Query(..., max_length=64),
                          dl: int = 0, name: str = Query("thumbnail", max_length=120), w: int = 0):
    """Signed same-origin image proxy (previews are resized when `w` is given)."""
    if not verify(u, s):
        raise HTTPException(403, "Invalid signature")
    host = (urlparse(u).hostname or "").lower()
    referer = next((ref for dom, ref in THUMB_REFERERS.items() if host == dom or host.endswith('.' + dom)), None)
    try:
        content, ctype = await fetch_image(u, referer=referer)
    except InvalidURL:
        raise HTTPException(403, "Image address is not allowed") from None
    except (httpx.HTTPError, ImageUnavailable, TimeoutError):
        raise HTTPException(502, "Image preview unavailable. You can still try the original post.") from None
    if w in PREVIEW_WIDTHS and not dl:
        resized = await run_in_threadpool(_resize, content, w)
        if resized:
            content, ctype = resized
    headers = {"Cache-Control": "public, max-age=86400", "Content-Security-Policy": "default-src 'none'; sandbox",
               "X-Content-Type-Options": "nosniff"}
    if dl:
        ext = {"image/jpeg": ".jpg", "image/webp": ".webp", "image/png": ".png", "image/gif": ".gif",
               "image/avif": ".avif", "image/heic": ".heic"}.get(ctype, mimetypes.guess_extension(ctype) or ".jpg")
        headers["Content-Disposition"] = content_disposition(f"{name}{ext}")
    return Response(content=content, media_type=ctype, headers=headers)


# ---------------------------------------------------------------------------- Media Tools
@app.post("/api/tools/upload", tags=["tools"])
async def tools_upload(request: Request):
    """Raw-body upload (header `X-Filename`). Files are private, size-limited and auto-deleted."""
    limiter.enforce(f"tools:{client_ip(request)}", settings.rate_limit_tools)
    name = unquote(request.headers.get("x-filename", "file"))[:200]
    length = request.headers.get("content-length")
    meta = await save_upload(request.stream(), name, int(length) if length and length.isdigit() else None)
    return {"upload_id": meta["id"], "name": meta["name"], "size": meta["size"], "kind": meta["kind"],
            "expires_in": settings.file_ttl_minutes * 60}


@app.post("/api/tools/probe", tags=["tools"])
async def tools_probe(body: UploadRef, request: Request):
    limiter.enforce(f"tools:{client_ip(request)}", settings.rate_limit_tools * 3)
    return await run_in_threadpool(probe_upload, body.upload_id)


@app.post("/api/tools/convert", tags=["tools"])
async def tools_convert(body: ConvertRequest, request: Request):
    ip = client_ip(request)
    limiter.enforce(f"tools:{ip}", settings.rate_limit_tools)
    if body.target not in CONVERT_TARGETS:
        raise HTTPException(400, "Unknown output format")
    _, meta = await run_in_threadpool(get_upload, body.upload_id)
    if manager.active_count(ip) >= settings.max_jobs_per_ip:
        raise HTTPException(429, "Too many jobs in progress. Please wait for some to finish.")
    job = await run_in_threadpool(
        manager.create,
        url=f"upload:{body.upload_id}", platform="local", kind="convert", quality=body.target,
        options={"upload_id": body.upload_id, "target": body.target}, client_ip=ip,
        title=meta["name"].rsplit(".", 1)[0][:200], label=CONVERT_TARGETS[body.target]["label"].split(" (")[0],
    )
    return manager.public(job)


@app.delete("/api/tools/upload/{upload_id}", tags=["tools"])
async def tools_delete(upload_id: str):
    await run_in_threadpool(delete_upload, upload_id)
    return {"ok": True}


# ---------------------------------------------------------------------------- admin + pages + static
app.include_router(admin_router)
app.include_router(botguard.router)
app.include_router(pages.router)


app.mount("/static", StaticFiles(directory=settings.static_dir), name="static")


def _enable_head() -> None:
    """Allow `HEAD` on every GET route.

    Starlette adds HEAD automatically only for bare `Route` objects, not for FastAPI `APIRoute`s, so
    HEAD used to answer 405 on every page and API endpoint (health checks, link checkers and HTTP
    clients built on HEAD). Registering it keeps HEAD cheap: `FileResponse`/`StreamingResponse` send
    headers only, so a HEAD on a multi-gigabyte download never reads the file.
    """
    def walk(routes) -> None:
        for route in tuple(routes):
            methods = getattr(route, "methods", None)
            if methods and "GET" in methods and "HEAD" not in methods:
                if isinstance(route, APIRoute):
                    head = copy(route)
                    head.methods = {"HEAD"}
                    head.operation_id = f"{route.operation_id or route.unique_id}_head"
                    routes.append(head)
                else:
                    methods.add("HEAD")
            children = getattr(route, "routes", None)
            if children:
                walk(children)
                continue
            # FastAPI >= 0.116 keeps `include_router` routes inside an ``_IncludedRouter`` wrapper
            router = getattr(route, "original_router", None) or getattr(route, "router", None)
            inner = getattr(router, "routes", None) if router is not None else None
            if inner:
                walk(inner)

    walk(app.routes)


_enable_head()
monitor.count("boot")
