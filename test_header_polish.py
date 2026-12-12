import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.mark.parametrize('path', ['/app', '/tools'])
def test_shared_header_actions_and_styles(path):
    with TestClient(app) as client:
        html = client.get(path).text
        assert '/static/css/header-polish.css' in html
        assert 'aria-controls="mgdaPalette" aria-expanded="false"' in html
        assert 'aria-controls="themeMenu"' in html
        assert 'data-i18n="nav.searchShort"' in html
        assert client.get('/static/css/header-polish.css').status_code == 200


def test_palette_focus_and_expanded_state():
    with TestClient(app) as client:
        js = client.get('/static/js/dashboard-addon.js').text
        assert "palette.setAttribute('role', 'dialog')" in js
        assert "paletteReturnFocus.focus()" in js
        assert "setAttribute('aria-expanded', 'true')" in js
        assert "setAttribute('aria-expanded', 'false')" in js
        assert "if (e.key === 'Tab')" in js
