from fastapi.testclient import TestClient
from app.main import app


def test_platform_reference_glass_and_table_accessibility():
    with TestClient(app) as client:
        for lang in ['en','bn']:
            client.cookies.set('mg_lang',lang)
            html=client.get('/platforms').text
            assert '/static/css/platforms-glass.css' in html
            assert 'role="region" tabindex="0" aria-labelledby="platformComparisonTitle" aria-describedby="platformScrollHint"' in html
            assert html.count('scope="col"')==6
            assert html.count('scope="row"')==5
            assert '<caption class="pf-caption">' in html
            for id in ['qualityTitle','limitsTitle','platformComparisonTitle','platformScrollHint']:
                assert f'id="{id}"' in html
            assert 'href="/app"' in html
        assert '/static/css/platforms-glass.css' not in client.get('/app').text
        css=client.get('/static/css/platforms-glass.css')
        assert css.status_code==200
        for rule in ['overflow-x:auto','min-width:800px','prefers-reduced-transparency','forced-colors','prism-constrained','focus-visible','grid-template-columns:minmax(0,1fr)']:
            assert rule in css.text
