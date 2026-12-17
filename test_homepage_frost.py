from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_homepage_frost_610_scope_and_fallbacks():
    with TestClient(app) as client:
        assert settings.version=='6.1.0'
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            assert 'homepage-frost.css?v=6.1.0' in client.get('/app').text
        assert 'homepage-frost.css' not in client.get('/platforms').text
        response=client.get('/static/css/homepage-frost.css')
        assert response.status_code==200
        for text in ['html[data-bg="aurora"]','.hero-dock','.footer-glass','.result-card','prefers-reduced-transparency','forced-colors','prism-constrained','focus-visible','var(--bg-elev)']:
            assert text in response.text
        assert 'url(' not in response.text
        assert '@keyframes' not in response.text
