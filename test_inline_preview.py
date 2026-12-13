from fastapi.testclient import TestClient
from app.main import app


def test_inline_preview_asset_and_lifecycle_wiring():
    with TestClient(app) as client:
        js=client.get('/static/js/app.js').text
        assert "from './inline-preview.js'" in js
        assert 'attachInlinePreview(null, d)' in js
        assert 'attachInlinePreview(thumb, d, { reduced: motionReduced })' in js
        assert client.get('/static/js/inline-preview.js').status_code==200
        player=client.get('/static/js/inline-preview.js').text
        assert 'player requested' in player
        assert 'Autoplay was blocked' in player
        assert 'navigator.connection?.saveData' in player


def test_photo_fullscreen_wiring():
    with TestClient(app) as client:
        js = client.get('/static/js/app.js').text
        assert 'attachPhotoFullscreen' in js
        assert 'id="lbFullscreen"' in js
        core = client.get('/static/js/core.js').text
        assert 'document.fullscreenElement === m' in core
