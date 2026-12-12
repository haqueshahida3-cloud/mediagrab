import hashlib
import sqlite3
import time
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app import auth


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('AUTH_DB_PATH', str(tmp_path / 'accounts.sqlite3'))
    monkeypatch.setenv('AUTH_COOKIE_SECURE', 'true')
    monkeypatch.delenv('SMTP_HOST', raising=False)
    monkeypatch.delenv('AUTH_PUBLIC_URL', raising=False)
    with TestClient(app, base_url='https://accounts.example') as c:
        info = c.get('/api/auth/me')
        c.headers.update({'origin': 'https://accounts.example', 'x-csrf-token': info.json()['csrf_token']})
        yield c


def register(client, **updates):
    return client.post('/api/auth/register', json={'username':'tester', 'email':'User@example.com', 'password':'a unique long passphrase', 'terms':True, **updates})


def test_register_persist_login_logout_and_cookie_security(client):
    result=register(client)
    assert result.status_code == 200
    assert result.json()['user']['email']=='user@example.com'
    assert result.json()['user']['phone'] is None
    assert 'password' not in result.text
    cookies=result.headers['set-cookie'].lower()
    assert 'secure' in cookies and 'httponly' in cookies and 'samesite=lax' in cookies
    assert 'max-age' not in cookies
    assert client.get('/api/auth/me').json()['user']['username']=='tester'
    with auth.database() as con:
        stored=con.execute('SELECT password FROM users').fetchone()[0]
        token=con.execute('SELECT token FROM sessions').fetchone()[0]
        assert stored != 'a unique long passphrase' and ':' in stored
        assert token != client.cookies.get('__Host-mg_session')
    assert client.post('/api/auth/logout',json={}).status_code==200
    assert client.get('/api/auth/me').json()['user'] is None
    result=client.post('/api/auth/login',json={'identity':'TESTER','password':'a unique long passphrase','remember':True})
    assert result.status_code==200 and 'max-age=2592000' in result.headers['set-cookie'].lower()
    assert register(client).status_code==409


def test_csrf_origin_and_validation(client):
    assert client.post('/api/auth/logout',json={},headers={'x-csrf-token':'wrong'}).status_code==403
    assert client.post('/api/auth/logout',json={},headers={'origin':'https://evil.example'}).status_code==403
    assert register(client,password='short').status_code==422
    assert register(client,email='not-email').status_code==422
    assert register(client,terms=False).status_code==422
    assert register(client,phone='bad<script>').status_code==422
    assert register(client,phone='+880 123456789').status_code==200


def test_bad_login_and_rate_limit(client):
    for _ in range(8):
        response=client.post('/api/auth/login',json={'identity':'missing','password':'invalid'})
        assert response.status_code==401
    response=client.post('/api/auth/login',json={'identity':'missing','password':'invalid'})
    assert response.status_code==429
    assert 'retry-after' in response.headers


def test_expired_session_is_not_authenticated(client):
    register(client)
    with auth.database() as con: con.execute('UPDATE sessions SET expires=0')
    assert client.get('/api/auth/me').json()['user'] is None


def test_unconfigured_reset_is_explicit(client):
    register(client)
    response=client.post('/api/auth/forgot',json={'email':'user@example.com'})
    assert response.status_code==503
    assert 'not configured' in response.text


def test_reset_email_token_single_use_and_session_revocation(client,monkeypatch):
    sent=[]
    class SMTP:
        def __init__(self,*a,**kw): pass
        def __enter__(self): return self
        def __exit__(self,*a): pass
        def starttls(self,**kw): pass
        def send_message(self,message): sent.append(message)
    monkeypatch.setenv('SMTP_HOST','smtp.example')
    monkeypatch.setenv('SMTP_FROM','support@example.com')
    monkeypatch.setenv('AUTH_PUBLIC_URL','https://accounts.example')
    monkeypatch.setattr(auth.smtplib,'SMTP',SMTP)
    register(client)
    response=client.post('/api/auth/forgot',json={'email':'user@example.com'})
    assert response.status_code==200 and len(sent)==1
    token=sent[0].get_content().split('#reset=')[1].split()[0]
    assert token not in response.text
    with auth.database() as con:
        assert con.execute('SELECT token FROM resets').fetchone()[0]==hashlib.sha256(token.encode()).hexdigest()
    assert client.post('/api/auth/reset',json={'token':token,'password':'new unique long password'}).status_code==200
    assert client.get('/api/auth/me').json()['user'] is None
    assert client.post('/api/auth/reset',json={'token':token,'password':'another long password'}).status_code==400
    assert client.post('/api/auth/login',json={'identity':'tester','password':'a unique long passphrase'}).status_code==401
    assert client.post('/api/auth/login',json={'identity':'user@example.com','password':'new unique long password'}).status_code==200


def test_unknown_reset_response_matches_and_no_secret_leak(client,monkeypatch):
    monkeypatch.setenv('SMTP_HOST','smtp.example')
    monkeypatch.setenv('SMTP_FROM','support@example.com')
    monkeypatch.setenv('AUTH_PUBLIC_URL','https://accounts.example')
    response=client.post('/api/auth/forgot',json={'email':'unknown@example.com'})
    assert response.status_code==200
    assert 'if' in response.text.lower()


def test_delete_account_requires_password_and_revokes_sessions(client):
    register(client)
    assert client.post('/api/auth/delete',json={'password':'wrong'}).status_code==401
    assert client.post('/api/auth/delete',json={'password':'a unique long passphrase'}).status_code==200
    assert client.get('/api/auth/me').json()['user'] is None
    with auth.database() as con:
        assert con.execute('SELECT COUNT(*) FROM users').fetchone()[0]==0
        assert con.execute('SELECT COUNT(*) FROM sessions').fetchone()[0]==0


def test_expired_reset_is_rejected(client):
    register(client)
    token = 'x' * 43
    with auth.database() as con:
        user_id = con.execute('SELECT id FROM users').fetchone()[0]
        con.execute('INSERT INTO resets VALUES (?,?,?)', (auth.digest(token), user_id, int(time.time()) - 1))
    assert client.post('/api/auth/reset',json={'token':token,'password':'another long passphrase'}).status_code==400


def test_mail_failure_does_not_claim_delivery_or_leave_usable_token(client,monkeypatch):
    class BrokenSMTP:
        def __init__(self,*a,**kw): raise OSError('mail unavailable')
    monkeypatch.setenv('SMTP_HOST','smtp.example')
    monkeypatch.setenv('SMTP_FROM','support@example.com')
    monkeypatch.setenv('AUTH_PUBLIC_URL','https://accounts.example')
    monkeypatch.setattr(auth.smtplib,'SMTP',BrokenSMTP)
    register(client)
    result=client.post('/api/auth/forgot',json={'email':'user@example.com'})
    assert result.status_code==200
    assert 'if' in result.json()['message'].lower()
    with auth.database() as con: assert con.execute('SELECT COUNT(*) FROM resets').fetchone()[0]==0
