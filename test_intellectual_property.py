import re
from fastapi.testclient import TestClient
from app.main import app


def test_ip_policy_content_and_word_count():
    with TestClient(app) as client:
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            response=client.get('/intellectual-property')
            assert response.status_code == 200
            html=response.text
            article=html.split('<article class="prose community-content" lang="en">',1)[1].split('</article>',1)[0]
            paragraphs=re.findall(r'<p>(.*?)</p>',article,re.S)
            assert len(paragraphs)==12
            assert sum(len(p.split()) for p in paragraphs)==1100
            ids=re.findall('<section id="([^"]+)"',article)
            assert len(set(ids))==12
            for id in ids:assert f'href="#{id}"' in html
            assert 'English policy text' in html
            assert 'datetime="2026-12-11"' in html
            for path in ['dmca','contact','terms','privacy','community-guidelines']:
                assert f'href="/{path}"' in html
            for term in ['DRM','Creative Commons','trademark','counter-notices','session cookies','open-source','No fixed response deadline']:
                assert term in article
            assert 'community-guidelines.css' in html
            assert 'aria-current="page"' in html


def test_ip_policy_discovery_and_head():
    with TestClient(app) as client:
        assert client.get('/app').text.count('href="/intellectual-property"')>=3
        assert '/intellectual-property' in client.get('/sitemap.xml').text
        response=client.head('/intellectual-property')
        assert response.status_code==200 and not response.content
