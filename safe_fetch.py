"""Bounded, DNS-pinned HTTP(S) raster-image fetches. No ambient proxy or cookies."""
from __future__ import annotations

import asyncio
from urllib.parse import urljoin

import httpx
from starlette.concurrency import run_in_threadpool

from .utils import public_addresses

IMAGE_TYPES = frozenset({'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
                         'image/heic', 'image/heif', 'image/bmp', 'image/tiff', 'image/x-icon',
                         'image/vnd.microsoft.icon'})
MAX_IMAGE_BYTES = 8 * 1024 * 1024
REDIRECTS = {301, 302, 303, 307, 308}


class ImageUnavailable(ValueError):
    pass


async def fetch_image(url: str, *, referer: str | None = None) -> tuple[bytes, str]:
    # The deadline covers redirects, DNS and streaming, not just each read operation.
    async with asyncio.timeout(25):
        for hop in range(4):
            addresses = await run_in_threadpool(public_addresses, url)
            original = httpx.URL(url)
            # Pin the connection, but retain the original Host and TLS server identity.
            pinned = original.copy_with(host=addresses[0])
            headers = {'Host': original.netloc.decode('ascii'), 'Accept': ', '.join(sorted(IMAGE_TYPES)),
                       'Accept-Encoding': 'identity', 'User-Agent': 'MediaGrab-ImageProxy/1.0'}
            if referer:
                headers['Referer'] = referer
            # A fresh client per hop prevents cookie carryover and TLS connection reuse
            # across different original hostnames that happen to share a pinned IP.
            async with httpx.AsyncClient(timeout=httpx.Timeout(10, connect=5), trust_env=False,
                                         follow_redirects=False) as client:
                async with client.stream('GET', pinned, headers=headers,
                                         extensions={'sni_hostname': original.raw_host.decode('ascii')}) as response:
                    if response.status_code in REDIRECTS:
                        location = response.headers.get('location')
                        if not location or hop == 3:
                            raise ImageUnavailable('Image redirect limit reached')
                        url = urljoin(str(original), location)
                        continue
                    ctype = response.headers.get('content-type', '').split(';')[0].strip().lower()
                    if response.status_code != 200 or ctype not in IMAGE_TYPES:
                        raise ImageUnavailable('Unsupported image response')
                    # Do not decode compressed HTTP bodies (decompression bombs).
                    if response.headers.get('content-encoding', 'identity').lower() != 'identity':
                        raise ImageUnavailable('Encoded image response is not supported')
                    length = response.headers.get('content-length')
                    if length and (not length.isascii() or not length.isdigit() or len(length) > 12 or int(length) > MAX_IMAGE_BYTES):
                        raise ImageUnavailable('Image exceeds size limit')
                    content = bytearray()
                    async for chunk in response.aiter_raw():
                        if len(content) + len(chunk) > MAX_IMAGE_BYTES:
                            raise ImageUnavailable('Image exceeds size limit')
                        content.extend(chunk)
                    return bytes(content), ctype
    raise ImageUnavailable('Image unavailable')
