"""Workspace redesign keeps guest download and accessibility contracts intact."""
from fastapi.testclient import TestClient
from app.main import app


def test_workspace_home_and_controls():
    with TestClient(app) as client:
        html = client.get('/app').text
        assert 'aria-labelledby="workspaceGuideTitle"' in html
        assert html.count('class="workspace-step-number"') == 3
        assert '/static/css/workspace-design.css' in html
        for element in ['urlForm','urlInput','pasteBtn','fetchBtn','batchForm','batchInput','singleMode','batchMode','result','activeJobSlot']:
            assert f'id="{element}"' in html
        assert 'aria-describedby="dockHint"' in html
        assert 'role="tablist"' in html
        assert '/how-to-use' in html
        assert 'id="login' not in html
        css = client.get('/static/css/workspace-design.css')
        assert css.status_code == 200
        assert 'var(--bg-elev)' in css.text
        assert '@media (max-width: 540px)' in css.text
        assert 'html[dir="rtl"]' in css.text


def test_workspace_styles_do_not_load_on_information_pages():
    with TestClient(app) as client:
        assert '/static/css/workspace-design.css' not in client.get('/privacy').text
