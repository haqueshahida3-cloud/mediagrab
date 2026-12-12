import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.mark.parametrize('lang', ['en', 'bn'])
def test_account_ui_optional_phone_and_api_submission(lang):
    with TestClient(app) as client:
        html = client.get('/account', params={'lang': lang}).text
        assert 'noindex, nofollow' in html
        assert 'index,follow,max-image' not in html
        assert 'id="signupPhone" type="tel"' in html
        phone = html.split('id="signupPhone"', 1)[1].split('>', 1)[0]
        assert 'required' not in phone
        assert 'data-account-form="signup"' in html
        assert html.count('type="submit" disabled') == 3
        assert client.post('/account', data={'password': 'not-a-real-secret'}).status_code == 405
        assert 'UI preview' not in html
        assert 'no account, session or reset email' not in html
        assert client.get('/static/js/account.js').status_code == 200
        assert client.get('/static/css/account.css').status_code == 200
        assert 'href="/account"' in client.get('/app').text


def test_account_guidance_is_accessible():
    with TestClient(app) as client:
        html = client.get('/account').text
        for id in ['passwordLengthMeter', 'passwordMatch', 'signinCaps', 'signupCaps']:
            assert f'id="{id}"' in html
        assert 'data-password-toggle="signupConfirm"' in html
        assert 'aria-describedby="passwordMatch"' in html
        assert 'href="/contact"' in html
