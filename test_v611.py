from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_polish_release_assets_and_contracts():
    with TestClient(app) as client:
        assert settings.version == '11.0.0'
        assert client.get('/static/js/polish.js').status_code == 200
        js = client.get('/static/js/app.js').text
        for marker in ['historySearch','historyPlatform','historyType','exportHistory','deleteAllHistory','qualityPreference','slowInfoTimer','TimeoutError','canonicalLink(url)']:
            assert marker in js
        assert "force: true" in js
        assert 'v611polish1' in client.get('/sw.js').text
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            assert client.get('/app').status_code == 200
