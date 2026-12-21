from fastapi.testclient import TestClient
from app.main import app
from app.config import settings
from app.media import build_playlist


def test_playlist_keeps_positions_and_reports_only_known_unavailable():
    result = build_playlist({'entries':[{'title':'One','url':'https://youtube.com/watch?v=one'}, None, {'title':'Three'}, {'title':'[Private video]','availability':'private'}]}, 'https://youtube.com/playlist?list=test')
    assert [e['index'] for e in result['entries']] == [1,3,4]
    assert not result['entries'][1]['unavailable']
    assert result['entries'][2]['unavailable']


def test_v622_assets_and_contracts():
    with TestClient(app) as client:
        assert settings.version == '10.0.0'
        assert client.get('/static/js/collection-controls.js').status_code == 200
        js=client.get('/static/js/app.js').text
        for marker in ['togglePendingQueue','data-pmove','showReleaseDiagnostics','installGalleryFilter','installPlaylistControls']:
            assert marker in js
        assert 'items: items.length === visual.length ? [] : items' not in js
        assert 'v622collections1' in client.get('/sw.js').text
