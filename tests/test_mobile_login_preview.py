from fastapi import FastAPI, Request
from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient

def test_mobile_login_preview(monkeypatch,tmp_path):
    from app import mobile_auth
    monkeypatch.setenv("MOBILE_LOGIN_ENABLED","1")
    monkeypatch.setenv("MOBILE_LOGIN_PREVIEW","1")
    monkeypatch.setenv("MOBILE_AUTH_DATA_DIR",str(tmp_path))
    monkeypatch.setenv("MOBILE_AUTH_ORIGIN","http://testserver")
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
