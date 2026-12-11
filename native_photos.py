"""Independent public-photo fallbacks. Never treat OG/video thumbnails as post photos."""
from __future__ import annotations

import html
import json
import re
from http.cookiejar import MozillaCookieJar
from urllib.parse import urlparse

import httpx

from .config import settings
from .monitor import monitor
from .utils import detect_platform, is_public_http_url

MAX_BODY = 3 * 1024 * 1024


def _fetch(url: str, *, json_response: bool = False):
    """Bounded fetch; validate every redirect before making the next request."""
    # Domain-scoped Netscape cookies, shared with yt-dlp. Never flatten cookies
    # into a header that could leak to a redirect destination.
    from .ytdl import _cookie_source
    jar = MozillaCookieJar()
    source = _cookie_source(detect_platform(url))
    if source:
        try:
            jar.load(str(source), ignore_discard=True, ignore_expires=False)
        except (OSError, ValueError):
            monitor.count("gallery.cookies.invalid")
    with httpx.Client(follow_redirects=False, timeout=12, proxy=settings.proxy or None, cookies=jar,
                      headers={"User-Agent": "Mozilla/5.0 MediaGrab/5.2.2", "Accept": "application/json" if json_response else "text/html"}) as client:
        for _ in range(4):
            if not is_public_http_url(url):
                return None, url
            with client.stream('GET', url) as response:
                if response.status_code in {301, 302, 303, 307, 308}:
                    location = response.headers.get('location')
                    if not location:
                        return None, url
                    url = str(response.url.join(location))
                    # Short links may resolve only to the same supported platform.
                    if detect_platform(url) not in {'reddit', 'pinterest'}:
                        return None, url
                    continue
                if response.status_code != 200:
                    monitor.error("gallery", detect_platform(url), f"upstream_http_{response.status_code}",
                                  f"Native photo metadata request returned HTTP {response.status_code}.", url)
                    return None, url
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_BODY:
                        return None, url
                text = body.decode('utf-8', errors='replace')
                return (json.loads(text) if json_response else text), url
    return None, url


def resolve_reddit_url(url: str) -> str:
    """Resolve only Reddit mobile share URLs; use canonical URL even if its page is blocked.

    Failure preserves the original URL so yt-dlp can still attempt its extractor.
    """
    if detect_platform(url) != "reddit" or not re.fullmatch(r"/(?:r|u|user)/[^/]+/s/[A-Za-z0-9]+/?", urlparse(url).path):
        return url
    try:
        _, resolved = _fetch(url)
        if (detect_platform(resolved) == "reddit" and
                re.search(r"/comments/[a-z0-9]+", urlparse(resolved).path) and
                is_public_http_url(resolved)):
            return resolved
    except (httpx.HTTPError, ValueError):
        pass
    return url


def _reddit(url: str) -> dict | None:
    host = (urlparse(url).hostname or '').lower()
    if host in {'i.redd.it', 'preview.redd.it'}:
        # Direct CDN image links do not require Reddit's API.
        if re.search(r'\.(?:jpe?g|png|webp|gif)(?:$|\?)', url, re.I) and is_public_http_url(url):
            return {'items': [{'type': 'image', 'url': url}], 'title': 'Reddit photo'}
        return None
    path = urlparse(url).path
    match = re.search(r'/(?:comments|gallery)/([a-z0-9]+)', path)
    if not match and host == 'redd.it':
        match = re.fullmatch(r'/([a-z0-9]+)/?', path)
    if not match:
        _, resolved = _fetch(url)
        if detect_platform(resolved) != 'reddit':
            return None
        match = re.search(r'/(?:comments|gallery)/([a-z0-9]+)', urlparse(resolved).path)
    if not match:
        return None
    data, _ = _fetch(f'https://www.reddit.com/comments/{match[1]}.json?raw_json=1', json_response=True)
    if not isinstance(data, list) or not data:
        return None
    post = data[0]['data']['children'][0]['data']
    # Crossposts use the original post's native media, not link preview images.
    media = (post.get('crosspost_parent_list') or [post])[0]
    if media.get('is_video'):
        return None
    items = []
    metadata = media.get('media_metadata') or {}
    for entry in (media.get('gallery_data') or {}).get('items', [])[:settings.max_gallery_items]:
        image = metadata.get(entry.get('media_id'), {})
        if image.get('status') != 'valid' or image.get('e') != 'Image':
            continue
        source = image.get('s') or {}
        address = html.unescape(source.get('u') or '')
        if address:
            items.append({'type': 'image', 'url': address, 'width': source.get('x'), 'height': source.get('y')})
    if not items:
        address = html.unescape(media.get('url_overridden_by_dest') or media.get('url') or '')
        if (urlparse(address).hostname or '').lower() == 'i.redd.it' and re.search(r'\.(?:jpe?g|png|webp|gif)$', urlparse(address).path, re.I):
            items.append({'type': 'image', 'url': address})
    return {'items': items, 'title': post.get('title'), 'uploader': post.get('author'), 'id': post.get('id')} if items else None


def _pinterest(url: str) -> dict | None:
    page, resolved = _fetch(url)
    if not isinstance(page, str) or detect_platform(resolved) != 'pinterest':
        return None
    match = re.search(r'/pin/(\d+)', urlparse(resolved).path)
    if not match:
        return None
    pin_id = match[1]
    # Only structured data for this exact pin. Never og:image or related pins.
    for script in re.findall(r'<script\b[^>]*>(.*?)</script\s*>', page, re.I | re.S):
        try:
            data = json.loads(script)
        except (ValueError, TypeError):
            continue
        stack = [data]
        visited = 0
        while stack and visited < 20000:
            node = stack.pop()
            visited += 1
            if isinstance(node, dict):
                if str(node.get('id')) == pin_id and isinstance(node.get('images'), dict):
                    if node.get('videos') or node.get('story_pin_data'):
                        continue  # do not substitute a video's poster or incomplete story
                    parts = (node.get('carousel_data') or {}).get('carousel_slots') or [node]
                    items = []
                    for part in parts[:settings.max_gallery_items]:
                        if part.get('videos'):
                            continue
                        image = (part.get('images') or {}).get('orig') or (part.get('images') or {}).get('originals')
                        if image and image.get('url'):
                            items.append({'type': 'image', 'url': html.unescape(image['url']), 'width': image.get('width'), 'height': image.get('height')})
                    if items:
                        return {'items': items, 'title': node.get('title') or node.get('description') or 'Pinterest photo', 'id': pin_id}
                stack.extend(node.values())
            elif isinstance(node, list):
                stack.extend(node)
    return None


def extract(url: str, platform: str) -> dict | None:
    try:
        result = _reddit(url) if platform == 'reddit' else _pinterest(url) if platform == 'pinterest' else None
        if not result:
            return None
        result['items'] = [item for item in result['items'] if is_public_http_url(item['url'])]
        return result if result['items'] else None
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError, AttributeError):
        return None
