from fastapi.testclient import TestClient
from app.main import app


def test_desktop_drop_assets_and_integration():
    with TestClient(app) as client:
        html = client.get('/tools').text
        assert 'id="desktopFileDrop"' in html
        assert client.get('/static/js/file-drop.js').status_code == 200
        js = client.get('/static/js/tools.js').text
        assert 'desktopDrop(window' in js
        assert 'fileHandlers.get(currentTool)?.(files)' in js
        assert "if (currentTool === 'photos')" in js
        assert 'const checked = validateFiles' in js
