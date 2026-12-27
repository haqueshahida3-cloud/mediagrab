from pathlib import Path
from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_release_assets_versions_and_recovery_contracts():
    with TestClient(app) as client:
        assert settings.version=='11.0.0'
        html=client.get('/app').text
        assert f'stability-523.css?v={settings.version}' in html
        for file in ['core.js','app.js','reliability.js']:
            assert client.get('/static/js/'+file).status_code==200
        core=client.get('/static/js/core.js').text
        assert "method === 'GET' && transient(res.status) && _attempt < 2" in core
        assert "res.headers.get('Retry-After')) <= 60000" in core
        assert "signal?.removeEventListener('abort', abort)" in core
        js=client.get('/static/js/app.js').text
        assert 'jobActionsInFlight.has(id)' in js
        assert 'finally { jobActionsInFlight.delete(id); }' in js
        assert 'This link and format are already in the queue.' in js
        assert 'Audio only · may be converted' in js
        assert "recoveryHint(j.error_code || j.error" in js
        sw=client.get('/sw.js').text
        assert 'v523-stability1' in sw and 'reliability.js' in sw
        assert 'caches.delete' in sw
        assert 'localStorage.clear' not in sw
        assert 'indexedDB.deleteDatabase' not in sw


def test_mobile_performance_contracts():
    with TestClient(app) as client:
        css=client.get('/static/css/stability-523.css').text
        for rule in ['100dvh','max-height:500px','prism-constrained','prefers-reduced-transparency','forced-colors','min-height:44px','focus-visible']:
            assert rule in css
