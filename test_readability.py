"""Larger, discoverable support/legal content without breaking existing actions."""
import json
import re
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize('lang', ['en', 'bn'])
def test_footer_resource_links_and_actions(client, lang):
    html = client.get('/app', params={'lang': lang}).text
    footer = html.split('<footer class="footer">', 1)[1].split('</footer>', 1)[0]
    for path in ['/about', '/contact', '/api-docs', '/faq', '/privacy', '/terms', '/transparency', '/feedback', '/dmca']:
        assert f'href="{path}"' in footer
    assert f'mailto:{settings.contact_email}' in footer
    assert 'data-feedback="bug"' in footer
    assert 'data-privacy-open' in footer
    assert 'footerSupportTitle' in footer
    assert 'id="footerVersion"' in footer


@pytest.mark.parametrize('path', ['/about', '/contact', '/api-docs', '/faq', '/feedback', '/privacy', '/terms', '/transparency', '/dmca'])
def test_info_navigation_current_page_and_styles(client, path):
    html = client.get(path).text
    assert '/static/css/readability.css' in html
    assert 'class="container information-nav"' in html
    nav = html.split('class="container information-nav"', 1)[1].split('</nav>', 1)[0]
    assert f'href="{path}" aria-current="page"' in nav


def test_faq_visible_questions_match_structured_data(client):
    html = client.get('/faq').text
    scripts = re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
    data = next(json.loads(script) for script in scripts if json.loads(script).get('@type') == 'FAQPage')
    entries = data['mainEntity']
    assert len(entries) >= 18
    assert any('Privacy controls' in entry['name'] for entry in entries)
    assert any('403' in entry['name'] for entry in entries)
    for entry in entries:
        # The template escapes the same strings; count of visible native summaries matches.
        assert entry['acceptedAnswer']['text']
    main = html.split('<main id="main">')[1].split('</main>')[0]
    assert main.count('<summary>') == len(entries)


def test_faq_uses_configured_expiry(client, monkeypatch):
    monkeypatch.setattr(settings, 'file_ttl_minutes', 47)
    assert '47 minutes' in client.get('/faq').text
    assert '47 মিনিট' in client.get('/faq?lang=bn').text


def test_reading_styles_have_zoom_friendly_text_and_touch_targets(client):
    css = client.get('/static/css/readability.css').text
    assert '1.04rem' in css
    assert 'min-height: 44px' in css
    assert 'overflow-wrap: anywhere' in css
    assert '@media (max-width: 600px)' in css


def test_documentation_has_human_and_developer_entry_points(client):
    html = client.get('/api-docs').text
    for text in ['Documentation &amp; API', 'Choose your starting point', 'Reliable download workflow', 'Troubleshooting access errors', 'href="/api/docs"']:
        assert text in html


def test_landing_privacy_action_has_module_and_dialog(client):
    html = client.get('/').text
    assert 'data-privacy-open' in html
    assert '/static/js/privacy.js' in html
    assert 'id="modal"' in html
