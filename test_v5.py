"""v5 download contracts; all upstream downloads are mocked."""
from pathlib import Path
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from app.main import app, DownloadOptions
from app.config import settings
from app.jobs import manager, Job
from app.ytdl import CollectLogger


def test_version_and_shared_assets():
    with TestClient(app) as client:
        html = client.get('/app').text
        assert settings.version in html
        for path in ['/static/css/v5.css', '/static/js/privacy.js']:
            assert path in html
            assert client.get(path).status_code == 200
        assert 'Broken-Link Reporter' in client.get('/feedback').text


def test_ratio_whitelist():
    for ratio in ['original', '16:9', '9:16', '1:1', '4:5']:
        assert DownloadOptions(aspect_ratio=ratio).aspect_ratio == ratio
    with pytest.raises(ValidationError):
        DownloadOptions(aspect_ratio='1:1; rm -rf /')


def job(**kwargs):
    return Job(id='a'*16, url='https://www.tiktok.com/@test/video/123', platform='tiktok', kind='video', quality='best', options=kwargs, client_ip='test')


def test_watermarked_format_has_no_unwatermarked_fallback():
    opts = manager._build_opts(job(tiktok_watermark=True), CollectLogger(), None, {})
    assert opts['format'] == 'b[format_id*=download][format_note*=watermarked][vcodec!=none]'


def test_original_ratio_does_not_transcode(tmp_path):
    path = tmp_path / 'media.mp4'
    with patch('app.jobs.subprocess.run') as run:
        assert manager._apply_aspect_ratio(job(), path) == path
        run.assert_not_called()


def test_portrait_ratio_pads_without_cropping(tmp_path):
    path = tmp_path / 'media.mp4'
    output = tmp_path / 'media.aspect.mp4'
    def complete(cmd, **kwargs):
        assert 'pad=720:1280' in cmd[cmd.index('-vf') + 1]
        assert 'force_original_aspect_ratio=decrease' in cmd[cmd.index('-vf') + 1]
        output.write_bytes(b'test')
        return type('Result', (), {'returncode': 0})()
    with patch('app.jobs.subprocess.run', side_effect=complete):
        assert manager._apply_aspect_ratio(job(aspect_ratio='9:16'), path) == output
