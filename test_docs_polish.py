import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


@pytest.mark.parametrize('lang', ['en', 'bn'])
def test_documentation_workspace_origin_and_assets(lang, monkeypatch):
    monkeypatch.setattr(settings, 'public_base_url', 'https://mediagrab-xxxx.onrender.com')
    with TestClient(app, base_url='https://docs.example') as client:
        html = client.get('/api-docs', params={'lang': lang}).text
        assert 'curl -s -X POST https://docs.example/api/info' in html
        assert '<code>https://docs.example</code>' in html
        assert 'id="endpointFilter"' in html
        assert 'id="endpointTable"' in html
        assert 'aria-controls="endpointTable"' in html
        for key in ['endpoints', 'video', 'photos', 'convert', 'workflow', 'errors', 'limits']:
            assert f'href="#docs-{key}"' in html
            assert f'id="docs-{key}"' in html
        assert client.get('/static/css/docs-polish.css').status_code == 200
        assert client.get('/static/js/docs.js').status_code == 200
