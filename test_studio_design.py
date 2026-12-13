from fastapi.testclient import TestClient
from app.main import app


def test_sidebar_studio_assets_and_controls():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert '/static/css/studio-polish.css' in html
        assert 'studio=1' in html
        css=client.get('/static/css/studio-polish.css')
        assert css.status_code==200
        for text in ['prefers-reduced-transparency', ':focus-visible', '.studio-range-row', 'var(--text)', '44px']:
            assert text in css.text
        js=client.get('/static/js/transitions.js').text
        assert 'studioPresets' in js and 'syncStudio' in js
        assert 'aria-valuetext' in js
