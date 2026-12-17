from fastapi.testclient import TestClient
from app.main import app


def test_format_ticket_versions_source_labels_and_layout():
    with TestClient(app) as client:
        assert 'quality-glass.css?v=' in client.get('/app').text
        assert '-qualityglass2' in client.get('/app').text
        js=client.get('/static/js/app.js').text
        assert "'সাইজ অজানা' : 'Size unknown'" in js
        assert "'আনুমানিক সাইজ' : 'Estimated size'" in js
        assert 'format-ticket${v === d.video[0]' in js
        assert 'renderDownloadProgress(job,' in js
        css=client.get('/static/css/quality-glass.css').text
        for rule in ['.format-ticket.is-recommended','.format-ticket.is-hit','.format-ticket .dl-monitor-host','max-width:400px','forced-colors:active']:
            assert rule in css
