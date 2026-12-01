"""Content-type coverage for the Public Comment Viewer (3.6).

Every (platform, content type) pair in the brief is asserted here: what the URL detector concludes, whether the
type is eligible for comment retrieval, and — for eligible types — that the request reaches the platform with
the right id. Ineligible types must be refused *before* any credential check, because a token would not help.
"""
import httpx
import pytest
from fastapi.testclient import TestClient

from app import comments
from app.main import app
from test_comments import _mock_client


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    for var in ("META_ACCESS_TOKEN", "FACEBOOK_ACCESS_TOKEN", "INSTAGRAM_ACCESS_TOKEN",
                "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "X_BEARER_TOKEN", "TWITTER_BEARER_TOKEN"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(comments, "_ig_cookie_header", lambda: "")
    comments.cache.clear()
    yield
    comments.cache.clear()


# ---------------------------------------------------------------- the brief, one row per content type
INSTAGRAM = [
    ("https://www.instagram.com/reel/AbCdEf12345/", "reel", "AbCdEf12345"),
    ("https://www.instagram.com/p/CxYzAbC123/", "photo", "CxYzAbC123"),
    ("https://www.instagram.com/tv/CxYzAbC123/", "video", "CxYzAbC123"),
]
FACEBOOK = [
    ("https://www.facebook.com/reel/987654321098765", "reel", "987654321098765"),
    ("https://www.facebook.com/watch/?v=1234567890123456", "video", "1234567890123456"),
    ("https://www.facebook.com/videos/1234567890123456/", "video", "1234567890123456"),
    ("https://www.facebook.com/photo.php?fbid=1234567890123456", "photo", "1234567890123456"),
    # NOTE: albums are detected but deliberately NOT eligible (no album-comments edge) — see INELIGIBLE.
    ("https://www.facebook.com/somepage/posts/1234567890123456", "page_post", "1234567890123456"),
]
TIKTOK = [
    ("https://www.tiktok.com/@someone/video/7300000000000000000", "video", "7300000000000000000"),
    ("https://www.tiktok.com/@someone/photo/7300000000000000001", "photo", "7300000000000000001"),
]
X = [
    ("https://x.com/someone/status/1234567890123456789", "text_post", "1234567890123456789"),
    ("https://x.com/someone/status/1234567890123456789/photo/1", "photo_post", "1234567890123456789"),
    ("https://x.com/someone/status/1234567890123456789/video/1", "video_post", "1234567890123456789"),
]
ALL_ROWS = ([("instagram", *r) for r in INSTAGRAM] + [("facebook", *r) for r in FACEBOOK]
            + [("tiktok", *r) for r in TIKTOK] + [("twitter", *r) for r in X])


@pytest.mark.parametrize("platform,url,ctype,media_id", ALL_ROWS)
def test_content_type_is_detected_from_the_url(platform, url, ctype, media_id):
    ref = comments.media_ref(url)
    assert ref["platform"] == platform
    assert ref["content_type"] == ctype, f"{url} → {ref['content_type']}"
    assert ref["id"] == media_id


@pytest.mark.parametrize("url,ctype", [
    ("https://www.instagram.com/reel/AbCdEf12345/", "reel"),
    ("https://www.instagram.com/p/CxYzAbC123/", "photo"),
])
def test_a_photo_is_never_reported_as_a_reel(url, ctype):
    """The exact mistake the brief calls out: same /p/ vs /reel/ shape must not be conflated."""
    ref = comments.media_ref(url)
    assert ref["content_type"] == ctype
    assert comments.describe_content(ref) == ("Instagram Reel" if ctype == "reel" else "Instagram photo")


def test_verified_metadata_corrects_a_url_guess():
    """A carousel is only knowable from the media list; the URL alone says "photo"."""
    ref = comments.media_ref("https://www.instagram.com/p/CxYzAbC123/")
    assert ref["content_type"] == "photo"
    refined = comments.refine_content(ref, {"entries": [{}, {}, {}]})
    assert refined["content_type"] == "carousel"
    assert comments.content_support(refined)["eligible"] is True
    assert comments.describe_content(refined) == "Instagram carousel"


def test_album_is_detected_but_not_eligible():
    ref = comments.media_ref("https://www.facebook.com/media/set/?set=a.1234567890123456")
    assert ref["content_type"] == "album" and ref["id"] == "1234567890123456"
    support = comments.content_support(ref)
    assert support["eligible"] is False
    assert "album" in support["why"].lower()


def test_metadata_marks_instagram_video_vs_photo():
    photo = comments.media_ref("https://www.instagram.com/p/CxYzAbC123/")
    assert comments.refine_content(photo, {"formats": [{"vcodec": "avc1"}]})["content_type"] == "video"
    assert comments.refine_content(photo, {"ext": "jpg"})["content_type"] == "photo"


# ---------------------------------------------------------------- eligibility matrix
@pytest.mark.parametrize("platform,url,ctype,_id", ALL_ROWS)
def test_eligible_types_are_marked_eligible(platform, url, ctype, _id):
    support = comments.content_support(comments.media_ref(url))
    assert support["eligible"] is True, f"{ctype}: {support['why']}"
    assert support["requires"], "an eligible type must name the credential it needs"


INELIGIBLE = [
    ("https://www.facebook.com/media/set/?set=a.1234567890123456", "album"),
    ("https://www.facebook.com/groups/123456/posts/987654321098765", "group_post"),
    ("https://www.facebook.com/stories/1234567890123456/", "story"),
    ("https://www.instagram.com/stories/nasa/3123456789012345678/", "story"),
]


@pytest.mark.parametrize("url,ctype", INELIGIBLE)
def test_ineligible_types_say_why_and_stop(url, ctype):
    ref = comments.media_ref(url)
    assert ref["content_type"] == ctype
    support = comments.content_support(ref)
    assert support["eligible"] is False
    assert len(support["why"]) > 40, "the user must get a real explanation, not a code"

    out = comments.fetch(url)                            # no credentials configured
    assert out["ok"] is False
    assert out["status"] == "unsupported_kind", "eligibility is decided before credentials, not after"
    assert out["comments"] == [] and out["retrieved"] == 0
    assert "token" not in (out["reason"] or "").lower(), "a token would not make this readable"


def test_groups_and_stories_never_become_profile_links():
    """A group/story URL has no post id; it must not silently degrade into "profile" mode."""
    for url in ("https://www.facebook.com/groups/123456/posts/987654321098765",
                "https://www.instagram.com/stories/nasa/3123456789012345678/"):
        assert comments.media_ref(url)["kind"] not in ("profile",)


@pytest.mark.parametrize("platform,url,ctype,_id", [r for r in ALL_ROWS if r[0] in ("instagram", "facebook")])
def test_meta_types_reach_the_right_graph_node(client, monkeypatch, platform, url, ctype, _id):
    """A photo post and a Reel must both query the post id — never a fabricated or wrong node."""
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    monkeypatch.setenv("INSTAGRAM_ACCESS_TOKEN", "ig")
    monkeypatch.setattr(comments, "_ig_cookie_header", lambda: "sessionid=abc")
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        return httpx.Response(200, json={"data": [], "paging": {}}, request=request)
    _mock_client(monkeypatch, None, handler=handler)

    out = comments.fetch(url)
    assert out["ok"] is True
    assert out["content_type"] == ctype
    assert out["content_label"]
    assert f"/{_id}/comments" in seen["url"] or f"/{_id}/media" in seen["url"] or _id in seen["url"]


@pytest.mark.parametrize("url,ctype", [
    ("https://x.com/someone/status/1234567890123456789", "text_post"),
    ("https://x.com/someone/status/1234567890123456789/photo/1", "photo_post"),
])
def test_x_post_types_use_the_same_reply_endpoint(monkeypatch, url, ctype):
    monkeypatch.setenv("X_BEARER_TOKEN", "x")
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        # The parent post lookup and the conversation search share one client; both must be honoured.
        if "/2/tweets/search/recent" in str(request.url):
            return httpx.Response(200, json={"data": [], "meta": {"result_count": 0}}, request=request)
        return httpx.Response(200, json={"data": {"id": "1234567890123456789",
                                                  "conversation_id": "1234567890123456789",
                                                  "public_metrics": {"reply_count": 3}}}, request=request)
    _mock_client(monkeypatch, None, handler=handler)
    out = comments.fetch(url)
    assert out["ok"] is True and out["content_type"] == ctype
    # Every X content type reads replies the documented way: conversation search, never a /replies endpoint.
    assert "/2/tweets/search/recent" in seen["url"]


def test_tiktok_photo_and_video_use_the_same_endpoint(monkeypatch):
    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "k")
    monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "s")
    bodies = []

    def handler(request):
        bodies.append(str(request.url))
        if "oauth/token" in str(request.url):
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600}, request=request)
        return httpx.Response(200, json={"data": {"comments": [], "has_more": False}}, request=request)
    _mock_client(monkeypatch, None, handler=handler)
    for url, ctype in (("https://www.tiktok.com/@a/video/7300000000000000000", "video"),
                       ("https://www.tiktok.com/@a/photo/7300000000000000001", "photo")):
        comments.cache.clear()
        out = comments.fetch(url)
        assert out["ok"] is True and out["content_type"] == ctype


# ---------------------------------------------------------------- API surface
@pytest.mark.parametrize("platform,url,ctype,_id", ALL_ROWS)
def test_support_endpoint_reports_the_content_type(client, platform, url, ctype, _id):
    body = client.get("/api/comments/support", params={"url": url}).json()
    assert body["content_type"] == ctype
    assert body["content_label"]
    assert body["status"] in ("ok", "needs_credentials")


@pytest.mark.parametrize("url,ctype", INELIGIBLE)
def test_support_endpoint_explains_ineligible_types(client, url, ctype):
    body = client.get("/api/comments/support", params={"url": url}).json()
    assert body["supported"] is False and body["status"] == "unsupported_kind"
    assert body["content_type"] == ctype and len(body["reason"]) > 40


def test_analytics_echoes_the_content_type_and_refuses_ineligible(client, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"data": [{"id": "1", "message": "hi", "from": {"id": "7", "name": "A"}}],
                               "paging": {}, "summary": {"total_count": 1}})
    ok = client.get("/api/comments/analytics",
                    params={"url": "https://www.facebook.com/photo.php?fbid=1234567890123456"}).json()
    assert ok["ok"] is True and ok["content_type"] == "photo" and ok["content_label"] == "Facebook photo"

    bad = client.get("/api/comments/analytics",
                     params={"url": "https://www.facebook.com/groups/123456/posts/987654321098765"}).json()
    assert bad["ok"] is False and bad["status"] == "unsupported_kind" and bad["report"] is None


def test_client_hint_can_only_refine_the_label_not_the_records(client, monkeypatch):
    """A hint is untrusted input: it must not be able to invent records or change counts."""
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"data": [], "paging": {}, "summary": {"total_count": 0}})
    a = client.post("/api/comments", json={"url": "https://www.facebook.com/watch/?v=1234567890123456",
                                           "hint": {"entries": 5}}).json()
    b = client.post("/api/comments", json={"url": "https://www.facebook.com/watch/?v=1234567890123456"}).json()
    assert a["retrieved"] == b["retrieved"] == 0
    assert a["comments"] == b["comments"] == []


def test_hint_is_length_bounded(client):
    r = client.post("/api/comments", json={"url": "https://www.facebook.com/watch/?v=1234567890123456",
                                          "hint": {"entries": 100000}})
    assert r.status_code == 422


def test_youtube_still_absent_from_the_content_matrix():
    assert "youtube" not in comments.CONTENT_SUPPORT
    for url in ("https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"):
        assert comments.fetch(url)["status"] == "excluded"


# ---------------------------------------------------------------- group URLs, short ids, slug ids
@pytest.mark.parametrize("url", [
    "https://www.facebook.com/groups/1/posts/2",
    "https://www.facebook.com/groups/123456/posts/987654321098765",
    "https://www.facebook.com/groups/somegroup/permalink/987654321098765/",
    "https://www.facebook.com/groups/somegroup/posts/",
])
def test_any_group_url_is_classified_as_a_group_post(url):
    """A short or slug group id used to slip through as a generic "post" and reach the token check."""
    support = comments.content_support(comments.media_ref(url))
    assert support["content_type"] == "group_post"
    assert support["eligible"] is False
    assert "members" in support["why"].lower()


def test_profile_urls_are_never_treated_as_group_or_story():
    for url in ("https://www.facebook.com/zuck/", "https://www.instagram.com/nasa/"):
        ref = comments.media_ref(url)
        assert ref["kind"] == "profile"
        assert comments.content_support(ref)["eligible"] is True


# ---------------------------------------------------------------- short / share links
SHORT_URLS = [
    "https://www.facebook.com/share/p/19iqxsw4Du/",
    "https://www.facebook.com/share/r/1AbCdEfGh/",
    "https://fb.watch/abcdEFG123/",
    "https://fb.me/xyz",
    "https://www.tiktok.com/t/ZTabc123/",
    "https://vm.tiktok.com/ZMabc123/",
    "https://vt.tiktok.com/ZSabc123/",
    "https://t.co/aBcDeF1234",
    "https://www.instagram.com/share/reel/BAabc123/",
]


@pytest.mark.parametrize("url", SHORT_URLS)
def test_short_links_are_flagged_for_resolution(url):
    assert comments.needs_redirect(url) is True
    ref = comments.media_ref(url)
    assert ref["kind"] == "share"
    assert ref["profile"] is None          # never offered as a profile-post link
    assert ref["short_link"] is True


@pytest.mark.parametrize("url", [
    "https://www.facebook.com/reel/123456789012345",
    "https://www.facebook.com/watch/?v=1234567890",
    "https://www.instagram.com/p/CxYz1234567/",
    "https://www.tiktok.com/@user/video/7300000000000000000",
    "https://x.com/user/status/1700000000000000000",
])
def test_normal_post_urls_need_no_redirect(url):
    assert comments.needs_redirect(url) is False
    assert comments.media_ref(url).get("short_link") in (None, False)


def test_a_share_link_is_never_labelled_as_a_plain_post(monkeypatch):
    """The screenshot bug: an opaque share code was shown as a generic 'Facebook post' with a token demand."""
    monkeypatch.setattr(comments, "resolve_short_link", lambda u: (_ for _ in ()).throw(
        comments.ProviderError("not_found", "This share link is invalid or has expired.")))
    client = TestClient(app)
    res = client.get("/api/comments/support", params={"url": "https://www.facebook.com/share/p/19iqxsw4Du/"})
    body = res.json()
    assert res.status_code == 200
    assert body["status"] == "not_found"
    assert body["supported"] is False
    assert body["required"] == []                   # no credential can fix an expired link
    assert body["content_type"] == "unknown"


def test_a_short_link_resolves_to_the_real_post(monkeypatch):
    monkeypatch.setattr(comments, "needs_redirect", lambda u: True)
    monkeypatch.setattr(comments, "resolve_short_link",
                        lambda u: {"ok": True, "url": "https://www.instagram.com/reel/CxYz1234567/",
                                   "resolved": True, "ref": comments.media_ref(
                                       "https://www.instagram.com/reel/CxYz1234567/"), "notice": None})
    client = TestClient(app)
    body = client.get("/api/comments/support",
                      params={"url": "https://www.instagram.com/share/reel/BAabc123/"}).json()
    assert body["content_type"] == "reel"
    assert body["resolved_url"] == "https://www.instagram.com/reel/CxYz1234567/"


def test_resolution_follows_the_platform_redirect_then_detects_the_type(monkeypatch):
    """The redirect target — not the opaque code — decides the content type."""
    final = "https://www.facebook.com/reel/123456789012345"
    seen = {}

    class FakeClient:                     # httpx follows redirects itself, so .url is already the target
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get(self, url, **kw):
            seen["url"] = url
            return httpx.Response(200, request=httpx.Request("GET", final))

    monkeypatch.setattr(comments, "_client", lambda: FakeClient())
    info = comments.resolve_short_link("https://fb.watch/abcdEFG123/")
    assert seen["url"] == "https://fb.watch/abcdEFG123/"      # we only ever ask the platform
    assert info["resolved"] is True
    assert info["url"] == final
    assert info["ref"]["kind"] == "reel"


def test_resolution_never_invents_an_id_when_the_redirect_is_missing(monkeypatch):
    class FakeClient:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get(self, url, **kw):
            return httpx.Response(200, headers={}, request=httpx.Request("GET", url))

    monkeypatch.setattr(comments, "_client", lambda: FakeClient())
    with pytest.raises(comments.ProviderError):
        comments.resolve_short_link("https://t.co/aBcDeF1234")


def test_resolution_refuses_a_redirect_to_a_login_wall(monkeypatch):
    class FakeClient:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get(self, url, **kw):
            return httpx.Response(302, headers={"location": "https://www.facebook.com/login/?next=x"},
                                  request=httpx.Request("GET", url))

    monkeypatch.setattr(comments, "_client", lambda: FakeClient())
    with pytest.raises(comments.ProviderError) as err:
        comments.resolve_short_link("https://www.facebook.com/share/p/19iqxsw4Du/")
    assert err.value.status == "unsupported_kind"


def test_comment_provider_status_never_leaks_values(monkeypatch):
    from app import admin
    monkeypatch.setenv("X_BEARER_TOKEN", "super-secret-value")
    monkeypatch.delenv("META_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("FACEBOOK_ACCESS_TOKEN", raising=False)
    status = admin.comment_provider_status()
    assert status["twitter"]["configured"] is True
    assert status["facebook"]["configured"] is False
    assert status["facebook"]["missing"] == ["META_ACCESS_TOKEN", "FACEBOOK_ACCESS_TOKEN"]
    assert "super-secret-value" not in repr(status)
