"""YouTube recovery regression tests; no live platform calls."""
from app import ytdl
from yt_dlp.utils import DownloadError


def test_reported_share_link_is_canonicalized():
    assert ytdl.canonical_youtube_url('https://youtu.be/cFnLRjJ-mlI?si=Noe5WZK8kgvRz0sp') == 'https://www.youtube.com/watch?v=cFnLRjJ-mlI'
    assert ytdl.canonical_youtube_url('https://evil.test/watch?v=cFnLRjJ-mlI').startswith('https://evil.test/')
    assert '&list=abc' in ytdl.canonical_youtube_url('https://youtu.be/cFnLRjJ-mlI?list=abc',True)
    assert 'list=' not in ytdl.canonical_youtube_url('https://youtu.be/cFnLRjJ-mlI?list=abc')


def test_retry_recovers_from_player_failure_and_empty_formats(monkeypatch):
    seen=[]
    monkeypatch.setattr(ytdl,'has_cookies',lambda p:False)
    monkeypatch.setattr(ytdl.settings,'youtube_clients',['default'])
    monkeypatch.setattr(ytdl.settings,'youtube_fallback_clients',[['web_safari'],['web_embedded']])
    class Fake:
        def __init__(self,opts): self.opts=opts
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def extract_info(self,url,download=False):
            seen.append((url,self.opts))
            if len(seen)==1:raise DownloadError('Failed to extract any player response')
            if len(seen)==2:return {'id':'cFnLRjJ-mlI','formats':[]}
            return {'id':'cFnLRjJ-mlI','formats':[{'url':'https://cdn.example/video','ext':'mp4','height':720}]}
        def sanitize_info(self,info):return info
    monkeypatch.setattr(ytdl.yt_dlp,'YoutubeDL',Fake)
    info=ytdl._extract_info('https://youtu.be/cFnLRjJ-mlI?si=tracking')
    assert info['_mg_clients']==['web_embedded']
    assert len(seen)==3
    assert all('si=' not in url for url,opts in seen)
    assert seen[0][1]['retries']==1


def test_private_video_does_not_cycle_clients(monkeypatch):
    calls=[]
    monkeypatch.setattr(ytdl,'has_cookies',lambda p:False)
    class Fake:
        def __init__(self,opts):pass
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def extract_info(self,*args,**kwargs):calls.append(1);raise DownloadError('This video is private')
    monkeypatch.setattr(ytdl.yt_dlp,'YoutubeDL',Fake)
    try:ytdl._extract_info('https://youtu.be/cFnLRjJ-mlI')
    except ytdl.MediaError as exc:assert exc.code=='private'
    else:raise AssertionError('Expected private error')
    assert len(calls)==1


def test_diagnostics_do_not_expose_credentials(monkeypatch):
    monkeypatch.setattr(ytdl.settings,'proxy','http://secret:password@proxy.test:8080')
    result=ytdl.youtube_diagnostics()
    assert result['proxy_configured'] is True
    assert 'password' not in str(result)
    assert 'permanently' not in ytdl.humanize_error('Sign in to confirm you are not a bot')[1]


def test_youtube_throttle_opens_shared_cooldown(monkeypatch):
    import pytest

    for key, value in (("_youtube_cooldown_until", 0), ("_youtube_last_throttle", None),
                       ("_youtube_throttle_streak", 0)):
        monkeypatch.setattr(ytdl, key, value)
    calls = []

    class ThrottledDownloader:
        def __init__(self, opts):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def extract_info(self, *args, **kwargs):
            calls.append(1)
            raise DownloadError("Unable to download webpage: HTTP Error 429: Too Many Requests")

    monkeypatch.setattr(ytdl, "resolve_media_share", lambda url: url)
    monkeypatch.setattr(ytdl.yt_dlp, "YoutubeDL", ThrottledDownloader)
    url = "https://youtu.be/cFnLRjJ-mlI"
    for code in ("rate_limited", "upstream_cooldown"):
        with pytest.raises(ytdl.MediaError) as failure:
            ytdl.extract_info(url)
        assert failure.value.code == code
        assert failure.value.status == 429
        assert 1 <= failure.value.retry_after <= 60
    assert calls == [1]


def test_concurrent_youtube_aliases_share_one_extract(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    started, follower, release = Event(), Event(), Event()
    calls = []

    class ObservedFuture(ytdl.Future):
        def result(self, *args, **kwargs):
            follower.set()
            return super().result(*args, **kwargs)

    def extract(url, playlist):
        calls.append(url)
        started.set()
        assert release.wait(5)
        return {"formats": [{"height": 720}]}

    monkeypatch.setattr(ytdl, "Future", ObservedFuture)
    monkeypatch.setattr(ytdl, "resolve_media_share", lambda url: url)
    monkeypatch.setattr(ytdl, "_extract_info", extract)
    with ThreadPoolExecutor(2) as pool:
        a = pool.submit(ytdl.extract_info, "https://youtu.be/cFnLRjJ-mlI?si=tracking")
        try:
            assert started.wait(5)
            b = pool.submit(ytdl.extract_info, "https://www.youtube.com/watch?v=cFnLRjJ-mlI")
            assert follower.wait(5)
        finally:
            release.set()
        first, second = a.result(), b.result()
    first["formats"][0]["height"] = 1080
    assert second["formats"][0]["height"] == 720
    assert calls == ["https://www.youtube.com/watch?v=cFnLRjJ-mlI"]


def test_wrapped_upstream_errors_and_private_diagnostics():
    assert ytdl.humanize_error("Unable to download webpage: HTTP Error 403: Forbidden")[0] == "forbidden"
    assert ytdl.humanize_error("Unable to download webpage: timed out")[0] == "network"
    assert "private-token" not in ytdl.humanize_error("Unexpected error: https://example.com/?token=private-token")[1]
