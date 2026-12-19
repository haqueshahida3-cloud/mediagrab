from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v900_professional_design_preserves_site_features():
    with TestClient(app) as client:
        assert settings.version == '9.0.0'
        routes = ['/app', '/tools', '/platforms', '/faq', '/privacy', '/about']
        for path in routes:
            html = client.get(path).text
            assert '/static/css/v900-professional.css' in html
            assert 'v8-quick-nav' in html
            assert 'advancedMenuBar' in html
        home = client.get('/app').text
        for feature_id in ['urlInput', 'batchForm', 'queueBtn', 'collectionsPanel']:
            assert feature_id in home
        tools = client.get('/tools').text
        for feature_id in ['toolPanel-audio', 'toolPanel-image', 'toolPanel-frame', 'toolPanel-photos', 'toolPanel-meta', 'toolPanel-captions']:
            assert feature_id in tools
        css = client.get('/static/css/v900-professional.css').text
        for marker in ['professional system', '[data-theme="light"]', '.page-home .hero-dock', 'prefers-reduced-motion']:
            assert marker in css
        sw = client.get('/sw.js').text
        assert 'v900professional1' in sw
        assert '/static/css/v900-professional.css' in sw
