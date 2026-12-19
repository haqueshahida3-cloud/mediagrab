from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v660_final_major_release_contracts():
    with TestClient(app) as client:
        assert settings.version == '9.0.0'
        html = client.get('/app').text
        assert 'v900professional1' in html
        assert 'advancedMenuBar' in html
        assert 'Download Studio' in html and 'Collections &amp; Rules' in html
        assert '/static/css/v660-release.css' in client.get('/app').text
        assert '/static/js/advanced-menu.js' in html
        css = client.get('/static/css/v660-release.css').text
        assert 'Poppins' in css
        assert '.page-home .hero-dock' in css
        for weight in [400, 500, 600, 700, 800]:
            assert client.get(f'/static/fonts/poppins/poppins-latin-{weight}-normal.woff2').status_code == 200
        assert client.get('/static/fonts/poppins/LICENSE.txt').status_code == 200
        sw = client.get('/sw.js').text
        assert 'v900professional1' in sw
        assert '/static/js/advanced-menu.js' in sw
        assert '/static/fonts/poppins/poppins-latin-400-normal.woff2' in sw
