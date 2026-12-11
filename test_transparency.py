"""Public reporting must not misrepresent missing measurements as zero incidents."""
import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize('path', ['/app', '/tools', '/feedback', '/privacy', '/dmca', '/transparency'])
def test_prominent_rights_notice_and_report_discovery(client, path):
    html = client.get(path).text
    assert '<details class="creator-menu">' in html
    main = html.split('<main id="main">', 1)[1].split('</main>', 1)[0]
    assert 'creator-notice' not in main
    assert 'A public link is not permission' in html
    assert 'href="/dmca"' in html
    assert 'href="/transparency"' in html
    assert html.index('creator-menu') < html.index('<main')


def test_report_honestly_marks_missing_data(client):
    response = client.get('/transparency')
    assert response.status_code == 200
    html = response.text
    for text in ['Public Transparency Report', '2026 Q3', '2026 Q4', 'Not published',
                 'In progress; not a final report', 'Awaiting publication', 'median first-response time',
                 'monitoring coverage', 'Privacy commitments', 'not an independent audit']:
        assert text in html
    assert '100% uptime' in html  # expressly disclaimed, not claimed as a measured result
    assert 'does not mean zero incidents, 100% uptime' in html
    assert '<th scope="col">' in html
    assert '<caption>' in html


def test_bengali_report_and_notice(client):
    html = client.get('/transparency?lang=bn').text
    assert 'পাবলিক ট্রান্সপারেন্সি রিপোর্ট' in html
    assert 'কপিরাইট ও নির্মাতার অধিকারকে সম্মান করুন' in html
    assert 'প্রকাশিত নয়' in html
    assert 'চলমান; চূড়ান্ত রিপোর্ট নয়' in html


def test_report_in_sitemap(client):
    assert '/transparency' in client.get('/sitemap.xml').text
