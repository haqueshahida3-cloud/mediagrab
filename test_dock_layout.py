from fastapi.testclient import TestClient
from app.main import app


def test_compact_dock_asset_contract():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert 'studio=1&dock=2' in html
        css=client.get('/static/css/glass-511.css').text
        for rule in ['grid-template-columns:repeat(6,minmax(0,1fr))','text-overflow:ellipsis','env(safe-area-inset-bottom,0px)','min-height:56px','outline:3px solid var(--a2)']:
            assert rule in css
        js=client.get('/static/js/transitions.js').text
        assert "label.className='prism-dock-caption'" in js
        assert "window.addEventListener('hashchange',markCurrent)" in js
        assert "window.addEventListener('popstate',markCurrent)" in js
