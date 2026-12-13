"""Security middleware: HTTPS, secure headers (CSP/HSTS/framing), request size limits, static caching."""
from __future__ import annotations

from fastapi import Request
from starlette.requests import ClientDisconnect
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response, StreamingResponse

from . import botguard
from .config import settings

MB = 1024 * 1024
UPLOAD_PATH = "/api/tools/upload"
NO_CSP_PATHS = ("/api/docs", "/api/redoc")  # Swagger UI loads its assets from a CDN


def is_https(request: Request) -> bool:
    proto = request.headers.get("x-forwarded-proto", "") if settings.trust_proxy else ""
    return proto.split(",")[0].strip() == "https" or request.url.scheme == "https"


_BOT_CSP = {  # extra sources the chosen provider needs (only added when bot protection is on)
    "turnstile": {"script-src": ["https://challenges.cloudflare.com"], "frame-src": ["https://challenges.cloudflare.com"]},
    "recaptcha": {"script-src": ["https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/"],
                  "frame-src": ["https://www.google.com/recaptcha/", "https://recaptcha.google.com/recaptcha/"],
                  "connect-src": ["https://www.google.com/recaptcha/"], "img-src": ["https://www.gstatic.com/recaptcha/"]},
}


def csp(https: bool) -> str:
    extra = _BOT_CSP.get(settings.bot_provider, {}) if settings.bot_enabled else {}

    def src(name: str, base: str) -> str:
        return " ".join([base, *extra.get(name, [])])

    parts = [
        "default-src 'self'",
        src("script-src", "script-src 'self'"),
        "style-src 'self' 'unsafe-inline'",
        src("img-src", "img-src 'self' data: blob: https:"),
        # Tutorials may be self-hosted files or a direct HTTPS MP4/WebM. Playback is still
        # user-initiated: the source is attached only when the player dialog opens.
        "media-src 'self' blob: https:",
        "font-src 'self' data:",
        src("connect-src", "connect-src 'self'"),
        "worker-src 'self' blob:",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        # YouTube's privacy-enhanced player and Google Drive previews (for tutorial videos),
        # plus whatever an enabled bot-protection provider needs.
        "frame-src " + " ".join(["'self'", "https://www.youtube-nocookie.com", "https://www.youtube.com",
                                 "https://drive.google.com", "https://docs.google.com",
                                 "https://www.facebook.com", "https://www.instagram.com",
                                 "https://www.tiktok.com", "https://platform.twitter.com",
                                 *extra.get("frame-src", [])]),
        f"frame-ancestors {'*' if settings.allow_framing else chr(39) + 'self' + chr(39)}",
    ]
    if https:
        parts.append("upgrade-insecure-requests")
    return "; ".join(parts)


def _head_safe(response) -> Response:
    """Rebuild a response as a body-less HEAD response, keeping status, Content-Type and Content-Length."""
    if not isinstance(response, (Response, StreamingResponse, FileResponse)):
        return response
    try:
        length = response.headers.get("content-length") or str(len(response.body))
    except (AttributeError, TypeError):
        length = response.headers.get("content-length")
    out = Response(status_code=response.status_code, media_type=None)
    out.raw_headers = [
        (k, v) for k, v in response.raw_headers
        if k.lower() not in (b"content-length", b"transfer-encoding")
    ]
    if length:
        out.raw_headers.append((b"content-length", str(length).encode("latin-1")))
    out.body = b""  # HTTP: a HEAD response never carries a payload
    return out


async def security_middleware(request: Request, call_next):
    path = request.url.path
    # 1) Optional HTTPS redirect — only when the proxy explicitly says the request came over plain HTTP
    if settings.force_https and settings.trust_proxy:
        proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip()
        host = request.headers.get("host", "")
        if proto == "http" and not host.startswith(("localhost", "127.0.0.1", "0.0.0.0")):
            return secure_response(request, RedirectResponse(str(request.url.replace(scheme="https")), status_code=308))

    # 2) Request size limits (uploads stream with their own limit)
    if request.method in ("POST", "PUT", "PATCH"):
        limit = settings.max_upload_mb * MB if path == UPLOAD_PATH else settings.max_json_body_kb * 1024
        length = request.headers.get("content-length")
        lengths = request.headers.getlist("content-length")
        # Reject ambiguous framing even if a proxy would normally normalize it.
        if len(lengths) > 1 or length is not None and request.headers.get("transfer-encoding"):
            return secure_response(request, JSONResponse({"error": "Ambiguous request framing.", "code": "invalid_framing"}, status_code=400))
        if length is not None and (not length.isascii() or not length.isdigit() or len(length) > 20 or int(length) > limit):
            return secure_response(request, JSONResponse({"error": "Request is too large.", "code": "too_large"}, status_code=413))
        if length is None and path != UPLOAD_PATH and request.headers.get("transfer-encoding"):
            return secure_response(request, JSONResponse({"error": "Chunked request bodies are not accepted.", "code": "length_required"}, status_code=411))
        if path != UPLOAD_PATH:
            # Count actual bytes, not just a client-provided Content-Length. Keep only a
            # bounded small API body; uploads retain their dedicated streaming limiter.
            body = bytearray()
            try:
                async for chunk in request.stream():
                    if len(body) + len(chunk) > limit:
                        return secure_response(request, JSONResponse({"error": "Request is too large.", "code": "too_large"}, status_code=413))
                    body.extend(chunk)
            except ClientDisconnect:
                return secure_response(request, JSONResponse({"error": "Incomplete request body.", "code": "incomplete_body"}, status_code=400))
            request._body = bytes(body)  # Starlette's cached receive replays this to downstream handlers.

    # 3) Invisible bot protection (no-op unless BOT_PROTECTION + keys are configured)
    if botguard.blocks(request):
        return secure_response(request, botguard.blocked_response())

    # Starlette only adds HEAD to a route's allowed methods (bare `Route` objects), so GET-only endpoints
    # answered HEAD with 405 — and a 405 carries a JSON body, which is itself invalid for HEAD. `HEAD` is
    # registered on every GET route at startup (see `main.HEAD_READY`), so the endpoint runs normally and
    # `FileResponse`/`StreamingResponse` send headers only — the file is never read. `_head_safe` then
    # guarantees no payload for plain `Response` objects. Uptime monitors, proxies and CDNs rely on this.
    response = await call_next(request)
    return secure_response(request, response)


def secure_response(request: Request, response: Response) -> Response:
    """Apply the same headers to normal responses and middleware rejections."""
    path = request.url.path
    if request.method == "HEAD":
        response = _head_safe(response)

    h = response.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
    h.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    h.setdefault("X-Permitted-Cross-Domain-Policies", "none")
    if not settings.allow_framing:
        h.setdefault("X-Frame-Options", "SAMEORIGIN")
    https = is_https(request)
    if https:
        h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    ctype = h.get("content-type", "")
    if ctype.startswith("text/html") and not path.startswith(NO_CSP_PATHS):
        h.setdefault("Content-Security-Policy", csp(https))
    if path.startswith("/api/") and "cache-control" not in h:
        h["Cache-Control"] = "no-store"
    elif path.startswith("/static/") and response.status_code in (200, 304) and "cache-control" not in h:
        if request.query_params.get("v") or path.startswith(("/static/fonts/", "/static/icons/")):
            # versioned URLs (?v=<version>), fonts and icons never change in place → cache for a week
            h["Cache-Control"] = "public, max-age=604800, stale-while-revalidate=86400"
        else:
            # ES modules import each other without a version → always revalidate (cheap 304 via ETag)
            h["Cache-Control"] = "no-cache"
    return response
