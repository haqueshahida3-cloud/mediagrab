from fastapi.testclient import TestClient

from app.main import app


def test_mobile_reels_route_returns_visitors_to_workspace():
    client = TestClient(app, follow_redirects=False)
    response = client.get('/reels', headers={'User-Agent': 'iPhone'})
    assert response.status_code == 302
    assert response.headers['location'] == '/app'
    assert response.headers['cache-control'] == 'no-store'


def test_desktop_reels_route_remains_available():
    client = TestClient(app, follow_redirects=False)
    response = client.get('/reels', headers={'User-Agent': 'Desktop Browser'})
    assert response.status_code == 200
    assert 'MediaGrab Reels' in response.text
