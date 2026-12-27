"""Prism Glass shared delivery and accessible style contracts."""
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize('path', ['/', '/app', '/tools', '/feedback', '/privacy', '/dmca', '/transparency', '/faq', '/about'])
def test_prism_styles_delivered_everywhere(client, path):
    html = client.get(path).text
    assert settings.version == '11.0.0'
    assert f'/static/css/glass-511.css?v={settings.version}-motion2' in html
    assert html.index('/static/css/style.css') < html.index('/static/css/glass-511.css')


def test_styles_respect_accessibility_preferences(client):
    r = client.get('/static/css/glass-511.css')
    assert r.status_code == 200
    for feature in ['prefers-reduced-motion', 'prefers-reduced-transparency', 'forced-colors',
                    '[data-motion="reduce"]', '[data-theme="light"]', '[dir="rtl"]', ':focus-visible']:
        assert feature in r.text


def test_release_and_landing_rights_links(client):
    for path in ['/', '/app']:
        html = client.get(path).text
        assert 'Prism Glass' in html
        assert 'href="/transparency"' in html
        assert 'href="/dmca"' in html


def test_offline_shell_includes_prism(client):
    sw = client.get('/sw.js').text
    assert '/static/css/glass-511.css' in sw
    assert '/static/js/privacy.js' in sw


@pytest.mark.parametrize('path', ['/', '/app', '/tools', '/transparency'])
def test_transition_module_delivered(client, path):
    assert f'/static/js/transitions.js?v={settings.version}-motion2' in client.get(path).text


def test_transition_progressive_enhancement(client):
    source = client.get('/static/js/transitions.js').text
    assert 'prefers-reduced-motion: reduce' in source
    assert 'animation.cancel()' in source
    assert "typeof element.animate !== 'function'" in source
    assert "typeof IntersectionObserver === 'function'" in source
    # Entrance animations must not intercept navigation. Newer optional keyboard
    # launchers/workspace controls legitimately prevent arrow-key defaults.
    entrance = source.split('/* Prism sidebar controls:', 1)[0]
    assert 'preventDefault' not in entrance
    assert '/static/js/transitions.js' in client.get('/sw.js').text


def test_page_entrance_has_css_fallback_and_fresh_cache(client):
    css = client.get(f'/static/css/glass-511.css?v={settings.version}-motion2').text
    assert '@keyframes prism-workspace-enter' in css
    assert 'animation: prism-workspace-enter .55s' in css
    assert 'motion2' in client.get('/sw.js').text


def test_copyright_is_in_desktop_and_mobile_menus_not_main(client):
    html = client.get('/app').text
    assert html.count('<details class="creator-menu">') == 2
    main = html.split('<main id="main">', 1)[1].split('</main>', 1)[0]
    assert 'Respect copyright' not in main


@pytest.mark.parametrize('path', ['/', '/app', '/tools'])
def test_release_copy_lives_in_menu_not_page_body(client, path):
    html = client.get(path).text
    main = html.split('<main id="main">', 1)[1].split('</main>', 1)[0]
    assert 'glass-release' not in main
    assert 'Your media. A clearer workspace.' not in main
    assert html.count('<details class="creator-menu release-menu">') == 2
    assert 'Chapter clips, platform canvases and a recoverable queue — together in one place.' in html
