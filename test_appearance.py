from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.mark.parametrize('path', ['/', '/app', '/tools', '/platforms'])
def test_appearance_assets_delivered(path):
    with TestClient(app) as client:
        html = client.get(path).text
        assert '/static/css/appearance.css' in html
        assert 'id="modal"' in html
        assert client.get('/static/js/appearance-data.js').status_code == 200
        for number in ['001', '050', '250', '500']:
            response = client.get(f'/static/wallpapers/prism-{number}.svg')
            assert response.status_code == 200
            assert 'width="3840" height="2160"' in response.text
