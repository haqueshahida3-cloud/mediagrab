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
    assert settings.version == '5.1.1'
    assert '/static/css/glass-511.css?v=5.1.1' in html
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
    assert '/static/js/transitions.js?v=5.1.1' in client.get(path).text


def test_transition_progressive_enhancement(client):
    source = client.get('/static/js/transitions.js').text
    assert 'prefers-reduced-motion: reduce' in source
    assert 'animation.cancel()' in source
    assert "typeof element.animate !== 'function'" in source
    assert "typeof IntersectionObserver === 'function'" in source
    assert 'preventDefault' not in source
    assert '/static/js/transitions.js' in client.get('/sw.js').text
