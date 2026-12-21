from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v600_visible_platform_cleanup():
    with TestClient(app) as client:
        assert settings.version=='11.0.0'
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            for path in ['/app','/platforms','/']:
                html=client.get(path).text
                assert '1000+ sites' not in html
                assert '1000+ more' not in html
                assert 'Vimeo, Dailymotion' not in html
        js=client.get('/static/js/app.js').text
        assert "const SUPPORT_CHIPS = ['youtube', 'facebook', 'instagram', 'twitter', 'tiktok'];" in js
        assert 'pchip more' not in js
        assert 'v610' in client.get('/sw.js').text
