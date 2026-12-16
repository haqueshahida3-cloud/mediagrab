from fastapi.testclient import TestClient
from app.main import app


def test_connectors_bilingual_honest_card_and_logo():
    with TestClient(app) as client:
        for lang,title,status in [('en','Third-Party App Connectors','Planned · Not available yet'),('bn','থার্ড-পার্টি অ্যাপ কানেক্টর','পরিকল্পিত · এখনও উপলব্ধ নয়')]:
            client.cookies.set('mg_lang',lang)
            response=client.get('/connectors')
            assert response.status_code==200
            html=response.text
            assert title in html and status in html
            assert 'id="driveTitle">Google Drive</h3>' in html
            assert 'viewBox="0 0 50 50"' in html
            assert 'href="#drive-details"' in html and 'id="drive-details"' in html
            assert 'aria-describedby="driveStatus driveSummary"' in html
            assert '/static/css/connectors.css' in html
            assert 'href="/privacy"' in html and 'href="/contact"' in html
            assert 'accounts.google.com' not in html
            assert '<form' not in html
        html=client.get('/app').text
        assert html.count('href="/connectors"')>=2
        assert '/static/css/connectors.css' not in html
        assert '/connectors' in client.get('/sitemap.xml').text
        assert client.head('/connectors').status_code==200
        assert client.get('/static/css/connectors.css').status_code==200
