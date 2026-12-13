"""Offline SSRF, bounded image fetch and active-content regression tests."""
import asyncio
import importlib
import socket

import httpx
import pytest
from fastapi.testclient import TestClient

from app import safe_fetch, utils


@pytest.mark.parametrize('url', [
    'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', 'http://100.64.0.1/',
    'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/',
    'http://localhost./', 'https://user:password@example.com/', 'http://example.com:22/',
    'http://example.com:99999/', 'http://example.com:0/', 'file:///etc/passwd', 'http://example.com/\\bad',
    'https://example.com/\nheader', 'http://[fe80::1%25eth0]/',
])
def test_url_guards_reject_nonpublic_and_ambiguous_targets(url):
    assert not utils.is_public_http_url(url)


def test_mixed_dns_answers_are_rejected(monkeypatch):
    monkeypatch.setattr(socket, 'getaddrinfo', lambda *a, **kw: [
        (socket.AF_INET,socket.SOCK_STREAM,6,'',('93.184.216.34',443)),
        (socket.AF_INET,socket.SOCK_STREAM,6,'',('10.0.0.1',443)),
    ])
    with pytest.raises(utils.InvalidURL):
        utils.public_addresses('https://public.example/a')


class Chunks(httpx.AsyncByteStream):
    def __init__(self, chunks): self.chunks = chunks
    async def __aiter__(self):
        for chunk in self.chunks: yield chunk


def install_transport(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(safe_fetch.httpx, 'AsyncClient', lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    def resolve(url):
        if 'internal' in url or '127.0.0.1' in url:
            raise utils.InvalidURL('blocked')
        return ['93.184.216.34']
    monkeypatch.setattr(safe_fetch, 'public_addresses', resolve)


def test_fetch_pins_ip_preserves_host_and_tls_identity(monkeypatch):
    seen=[]
    def handler(req):
        seen.append(req)
        return httpx.Response(200,headers={'content-type':'image/png'},stream=Chunks([b'png']))
    install_transport(monkeypatch,handler)
    assert asyncio.run(safe_fetch.fetch_image('https://cdn.example/a.png')) == (b'png','image/png')
    assert seen[0].url.host == '93.184.216.34'
    assert seen[0].headers['host'] == 'cdn.example'
    assert seen[0].extensions['sni_hostname'] == 'cdn.example'
    assert seen[0].headers['accept-encoding'] == 'identity'


def test_redirect_to_private_never_connects(monkeypatch):
    seen=[]
    def handler(req):
        seen.append(req)
        return httpx.Response(302,headers={'location':'http://127.0.0.1/admin'})
    install_transport(monkeypatch,handler)
    with pytest.raises(utils.InvalidURL): asyncio.run(safe_fetch.fetch_image('https://cdn.example/a'))
    assert len(seen)==1


def test_redirects_are_bounded(monkeypatch):
    seen=[]
    def handler(req):
        seen.append(req)
        return httpx.Response(302,headers={'location':'/loop'})
    install_transport(monkeypatch,handler)
    with pytest.raises(safe_fetch.ImageUnavailable): asyncio.run(safe_fetch.fetch_image('https://cdn.example/a'))
    assert len(seen)==4


@pytest.mark.parametrize('headers,chunks', [
    ({'content-type':'image/svg+xml'},[b'<svg onload="alert(1)"/>']),
    ({'content-type':'text/html'},[b'<script>alert(1)</script>']),
    ({'content-type':'image/png','content-length':'900000000'},[b'png']),
    ({'content-type':'image/png','content-encoding':'gzip'},[b'compressed']),
    ({'content-type':'image/png'},[b'12345',b'6789']),
])
def test_active_content_and_stream_overflow_rejected(monkeypatch,headers,chunks):
    monkeypatch.setattr(safe_fetch,'MAX_IMAGE_BYTES',8)
    install_transport(monkeypatch,lambda req:httpx.Response(200,headers=headers,stream=Chunks(chunks)))
    with pytest.raises(safe_fetch.ImageUnavailable): asyncio.run(safe_fetch.fetch_image('https://cdn.example/a'))


def test_signed_image_route_uses_safe_fetch_and_sandbox(monkeypatch):
    main=importlib.import_module('app.main')
    async def image(*args,**kwargs): return b'image','image/png'
    monkeypatch.setattr(main,'fetch_image',image)
    url='https://cdn.example/a.png'
    with TestClient(main.app) as client:
        response=client.get('/api/thumb',params={'u':url,'s':utils.sign(url)})
        assert response.status_code==200
        assert 'sandbox' in response.headers['content-security-policy']
        assert response.headers['x-content-type-options']=='nosniff'


def test_public_redirect_rechecks_host_and_does_not_forward_cookies(monkeypatch):
    seen=[]
    def handler(req):
        seen.append(req)
        if len(seen)==1:
            return httpx.Response(302,headers={'location':'https://other.example/b','set-cookie':'session=secret; Path=/'})
        return httpx.Response(200,headers={'content-type':'image/webp'},stream=Chunks([b'ok']))
    install_transport(monkeypatch,handler)
    assert asyncio.run(safe_fetch.fetch_image('https://cdn.example/a'))==(b'ok','image/webp')
    assert seen[1].headers['host']=='other.example'
    assert seen[1].extensions['sni_hostname']=='other.example'
    assert 'cookie' not in seen[1].headers
