"""yt-dlp wrapper: shared options, friendly errors, cookies, YouTube fallbacks, info cache, diagnostics."""
from __future__ import annotations

import copy
import random
import re
import shutil
import tempfile
import threading
import time
from concurrent.futures import Future
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, NamedTuple
from urllib.parse import parse_qs, urlencode, urlparse
from importlib.metadata import PackageNotFoundError, version

import yt_dlp
from yt_dlp.extractor.instagram import InstagramIE
from yt_dlp.utils import DownloadError

from .config import settings
from .monitor import monitor
from .utils import InvalidURL, detect_platform, is_public_http_url, require_supported_media


class MediaError(Exception):
    def __init__(self, message: str, code: str = "failed", status: int = 400, *, retry_after: int | None = None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status
        self.retry_after = retry_after


# Process-local cooldown for confirmed YouTube metadata and download throttling.
_youtube_cooldown_lock = threading.Lock()
_youtube_cooldown_until = 0.0
_youtube_last_throttle = None
_youtube_throttle_streak = 0


def youtube_cooldown_remaining() -> int:
    with _youtube_cooldown_lock:
        return max(0, int(_youtube_cooldown_until - time.monotonic() + 0.999))


def record_youtube_throttle() -> None:
    global _youtube_cooldown_until, _youtube_last_throttle, _youtube_throttle_streak
    with _youtube_cooldown_lock:
        now = time.monotonic()
        if _youtube_last_throttle is None or now - _youtube_last_throttle >= 900:
            _youtube_throttle_streak = 0
        _youtube_throttle_streak = min(4, _youtube_throttle_streak + 1)
        _youtube_last_throttle = now
        delay = min(300, 60 * 2 ** (_youtube_throttle_streak - 1))
        _youtube_cooldown_until = max(_youtube_cooldown_until, now + delay)


def retry_delay(attempt: int, *, base: float = 1.0) -> float:
    ceiling = min(30, base * 2 ** min(attempt, 5))
    return random.uniform(ceiling / 2, ceiling)


class CollectLogger:
    """Silent logger that remembers warnings/errors so we can show friendly messages and diagnostics."""

    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def debug(self, msg: str) -> None:  # yt-dlp routes info + debug messages here
        low = msg.lower()
        if "max-filesize" in low or "does not pass filter" in low:
            self.errors.append(msg)

    def info(self, msg: str) -> None:
        pass

    def warning(self, msg: str) -> None:
        self.warnings.append(msg)

    def error(self, msg: str) -> None:
        self.errors.append(msg)

    def details(self, limit: int = 6) -> list[str]:
        return [m for m in (self.warnings + self.errors) if "no video formats found" not in m.lower()][-limit:]


BOT_MARKERS = (
    "sign in to confirm",
    "not a bot",
    "page needs to be reloaded",
)

# Errors where another YouTube player client / dropping stale cookies can help
YT_RETRY_MARKERS = BOT_MARKERS + (
    "failed to extract any player response",
    "player responses are invalid",
    "ip is likely being blocked",
    "http error 429",
    "too many requests",
    "http error 403",
    "precondition check failed",
    "requested format is not available",
    "requested format not available",
    "try again later",
    "unable to extract initial player response",
    "no video formats found",
    "unable to extract signature",
    "signature extraction failed",
    "nsig extraction failed",
    "javascript challenge",
    "no supported javascript runtime",
)

_ERROR_RULES: list[tuple[tuple[str, ...], str, str]] = [
    (BOT_MARKERS, "bot_check",
     "YouTube is asking this server to verify the request. "
     "The server may need updated challenge support, fresh authorized cookies or a working network route; waiting alone may not fix it."),
    (("failed to extract any player response", "player responses are invalid", "ip is likely being blocked"),
     "yt_blocked",
     "YouTube did not return a usable player response to this server. This can be caused by an outdated extractor, "
     "missing JavaScript challenge support, expired cookies or the server network. Open the original video or retry after the server configuration is checked."),
    (("status code 10231",), "tiktok_region",
     "TikTok did not make this post available to the server (10231). A public link can still be region-restricted. Check that the post is available in the server region."),
    (("no supported javascript runtime", "javascript challenge", "signature extraction failed", "nsig extraction failed", "unable to extract signature"), "yt_runtime",
     "YouTube extraction needs a working JavaScript runtime and current yt-dlp components. The server administrator should check the deployment."),
    (("quality_unavailable",), "quality_unavailable",
     "This quality isn't available for this video right now. Please choose another quality."),
    (("requested format is not available", "requested format not available"), "format_unavailable",
     "The selected quality isn't available for this video. Please choose another quality."),
    (("ffmpeg not found", "ffprobe not found", "ffmpeg is not installed"), "server_ffmpeg",
     "Server misconfiguration: FFmpeg is not installed."),
    (("postprocessing", "conversion failed", "ffmpeg exited", "error opening output", "invalid data found",
      "could not write header", "error while decoding"), "ffmpeg_failed",
     "Processing failed — FFmpeg could not merge or convert this file. Please try another quality or format."),
    (("private video", "this video is private", "video is private"), "private",
     "This video is private."),
    (("confirm your age", "age-restricted", "age restricted", "inappropriate for some users"), "age_restricted",
     "This video is age-restricted and needs a logged-in account (admin can add cookies)."),
    (("rate-limit reached or login required",), "login_required",
     "The platform could not confirm access from this server. It may be limiting requests or asking for sign-in. Check that the post opens when signed out and retry later."),
    (("login required", "requires login", "log in to",
      "login to", "you need to log in", "cookies for the authentication", "use --cookies",
      "account authentication", "must be logged in", "authrequired", "only available for registered users"),
     "login_required",
     "The platform asked this server to sign in. Check whether the original post opens when signed out."),
    (("not available in your country", "geo restricted", "geo-restricted", "blocked it in your country",
      "not available from your location", "not made this video available in your country"), "geo_blocked",
     "This video is not available in the server's region."),
    (("unsupported url",), "unsupported",
     "This link isn't supported. Please paste a direct link to a video or post."),
    (("is not a valid url", "no suitable extractor", "unable to extract webpage",
      "could not find a suitable extractor"), "invalid_url",
     "That address doesn't look like a media link. Please paste the full link to a public video or post."),
    (("there is no video in this post",), "no_video", "No downloadable video was found at this link."),
    (("no video could be found", "no video formats found", "there's no video in this post", "there is no video",
      "no media found", "no video in this", "does not contain a video"), "no_video",
     "No downloadable video was found at this link."),
    (("live event will begin", "premieres in", "this live event", "is live now", "is currently live"), "live",
     "Live streams and upcoming premieres can't be downloaded until they end."),
    (("video unavailable", "has been removed", "does not exist", "http error 404", "this content isn't available",
      "content is not available", "this video has been deleted", "post isn't available", "suspended"), "unavailable",
     "This content is unavailable — it may have been deleted or made private."),
    (("http error 429", "too many requests"), "rate_limited",
     "The platform is rate-limiting this server. Please try again in a few minutes."),
    (("http error 403", "forbidden"), "forbidden",
     "The platform refused the download (HTTP 403). Please try again."),
    (("timed out", "timeout", "temporarily unavailable", "connection reset", "remote end closed",
      "name or service not known", "network is unreachable", "unable to download", "connection aborted",
      "incompleteread", "ssl", "eof occurred"), "network",
     "The platform took too long to respond. Please try again."),
    (("larger than max-filesize", "max-filesize", "file is larger than"), "too_large",
     "This file is larger than the server's download limit."),
    (("no space left", "disk_full"), "disk_full",
     "The server is out of disk space right now. Please try again later."),
    (("cancelled", "canceled"), "cancelled", "Download cancelled."),
]

TRANSIENT_CODES = {"network", "rate_limited", "forbidden"}

# yt-dlp warnings meaning YouTube withheld some formats (PO token / SABR experiments) from this server
FORMATS_HIDDEN_MARKERS = ("formats have been skipped", "require a gvs po token", "sabr", "missing a url",
                          "will be skipped as they may yield http error 403")


def max_video_height(info: dict) -> int:
    best = 0
    for f in info.get("formats") or []:
        if f.get("vcodec") in (None, "none"):
            continue
        w, h = f.get("width") or 0, f.get("height") or 0
        best = max(best, min(w, h) if (w and h) else (h or w))
    return best


def formats_hidden(logger: "CollectLogger") -> bool:
    text = " ".join(logger.warnings).lower()
    return any(m in text for m in FORMATS_HIDDEN_MARKERS)


def is_bot_check(msg: str | None) -> bool:
    m = (msg or "").lower()
    return any(marker in m for marker in BOT_MARKERS)


def is_youtube_retryable(msg: str | None) -> bool:
    m = (msg or "").lower()
    return any(marker in m for marker in YT_RETRY_MARKERS)


def humanize_error(msg: str | None) -> tuple[str, str]:
    """Return (code, friendly_message) for a raw yt-dlp error string."""
    raw = re.sub(r"\x1b\[[0-9;]*m", "", msg or "")
    raw = re.sub(r"^\s*ERROR:\s*", "", raw).strip()
    raw = re.sub(r"^\[[^\]]+\]\s*[^:\s]{0,80}:\s*", "", raw)
    low = raw.lower()
    # A transport status can be wrapped in a generic extraction error.
    for keys, code, friendly in _ERROR_RULES:
        if code in {"rate_limited", "forbidden"} and any(key in low for key in keys):
            return code, friendly
    for keys, code, friendly in _ERROR_RULES:
        if any(k in low for k in keys):
            return code, friendly
    return "failed", "The media extractor failed while processing this link."


# ---------------------------------------------------------------------------- cookies
def _cookie_source(platform: str) -> Path | None:
    names = [f"{platform}.txt"] + (["x.txt"] if platform == "twitter" else [])
    candidates: list[Path] = []
    for d in (settings.cookies_dir, settings.secret_files_dir):
        if d:
            candidates += [Path(d) / n for n in names]
    if settings.cookies_file:
        candidates.append(Path(settings.cookies_file))
    for c in candidates:
        try:
            if c.is_file() and c.stat().st_size > 0:
                return c
        except OSError:
            continue
    return None


def has_cookies(platform: str) -> bool:
    return _cookie_source(platform) is not None


@contextmanager
def private_cookies(platform: str, workdir: Path | None = None, enabled: bool = True) -> Iterator[str | None]:
    """Copy the platform cookie file to a private location (yt-dlp rewrites cookie files on exit)."""
    src = _cookie_source(platform) if enabled else None
    if not src:
        yield None
        return
    tmp = None
    try:
        if workdir is None:
            tmp = tempfile.mkdtemp(prefix="ck-", dir=settings.tmp_dir)
            workdir = Path(tmp)
        dst = workdir / ".cookies.txt"
        shutil.copyfile(src, dst)
        dst.chmod(0o600)
        yield str(dst)
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


def canonical_youtube_url(url: str, playlist: bool = False) -> str:
    """Remove share redirects/tracking only for recognized YouTube video URLs."""
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ('http', 'https') or parsed.username or parsed.password:
            return url
        host = (parsed.hostname or '').lower()
        query = parse_qs(parsed.query)
        video_id = None
        if host in ('youtu.be', 'www.youtu.be'):
            video_id = parsed.path.strip('/')
        elif host in ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'):
            if parsed.path == '/watch': video_id = query.get('v', [''])[0]
            else:
                match = re.fullmatch(r'/(?:shorts|embed|live)/([\w-]{11})/?', parsed.path)
                if match: video_id = match[1]
        if not video_id or not re.fullmatch(r'[A-Za-z0-9_-]{11}', video_id):
            return url
        params = {'v': video_id}
        if playlist and query.get('list'): params['list'] = query['list'][0]
        return 'https://www.youtube.com/watch?' + urlencode(params)
    except ValueError:
        return url


def youtube_diagnostics() -> dict:
    try: ejs = version('yt-dlp-ejs')
    except PackageNotFoundError: ejs = None
    runtimes = [rt for rt in settings.js_runtimes if shutil.which(rt)]
    return {'extractor_version': yt_dlp.version.__version__, 'challenge_package_version': ejs,
            'available_runtimes': runtimes, 'challenge_dependencies_present': bool(ejs and runtimes),
            'cooldown_seconds': youtube_cooldown_remaining(),
            'cookies_present': has_cookies('youtube'), 'proxy_configured': bool(settings.proxy),
            'note': 'Presence checks only; these do not prove runtime compatibility, cookie validity or YouTube access.'}


def base_opts(platform: str, logger: CollectLogger, youtube_clients: list[str] | None = None) -> dict:
    opts: dict = {
        "allowed_extractors": [r"(?:youtube|facebook|instagram|twitter|tiktok)(?::.*)?",
                               r"facebookpluginsvideo|facebookredirecturl|instagramios|vm[.]tiktok|youtubeytbe|youtubelivestreamembed"],
        "quiet": True,
        "no_warnings": False,
        "noprogress": True,
        "logger": logger,
        "noplaylist": True,
        "socket_timeout": 25,
        "retries": 5,
        "fragment_retries": 8,
        "extractor_retries": 2,
        "file_access_retries": 3,
        "retry_sleep_functions": {"http": lambda n: min(8, 1.5 * (n + 1)), "fragment": lambda n: min(6, n + 1)},
        # 4 parallel fragments is right for Render's CPU (merge time, not network, is the bottleneck) —
        # keep it, but make it explicitly bounded and give the reader a sane buffer so progress reporting
        # and cancellation stay responsive on slow links.
        "concurrent_fragment_downloads": min(4, max(1, settings.max_concurrent_downloads)),
        "buffersize": 1024 * 1024,      # 1 MB read buffer: fewer syscalls while streaming to disk
        "ratelimit": None,              # never throttle a legitimate download
        "nopart": False,                # keep .part files: interrupted downloads resume instead of restarting
        "continuedl": True,
        "geo_bypass": True,
        "ignoreerrors": False,
        "overwrites": True,
        "updatetime": False,
        "cachedir": str(settings.cache_dir),
        "color": {"stdout": "no_color", "stderr": "no_color"},
        "js_runtimes": {rt: {} for rt in settings.js_runtimes},
    }
    if settings.ffmpeg_location:
        opts["ffmpeg_location"] = settings.ffmpeg_location
    if settings.proxy:
        opts["proxy"] = settings.proxy
    if platform == "youtube":
        opts["extractor_args"] = {"youtube": {"player_client": youtube_clients or settings.youtube_clients}}
    return opts


class Attempt(NamedTuple):
    clients: list[str] | None
    cookies: bool


def youtube_attempts(platform: str, first: list[str] | None = None, first_cookies: bool | None = None) -> list[Attempt]:
    """Extraction plan. YouTube: configured clients → fallback clients; with cookies first (if any), then without
    (rotated/flagged cookies are a common cause of 'Failed to extract any player response')."""
    have = has_cookies(platform)
    if platform == "tiktok":
        return [Attempt(None, False)] + ([Attempt(None, True)] if have else [])
    if platform != "youtube":
        return [Attempt(None, have)]
    groups: list[list[str]] = []
    for g in [first or settings.youtube_clients, *settings.youtube_fallback_clients]:
        if g and g not in groups:
            groups.append(g)
    plan = [Attempt(g, True) for g in groups[:2]] + [Attempt(g, False) for g in groups] if have \
        else [Attempt(g, False) for g in groups]
    if have and first_cookies is False:  # cached info came from a cookie-less attempt — start there
        plan.sort(key=lambda a: a.cookies)
    return plan[:6]


@contextmanager
def ydl_session(platform: str, logger: CollectLogger | None = None, *, use_cookies: bool = True, **extra) -> Iterator[yt_dlp.YoutubeDL]:
    """A YoutubeDL instance with our defaults + private cookies (used by the photo engine)."""
    logger = logger or CollectLogger()
    with private_cookies(platform, enabled=use_cookies) as cookiefile:
        opts = base_opts(platform, logger)
        opts.update({"skip_download": True, **extra})
        if cookiefile:
            opts["cookiefile"] = cookiefile
        with yt_dlp.YoutubeDL(opts) as ydl:
            yield ydl


# ---------------------------------------------------------------------------- Instagram (photos)
class MGInstagramIE(InstagramIE):
    """Instagram extractor that also keeps the raw post data, so photos and carousels can be offered
    (yt-dlp itself only returns the video parts of a post)."""

    _mg_product: dict | None = None

    def _extract_product(self, product_info, video_id=None, get_comments=True):
        try:
            self._mg_product = product_info[0] if isinstance(product_info, list) else product_info
        except Exception:  # noqa: BLE001
            pass
        return super()._extract_product(product_info, video_id=video_id, get_comments=get_comments)


def _slim_ig_media(m: dict) -> dict:
    cands = ((m.get("image_versions2") or {}).get("candidates") or [])
    vids = m.get("video_versions") or []
    return {
        "media_type": m.get("media_type"),
        "code": m.get("code"),
        "pk": str(m.get("pk") or m.get("id") or ""),
        "original_width": m.get("original_width"),
        "original_height": m.get("original_height"),
        "images": [{"url": c.get("url"), "width": c.get("width"), "height": c.get("height")}
                   for c in cands if isinstance(c, dict) and c.get("url")],
        "videos": [{"url": v.get("url"), "width": v.get("width"), "height": v.get("height")}
                   for v in vids if isinstance(v, dict) and v.get("url")],
        "duration": m.get("video_duration"),
        "accessibility": m.get("accessibility_caption"),
    }


def _slim_ig_product(p: dict) -> dict:
    out = _slim_ig_media(p)
    out["carousel"] = [_slim_ig_media(c) for c in (p.get("carousel_media") or []) if isinstance(c, dict)]
    user = p.get("user") or {}
    out["username"] = user.get("username")
    out["full_name"] = user.get("full_name")
    out["avatar"] = user.get("profile_pic_url") if str(user.get("profile_pic_url") or "").startswith("https://") else None
    out["verified"] = bool(user.get("is_verified"))
    out["caption"] = ((p.get("caption") or {}).get("text") or "")[:2000]
    out["taken_at"] = p.get("taken_at")
    return out


# ---------------------------------------------------------------------------- info extraction
POPULAR_SUB_LANGS = ["en", "bn", "hi", "ar", "ur", "es", "fr", "de", "pt", "ru", "id", "tr", "ja", "ko", "zh-Hans"]


def _slim_info(info: dict) -> dict:
    """Drop heavy fields we never use so the cache stays small."""
    autos = info.get("automatic_captions") or {}
    if autos:
        keep = {k: v for k, v in autos.items() if k.endswith("-orig") or k in POPULAR_SUB_LANGS}
        info["automatic_captions"] = keep
    # Drop heavy fields + results of the *previous* format selection. Leaving "requested_formats" in
    # would make a later re-processing (with a different quality) download the stale selection.
    for key in ("heatmap", "storyboards", "requested_formats", "requested_downloads", "requested_subtitles",
                "_filename", "filename", "filepath"):
        info.pop(key, None)
    info["formats"] = [
        f for f in (info.get("formats") or [])
        if f.get("format_note") != "storyboard" and f.get("ext") != "mhtml"
    ]
    return info


def _note_cookie_health(platform: str, logger: CollectLogger) -> None:
    text = " ".join(logger.warnings).lower()
    if "cookies are no longer valid" in text or "cookies have likely been rotated" in text:
        monitor.notice(f"{platform}_cookies", "warning",
                       f"The {platform} cookies are no longer valid (rotated or logged out) — export fresh ones.")


class ExtractGate:
    """Concurrency limit for metadata extraction.

    yt-dlp metadata calls are network-bound and memory-hungry. A burst of pasted links (or a client that
    retries in a loop) must not be able to open an unbounded number of upstream connections and starve the
    downloads that are already running, so waiting callers queue FIFO and at most `limit` run at once.
    Downloads are *not* routed through this gate — they are bounded by the job executor instead, which is
    why a paste burst can never delay a transfer that has already started.
    """

    def __init__(self, limit: int) -> None:
        self.limit = max(1, limit)
        self._active = 0
        self._queue: list[object] = []
        self._cv = threading.Condition()

    @property
    def active(self) -> int:
        with self._cv:
            return self._active

    @contextmanager
    def slot(self) -> Iterator[None]:
        me = object()
        with self._cv:
            self._queue.append(me)
            try:
                while self._active >= self.limit or self._queue[0] is not me:
                    self._cv.wait()
                self._queue.pop(0)
                self._active += 1
            except BaseException:
                # give up the place in line (e.g. request cancelled while waiting)
                self._queue.remove(me)
                self._cv.notify_all()
                raise
        try:
            yield
        finally:
            with self._cv:
                self._active -= 1
                self._cv.notify_all()


extract_gate = ExtractGate(settings.max_concurrent_extract)


def resolve_media_share(url: str) -> str:
    """Follow a bounded public redirect chain within the selected provider."""
    from urllib.parse import urljoin, urlparse
    import httpx

    def is_short(candidate: str) -> bool:
        parsed = urlparse(candidate)
        return (parsed.hostname in {"fb.watch", "fb.me", "fb.com", "instagr.am", "t.co"}
                or (platform in {"facebook", "instagram"} and parsed.path.startswith("/share/")))

    require_supported_media(url)
    platform = detect_platform(url)
    if not is_short(url):
        return url
    try:
        with httpx.Client(follow_redirects=False, timeout=8, proxy=settings.proxy or None) as client:
            for _ in range(5):
                if not is_public_http_url(url):
                    raise InvalidURL("This share link is not allowed.")
                with client.stream("GET", url) as response:
                    location = response.headers.get("location")
                    if not response.is_redirect or not location:
                        break
                url = urljoin(url, location)
                if detect_platform(url) != platform or not is_public_http_url(url):
                    raise InvalidURL("Use a direct post link from the selected platform.")
                if not is_short(url):
                    return url
    except httpx.HTTPError as exc:
        raise MediaError("Could not follow this share link. Use the direct post link.", "network") from exc
    raise MediaError("Could not resolve this share link. Use the direct post link.", "unsupported")


_pending_extracts: dict[tuple[str, bool], Future[dict]] = {}
_pending_extracts_lock = threading.Lock()


def extract_info(url: str, playlist: bool = False) -> dict:
    """Extract metadata (no download). YouTube: retries other player clients and cookie-less mode.

    Waits for a slot in the extraction gate so a paste burst cannot open unbounded connections.
    """
    platform = detect_platform(url)
    if platform == "youtube":
        url = canonical_youtube_url(url, playlist)
    key = (url, playlist)
    with _pending_extracts_lock:
        pending = _pending_extracts.get(key)
        leader = pending is None
        if leader:
            pending = _pending_extracts[key] = Future()
    if not leader:
        # Consumers shape metadata separately. Give each its own copy.
        return copy.deepcopy(pending.result())
    started = time.monotonic()
    try:
        with extract_gate.slot():
            if platform == "youtube" and (remaining := youtube_cooldown_remaining()):
                raise MediaError("YouTube is rate-limiting this server. Retry after the cooldown.",
                                 "upstream_cooldown", 429, retry_after=remaining)
            result = _extract_info(resolve_media_share(url), playlist)
        pending.set_result(copy.deepcopy(result))
        return result
    except BaseException as exc:
        pending.set_exception(exc)
        raise
    finally:
        with _pending_extracts_lock:
            _pending_extracts.pop(key)
        monitor.spend(f"info.{platform or 'other'}", time.monotonic() - started)


def _extract_info(url: str, playlist: bool = False) -> dict:
    platform = detect_platform(url)
    if platform == "youtube":
        url = canonical_youtube_url(url, playlist)
    use_ig = platform == "instagram" and MGInstagramIE.suitable(url)
    last_error = ""
    network_retry_done = extra_done = False
    best: dict | None = None
    attempts = youtube_attempts(platform)
    i = 0
    while i < len(attempts):
        att = attempts[i]
        logger = CollectLogger()
        info: dict | None = None
        product = None
        ie = None
        with private_cookies(platform, enabled=att.cookies) as cookiefile:
            opts = base_opts(platform, logger, att.clients)
            opts.update({
                "retries": 1,
                "extractor_retries": 1,
                "skip_download": True,
                "noplaylist": not playlist,
                "extract_flat": "in_playlist",
                "playlistend": settings.max_playlist_items,
            })
            if use_ig:
                opts["ignore_no_formats_error"] = True  # photo posts have no formats — we still want the data
            if cookiefile:
                opts["cookiefile"] = cookiefile
            try:
                with yt_dlp.YoutubeDL(opts) as ydl:
                    if use_ig:
                        ie = MGInstagramIE()
                        ydl.add_info_extractor(ie)
                        info = ydl.extract_info(url, download=False, ie_key=ie.ie_key())
                        product = ie._mg_product
                    else:
                        info = ydl.extract_info(url, download=False)
                    info = ydl.sanitize_info(info)
            except DownloadError as e:
                last_error = str(e)
            except Exception as e:  # extractor crash
                last_error = f"{type(e).__name__}: {e}"
        if ie is not None and ie._mg_product and info is None and humanize_error(last_error)[0] == "no_video":
            # The Instagram extractor already received the post. Retain its photo metadata
            # when yt-dlp rejects the result solely because it has no video.
            product = ie._mg_product
            info = {"id": str(product.get("code") or product.get("pk") or ""), "formats": []}
        _note_cookie_health(platform, logger)
        if platform == 'youtube' and info and info.get('_type') not in ('playlist', 'multi_video'):
            playable = [f for f in info.get('formats', []) if f.get('url') and f.get('ext') != 'mhtml' and f.get('format_note') != 'storyboard']
            if not playable and not info.get('url'):
                info = None
                last_error = 'No video formats found; failed to extract any player response'
        if info:
            info["_mg_platform"] = platform
            info["_mg_clients"] = att.clients
            info["_mg_cookies"] = att.cookies
            if product:
                info["_mg_ig"] = _slim_ig_product(product)
            hidden = platform == "youtube" and info.get("_type") != "playlist" and formats_hidden(logger)
            info["_mg_hidden"] = hidden
            if best is None or max_video_height(info) > max_video_height(best):
                best = info
            # YouTube withheld formats from this client set → one extra attempt with the next set,
            # keep whichever result offers the highest genuine resolution
            if hidden and not extra_done and i + 1 < len(attempts):
                extra_done = True
                i += 1
                continue
            monitor.result("info", platform, True)
            return _slim_info(best)
        if best is not None:  # the extra attempt failed — the earlier result is still good
            monitor.result("info", platform, True)
            return _slim_info(best)
        code, _ = humanize_error(last_error)
        if code == "network" and not network_retry_done:
            network_retry_done = True
            time.sleep(retry_delay(0))
            continue  # same attempt once more
        if platform == "tiktok" and code in {"forbidden", "network", "invalid_url", "login_required"} and i + 1 < len(attempts):
            i += 1
            continue
        # Flagged/rotated cookies can trigger a bot challenge even for a public video.
        # Try exactly the first anonymous attempt, not every cookie/client combination.
        if platform == 'youtube' and code == 'bot_check' and att.cookies:
            anonymous = next((j for j in range(i + 1, len(attempts)) if not attempts[j].cookies), None)
            if anonymous is not None:
                i = anonymous
                continue
        if platform == "youtube" and code not in {"private", "geo_blocked", "age_restricted", "login_required", "bot_check", "rate_limited", "forbidden"} and (is_youtube_retryable(last_error) or code in {"network", "invalid_url", "yt_runtime"}):
            i += 1
            continue
        break
    code, msg = humanize_error(last_error or "No media found")
    monitor.result("info", platform, False)
    monitor.error("info", platform, code, msg)
    if platform == "youtube" and code == "rate_limited":
        record_youtube_throttle()
        raise MediaError(msg, code, 429, retry_after=youtube_cooldown_remaining())
    raise MediaError(msg, code)


class InfoCache:
    """Small TTL cache of raw info dicts so downloads can skip a second extraction."""

    def __init__(self, ttl: int, max_items: int = 40) -> None:
        self.ttl = ttl
        self.max_items = max_items
        self._data: dict[str, tuple[float, dict]] = {}
        self._lock = threading.Lock()

    def get(self, key: str) -> dict | None:
        with self._lock:
            item = self._data.get(key)
            if not item:
                return None
            ts, info = item
            if time.monotonic() - ts > self.ttl:
                self._data.pop(key, None)
                return None
            return copy.deepcopy(info)

    def peek(self, key: str) -> dict | None:
        """Read-only access without copying (callers must not mutate the result)."""
        with self._lock:
            item = self._data.get(key)
            if not item:
                return None
            if time.monotonic() - item[0] > self.ttl:
                self._data.pop(key, None)
                return None
            return item[1]

    def set(self, key: str, info: dict) -> None:
        with self._lock:
            now = time.monotonic()
            for stale in [k for k, (ts, _) in self._data.items() if now - ts > self.ttl]:
                self._data.pop(stale, None)
            self._data[key] = (now, info)
            if len(self._data) > self.max_items:
                oldest = sorted(self._data.items(), key=lambda kv: kv[1][0])[: len(self._data) - self.max_items]
                for k, _ in oldest:
                    self._data.pop(k, None)

    def drop(self, key: str) -> None:
        with self._lock:
            self._data.pop(key, None)

    def __len__(self) -> int:
        with self._lock:
            return len(self._data)


info_cache = InfoCache(settings.info_cache_ttl)
gallery_cache = InfoCache(settings.info_cache_ttl, max_items=60)
