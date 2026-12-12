"""Settings enhancement wiring and non-destructive reset safeguard."""
from fastapi.testclient import TestClient
from app.main import app


def test_settings_polish_assets_and_sections():
    with TestClient(app) as client:
        assert '/static/css/settings-polish.css' in client.get('/app').text
        assert client.get('/static/css/settings-polish.css').status_code == 200
        js = client.get('/static/js/app.js').text
        for key in ['downloads', 'appearance', 'privacy', 'help']:
            assert f'id="settings-{key}"' in js
        assert 'aria-describedby="settingDesc-${key}"' in js
        assert 'aria-pressed="${(s.favorites || []).includes(p)}"' in js
        assert "if (!window.confirm(t('settings.resetConfirm'))) return;" in js
        assert "!('Notification' in window)" in js
        strings = client.get('/static/js/i18n-v2.js').text
        assert strings.count("'settings.resetConfirm':") == 2
        assert strings.count("'settings.clearRecords':") == 2
