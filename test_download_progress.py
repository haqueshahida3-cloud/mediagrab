from fastapi.testclient import TestClient
from app.main import app


def test_progress_assets_and_live_row_wiring():
    with TestClient(app) as client:
        assert 'download-progress.css?v=' in client.get('/app').text
        js=client.get('/static/js/app.js').text
        assert "btn.closest('.fmt-row')" in js
        assert 'renderDownloadProgress(job,' in js
        assert "monitor.hidden=!job" in js
        assert client.get('/static/js/download-progress.js').status_code==200
        css=client.get('/static/css/download-progress.css').text
        assert 'prefers-reduced-motion' in css and 'forced-colors' in css
