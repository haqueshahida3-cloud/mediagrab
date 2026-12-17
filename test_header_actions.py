from fastapi.testclient import TestClient
from app.main import app


def test_header_action_assets_and_accessibility():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert 'header-polish.css?v=' in html and '-actions2' in html
        assert 'aria-controls="drawer" aria-expanded="false"' in html
        for element in ['langBtn','themeBtn','queueBtn','langMenu','themeMenu','queueBadge']:
            assert f'id="{element}"' in html
        css=client.get('/static/css/header-polish.css').text
        for text in ['[aria-expanded="true"]','prefers-reduced-motion','pointer:fine','[data-state="ready"]']:
            assert text in css
        js=client.get('/static/js/app.js').text
        assert "queue.dataset.state = active ? 'active' : ready ? 'ready' : concerns ? 'review' : 'idle'" in js
        assert "$('#queueBtn')?.setAttribute('aria-expanded', 'true')" in js
        assert "$('#queueBtn')?.setAttribute('aria-expanded', 'false')" in js
        assert 'ready to save' in js


def test_download_control_stays_home_only():
    with TestClient(app) as client:
        html=client.get('/privacy').text
        assert 'id="queueBtn"' not in html
        assert 'id="langBtn"' in html and 'id="themeBtn"' in html
