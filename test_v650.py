from fastapi.testclient import TestClient
from app.main import app
from app.config import settings


def test_v650_workspace_tools_and_ui_contracts():
    with TestClient(app) as client:
        assert settings.version == '9.0.0'
        assert client.get('/static/js/workspace-tools.js').status_code == 200
        js = client.get('/static/js/app.js').text
        for marker in ['openBatchComposer', 'splitPastedLinks', 'createWorkspaceExport', 'parseWorkspaceImport', 'Format Advisor', 'highContrast', 'historyRetention']:
            assert marker in js
        html = client.get('/app').text
        assert 'v900professional1' in html
        sw = client.get('/sw.js').text
        assert 'v650studio1' in sw
        assert '/static/js/workspace-tools.js' in sw
