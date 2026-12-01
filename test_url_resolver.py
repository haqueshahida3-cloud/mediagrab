"""URL resolver matrix.

Every supported post shape, per platform, resolved independently. The bug this suite pins down was a *shared*
fallback: any link whose id lived in the query string (Facebook `/story.php`, `/permalink/`, `/photo/?fbid=`)
or that carried a media index after the status id (X `/status/<id>/photo/1`) fell through to "this is a
profile", which the UI then reported as "does not point to a single post". Each platform is now resolved by its
own function, so one platform's rules cannot reject another platform's link.
"""
from __future__ import annotations

import httpx
import pytest

from app import comments
from app.main import app
from fastapi.testclient import TestClient


def ref(url):
    return comments.media_ref(url)


def support(url):
    return comments.content_support(ref(url))


# ---------------------------------------------------------------- Facebook
FB_POSTS = [
    # (url, content_type, id)
    ("https://www.facebook.com/reel/1234567890123456", "reel", "1234567890123456"),
    ("https://www.facebook.com/zuck/reel/1234567890123456/", "reel", "1234567890123456"),
    ("https://www.facebook.com/watch/?v=1234567890123456", "video", "1234567890123456"),
    ("https://www.facebook.com/video.php?v=1234567890123456", "video", "1234567890123456"),
    ("https://www.facebook.com/zuck/videos/1234567890123456/", "video", "1234567890123456"),
    ("https://www.facebook.com/zuck/posts/10103925656110351", "page_post", "10103925656110351"),
    ("https://www.facebook.com/zuck/permalink/10103925656110351/", "page_post", "10103925656110351"),
    ("https://www.facebook.com/permalink.php?story_fbid=123456789012345&id=100001",
     "page_post", "123456789012345"),
    ("https://www.facebook.com/story.php?story_fbid=123456789012345&id=100001",
     "page_post", "123456789012345"),
    ("https://m.facebook.com/story.php?story_fbid=123456789012345&id=100001",
     "page_post", "123456789012345"),
    ("https://www.facebook.com/photo.php?fbid=123456789012345", "photo", "123456789012345"),
    ("https://www.facebook.com/photo/?fbid=123456789012345", "photo", "123456789012345"),
    ("https://www.facebook.com/zuck/photos/a.101/123456789012345/", "photo", "123456789012345"),
]


@pytest.mark.parametrize("url,ctype,mid", FB_POSTS)
def test_facebook_post_shapes_are_recognised(url, ctype, mid):
    r = ref(url)
    assert r["platform"] == "facebook"
    assert r["content_type"] == ctype, f"{url} -> {r['content_type']}"
    assert r["id"] == mid
    assert r["kind"] != "profile"
    assert support(url)["eligible"] is True


@pytest.mark.parametrize("url", [
    "https://www.facebook.com/share/p/19iqxsw4Du/",
    "https://www.facebook.com/share/v/AbCdEf12/",
    "https://www.facebook.com/share/r/1AbCdEfGh/",
    "https://fb.watch/abcdEFG123/",
    "https://fb.me/abc123",
])
def test_facebook_share_links_are_pointers_not_posts(url):
    r = ref(url)
    assert r["kind"] == "share" and r["profile"] is None
    assert comments.needs_redirect(url) is True


def test_facebook_group_and_album_are_detected_but_refused():
    group = support("https://www.facebook.com/groups/1/posts/2")
    assert group["content_type"] == "group_post" and group["eligible"] is False
    album = support("https://www.facebook.com/media/set/?set=a.1234567890123456")
    assert album["content_type"] == "album" and album["eligible"] is False


def test_a_facebook_profile_is_a_profile():
    r = ref("https://www.facebook.com/zuck")
    assert r["kind"] == "profile" and r["profile"] == "zuck"
    r = ref("https://www.facebook.com/profile.php?id=100001")
    assert r["kind"] != "post"


# ---------------------------------------------------------------- Instagram
IG_POSTS = [
    ("https://www.instagram.com/p/CxYz1234567/", "photo", "CxYz1234567"),
    ("https://www.instagram.com/reel/CxYz1234567/", "reel", "CxYz1234567"),
    ("https://www.instagram.com/reels/CxYz1234567/", "reel", "CxYz1234567"),
    ("https://www.instagram.com/tv/CxYz1234567/", "video", "CxYz1234567"),
]


@pytest.mark.parametrize("url,ctype,mid", IG_POSTS)
def test_instagram_post_shapes_are_recognised(url, ctype, mid):
    r = ref(url)
    assert r["platform"] == "instagram"
    assert r["content_type"] == ctype and r["id"] == mid
    assert support(url)["eligible"] is True


def test_instagram_carousel_is_confirmed_from_metadata():
    # A carousel is only knowable from the media list, never from the URL alone.
    r = comments.refine_content(ref("https://www.instagram.com/p/CxYz1234567/"), {"entries": [{}, {}, {}]})
    assert r["content_type"] == "carousel" and support("https://www.instagram.com/p/CxYz1234567/")["eligible"]


def test_instagram_share_link_needs_a_redirect():
    assert comments.needs_redirect("https://www.instagram.com/share/reel/BAabc123/") is True
    assert ref("https://www.instagram.com/nasa")["kind"] == "profile"


# ---------------------------------------------------------------- X
@pytest.mark.parametrize("url", [
    "https://x.com/user/status/1700000000000000000",
    "https://twitter.com/user/status/1700000000000000000",
    "https://mobile.twitter.com/user/status/1700000000000000000",
    "https://x.com/user/statuses/1700000000000000000",
])
def test_x_status_links_are_recognised(url):
    r = ref(url)
    assert r["platform"] == "twitter" and r["id"] == "1700000000000000000"
    assert support(url)["eligible"] is True


@pytest.mark.parametrize("url,ctype", [
    ("https://x.com/user/status/1700000000000000000/photo/1", "photo_post"),
    ("https://x.com/user/status/1700000000000000000/video/1", "video_post"),
])
def test_x_media_suffix_keeps_the_status_id(url, ctype):
    """`/status/<id>/photo/1` used to lose the id and fall through to "profile"."""
    r = ref(url)
    assert r["id"] == "1700000000000000000"
    assert r["content_type"] == ctype
    assert r["kind"] != "profile"


def test_t_co_is_a_pointer_not_a_profile():
    assert ref("https://t.co/aBcDeF1234")["kind"] == "share"
    assert comments.needs_redirect("https://t.co/aBcDeF1234") is True


# ---------------------------------------------------------------- TikTok
@pytest.mark.parametrize("url,ctype", [
    ("https://www.tiktok.com/@user/video/7300000000000000000", "video"),
    ("https://www.tiktok.com/@user/photo/7300000000000000000", "photo"),
    ("https://m.tiktok.com/@user/video/7300000000000000000", "video"),
])
def test_tiktok_post_shapes_are_recognised(url, ctype):
    r = ref(url)
    assert r["platform"] == "tiktok" and r["id"] == "7300000000000000000"
    assert r["content_type"] == ctype
    assert support(url)["eligible"] is True


@pytest.mark.parametrize("url", [
    "https://vm.tiktok.com/ZMabc123/",
    "https://vt.tiktok.com/ZSabc123/",
    "https://www.tiktok.com/t/ZTabc123/",
])
def test_tiktok_short_links_need_a_redirect(url):
    assert comments.needs_redirect(url) is True
    r = ref(url)
    assert r["kind"] == "share" and r["profile"] is None


def test_tiktok_profile_is_a_profile():
    r = ref("https://www.tiktok.com/@user")
    assert r["kind"] == "profile" and r["profile"] == "user"


# ---------------------------------------------------------------- cross-platform isolation
def test_one_platforms_rules_do_not_reject_anothers_links():
    """The original bug: a shared 'no id → profile' fallback mis-filed valid posts from other platforms."""
    valid = {
        "https://www.facebook.com/story.php?story_fbid=123456789012345&id=1": "facebook",
        "https://www.instagram.com/reels/CxYz1234567/": "instagram",
        "https://x.com/user/status/1700000000000000000/photo/1": "twitter",
        "https://www.tiktok.com/@user/photo/7300000000000000000": "tiktok",
    }
    for url, platform in valid.items():
        r = ref(url)
        assert r["platform"] == platform
        assert r["kind"] != "profile", url
        assert r["id"], url


def test_youtube_stays_excluded():
    from app import comments as c
    out = c.support_for("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    assert out["status"] == "excluded" and out["supported"] is False


# ---------------------------------------------------------------- error classification
def test_every_error_has_a_category_fix_and_sentence():
    for name, row in comments.ERRORS.items():
        assert row["fix"] in ("retry", "credentials", "url", "none"), name
        assert row["title"] and row["say"], name
        assert comments.classify(name)["status"] == name


def test_classify_falls_back_to_api_error_for_an_unknown_status():
    assert comments.classify("something_new")["status"] == "api_error"


@pytest.mark.parametrize("status,fix,needs_token", [
    ("not_found", "url", False),
    ("profile_link", "url", False),
    ("login_required", "none", False),
    ("private_post", "none", False),
    ("unsupported_kind", "none", False),
    ("needs_credentials", "credentials", True),
    ("invalid_credentials", "credentials", True),
    ("insufficient_permission", "credentials", True),
    ("rate_limited", "retry", False),
    ("network", "retry", False),
])
def test_a_dead_or_private_link_never_asks_for_a_token(status, fix, needs_token):
    err = comments.ProviderError(status, "because")
    assert err.fix == fix
    assert (fix == "credentials") is needs_token


def test_api_client_asks_for_the_post_not_a_profile():
    """`fetch()` on a profile link must say so as its own category, not as an unsupported content type."""
    out = comments.fetch("https://www.instagram.com/nasa")
    assert out["ok"] is False
    assert out["status"] == "profile_link"


def test_support_response_carries_the_classification():
    client = TestClient(app)
    body = client.get("/api/comments/support", params={"url": "https://www.youtube.com/watch?v=x"}).json()
    assert body["status"] == "excluded" and body["fix"] == "none" and body["title"]


def test_a_network_failure_on_a_short_link_is_classified_and_retryable(monkeypatch):
    """No egress here, so following a short link fails — it must say "retry", not "unsupported".

    The reported screenshot showed exactly this failure mislabelled as an unsupported *kind* of link.
    """
    def boom(url):
        raise comments.ProviderError("network", "Could not follow this short link — the platform did not respond.")
    monkeypatch.setattr(comments, "resolve_short_link", boom)
    client = TestClient(app)
    body = client.get("/api/comments/support",
                      params={"url": "https://www.facebook.com/share/p/19iqxsw4Du/"}).json()
    assert body["status"] == "network"
    assert body["fix"] == "retry"
    assert body["title"] == "The platform did not respond"
    assert body["required"] == []


def test_an_expired_share_link_asks_for_a_new_link_not_a_token(monkeypatch):
    def gone(url):
        raise comments.ProviderError("not_found", "This short link is invalid or has expired.",
                                     fix="url")
    monkeypatch.setattr(comments, "resolve_short_link", gone)
    body = TestClient(app).get("/api/comments/support",
                               params={"url": "https://t.co/aBcDeF1234"}).json()
    assert body["status"] == "not_found" and body["fix"] == "url" and body["required"] == []


def test_a_login_wall_is_its_own_category(monkeypatch):
    def wall(url):
        raise comments.ProviderError("login_required", "This link opens a login screen.")
    monkeypatch.setattr(comments, "resolve_short_link", wall)
    body = TestClient(app).get("/api/comments/support",
                               params={"url": "https://www.instagram.com/share/reel/BAabc/"}).json()
    assert body["status"] == "login_required"
    assert body["fix"] == "none"


def test_the_analytics_endpoint_reports_the_same_category(monkeypatch):
    def boom(url):
        raise comments.ProviderError("network", "Could not follow this short link.")
    monkeypatch.setattr(comments, "resolve_short_link", boom)
    body = TestClient(app).get("/api/comments/analytics",
                               params={"url": "https://vm.tiktok.com/ZMabc123/"}).json()
    assert body["ok"] is False and body["status"] == "network" and body["fix"] == "retry"


@pytest.mark.parametrize("url,expected", [
    ("https://www.facebook.com/groups/1/posts/2", "unsupported_kind"),
    ("https://x.com/user", "profile_link"),
])
def test_page_level_failures_are_categorised(url, expected):
    from app import comments as c
    out = c.fetch(url)
    assert out["ok"] is False and out["status"] == expected
    assert out["fix"] in ("none", "url")


# ---------------------------------------------------------------- retrieval bugs (3.7.1)
# These were *backend* defects: the request shape was wrong, so no token could ever have returned a comment.
def test_x_never_calls_an_endpoint_that_does_not_exist(monkeypatch):
    """X API v2 has no /2/tweets/:id/replies. The adapter used to call it, so X could never work."""
    monkeypatch.setenv("X_BEARER_TOKEN", "tok")
    calls = []

    def handler(request):
        calls.append(str(request.url))
        if "/2/tweets/search/recent" in str(request.url):
            return httpx.Response(200, json={"data": [], "meta": {"result_count": 0}}, request=request)
        return httpx.Response(200, json={"data": {"id": "1700000000000000000",
                                                  "public_metrics": {"reply_count": 0}}}, request=request)

    from test_comments import _mock_client
    _mock_client(monkeypatch, None, handler=handler)
    comments.cache.clear()
    comments.fetch("https://x.com/user/status/1700000000000000000")
    assert calls, "no request was made"
    assert not any(c.rstrip("/").endswith("/replies") for c in calls), calls


def test_x_searches_the_conversation_and_reports_the_real_reply_total(monkeypatch):
    monkeypatch.setenv("X_BEARER_TOKEN", "tok")
    seen = {}

    def handler(request):
        u = str(request.url)
        if "/2/tweets/search/recent" in u:
            seen["search"] = u
            return httpx.Response(200, json={"data": [], "meta": {"result_count": 0}}, request=request)
        seen["tweet"] = u
        return httpx.Response(200, json={"data": {"id": "1700000000000000000",
                                                  "conversation_id": "1700000000000000000",
                                                  "public_metrics": {"reply_count": 128}}}, request=request)

    from test_comments import _mock_client
    _mock_client(monkeypatch, None, handler=handler)
    comments.cache.clear()
    out = comments.fetch("https://x.com/user/status/1700000000000000000")
    assert "conversation_id" in seen["search"].replace("%3A", ":")
    assert out["platform_total"] == 128          # the platform's counter, not the page size
    assert out["retrieved"] == 0                 # and we never claim we got them
    assert "7 days" in (out.get("notice") or "")  # the honest explanation of the gap


def test_x_paid_tier_requirement_is_named_not_guessed(monkeypatch):
    monkeypatch.setenv("X_BEARER_TOKEN", "tok")

    def handler(request):
        u = str(request.url)
        if "/2/tweets/search/recent" in u:
            return httpx.Response(403, request=request, json={
                "title": "Client Forbidden",
                "detail": "This client is not enrolled for recent search.",
                "type": "about:blank"}, )
        return httpx.Response(200, json={"data": {"id": "1700000000000000000",
                                                  "public_metrics": {"reply_count": 3}}}, request=request)

    from test_comments import _mock_client
    _mock_client(monkeypatch, None, handler=handler)
    comments.cache.clear()
    with pytest.raises(comments.ProviderError) as err:
        comments.fetch("https://x.com/user/status/1700000000000000000")
    assert err.value.status in ("insufficient_permission", "invalid_credentials")
    assert "paid" in err.value.reason.lower() or "recent" in err.value.reason.lower()


def test_facebook_asks_for_the_comment_summary(monkeypatch):
    """Without summary=true the Graph API omits total_count — the app would show no total at all."""
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        return httpx.Response(200, json={"data": [], "summary": {"total_count": 7}, "paging": {}},
                              request=request)

    from test_comments import _mock_client
    _mock_client(monkeypatch, None, handler=handler)
    comments.cache.clear()
    out = comments.fetch("https://www.facebook.com/zuck/posts/10103925656110351")
    assert "summary=true" in seen["url"]
    assert out["platform_total"] == 7


def test_facebook_fields_ask_for_the_commenter_identity(monkeypatch):
    """The primary requirement is who commented and what they said, so those fields must be requested."""
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        return httpx.Response(200, json={"data": [], "paging": {}}, request=request)

    from test_comments import _mock_client
    _mock_client(monkeypatch, None, handler=handler)
    comments.cache.clear()
    comments.fetch("https://www.facebook.com/zuck/posts/10103925656110351")
    fields = seen["url"].split("fields=")[1].split("&")[0]
    fields = fields.replace("%2C", ",").replace("%7B", "{").replace("%7D", "}")
    for needed in ("from{id,name,picture}", "message", "created_time", "like_count", "comment_count"):
        assert needed in fields, f"{needed} missing from fields={fields}"


def test_every_platform_adapter_requests_an_author_and_a_text_field():
    """Guards the primary requirement across all four adapters in one place."""
    import inspect
    src = inspect.getsource(comments)
    assert "from{id,name,picture}" in src              # Facebook
    assert "from{id,username,profile_picture_url}" in src   # Instagram
    assert "username,display_name" in src              # TikTok
    assert '"name,username,profile_image_url' in src   # X


def test_analytics_failure_carries_fix_and_title():
    """The page decides its wording from `fix`; a failure without it falls back to the generic credential text."""
    body = TestClient(app).get("/api/comments/analytics",
                               params={"url": "https://www.tiktok.com/@user/video/7300000000000000000"}).json()
    assert body["ok"] is False
    assert body["fix"] == "credentials" and body["title"]
    assert "Research API" in body["reason"]


def test_x_capability_text_no_longer_cites_the_dead_endpoint():
    from app import comments as c
    out = c.support_for("https://x.com/user/status/1700000000000000000")
    reason = out.get("reason") or ""
    assert "/2/tweets/:id/replies" not in reason
    assert "search/recent" in reason and "7 days" in reason


# ---------------------------------------------------------------- honest third-party verdict (3.8.0)
def test_each_platform_states_whether_a_credential_reaches_third_party_posts():
    """The reported bug: an Instagram post showed "add a token and all of this appears", which is false."""
    for platform in ("facebook", "instagram", "tiktok", "twitter"):
        note = comments.third_party_note(platform)
        assert note and note["why"], platform
        assert isinstance(note["works_for_third_party"], bool)
    assert comments.third_party_note("instagram")["works_for_third_party"] is False
    assert comments.third_party_note("tiktok")["works_for_third_party"] is False
    assert comments.third_party_note("facebook")["works_for_third_party"] is False
    assert comments.third_party_note("twitter")["works_for_third_party"] is True
    assert comments.third_party_note("youtube") is None


def test_support_response_explains_that_a_token_will_not_help_this_post(monkeypatch):
    monkeypatch.delenv("INSTAGRAM_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("META_ACCESS_TOKEN", raising=False)
    monkeypatch.setattr(comments, "preview_for", lambda url: {"image": None, "title": None, "site": "instagram.com"})
    body = TestClient(app).get("/api/comments/support",
                               params={"url": "https://www.instagram.com/p/DfQ4h1Cm0Ls/"}).json()
    assert body["status"] == "needs_credentials"
    assert body["third_party"]["works_for_third_party"] is False
    assert "owned by the account" in body["third_party"]["why"]


def test_preview_reports_no_image_when_the_page_has_none(monkeypatch):
    class FakeClient:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get(self, url, **kw):
            return httpx.Response(200, headers={"content-type": "text/html"}, text="<html><body>nothing</body></html>",
                                  request=httpx.Request("GET", url))

    monkeypatch.setattr(comments, "_client", lambda *a, **k: FakeClient())
    comments.cache.clear()
    out = comments.preview_for("https://www.instagram.com/p/DfQ4h1Cm0Ls/")
    assert out["image"] is None and out["title"] is None
    assert out["site"] == "instagram.com"


def test_preview_never_invents_an_image_and_rejects_non_http(monkeypatch):
    class FakeClient:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get(self, url, **kw):
            return httpx.Response(200, headers={"content-type": "text/html"}, text=(
                '<meta property="og:image" content="javascript:alert(1)">'
                '<meta property="og:title" content="A real post &amp; caption">'
            ), request=httpx.Request("GET", url))

    monkeypatch.setattr(comments, "_client", lambda *a, **k: FakeClient())
    comments.cache.clear()
    out = comments.preview_for("https://www.instagram.com/p/DfQ4h1Cm0Ls/")
    assert out["image"] is None                      # a non-http "image" is dropped, not passed to the browser
    assert out["title"] == "A real post & caption"   # entities decoded once


def test_preview_survives_a_platform_that_refuses_the_page(monkeypatch):
    class FakeClient:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get(self, url, **kw):
            return httpx.Response(429, request=httpx.Request("GET", url))

    monkeypatch.setattr(comments, "_client", lambda *a, **k: FakeClient())
    comments.cache.clear()
    out = comments.preview_for("https://www.instagram.com/p/DfQ4h1Cm0Ls/")
    assert out["image"] is None and out["title"] is None     # no crash, no fabrication


def test_preview_is_served_through_the_signed_proxy(monkeypatch):
    monkeypatch.delenv("INSTAGRAM_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("META_ACCESS_TOKEN", raising=False)
    monkeypatch.setattr(comments, "preview_for", lambda url: {
        "image": "https://scontent.cdninstagram.com/v/t51/x.jpg", "title": "A post", "site": "instagram.com"})
    body = TestClient(app).get("/api/comments/support",
                               params={"url": "https://www.instagram.com/p/DfQ4h1Cm0Ls/"}).json()
    src = body["preview"]["src"]
    assert src.startswith("/api/thumb?") and "s=" in src and "&w=480" in src
    # The browser fetches our own origin only: the CDN URL travels as a *signed parameter* to the existing
    # SSRF-guarded proxy, never as a bare <img src> pointing at someone else's host.
    from urllib.parse import parse_qs, urlparse as up
    params = parse_qs(up("http://x" + src).query)
    assert params["u"][0].startswith("https://scontent.")
    assert params["s"][0]
    assert not src.split("?")[0].startswith("http")
