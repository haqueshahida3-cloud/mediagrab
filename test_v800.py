from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v800_global_redesign_routes_and_cache_contract():
    with TestClient(app) as client:
        assert settings.version == '9.0.0'
        for path in ['/app', '/tools', '/platforms', '/faq', '/privacy']:
            html = client.get(path).text
            assert '/static/css/v800-redesign.css' in html
            assert 'v8-quick-nav' in html
            assert 'advancedMenuBar' in html
        css = client.get('/static/css/v800-redesign.css').text
        assert '.page-home .hero-dock' in css
        assert '.v8-quick-nav' in css
        assert 'prefers-reduced-motion' in css
        sw = client.get('/sw.js').text
        assert 'v900professional1' in sw
        assert '/static/css/v800-redesign.css' in sw
