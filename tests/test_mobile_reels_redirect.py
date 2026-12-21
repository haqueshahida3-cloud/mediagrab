from fastapi.testclient import TestClient

from app.main import app


def test_mobile_reels_route_returns_visitors_to_workspace(monkeypatch):
    monkeypatch.delenv('MOBILE_LOGIN_ENABLED', raising=False)
    client = TestClient(app, follow_redirects=False)
    response = client.get('/reels', headers={'User-Agent': 'iPhone'})
    assert response.status_code == 302
    assert response.headers['location'] == '/app'
    assert response.headers['cache-control'] == 'no-store'


def test_mobile_reels_route_keeps_login_gate(monkeypatch, tmp_path):
    monkeypatch.setenv('MOBILE_LOGIN_ENABLED', '1')
    monkeypatch.setenv('MOBILE_AUTH_DATA_DIR', str(tmp_path))
    client = TestClient(app, follow_redirects=False)
    response = client.get('/reels', headers={'User-Agent': 'iPhone'})
    assert response.status_code == 302
    assert response.headers['location'] == '/login'


def test_desktop_reels_route_returns_visitors_to_workspace():
    client = TestClient(app, follow_redirects=False)
    response = client.get('/reels', headers={'User-Agent': 'Desktop Browser'})
    assert response.status_code == 302
    assert response.headers['location'] == '/app'
