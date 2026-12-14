from fastapi.testclient import TestClient
from app.main import app


def test_studio_glass_theme_accessibility_and_fallbacks():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert 'studio-polish.css?v=' in html and '-studio2' in html
        response=client.get('/static/css/studio-polish.css')
        assert response.status_code==200
        css=response.text
        for rule in ['color-mix(in srgb,var(--bg-elev) 84%,transparent)', '-webkit-backdrop-filter: blur(16px)', 'prefers-reduced-transparency:reduce', 'forced-colors:active', 'html.prism-constrained', 'html[data-prism-quality="low"]', 'min-height: 44px', 'outline: 3px solid var(--a2)', 'button[aria-pressed="true"]']:
            assert rule in css
        assert 'url(' not in css
