from fastapi.testclient import TestClient
from app.main import app


def test_quality_glass_surfaces_and_accessibility():
    with TestClient(app) as client:
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            html=client.get('/app').text
            assert '/static/css/quality-glass.css?v=' in html
        response=client.get('/static/css/quality-glass.css')
        assert response.status_code==200
        css=response.text
        for selector in ['.rc-tabs','.rc-tab[aria-selected="true"]','.qchip[aria-pressed="true"]','.qsheet','.fmt-row','.fmt-size','.btn-dl']:
            assert selector in css
        for rule in ['min-height:44px','focus-visible','max-width:100%','prefers-reduced-motion','prefers-reduced-transparency','forced-colors','prism-constrained']:
            assert rule in css
        assert 'backdrop-filter:' not in css
        assert 'url(' not in css
