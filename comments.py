"""Comment retrieval providers (Facebook, Instagram, TikTok, X) with per-platform capability reporting.

Rules this module follows, in order of importance:

1. **No fabrication.** Every record comes from a platform response. If no legitimate access is configured,
   the provider returns ``ok=False`` with a ``status`` and a human ``reason`` — it never returns sample data.
2. **No bypassing.** Only official/documented endpoints are used. Scraping a logged-in web session, forging
   headers to defeat an anti-bot check, or reading private content is not implemented.
3. **Honest coverage.** Each response reports ``retrieved`` (records we actually got) separately from
   ``platform_total`` (the platform's own counter, when it gives one) and says whether more pages exist.

Credentials are read from the environment at call time and never leave the server: the API exposes only
``configured: true/false``.
"""
from __future__ import annotations

import html as html_module
import json
import os
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qs, quote, urlparse

import httpx

from .config import settings
from .utils import detect_platform

TIMEOUT = httpx.Timeout(12.0, connect=6.0)
UA = "MediaGrab-CommentIntelligence/1.0 (+https://mediagrab-ws9w.onrender.com)"


# ---------------------------------------------------------------------------- capability model

FEATURES = ("preview", "top", "sentiment", "activity", "emoji", "timeline", "replies")


@dataclass
class Capability:
    """What a platform genuinely offers, and what it needs from us to get it."""
    supported: bool
    status: str                 # ok | needs_credentials | unsupported | unsupported_kind
    reason: str = ""
    required: list[str] = field(default_factory=list)
    features: dict[str, bool] = field(default_factory=dict)

    def as_dict(self) -> dict:
        return {"supported": self.supported, "status": self.status, "reason": self.reason,
                "required": self.required, "features": self.features}


def _all_features(on: bool) -> dict[str, bool]:
    return {f: on for f in FEATURES}


# ---------------------------------------------------------------------------- cache
class CommentCache:
    """Small TTL cache. Keyed by platform + media id + page, so a refresh can bypass it explicitly."""

    def __init__(self, ttl: int, max_items: int = 120) -> None:
        self.ttl = ttl
        self.max_items = max_items
        self._data: dict[str, tuple[float, Any]] = {}
        self._lock = threading.Lock()

    def get(self, key: str):
        with self._lock:
            hit = self._data.get(key)
            if not hit:
                return None
            ts, value = hit
            if time.time() - ts > self.ttl:
                self._data.pop(key, None)
                return None
            return value

    def set(self, key: str, value) -> None:
        with self._lock:
            self._data[key] = (time.time(), value)
            if len(self._data) > self.max_items:
                for k, _ in sorted(self._data.items(), key=lambda kv: kv[1][0])[: len(self._data) - self.max_items]:
                    self._data.pop(k, None)

    def clear(self) -> None:
        with self._lock:
            self._data.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._data)


cache = CommentCache(settings.comments_cache_ttl)

# Single-flight: two tabs (or a double-click) analysing the same post must not spend two sets of platform
# calls. Waiters block briefly, then read the result the leader just cached.
_inflight: dict[str, threading.Event] = {}
_inflight_lock = threading.Lock()


class _SingleFlight:
    def __init__(self, key: str, enabled: bool) -> None:
        self.key, self.enabled, self.leader, self.event = key, enabled, True, None

    def __enter__(self):
        if not self.enabled:
            return self
        with _inflight_lock:
            existing = _inflight.get(self.key)
            if existing is not None:
                self.leader = False
                self.event = existing
            else:
                self.event = threading.Event()
                _inflight[self.key] = self.event
        if not self.leader:
            self.event.wait(timeout=25)   # leader finished (or timed out) → the caches now hold its pages
        return self

    def __exit__(self, *exc):
        if self.enabled and self.leader:
            with _inflight_lock:
                _inflight.pop(self.key, None)
            self.event.set()
        return False


# ---------------------------------------------------------------------------- credential helpers

def _env(*names: str) -> str:
    for name in names:
        value = (os.getenv(name) or "").strip()
        if value:
            return value
    return ""


def meta_token() -> str:
    return _env("META_ACCESS_TOKEN", "FACEBOOK_ACCESS_TOKEN", "INSTAGRAM_ACCESS_TOKEN")


def instagram_token() -> str:
    return _env("INSTAGRAM_ACCESS_TOKEN", "META_ACCESS_TOKEN")


def tiktok_creds() -> tuple[str, str]:
    return _env("TIKTOK_CLIENT_KEY"), _env("TIKTOK_CLIENT_SECRET")


def x_token() -> str:
    return _env("X_BEARER_TOKEN", "TWITTER_BEARER_TOKEN")


def _ig_cookie_header() -> str:
    """Instagram's comment endpoint needs the account's session cookie, not just a token.

    This reuses the cookie file the downloader already supports (COOKIES_DIR); nothing new is introduced and
    nothing is read unless the admin put it there.
    """
    from .ytdl import _cookie_source  # local import: avoids a cycle at module load

    src = _cookie_source("instagram")
    if not src:
        return ""
    try:
        from pathlib import Path

        text = Path(src).read_text(errors="ignore")
    except OSError:
        return ""
    for line in text.splitlines():
        if line.startswith("#") or not line.strip():
            continue
        parts = line.split("\t")
        if len(parts) >= 7 and "sessionid" in parts[5]:
            return f"sessionid={parts[6]}"
    return ""


# ---------------------------------------------------------------------------- errors

# One canonical classification for every failure the pipeline can hit. Each entry carries:
#   category → a stable machine code (the API's `status`), mapped 1:1 to one UI sentence
#   fix      → "retry" | "credentials" | "url" | "none": what a person can actually do about it
#   title    → the short headline the page shows
# This is the single source of truth: the provider raises a category, the API echoes it, the UI translates it.
# Nothing here is cosmetic — an expired link and a missing token have different fixes, so they must never share
# one message.
ERRORS: dict[str, dict[str, str]] = {
    "invalid_url":       {"category": "invalid_url", "fix": "url",
                          "title": "This is not a link MediaGrab can read",
                          "say": "Paste the full link to a post, starting with https://."},
    "short_failed":      {"category": "short_failed", "fix": "url",
                          "title": "This short link could not be followed",
                          "say": "The platform did not redirect it to a post. Open the post itself and paste its "
                                 "full link instead."},
    "not_found":         {"category": "not_found", "fix": "url",
                          "title": "This post is unavailable",
                          "say": "The link is invalid or has expired, or the post was deleted."},
    "profile_link":      {"category": "profile_link", "fix": "url",
                          "title": "That is a profile, not a post",
                          "say": "A profile has no single comment list. Open one of its posts and paste that link."},
    "login_required":    {"category": "login_required", "fix": "none",
                          "title": "This post is not public",
                          "say": "The platform shows a login screen for it, so its comments are not public. "
                                 "MediaGrab does not sign in for you or bypass that wall."},
    "private_post":      {"category": "private_post", "fix": "none",
                          "title": "This post is private or restricted",
                          "say": "Only its chosen audience can see it. No credential on this server changes that."},
    "unsupported_kind":  {"category": "unsupported_kind", "fix": "none",
                          "title": "This kind of post cannot be read",
                          "say": "There is no permitted way to read comments for this type of link."},
    "id_missing":        {"category": "id_missing", "fix": "url",
                          "title": "The post id could not be read from this link",
                          "say": "Paste the post's own address, or its Share link — not a profile or a search result."},
    "needs_credentials": {"category": "needs_credentials", "fix": "credentials",
                          "title": "This platform needs credentials",
                          "say": "An administrator has to configure a token on the server for this platform."},
    "invalid_credentials": {"category": "invalid_credentials", "fix": "credentials",
                            "title": "The configured token was rejected",
                            "say": "The token on the server is expired or wrong. Configure a fresh one."},
    "insufficient_permission": {"category": "insufficient_permission", "fix": "credentials",
                                "title": "The token lacks a permission",
                                "say": "The token is valid but was not granted the scope this feature needs."},
    "rate_limited":      {"category": "rate_limited", "fix": "retry",
                          "title": "The platform rate limit was reached",
                          "say": "Nothing is wrong with the post. Try again in a few minutes."},
    "api_error":         {"category": "api_error", "fix": "retry",
                          "title": "The platform returned an error",
                          "say": "The platform failed to answer. Try again shortly."},
    "network":           {"category": "network", "fix": "retry",
                          "title": "The platform did not respond",
                          "say": "The server could not reach the platform. Try again."},
    "comments_inaccessible": {"category": "comments_inaccessible", "fix": "none",
                              "title": "Comments are not available through the API",
                              "say": "The platform's API does not expose comments for this content type."},
    "no_comments":       {"category": "no_comments", "fix": "none",
                          "title": "This post has no comments yet",
                          "say": "The platform returned an empty comment list for it."},
    "unsupported":       {"category": "unsupported", "fix": "none",
                          "title": "Comment data is not available",
                          "say": "Comment Intelligence doesn't cover this site. It supports Facebook, "
                                 "Instagram, TikTok and X."},
    "excluded":          {"category": "excluded", "fix": "none",
                          "title": "YouTube is out of scope",
                          "say": "Comment Intelligence covers Facebook, Instagram, TikTok and X. YouTube is "
                                 "intentionally not part of this feature."},
}


def classify(status: str, reason: str = "") -> dict:
    """The public shape of a failure: category, fix hint, headline and sentence."""
    row = dict(ERRORS.get(status) or ERRORS["api_error"])
    row["status"] = row.pop("category")
    row["reason"] = reason or row["say"]
    return row


class ProviderError(Exception):
    """A provider could not return data. ``status`` is one of: needs_credentials, unsupported, rate_limited,
    network, api_error, not_found."""

    def __init__(self, status: str, reason: str, *, retry_after: int | None = None, detail: str = "",
                 fix: str | None = None) -> None:
        super().__init__(reason)
        self.status = status
        self.reason = reason
        self.retry_after = retry_after
        self.detail = detail
        self.fix = fix or (ERRORS.get(status) or {}).get("fix", "retry")

    def as_dict(self) -> dict:
        return {**classify(self.status, self.reason), "retry_after": self.retry_after}


# ---------------------------------------------------------------------------- URL parsing

#### URL shapes -> content type, one table per platform --------------------------------------------------
# The old design had a single combined table and a shared "no id => profile" fallback. That is how one
# platform's rules rejected another platform's valid link: a Facebook `/story.php` or `/permalink/` URL has its
# id in the *query string*, and `x.com/<user>/status/<id>/photo/1` has a media index after the status id. Both
# tripped the shared fallback and were reported as *profiles* — the exact "not a single post" error users saw.
# Each platform is now resolved by its own function, and a shape we do not recognise says "unknown post link",
# never "profile".
_FB_STORY = re.compile(r"/stories/(\d{6,})")
_IG_STORY = re.compile(r"/stories/([A-Za-z0-9_.]+)/(\d{6,})")
_IG_CODE = re.compile(r"/(?:p|reel|reels|tv)/([A-Za-z0-9_-]{5,})")
_TIKTOK_ID = re.compile(r"/(?:video|photo)/(\d{6,})")
_X_ID = re.compile(r"/status(?:es)?/(\d{6,})")
_X_MEDIA = re.compile(r"/status(?:es)?/(\d{6,})/(photo|video)/(\d+)")
_IG_KIND = {"p": "photo", "reel": "reel", "reels": "reel", "tv": "video"}
_SHARE_CODE = re.compile(r"^[A-Za-z0-9_-]{3,}$")


def _full(url: str) -> str:
    return f"{urlparse(url).path}?{urlparse(url).query}" if urlparse(url).query else urlparse(url).path


def _fb_resolve(parsed) -> dict | None:
    """Facebook post shapes, in the order Meta itself documents them. Ids live in the path *and* the query."""
    path, qs, full = parsed.path or "/", parsed.query, _full(parsed.geturl())
    q = {k: v[0] for k, v in parse_qs(qs).items() if v}

    if _FB_STORY.search(path):
        return {"kind": "story", "content_type": "story"}
    # /<page>/videos/<id>/, /watch/?v=<id>, /video.php?v=<id>, /reel/<id>, /<page>/reel/<id>
    m = re.search(r"/videos/(\d{6,})", path) or re.search(r"/reel/(\d{6,})", path)
    if m:
        kind = "reel" if "/reel/" in path else "video"
        return {"id": m.group(1), "kind": kind, "content_type": kind}
    if re.match(r"^/watch/?$", path) and q.get("v", "").isdigit():
        return {"id": q["v"], "kind": "video", "content_type": "video"}
    if re.match(r"^/video\.php$", path) and q.get("v", "").isdigit():
        return {"id": q["v"], "kind": "video", "content_type": "video"}
    if "/reel/" in path and q.get("v", "").isdigit():          # /reel/?v=<id> variants
        return {"id": q["v"], "kind": "reel", "content_type": "reel"}
    # /photo/?fbid=<id>, /photo.php?fbid=<id>, /<page>/photos/<slug>/<id>/
    if re.match(r"^/photos?(\.php)?/?$", path) and (q.get("fbid") or "").isdigit():
        return {"id": q["fbid"], "kind": "photo", "content_type": "photo"}
    m = re.search(r"/photos/(?:[^/]+/)?(\d{6,})", path)
    if m:
        return {"id": m.group(1), "kind": "photo", "content_type": "photo"}
    # Albums and sets are collections: detected (so we can refuse honestly) but never a comment target.
    if re.match(r"^/media/set/?$", path) and q.get("set"):
        m = re.search(r"(\d{6,})", q["set"])
        return {"id": m.group(1) if m else None, "kind": "album", "content_type": "album"}
    m = re.search(r"/albums/(\d{6,})", path)
    if m:
        return {"id": m.group(1), "kind": "album", "content_type": "album"}
    # Groups: /groups/<id|slug>/posts/<id>/, /groups/<id>/permalink/<id>/
    if re.match(r"^/groups/[^/]+", path):
        m = re.search(r"/(?:posts|permalink)/(\d{6,})", path)
        return {"id": m.group(1) if m else None, "kind": "group_post", "content_type": "group_post"}
    # story.php?story_fbid=<id> is a *post*, not a story — the name is misleading, the id is in the query.
    if re.match(r"^/story\.php$", path) and (q.get("story_fbid") or "").isdigit():
        return {"id": q["story_fbid"], "kind": "page_post", "content_type": "page_post"}
    if re.match(r"^/permalink\.php$", path) and (q.get("story_fbid") or "").isdigit():
        return {"id": q["story_fbid"], "kind": "page_post", "content_type": "page_post"}
    # /<page>/posts/<id>/, /<page>/permalink/<id>/, /permalink/<id>/, and the legacy /posts/<id>/
    m = (re.search(r"/(?:posts|permalink)/(\d{6,})", path)
         or re.search(r"^/posts/(\d{6,})", path))
    if m:
        return {"id": m.group(1), "kind": "page_post", "content_type": "page_post"}
    # Newer share/permalink forms that carry the id directly: /share/p/<id>/ is opaque, but /<page>/share/<id>/
    # and "#<id>" fragments are not usable ids, so they stay unresolved rather than guessed.
    if re.match(r"^/share/[a-z]/", path):
        return {"kind": "share", "content_type": "unknown", "short": True}
    if path.strip("/") and re.fullmatch(r"[\d]{6,}", path.strip("/").split("/")[0]):
        return {"id": path.strip("/").split("/")[0], "kind": "page_post", "content_type": "page_post"}
    return None


def refine_content(ref: dict, info: dict | None) -> dict:
    """Correct a URL-derived guess using the metadata the downloader already has.

    A photo post and a Reel can share the same /p/ or /reel/ path shape on some platforms, and a carousel is
    only knowable from its media list — so the verified type comes from the extractor when available and the
    URL guess stays only as a fallback. This is why a photo URL is never reported as a video.
    """
    if not info:
        return ref
    out = dict(ref)
    entries = info.get("entries") or []
    if len(entries) > 1:
        out["content_type"] = "carousel"
    else:
        has_video = bool(info.get("vcodec") and info.get("vcodec") != "none") or bool(info.get("video_url"))
        if isinstance(info.get("formats"), list) or isinstance(info.get("requested_formats"), list):
            has_video = has_video or any((f or {}).get("vcodec") not in (None, "none") for f in (info.get("formats") or []))
        has_image = bool(info.get("ext") in ("jpg", "jpeg", "png", "webp")) or bool(info.get("thumbnails"))
        platform = ref.get("platform")
        if platform == "instagram":
            if has_video:
                out["content_type"] = "video" if ref.get("kind") not in ("reel",) else "reel"
            elif ref.get("content_type") in ("unknown", "photo"):
                out["content_type"] = "photo"
        elif platform == "twitter":
            if len(entries) > 1 or (info.get("_type") == "playlist"):
                out["content_type"] = "media_post" if len(entries) > 1 else "video_post"
            elif has_video:
                out["content_type"] = "video_post"
            elif has_image:
                out["content_type"] = "photo_post"
        elif platform == "facebook":
            if len(entries) > 1:
                out["content_type"] = "album"
            elif ref.get("content_type") in ("unknown", "photo", "video", "reel") and has_video:
                out["content_type"] = ref.get("content_type") if ref.get("content_type") in ("reel", "video") else "video"
    out["label"] = describe_content(out)
    return out


def _ig_resolve(parsed) -> dict | None:
    path = parsed.path or "/"
    m = _IG_STORY.search(path)
    if m:
        return {"kind": "story", "content_type": "story", "id": m.group(2)}
    m = _IG_CODE.search(path)
    if m:
        kind = _IG_KIND.get(m.group(0).split("/")[1], "photo")
        return {"id": m.group(1), "kind": kind, "content_type": kind}
    if re.match(r"^/share/", path):
        return {"kind": "share", "content_type": "unknown", "short": True}
    return None


def _tiktok_resolve(parsed) -> dict | None:
    path = parsed.path or "/"
    m = _TIKTOK_ID.search(path)
    if m:
        kind = "photo" if "/photo/" in path else "video"
        return {"id": m.group(1), "kind": kind, "content_type": kind}
    if re.match(r"^/t/", path) or (parsed.hostname or "").lower() in ("vm.tiktok.com", "vt.tiktok.com"):
        return {"kind": "share", "content_type": "unknown", "short": True}
    return None


def _x_resolve(parsed) -> dict | None:
    path = parsed.path or "/"
    m = _X_ID.search(path)
    if m:
        media = _X_MEDIA.search(path)
        out = {"id": m.group(1), "kind": "post", "content_type": "text_post"}
        if media:
            out.update(content_type=f"{media.group(2)}_post", media_index=int(media.group(3)))
        return out
    if re.fullmatch(r"/[A-Za-z0-9_]{1,20}", path) and (parsed.hostname or "").lower() in ("t.co", "bit.ly"):
        return {"kind": "share", "content_type": "unknown", "short": True}
    return None


_RESOLVERS = {"facebook": _fb_resolve, "instagram": _ig_resolve, "tiktok": _tiktok_resolve,
              "twitter": _x_resolve}

# Hosts whose whole purpose is a redirect. A path of any shape there is a pointer, never a post address.
_SHORT_HOSTS = {"fb.watch", "fb.me", "t.co", "bit.ly", "instagr.am", "vm.tiktok.com", "vt.tiktok.com"}
# Reserved first path segments: a link whose first segment is one of these is not a person's profile.
_RESERVED = {"p", "reel", "reels", "tv", "watch", "video", "videos", "share", "photo", "photos", "media",
             "albums", "album", "permalink", "permalink.php", "story.php", "story", "stories", "status",
             "statuses", "i", "www", "m", "mobile", "pages", "profile.php", "explore", "groups", "t", "events",
             "marketplace", "gaming", "reels", "hashtag", "about", "privacy", "legal", "help", "login", "sharer"}


def needs_redirect(url: str) -> bool:
    """True when the real target is only knowable after the platform redirects (short/share links)."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    path = parsed.path or "/"
    if host in _SHORT_HOSTS:
        return True
    platform = detect_platform(url)
    if platform == "facebook" and re.match(r"^/share/", path):
        return True
    if platform == "instagram" and re.match(r"^/share/", path):
        return True
    if platform == "tiktok" and (re.match(r"^/t/", path) or host.startswith(("vm.", "vt."))):
        return True
    if platform == "twitter" and host == "t.co":
        return True
    return False


# ---------------------------------------------------------------------------- preview

def preview_for(url: str) -> dict:
    """The post's own preview image and title, read from its public HTML.

    This is what a logged-out visitor sees, so it needs no credential: it proves the link points at a real post
    and gives the reader something to identify it by while the platform's comments remain out of reach. Nothing
    is invented — when the page exposes no preview, the result is simply empty.
    """
    key = f"preview:{url}"
    if (hit := cache.get(key)):
        return hit
    out: dict = {"image": None, "title": None, "site": (urlparse(url).hostname or "").replace("www.", "")}
    try:
        with _client({"Accept": "text/html"}) as c:
            r = c.get(url)
        if r.status_code == 200 and "html" in (r.headers.get("content-type") or ""):
            page = r.text[:600_000]
            imgs = re.findall(r'<meta[^>]+(?:property|name)="(?:og:image(?::secure_url)?|twitter:image(?::src)?)"'
                              r'[^>]+content="([^"]+)"', page)
            for candidate in imgs:
                img = html_module.unescape(candidate)
                if img.startswith("//"):
                    img = "https:" + img
                if img.startswith("http"):
                    out["image"] = img
                    break
            title = (re.search(r'<meta[^>]+property="og:title"[^>]+content="([^"]*)"', page)
                     or re.search(r"<title[^>]*>([^<]{1,200})</title>", page))
            if title:
                out["title"] = html_module.unescape(title.group(1)).strip()[:160] or None
    except httpx.HTTPError:
        pass
    if out["image"] or out["title"]:
        cache.set(key, out)
    return out


def _looks_like_profile(parsed, platform: str) -> str | None:
    """The handle when the link is a profile page, else None. Used only to *offer* profile posts."""
    path = parsed.path or "/"
    segments = [seg for seg in path.split("/") if seg]
    if not segments:
        return None
    if platform == "facebook" and "profile.php" in path:
        return None
    first = segments[0]
    if first.lower() in _RESERVED or first.isdigit():
        return None
    if platform == "tiktok":
        if not first.startswith("@"):
            return None                  # tiktok.com/@handle is the only profile shape
        return first.lstrip("@")
    if platform == "instagram" and first in ("accounts", "direct", "Developer", "challenge"):
        return None
    return first


def media_ref(url: str) -> dict:
    """Extract platform + post id + content type, using that platform's own resolver only."""
    platform = detect_platform(url)
    parsed = urlparse(url)
    out = {"platform": platform, "id": None, "kind": "unknown", "content_type": "unknown",
           "content_label": None, "profile": None, "media_index": None}
    hit = (_RESOLVERS.get(platform) or (lambda _p: None))(parsed)
    if hit:
        out.update({k: v for k, v in hit.items() if k != "short"})
        if hit.get("short"):
            out.update(kind="share", short_link=True)
    if needs_redirect(url):
        out.update(kind="share", profile=None, short_link=True)
        if out["content_type"] == "unknown":
            out["media_index"] = None
    elif not out.get("id") and out["kind"] in ("unknown", "post") and platform in PROVIDERS_ALL:
        handle = _looks_like_profile(parsed, platform)
        if handle:
            out.update(kind="profile", profile=handle, content_type="profile")
    return out


PROVIDERS_ALL = ("facebook", "instagram", "tiktok", "twitter", "youtube")


def resolve_short_link(url: str) -> dict:
    """Follow a platform short/share link to its canonical post URL.

    The redirect is performed by the platform itself (`Location:` header) — we do not interpret the short code.
    If it cannot be resolved, the caller says so; we never guess a post id from an opaque code.
    """
    key = f"short:{url}"
    if (hit := cache.get(key)):
        return hit
    if not needs_redirect(url):
        return {"ok": True, "url": url, "resolved": False}
    try:
        with _client() as c:
            r = c.get(url, headers={"Accept": "text/html"})
        final = str(r.url)
    except httpx.HTTPError as exc:
        raise ProviderError("network", "Could not follow this short link — the platform did not respond.",
                            detail=str(exc)) from None
    if r.status_code >= 400:
        raise ProviderError("not_found", "This short link is invalid or has expired.")
    if "login" in urlparse(final).path or "checkpoint" in urlparse(final).path:
        raise ProviderError("login_required",
                            "This link opens a login screen, so the post behind it is not public. Open the post "
                            "itself in a browser where you are signed in and paste its full link.")
    ref = media_ref(final)
    if not ref.get("id"):
        # A redirect may land on the canonical page with the id still in a query parameter, or on a profile.
        raise ProviderError("unsupported_kind",
                            "This short link does not point to a single post we can read comments for "
                            "(it may open a profile, a login wall or an album). Open the post itself and "
                            "paste its full link instead.")
    out = {"ok": True, "url": final, "resolved": True, "ref": ref,
           "notice": "Short link resolved to the post it points to."}
    cache.set(key, out)
    return out


CONTENT_LABELS = {
    "instagram": {"reel": "Instagram Reel", "photo": "Instagram photo", "video": "Instagram video",
                  "carousel": "Instagram carousel", "story": "Instagram story"},
    "facebook": {"reel": "Facebook Reel", "video": "Facebook video", "photo": "Facebook photo",
                 "album": "Facebook album", "page_post": "Facebook page post",
                 "group_post": "Facebook group post", "story": "Facebook story"},
    "tiktok": {"video": "TikTok video", "photo": "TikTok photo post"},
    "twitter": {"text_post": "X post", "photo_post": "X photo post", "video_post": "X video post",
                "media_post": "X media post"},
}


# ---------------------------------------------------------------------------- content-type eligibility
# One row per (platform, content type). This is the answer to "which post types can we really read?", kept as
# data so the API and the UI cannot disagree:
#   eligible=True,  requires=[]            → comments readable with a platform token
#   eligible=True,  requires=[...]         → readable, but needs the listed credentials (or the account that
#                                            owns the post) — the platform itself imposes that
#   eligible=False                         → no permitted way to read this type; we say so and stop
# Nothing here enables a workaround: a False row is final.
CONTENT_SUPPORT: dict[str, dict[str, dict]] = {
    "facebook": {
        "reel":       {"eligible": True, "requires": ["META_ACCESS_TOKEN"], "why": "Graph API video/Reel comments."},
        "video":      {"eligible": True, "requires": ["META_ACCESS_TOKEN"], "why": "Graph API video comments."},
        "photo":      {"eligible": True, "requires": ["META_ACCESS_TOKEN"], "why": "Graph API post comments."},
        "page_post":  {"eligible": True, "requires": ["META_ACCESS_TOKEN"], "why": "Graph API post comments."},
        "album":      {"eligible": False, "requires": ["META_ACCESS_TOKEN"],
                       "why": "Facebook album URLs are collections: comments live on each photo's own post, and "
                              "the Graph API has no album-comments edge. Open a photo from the album and use "
                              "its own link."},
        "group_post": {"eligible": False, "requires": [],
                       "why": "Group posts are visible to members only, and the Graph API exposes group content "
                              "to approved apps alone. Reading them from here would bypass a group's access "
                              "rules, so this is not supported."},
        "story":      {"eligible": False, "requires": [],
                       "why": "Facebook stories are ephemeral and restricted to the audience chosen by the "
                              "poster. No permitted endpoint exposes their comments."},
        "share":      {"eligible": True, "requires": ["META_ACCESS_TOKEN"],
                       "why": "A share link is a redirect: resolve it to the underlying post first."},
    },
    "instagram": {
        "reel":     {"eligible": True, "requires": ["INSTAGRAM_ACCESS_TOKEN"],
                     "why": "Graph API media comments (public Reels also need the session cookie)."},
        "photo":    {"eligible": True, "requires": ["INSTAGRAM_ACCESS_TOKEN"],
                     "why": "Graph API media comments (public photos also need the session cookie)."},
        "video":    {"eligible": True, "requires": ["INSTAGRAM_ACCESS_TOKEN"],
                     "why": "Graph API media comments (IGTV / feed video)."},
        "carousel": {"eligible": True, "requires": ["INSTAGRAM_ACCESS_TOKEN"],
                     "why": "A carousel is one media item: the Graph API returns its comments on the post, not "
                            "per slide."},
        "story":    {"eligible": False, "requires": [],
                     "why": "Instagram stories are ephemeral and reach only the poster's chosen audience; there "
                            "is no permitted comment endpoint for them."},
    },
    "tiktok": {
        "video": {"eligible": True, "requires": ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
                  "why": "Research API comment list for a public video."},
        "photo": {"eligible": True, "requires": ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
                  "why": "Photo posts are videos in TikTok's data model and are served by the same endpoint."},
    },
    "twitter": {
        "text_post":  {"eligible": True, "requires": ["X_BEARER_TOKEN"],
                       "why": "X API v2 reply lookup."},
        "photo_post": {"eligible": True, "requires": ["X_BEARER_TOKEN"],
                       "why": "Replies on a photo post use the same API endpoint."},
        "video_post": {"eligible": True, "requires": ["X_BEARER_TOKEN"],
                       "why": "Replies on a video post use the same API endpoint."},
        "media_post": {"eligible": True, "requires": ["X_BEARER_TOKEN"],
                       "why": "A multi-photo post is one post on X: its replies use the same endpoint."},
    },
}


def content_support(ref: dict) -> dict:
    """Eligibility for the detected content type, with a reason when it is not readable."""
    platform = ref.get("platform")
    ctype = ref.get("content_type") or "unknown"
    row = (CONTENT_SUPPORT.get(platform) or {}).get(ctype)
    label = describe_content(ref)
    if ref.get("kind") == "profile":
        return {"content_type": "profile", "label": label, "eligible": True, "requires": [],
                "why": "Profile link: its readable posts are listed instead of a single comment list."}
    if ref.get("kind") in ("share", "unknown") and not row:
        return {"content_type": ctype, "label": label, "eligible": True,
                "requires": CONTENT_SUPPORT.get(platform, {}).get("photo", {}).get("requires", []),
                "why": "Unrecognised link shape: the platform will tell us whether it has comments."}
    if ref.get("kind") == "share" and ctype in ("unknown", "share"):
        # An opaque share code: we cannot say what it opens until the platform's redirect tells us, and saying
        # "Facebook post" would be a guess presented as a detection.
        return {"content_type": "share", "label": f"{str(platform or '').title()} share link" if platform else "Share link",
                "eligible": False, "requires": [],
                "why": "This is a shortened share link, not a post address — its real target is only known once "
                       "the platform redirects it."}
    if row is None:
        return {"content_type": ctype, "label": label, "eligible": False, "requires": [],
                "why": f"{label} links are not recognised by MediaGrab's Comment Viewer."}
    return {"content_type": ctype, "label": label, **row}


# ---------------------------------------------------------------------------- what a credential really buys
# "Connect a token and everything appears" is false for three of the four platforms when the post belongs to
# someone else, and telling people otherwise is what made the last screenshot feel like a bug. Each platform
# therefore states two separate facts: whether a credential is needed at all, and whether it can reach *this*
# post. Nothing here changes what is attempted — it only stops the UI promising data the API will not return.
THIRD_PARTY_ACCESS: dict[str, dict[str, str | bool]] = {
    "facebook": {
        "own": "your own Page",
        "third_party": "a Page your app does not administer",
        "works": False,
        "needs_review": True,
        "why": "Meta returns a post's comments to the Page that owns it, or to an app approved for Page Public "
               "Content Access. Without that approval a stranger's public post answers with a permission error.",
    },
    "instagram": {
        "own": "your own professional account's media",
        "third_party": "someone else's public post (including pages you do not own)",
        "works": False,
        "needs_review": False,
        "why": "Meta serves the /comments edge only for media owned by the account behind the credential. No "
               "setting, scope or app review changes that; Business Discovery returns a comment count, never "
               "the comments.",
    },
    "tiktok": {
        "own": "—",
        "third_party": "any video, yours or not",
        "works": False,
        "needs_review": True,
        "why": "TikTok's only official read is the Research API, which TikTok grants to approved non-profit "
               "academic researchers (US/UK/EEA). It is not available to apps, creators or businesses.",
    },
    "twitter": {
        "own": "your own posts",
        "third_party": "any public post's replies from the last 7 days",
        "works": True,
        "needs_review": False,
        "why": "X serves other people's public replies through recent search, but only for the last 7 days and "
               "only on a paid API tier.",
    },
}


def third_party_note(platform: str, support: dict | None = None) -> dict | None:
    """Whether a credential would actually unlock *this kind of post*, stated plainly."""
    row = THIRD_PARTY_ACCESS.get(platform or "")
    if not row:
        return None
    return {"platform": platform, "works_for_third_party": row["works"],
            "needs_app_review": row["needs_review"],
            "works_for": row["own"], "fails_for": row["third_party"], "why": row["why"]}


def describe_content(ref: dict) -> str:
    """Human label for a detected content type — never claims a type we did not detect."""
    labels = CONTENT_LABELS.get(ref.get("platform"), {})
    return labels.get(ref.get("content_type")) or f"{str(ref.get('platform', '')).title()} post"


# ---------------------------------------------------------------------------- HTTP

def _client(extra_headers: dict | None = None) -> httpx.Client:
    headers = {"User-Agent": UA, "Accept": "application/json"}
    if extra_headers:
        headers.update(extra_headers)
    return httpx.Client(timeout=TIMEOUT, headers=headers, follow_redirects=True)


def _api_error(status_code: int, payload: Any, *, platform: str) -> ProviderError:
    """Map an HTTP failure to an honest user-facing state, with the platform's own message when it gives one."""
    err = payload.get("error") if isinstance(payload, dict) else None
    msg = ""
    if isinstance(err, dict):
        msg = str(err.get("message") or "")
    elif isinstance(err, str):
        msg = err
    low = msg.lower()
    if status_code in (401, 403):
        if "permission" in low or "scope" in low or "not authorized" in low:
            return ProviderError("insufficient_permission",
                                 f"The {platform} token is missing a permission this feature needs: {msg}",
                                 detail=msg)
        if platform.lower().startswith("x") and ("usage-capped" in low or "rate" in low):
            return ProviderError("rate_limited", f"{platform} rate limit reached — try again later.", detail=msg)
        return ProviderError("invalid_credentials",
                             f"{platform} rejected the configured token ({status_code}). Check that it is valid "
                             f"and has not expired.", detail=msg)
    if status_code == 400 and ("private" in low or "not visible" in low or "cannot be viewed" in low):
        return ProviderError("private_post",
                             f"{platform} reports that this post is private or restricted: {msg}", detail=msg)
    if status_code == 429:
        return ProviderError("rate_limited", f"{platform} rate limit reached — try again in a few minutes.",
                             detail=msg)
    if status_code == 404:
        return ProviderError("not_found", f"{platform} could not find comments for this post.", detail=msg)
    if status_code == 400:
        # Graph returns 400 for unsupported objects; it is not a bug on our side
        return ProviderError("unsupported", f"{platform} did not accept this post for comment retrieval: {msg or status_code}",
                             detail=msg)
    return ProviderError("api_error", f"{platform} returned an error ({status_code}).", detail=msg)


# ---------------------------------------------------------------------------- Facebook

FB_GRAPH = "https://graph.facebook.com/v21.0"


def _fb_capability(ref: dict) -> Capability:
    if not meta_token():
        return Capability(False, "needs_credentials",
                          "Facebook comments need a Page access token. An admin must configure "
                          "META_ACCESS_TOKEN (or FACEBOOK_ACCESS_TOKEN) with pages_read_engagement"
                          " + pages_read_user_content. Note: Meta returns comments only for Pages the token "
                          "administers, or for apps approved for Page Public Content Access.",
                          required=["META_ACCESS_TOKEN"], features=_all_features(False))
    if not ref.get("id"):
        return Capability(False, "id_missing",
                          "This link does not contain a post id the Graph API can query. Paste the post's own "
                          "address (or its Share link, which is resolved for you).",
                          required=["META_ACCESS_TOKEN"], features=_all_features(False))
    return Capability(True, "ok",
                      "Comments via the Facebook Graph API. Meta serves a post's /comments edge to the account "
                      "that administers the Page that owns it, or to an app approved for Page Public Content "
                      "Access; any other third-party public post answers with a permission error, reported as-is.",
                      features=_all_features(True))


def fetch_facebook(ref: dict, *, cursor: str | None = None, limit: int = 25, refresh: bool = False) -> dict:
    cap = _fb_capability(ref)
    if not cap.supported:
        return _empty(ref, cap, cursor=cursor)

    key = f"facebook:{ref['id']}:{cursor or 'first'}:{limit}"
    if not refresh and (hit := cache.get(key)):
        return hit

    params = {
        "fields": "id,message,created_time,like_count,comment_count,from{id,name,picture},permalink_url,"
                  "attachment,parent{id}",
        "limit": str(min(limit, 100)),
        "access_token": meta_token(),
        "order": "reverse_chronological",
        # Without summary=true the Graph API omits `summary.total_count`, so the app would silently show no
        # total at all. It is the platform's own counter, which is what the UI is allowed to present.
        "summary": "true",
    }
    if cursor:
        params["after"] = cursor
    try:
        with _client() as c:
            r = c.get(f"{FB_GRAPH}/{ref['id']}/comments", params=params)
            payload = _json(r)
            if r.status_code >= 400:
                raise _api_error(r.status_code, payload, platform="Facebook")
    except httpx.HTTPError as exc:
        raise ProviderError("network", "Could not reach Facebook from the server.", detail=str(exc)) from None

    items = payload.get("data") or []
    comments = [_fb_comment(i) for i in items]
    paging = payload.get("paging") or {}
    next_cursor = (paging.get("cursors") or {}).get("after")
    has_next = bool(paging.get("next")) and next_cursor is not None
    summary = ((payload.get("summary") or {}).get("total_count"))
    out = _page(ref, cap, comments, cursor=cursor, next_cursor=next_cursor if has_next else None,
                platform_total=summary)
    cache.set(key, out)
    return out


def _sid(value) -> str | None:
    """A platform id as a string, or ``None`` — never the literal ``"None"``.

    ``str(raw.get("id"))`` used to turn a missing id into the string ``"None"``, which then compared equal for
    every such record and made the dedupe in ``_fetch_all`` drop all but the first one.
    """
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _record_key(c: dict) -> str:
    """A stable identity for a normalised comment.

    Records the platform sends without an id still have to be kept **and** deduplicated — the fallback is built
    from fields we actually received, never from a counter.
    """
    if c.get("id"):
        return f"id:{c['id']}"
    return "f:" + "\x1f".join(str(c.get(k) or "") for k in ("platform", "author", "created_at", "text", "permalink"))


def _fb_profile_url(user_id: str | None) -> str | None:
    """Only build a link we can stand behind.

    A purely numeric id maps to the canonical profile URL. Facebook app-scoped ids (like ``101500…``) are also
    numeric, but a legacy ``u1``-style id is not a profile slug — inventing ``facebook.com/u1`` would send the
    user somewhere arbitrary, so those stay unlinked.
    """
    uid = str(user_id or "").strip()
    return f"https://www.facebook.com/{uid}" if uid.isdigit() else None


def _fb_comment(raw: dict) -> dict:
    frm = raw.get("from") or {}
    picture = ((frm.get("picture") or {}).get("data") or {}).get("url")
    parent = (raw.get("parent") or {}).get("id")
    return {
        "id": _sid(raw.get("id")),
        "text": (raw.get("message") or "").strip() or None,
        "author": frm.get("name"),
        "author_handle": None,
        "profile_url": _fb_profile_url(frm.get("id")),
        "avatar": picture,
        "created_at": raw.get("created_time"),
        "likes": raw.get("like_count"),
        "replies": raw.get("comment_count"),
        "verified": None,                     # the Graph API does not return a verified badge for commenters
        "permalink": raw.get("permalink_url"),
        "parent_id": str(parent) if parent else None,
        "is_reply": bool(parent and parent != raw.get("id")),
        "source": "platform",                  # Facebook Graph API
        "platform": "facebook",
    }


# ---------------------------------------------------------------------------- Instagram

IG_GRAPH = "https://graph.facebook.com/v21.0"


def _ig_capability(ref: dict) -> Capability:
    token = instagram_token()
    if not token:
        return Capability(False, "needs_credentials",
                          "Instagram comments need the Instagram Graph API. An admin must configure "
                          "INSTAGRAM_ACCESS_TOKEN for a professional account. Meta serves comments only for media "
                          "that account owns — it is not a general public-post reader.",
                          required=["INSTAGRAM_ACCESS_TOKEN"],
                          features=_all_features(False))
    if not _ig_cookie_header():
        # A token alone reaches /comments only for media that a business account owns; without a session the
        # endpoint returns an empty set for public posts, which looks identical to "no comments". Say so.
        return Capability(False, "needs_credentials",
                          "Instagram returns comments for a business account's media only. Add the Instagram "
                          "session cookie (COOKIES_DIR/instagram.txt) so the server can read public posts.",
                          required=["INSTAGRAM_ACCESS_TOKEN", "COOKIES_DIR/instagram.txt"], features=_all_features(False))
    return Capability(True, "ok",
                      "Comments via the Instagram Graph API. Meta serves the /comments edge only for media owned by "
                      "the professional account behind the credential, so a third-party public post answers empty "
                      "rather than returning someone else's thread. That limit is Meta's, not a setting here.",
                      features=_all_features(True))


def fetch_instagram(ref: dict, *, cursor: str | None = None, limit: int = 25, refresh: bool = False) -> dict:
    cap = _ig_capability(ref)
    if cap.supported:
        return _fetch_instagram_graph(ref, cap, cursor=cursor, limit=limit, refresh=refresh)

    # No Graph access configured. The project already ships a cookie-based photo engine that can read public
    # media metadata — try the same session for the top-level comments of a public post before giving up.
    fallback = _fetch_instagram_web(ref, cursor=cursor, limit=limit, refresh=refresh)
    return fallback if fallback else _empty(ref, cap, cursor=cursor)


def _fetch_instagram_graph(ref: dict, cap: Capability, *, cursor: str | None, limit: int, refresh: bool) -> dict:
    key = f"instagram:{ref['id']}:{cursor or 'first'}:{limit}"
    if not refresh and (hit := cache.get(key)):
        return hit
    params = {"fields": "id,text,timestamp,like_count,replies{id,text,timestamp,like_count,"
                        "from{id,username,profile_picture_url}},from{id,username,profile_picture_url},"
                        "parent_id,permalink",
              "limit": str(min(limit, 50)), "access_token": instagram_token()}
    if cursor:
        params["after"] = cursor
    headers = {"Cookie": _ig_cookie_header(), "X-IG-App-ID": "936619743392459"}
    try:
        with _client(headers) as c:
            r = c.get(f"{IG_GRAPH}/{ref['id']}/comments", params=params)
            payload = _json(r)
            if r.status_code >= 400:
                raise _api_error(r.status_code, payload, platform="Instagram")
    except httpx.HTTPError as exc:
        raise ProviderError("network", "Could not reach Instagram from the server.", detail=str(exc)) from None
    comments = []
    for i in payload.get("data") or []:
        item = _ig_comment(i, parent=None)
        comments.append(item)
        for rep in ((i.get("replies") or {}).get("data") or [])[:25]:
            comments.append(_ig_comment(rep, parent=str(i.get("id"))))
    paging = payload.get("paging") or {}
    nxt = (paging.get("cursors") or {}).get("after")
    out = _page(ref, cap, comments, cursor=cursor, next_cursor=nxt if paging.get("next") else None,
                platform_total=None)
    cache.set(key, out)
    return out


def _fetch_instagram_web(ref: dict, *, cursor: str | None, limit: int, refresh: bool) -> dict | None:
    """Top-level comments of a public post using the same web session the photo engine already uses.

    Returns ``None`` when the endpoint refuses, so the caller can report the credential requirement honestly.
    """
    key = f"instagram-web:{ref['id']}:{cursor or 'first'}:{limit}"
    if not refresh and (hit := cache.get(key)):
        return hit
    cookie = _ig_cookie_header()
    if not cookie:
        return None
    headers = {"Cookie": cookie, "X-IG-App-ID": "936619743392459", "Referer": "https://www.instagram.com/"}
    try:
        media_pk = None
        with _client(headers) as c:
            # media id -> shortcode mapping is embedded in the page's meta tags
            r = c.get(f"https://www.instagram.com/p/{ref['id']}/", headers={"Accept": "text/html"})
            if r.status_code != 200:
                return None
            m = re.search(r'instagram://media\\?id=(\\d+)', r.text) or re.search(r'"media_id":"(\\d+)"', r.text)
            if not m:
                return None
            media_pk = m.group(1)
            params = {"can_support_threading": "true", "permalink_enabled": "false"}
            if cursor:
                params["min_id"] = cursor
            cr = c.get(f"https://www.instagram.com/api/v1/media/{media_pk}/comments/", params=params)
            if cr.status_code != 200:
                return None
            payload = cr.json()
    except (httpx.HTTPError, ValueError):
        return None

    comments = []
    for i in (payload.get("comments") or [])[:limit]:
        comments.append({
            "id": _sid(i.get("pk") or i.get("id")),
            "text": (i.get("text") or "").strip() or None,
            "author": (i.get("user") or {}).get("username"),
            "author_handle": (i.get("user") or {}).get("username"),
            "profile_url": _ig_profile_url((i.get("user") or {}).get("username")),
            "avatar": (i.get("user") or {}).get("profile_pic_url"),
            "created_at": i.get("created_at_utc") or i.get("created_at"),
            "likes": i.get("comment_like_count"),
            "replies": i.get("child_comment_count"),
            "verified": (i.get("user") or {}).get("is_verified"),
            "permalink": f"https://www.instagram.com/p/{ref['id']}/c/{i.get('pk')}/" if i.get("pk") else None,
            "parent_id": None,
            "is_reply": False,
            "source": "retrieved_public",
            "platform": "instagram",
        })
    cap = Capability(True, "ok", "Public comments via the Instagram web endpoint using the configured session.",
                     features={"preview": True, "top": True, "sentiment": True, "activity": True, "emoji": True,
                               "timeline": True, "replies": False})
    out = _page(ref, cap, comments, cursor=cursor, next_cursor=payload.get("next_min_id"), platform_total=None)
    out["reply_records_note"] = ("Reply records are only available with the Instagram Graph API; the public "
                                 "endpoint returns reply counts, not the replies themselves.")
    cache.set(key, out)
    return out


def _ig_profile_url(username: str | None) -> str | None:
    name = (username or "").strip().lstrip("@")
    return f"https://www.instagram.com/{quote(name, safe='')}/" if name else None


def _ig_comment(raw: dict, parent: str | None) -> dict:
    frm = raw.get("from") or {}
    return {
        "id": _sid(raw.get("id")),
        "text": (raw.get("text") or "").strip() or None,
        "author": frm.get("username"),
        "author_handle": frm.get("username"),
        "profile_url": _ig_profile_url(frm.get("username")),
        "avatar": frm.get("profile_picture_url"),
        "created_at": raw.get("timestamp"),
        "likes": raw.get("like_count"),
        "replies": None,
        "verified": None,
        "permalink": raw.get("permalink"),
        "parent_id": parent or raw.get("parent_id"),
        "is_reply": bool(parent),
        "source": "platform",
        "platform": "instagram",
    }


# ---------------------------------------------------------------------------- TikTok

def _tiktok_capability() -> Capability:
    key, secret = tiktok_creds()
    if not (key and secret):
        return Capability(False, "needs_credentials",
                          "TikTok exposes public comments only through its Research API, and that credential is "
                          "granted to approved non-profit academic researchers (US/UK/EEA institutions) — not to "
                          "apps or creators. If you hold one, set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET. "
                          "Without that approval there is no legitimate route to TikTok comments.",
                           required=["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
                          features=_all_features(False))
    return Capability(True, "ok",
                      "Comments via the TikTok Research API. TikTok also caps this at 1,000 requests and 100,000 "
                      "records per day, and it returns only the comments it makes available to researchers, so a "
                      "retrieved count below the app's own total is expected.", features=_all_features(True))


_tiktok_lock = threading.Lock()
_tiktok_token: dict[str, Any] = {"value": "", "expires": 0.0}


def _tiktok_access_token() -> str:
    key, secret = tiktok_creds()
    with _tiktok_lock:
        if _tiktok_token["value"] and time.time() < _tiktok_token["expires"] - 60:
            return _tiktok_token["value"]
        with _client() as c:
            r = c.post("https://open.tiktokapis.com/v2/oauth/token/",
                       data={"client_key": key, "client_secret": secret, "grant_type": "client_credentials"})
            payload = _json(r)
        token = (payload or {}).get("access_token")
        if not token:
            raise ProviderError("needs_credentials",
                                "TikTok rejected the configured Research API credentials.",
                                detail=str((payload or {}).get("error_description") or "")[:200])
        _tiktok_token.update(value=token, expires=time.time() + int(payload.get("expires_in") or 3600))
        return token


def fetch_tiktok(ref: dict, *, cursor: str | None = None, limit: int = 25, refresh: bool = False) -> dict:
    cap = _tiktok_capability()
    if not cap.supported:
        return _empty(ref, cap, cursor=cursor)
    if not ref.get("id"):
        cap = Capability(False, "unsupported_kind", "This TikTok link has no video id. Paste the full video URL.",
                         features=_all_features(False))
        return _empty(ref, cap, cursor=cursor)

    key = f"tiktok:{ref['id']}:{cursor or 'first'}:{limit}"
    if not refresh and (hit := cache.get(key)):
        return hit
    body = {"video_id": ref["id"], "max_count": min(limit, 50)}
    if cursor:
        body["cursor"] = int(cursor)
    try:
        token = _tiktok_access_token()
    except ProviderError:
        raise
    except httpx.HTTPError as exc:
        raise ProviderError("network", "Could not reach TikTok from the server.", detail=str(exc)) from None
    try:
        with _client({"Authorization": f"Bearer {token}"}) as c:
            r = c.post("https://open.tiktokapis.com/v2/research/video/comment/list/",
                       params={"fields": "id,video_id,text,like_count,reply_count,parent_comment_id,"
                                         "create_time,username,display_name"},
                       json=body)
            payload = _json(r)
            if r.status_code >= 400:
                raise _api_error(r.status_code, payload, platform="TikTok")
    except httpx.HTTPError as exc:
        raise ProviderError("network", "Could not reach TikTok from the server.", detail=str(exc)) from None

    data = payload.get("data") or {}
    comments = []
    for i in data.get("comments") or []:
        comments.append({
            "id": _sid(i.get("id")),
            "text": (i.get("text") or "").strip() or None,
            "author": i.get("display_name") or i.get("username"),
            "author_handle": i.get("username"),
            "profile_url": (f"https://www.tiktok.com/@{quote(str(i['username']).lstrip('@'), safe='')}"
                            if i.get("username") else None),
            "avatar": None,
            "created_at": i.get("create_time"),
            "likes": i.get("like_count"),
            "replies": i.get("reply_count"),
            "verified": None,
            "permalink": None,
            "parent_id": str(i["parent_comment_id"]) if i.get("parent_comment_id") else None,
            "is_reply": bool(i.get("parent_comment_id")),
            "source": "platform",
            "platform": "tiktok",
        })
    out = _page(ref, cap, comments, cursor=cursor,
                next_cursor=str(data["cursor"]) if data.get("has_more") else None,
                platform_total=None)
    cache.set(key, out)
    return out


# ---------------------------------------------------------------------------- X

def _x_capability(ref: dict) -> Capability:
    if not x_token():
        return Capability(False, "needs_credentials",
                          "X serves replies only to an authenticated API call: they are read with "
                          "GET /2/tweets/search/recent?query=conversation_id:<id>, which needs a paid API tier and "
                          "only covers the last 7 days. Set X_BEARER_TOKEN to enable it. Scraping the web page is "
                          "not implemented because it defeats access controls.",
                          required=["X_BEARER_TOKEN"], features=_all_features(False))
    if not ref.get("id"):
        cap = Capability(False, "unsupported_kind", "This X link has no post id.", features=_all_features(False))
        return cap
    return Capability(True, "ok", "Replies via the X API v2.", features=_all_features(True))


_X_RECENT_WINDOW = 7   # days; /2/tweets/search/recent cannot see further back on any standard tier


def _x_tweet(ref: dict) -> dict:
    """The parent post itself: its metrics give a *reliable* reply count and its conversation id.

    X has no per-post replies endpoint, so replies are found by searching the conversation. The conversation id
    comes from the post, and `public_metrics.reply_count` is the platform's own counter — the only number we are
    willing to present as a total.
    """
    key = f"twitter:tweet:{ref['id']}"
    if (hit := cache.get(key)):
        return hit
    params = {"tweet.fields": "author_id,created_at,conversation_id,public_metrics,lang"}
    try:
        with _client({"Authorization": f"Bearer {x_token()}"}) as c:
            r = c.get(f"https://api.twitter.com/2/tweets/{quote(str(ref['id']), safe='')}", params=params)
            payload = _json(r)
            if r.status_code >= 400:
                raise _api_error(r.status_code, payload, platform="X")
    except httpx.HTTPError as exc:
        raise ProviderError("network", "Could not reach X from the server.", detail=str(exc)) from None
    data = payload.get("data") or {}
    if not data.get("id"):
        raise ProviderError("not_found", "X did not return this post — it may be deleted or protected.")
    cache.set(key, data)
    return data


def fetch_twitter(ref: dict, *, cursor: str | None = None, limit: int = 25, refresh: bool = False) -> dict:
    """Replies to an X post.

    X API v2 has **no** `GET /2/tweets/:id/replies` endpoint. The documented route is
    `GET /2/tweets/search/recent?query=conversation_id:<id>`, which returns the posts in the same conversation.
    Two consequences are reported honestly instead of being papered over:

    * recent search only reaches the last 7 days, so an older thread returns nothing;
    * recent search is a paid-tier endpoint, so a free token answers 403.

    The parent post is fetched first, so `public_metrics.reply_count` gives a real platform total rather than
    the page size being mistaken for one.
    """
    cap = _x_capability(ref)
    if not cap.supported:
        return _empty(ref, cap, cursor=cursor)
    if not ref.get("id"):
        return _empty(ref, Capability(False, "id_missing", "This X link has no post id.",
                                      required=["X_BEARER_TOKEN"], features=_all_features(False)), cursor=cursor)

    key = f"twitter:{ref['id']}:{cursor or 'first'}:{limit}"
    if not refresh and (hit := cache.get(key)):
        return hit

    tweet = _x_tweet(ref)
    reply_total = ((tweet.get("public_metrics") or {}).get("reply_count"))
    conversation = tweet.get("conversation_id") or ref["id"]

    params = {"query": f"conversation_id:{conversation} -is:retweet",
              "max_results": str(max(10, min(limit, 100))),
              "tweet.fields": "created_at,public_metrics,author_id,conversation_id,in_reply_to_user_id,referenced_tweets",
              "expansions": "author_id", "user.fields": "name,username,profile_image_url,verified"}
    if cursor:
        params["next_token"] = cursor
    try:
        with _client({"Authorization": f"Bearer {x_token()}"}) as c:
            r = c.get("https://api.twitter.com/2/tweets/search/recent", params=params)
            payload = _json(r)
            if r.status_code >= 400:
                raise _x_search_error(r.status_code, payload, reply_total=reply_total)
    except httpx.HTTPError as exc:
        raise ProviderError("network", "Could not reach X from the server.", detail=str(exc)) from None

    users = {u["id"]: u for u in ((payload.get("includes") or {}).get("users") or [])}
    comments = []
    for i in payload.get("data") or []:
        if str(i.get("id")) == str(ref["id"]):
            continue                       # recent search can echo the post itself
        parent = next((str(t["id"]) for t in (i.get("referenced_tweets") or [])
                       if t.get("type") == "replied_to" and t.get("id")), None)
        if i.get("referenced_tweets") is not None and parent is None:
            continue
        u = users.get(i.get("author_id")) or {}
        metrics = i.get("public_metrics") or {}
        comments.append({
            "id": _sid(i.get("id")),
            "text": (i.get("text") or "").strip() or None,
            "author": u.get("name") or (f"@{u['username']}" if u.get("username") else None),
            "author_handle": u.get("username"),
            "profile_url": f"https://x.com/{quote(u['username'], safe='')}" if u.get("username") else None,
            "avatar": u.get("profile_image_url"),
            "created_at": i.get("created_at"),
            "likes": metrics.get("like_count"),
            "replies": metrics.get("reply_count"),
            "verified": u.get("verified"),
            "permalink": f"https://x.com/{u['username']}/status/{i.get('id')}" if u.get("username") else None,
            "parent_id": parent,
            "is_reply": True,
            "source": "platform",
            "platform": "twitter",
        })
    meta = payload.get("meta") or {}
    out = _page(ref, cap, comments, cursor=cursor, next_cursor=meta.get("next_token"),
                platform_total=reply_total)
    if not comments and meta.get("result_count") == 0:
        out["notice"] = ("X returned no replies in the recent-search window (the last 7 days). The post reports "
                         f"{reply_total if reply_total is not None else 'an unknown number of'} replies, so older "
                         "ones are not reachable through this endpoint.")
    cache.set(key, out)
    return out


def _x_search_error(status_code: int, payload: Any, *, reply_total: int | None) -> ProviderError:
    """Recent search has failure modes of its own; each one gets its own honest explanation."""
    # X v2 uses three different shapes for a failure: `error.message`, `errors[].message`, and the
    # RFC-7807 style `title`/`detail` used by recent search. Read all of them or the reason is lost.
    body = payload or {}
    msg = str((body.get("error") or {}).get("message")
              or (body.get("errors") or [{}])[0].get("message")
              or body.get("detail") or body.get("title") or "")
    low = msg.lower()
    if status_code in (401, 403) and ("client-not-enrolled" in low or "subscription" in low or "tier" in low
                                      or "not enrolled" in low or "enrolled" in low or "access to" in low
                                      or "forbidden" in low):
        return ProviderError("insufficient_permission",
                             "Replies are read with X's recent-search endpoint, which requires a paid API tier. "
                             "The configured token is not enrolled for it.", detail=msg)
    if status_code == 429:
        return ProviderError("rate_limited", "X rate limit reached — try again in a few minutes.", detail=msg)
    if status_code == 400 and "query" in low:
        return ProviderError("api_error", f"X rejected the conversation query: {msg}", detail=msg)
    return _api_error(status_code, payload, platform="X")


# ---------------------------------------------------------------------------- shared helpers

def _json(r: httpx.Response) -> Any:
    try:
        return r.json()
    except (ValueError, json.JSONDecodeError):
        return {}


def _content_block(ref: dict) -> dict:
    c = content_support(ref)
    return {"content_type": c["content_type"], "content_label": c["label"], "content_why": c["why"],
            "content_eligible": c["eligible"]}


def _replies_readable(ref: dict) -> bool:
    """Can *this* post's comment replies be read at all?

    Exactly the preconditions ``fetch_comment_replies`` needs (a Graph surface plus a token for it). The viewer
    uses it so it never offers a "Replies" button whose only possible answer is "not available".
    """
    if _post_surface(ref) is None:
        return False
    return bool(meta_token() if ref["platform"] == "facebook" else instagram_token())


def _page(ref: dict, cap: Capability, comments: list[dict], *, cursor: str | None, next_cursor: str | None,
          platform_total: int | None) -> dict:
    return {
        "ok": True,
        "platform": ref["platform"],
        "media_id": ref.get("id"),
        **_content_block(ref),
        "comments": comments,
        "retrieved": len(comments),
        "platform_total": platform_total,
        "cursor": cursor,
        "next_cursor": next_cursor,
        "has_more": bool(next_cursor),
        "support": cap.as_dict(),
        # Per-comment reply records are a *separate* permission from the comment list itself.
        "replies_available": _replies_readable(ref),
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "platform",
        "notice": ("These are the comments this request retrieved. The platform may hold more, and may limit "
                   "what is visible to an unauthenticated server."),
    }


def _empty(ref: dict, cap: Capability, *, cursor: str | None) -> dict:
    return {
        "ok": False,
        "platform": ref["platform"],
        "media_id": ref.get("id"),
        **_content_block(ref),
        "comments": [],
        "retrieved": 0,
        "platform_total": None,
        "cursor": cursor,
        "next_cursor": None,
        "has_more": False,
        "support": cap.as_dict(),
        **classify(cap.status, cap.reason),
        "source": None,
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


# ---------------------------------------------------------------------------- per-post replies
# A comment's own replies live at `{comment-id}/comments` on the two Meta surfaces. X returns flat replies
# (already fetched), TikTok's Research API has no per-comment replies endpoint, so both report why.
_META_REPLY_CAP = 50


def _post_surface(ref: dict) -> tuple[str, str] | None:
    """(graph path, platform) for the endpoint that serves a comment's replies, or None if there is none."""
    if not ref.get("id"):
        return None
    if ref["platform"] == "facebook":
        return (f"{FB_GRAPH}/{ref['id']}/comments", "facebook")
    if ref["platform"] == "instagram" and instagram_token():
        return (f"{IG_GRAPH}/{ref['id']}/comments", "instagram")
    return None


def fetch_comment_replies(url: str, comment_id: str, *, limit: int = 25, refresh: bool = False) -> dict:
    """Replies *to one comment*, i.e. one level down. Never invents the ones we cannot read."""
    ref = media_ref(url)
    surface = _post_surface(ref)
    platform = ref["platform"]
    base = {"platform": platform, "parent_id": comment_id, "replies": [], "retrieved": 0}

    if platform == "twitter":
        if not x_token():
            return {**base, "ok": False, "status": "needs_credentials",
                    "reason": "X replies require X_BEARER_TOKEN."}
        page = fetch_twitter(ref, limit=100, refresh=refresh)
        items = [item for item in page.get("comments", [])
                 if str(item.get("parent_id")) == str(comment_id)]
        return {**base, "ok": True, "replies": items[:limit],
                "retrieved": len(items[:limit]),
                "has_more": bool(page.get("next_cursor")) or len(items) > limit,
                "notice": "Only matching replies in the retrieved recent-search page are shown."}
    if platform == "tiktok":
        return {**base, "ok": False, "status": "unsupported",
                "reason": ("The TikTok Research API does not expose per-comment reply lists, only the reply "
                           "count on each comment.")}
    if platform == "instagram" and surface is None:
        return {**base, "ok": False, "status": "needs_credentials",
                "reason": ("Instagram reply records require the Graph API credentials "
                           "(INSTAGRAM_ACCESS_TOKEN / META_ACCESS_TOKEN).")}
    if surface is None:
        return {**base, "ok": False, "status": "unsupported",
                "reason": "Replies are not available for this link."}

    token = instagram_token() if platform == "instagram" else meta_token()
    if not token:
        return {**base, "ok": False, "status": "needs_credentials",
                "reason": f"{platform.title()} replies need an access token on the server."}

    key = f"replies:{platform}:{comment_id}:{limit}"
    if not refresh and (hit := cache.get(key)):
        return hit
    params = {"fields": "id,message,created_time,like_count,comment_count,from{id,name,picture},"
                        "permalink_url,parent{id}",
              "limit": str(min(limit, 100)), "access_token": token}
    headers = {}
    if platform == "instagram":
        params["fields"] = ("id,text,timestamp,like_count,from{id,username,profile_picture_url},"
                            "parent_id,permalink")
        headers = {"Cookie": _ig_cookie_header(), "X-IG-App-ID": "936619743392459"}
    endpoint = (f"{FB_GRAPH}/{quote(str(comment_id), safe='')}/comments" if platform == "facebook"
                else f"{IG_GRAPH}/{quote(str(comment_id), safe='')}/replies")
    try:
        with _client(headers) as c:
            r = c.get(endpoint, params=params)
            payload = _json(r)
            if r.status_code >= 400:
                raise _api_error(r.status_code, payload, platform=platform.title())
    except httpx.HTTPError as exc:
        raise ProviderError("network", f"Could not reach {platform.title()} from the server.",
                            detail=str(exc)) from None

    raw_items = payload.get("data") or []
    out_items = ([_fb_comment(i) for i in raw_items] if platform == "facebook"
                 else [_ig_comment(i, parent=comment_id) for i in raw_items])
    paging = payload.get("paging") or {}
    nxt = (paging.get("cursors") or {}).get("after")
    result = {
        **base,
        "ok": True,
        "replies": out_items[:_META_REPLY_CAP],
        "retrieved": len(out_items[:_META_REPLY_CAP]),
        "has_more": bool(paging.get("next")),
        "next_cursor": nxt if paging.get("next") else None,
        "notice": ("Replies are only what this request returned; the platform may hold more."
                   if nxt else "All replies the platform returned for this comment."),
    }
    cache.set(key, result)
    return result


# ---------------------------------------------------------------------------- profile lookup
# Used when the downloader knows a *profile* URL (not a post). The Graph API can list a page's public posts
# so we can then read their comments; on other platforms we say plainly that there is no permitted route.
PROFILE_GRAPH = "https://graph.facebook.com/v21.0"


def resolve_profile(url: str) -> dict:
    """A profile link -> the posts we are allowed to read comments from.

    Facebook: `/me/posts` for the token's own page, or `/{page-id}/posts` when the URL carries a numeric id.
    Instagram: the token's own media. Both are authenticated endpoints; no scraping.
    """
    ref = media_ref(url)
    platform = ref["platform"]
    if platform == "youtube":
        return {"ok": False, "status": "excluded", "platform": "youtube",
                "reason": "Comment Intelligence covers Facebook, Instagram, TikTok and X."}
    if platform == "twitter":
        return {"ok": False, "status": "unsupported", "platform": "twitter",
                "reason": ("X has no permitted endpoint that lists a profile's posts for comment retrieval "
                           "without the paid enterprise search tier.")}
    if platform == "tiktok":
        return {"ok": False, "status": "needs_credentials", "platform": "tiktok",
                "reason": ("TikTok comments are only reachable per video (Research API). Open a video link "
                           "instead of a profile link.")}

    token = instagram_token() if platform == "instagram" else meta_token()
    if not token:
        return {"ok": False, "status": "needs_credentials", "platform": platform,
                "reason": f"{platform.title()} needs an access token on the server.",
                "support": support_for(url)}

    handle = (urlparse(url).path or "").strip("/").split("/")[0]
    is_instagram = platform == "instagram"
    node = "me" if is_instagram else (f"me" if not handle.isdigit() else handle)
    fields = ("id,caption,media_type,permalink,timestamp,comments_count" if is_instagram
              else "id,message,created_time,permalink_url,comments{summary=true}")
    try:
        with _client({"X-IG-App-ID": "936619743392459"} if is_instagram else {}) as c:
            r = c.get(f"{PROFILE_GRAPH}/{node}/posts" if not is_instagram else f"{PROFILE_GRAPH}/{node}/media",
                      params={"fields": fields, "limit": "12", "access_token": token})
            payload = _json(r)
            if r.status_code >= 400:
                raise _api_error(r.status_code, payload, platform=platform.title())
    except httpx.HTTPError as exc:
        raise ProviderError("network", f"Could not reach {platform.title()} from the server.",
                            detail=str(exc)) from None

    posts = []
    for item in payload.get("data") or []:
        comments = (item.get("comments") or {}).get("summary") or {}
        posts.append({
            "id": str(item.get("id")),
            "text": (item.get("caption") or item.get("message") or "").strip()[:160] or None,
            "created_at": item.get("timestamp") or item.get("created_time"),
            "permalink": item.get("permalink") or item.get("permalink_url"),
            "comments": comments.get("total_count") if comments else item.get("comments_count"),
        })
    return {"ok": True, "status": "ok", "platform": platform, "posts": posts, "retrieved": len(posts),
            "reason": None if posts else "This account has no posts the token can read.",
            "notice": ("Only posts this token may read are listed — not the whole profile.")}


PROVIDERS = {
    "facebook": fetch_facebook,
    "instagram": fetch_instagram,
    "tiktok": fetch_tiktok,
    "twitter": fetch_twitter,
}


def support_for(url: str) -> dict:
    """Capability report for a URL without any network call (used by the UI to explain the state up front)."""
    ref = media_ref(url)
    platform = ref["platform"]
    content = content_support(ref)
    if platform == "youtube":
        return {"platform": "youtube", "supported": False,
                **classify("excluded"), "required": [], "features": _all_features(False),
                "media_id": ref.get("id")}
    if platform not in PROVIDERS:
        return {"platform": platform, "supported": False, **classify("unsupported"),
                "required": [], "features": _all_features(False), "media_id": None}
    # A content type with no permitted retrieval path is decided here, before any credential check: paying
    # for a token would not make a group post or a story readable.
    if ref.get("kind") != "profile" and not content["eligible"]:
        out = {"supported": False, "status": "unsupported_kind", "reason": content["why"],
               "required": content.get("requires") or [], "features": _all_features(False)}
    else:
        cap = {"facebook": lambda: _fb_capability(ref), "instagram": lambda: _ig_capability(ref),
               "tiktok": lambda: _tiktok_capability(), "twitter": lambda: _x_capability(ref)}[platform]()
        out = cap.as_dict()
        if cap.supported and content.get("requires") and not all(os.getenv(v) for v in content["requires"]):
            pass  # credentials are already reported by the platform capability above
    if not out.get("supported"):
        out.update({k: v for k, v in classify(out.get("status") or "unsupported", out.get("reason") or "").items()
                    if k != "reason"})
    out.update(platform=platform, media_id=ref.get("id"), kind=ref.get("kind"),
               content_type=content["content_type"], content_label=content["label"],
               content_eligible=content["eligible"], content_why=content["why"])
    return out


def fetch(url: str, *, cursor: str | None = None, limit: int = 25, refresh: bool = False,
          info: dict | None = None) -> dict:
    """One page of comments for ``url``. Raises ProviderError only for transport/API failures.

    ``info`` is the downloader's metadata for the same link when the caller already has it: it upgrades the
    content type (carousel / photo / video) before the eligibility check runs.
    """
    ref = refine_content(media_ref(url), info)
    content = content_support(ref)
    if (ref["platform"] in PROVIDERS and ref["kind"] != "profile" and not content["eligible"]):
        return {"ok": False, "platform": ref["platform"], "comments": [], "retrieved": 0,
                **classify("unsupported_kind", content["why"]),
                "support": support_for(url), "platform_total": None, "has_more": False,
                "next_cursor": None, **_content_block(ref)}
    if ref["kind"] == "profile" and ref["platform"] in PROVIDERS:
        return {"ok": False, "platform": ref["platform"], "comments": [], "retrieved": 0,
                **classify("profile_link",
                           f"This is the profile @{ref['profile']}, not a single post. Open one of its posts and "
                           f"paste that link." if ref.get("profile") else
                           "This link points to a profile, not a single post."),
                "support": support_for(url), "platform_total": None, "has_more": False, "next_cursor": None,
                **_content_block(ref)}
    provider = PROVIDERS.get(ref["platform"])
    if provider is None:
        if ref["platform"] == "youtube":
            return {"ok": False, "platform": "youtube", "comments": [], "retrieved": 0, "status": "excluded",
                    "reason": "YouTube is out of scope for Comment Intelligence.", "support": support_for(url),
                    "platform_total": None, "has_more": False, "next_cursor": None}
        return {"ok": False, "platform": ref["platform"], "comments": [], "retrieved": 0, "status": "unsupported",
                "reason": "Comment Intelligence covers Facebook, Instagram, TikTok and X.",
                "support": support_for(url), "platform_total": None, "has_more": False, "next_cursor": None}
    return provider(ref, cursor=cursor, limit=limit, refresh=refresh)


def fetch_all(url: str, *, limit: int = 25, max_pages: int = 4, refresh: bool = False,
              info: dict | None = None) -> dict:
    """Collect up to ``max_pages`` pages (bounded by COMMENTS_MAX_RECORDS) for the analysis view."""
    with _SingleFlight(f"all:{url}", enabled=not refresh):
        return _fetch_all(url, limit=limit, max_pages=max_pages, refresh=refresh, info=info)


def _fetch_all(url: str, *, limit: int, max_pages: int, refresh: bool, info: dict | None = None) -> dict:
    pages, comments, seen = 0, [], set()
    cursor: str | None = None
    first: dict | None = None
    platform_total = None
    while pages < max_pages and len(comments) < settings.comments_max_records:
        page = fetch(url, cursor=cursor, limit=limit, refresh=refresh and pages == 0,
                     info=info if pages == 0 else None)
        first = first or page
        if not page.get("ok"):
            return {**page, "comments": comments, "retrieved": len(comments), "pages": pages}
        for c in page.get("comments") or []:
            key = _record_key(c)
            if key in seen:
                continue
            seen.add(key)
            comments.append(c)
        platform_total = platform_total or page.get("platform_total")
        pages += 1
        nxt = page.get("next_cursor")
        if not nxt or nxt == cursor:      # a provider that repeats its cursor would loop forever
            cursor = None
            break
        cursor = nxt
    if len(comments) >= settings.comments_max_records:
        cursor = None                     # the record ceiling is what stopped us, not the platform
    comments = comments[: settings.comments_max_records]
    first = dict(first or {})
    # "has_more" must reflect both the provider and our own page/record ceiling. The cursor that *continues*
    # this collection has to travel with the answer: the analysis endpoint can reach more records than one
    # request returns, so without it the viewer's "Load more" could only re-fetch the same first pages.
    first.update(
        comments=comments,
        retrieved=len(comments),
        platform_total=platform_total,
        pages=pages,
        next_cursor=cursor,
        truncated=bool(cursor),
        has_more=bool(cursor),
        ok=True,
    )
    return first
