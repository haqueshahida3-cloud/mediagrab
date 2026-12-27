from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_homepage_frost_610_scope_and_fallbacks():
    with TestClient(app) as client:
        assert settings.version=='11.0.0'
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            assert f'homepage-frost.css?v={settings.version}' in client.get('/app').text
        assert 'homepage-frost.css' not in client.get('/platforms').text
        response=client.get('/static/css/homepage-frost.css')
        assert response.status_code==200
        for text in ['html[data-bg="aurora"]','.hero-dock','.footer-glass','.result-card','prefers-reduced-transparency','forced-colors','prism-constrained','focus-visible','var(--bg-elev)']:
            assert text in response.text
        assert 'url(' not in response.text
        assert '@keyframes' not in response.text


def test_frost_is_loaded_on_landing_and_app_with_new_cache_key():
    with TestClient(app) as client:
        for path in ['/app','/landing']:
            assert f'homepage-frost.css?v={settings.version}-frost611' in client.get(path).text
        css=client.get('/static/css/homepage-frost.css').text
        assert '.page-landing' in css
        assert 'var(--bg-elev) 76%,transparent' in css
        assert 'var(--a3) 12%,transparent' in css
        assert 'frost611' in client.get('/sw.js').text
