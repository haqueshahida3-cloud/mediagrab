import re
from fastapi.testclient import TestClient
from app.main import app


def test_guidelines_bilingual_longform_and_links():
    with TestClient(app) as client:
        for lang,title in [('en','Community Guidelines'),('bn','কমিউনিটি নির্দেশিকা')]:
            client.cookies.set('mg_lang',lang)
            response=client.get('/community-guidelines')
            assert response.status_code==200
            html=response.text
            assert title in html
            assert 'class="prose community-content"' in html
            content=html.split('class="prose community-content"',1)[1].split('</article>',1)[0]
            assert content.count('<section ')==12
            assert content.count('<li>')>=30
            ids=re.findall(r'<section id="([^"]+)"',content)
            assert len(set(ids))==12
            for id in ids:assert f'href="#{id}"' in html
            for path in ['/contact','/dmca','/feedback','/privacy','/terms']:
                assert f'href="{path}"' in html
            assert '/static/css/community-guidelines.css' in html
            assert 'aria-current="page"' in html
            assert len(re.sub('<[^>]+>',' ',content))>5000


def test_guidelines_discovery_sitemap_and_scoped_css():
    with TestClient(app) as client:
        html=client.get('/app').text
        assert html.count('href="/community-guidelines"')>=3
        assert '/static/css/community-guidelines.css' not in html
        assert '/community-guidelines' in client.get('/sitemap.xml').text
        assert client.get('/static/css/community-guidelines.css').status_code==200
        assert client.head('/community-guidelines').status_code==200
        assert not client.head('/community-guidelines').content
