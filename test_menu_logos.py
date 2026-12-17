from fastapi.testclient import TestClient
from app.main import app


def test_menu_icons_brands_and_removed_connector_entry():
    with TestClient(app) as client:
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            html=client.get('/app').text
            assert 'href="/connectors"' not in html
            for brand in ['youtube','facebook','instagram','tiktok','pinterest','twitter']:
                assert html.count(f'data-brand="{brand}"')>=2
                assert f'menu-brand-{brand}' in html
            assert html.count('class="menu-glyph')>=40
            assert 'href="/privacy"' in html and 'href="/dmca"' in html
        css=client.get('/static/css/sidebar-frost.css').text
        assert '.side-link .menu-glyph { display:inline-grid; }' in css
