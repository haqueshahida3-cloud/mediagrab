from fastapi import FastAPI, Request
from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient

def test_mobile_login_preview(monkeypatch,tmp_path):
    from app import mobile_auth
    monkeypatch.setenv("MOBILE_LOGIN_ENABLED","1")
    monkeypatch.setenv("MOBILE_LOGIN_PREVIEW","1")
    monkeypatch.setenv("MOBILE_AUTH_DATA_DIR",str(tmp_path))
    monkeypatch.setenv("MOBILE_AUTH_ORIGIN","http://testserver")
    monkeypatch.setenv("MOBILE_AUTH_MAIL_PROVIDER","resend")
    monkeypatch.delenv("RESEND_API_KEY",raising=False)
    app=FastAPI()
    app.include_router(mobile_auth.router)
    @app.get("/")
    def entry(request: Request):
        return mobile_auth.mobile_entry(request) or RedirectResponse("/app",status_code=302)
    c=TestClient(app,follow_redirects=False)
    mobile={"User-Agent":"iPhone"}
    assert c.get("/",headers=mobile).headers["location"]=="/login"
    assert c.get("/",headers={"User-Agent":"Desktop"}).headers["location"]=="/app"
    h={"Origin":"http://testserver"}
    b={"email":"test@example.invalid","password":"test-password-123"}
    assert c.post("/api/mobile-auth/register",json=b,headers=h).status_code==201
    assert c.get("/api/mobile-auth/session").json()["user"]["email"]==b["email"]
    assert c.get("/",headers=mobile).headers["location"]=="/reels"
    assert c.post("/api/mobile-auth/logout",headers=h).status_code==200
    assert c.get("/api/mobile-auth/session").json()["user"] is None
    assert c.post("/api/mobile-auth/login",json={**b,"password":"wrong"},headers=h).status_code==401
    assert c.post("/api/mobile-auth/login",json=b,headers={"Origin":"https://untrusted.invalid"}).status_code==429
    assert c.post("/api/mobile-auth/login",json=b,headers=h).status_code==200
    assert c.post("/api/mobile-auth/forgot",json=b,headers=h).status_code==503

def test_brevo_password_reset(monkeypatch,tmp_path):
    from app import mobile_auth
    import httpx
    monkeypatch.setenv("MOBILE_LOGIN_ENABLED","1")
    monkeypatch.setenv("MOBILE_LOGIN_PREVIEW","1")
    monkeypatch.setenv("MOBILE_AUTH_DATA_DIR",str(tmp_path))
    monkeypatch.setenv("MOBILE_AUTH_ORIGIN","http://testserver")
    monkeypatch.setenv("MOBILE_AUTH_MAIL_PROVIDER","brevo")
    monkeypatch.delenv("BREVO_API_KEY",raising=False)
    monkeypatch.setenv("BREVO_SENDER_EMAIL","sender@example.invalid")
    assert not mobile_auth.mail_ready()
    monkeypatch.setenv("BREVO_API_KEY","test-key-not-real")
    sent=[]
    def fake_post(url, **kwargs):
        sent.append((url,kwargs))
        return httpx.Response(201,request=httpx.Request("POST",url))
    monkeypatch.setattr(mobile_auth.httpx,"post",fake_post)
    app=FastAPI()
    app.include_router(mobile_auth.router)
    c=TestClient(app)
    h={"Origin":"http://testserver"}
    b={"email":"test@example.invalid","password":"test-password-123"}
    assert c.get("/api/mobile-auth/session").json()["mailReady"]
    assert c.post("/api/mobile-auth/register",json=b,headers=h).status_code==201
    assert c.post("/api/mobile-auth/forgot",json={"email":b["email"]},headers=h).status_code==200
    url,kwargs=sent[0]
    assert url=="https://api.brevo.com/v3/smtp/email"
    assert kwargs["headers"]["api-key"]=="test-key-not-real"
    assert kwargs["json"]["sender"]["email"]=="sender@example.invalid"
    assert kwargs["json"]["to"]==[{"email":b["email"]}]
    token=kwargs["json"]["textContent"].split("?reset=")[1]
    assert c.post("/api/mobile-auth/reset",json={"token":token,"password":"new-password-123"},headers=h).status_code==200
    assert c.post("/api/mobile-auth/reset",json={"token":token,"password":"new-password-123"},headers=h).status_code==400
    assert c.post("/api/mobile-auth/login",json={**b,"password":"new-password-123"},headers=h).status_code==200
    assert c.post("/api/mobile-auth/forgot",json={"email":"unknown@example.invalid"},headers=h).status_code==200
    assert len(sent)==1
