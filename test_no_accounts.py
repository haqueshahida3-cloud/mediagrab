"""The withdrawn account feature must not remain reachable or advertised."""
import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.mark.parametrize('path', ['/account', '/api/auth/me'])
def test_removed_account_get_routes(path):
    with TestClient(app) as client:
        assert client.get(path).status_code == 404


@pytest.mark.parametrize('action', ['register', 'login', 'logout', 'forgot', 'reset', 'delete'])
def test_removed_account_mutations(action):
    with TestClient(app) as client:
        assert client.post('/api/auth/' + action, json={}).status_code == 404


def test_account_entry_points_are_removed():
    with TestClient(app) as client:
        html = client.get('/app').text
        assert 'href="/account"' not in html
        assert '/static/css/account.css' not in html
        assert '/static/js/account.js' not in html
        assert client.get('/static/js/account.js').status_code == 404
