from fastapi.testclient import TestClient
from app.main import app


def test_active_transfer_honest_progress_and_styles():
    with TestClient(app) as client:
        assert 'active-transfer.css?v=' in client.get('/app').text
        js=client.get('/static/js/app.js').text
        assert 'const featuredProgress = downloadProgress(j)' in js
        assert "const pctLabel = c.indet ? '…'" in js
        assert "j.status !== 'finished' ? ro.left || null : null" in js
        css=client.get('/static/css/active-transfer.css')
        assert css.status_code==200
        for rule in ['min-height:44px','focus-visible','prefers-reduced-motion','forced-colors','grid-template-columns:repeat(2,minmax(0,1fr))','var(--bg-elev)']:
            assert rule in css.text
