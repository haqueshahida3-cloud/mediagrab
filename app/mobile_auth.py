"""Opt-in mobile entry and preview account authentication. Existing APIs stay public."""
from __future__ import annotations
import hashlib
import hmac
import logging
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from .config import settings

router = APIRouter()
logger = logging.getLogger(__name__)
COOKIE = "mg_mobile_session"
STATE_COOKIE = "mg_mobile_oauth"
TRUE = {"1", "true", "yes", "on"}
def enabled():
    return os.getenv("MOBILE_LOGIN_ENABLED", "").lower() in TRUE
def preview():
    return os.getenv("MOBILE_LOGIN_PREVIEW", "1").lower() in TRUE
def mobile(request):
    hint = request.headers.get("sec-ch-ua-mobile")
    if hint in {"?0", "?1"}:
        return hint == "?1"
    return bool(re.search(r"Android.*Mobile|iPhone|iPod|Windows Phone|Mobile", request.headers.get("user-agent", ""), re.I))
def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()
def new_token():
    return secrets.token_urlsafe(32)
def origin(request):
    configured = (os.getenv("MOBILE_AUTH_ORIGIN") or os.getenv("RENDER_EXTERNAL_URL") or settings.public_base_url).rstrip("/")
    return configured or str(request.base_url).rstrip("/")
def secure(request):
    return origin(request).startswith("https://")
def response(data, status=200):
    return JSONResponse(data, status_code=status, headers={"Cache-Control": "no-store"})
@contextmanager
def database():
    path = Path(os.getenv("MOBILE_AUTH_DATA_DIR", str(settings.data_dir))) / "mobile-auth"
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(path / "accounts.sqlite", timeout=5)
    db.row_factory = sqlite3.Row
    try:
        db.executescript("""
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT NOT NULL, password TEXT, google_sub TEXT UNIQUE);
        CREATE UNIQUE INDEX IF NOT EXISTS local_email ON users(email) WHERE password IS NOT NULL;
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS resets(token TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS oauth(state TEXT PRIMARY KEY,verifier TEXT NOT NULL,expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);
        """)
        with db:
            yield db
    finally:
        db.close()
def active(request):
    token = request.cookies.get(COOKIE)
    if not token or len(token) > 128:
        return None
    with database() as db:
        user = db.execute("SELECT users.id,users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?", (digest(token),int(time.time()))).fetchone()
        return dict(user) if user else None
def session(request, result, user_id, remember=False):
    token, seconds = new_token(), 30*86400 if remember else 12*3600
    with database() as db:
        if request.cookies.get(COOKIE):
            db.execute("DELETE FROM sessions WHERE token=?", (digest(request.cookies[COOKIE]),))
        db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token),user_id,int(time.time())+seconds))
    result.set_cookie(COOKIE,token,max_age=seconds if remember else None,httponly=True,secure=secure(request),samesite="lax")
    return result
def password_hash(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(),salt=salt,n=2**14,r=8,p=1,dklen=32)
    return salt.hex()+":"+key.hex()
def verify(password, stored):
    value = stored or "00"*16+":"+"00"*32
    candidate = password_hash(password, bytes.fromhex(value.split(":")[0]))
    return bool(stored) and hmac.compare_digest(value,candidate)
def allow(request, email=""):
    if request.headers.get("origin") != origin(request):
        return False
    now = int(time.time())
    peer = request.client.host if request.client else "unknown"
    keys = ["ip:"+peer] + (["email:"+digest(email)] if email else [])
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM limits WHERE expires<=?",(now,))
        for table in ("sessions","resets","oauth"):
            db.execute("DELETE FROM "+table+" WHERE expires<=?",(now,))
        for key in keys:
            db.execute("INSERT INTO limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1",(key,now+60))
            if db.execute("SELECT count FROM limits WHERE key=?",(key,)).fetchone()[0]>(30 if key.startswith("ip:") else 8):
                return False
    return True
def google_ready():
    return bool(os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET"))
def mail_provider():
    return os.getenv("MOBILE_AUTH_MAIL_PROVIDER", "resend").strip().lower()
def mail_ready():
    if mail_provider() == "brevo":
        return bool(os.getenv("BREVO_API_KEY") and email_valid(os.getenv("BREVO_SENDER_EMAIL","").strip()))
    if mail_provider() == "resend":
        return bool(os.getenv("RESEND_API_KEY") and os.getenv("MAIL_FROM"))
    return False
def send_reset_email(email, reset_url):
    subject = "MediaGrab password reset"
    message = "Reset within 30 minutes: " + reset_url
    provider = mail_provider()
    try:
        if provider == "brevo":
            result = httpx.post("https://api.brevo.com/v3/smtp/email",
                headers={"api-key":os.environ["BREVO_API_KEY"],"accept":"application/json"},
                json={"sender":{"name":"MediaGrab","email":os.environ["BREVO_SENDER_EMAIL"].strip()},
                      "to":[{"email":email}],"subject":subject,"textContent":message},timeout=10)
        elif provider == "resend":
            result = httpx.post("https://api.resend.com/emails",
                headers={"Authorization":"Bearer "+os.environ["RESEND_API_KEY"]},
                json={"from":os.environ["MAIL_FROM"],"to":[email],"subject":subject,"text":message},timeout=10)
        else:
            return False
        result.raise_for_status()
        return True
    except httpx.HTTPStatusError as exc:
        logger.warning("Mobile reset email rejected by %s (HTTP %s)",provider,exc.response.status_code)
    except httpx.HTTPError:
        logger.warning("Mobile reset email transport failed for %s",provider)
    return False
class Credentials(BaseModel):
    email: str = Field(default="",max_length=254)
    password: str = Field(default="",max_length=128)
    remember: bool = False
    token: str = Field(default="",max_length=128)
def email_value(body):
    return body.email.strip().lower()
def email_valid(email):
    return bool(re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",email))
def mobile_entry(request):
    if enabled() and mobile(request):
        target = "/reels" if active(request) else "/login"
        return RedirectResponse(target,status_code=302,headers={"Cache-Control":"no-store","Vary":"User-Agent, Sec-CH-UA-Mobile"})
    return None
@router.get("/login",include_in_schema=False)
def login_page(request: Request):
    if not enabled():
        return RedirectResponse("/app",status_code=302)
    if active(request) and not request.query_params.get("reset"):
        return RedirectResponse("/reels",status_code=302)
    return HTMLResponse((settings.templates_dir/"mobile_login.html").read_text(encoding="utf-8"),headers={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer"})
@router.get("/api/mobile-auth/session")
def get_session(request: Request):
    if not enabled(): return response({"error":"Mobile login disabled."},404)
    return response({"user":active(request),"googleReady":google_ready(),"mailReady":mail_ready(),"preview":preview()})
@router.post("/api/mobile-auth/register")
def register(body: Credentials,request: Request):
    if not enabled(): return response({"error":"Mobile login disabled."},404)
    email = email_value(body)
    if not allow(request,email): return response({"error":"Request blocked or rate limited."},429)
    if not email_valid(email) or len(body.password)<12: return response({"error":"Enter a valid email and a password of at least 12 characters."},400)
    if not preview(): return response({"error":"Email verification is required before public registration can be enabled."},503)
    user_id=new_token()
    try:
        with database() as db: db.execute("INSERT INTO users VALUES(?,?,?,NULL)",(user_id,email,password_hash(body.password)))
    except sqlite3.IntegrityError: return response({"error":"Account unavailable. Try signing in."},409)
    return session(request,response({"ok":True},201),user_id,body.remember)
@router.post("/api/mobile-auth/login")
def login(body: Credentials,request: Request):
    if not enabled(): return response({"error":"Mobile login disabled."},404)
    email=email_value(body)
    if not allow(request,email): return response({"error":"Request blocked or rate limited."},429)
    with database() as db: user=db.execute("SELECT id,password FROM users WHERE email=? AND password IS NOT NULL",(email,)).fetchone()
    if not verify(body.password,user["password"] if user else None): return response({"error":"Incorrect email or password."},401)
    return session(request,response({"ok":True}),user["id"],body.remember)
@router.post("/api/mobile-auth/logout")
def logout(request: Request):
    if not enabled(): return response({"error":"Mobile login disabled."},404)
    if request.headers.get("origin") != origin(request): return response({"error":"Request not allowed."},403)
    with database() as db:
        if request.cookies.get(COOKIE): db.execute("DELETE FROM sessions WHERE token=?",(digest(request.cookies[COOKIE]),))
    result=response({"ok":True}); result.delete_cookie(COOKIE,secure=secure(request),httponly=True,samesite="lax")
    return result
@router.get("/api/mobile-auth/google",include_in_schema=False)
def google_start(request: Request):
    if not enabled() or not google_ready(): return RedirectResponse("/login?error=google",status_code=302)
    state,verifier=new_token(),new_token()
    with database() as db: db.execute("INSERT INTO oauth VALUES(?,?,?)",(digest(state),verifier,int(time.time())+600))
    import base64
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    params={"client_id":os.environ["GOOGLE_CLIENT_ID"],"redirect_uri":origin(request)+"/api/mobile-auth/google/callback","response_type":"code","scope":"openid email profile","state":state,"code_challenge":challenge,"code_challenge_method":"S256"}
    result=RedirectResponse("https://accounts.google.com/o/oauth2/v2/auth?"+urlencode(params),status_code=302)
    result.set_cookie(STATE_COOKIE,state,httponly=True,secure=secure(request),samesite="lax",max_age=600);return result
@router.get("/api/mobile-auth/google/callback",include_in_schema=False)
def google_callback(request: Request, state: str="", code: str=""):
    fail=RedirectResponse("/login?error=google",status_code=302,headers={"Referrer-Policy":"no-referrer"})
    if not enabled() or not google_ready() or not state or not code or not hmac.compare_digest(state,request.cookies.get(STATE_COOKIE,"")): return fail
    with database() as db:
        record=db.execute("DELETE FROM oauth WHERE state=? AND expires>? RETURNING verifier",(digest(state),int(time.time()))).fetchone()
    if not record: return fail
    try:
        with httpx.Client(timeout=10) as client:
            r=client.post("https://oauth2.googleapis.com/token",data={"client_id":os.environ["GOOGLE_CLIENT_ID"],"client_secret":os.environ["GOOGLE_CLIENT_SECRET"],"code":code,"redirect_uri":origin(request)+"/api/mobile-auth/google/callback","grant_type":"authorization_code","code_verifier":record[0]});r.raise_for_status()
            info=client.get("https://openidconnect.googleapis.com/v1/userinfo",headers={"Authorization":"Bearer "+r.json()["access_token"]});info.raise_for_status();g=info.json()
        if not g.get("sub") or g.get("email_verified") is not True or not email_valid(g.get("email","")): return fail
        with database() as db:
            db.execute("INSERT OR IGNORE INTO users VALUES(?,?,NULL,?)",(new_token(),g["email"].lower(),g["sub"]))
            user=db.execute("SELECT id FROM users WHERE google_sub=?",(g["sub"],)).fetchone()
        result=session(request,RedirectResponse("/reels",status_code=302),user[0])
        result.delete_cookie(STATE_COOKIE,secure=secure(request),httponly=True,samesite="lax");return result
    except (httpx.HTTPError,KeyError,ValueError,sqlite3.Error): return fail
@router.post("/api/mobile-auth/forgot")
def forgot(body: Credentials,request: Request):
    if not enabled(): return response({"error":"Mobile login disabled."},404)
    email=email_value(body)
    if not allow(request,email): return response({"error":"Request blocked or rate limited."},429)
    if not mail_ready(): return response({"error":"Password reset email is not configured yet."},503)
    with database() as db:
        user=db.execute("SELECT id FROM users WHERE email=? AND password IS NOT NULL",(email,)).fetchone()
        if user:
            token=new_token();db.execute("DELETE FROM resets WHERE user_id=?",(user[0],));db.execute("INSERT INTO resets VALUES(?,?,?)",(digest(token),user[0],int(time.time())+1800))
    if user:
        send_reset_email(email,origin(request)+"/login?reset="+token)
    return response({"message":"If an account exists, a reset link will be sent."})
@router.post("/api/mobile-auth/reset")
def reset(body: Credentials,request: Request):
    if not enabled(): return response({"error":"Mobile login disabled."},404)
    if not allow(request): return response({"error":"Request blocked or rate limited."},429)
    if len(body.password)<12: return response({"error":"Use at least 12 characters."},400)
    ph=password_hash(body.password)
    with database() as db:
        reset=db.execute("DELETE FROM resets WHERE token=? AND expires>? RETURNING user_id",(digest(body.token),int(time.time()))).fetchone()
        if not reset: return response({"error":"Reset link invalid or expired."},400)
        db.execute("UPDATE users SET password=? WHERE id=?",(ph,reset[0]));db.execute("DELETE FROM sessions WHERE user_id=?",(reset[0],))
    return response({"ok":True})
