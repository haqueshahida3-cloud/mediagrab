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


def test_homepage_polish_targets_real_markup_and_zoom_controls():
    with TestClient(app) as client:
        css = client.get('/static/css/homepage-polish.css').text
        assert '.faq .ans' in css
        assert '.faq .faq-body' not in css
        assert '.aj-top { grid-template-columns: minmax(0, 1fr);' in css
        assert 'font-size: 1rem;' in css
        assert ':focus-visible' in css
        js = client.get('/static/js/dashboard-addon.js').text
        assert 'h = c.clientHeight || 172' in js


def test_hero_source_quality_copy_and_stable_name_row():
    with TestClient(app) as client:
        html = client.get('/app').text
        assert 'data-i18n="hero.trust1">Up to 8K' in html
        assert 'formats and quality available at the source' in html
        css = client.get('/static/css/homepage-polish.css').text
        assert 'min-inline-size: min(10ch, 100%)' in css
        assert '.hero-trust { display: grid;' in css
        strings = client.get('/static/js/i18n-v2.js').text
        assert 'উৎসে থাকা ফরম্যাট ও কোয়ালিটি' in strings


def test_download_workspace_tabs_and_description():
    with TestClient(app) as client:
        html = client.get('/app').text
        assert 'aria-labelledby="dockTitle"' in html
        assert 'id="dockTitle"' in html
        assert 'id="singleMode" aria-controls="urlForm" aria-selected="true" tabindex="0"' in html
        assert 'id="batchMode" aria-controls="batchForm" aria-selected="false" tabindex="-1"' in html
        assert 'aria-describedby="dockHint"' in html
        assert 'id="dockHint"' in html
        js = client.get('/static/js/app.js').text
        assert "b.setAttribute('aria-selected', String(selected))" in js
        assert "['ArrowLeft', 'ArrowRight', 'Home', 'End']" in js
