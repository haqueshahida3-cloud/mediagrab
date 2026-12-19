from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v640_assets_and_contracts():
    with TestClient(app) as client:
        assert settings.version == '9.0.0'
        assert client.get('/static/js/smart-collections.js').status_code == 200
        assert client.get('/static/js/batch-scheduler.js').status_code == 200
        assert client.get('/static/js/virtual-list.js').status_code == 200
        assert client.get('/static/js/dedupe.js').status_code == 200
        assert client.get('/static/js/workspace-tools.js').status_code == 200
        js = client.get('/static/js/app.js').text
        for marker in ['renderCollections', 'applyAutomation', 'findDuplicateGroups', 'mountVirtualList', 'loadScheduler']:
            assert marker in js
        html = client.get('/app').text
        assert 'data-dtab="collections"' in html
        assert 'id="collectionsPanel"' in html
        assert 'workspace-tools.js' in js
        assert 'Batch Composer' in js
        assert 'Format Advisor' in js
        assert 'v900professional1' in html
        assert 'v640workspace1' in client.get('/sw.js').text
        # previous release suffixes are still present in the cache chain
        assert 'v622collections1' in client.get('/sw.js').text
