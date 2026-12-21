"""Application configuration.

Every value can be overridden with an environment variable (see `.env.example`).
"""
from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
VERSION = "10.0.0"


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


def _env_bool(name: str, default: bool) -> bool:
    val = os.getenv(name)
    if val is None or val.strip() == "":
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def _env_list(name: str, default: str, sep: str = ",") -> list[str]:
    raw = os.getenv(name, default)
    return [item.strip() for item in raw.split(sep) if item.strip()]


class Settings:
    def __init__(self) -> None:
        self.app_name: str = os.getenv("APP_NAME", "MediaGrab")
        self.version: str = VERSION

        # Public identity (used for canonical URLs, sitemap, Open Graph). Empty = derive from the request.
        self.public_base_url: str = os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/")
        # Support address shown on /contact, in the footer and in the feedback form's mail fallback.
        self.contact_email: str = os.getenv("CONTACT_EMAIL", "").strip() or "requirepart@gmail.com"

        # Paths
        self.static_dir: Path = BASE_DIR / "static"
        self.templates_dir: Path = BASE_DIR / "templates"
        # Editable tutorial content — drop in a new MP4/poster and edit this JSON, no code changes.
        self.content_dir: Path = Path(os.getenv("CONTENT_DIR", str(BASE_DIR / "content")))
        self.tutorials_file: Path = Path(os.getenv("TUTORIALS_FILE", str(self.content_dir / "tutorials.json")))
        # Optional production override for the wide YouTube tutorial card. Set this to a watch/shorts/youtu.be
        # link to make the YouTube walkthrough playable without editing the JSON (a restart is enough).
        self.tutorial_youtube_url: str = os.getenv("TUTORIAL_YOUTUBE_URL", "").strip()
        self.data_dir: Path = Path(os.getenv("DATA_DIR", "/tmp/mediagrab"))
        self.download_dir: Path = self.data_dir / "jobs"
        self.tmp_dir: Path = self.data_dir / "tmp"
        self.cache_dir: Path = self.data_dir / "cache"
        self.upload_dir: Path = self.data_dir / "uploads"
        self.feedback_file: Path = Path(os.getenv("FEEDBACK_FILE", str(self.data_dir / "feedback.jsonl")))

        # Limits
        self.file_ttl_minutes: int = _env_int("FILE_TTL_MINUTES", 30)
        self.max_concurrent_downloads: int = max(1, _env_int("MAX_CONCURRENT_DOWNLOADS", 3))
        self.titan_dynamic_concurrency = _env_bool("TITAN_DYNAMIC_CONCURRENCY", False)
        self.titan_persistent_jobs = _env_bool("TITAN_PERSISTENT_JOBS", False)
        self.titan_max_pending_jobs = max(1, min(256, _env_int("TITAN_MAX_PENDING_JOBS", 128)))
        # Metadata extraction is the expensive, network-bound step; one per download slot keeps a burst of
        # pasted links from opening far more upstream connections than Render can back. Ordering is FIFO:
        # a download that already has a metadata request in flight jumps the queue (see ExtractGate).
        self.max_concurrent_extract: int = _env_int("MAX_CONCURRENT_EXTRACT", max(2, self.max_concurrent_downloads))
        self.max_jobs_per_ip: int = _env_int("MAX_JOBS_PER_IP", 25)
        self.max_filesize_mb: int = _env_int("MAX_FILESIZE_MB", 2048)
        self.max_duration_minutes: int = _env_int("MAX_DURATION_MINUTES", 240)  # 0 = unlimited
        self.max_playlist_items: int = _env_int("MAX_PLAYLIST_ITEMS", 100)
        self.max_gallery_items: int = _env_int("MAX_GALLERY_ITEMS", 100)
        self.max_upload_mb: int = _env_int("MAX_UPLOAD_MB", 200)  # Media Tools uploads
        self.min_free_disk_mb: int = _env_int("MIN_FREE_DISK_MB", 300)
        self.rate_limit_info: int = _env_int("RATE_LIMIT_INFO", 40)  # requests / minute / IP
        self.rate_limit_download: int = _env_int("RATE_LIMIT_DOWNLOAD", 30)
        self.rate_limit_tools: int = _env_int("RATE_LIMIT_TOOLS", 20)
        self.info_cache_ttl: int = _env_int("INFO_CACHE_TTL", 900)  # seconds

        # Comment Intelligence (3.5). Credentials are optional: without them the feature reports an honest
        # "needs credentials" state instead of returning fabricated data. No secret is ever sent to a client.
        self.comments_cache_ttl: int = _env_int("COMMENTS_CACHE_TTL", 300)  # seconds
        self.comments_max_records: int = _env_int("COMMENTS_MAX_RECORDS", 300)  # hard cap per analysis
        self.comments_page_size: int = _env_int("COMMENTS_PAGE_SIZE", 25)
        self.comments_max_pages: int = _env_int("COMMENTS_MAX_PAGES", 4)
        self.auto_retries: int = _env_int("AUTO_RETRIES", 1)  # automatic job retries on network errors

        # Network / auth
        self.proxy: str = os.getenv("PROXY", "").strip()
        self.cookies_dir: str = os.getenv("COOKIES_DIR", str(BASE_DIR / "cookies")).strip()
        self.cookies_file: str = os.getenv("COOKIES_FILE", "").strip()
        # Render "Secret Files" are mounted here — cookies can live there instead of in the repo
        self.secret_files_dir: str = os.getenv("SECRET_FILES_DIR", "/etc/secrets").strip()
        self.ffmpeg_location: str = os.getenv("FFMPEG_LOCATION", "").strip()
        self.js_runtimes: list[str] = _env_list("JS_RUNTIMES", "deno,node")
        self.trust_proxy: bool = _env_bool("TRUST_PROXY", True)

        # YouTube: clients tried first, then fallbacks (";" separates attempts)
        self.youtube_clients: list[str] = _env_list("YOUTUBE_CLIENTS", "default")
        self.youtube_fallback_clients: list[list[str]] = [
            [c.strip() for c in group.split(",") if c.strip()]
            for group in os.getenv("YOUTUBE_FALLBACK_CLIENTS", "web_safari;web_embedded;tv;mweb").split(";")
            if group.strip()
        ]

        # Security
        self.admin_token: str = os.getenv("ADMIN_TOKEN", "").strip()  # empty = admin dashboard disabled
        self.force_https: bool = _env_bool("FORCE_HTTPS", False)
        self.allow_framing: bool = _env_bool("ALLOW_FRAMING", False)  # allow embedding in iframes (dev previews)
        self.max_json_body_kb: int = _env_int("MAX_JSON_BODY_KB", 64)

        # Optional integrations
        # Invisible bot protection (off unless provider + both keys are set): turnstile | recaptcha
        self.bot_provider: str = os.getenv("BOT_PROTECTION", "").strip().lower()
        self.bot_site_key: str = os.getenv("BOT_SITE_KEY", "").strip()
        self.bot_secret_key: str = os.getenv("BOT_SECRET_KEY", "").strip()
        try:
            self.bot_min_score: float = min(1.0, max(0.0, float(os.getenv("BOT_MIN_SCORE", "0.5"))))  # reCAPTCHA v3 only
        except ValueError:
            self.bot_min_score = 0.5
        self.bot_pass_minutes: int = max(5, _env_int("BOT_PASS_MINUTES", 30))
        self.bot_fail_open: bool = _env_bool("BOT_FAIL_OPEN", False)  # let people in if the provider is unreachable

        # Render free plan sleeps after ~15 min idle; this pings our own /api/health to keep the service awake.
        self.render_url: str = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
        self.keep_awake: bool = _env_bool("KEEP_AWAKE", bool(self.render_url))
        self.keep_awake_minutes: int = max(1, _env_int("KEEP_AWAKE_MINUTES", 10))

        for d in (self.data_dir, self.download_dir, self.tmp_dir, self.cache_dir, self.upload_dir):
            d.mkdir(parents=True, exist_ok=True)

        self.secret_key: str = self._load_secret()

    @property
    def base_url(self) -> str:
        """Public URL of this deployment (PUBLIC_BASE_URL, else Render's own URL)."""
        return self.public_base_url or self.render_url

    @property
    def bot_enabled(self) -> bool:
        return self.bot_provider in ("turnstile", "recaptcha") and bool(self.bot_site_key and self.bot_secret_key)

    @property
    def admin_enabled(self) -> bool:
        return len(self.admin_token) >= 12

    def _load_secret(self) -> str:
        env = os.getenv("SECRET_KEY", "").strip()
        if env:
            return env
        path = self.data_dir / ".secret"
        try:
            if path.exists():
                return path.read_text().strip()
            key = secrets.token_hex(32)
            path.write_text(key)
            path.chmod(0o600)
            return key
        except OSError:
            return secrets.token_hex(32)


settings = Settings()
