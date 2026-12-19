from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v700_caption_type_and_unified_workspace_contract():
    with TestClient(app) as client:
        assert settings.version == '9.0.0'
        html = client.get('/tools?tool=captions').text
        assert 'toolTab-captions' in html
        assert 'toolPanel-captions' in html
        assert 'Files are never uploaded' in html
        assert "from './captions.js'" in client.get('/static/js/tools.js').text
        assert client.get('/static/js/captions.js').status_code == 200
        assert '/tools?tool=captions' in client.get('/app').text
        app_html = client.get('/app').text
        assert 'v900professional1' in app_html
        assert 'advancedMenuBar' in app_html
        sw = client.get('/sw.js').text
        assert 'v900professional1' in sw
        assert '/static/js/captions.js' in sw
        assert client.get('/static/css/v660-release.css').status_code == 200
