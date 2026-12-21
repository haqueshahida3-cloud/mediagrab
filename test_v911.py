from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v911_screenshot_notice_is_best_effort_and_everywhere():
    with TestClient(app) as client:
        assert settings.version == '10.0.0'
        for path in ['/app', '/tools', '/privacy', '/faq']:
            html = client.get(path).text
            assert '/static/js/screenshot-hint.js' in html
            assert '/static/css/v900-professional.css' in html
        source = client.get('/static/js/screenshot-hint.js').text
        assert "event?.key === 'PrintScreen'" in source
        assert 'never claims to detect every captured image' in source
        assert 'Incognito does not prevent screenshots' in source
        css = client.get('/static/css/v900-professional.css').text
        assert '.screenshot-hint' in css
        sw = client.get('/sw.js').text
        assert 'v911privacy1' in sw
        assert '/static/js/screenshot-hint.js' in sw
