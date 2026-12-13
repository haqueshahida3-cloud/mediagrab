from fastapi.testclient import TestClient
from app.main import app
from app.account import from_ytdlp, make


def test_creator_profile_metrics_are_not_post_metrics():
    account = from_ytdlp({'uploader':'Example','uploader_id':'example','uploader_follower_count':120,
                         'uploader_following_count':40,'like_count':999,'view_count':1000}, 'twitter')
    assert account['followers'] == 120
    assert account['following'] == 40
    assert 'like_count' not in account
    assert 'view_count' not in account
    missing = make('instagram', name='Example')
    assert missing['followers'] is None and missing['following'] is None


def test_creator_asset_and_result_integration():
    with TestClient(app) as client:
        assert client.get('/static/js/creator-card.js').status_code == 200
        js=client.get('/static/js/app.js').text
        assert js.count('accountHtml(d.account, d)') == 2
        assert 'return creatorCard(a, media,' in js
        assert client.get('/account').status_code == 404
