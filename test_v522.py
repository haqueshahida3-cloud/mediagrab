"""Reddit/Pinterest extraction is mocked; no live-platform availability claim."""
import json
import subprocess
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient
from app import gallery, detect
from app.main import app
from app.ytdl import MediaError
from app.utils import detect_platform

@pytest.fixture(autouse=True)
def isolate_native_fallback():
    with patch('app.native_photos.extract', return_value=None):
        yield


CASES = [('reddit', 'https://www.reddit.com/r/test/comments/abc123/title/'),
         ('pinterest', 'https://www.pinterest.com/pin/123456789/')]


@pytest.mark.parametrize('platform,url', CASES)
def test_native_photo_gallery(platform, url):
    def extract(cmd, **kw):
        assert '--config-ignore' in cmd
        assert '--range' in cmd
        assert kw['timeout'] == 45
        json_data = [[3, 'https://cdn.example/photo.jpg', {'extension': 'jpg', 'title': 'Test photo'}],
                     [3, 'ytdl:https://cdn.example/manifest.mpd', {'extension': 'mp4'}],
                     [3, 'https://cdn.example/photo.jpg', {'extension': 'jpg'}]]
        kw['stdout'].write(json.dumps(json_data).encode())
        return subprocess.CompletedProcess(cmd, 0)
    with patch('app.gallery.subprocess.run', side_effect=extract), patch('app.gallery.is_public_http_url', return_value=True):
        g = gallery.public_post_gallery(url, platform)
    assert g['platform'] == platform
    assert len(g['items']) == 1
    assert g['items'][0]['type'] == 'image'
    assert g['items'][0]['index'] == 1
    assert g.get('note') != 'preview_only'


@pytest.mark.parametrize('url,platform', [('https://www.reddit.com/r/test/', 'reddit'),
                                         ('https://www.pinterest.com/user/board/', 'pinterest')])
def test_no_profile_or_board_crawl(url, platform):
    with patch('app.gallery.subprocess.run') as run:
        assert gallery.public_post_gallery(url, platform) is None
        run.assert_not_called()


@pytest.mark.parametrize('platform,url', CASES)
def test_no_generic_preview_substitution(platform, url):
    with patch('app.gallery.public_post_gallery', return_value=None), patch('app.gallery.generic_images') as preview:
        assert gallery.find_gallery(url, platform, after_error=True) is None
        preview.assert_not_called()


@pytest.mark.parametrize('platform,url', [CASES[1]])
def test_video_path_keeps_ytdlp(platform, url):
    raw = {'id': 'vid', 'formats': [{'url': 'https://cdn.example/video.mp4'}]}
    with patch.object(detect.info_cache, 'peek', return_value=None), patch.object(detect.gallery_cache, 'peek', return_value=None), patch('app.detect.extract_info', return_value=raw), patch('app.gallery.public_post_gallery', return_value=None) as photos:
        assert detect.analyze(url)['raw'] == raw
        photos.assert_called_once_with(url, platform)


@pytest.mark.parametrize('platform,url', [CASES[1]])
def test_photo_fallback_routes_to_native_media(platform, url):
    g = {'platform': platform, 'items': [{'type': 'image', 'url': 'https://cdn.example/photo.jpg'}]}
    with patch.object(detect.info_cache, 'peek', return_value=None), patch.object(detect.gallery_cache, 'peek', return_value=None), patch('app.detect.extract_info', side_effect=MediaError('No video', 'no_video')), patch('app.gallery.public_post_gallery', return_value=g):
        assert detect.analyze(url)['gallery'] == g


def test_platform_page_and_version():
    with TestClient(app) as client:
        html = client.get('/platforms').text
        for label in ['Supported platforms', 'no exaggeration', 'id="pinterest"', 'Native photo pins', '5.2.2']:
            assert label in html
        assert detect_platform('https://pin.it/abc') == 'pinterest'
        assert detect_platform('https://redd.it/abc') == 'reddit'


@pytest.mark.parametrize('platform,url', [CASES[1]])
def test_photos_are_detected_before_any_video_extractor_error(platform, url):
    g = {'platform': platform, 'items': [{'type': 'image', 'url': 'https://cdn.example/photo.jpg'}]}
    with patch.object(detect.gallery_cache, 'peek', return_value=None), patch('app.gallery.public_post_gallery', return_value=g), patch('app.detect.extract_info', side_effect=MediaError('Unable to download webpage', 'invalid_url')) as video:
        assert detect.analyze(url)['gallery'] == g
        video.assert_not_called()


@pytest.mark.parametrize('platform,url,target', [
    ('pinterest', 'https://pin.it/abc123', 'https://www.pinterest.com/pin/123456/'),
    ('reddit', 'https://www.reddit.com/r/test/s/abc123defg', 'https://www.reddit.com/r/test/comments/abc123/post/'),
])
def test_short_link_queue_resolves_only_single_post(platform, url, target):
    calls = []
    def extract(cmd, **kw):
        calls.append(cmd[-1])
        data = [[6, target, {}]] if cmd[-1] == url else [[3, 'https://cdn.example/image.png', {'extension': 'png'}]]
        kw['stdout'].write(json.dumps(data).encode())
        return subprocess.CompletedProcess(cmd, 0)
    with patch('app.gallery.subprocess.run', side_effect=extract), patch('app.gallery.is_public_http_url', return_value=True):
        g = gallery.public_post_gallery(url, platform)
    assert calls == [url, target]
    assert g['url'] == url
    assert g['items'][0]['type'] == 'image'


def test_short_link_does_not_expand_board_or_external_url():
    for target in ['https://www.pinterest.com/user/board/', 'https://evil.example/pin/123']:
        def extract(cmd, **kw):
            kw['stdout'].write(json.dumps([[6, target, {}]]).encode())
            return subprocess.CompletedProcess(cmd, 0)
        with patch('app.gallery.subprocess.run', side_effect=extract) as run:
            assert gallery.public_post_gallery('https://pin.it/abc', 'pinterest') is None
            assert run.call_count == 1


def test_native_photo_extractor_inherits_proxy_and_cookies(tmp_path, monkeypatch):
    cookie = tmp_path / 'cookies.txt'
    cookie.write_text('# Netscape HTTP Cookie File\n')
    monkeypatch.setattr(gallery.settings, 'proxy', 'http://proxy.example:8080')
    def extract(cmd, **kw):
        assert cmd[cmd.index('--proxy') + 1] == 'http://proxy.example:8080'
        assert cmd[cmd.index('--cookies') + 1] == str(cookie)
        kw['stdout'].write(b'[]')
        return subprocess.CompletedProcess(cmd, 0)
    with patch('app.gallery.subprocess.run', side_effect=extract), patch('app.gallery._cookie_source', return_value=cookie):
        assert gallery.public_post_gallery(CASES[0][1], 'reddit') is None
