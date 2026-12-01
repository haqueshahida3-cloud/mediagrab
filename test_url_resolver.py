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
