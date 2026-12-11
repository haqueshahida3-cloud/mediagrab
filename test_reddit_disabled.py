"""Reddit must not remain downloadable through hidden/generic routes or cached jobs."""
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.detect import analyze
from app.jobs import manager, Job
from app.utils import InvalidURL, validate_public_url

URLS = ['https://www.reddit.com/r/oscarmoments/s/8SgUajAqLk',
        'https://redd.it/abc123', 'https://i.redd.it/photo.jpg', 'https://v.redd.it/abc123']


@pytest.mark.parametrize('url', URLS)
def test_reddit_refused_before_dns_or_extraction(url):
    with patch('app.utils.socket.getaddrinfo') as dns:
        with pytest.raises(InvalidURL, match='no longer supported'):
            validate_public_url(url)
        dns.assert_not_called()
    with pytest.raises(InvalidURL):
        analyze(url)


def test_no_public_support_claims_or_menu_links():
    with TestClient(app) as client:
        for lang in ['en', 'bn']:
            html = client.get('/platforms', params={'lang': lang}).text
            assert 'Reddit' not in html
            assert '/platforms#reddit' not in html
            assert 'id="pinterest"' in html
        assert 'reddit' not in client.get('/api/config').json()['platforms']


@pytest.mark.parametrize('kind', ['video', 'gallery', 'audio'])
def test_download_endpoint_refuses_reddit(kind):
    with TestClient(app) as client, patch.object(manager, 'create') as create:
        response = client.post('/api/download', json={'url': URLS[0], 'kind': kind, 'quality': 'mp3-320' if kind == 'audio' else 'best'})
        assert response.status_code == 400
        assert 'no longer supported' in response.json()['error']
        create.assert_not_called()


def test_job_creation_cannot_bypass_policy():
    with pytest.raises(InvalidURL):
        manager.create(url=URLS[0])


def test_recovered_job_stops_before_downloading():
    job = Job(id='d'*16, url=URLS[0], platform='reddit', kind='video', quality='best', options={}, client_ip='test')
    with patch.object(manager, '_download') as download:
        manager._run(job, job.run_token)
        download.assert_not_called()
        assert job.status == 'error'
        assert job.error_code == 'unsupported_platform'
