from fastapi.testclient import TestClient
from app.main import app


def test_unified_glass_home_only_and_coverage():
    with TestClient(app) as client:
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            html=client.get('/app').text
            assert '/static/css/unified-glass.css?v=' in html
            for id in ['settingsPanel','themeMenu','urlInput','fetchBtn']:
                assert f'id="{id}"' in html
        assert '/static/css/unified-glass.css' not in client.get('/platforms').text
        response=client.get('/static/css/unified-glass.css')
        assert response.status_code==200
        css=response.text
        for selector in ['.hero-dock','.mgda-card','.mgda-panel','.premium-feature','.qcard','.pcard','.step','.tool-card','.faq details','.footer-glass','#themeMenu','#settingsPanel','.tp-card','.set-row']:
            assert selector in css
        for rule in ['prefers-reduced-transparency','forced-colors','prism-constrained','data-prism-quality="low"','focus-visible','min-height:44px','--ug-panel:var(--bg-elev)','backdrop-filter:blur(14px)']:
            assert rule in css
        assert 'url(' not in css and '@keyframes' not in css
