from fastapi.testclient import TestClient
from app.main import app


def test_adaptive_assets_viewports_and_preference_safety():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert 'adaptive-layout.js?v=' in html and 'adaptive-layout.css?v=' in html
        assert client.get('/app?layoutPreview=1').status_code==200
        js=client.get('/static/js/adaptive-layout.js').text
        assert "localStorage.setItem('mg.density'" in js
        assert "setItem('mg.prism.nav'" not in js
        assert "['Mobile · 390px','390']" in js
        assert 'dialog.showModal()' in js
        css=client.get('/static/css/adaptive-layout.css').text
        for rule in ['max-width:760px','min-width:761px','min-width:1101px','100dvh','min-height:44px','focus-visible']:
            assert rule in css
