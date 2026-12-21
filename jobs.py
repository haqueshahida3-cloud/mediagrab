"""Background jobs: queue, progress, pause/resume, retry, cancellation, verification and cleanup.

Job kinds:  video | audio  (yt-dlp + FFmpeg)   gallery (photos / carousel items, ZIP)   convert (Media Tools)
"""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
import sqlite3
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import yt_dlp
from yt_dlp.postprocessor.common import PostProcessor
from yt_dlp.utils import DownloadCancelled, DownloadError

from .config import settings
from .media import AUDIO_PRESETS, codec_name, display_res, nice_title
from .monitor import monitor
from .titan_journal import JobJournal
from .titan_resources import DownloadCapacity, HARD_MEMORY_PERCENT, memory_percent
from .utils import clean_title, image_dimensions, proxied_image, require_supported_media, InvalidURL
from .ytdl import (
    TRANSIENT_CODES,
    Attempt,
    CollectLogger,
    MediaError,
    base_opts,
    has_cookies,
    humanize_error,
    info_cache,
    is_youtube_retryable,
    private_cookies,
    youtube_attempts,
    canonical_youtube_url,
    resolve_media_share,
)

MB = 1024 * 1024
ACTIVE = {"queued", "preparing", "downloading", "processing"}
DONE = {"finished", "error", "cancelled"}
PAUSABLE_KINDS = {"video", "audio", "gallery"}

# Process-local cooldown for confirmed YouTube download throttling.
_youtube_cooldown_lock = threading.Lock()
_youtube_cooldown_until = 0.0
_youtube_last_throttle = None
_youtube_throttle_streak = 0


def _youtube_cooldown_remaining() -> int:
    with _youtube_cooldown_lock:
        return max(0, int(_youtube_cooldown_until - time.monotonic() + 0.999))


def _record_youtube_throttle() -> None:
    global _youtube_cooldown_until, _youtube_last_throttle, _youtube_throttle_streak
    with _youtube_cooldown_lock:
        now = time.monotonic()
        if _youtube_last_throttle is None or now - _youtube_last_throttle >= 900:
            _youtube_throttle_streak = 0
        _youtube_throttle_streak = min(4, _youtube_throttle_streak + 1)
        _youtube_last_throttle = now
        delay = min(300, 60 * 2 ** (_youtube_throttle_streak - 1))
        _youtube_cooldown_until = max(_youtube_cooldown_until, now + delay)


PP_STAGES = [
    ("Merger", "merging"),
    ("ExtractAudio", "converting"),
    ("EmbedThumbnail", "embedding_thumbnail"),
    ("ThumbnailsConvertor", "thumbnail"),
    ("Metadata", "metadata"),
    ("EmbedSubtitle", "embedding_subs"),
    ("SubtitlesConvertor", "subtitles"),
    ("SponsorBlock", "sponsorblock"),
    ("ModifyChapters", "sponsorblock"),
    ("VideoConvertor", "converting"),
    ("VideoRemuxer", "converting"),
    ("Fixup", "finalizing"),
    ("MoveFiles", "finalizing"),
]

_SKIP_SUFFIXES = {".part", ".ytdl", ".jpg", ".jpeg", ".webp", ".png", ".vtt", ".srt", ".json", ".temp", ".txt"}


def tool(name: str) -> str:
    """Path of ffmpeg/ffprobe honouring FFMPEG_LOCATION (dir or binary path)."""
    loc = settings.ffmpeg_location
    if loc:
        p = Path(loc)
        if p.is_dir():
            return str(p / name)
        return str(p.with_name(p.name.replace("ffmpeg", name))) if "ffmpeg" in p.name else str(p)
    return shutil.which(name) or name


def ffprobe(path: Path) -> dict:
    try:
        r = subprocess.run(
            [tool("ffprobe"), "-v", "error", "-show_format", "-show_streams", "-of", "json", str(path)],
            capture_output=True, text=True, timeout=90,
        )
        return json.loads(r.stdout or "{}")
    except (OSError, ValueError, subprocess.SubprocessError):
        return {}


def _fps(rate: str | None) -> float | None:
    try:
        num, den = (rate or "0/1").split("/")
        val = float(num) / float(den or 1)
        return round(val, 2) if val > 0 else None
    except (ValueError, ZeroDivisionError):
        return None


def media_summary(probe: dict) -> dict:
    """Compact description of an output file (shown in the download manager)."""
    streams = probe.get("streams") or []
    fmt = probe.get("format") or {}
    v = next((s for s in streams if s.get("codec_type") == "video"
              and not (s.get("disposition") or {}).get("attached_pic")), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    out: dict = {
        "container": (fmt.get("format_name") or "").split(",")[0] or None,
        "duration": round(float(fmt.get("duration") or 0), 2) or None,
        "bitrate": int(fmt.get("bit_rate") or 0) or None,
    }
    if v:
        w, h = v.get("width"), v.get("height")
        out.update({
            "width": w, "height": h, "res": display_res(w, h) or None,
            "vcodec": codec_name(v.get("codec_name")) or (v.get("codec_name") or "").upper() or None,
            "fps": _fps(v.get("avg_frame_rate")) or _fps(v.get("r_frame_rate")),
            "hdr": v.get("color_transfer") in ("smpte2084", "arib-std-b67"),
        })
    if a:
        out.update({
            "acodec": (a.get("codec_name") or "").upper() or None,
            "audio_bitrate": int(a.get("bit_rate") or 0) or None,
            "sample_rate": int(a.get("sample_rate") or 0) or None,
            "channels": a.get("channels"),
        })
    return out


class _Skipped(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class _PlanPP(PostProcessor):
    """Runs right before the download starts: records which formats (parts) will be fetched, refuses silent
    quality downgrades and checks free disk space."""

    def __init__(self, job: "Job", plan: dict):
        super().__init__(None)
        self.job = job
        self.plan = plan

    def run(self, info):
        req = info.get("requested_formats") or [info]
        self.plan["parts"] = [
            {"size": int(f.get("filesize") or f.get("filesize_approx") or 0),
             "video": f.get("vcodec") not in (None, "none"), "audio": f.get("acodec") not in (None, "none")}
            for f in req
        ]
        self.plan["duration"] = info.get("duration")
        vf = next((f for f in req if f.get("vcodec") not in (None, "none")), None)
        af = next((f for f in req if f.get("acodec") not in (None, "none")), None)
        if vf:
            self.plan["source"] = {
                "width": vf.get("width"), "height": vf.get("height"), "fps": vf.get("fps"),
                "vcodec": codec_name(vf.get("vcodec")) or vf.get("vcodec"), "format_id": vf.get("format_id"),
                "dynamic_range": vf.get("dynamic_range"),
                "abr": (af or {}).get("abr"), "acodec": (af or {}).get("acodec"),
            }
        if self.job.kind == "video" and self.job.quality.isdigit() and vf:
            want = int(self.job.quality)
            w, h = vf.get("width"), vf.get("height")
            got = min(w, h) if (w and h) else (h or w or 0)
            if got and got < want * 0.85:
                self.plan["quality_error"] = (want, got, display_res(w, h))
                raise DownloadError(f"quality_unavailable: requested {want}, best available {got}")
        est = sum(p["size"] for p in self.plan["parts"])
        o = self.job.options or {}
        start, end, dur = o.get("trim_start_s"), o.get("trim_end_s"), info.get("duration")
        if (start is not None or end is not None) and dur:
            clip = min(end if end is not None else dur, dur) - (start or 0)
            est = int(est * max(0.02, clip / dur))  # only the selected section is downloaded
        try:
            free = shutil.disk_usage(settings.data_dir).free
        except OSError:
            free = 0
        if free and est and free - est * 1.15 < settings.min_free_disk_mb * MB:
            raise DownloadError("disk_full: not enough free space for this file")
        if (info.get("title") or info.get("description")) and (not self.job.title or self.job.title.startswith("http")):
            self.job.title = nice_title(info)[:200]
        if not self.job.thumbnail and info.get("thumbnail"):
            self.job.thumbnail = proxied_image(info["thumbnail"])
        return [], info


@dataclass
class Job:
    id: str
    url: str
    platform: str
    kind: str  # video | audio | gallery | convert
    quality: str
    options: dict
    client_ip: str
    playlist_index: int | None = None
    title: str = ""
    thumbnail: str | None = None
    label: str = ""
    status: str = "queued"
    stage: str = "queued"
    progress: float = 0.0
    speed: float | None = None
    eta: int | None = None
    downloaded: int = 0
    total: int = 0
    filesize: int = 0
    filename: str = ""
    filepath: str = ""
    error: str = ""
    error_code: str = ""
    warning: str = ""
    media: dict = field(default_factory=dict)
    # Speed telemetry for the liquid progress readout: an exponential moving average over the last few
    # progress callbacks, so the MB/s number doesn't flicker between 0 and the peak on a jittery link.
    speed_avg: float | None = None
    source: dict = field(default_factory=dict)
    created: float = field(default_factory=time.time)
    started: float = 0.0
    finished: float = 0.0
    cancel_requested: bool = False
    pause_requested: bool = False
    attempts: int = 0
    run_token: int = 0
    served: int = 0
    details: list = field(default_factory=list)

    @property
    def pausable(self) -> bool:
        return self.kind in PAUSABLE_KINDS and self.status in {"queued", "preparing", "downloading"}

    def public(self, queue_position: int | None = None) -> dict:
        ttl = settings.file_ttl_minutes * 60
        return {
            "id": self.id,
            "url": self.url,
            "platform": self.platform,
            "kind": self.kind,
            "quality": self.quality,
            "label": self.label,
            "title": self.title,
            "thumbnail": self.thumbnail,
            "status": self.status,
            "stage": self.stage,
            "progress": round(self.progress, 1),
            "speed": self.speed,
            "speed_avg": round(self.speed_avg, 1) if self.speed_avg else None,
            "pct": round(min(100.0, max(0.0, self.progress)), 1),
            "eta": self.eta,
            "downloaded": self.downloaded,
            "total": self.total,
            "filesize": self.filesize,
            "filename": self.filename,
            "error": self.error,
            "error_code": self.error_code,
            "warning": self.warning,
            "media": self.media or None,
            "source": self.source or None,
            "pausable": self.pausable,
            "retryable": self.status in ("error", "cancelled") and self.kind != "convert",
            "created": self.created,
            "finished": self.finished or None,
            "queue_position": queue_position,
            "expires": (self.finished + ttl) if (self.finished and self.status == "finished") else None,
            "file_url": f"/api/jobs/{self.id}/file" if self.status == "finished" else None,
        }


class JobManager:
    MAX_RETAINED = 1024
    CHECKPOINT_FIELDS = (
        "id", "url", "platform", "kind", "quality", "options", "client_ip", "playlist_index",
        "title", "thumbnail", "label", "status", "stage", "progress", "downloaded", "total",
        "filesize", "filename", "filepath", "error", "error_code", "warning", "media", "source",
        "created", "started", "finished",
    )

    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}
        self.lock = threading.RLock()
        self.pending: dict[str, Job] = {}
        self.running: dict[str, int] = {}
        self.capacity = DownloadCapacity(settings.max_concurrent_downloads, settings.titan_dynamic_concurrency)
        self.executor = self._new_executor()
        self.journal: JobJournal | None = None
        self.stopping = False
        self.recovered = 0
        self.journal_errors = 0
        self.stats = {"completed": 0, "failed": 0, "bytes": 0, "started_at": time.time()}

    def _new_executor(self) -> ThreadPoolExecutor:
        return ThreadPoolExecutor(max_workers=self.capacity.maximum, thread_name_prefix="dl")

    def start(self) -> None:
        with self.lock:
            if self.stopping:
                if self.journal is not None:
                    raise RuntimeError("Titan workers from the previous shutdown are still draining")
                self.executor = self._new_executor()
                self.stopping = False
            if settings.titan_persistent_jobs and self.journal is None:
                self.journal = JobJournal(settings.data_dir)
                try:
                    self._restore()
                except BaseException:
                    self.journal.close()
                    self.journal = None
                    raise
            if self.capacity.adaptive:
                self.capacity.update(memory_percent())

    def _restore(self) -> None:
        now = time.time()
        for job_id, payload in self.journal.load(self.MAX_RETAINED):
            try:
                record = json.loads(payload)
                job = Job(**{k: record[k] for k in self.CHECKPOINT_FIELDS if k in record})
                if (job.id != job_id or not re.fullmatch(r"[a-f0-9]{16}", job.id)
                        or job.kind not in {*PAUSABLE_KINDS, "convert"}
                        or job.status not in ACTIVE | DONE | {"paused"}):
                    raise ValueError("invalid checkpoint")
                if job.kind != "convert":
                    require_supported_media(job.url)
                if self._expired(job, now) or (job.status in ACTIVE
                        and now - job.created > max(7200, settings.file_ttl_minutes * 360)):
                    self.journal.delete(job_id)
                    continue
                if job.status == "finished":
                    path = Path(job.filepath)
                    if (not self._valid_output(path, settings.download_dir / job.id)
                            or path.stat().st_size != job.filesize):
                        self.journal.delete(job_id)
                        continue
                if job.status in ACTIVE:
                    self._checkpoint(job, status="error", stage="error", finished=now, error_code="interrupted",
                                     error="The server restarted during this job. Retry the download or start a new conversion.")
                self.jobs[job.id] = job
                self.recovered += 1
            except (ValueError, KeyError, TypeError, InvalidURL, OSError, RuntimeError):
                self.journal.delete(job_id)
                logging.getLogger(__name__).warning("Discarded invalid Titan job checkpoint")

    def _checkpoint(self, job: Job, **changes) -> None:
        if self.journal is not None:
            try:
                record = {name: getattr(job, name) for name in self.CHECKPOINT_FIELDS}
                record.update(filepath=os.path.abspath(job.filepath) if job.filepath else "")
                record.update(changes)
                self.journal.save(record)
            except (sqlite3.Error, ValueError) as exc:
                self.journal_errors += 1
                raise MediaError("Job storage is temporarily unavailable. Please try again.", "job_storage_unavailable", 503) from exc
        job.__dict__.update(changes)

    def _forget(self, job_id: str) -> None:
        if self.journal is not None:
            try:
                self.journal.delete(job_id)
            except sqlite3.Error as exc:
                self.journal_errors += 1
                raise MediaError("Job storage is temporarily unavailable. Please try again.", "job_storage_unavailable", 503) from exc
        self.jobs.pop(job_id, None)
        self.pending.pop(job_id, None)
        shutil.rmtree(settings.download_dir / job_id, ignore_errors=True)

    def _admit(self, ip: str, *, new: bool = False) -> None:
        if self.stopping:
            raise MediaError("The download service is restarting. Please try again.", "resource_busy", 503)
        if ((new and len(self.jobs) >= self.MAX_RETAINED)
                or len(self.pending) + len(self.running) >= settings.titan_max_pending_jobs):
            raise MediaError("The download queue is full. Please try again shortly.", "queue_full", 429)
        if sum(j.status in ACTIVE and j.client_ip == ip for j in self.jobs.values()) >= settings.max_jobs_per_ip:
            raise MediaError("Too many jobs in progress. Please wait for some to finish.", "queue_full", 429)

    def create(self, **kwargs) -> Job:
        if kwargs.get("kind") != "convert":
            require_supported_media(kwargs.get("url", ""))
        job = Job(id=uuid.uuid4().hex[:16], **kwargs)
        with self.lock:
            self._admit(job.client_ip, new=True)
            self._checkpoint(job)
            self.jobs[job.id] = job
            self._submit(job)
        return job

    def _submit(self, job: Job) -> None:
        job.run_token += 1
        self.pending[job.id] = job
        self._dispatch()

    def refresh_capacity(self) -> None:
        with self.lock:
            if self.capacity.adaptive:
                self.capacity.update(memory_percent())
            self._dispatch()

    def _dispatch(self) -> None:
        if self.stopping:
            return
        while self.pending and len(self.running) < self.capacity.limit:
            job_id = next(iter(self.pending))
            if job_id in self.running:
                break
            job = self.pending.pop(job_id)
            self.running[job_id] = job.run_token
            try:
                self.executor.submit(self._run_reserved, job, job.run_token)
            except RuntimeError:
                self.running.pop(job_id)
                self.pending[job_id] = job
                raise

    def _run_reserved(self, job: Job, token: int) -> None:
        try:
            self._run(job, token)
        except Exception:
            logging.getLogger(__name__).exception("Titan download worker stopped unexpectedly")
            self._fail(job, "failed", "The download stopped unexpectedly. Please try again.")
        finally:
            with self.lock:
                try:
                    if (not self.stopping and token == job.run_token
                            and job.status in {"cancelled", "error", "paused"}):
                        self._checkpoint(job)
                except MediaError:
                    logging.getLogger(__name__).error("Could not checkpoint terminal Titan job state")
                finally:
                    self.running.pop(job.id)
                    self._close_drained_journal()
                    self._dispatch()

    def get(self, job_id: str) -> Job | None:
        with self.lock:
            return self.jobs.get(job_id)

    def public(self, job: Job) -> dict:
        return job.public(self.queue_position(job))

    def queue_position(self, job: Job) -> int | None:
        with self.lock:
            if job.status != "queued":
                return None
            for position, job_id in enumerate(self.pending, 1):
                if job_id == job.id:
                    return position
            return None

    def active_count(self, ip: str | None = None) -> int:
        with self.lock:
            return sum(1 for j in self.jobs.values() if j.status in ACTIVE and (ip is None or j.client_ip == ip))

    def counts(self) -> dict:
        with self.lock:
            out: dict[str, int] = {}
            for j in self.jobs.values():
                out[j.status] = out.get(j.status, 0) + 1
            return out

    def titan_status(self) -> dict:
        with self.lock:
            return {
                "concurrency": {
                    "adaptive": self.capacity.adaptive, "maximum": self.capacity.maximum,
                    "effective": self.capacity.limit, "running": len(self.running),
                    "pending": len(self.pending), "queue_limit": settings.titan_max_pending_jobs,
                    "memory_percent": self.capacity.memory,
                    "memory_guard": os.environ.get("TITAN_MEMORY_GUARD") == "1",
                },
                "recovery": {"enabled": self.journal is not None, "restored": self.recovered,
                             "journal_errors": self.journal_errors},
            }

    def cancel(self, job_id: str) -> Job | None:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                return None
            if job.status in ACTIVE or job.status == "paused":
                if job.status in ("queued", "paused"):
                    self._checkpoint(job, status="cancelled", stage="cancelled", finished=time.time())
                    job.run_token += 1
                    self.pending.pop(job.id, None)
                    shutil.rmtree(settings.download_dir / job.id, ignore_errors=True)
                job.cancel_requested = True
            return job

    def pause(self, job_id: str) -> Job:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                raise MediaError("Job not found or expired", "not_found", 404)
            if not job.pausable:
                raise MediaError("This download can't be paused right now.", "not_pausable", 409)
            if job.status == "queued":
                self._checkpoint(job, status="paused", stage="paused")
                job.run_token += 1
                self.pending.pop(job.id, None)
            else:
                job.pause_requested = True
            return job

    def resume(self, job_id: str) -> Job:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                raise MediaError("Job not found or expired", "not_found", 404)
            if job.status != "paused" or self.running.get(job.id) == job.run_token:
                raise MediaError("This download isn't ready to resume.", "not_paused", 409)
            self._admit(job.client_ip)
            self._checkpoint(job, status="queued", stage="queued")
            job.pause_requested = job.cancel_requested = False
            job.speed = job.eta = None
            self._submit(job)
            return job

    def retry(self, job_id: str) -> Job:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                raise MediaError("Job not found or expired", "not_found", 404)
            if job.status not in ("error", "cancelled") or job.kind == "convert" or self.running.get(job.id) == job.run_token:
                raise MediaError("Only stopped, failed or cancelled downloads can be retried.", "not_retryable", 409)
            self._admit(job.client_ip)
            if job.error_code == "interrupted":
                directory = settings.download_dir / job.id
                try:
                    if directory.is_symlink():
                        directory.unlink()
                    elif directory.exists():
                        shutil.rmtree(directory)
                except OSError as exc:
                    raise MediaError("The previous attempt could not be cleared. Please try again.", "job_storage_unavailable", 503) from exc
            self._checkpoint(job, status="queued", stage="queued", error="", error_code="", warning="",
                             progress=0.0, downloaded=0, total=0, finished=0.0)
            job.speed = job.eta = job.speed_avg = None
            job.cancel_requested = job.pause_requested = False
            job.attempts = 0
            self._submit(job)
            return job

    def remove(self, job_id: str) -> bool:
        with self.lock:
            job = self.cancel(job_id)
            if not job:
                return False
            if job.status in DONE and job.id not in self.running:
                self._forget(job_id)
            return True

    @staticmethod
    def _expired(job: Job, now: float) -> bool:
        ttl = settings.file_ttl_minutes * 60
        return ((job.status in DONE and job.finished and now - job.finished > ttl)
                or (job.status == "paused" and now - job.created > max(ttl * 2, 3600))
                or (job.status in DONE and now - job.created > max(ttl * 6, 7200)))

    def cleanup(self) -> None:
        now = time.time()
        ttl = settings.file_ttl_minutes * 60
        with self.lock:
            stale = [j.id for j in self.jobs.values() if j.id not in self.running and self._expired(j, now)]
            for job_id in stale:
                self._forget(job_id)
        for d in settings.download_dir.iterdir():
            try:
                if d.is_dir() and now - d.stat().st_mtime > 600:
                    with self.lock:
                        if d.name not in self.jobs:
                            shutil.rmtree(d, ignore_errors=True)
            except OSError:
                pass
        for base, max_age in ((settings.tmp_dir, 3600), (settings.upload_dir, ttl)):
            for d in base.iterdir():
                try:
                    if now - d.stat().st_mtime > max_age:
                        shutil.rmtree(d, ignore_errors=True) if d.is_dir() else d.unlink(missing_ok=True)
                except OSError:
                    pass

    def shutdown(self) -> None:
        with self.lock:
            self.stopping = True
            for job_id in self.running:
                self.jobs[job_id].cancel_requested = True
            for job in self.pending.values():
                self._mark_cancelled(job)
            self.pending.clear()
            self.executor.shutdown(wait=False, cancel_futures=False)
            self._close_drained_journal()

    def _close_drained_journal(self) -> None:
        if self.stopping and not self.running and self.journal:
            self.journal.close()
            self.journal = None

    def admin_list(self) -> list[dict]:
        with self.lock:
            jobs = sorted(self.jobs.values(), key=lambda j: j.created, reverse=True)[:100]
        return [{
            "id": j.id, "platform": j.platform, "kind": j.kind, "label": j.label, "title": (j.title or "")[:90],
            "status": j.status, "stage": j.stage, "progress": round(j.progress, 1), "speed": j.speed,
            "filesize": j.filesize or j.total, "created": j.created, "finished": j.finished or None,
            "error_code": j.error_code or None,
        } for j in jobs]

    # ------------------------------------------------------------------ worker
    def _mark_cancelled(self, job: Job) -> None:
        job.status = "cancelled"
        job.stage = "cancelled"
        job.speed = job.eta = None
        job.finished = time.time()

    def _stop_requested(self, job: Job) -> bool:
        return job.cancel_requested or job.pause_requested

    def _run(self, job: Job, token: int) -> None:
        try:
            if job.kind != "convert":
                require_supported_media(job.url)
        except InvalidURL as error:
            self._fail(job, "unsupported_platform", str(error))
            return
        with self.lock:
            if token != job.run_token or job.cancel_requested or job.status in ("cancelled", "paused"):
                return
            job.status = job.stage = "preparing"
            job.started = job.started or time.time()
        job_dir = settings.download_dir / job.id
        if job_dir.is_symlink():
            self._fail(job, "incomplete", "Invalid download directory.")
            return
        area = {"gallery": "gallery", "convert": "convert"}.get(job.kind, "download")
        while True:
            try:
                self._check_disk()
                if self.capacity.adaptive or os.environ.get("TITAN_MEMORY_GUARD") == "1":
                    if (memory_percent() or 0) >= HARD_MEMORY_PERCENT:
                        raise MediaError("Server memory is busy. Please retry shortly.", "resource_busy")
                if job.platform == "youtube" and job.kind in {"video", "audio"}:
                    remaining = _youtube_cooldown_remaining()
                    if remaining:
                        raise MediaError(f"YouTube download cooldown: please retry in {remaining} seconds.", "upstream_cooldown")
                job_dir.mkdir(parents=True, exist_ok=True)
                if job.kind == "gallery":
                    path = self._run_gallery(job, job_dir)
                elif job.kind == "convert":
                    from .tools import run_convert
                    path = run_convert(job, job_dir, lambda: job.cancel_requested)
                else:
                    path = self._download(job, job_dir)
                    if not self._valid_output(path, job_dir):
                        raise MediaError("Invalid download output.", "incomplete")
                    if self._stop_requested(job):
                        raise DownloadCancelled("stopped")
                    path = self._ensure_mp3_bitrate(job, path)
                    path = self._apply_aspect_ratio(job, path)
                    self._verify_output(job, path)
                if not self._valid_output(path, job_dir):
                    raise MediaError("Invalid download output.", "incomplete")
                with self.lock:
                    if self._stop_requested(job):
                        raise DownloadCancelled("stopped")
                    job.filepath = str(path)
                    job.filesize = path.stat().st_size
                    if not job.filename:
                        job.filename = self._display_name(job, path)
                    job.progress = 100.0
                    job.speed = job.eta = None
                    self._checkpoint(job, status="finished", stage="finished", finished=time.time())
                    self.stats["completed"] += 1
                    self.stats["bytes"] += job.filesize
                monitor.result(area, job.platform, True)
                return
            except DownloadCancelled:
                break
            except Exception as e:  # noqa: BLE001
                if job.pause_requested and not job.cancel_requested:
                    break
                if job.cancel_requested:
                    break
                if isinstance(e, (MediaError, _Skipped)):
                    code, msg = getattr(e, "code", "failed"), e.message
                else:
                    code, msg = humanize_error(str(e))
                if job.platform == "youtube" and job.kind in {"video", "audio"} and code == "rate_limited":
                    _record_youtube_throttle()
                # Upstream access refusal and throttling require a later explicit retry,
                # not repeated automatic requests from the same worker.
                if code in TRANSIENT_CODES and code not in {"forbidden", "rate_limited"} and job.attempts < settings.auto_retries:
                    job.attempts += 1
                    job.status, job.stage = "preparing", "retrying"
                    job.speed = job.eta = None
                    # Bounded exponential backoff, interruptible by pause/cancel.
                    deadline = time.monotonic() + min(30, 3 * (2 ** min(job.attempts - 1, 4)))
                    while time.monotonic() < deadline and not self._stop_requested(job):
                        time.sleep(min(0.25, max(0, deadline - time.monotonic())))
                    if self._stop_requested(job):
                        break
                    continue  # partial files are kept → resume
                self._fail(job, code, msg)
                monitor.result(area, job.platform, False)
                monitor.error(area, job.platform, code, msg, job.url, job.details)
                shutil.rmtree(job_dir, ignore_errors=True)
                return
        # stopped by the user
        if job.pause_requested and not job.cancel_requested:
            job.pause_requested = False
            job.status = job.stage = "paused"
            job.speed = job.eta = None
        else:
            self._mark_cancelled(job)
            shutil.rmtree(job_dir, ignore_errors=True)

    @staticmethod
    def _check_disk() -> None:
        try:
            free = shutil.disk_usage(settings.data_dir).free
        except OSError:
            return
        if free < settings.min_free_disk_mb * MB:
            raise MediaError("The server is low on disk space right now. Please try again in a few minutes.",
                             "disk_full")

    def _fail(self, job: Job, code: str, message: str) -> None:
        job.status = job.stage = "error"
        job.error_code = code
        job.error = message
        job.speed = job.eta = None
        job.finished = time.time()
        self.stats["failed"] += 1

    # ------------------------------------------------------------------ verification
    def _verify_output(self, job: Job, path: Path) -> None:
        """Never present a broken/incomplete file as a success."""
        if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
            raise MediaError("The download produced an empty file. Please try again.", "incomplete")
        probe = ffprobe(path)
        if not probe:
            raise MediaError("The downloaded file could not be read (FFmpeg verification failed). Please try again.",
                             "ffmpeg_failed")
        summary = media_summary(probe)
        plan = getattr(job, "_plan", {}) or {}
        parts = plan.get("parts") or []
        o = job.options or {}
        if job.kind == "video":
            if not summary.get("width"):
                raise MediaError("The file has no video track — processing failed. Please try again.", "ffmpeg_failed")
            if any(p.get("audio") for p in parts) and not summary.get("acodec"):
                raise MediaError("Merging the audio track failed (the file has no sound). Please try again.",
                                 "ffmpeg_failed")
        elif job.kind == "audio" and not summary.get("acodec"):
            raise MediaError("The file has no audio track — conversion failed. Please try again.", "ffmpeg_failed")
        dur = plan.get("duration")
        start, end = o.get("trim_start_s"), o.get("trim_end_s")
        if start is not None or end is not None:
            limits = [x for x in (end, dur) if x is not None]
            expected = (min(limits) - (start or 0)) if limits else None
        else:
            expected = dur
        got = summary.get("duration")
        if expected and got and not o.get("sponsorblock") and got < expected * 0.9 - 2:
            raise MediaError(f"The download was incomplete ({int(got)}s of {int(expected)}s). Please try again.",
                             "incomplete")
        job.media = summary
        src = plan.get("source") or {}
        if src:
            job.source = {k: v for k, v in src.items() if v not in (None, "")}

    # ------------------------------------------------------------------ yt-dlp downloads
    def _ensure_mp3_bitrate(self, job: Job, path: Path) -> Path:
        """yt-dlp stream-copies when the source is already MP3 (e.g. TikTok sounds), ignoring the requested
        bitrate. Re-encode so the file matches what the user picked (cover art + tags are preserved)."""
        preset = AUDIO_PRESETS.get(job.quality) or {}
        if job.kind != "audio" or preset.get("codec") != "mp3" or not preset.get("kbps") or path.suffix.lower() != ".mp3":
            return path
        probe = ffprobe(path)
        streams = probe.get("streams", [])
        audio = next((st for st in streams if st.get("codec_type") == "audio"), {})
        try:
            current = int(float(audio.get("bit_rate") or 0)) // 1000
        except ValueError:
            current = 0
        has_cover = any(st.get("codec_type") == "video" for st in streams)
        if not current or abs(current - preset["kbps"]) <= 16:
            return path
        job.status, job.stage = "processing", "converting"
        tmp = path.with_name("media.reencode.mp3")
        cmd = [tool("ffmpeg"), "-y", "-v", "error", "-i", str(path), "-map", "0:a:0"]
        if has_cover:
            cmd += ["-map", "0:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic"]
        cmd += ["-c:a", "libmp3lame", "-b:a", f"{preset['kbps']}k", "-map_metadata", "0", "-id3v2_version", "3", str(tmp)]
        try:
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
            if result.returncode == 0 and tmp.exists() and tmp.stat().st_size > 0:
                tmp.replace(path)
        except (OSError, subprocess.SubprocessError):
            pass
        finally:
            tmp.unlink(missing_ok=True)
        return path

    def _apply_aspect_ratio(self, job: Job, path: Path) -> Path:
        ratio = job.options.get("aspect_ratio", "original")
        sizes = {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (1080, 1080), "4:5": (864, 1080)}
        if job.kind != "video" or ratio == "original":
            return path
        if ratio not in sizes:
            raise MediaError("Invalid aspect ratio", "invalid_ratio")
        w, h = sizes[ratio]
        job.status = job.stage = "processing"
        output = path.with_name("media.aspect.mp4")
        vf = f"scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1"
        cmd = [tool("ffmpeg"), "-y", "-v", "error", "-i", str(path), "-map", "0:v:0", "-map", "0:a?",
               "-vf", vf, "-c:v", "libx264", "-preset", "fast", "-crf", "20", "-c:a", "aac", "-movflags", "+faststart", str(output)]
        try:
            result = subprocess.run(cmd, capture_output=True, timeout=3600)
            if result.returncode or not output.exists() or not output.stat().st_size:
                raise MediaError("Aspect ratio conversion failed. Retry with Original.", "ffmpeg_failed")
            if self._stop_requested(job):
                raise DownloadCancelled("stopped")
            return output
        except (OSError, subprocess.SubprocessError) as exc:
            raise MediaError("Aspect ratio conversion failed. Retry with Original.", "ffmpeg_failed") from exc

    def _download(self, job: Job, job_dir: Path) -> Path:
        cached = None if job.playlist_index else info_cache.get(job.url)
        first_clients = (cached or {}).get("_mg_clients")
        first_cookies = (cached or {}).get("_mg_cookies")
        plan: list[tuple[str, Attempt]] = []
        if cached:
            plan.append(("cache", Attempt(first_clients, bool(first_cookies) if first_cookies is not None
                                          else has_cookies(job.platform))))
        plan += [("fresh", a) for a in youtube_attempts(job.platform, first_clients, first_cookies)]

        last_error, quality = "", None
        for mode, att in plan:
            try:
                return self._attempt(job, job_dir, mode, att, cached)
            except (DownloadCancelled, _Skipped):
                raise
            except DownloadError as e:
                last_error = str(e)
                quality = (getattr(job, "_plan", {}) or {}).get("quality_error") or quality
                if self._stop_requested(job):
                    raise DownloadCancelled("stopped") from None
                self._reset(job, job_dir)
                code, _ = humanize_error(last_error)
                if code in ("too_large", "cancelled", "private", "unavailable", "unsupported", "disk_full", "live",
                            "age_restricted", "geo_blocked"):
                    break
                if mode == "cache":
                    continue  # cached stream URLs may have expired → fresh extraction
                if job.platform == "youtube" and (is_youtube_retryable(last_error) or "quality_unavailable" in last_error):
                    continue  # another player client / no cookies may work
                break
        if quality and "quality_unavailable" in last_error:
            want, got, got_label = quality
            raise MediaError(
                f"{want}p isn't available for this video right now — the best the source offers is {got_label}p. "
                f"Please choose {got_label}p or try again later.", "quality_unavailable")
        if "disk_full" in last_error:
            raise MediaError("The server doesn't have enough free space for this file right now.", "disk_full")
        code, msg = humanize_error(last_error or "Download failed")
        raise MediaError(msg, code)

    def _attempt(self, job: Job, job_dir: Path, mode: str, att: Attempt, cached: dict | None) -> Path:
        logger = CollectLogger()
        final_files: list[str] = []
        skip: dict[str, str] = {}
        plan: dict = {"parts": []}
        job._plan = plan  # type: ignore[attr-defined]
        try:
            with private_cookies(job.platform, job_dir, enabled=att.cookies) as cookiefile:
                opts = self._build_opts(job, logger, att.clients, skip)
                opts["paths"] = {"home": str(job_dir), "temp": str(job_dir)}
                if cookiefile:
                    opts["cookiefile"] = cookiefile
                opts["progress_hooks"] = [self._progress_hook(job, plan)]
                opts["postprocessor_hooks"] = [self._pp_hook(job)]
                opts["post_hooks"] = [final_files.append]
                with yt_dlp.YoutubeDL(opts) as ydl:
                    ydl.add_post_processor(_PlanPP(job, plan), when="before_dl")
                    if mode == "cache" and cached is not None:
                        # Cached metadata: hand yt-dlp the info dict directly instead of letting it run a
                        # second extraction (the raw dict carries the resolved URLs it needs).
                        ydl.process_ie_result(cached, download=True)
                    else:
                        target = canonical_youtube_url(job.url) if job.platform == "youtube" else job.url
                        target = resolve_media_share(target)
                        ydl.download([target])
        except DownloadError:
            job.details = logger.details()
            raise
        if self._stop_requested(job):
            raise DownloadCancelled("stopped")
        if skip:
            raise _Skipped(skip["code"], skip["message"])
        path = self._resolve_output(final_files, job_dir)
        if path:
            return path
        job.details = logger.details()
        joined = " ".join(logger.errors + logger.warnings)
        raise DownloadError(joined or "Download finished but no file was produced")

    def _reset(self, job: Job, job_dir: Path) -> None:
        job.progress = 0.0
        job.downloaded = job.total = 0
        job.speed = job.eta = None
        job.speed_avg = None
        job.status, job.stage = "preparing", "retrying"
        for p in job_dir.iterdir():
            if p.name != ".cookies.txt":
                shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)

    @staticmethod
    def _valid_output(path: Path, job_dir: Path) -> bool:
        try:
            return (not job_dir.is_symlink() and path.resolve().is_relative_to(job_dir.resolve())
                    and not path.is_symlink() and path.is_file() and path.stat().st_size > 0)
        except (OSError, RuntimeError):
            return False

    @staticmethod
    def _resolve_output(final_files: list[str], job_dir: Path) -> Path | None:
        for fp in reversed(final_files):
            p = Path(fp)
            if JobManager._valid_output(p, job_dir):
                return p
        candidates = [
            p for p in job_dir.iterdir()
            if not p.name.startswith(".") and p.suffix.lower() not in _SKIP_SUFFIXES
            and JobManager._valid_output(p, job_dir)
        ]
        return max(candidates, key=lambda p: p.stat().st_size, default=None)

    def _build_opts(self, job: Job, logger: CollectLogger, clients: list[str] | None, skip: dict) -> dict:
        o = job.options or {}
        args = ["--ignore-config"]
        if job.kind == "audio":
            preset = AUDIO_PRESETS[job.quality]
            codec = preset["codec"]
            fmt = {"m4a": "ba[ext=m4a]/ba[acodec^=mp4a]/ba/b", "opus": "ba[acodec=opus]/ba/b"}.get(codec, "ba/b")
            args += ["-f", fmt, "-x", "--audio-format", codec]
            if codec in ("mp3", "m4a", "opus"):
                args += ["-S", "channels:2"]  # stereo source: smaller download, no lossy 5.1 downmix surprises
            if preset["kbps"]:
                args += ["--audio-quality", f"{preset['kbps']}K"]
            if o.get("embed_metadata", True) and codec in ("mp3", "m4a", "opus", "flac"):
                args += ["--embed-metadata", "--embed-thumbnail", "--convert-thumbnails", "jpg"]
        else:
            sort = []
            if job.quality and job.quality.isdigit():
                sort.append(f"res:{int(job.quality)}")
            if o.get("prefer_h264", True):
                # "max compatibility": H.264 video + stereo AAC plays on every phone, TV and editor
                sort += ["vcodec:h264", "channels:2"]
            sort.append("ext:mp4:m4a")
            args += ["-f", "bv*+ba/b", "-S", ",".join(sort), "--merge-output-format", "mp4"]
            if o.get("embed_metadata"):
                args += ["--embed-metadata", "--embed-chapters"]
            if o.get("embed_subs") and o.get("sub_lang"):
                args += ["--embed-subs", "--write-subs", "--write-auto-subs", "--sub-langs", o["sub_lang"]]
            if o.get("sponsorblock") and job.platform == "youtube":
                args += ["--sponsorblock-remove", "sponsor,selfpromo,interaction"]

        if job.platform == "tiktok" and job.kind == "video" and o.get("tiktok_watermark"):
            # Strict source selection: never silently substitute a watermark-free format.
            args += ["-f", "b[format_id*=download][format_note*=watermarked][vcodec!=none]"]

        start, end = o.get("trim_start_s"), o.get("trim_end_s")
        trimmed = start is not None or end is not None
        if trimmed:
            args += ["--download-sections", f"*{start or 0}-{end if end is not None else 'inf'}"]
            # Audio clips are always cut accurately: stream-copying WebM/Opus starts at the previous
            # seek point (up to ~10 s early) and audio re-encoding is cheap anyway.
            if o.get("precise_cut") or job.kind == "audio":
                args += ["--force-keyframes-at-cuts"]
        if job.playlist_index:
            args += ["--yes-playlist", "--playlist-items", str(job.playlist_index)]

        opts = yt_dlp.parse_options(args).ydl_opts
        opts.update(base_opts(job.platform, logger, clients))
        opts.update({
            "outtmpl": {"default": "media.%(ext)s"},
            "noplaylist": not job.playlist_index,
            "extract_flat": False,
            "ignoreerrors": False,
            "skip_download": False,
            "continuedl": True,
        })
        if settings.max_filesize_mb:
            opts["max_filesize"] = settings.max_filesize_mb * MB

        limit = settings.max_duration_minutes * 60

        def match_filter(info: dict, *, incomplete: bool = False):
            if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
                skip.update(code="live", message="Live streams and upcoming premieres can't be downloaded until they end.")
                return "live"
            dur = info.get("duration")
            if limit and dur and dur > limit and not trimmed:
                skip.update(code="too_long", message=(
                    f"Videos longer than {settings.max_duration_minutes} minutes aren't allowed on this server. "
                    "Use Trim to download a part of it."))
                return "too long"
            return None

        opts["match_filter"] = match_filter
        return opts

    def _progress_hook(self, job: Job, plan: dict):
        parts: dict[str, list[int]] = {}
        order: list[str] = []

        def hook(d: dict) -> None:
            if job.cancel_requested or job.pause_requested:
                raise DownloadCancelled("stopped by user")
            info = d.get("info_dict") or {}
            fn = d.get("filename") or d.get("tmpfilename") or "file"
            if fn not in parts:
                parts[fn] = [0, 0]
                order.append(fn)
            done = int(d.get("downloaded_bytes") or 0)
            total = int(d.get("total_bytes") or d.get("total_bytes_estimate") or 0)
            if d.get("status") == "finished":
                total = total or done
                done = total
            elif not total and d.get("fragment_count"):
                # HLS/DASH without size info: use fragment ratio as a pseudo byte count
                total, done = int(d["fragment_count"]), int(d.get("fragment_index") or 0)
            parts[fn] = [done, total]

            planned = plan.get("parts") or []
            n = max(1, len(planned), len(order))
            weights, fracs = [], []
            for i in range(n):
                p_done, p_total = parts[order[i]] if i < len(order) else (0, 0)
                planned_size = planned[i]["size"] if i < len(planned) else 0
                weights.append(planned_size or p_total or 1)
                fracs.append(min(1.0, p_done / p_total) if p_total else 0.0)
            sizes_known = bool(planned) and all(p["size"] for p in planned)
            if not sizes_known:
                weights = [1] * n  # unknown sizes → equal weights
            overall = sum(f * w for f, w in zip(fracs, weights)) / sum(weights)
            job.progress = max(job.progress, min(99.0, round(overall * 100, 1)))
            job.downloaded = sum(p[0] for p in parts.values())
            known_total = sum(p["size"] for p in planned) if planned and all(p["size"] for p in planned) else 0
            job.total = known_total or sum(p[1] for p in parts.values())
            if d.get("status") == "downloading":
                job.status = "downloading"
                job.speed = d.get("speed")
                if job.speed:
                    # EMA (α = 0.35) over the callbacks: a jittery link otherwise swings between 0 and
                    # the peak speed, which reads as a broken progress bar in the UI.
                    job.speed_avg = job.speed if not job.speed_avg else round(job.speed_avg * 0.65 + job.speed * 0.35, 1)
                job.eta = d.get("eta")
                if n > 1:
                    job.stage = "downloading_audio" if info.get("vcodec") == "none" else "downloading_video"
                else:
                    job.stage = "downloading"

        return hook

    def _pp_hook(self, job: Job):
        def hook(d: dict) -> None:
            if d.get("status") != "started":
                return
            name = d.get("postprocessor") or ""
            stage = next((s for key, s in PP_STAGES if key in name), None)
            if not stage:
                return
            job.status = "processing"
            job.stage = stage
            job.speed = job.eta = None
            job.progress = max(job.progress, 99.0)

        return hook

    # ------------------------------------------------------------------ photos / carousel items
    def _run_gallery(self, job: Job, job_dir: Path) -> Path:
        from .detect import get_gallery
        from .gallery import StopDownload, build_zip, download_media, item_filename, zip_name

        g = get_gallery(job.url)
        wanted = set(job.options.get("items") or [])
        items = [it for it in g["items"] if not wanted or it["index"] in wanted]
        if not items:
            raise MediaError("Nothing to download — please select at least one item.", "no_media")
        if not job.title or job.title.startswith("http"):
            job.title = (g.get("title") or "")[:200]
        if not job.thumbnail:
            job.thumbnail = proxied_image(next((i.get("preview") for i in items if i.get("preview")), None))
        single = len(items) == 1
        max_bytes = settings.max_filesize_mb * MB if settings.max_filesize_mb else 0
        files: list[tuple[Path, str]] = []
        t0, bytes_before = time.time(), 0
        stop = lambda: self._stop_requested(job)  # noqa: E731
        try:
            for k, it in enumerate(items):
                name = item_filename(g, it, single)
                existing = [p for p in job_dir.glob(f"{it['index']:03d}.*") if p.suffix != ".part"]
                if existing:  # resumed job: already downloaded
                    files.append((existing[0], f"{name}{existing[0].suffix}"))
                    bytes_before += existing[0].stat().st_size
                    continue
                job.status, job.stage = "downloading", "downloading"

                def on_progress(done: int, total: int, k: int = k) -> None:
                    frac = min(1.0, done / total) if total else 0.5
                    job.progress = max(job.progress, min(99.0, round((k + frac) / len(items) * 100, 1)))
                    job.downloaded = bytes_before + done
                    elapsed = max(0.5, time.time() - t0)
                    job.speed = job.downloaded / elapsed
                    remaining_items = len(items) - k - frac
                    per_item = job.downloaded / max(0.5, k + frac)
                    job.eta = int(remaining_items * per_item / job.speed) if job.speed else None
                    job.total = int(per_item * len(items)) if per_item else 0

                path = download_media(it["url"], job_dir / f"{it['index']:03d}", g.get("referer"), max_bytes,
                                      on_progress, stop, expect=it["type"])
                bytes_before += path.stat().st_size
                files.append((path, f"{name}{path.suffix}"))
            job.speed = job.eta = None
            images = [p for p, _ in files if p.suffix.lower() in (".jpg", ".png", ".webp", ".gif", ".avif", ".heic", ".bmp")]
            job.media = {"items": len(files), "images": len(images), "videos": sum(1 for p, _ in files if p.suffix in (".mp4", ".mov", ".webm")),
                         "audio": sum(1 for p, _ in files if p.suffix in (".mp3", ".m4a", ".ogg", ".aac"))}
            if single:
                path, display = files[0]
                dims = image_dimensions(path)
                if dims:
                    job.media.update({"width": dims[0], "height": dims[1], "format": path.suffix.lstrip(".").upper()})
                elif path.suffix in (".mp4", ".mov", ".webm", ".mp3", ".m4a"):
                    job.media.update(media_summary(ffprobe(path)))
                job.filename = display
                return path
            job.status, job.stage = "processing", "zipping"
            out = build_zip(files, job_dir / "photos.zip", stop)
            for p, _ in files:
                p.unlink(missing_ok=True)
            job.filename = zip_name(g, len(files))
            return out
        except StopDownload:
            raise DownloadCancelled("stopped") from None

    @staticmethod
    def _display_name(job: Job, path: Path) -> str:
        o = job.options or {}
        custom = (o.get("filename") or "").strip()
        base = clean_title(custom or job.title or "media", 120)
        ext = path.suffix.lstrip(".") or ("mp3" if job.kind == "audio" else "mp4")
        if custom:
            return f"{base}.{ext}"
        tag = job.label or ""
        if o.get("trim_start_s") is not None or o.get("trim_end_s") is not None:
            tag = f"{tag} clip".strip()
        return f"{base} ({tag}).{ext}" if tag else f"{base}.{ext}"


manager = JobManager()
