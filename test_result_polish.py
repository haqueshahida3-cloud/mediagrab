from fastapi.testclient import TestClient
from app.main import app


def test_result_styles_and_quality_module_are_deployed():
    with TestClient(app) as client:
        assert '/static/css/result-polish.css' in client.get('/app').text
        assert client.get('/static/css/result-polish.css').status_code == 200
        assert client.get('/static/js/quality-label.js').status_code == 200
        js = client.get('/static/js/app.js').text
        assert 'aria-controls="resultPanel-${id}"' in js
        assert "const clear = val === 'all'" in js
        assert "const name = localDigits(qualityLabel(rung))" in js
