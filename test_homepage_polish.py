"""Screenshot-driven homepage layout and asset wiring regressions."""
from fastapi.testclient import TestClient
from app.main import app


def test_homepage_has_one_three_step_guide():
    with TestClient(app) as client:
        html = client.get('/app').text
        how = html.split('id="how"', 1)[1].split('</section>', 1)[0]
        assert how.count('class="step"') == 3
        assert 'class="guide-steps"' not in how
        assert 'href="/how-to-use"' in how
        assert '/static/css/homepage-polish.css' in html
        css = client.get('/static/css/homepage-polish.css')
        assert css.status_code == 200
        assert 'grid-template-columns: minmax(0, 1fr) auto' in css.text


def test_dashboard_controls_and_bilingual_idle_state():
    with TestClient(app) as client:
        js = client.get('/static/js/dashboard-addon.js').text
        assert 'class="mgda-btn" id="mgdaRefresh"' in js
        assert 'class="mgda-btn mgda-icon-btn" id="mgdaRefresh"' not in js
        assert js.count('speedIdle:') == 2
        assert 'if (idle) return;' in js
        assert 'id="mgdaGraphEmpty"' in js
