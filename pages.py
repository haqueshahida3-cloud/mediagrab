"""Server-rendered pages (Jinja2): home app shell, Media Tools, content/legal pages, admin shell, SEO files."""
from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timezone
from urllib.parse import parse_qs, quote, urlsplit

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, FileResponse, HTMLResponse, RedirectResponse, Response
from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup

from .config import settings

router = APIRouter(include_in_schema=False)
env = Environment(
    loader=FileSystemLoader(str(settings.templates_dir)),
    autoescape=select_autoescape(["html", "xml"]),
    trim_blocks=True,
    lstrip_blocks=True,
)
STATIC = settings.static_dir


def ldjson(obj) -> Markup:
    """JSON for <script type="application/ld+json"> — escaped so it can never close the script tag."""
    text = json.dumps(obj, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    return Markup(text)


def faq_jsonld(faqs) -> Markup:
    return ldjson({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faqs]})


env.globals.update(ldjson=ldjson, faq_jsonld=faq_jsonld)
BUILD_DATE = datetime.now(timezone.utc).strftime("%Y-%m-%d")

# page key → (path, {lang: (title, description)}, sitemap priority)
PAGES: dict[str, dict] = {
    "home": {"path": "/app", "prio": "0.9", "meta": {
        "en": ("MediaGrab — Download Videos, Photos & MP3 from YouTube, Facebook, Instagram, X & TikTok",
               "Free online downloader for YouTube, Facebook, Instagram, X (Twitter) and TikTok. Save videos in "
               "genuine HD, 4K and 8K, download photos, carousels and albums, or convert to MP3 — no signup."),
        "bn": ("MediaGrab — YouTube, Facebook, Instagram, X ও TikTok থেকে ভিডিও, ছবি ও MP3 ডাউনলোড",
               "ফ্রি অনলাইন ডাউনলোডার — আসল HD, 4K ও 8K ভিডিও, ছবি, ক্যারোসেল ও অ্যালবাম ডাউনলোড করুন বা MP3-তে "
               "রূপান্তর করুন। কোনো সাইন-আপ লাগে না।")}},
    "tools": {"path": "/tools", "prio": "0.9", "meta": {
        "en": ("Media Tools — Video to MP3, Image Converter, Metadata Viewer | MediaGrab",
               "Convert video to MP3, WAV or M4A, convert JPG, PNG and WebP images, grab video frames and inspect "
               "video, audio and image metadata. Images never leave your device."),
        "bn": ("মিডিয়া টুলস — ভিডিও থেকে MP3, ইমেজ কনভার্টার, মেটাডেটা | MediaGrab",
               "ভিডিও থেকে MP3/WAV/M4A, JPG-PNG-WebP ছবি রূপান্তর, ভিডিও থেকে ছবি এবং মেটাডেটা দেখুন।")}},
    "platforms": {"path": "/platforms", "prio": "0.8", "meta": {
        "en": ("Supported Platforms — YouTube, Facebook, Instagram, X, TikTok & 1000+ sites | MediaGrab",
               "What you can download from each platform: videos up to 8K, Shorts, Reels, photo posts, "
               "carousels, albums, TikTok photo mode, playlists and more."),
        "bn": ("সমর্থিত প্ল্যাটফর্ম | MediaGrab", "কোন প্ল্যাটফর্ম থেকে কী ডাউনলোড করা যায় — ভিডিও, শর্টস, রিলস, ছবি, "
               "ক্যারোসেল, অ্যালবাম ও আরও অনেক কিছু।")}},
    "how-to-use": {"path": "/how-to-use", "prio": "0.8", "meta": {
        "en": ("How to Use MediaGrab — Download Videos & Photos in 3 Steps",
               "Step-by-step guide: copy a link, paste it into MediaGrab and choose a genuine quality, MP3 or photos."),
        "bn": ("কীভাবে ব্যবহার করবেন | MediaGrab", "৩ ধাপে ভিডিও ও ছবি ডাউনলোড করার সহজ গাইড।")}},
    "faq": {"path": "/faq", "prio": "0.7", "meta": {
        "en": ("FAQ — MediaGrab Video & Photo Downloader", "Answers about quality, 4K/8K, photos, MP3, privacy, "
               "limits and errors."),
        "bn": ("সাধারণ প্রশ্ন (FAQ) | MediaGrab", "কোয়ালিটি, 4K/8K, ছবি, MP3, প্রাইভেসি ও সমস্যা সমাধান নিয়ে প্রশ্নোত্তর।")}},
    "about": {"path": "/about", "prio": "0.6", "meta": {
        "en": ("About MediaGrab", "Why MediaGrab exists, how it works and what we stand for."),
        "bn": ("MediaGrab সম্পর্কে", "MediaGrab কেন, কীভাবে কাজ করে এবং আমাদের নীতি।")}},
    "feedback": {"path": "/feedback", "prio": "0.5", "meta": {
        "en": ("Feedback & Bug Report — MediaGrab", "Report a problem, a missing quality or an idea. No account needed."),
        "bn": ("মতামত ও বাগ রিপোর্ট — MediaGrab", "সমস্যা, অনুপস্থিত কোয়ালিটি বা আইডিয়া জানান। অ্যাকাউন্ট লাগে না।")}},
    "contact": {"path": "/contact", "prio": "0.5", "meta": {
        "en": ("Contact — MediaGrab", "Get in touch about support, feedback or copyright requests."),
        "bn": ("যোগাযোগ — MediaGrab", "সাপোর্ট, মতামত বা কপিরাইট অনুরোধের জন্য যোগাযোগ করুন।")}},
    "transparency": {"path": "/transparency", "prio": "0.5", "meta": {
        "en": ("Public Transparency Report — MediaGrab", "Quarterly uptime reporting, copyright request statistics, reporting methodology and privacy commitments."),
        "bn": ("পাবলিক ট্রান্সপারেন্সি রিপোর্ট — MediaGrab", "ত্রৈমাসিক আপটাইম, কপিরাইট অনুরোধের পরিসংখ্যান ও গোপনীয়তার অঙ্গীকার।")}},
    "privacy": {"path": "/privacy", "prio": "0.4", "meta": {
        "en": ("Privacy Policy — MediaGrab", "What MediaGrab stores (almost nothing), for how long, and why."),
        "bn": ("প্রাইভেসি পলিসি — MediaGrab", "MediaGrab কী সংরক্ষণ করে (প্রায় কিছুই না), কতক্ষণ ও কেন।")}},
    "terms": {"path": "/terms", "prio": "0.4", "meta": {
        "en": ("Terms of Service — MediaGrab", "The rules for using MediaGrab."),
        "bn": ("ব্যবহারের শর্তাবলি — MediaGrab", "MediaGrab ব্যবহারের নিয়ম।")}},
    "dmca": {"path": "/dmca", "prio": "0.4", "meta": {
        "en": ("DMCA & Copyright Policy — MediaGrab", "How to report copyright concerns and how MediaGrab handles them."),
        "bn": ("DMCA ও কপিরাইট নীতি — MediaGrab", "কপিরাইট সংক্রান্ত অভিযোগ কীভাবে জানাবেন।")}},
    "extension": {"path": "/extension", "prio": "0.5", "meta": {
        "en": ("Browser Extension — send a page to MediaGrab in one click",
               "Chrome and Firefox extension: send the video, photo or post you are looking at straight to "
               "MediaGrab. Load it yourself in four steps; no account, no tracking."),
        "bn": ("ব্রাউজার এক্সটেনশন — এক ক্লিকে MediaGrab-এ পাঠান",
               "Chrome ও Firefox এক্সটেনশন — যে ভিডিও বা পোস্ট দেখছেন সেটি সরাসরি MediaGrab-এ পাঠান। চার ধাপে "
               "নিজেই লোড করুন; কোনো অ্যাকাউন্ট বা ট্র্যাকিং নেই।")}},
    "api-docs": {"path": "/api-docs", "prio": "0.5", "meta": {
        "en": ("API Documentation — MediaGrab", "REST API for media detection, downloads, jobs, photos and tools."),
        "bn": ("API ডকুমেন্টেশন — MediaGrab", "মিডিয়া ডিটেকশন, ডাউনলোড, জব, ছবি ও টুলসের REST API।")}},
}

CHROME = {
    "en": {"nav_home": "Downloader", "nav_tools": "Media Tools", "nav_platforms": "Platforms",
           "nav_how": "How to use", "nav_faq": "FAQ", "nav_ext": "Browser ext.", "nav_more": "More", "about": "About us",
           "contact": "Contact",
           "privacy": "Privacy Policy", "terms": "Terms of Service", "dmca": "DMCA / Copyright",
           "api": "API Documentation", "comments": "Comment Intelligence", "rights": "All rights reserved.", "product": "Product", "company": "Company",
           "legal": "Legal", "skip": "Skip to content", "menu": "Menu", "theme": "Theme", "lang": "বাংলা",
           "disclaimer": "MediaGrab is a tool for saving content you own or have permission to use. Respect "
                         "copyright and each platform's terms. Files are deleted from our server automatically.",
           "home_cta": "Open the downloader", "updated": "Last updated", "not_found": "Page not found",
           "not_found_text": "The page you're looking for doesn't exist or has moved.", "back_home": "Back to home"},
    "bn": {"nav_home": "ডাউনলোডার", "nav_tools": "মিডিয়া টুলস", "nav_platforms": "প্ল্যাটফর্ম",
           "nav_how": "ব্যবহারবিধি", "nav_faq": "প্রশ্নোত্তর", "nav_ext": "ব্রাউজার এক্সটেনশন", "nav_more": "আরও",
           "about": "আমাদের সম্পর্কে",
           "contact": "যোগাযোগ", "privacy": "প্রাইভেসি পলিসি", "terms": "ব্যবহারের শর্তাবলি",
           "dmca": "DMCA / কপিরাইট", "api": "API ডকুমেন্টেশন", "comments": "কমেন্ট ইন্টেলিজেন্স", "rights": "সর্বস্বত্ব সংরক্ষিত।",
           "product": "প্রোডাক্ট", "company": "প্রতিষ্ঠান", "legal": "আইনি", "skip": "মূল কনটেন্টে যান",
           "menu": "মেনু", "theme": "থিম", "lang": "English",
           "disclaimer": "MediaGrab শুধুমাত্র আপনার নিজের বা অনুমতিপ্রাপ্ত কনটেন্ট সংরক্ষণের জন্য। কপিরাইট ও "
                         "প্ল্যাটফর্মের নিয়ম মেনে চলুন। ফাইলগুলো আমাদের সার্ভার থেকে স্বয়ংক্রিয়ভাবে মুছে যায়।",
           "home_cta": "ডাউনলোডার খুলুন", "updated": "সর্বশেষ হালনাগাদ", "not_found": "পেজটি পাওয়া যায়নি",
           "not_found_text": "আপনি যে পেজটি খুঁজছেন সেটি নেই বা সরানো হয়েছে।", "back_home": "হোমে ফিরে যান"},
}


def base_url(request: Request) -> str:
    if settings.public_base_url:
        return settings.public_base_url
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip() if settings.trust_proxy else ""
    host = request.headers.get("x-forwarded-host") if settings.trust_proxy else None
    host = host or request.headers.get("host") or request.url.netloc
    return f"{proto or request.url.scheme}://{host}"


# Languages with server-rendered copy. Mirrors i18n-langs.js CORE_LANGS: `en` and `bn` have translated
# templates; the other six translate the client-rendered interface (pickers, queue, quality list) and fall
# back to English for the long-form page copy, which is exactly what the picker says they do.
LANGS = ("en", "bn", "hi", "ar", "es", "fr", "id", "pt-BR")
RTL_LANGS = {"ar", "ur", "fa", "he"}


def lang_of(request: Request) -> str:
    q = request.query_params.get("lang")
    if q in LANGS:
        return q
    c = request.cookies.get("mg_lang")
    if c in LANGS:
        return c
    # No explicit choice: only Bengali has translated templates, so don't guess a language we cannot render.
    return "bn" if request.headers.get("accept-language", "").lower().startswith("bn") else "en"


OTHER_META = {
    "account": {"meta": {"en": ("Account preview · MediaGrab", "Sign-in and registration UI preview; authentication is not connected."), "bn": ("অ্যাকাউন্ট প্রিভিউ · MediaGrab", "সাইন ইন ও রেজিস্ট্রেশন UI প্রিভিউ; অথেন্টিকেশন যুক্ত নয়।")}},
    "404": {"path": "/404", "meta": {"en": ("Page not found — MediaGrab", "This page doesn't exist."),
                                     "bn": ("পেজটি পাওয়া যায়নি — MediaGrab", "এই পেজটি নেই।")}},
    "offline": {"path": "/offline", "meta": {"en": ("Offline — MediaGrab", "You're offline."), "bn": ("অফলাইন — MediaGrab", "আপনি অফলাইনে আছেন।")}},
    "admin": {"path": "/admin", "meta": {"en": ("Admin dashboard — MediaGrab", "System monitoring."),
                                         "bn": ("অ্যাডমিন ড্যাশবোর্ড — MediaGrab", "সিস্টেম মনিটরিং।")}},
}


# ---------------------------------------------------------------------------- tutorial content
# "How to Download — Video Tutorials" is driven entirely by content/tutorials.json, so a video can be
# added or replaced — and its copy translated — without touching a template or any Python code.
# Every text field may be a plain string or a {"en": "…", "bn": "…"} map; English is the fallback.
TUTORIAL_VIDEO_BASE = "/static/video/tutorials/"
TUTORIAL_POSTER_BASE = "/static/img/tutorials/"
TUTORIAL_PLATFORMS = {"youtube", "facebook", "instagram", "twitter", "tiktok", "vimeo",
                      "dailymotion", "soundcloud", "pinterest", "threads", "twitch", "linkedin",
                      "snapchat", "bilibili", "other"}
# Shell/no-content pages where a "watch the tutorial" section would only get in the way.
TUTORIALS_HIDDEN_PAGES = {"admin", "offline", "404", "reels", "account"}
_REMOTE = ("http://", "https://", "//")
TUTORIAL_VIDEO_EXTENSIONS = (".mp4", ".webm", ".ogv", ".ogg", ".m4v", ".mov")
TUTORIAL_YOUTUBE_HOSTS = {
    "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
    "youtube-nocookie.com", "www.youtube-nocookie.com", "youtu.be", "www.youtu.be",
}
TUTORIAL_DRIVE_HOSTS = {"drive.google.com", "docs.google.com"}
YOUTUBE_EMBED = "https://www.youtube-nocookie.com/embed/{video_id}?rel=0&modestbranding=1&playsinline=1&autoplay=1"
YOUTUBE_WATCH = "https://www.youtube.com/watch?v={video_id}"
DRIVE_EMBED = "https://drive.google.com/file/d/{file_id}/preview"


def _txt(value, lang: str) -> str:
    """A localized string from a plain string or a {lang: text} map (English is the fallback)."""
    if isinstance(value, dict):
        for code in (lang, "en", *value.keys()):
            text = value.get(code)
            if text:
                return str(text)
        return ""
    return "" if value is None else str(value)


def _asset_url(value, base: str) -> str:
    """Absolute paths and URLs pass through; a bare filename resolves inside the tutorial asset folder."""
    url = str(value or "").strip()
    if not url:
        return ""
    if url.startswith(("/", *_REMOTE)):
        return url
    return base + quote(url.lstrip("./"))


def _youtube_video_id(url: str) -> str:
    """The 11-character video id from any common YouTube link (watch, youtu.be, shorts, embed, live)."""
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
    except ValueError:  # a malformed URL must never break a page render
        return ""
    if host not in TUTORIAL_YOUTUBE_HOSTS:
        return ""
    if host in ("youtu.be", "www.youtu.be"):
        candidate = parts.path.strip("/").split("/")[0]
    elif parts.path.rstrip("/") in ("/watch", "/watch_popup"):
        candidate = (parse_qs(parts.query).get("v") or [""])[0]
    else:
        match = re.match(r"^/(?:embed|shorts|live|v)/([^/?#]+)", parts.path)
        candidate = match.group(1) if match else ""
    return candidate if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate or "") else ""


def _drive_file_id(url: str) -> str:
    """The file id from a Drive/Docs share link (/file/d/<id>/view, /open?id=<id>)."""
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
    except ValueError:
        return ""
    if host not in TUTORIAL_DRIVE_HOSTS:
        return ""
    match = re.search(r"/file/d/([A-Za-z0-9_-]{10,})", parts.path)
    if match:
        return match.group(1)
    if parts.path.rstrip("/") in ("/open", "/uc", "/preview"):
        candidate = (parse_qs(parts.query).get("id") or [""])[0]
        return candidate if re.fullmatch(r"[A-Za-z0-9_-]{10,}", candidate or "") else ""
    return ""


def _video_source(url: str) -> dict:
    """Decide how a configured video can be played.

    kind: "" (nothing configured) | "file" | "youtube" | "drive" | "unsupported".
    src is the URL for the native <video>; embed is the URL for the <iframe>. Anything we cannot
    play inline keeps its link so the player can offer “Open in a new tab” instead of failing silently.
    """
    link = str(url or "").strip()
    if not link:
        return {"kind": "", "src": "", "embed": "", "link": ""}
    if link.startswith("//"):
        link = "https:" + link
    if link.startswith(("http://", "https://")):
        video_id = _youtube_video_id(link)
        if video_id:
            return {"kind": "youtube", "src": "", "embed": YOUTUBE_EMBED.format(video_id=video_id),
                    "link": YOUTUBE_WATCH.format(video_id=video_id)}
        file_id = _drive_file_id(link)
        if file_id:
            return {"kind": "drive", "src": "", "embed": DRIVE_EMBED.format(file_id=file_id), "link": link}
        try:
            parts = urlsplit(link)
            path = parts.path.lower()
            query = parse_qs(parts.query)
        except ValueError:
            return {"kind": "unsupported", "src": "", "embed": "", "link": link}
        direct = path.endswith(TUTORIAL_VIDEO_EXTENSIONS) or (query.get("format") or [""])[0].lower() in {
            "mp4", "webm", "ogg", "ogv", "m4v", "mov"}
        if direct:
            return {"kind": "file", "src": link, "embed": "", "link": link}
        return {"kind": "unsupported", "src": "", "embed": "", "link": link}
    # A bare filename or a root-relative path is served by MediaGrab itself.
    return {"kind": "file", "src": link, "embed": "", "link": link}


def _tutorial_card(item, lang: str, *, default_platform: str = "other"):
    """Validate/localize one card (or the optional featured intro) from the JSON."""
    if not isinstance(item, dict):
        return None
    platform = str(item.get("platform") or default_platform).strip().lower()
    title = _txt(item.get("title"), lang)
    if platform not in TUTORIAL_PLATFORMS or not title:
        return None
    video = _asset_url(item.get("video"), TUTORIAL_VIDEO_BASE)
    source = _video_source(video)
    cid = re.sub(r"[^a-z0-9-]+", "-", str(item.get("id") or platform).strip().lower()).strip("-")
    return {
        "id": cid or platform,
        "platform": platform,
        "name": _txt(item.get("name"), lang) or platform.title(),
        "title": title,
        "description": _txt(item.get("description"), lang),
        "poster": _asset_url(item.get("poster"), TUTORIAL_POSTER_BASE),
        "poster_alt": _txt(item.get("poster_alt"), lang) or title,
        "video": video,
        "src": source["src"],
        "embed": source["embed"],
        "link": source["link"],
        "kind": source["kind"],
        "duration": str(item.get("duration") or "").strip()[:12],
    }


def _youtube_override(item, url: str):
    """Point an existing YouTube card at an env-provided video. Everything else passes through untouched."""
    if isinstance(item, dict) and str(item.get("platform") or "").strip().lower() == "youtube":
        return {**item, "video": url}
    return item


def _tutorial_data(lang: str) -> dict:
    """Load, validate and localize the tutorial config. A missing or broken file just hides the section."""
    try:
        raw = json.loads(settings.tutorials_file.read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeError):
        return {"enabled": False, "cards": []}
    if not isinstance(raw, dict) or raw.get("enabled", True) is False:
        return {"enabled": False, "cards": []}

    # TUTORIAL_YOUTUBE_URL lets the YouTube walkthrough go live without editing content/tutorials.json.
    # It only ever fills a card whose platform is already "youtube", so it can never invent a platform.
    if settings.tutorial_youtube_url:
        raw = dict(raw)
        raw["featured"] = _youtube_override(raw.get("featured"), settings.tutorial_youtube_url)
        raw["cards"] = [_youtube_override(item, settings.tutorial_youtube_url)
                        for item in (raw.get("cards") or [])]

    cards = [card for item in (raw.get("cards") or []) if (card := _tutorial_card(item, lang))]

    labels = raw.get("labels") if isinstance(raw.get("labels"), dict) else {}
    return {
        "enabled": bool(cards),
        "eyebrow": _txt(raw.get("eyebrow"), lang),
        "title": _txt(raw.get("title"), lang),
        "intro": _txt(raw.get("intro"), lang),
        # The wide featured card is the YouTube walkthrough. It always renders (so the YouTube slot is
        # visible even before the video is uploaded) but only becomes a player once it has a real source.
        "featured": _tutorial_card(raw.get("featured"), lang),
        "labels": {k: _txt(v, lang) for k, v in labels.items() if _txt(v, lang)},
        "cards": cards,
    }


def render(request: Request, template: str, key: str, status: int = 200, **ctx) -> HTMLResponse:
    lang = lang_of(request)
    page = PAGES.get(key) or OTHER_META.get(key) or PAGES["home"]
    title, desc = page["meta"].get(lang, page["meta"]["en"])
    base = base_url(request)
    path = page["path"] if key in PAGES else request.url.path
    canonical = base + path + (f"?lang={lang}" if lang not in ("en",) else "")
    show_tutorials = key not in TUTORIALS_HIDDEN_PAGES
    html = env.get_template(template).render(
        # CHROME only carries translated template copy for en/bn. The other six languages translate the
        # client-rendered interface, so their server-rendered chrome legitimately falls back to English.
        request=request, lang=lang, t=CHROME.get(lang, CHROME["en"]), key=key, title=title, description=desc,
        base=base, path=path, canonical=canonical, alt_en=base + path, alt_bn=base + path + "?lang=bn",
        dir="rtl" if lang in RTL_LANGS else "ltr", lang_list=LANGS,
        version=settings.version, app_name=settings.app_name, contact_email=settings.contact_email,
        admin_enabled=settings.admin_enabled, build_date=BUILD_DATE, year=time.gmtime().tm_year,
        settings=settings, json=json,
        show_tutorials=show_tutorials,
        tutorials=_tutorial_data(lang) if show_tutorials else {"enabled": False, "cards": []},
        **ctx,
    )
    resp = HTMLResponse(html, status_code=status, headers={"Cache-Control": "no-cache"})
    return resp


def _page(key: str, template: str | None = None):
    async def handler(request: Request):
        return render(request, template or f"pages/{key}.html", key)
    handler.__name__ = f"page_{key.replace('-', '_')}"
    return handler


# "/" is the 3D landing page; the downloader itself lives at "/app".
APP_PARAMS = {"url", "text", "title", "open", "source", "lang"}  # old share links / bookmarklets / PWA launches


def tutorial_snippet(request: Request, lang: str) -> str:
    """Render _tutorials.html standalone (the landing page is a static file, not a Jinja template)."""
    data = _tutorial_data(lang)
    if not data["enabled"]:
        return ""
    return env.get_template("_tutorials.html").render(
        request=request, lang=lang, show_tutorials=True, tutorials=data, version=settings.version,
        t=CHROME.get(lang, CHROME["en"]), base=base_url(request), settings=settings,
    )


@router.get("/")
async def landing_page(request: Request):
    if APP_PARAMS & set(request.query_params):  # e.g. /?url=… from the Android share sheet or a bookmarklet
        qs = request.url.query
        return RedirectResponse("/app" + (f"?{qs}" if qs else ""), status_code=302)
    page = STATIC / "landing" / "index.html"
    if not page.is_file():  # landing files missing: keep the site usable by showing the downloader
        return render(request, "index.html", "home")
    try:
        html = page.read_text(encoding="utf-8")
    except OSError:
        return FileResponse(page, media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-cache"})
    # Add the same tutorial section above the landing footer, with the shared CSS + player. The landing
    # file stays a plain static page: this only splices in three small pieces, and skips itself if the
    # markers or the content are missing.
    footer = '<footer class="l-footer">'
    if 'id="tutorials"' not in html and footer in html:
        snippet = tutorial_snippet(request, lang_of(request))
        if snippet:
            html = html.replace("</head>", f'  <link rel="stylesheet" href="/static/css/tutorials.css?v={settings.version}">\n</head>', 1)
            html = html.replace('class="landing-guide" href="/how-to-use"', 'class="landing-guide" href="#tutorials"', 1)
            html = html.replace(footer, snippet + "\n  " + footer, 1)
            html = html.replace("</body>", f'  <script type="module" src="/static/js/tutorials.js?v={settings.version}"></script>\n</body>', 1)
    return HTMLResponse(html, headers={"Cache-Control": "no-cache"})


@router.get("/landing")
async def landing_alias():
    return RedirectResponse("/", status_code=301)


@router.get("/app")
async def home(request: Request):
    # The download dashboard lives inside the app shell (scroll target) — one canonical URL, no duplicate page.
    return render(request, "index.html", "home")


import asyncio

def _reels_short_duration(value):
    match = re.fullmatch(r"PT(?:(\d+)M)?(?:(\d+)S)?", value)
    return bool(match and 0 < int(match.group(1) or 0) * 60 + int(match.group(2) or 0) <= 180)


_reels_youtube_cache = {"at": -1e12, "urls": []}
_reels_youtube_lock = asyncio.Lock()


@router.get("/api/reels/feed")
async def reels_feed():
    # Operator-curated public URLs, shared by all visitors. No visitor tokens.
    raw = os.getenv("REELS_PUBLIC_URLS", "").strip()
    # Public starter embeds from NASA and official platform developer examples.
    if not raw:
        raw = "\n".join([
            "https://www.youtube.com/watch?v=iTHUUjTA-LI",
            "https://www.tiktok.com/@scout2015/video/6718335390845095173",
            "https://www.facebook.com/FacebookDevelopers/videos/10152454700553553/",
            "https://www.youtube.com/watch?v=5tE5XJzZ-Rw",
            "https://www.facebook.com/facebook/videos/10153231379946729/",
        ])
    urls = list(dict.fromkeys(s.strip() for s in raw.splitlines() if s.strip().startswith("https://")))[:500]
    # Keep Instagram available even if an older custom catalog omitted it.
    if not any(urlsplit(u).hostname in ("instagram.com", "www.instagram.com") for u in urls):
        urls = urls[:497] + [
            "https://www.instagram.com/reel/Dd1gQBsCWE8/",
            "https://www.instagram.com/reel/Dfc1mYxFevS/",
            "https://www.instagram.com/reel/Df0DoVpmTBI/",
        ]
    # Optional official YouTube Data API. Cache results to protect daily quota.
    api_key = os.getenv("YOUTUBE_DATA_API_KEY", "").strip()
    if api_key:
        import httpx
        now = time.monotonic()
        if now - _reels_youtube_cache["at"] > 7200:
            async with _reels_youtube_lock:
                if time.monotonic() - _reels_youtube_cache["at"] > 7200:
                    try:
                        async with httpx.AsyncClient(timeout=8) as client:
                            response = await client.get("https://www.googleapis.com/youtube/v3/videos", params={
                                "part": "id,status,contentDetails", "chart": "mostPopular", "regionCode": "BD",
                                "maxResults": 50, "key": api_key})
                            response.raise_for_status()
                            popular = response.json().get("items", [])
                            search = await client.get("https://www.googleapis.com/youtube/v3/search", params={"part": "snippet", "type": "video", "videoDuration": "short", "videoEmbeddable": "true", "q": "#shorts", "order": "date", "regionCode": "BD", "maxResults": 50, "key": api_key})
                            if search.is_success:
                                ids = [x.get("id", {}).get("videoId", "") for x in search.json().get("items", [])]
                                ids = [v for v in ids if re.fullmatch(r"[A-Za-z0-9_-]{11}", v)]
                                if ids:
                                    details = await client.get("https://www.googleapis.com/youtube/v3/videos", params={"part": "id,status,contentDetails", "id": ",".join(ids), "key": api_key})
                                    if details.is_success:
                                        popular = details.json().get("items", []) + popular
                            _reels_youtube_cache["urls"] = [
                                "https://www.youtube.com/watch?v=" + x["id"]
                                for x in popular
                                if x.get("status", {}).get("embeddable") and _reels_short_duration(x.get("contentDetails", {}).get("duration", "")) and re.fullmatch(r"[\\w-]{11}", x.get("id", ""))]
                    except (httpx.HTTPError, ValueError, KeyError, TypeError):
                        pass
                    finally:
                        _reels_youtube_cache["at"] = time.monotonic()
        urls = list(dict.fromkeys(_reels_youtube_cache["urls"] + urls))
    return JSONResponse({"urls": urls, "configured": bool(urls), "youtube_discovery": bool(api_key)}, headers={"Cache-Control": "no-store"})


@router.get("/reels")
async def reels_page(request: Request):
    return render(request, "reels.html", "reels")


@router.get("/dashboard")
async def dashboard_alias():
    """Stable alias for the dashboard section of the app shell."""
    return RedirectResponse("/app#dashboard", status_code=301)


@router.get("/tools")
async def tools_page(request: Request):
    return render(request, "tools.html", "tools")


# `/comments` (Comment Intelligence) is gone: the page was removed with its nav entry, because the four
# platforms' APIs could not serve a third-party post's comments, so it only ever showed a limitation notice.
# The URL is kept as a redirect so existing bookmarks and shared links land somewhere useful instead of a 404.
@router.get("/comments")
async def comments_redirect():
    return RedirectResponse("/tools?tool=image", status_code=301)


for _key in ("platforms", "how-to-use", "faq", "extension", "about", "contact", "feedback", "privacy", "terms",
             "dmca", "api-docs", "transparency"):
    router.add_api_route(PAGES[_key]["path"], _page(_key), methods=["GET"])


@router.get("/admin")
async def admin_page(request: Request):
    if not settings.admin_enabled:
        return not_found(request)
    resp = render(request, "admin.html", "admin")
    resp.headers["X-Robots-Tag"] = "noindex, nofollow"
    return resp


def not_found(request: Request) -> HTMLResponse:
    return render(request, "404.html", "404", status=404)


@router.get("/sitemap.xml")
async def sitemap(request: Request):
    base = base_url(request)
    urls = [f"<url><loc>{base}/</loc><lastmod>{BUILD_DATE}</lastmod><priority>1.0</priority></url>"]
    for p in PAGES.values():
        loc = base + p["path"]
        urls.append(
            f"<url><loc>{loc}</loc><lastmod>{BUILD_DATE}</lastmod><priority>{p['prio']}</priority>"
            + "".join(
                f'<xhtml:link rel="alternate" hreflang="{code}" '
                f'href="{loc}{"" if code == "en" else "?lang=" + code}"/>' for code in ("en", "bn")
            ) + "</url>"
        )
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
           'xmlns:xhtml="http://www.w3.org/1999/xhtml">' + "".join(urls) + "</urlset>")
    return Response(xml, media_type="application/xml", headers={"Cache-Control": "public, max-age=3600"})


@router.get("/robots.txt")
async def robots(request: Request):
    body = (f"User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\n\n"
            f"Sitemap: {base_url(request)}/sitemap.xml\n")
    return Response(body, media_type="text/plain", headers={"Cache-Control": "public, max-age=3600"})


@router.get("/sw.js")
async def service_worker():
    body = (STATIC / "sw.js").read_text().replace("__VERSION__", settings.version)
    return Response(body, media_type="application/javascript",
                    headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})


@router.get("/manifest.webmanifest")
async def manifest():
    return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json",
                        headers={"Cache-Control": "no-cache"})


@router.get("/favicon.ico")
async def favicon():
    return FileResponse(STATIC / "icons" / "favicon.svg", media_type="image/svg+xml",
                        headers={"Cache-Control": "public, max-age=604800"})


@router.get("/offline")
async def offline(request: Request):
    return render(request, "offline.html", "offline")


@router.get("/data-deletion", response_class=HTMLResponse)
async def data_deletion_instructions():
    return HTMLResponse("""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>User Data Deletion | MediaGrab</title></head>
<body style="font:16px/1.65 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#172033">
<main><h1>MediaGrab — User Data Deletion Instructions</h1>
<p>You may request deletion of personal information associated with your use of MediaGrab, including information obtained through Facebook or Instagram integrations, if applicable.</p>
<h2>Request deletion</h2>
<ol><li>Visit our <a href="/contact">contact page</a> and use the available contact method.</li>
<li>Use the subject “User Data Deletion Request” and identify the account or information you want deleted. Do not send passwords or access tokens.</li>
<li>We may need to verify your identity before processing the request. We will communicate the outcome and any applicable retention requirements.</li></ol>
<h2>Disconnect Meta access</h2>
<p>If you authorized MediaGrab through Facebook or Instagram, open that platform's settings for apps and websites or business integrations and remove MediaGrab. Revoking access does not by itself delete previously stored information; submit a deletion request as described above.</p>
<h2>Remove local data</h2>
<p>To remove locally saved links and preferences, clear MediaGrab site data in your browser settings. This may also reset your preferences.</p>
<p>Deletion requests concern MediaGrab data, not original posts or accounts hosted by third-party platforms.</p>
<p><a href="/privacy">Privacy Policy</a> | <a href="/contact">Contact</a> | <a href="/app">MediaGrab Home</a></p>
</main></body></html>""")


@router.get("/account")
async def account_preview(request: Request):
    """UI preview only. No authentication, credentials or account persistence."""
    return render(request, "account.html", "account")
