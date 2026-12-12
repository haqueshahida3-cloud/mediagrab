"""Local account authentication. SQLite must live on a persistent, single-host volume.
Passwords use salted scrypt; only hashes of opaque session/reset tokens are stored.
"""
from __future__ import annotations
import hashlib
import hmac
import logging
import os
from pathlib import Path
import re
import secrets
import smtplib
import sqlite3
import time
from contextlib import contextmanager
from email.message import EmailMessage
from urllib.parse import urlsplit
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from .config import settings

router = APIRouter(prefix='/api/auth', tags=['accounts'])
log = logging.getLogger(__name__)

def secure():
    return os.getenv('AUTH_COOKIE_SECURE', 'true').lower() != 'false'

def cookie(kind):
    return ('__Host-' if secure() else '') + 'mg_' + kind

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

@contextmanager
def database():
    path = Path(os.getenv('AUTH_DB_PATH', str(settings.data_dir / 'accounts.sqlite3')))
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    con = sqlite3.connect(str(path), timeout=10)
    try:
        os.chmod(path, 0o600)
        con.row_factory = sqlite3.Row
        con.execute('PRAGMA foreign_keys=ON')
        con.execute('PRAGMA journal_mode=WAL')
        con.executescript('''
        CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
          email TEXT NOT NULL UNIQUE, phone TEXT, password TEXT NOT NULL, created INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS resets (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS auth_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
        ''')
        now = int(time.time())
        for table in ('sessions', 'resets', 'auth_limits'):
            con.execute(f'DELETE FROM {table} WHERE expires <= ?', (now,))
        con.commit()
        yield con
        con.commit()
    finally:
        con.close()

def password_hash(password):
    salt = secrets.token_bytes(16)
    hashed = hashlib.scrypt(password.encode(), salt=salt, n=32768, r=8, p=3, dklen=32, maxmem=64 * 1024 * 1024)
    return salt.hex() + ':' + hashed.hex()

def password_matches(password, stored):
    salt, expected = stored.split(':')
    actual = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=3, dklen=32, maxmem=64 * 1024 * 1024)
    return hmac.compare_digest(actual.hex(), expected)

# Equal-cost password work for unknown identities, without a database bootstrap dependency.
DUMMY_HASH = '00' * 16 + ':' + '00' * 32

def public_user(row):
    return {key: row[key] for key in ('id', 'username', 'email', 'phone')}

def current_user(request):
    token = request.cookies.get(cookie('session'), '')
    if not token or len(token) > 128:
        return None
    with database() as con:
        return con.execute('SELECT users.* FROM users JOIN sessions ON users.id=sessions.user_id WHERE sessions.token=? AND sessions.expires>?', (digest(token), int(time.time()))).fetchone()

def csrf(request: Request):
    # Custom header + host-only HttpOnly double-submit cookie; reject foreign origins.
    origin = request.headers.get('origin')
    expected = str(request.base_url).rstrip('/')
    allowed = {expected}
    for base in (settings.public_base_url, os.getenv('AUTH_PUBLIC_URL', '')):
        parsed = urlsplit(base)
        if parsed.scheme in ('http', 'https') and parsed.netloc:
            allowed.add(parsed.scheme + '://' + parsed.netloc)
    if origin not in allowed:
        raise HTTPException(403, 'Invalid request origin')
    a = request.cookies.get(cookie('csrf'), '')
    b = request.headers.get('x-csrf-token', '')
    if not a or len(a) > 128 or not hmac.compare_digest(a.encode(), b.encode()):
        raise HTTPException(403, 'Refresh the account page and try again')

def rate(request, action, identity=''):
    ip = request.client.host if request.client else 'unknown'
    if settings.trust_proxy:
        ip = request.headers.get('x-forwarded-for', ip).split(',')[0].strip()
    now = int(time.time())
    keys = [(f'{action}:ip:{ip}', 30, 900)]
    if identity:
        keys.append((f'{action}:identity:{identity.casefold()}', 8 if action == 'login' else 4, 900))
    with database() as con:
        con.execute('BEGIN IMMEDIATE')
        for raw, limit, window in keys:
            key = digest(raw)
            row = con.execute('SELECT count, expires FROM auth_limits WHERE key=?', (key,)).fetchone()
            if row and row['count'] >= limit:
                raise HTTPException(429, 'Too many account attempts. Try later.', headers={'Retry-After': str(max(1, row['expires'] - now))})
            con.execute('INSERT INTO auth_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1', (key, now + window))

def response(data):
    return JSONResponse(data, headers={'Cache-Control': 'no-store', 'Pragma': 'no-cache'})

def set_cookie(res, kind, value, max_age=None):
    res.set_cookie(cookie(kind), value, max_age=max_age, httponly=True, secure=secure(), samesite='lax', path='/')

def session_response(request, user, remember):
    token = secrets.token_urlsafe(32)
    ttl = 30 * 86400 if remember else 12 * 3600
    with database() as con:
        con.execute('BEGIN IMMEDIATE')
        current = con.execute('SELECT password FROM users WHERE id=?', (user['id'],)).fetchone()
        if not current or current['password'] != user['password']:
            raise HTTPException(401, 'Password changed. Sign in again.')
        con.execute('DELETE FROM sessions WHERE token=?', (digest(request.cookies.get(cookie('session'), '')),))
        con.execute('INSERT INTO sessions VALUES (?,?,?)', (digest(token), user['id'], int(time.time()) + ttl))
    res = response({'ok': True, 'user': public_user(user)})
    set_cookie(res, 'session', token, ttl if remember else None)
    return res

class Login(BaseModel):
    identity: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=256)
    remember: bool = False

class Register(BaseModel):
    username: str = Field(pattern=r'^[A-Za-z0-9_]{3,30}$')
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=256)
    phone: str | None = Field(default=None, max_length=25)
    terms: bool

    @field_validator('email')
    @classmethod
    def email_valid(cls, value):
        value = value.strip().casefold()
        if not re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}", value):
            raise ValueError('Enter a valid email address')
        return value

    @field_validator('phone')
    @classmethod
    def phone_valid(cls, value):
        if not value or not value.strip():
            return None
        if not re.fullmatch(r'\+?[0-9 ()-]{6,25}', value.strip()):
            raise ValueError('Enter a valid optional phone number')
        return value.strip()

class Forgot(BaseModel):
    email: str = Field(min_length=3, max_length=254)

class Reset(BaseModel):
    token: str = Field(min_length=32, max_length=128)
    password: str = Field(min_length=12, max_length=256)

def mail_ready():
    base = urlsplit(os.getenv('AUTH_PUBLIC_URL', ''))
    return bool(os.getenv('SMTP_HOST') and os.getenv('SMTP_FROM') and base.scheme == 'https' and base.netloc and not base.query and not base.fragment)

@router.get('/me')
def me(request: Request):
    user = current_user(request)
    token = request.cookies.get(cookie('csrf')) or secrets.token_urlsafe(32)
    res = response({'ok': True, 'user': public_user(user) if user else None, 'csrf_token': token,
                    'reset_available': mail_ready(), 'persistent_storage_configured': bool(os.getenv('AUTH_DB_PATH'))})
    set_cookie(res, 'csrf', token, 86400)
    return res

@router.post('/register', dependencies=[Depends(csrf)])
def register(body: Register, request: Request):
    rate(request, 'register', body.email)
    if not body.terms:
        raise HTTPException(422, 'Accept the Terms and Privacy Policy')
    hashed = password_hash(body.password)
    try:
        with database() as con:
            uid = secrets.token_hex(16)
            con.execute('INSERT INTO users VALUES (?,?,?,?,?,?)', (uid, body.username.lower(), body.email, body.phone, hashed, int(time.time())))
            user = con.execute('SELECT * FROM users WHERE id=?', (uid,)).fetchone()
    except sqlite3.IntegrityError:
        raise HTTPException(409, 'Email or username is unavailable. Sign in or use another.')
    return session_response(request, user, False)

@router.post('/login', dependencies=[Depends(csrf)])
def login(body: Login, request: Request):
    identity = body.identity.strip().casefold()
    rate(request, 'login', identity)
    with database() as con:
        user = con.execute('SELECT * FROM users WHERE email=? OR username=?', (identity, identity)).fetchone()
    valid = password_matches(body.password, user['password'] if user else DUMMY_HASH)
    if not user or not valid:
        raise HTTPException(401, 'Email/username or password is incorrect')
    return session_response(request, user, body.remember)

@router.post('/logout', dependencies=[Depends(csrf)])
def logout(request: Request):
    with database() as con:
        con.execute('DELETE FROM sessions WHERE token=?', (digest(request.cookies.get(cookie('session'), '')),))
    res = response({'ok': True})
    res.delete_cookie(cookie('session'), path='/', secure=secure(), httponly=True, samesite='lax')
    return res

@router.post('/forgot', dependencies=[Depends(csrf)])
def forgot(body: Forgot, request: Request):
    email = body.email.strip().casefold()
    rate(request, 'forgot', email)
    if not mail_ready():
        raise HTTPException(503, 'Password reset email is not configured. Contact support.')
    with database() as con:
        user = con.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
    if user:
        token = secrets.token_urlsafe(32)
        with database() as con:
            con.execute('DELETE FROM resets WHERE user_id=?', (user['id'],))
            con.execute('INSERT INTO resets VALUES (?,?,?)', (digest(token), user['id'], int(time.time()) + 1800))
        message = EmailMessage()
        message['Subject'] = 'Reset your MediaGrab password'
        message['From'] = os.environ['SMTP_FROM']
        message['To'] = user['email']
        # Fragment keeps reset secrets out of request/access-log URLs. Client removes it immediately.
        link = os.environ['AUTH_PUBLIC_URL'].rstrip('/') + '/account#reset=' + token
        message.set_content('Reset your password within 30 minutes:\n' + link + '\n\nIgnore this if you did not request it.')
        try:
            with smtplib.SMTP(os.environ['SMTP_HOST'], int(os.getenv('SMTP_PORT', '587')), timeout=15) as smtp:
                import ssl
                smtp.starttls(context=ssl.create_default_context())
                if os.getenv('SMTP_USER'):
                    smtp.login(os.environ['SMTP_USER'], os.environ['SMTP_PASSWORD'])
                smtp.send_message(message)
        except Exception:
            # Same response for known/unknown accounts; never log address, message, token or credentials.
            log.warning('Account reset mail delivery failed; check SMTP configuration')
            with database() as con:
                con.execute('DELETE FROM resets WHERE token=?', (digest(token),))
    return response({'ok': True, 'message': 'Request processed. If the account exists and email delivery succeeds, a reset link will arrive. Check spam or contact support if it does not.'})

@router.post('/reset', dependencies=[Depends(csrf)])
def reset(body: Reset, request: Request):
    rate(request, 'reset')
    hashed = password_hash(body.password)
    with database() as con:
        con.execute('BEGIN IMMEDIATE')
        record = con.execute('SELECT * FROM resets WHERE token=? AND expires>?', (digest(body.token), int(time.time()))).fetchone()
        if not record:
            raise HTTPException(400, 'Reset link is invalid or expired. Request a new one.')
        con.execute('UPDATE users SET password=? WHERE id=?', (hashed, record['user_id']))
        con.execute('DELETE FROM resets WHERE user_id=?', (record['user_id'],))
        con.execute('DELETE FROM sessions WHERE user_id=?', (record['user_id'],))
    return response({'ok': True})


class DeleteAccount(BaseModel):
    password: str = Field(min_length=1, max_length=256)

@router.post('/delete', dependencies=[Depends(csrf)])
def delete_account(body: DeleteAccount, request: Request):
    user = current_user(request)
    if not user:
        raise HTTPException(401, 'Sign in first')
    rate(request, 'delete', user['id'])
    if not password_matches(body.password, user['password']):
        raise HTTPException(401, 'Password is incorrect')
    with database() as con:
        con.execute('DELETE FROM users WHERE id=? AND password=?', (user['id'], user['password']))
    res = response({'ok': True})
    res.delete_cookie(cookie('session'), path='/', secure=secure(), httponly=True, samesite='lax')
    return res
