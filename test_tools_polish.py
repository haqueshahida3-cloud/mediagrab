"""Media Tools visual enhancement wiring and accessible initial tab state."""
import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.mark.parametrize('lang', ['en', 'bn'])
def test_tools_workspace_markup(lang):
    with TestClient(app) as client:
        html = client.get('/tools', params={'lang': lang}).text
        assert '/static/css/tools-polish.css' in html
        for key in ['audio', 'image', 'frame', 'photos', 'meta']:
            assert f'id="toolTab-{key}" aria-controls="toolPanel-{key}"' in html
            assert f'aria-labelledby="toolTab-{key}"' in html
        assert html.count('aria-selected="true"') == 1
        assert 'tool-processing-note' in html
        assert client.get('/static/css/tools-polish.css').status_code == 200


def test_tools_tab_and_source_state_updates():
    with TestClient(app) as client:
        js = client.get('/static/js/tools.js').text
        assert "b.tabIndex = b.dataset.tool === name ? 0 : -1" in js
        assert "['ArrowLeft', 'ArrowRight', 'Home', 'End']" in js
        assert "x.setAttribute('aria-pressed', String(x === b))" in js
        assert 'class="seg" role="group"' in js
