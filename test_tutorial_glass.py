"""Tutorial glass refresh preserves content, interactions and theme fallbacks."""
from fastapi.testclient import TestClient
from app.main import app


def test_glass_styles_and_existing_player_contract():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert '/static/css/tutorials.css?v=' in html and '-frost1' in html
        assert html.count('id="tutorialsModal"')==1
        assert 'data-tut-open' in html
        assert html.count('class="mg-tut-card mg-tut-featured"')==1
        assert html.count('class="mg-tut-card"')==4
        css=client.get('/static/css/tutorials.css').text
        for rule in ['blur(18px)', 'prefers-reduced-transparency', 'var(--text-2)',
                     '@media (max-width: 480px)', '@supports', '[data-motion="reduce"]']:
            assert rule in css
        assert '.mg-tutorials .mg-tut-cta' in css


def test_glass_styles_shared_on_information_pages():
    with TestClient(app) as client:
        html=client.get('/privacy').text
        assert '-frost1' in html
        assert 'id="tutorials"' in html
