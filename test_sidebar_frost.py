from fastapi.testclient import TestClient
from app.main import app


def test_sidebar_frost_routes_semantics_and_fallbacks():
    with TestClient(app) as client:
        for path in ['/app','/platforms','/connectors']:
            html=client.get(path).text
            assert 'sidebar-frost.css?v=' in html
            assert 'class="sidebar-window-dots" aria-hidden="true"' in html
            assert 'id="sideNav"' in html and 'id="mobileMenu"' in html
            assert 'href="/connectors"' not in html
            assert 'rgba(30,43,78,.72)' not in html
        css=client.get('/static/css/sidebar-frost.css')
        assert css.status_code==200
        for rule in ['data-nav-compact','--prism-glass','focus-visible','min-height:48px','prefers-reduced-transparency','forced-colors','prism-constrained']:
            assert rule in css.text
