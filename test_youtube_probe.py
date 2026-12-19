"""Deployment-local YouTube diagnosis is authenticated, bounded and never exposes media URLs."""
from fastapi.testclient import TestClient
from app.main import app
from app import admin, ytdl


def test_probe_is_not_public():
    with TestClient(app) as client:
        assert client.post('/api/admin/youtube/probe',json={'video_id':'cFnLRjJ-mlI'}).status_code in (401,404)


def setup(monkeypatch):
    monkeypatch.setattr(admin,'require_admin',lambda request:None)
    monkeypatch.setattr(admin.limiter,'enforce',lambda *a,**k:None)
    monkeypatch.setattr(admin,'youtube_diagnostics',lambda:{'challenge_dependencies_present':True})


def test_probe_success_returns_no_signed_urls(monkeypatch):
    setup(monkeypatch)
    calls=[]
    def extract(url):
        calls.append(url)
        return {'formats':[{'url':'https://cdn.test/SECRET','ext':'mp4','height':720,'vcodec':'h264'}]}
    monkeypatch.setattr(admin,'extract_info',extract)
    with TestClient(app) as client:
        response=client.post('/api/admin/youtube/probe',json={'video_id':'cFnLRjJ-mlI'})
        assert response.json()['ok'] is True
        assert response.json()['format_count']==1
        assert 'SECRET' not in response.text
        assert calls==['https://www.youtube.com/watch?v=cFnLRjJ-mlI']
        assert client.post('/api/admin/youtube/probe',json={'video_id':'http://128.0.0.1'}).status_code==422


def test_probe_missing_dependencies_does_not_hit_youtube(monkeypatch):
    setup(monkeypatch)
    monkeypatch.setattr(admin,'youtube_diagnostics',lambda:{'challenge_dependencies_present':False})
    monkeypatch.setattr(admin,'extract_info',lambda url:(_ for _ in ()).throw(AssertionError('network attempted')))
    with TestClient(app) as client:
        result=client.post('/api/admin/youtube/probe',json={'video_id':'cFnLRjJ-mlI'}).json()
        assert result['stage']=='preflight' and result['code']=='yt_runtime'


def test_cookie_bot_challenge_gets_one_anonymous_retry(monkeypatch):
    monkeypatch.setattr(ytdl,'has_cookies',lambda p:True)
    from contextlib import contextmanager
    @contextmanager
    def cookies(*args,enabled=True,**kwargs):yield '/private/cookies' if enabled else None
    monkeypatch.setattr(ytdl,'private_cookies',cookies)
    seen=[]
    class Fake:
        def __init__(self,opts):self.opts=opts
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def extract_info(self,*args,**kwargs):
            seen.append('cookiefile' in self.opts)
            if len(seen)==1:raise ytdl.DownloadError('Sign in to confirm you are not a bot')
            return {'formats':[{'url':'https://cdn.test/a','height':720,'ext':'mp4'}]}
        def sanitize_info(self,info):return info
    monkeypatch.setattr(ytdl.yt_dlp,'YoutubeDL',Fake)
    assert ytdl._extract_info('https://youtu.be/cFnLRjJ-mlI')['_mg_cookies'] is False
    assert seen==[True,False]


def test_probe_rate_limit_and_failure_envelope(monkeypatch):
    setup(monkeypatch)
    seen=[]
    monkeypatch.setattr(admin.limiter,'enforce',lambda *a,**k:seen.append(a))
    def blocked(url): raise ytdl.MediaError('YouTube refused this server request.','yt_blocked')
    monkeypatch.setattr(admin,'extract_info',blocked)
    with TestClient(app) as client:
        response=client.post('/api/admin/youtube/probe',json={'video_id':'cFnLRjJ-mlI'})
        assert response.json()['code']=='yt_blocked'
        assert response.json()['ok'] is False
        assert seen==[('admin-youtube-probe:global',1,60)]


def test_anonymous_bot_failure_stops_without_client_storm(monkeypatch):
    monkeypatch.setattr(ytdl,'has_cookies',lambda p:False)
    seen=[]
    class Fake:
        def __init__(self,opts):pass
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def extract_info(self,*a,**kw):
            seen.append(1)
            raise ytdl.DownloadError('Sign in to confirm you are not a bot')
    monkeypatch.setattr(ytdl.yt_dlp,'YoutubeDL',Fake)
    import pytest
    with pytest.raises(ytdl.MediaError) as error:ytdl._extract_info('https://youtu.be/cFnLRjJ-mlI')
    assert error.value.code=='bot_check' and len(seen)==1
