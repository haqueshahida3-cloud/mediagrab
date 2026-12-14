from fastapi.testclient import TestClient
from app.main import app


def test_preview_glass_accessible_surfaces():
    with TestClient(app) as client:
        assert 'preview-glass.css?v=' in client.get('/app').text
        response=client.get('/static/css/preview-glass.css')
        assert response.status_code==200
        for text in ['.creator-card','.ip-brightness','focus-visible','min-height:44px','prefers-reduced-transparency','forced-colors','prism-constrained']:
            assert text in response.text
        js=client.get('/static/js/inline-preview.js').text
        assert 'stage.style.filter = adjustable' in js
        assert 'Does not change the downloaded file' in js
        assert "stage.querySelector('video, iframe, img')" in js
