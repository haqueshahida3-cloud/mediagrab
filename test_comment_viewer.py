"""Tests for the Comment Viewer: per-post replies, profile resolution, and profile-link handling.

Like test_comments.py, these drive the provider boundary with recorded payloads — this environment has no
egress to a platform API and no accounts, so a live round-trip cannot be claimed. What is asserted here is
exactly what the viewer's four endpoints will do with a given platform answer.
"""
import re
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app import comments
from app.config import settings
from app.main import app
from test_comments import FB_PAGE, URIS, _mock_client, _default_handler

FB_URL = URIS["facebook"]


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


# ------------------------------------------------------------------ the fields the viewer displays
def test_every_displayed_field_has_a_source(monkeypatch):
    """username, text, avatar, timestamp, likes, replies, verified and profile link each come from the payload."""
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, FB_PAGE)
    out = comments.fetch(FB_URL)
    c = out["comments"][0]
    assert c["author"] == "Ana"                                  # username/name
    assert c["text"].startswith("Absolutely love this")           # text
    assert c["avatar"].endswith("a.jpg")                          # profile picture
    assert c["created_at"] == "2026-11-18T09:12:00+0000"          # timestamp
    assert c["likes"] == 42                                       # likes
    assert c["replies"] == 3                                      # reply count
    assert c["verified"] is None                                  # Facebook does not send it → absent
    # Facebook ids in the fixture are app-scoped strings ("u1"); a real numeric id → profile link, and an
    # unlinkable id must stay unlinked rather than produce a guessed URL.
    assert c["profile_url"] is None
    assert c["permalink"] == "https://facebook.com/1001"          # comment permalink


def test_profile_links_are_platform_correct(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"data": [{"id": "1", "message": "hi", "from": {"id": "77", "name": "A"}},
                                        {"id": "2", "message": "page only", "from": {"name": "No Id Page"}}],
                               "paging": {}})
    rows = comments.fetch(FB_URL)["comments"]
    assert rows[0]["profile_url"] == "https://www.facebook.com/77"      # numeric id → canonical profile
    assert rows[1]["profile_url"] is None, "no id → no link, rather than a guessed one"


def test_instagram_and_tiktok_and_x_profile_links(monkeypatch):
    monkeypatch.setenv("INSTAGRAM_ACCESS_TOKEN", "ig")
    monkeypatch.setattr(comments, "_ig_cookie_header", lambda: "sessionid=abc")
    _mock_client(monkeypatch, {"data": [{"id": "1", "text": "hi", "from": {"username": "nasa"}}]})
    assert comments.fetch(URIS["instagram"])["comments"][0]["profile_url"] == "https://www.instagram.com/nasa/"

    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "k")
    monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "s")

    def tt_handler(request):
        if "oauth/token" in str(request.url):
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600}, request=request)
        return httpx.Response(200, json={"data": {"comments": [{"id": "1", "text": "x", "username": "ana"}],
                                                 "has_more": False}}, request=request)
    _mock_client(monkeypatch, None, handler=tt_handler)
    assert comments.fetch(URIS["tiktok"])["comments"][0]["profile_url"] == "https://www.tiktok.com/@ana"

    monkeypatch.setenv("X_BEARER_TOKEN", "x")

    def x_handler(request):
        if "/2/tweets/search/recent" in str(request.url):
            return httpx.Response(200, json={"data": [{"id": "9", "text": "r", "author_id": "u1"}],
                                             "includes": {"users": [{"id": "u1", "name": "Ana",
                                                                     "username": "ana"}]},
                                             "meta": {}}, request=request)
        return httpx.Response(200, json={"data": {"id": "1234567890123456789",
                                                  "public_metrics": {"reply_count": 1}}}, request=request)

    _mock_client(monkeypatch, None, handler=x_handler)
    assert comments.fetch(URIS["twitter"])["comments"][0]["profile_url"] == "https://x.com/ana"


# ------------------------------------------------------------------ expand replies
def test_facebook_replies_for_one_comment(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    payload = {"data": [{"id": "2001", "message": "a reply", "created_time": "2026-11-20T10:00:00+0000",
                         "like_count": 2, "from": {"id": "u9", "name": "Rep"},
                         "parent": {"id": "1001"}}],
               "paging": {"cursors": {"after": "R2"}, "next": "x"}}
    seen = _mock_client(monkeypatch, payload)
    out = comments.fetch_comment_replies(FB_URL, "1001")
    assert out["ok"] is True and out["retrieved"] == 1
    r = out["replies"][0]
    assert r["text"] == "a reply" and r["is_reply"] is True and r["parent_id"] == "1001"
    assert r["profile_url"] is None, "non-numeric id must not become a guessed profile URL"
    assert out["has_more"] is True and out["next_cursor"] == "R2"
    assert "/1001/comments" in seen["url"], "replies must be requested for the comment, not the post"


def test_instagram_replies_use_the_replies_edge(monkeypatch):
    monkeypatch.setenv("INSTAGRAM_ACCESS_TOKEN", "ig")
    monkeypatch.setattr(comments, "_ig_cookie_header", lambda: "sessionid=abc")
    seen = _mock_client(monkeypatch, {"data": [{"id": "r1", "text": "reply", "from": {"username": "bo"}}]})
    out = comments.fetch_comment_replies(URIS["instagram"], "ig1")
    assert out["ok"] is True and out["replies"][0]["is_reply"] is True
    assert "/ig1/replies" in seen["url"]


@pytest.mark.parametrize("platform,expected", [("twitter", "unsupported"), ("tiktok", "unsupported")])
def test_replies_that_a_platform_cannot_serve_are_explained(platform, expected, monkeypatch):
    """X returns a flat list and TikTok has no per-comment edge — say so instead of showing nothing."""
    if platform == "tiktok":
        monkeypatch.setenv("TIKTOK_CLIENT_KEY", "k")
        monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "s")
    monkeypatch.setenv("X_BEARER_TOKEN", "x")
    out = comments.fetch_comment_replies(URIS[platform], "1")
    assert out["ok"] is False and out["status"] == expected
    assert out["reason"] and out["replies"] == []


def test_replies_need_credentials(monkeypatch):
    out = comments.fetch_comment_replies(FB_URL, "1001")
    assert out["ok"] is False and out["status"] == "needs_credentials"


def test_reply_records_are_capped(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    rows = [{"id": str(i), "message": "r", "from": {"name": "x"}} for i in range(120)]
    _mock_client(monkeypatch, {"data": rows, "paging": {}})
    out = comments.fetch_comment_replies(FB_URL, "1001", limit=100)
    assert out["retrieved"] == comments._META_REPLY_CAP


# ------------------------------------------------------------------ profile links
@pytest.mark.parametrize("url,kind", [
    ("https://www.facebook.com/zuck/", "profile"),
    ("https://www.instagram.com/nasa/", "profile"),
    ("https://x.com/someone", "profile"),
    ("https://www.tiktok.com/@someone", "profile"),
    ("https://www.facebook.com/watch/?v=1234567890123456", "video"),
    ("https://www.facebook.com/share/r/AbCdEf123/", "share"),
])
def test_profile_vs_post_detection(url, kind):
    assert comments.media_ref(url)["kind"] == kind


def test_profile_posts_are_listed_from_the_graph(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    payload = {"data": [{"id": "p1", "message": "post one", "created_time": "2026-11-01T10:00:00+0000",
                         "permalink_url": "https://facebook.com/p1",
                         "comments": {"summary": {"total_count": 12}}}]}
    _mock_client(monkeypatch, payload)
    out = comments.resolve_profile("https://www.facebook.com/zuck/")
    assert out["ok"] is True and out["retrieved"] == 1
    assert out["posts"][0]["comments"] == 12
    assert out["posts"][0]["permalink"] == "https://facebook.com/p1"


def test_x_profile_has_no_permitted_route(monkeypatch):
    monkeypatch.setenv("X_BEARER_TOKEN", "x")
    out = comments.resolve_profile("https://x.com/someone")
    assert out["ok"] is False and out["status"] == "unsupported" and "paid" in out["reason"].lower()


def test_profile_needs_credentials(monkeypatch):
    out = comments.resolve_profile("https://www.facebook.com/zuck/")
    assert out["ok"] is False and out["status"] == "needs_credentials"


# ------------------------------------------------------------------ endpoints
def test_replies_endpoint_round_trip(client, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"data": [{"id": "9", "message": "r", "from": {"name": "A"}}], "paging": {}})
    r = client.post("/api/comments/replies", json={"url": FB_URL, "comment_id": "1001"})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["retrieved"] == 1
    assert "tok" not in r.text


def test_replies_endpoint_validates_the_comment_id(client):
    assert client.post("/api/comments/replies", json={"url": FB_URL, "comment_id": "../../etc"}).status_code == 422
    assert client.post("/api/comments/replies", json={"url": FB_URL, "comment_id": "a b"}).status_code == 422


def test_profile_endpoint_round_trip(client, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"data": [{"id": "p1", "message": "x", "permalink_url": "https://f/p1"}]})
    r = client.post("/api/comments/profile", json={"url": "https://www.facebook.com/zuck/"})
    assert r.status_code == 200 and r.json()["posts"][0]["id"] == "p1"


def test_analytics_on_a_profile_url_lists_posts_instead_of_failing(client, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"data": [{"id": "p1", "message": "x", "permalink_url": "https://f/p1"}]})
    r = client.get("/api/comments/analytics", params={"url": "https://www.facebook.com/zuck/"})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["posts"][0]["id"] == "p1" and body["report"] is None


def test_youtube_is_still_refused_by_every_new_endpoint(client):
    assert client.post("/api/comments/replies",
                       json={"url": URIS["youtube"], "comment_id": "1"}).json()["status"] == "unsupported"
    assert client.post("/api/comments/profile", json={"url": URIS["youtube"]}).json()["status"] == "excluded"
    r = client.get("/api/comments/analytics", params={"url": URIS["youtube"]})
    assert r.json()["ok"] is False and r.json()["status"] == "excluded"


def test_download_flow_is_untouched(client):
    """The viewer is additive: the pages and the download API still behave."""
    assert client.get("/app").status_code == 200
    assert client.get("/api/health").json()["status"] == "ok"
    assert "comments-viewer.js" in client.get("/app").text


# ------------------------------------------------------------------ per-platform, end to end
def _platform_handler(payloads):
    """One handler serving different bodies per endpoint (TikTok needs token + list; Graph needs one call)."""
    def handler(request):
        url = str(request.url)
        for needle, body in payloads.items():
            if needle in url:
                return httpx.Response(200, json=body, request=request)
        return httpx.Response(404, json={"error": {"message": "unexpected"}}, request=request)
    return handler


FB_BODY = {"data": [{"id": "1", "message": "first 🔥", "created_time": "2026-11-20T10:00:00+0000",
                     "like_count": 9, "comment_count": 2, "from": {"id": "100001", "name": "Ana",
                     "picture": {"data": {"url": "https://cdn/a.jpg"}}},
                     "permalink_url": "https://fb/1"}], "paging": {}, "summary": {"total_count": 40}}
IG_BODY = {"data": [{"id": "ig1", "text": "nice 📸", "timestamp": "2026-11-20T08:00:00+0000", "like_count": 4,
                     "from": {"id": "9", "username": "nasa", "profile_picture_url": "https://cdn/i.jpg"},
                     "permalink": "https://ig/p/ig1", "replies": {"data": []}}], "paging": {}}
TT_BODIES = {"oauth/token": {"access_token": "t", "expires_in": 3600},
             "research/video/comment/list": {"data": {"comments": [
                 {"id": "t1", "text": "tiktok comment", "create_time": 1700000000, "like_count": 3,
                  "reply_count": 1, "username": "ana", "display_name": "Ana"}], "has_more": False}}}
# X needs two calls: the parent post (for the real reply_count) and the conversation search that returns replies.
X_BODIES = {"/2/tweets/search/recent": {
                "data": [{"id": "9", "text": "x reply", "author_id": "u1",
                          "created_at": "2026-11-21T10:00:00.000Z",
                          "public_metrics": {"like_count": 5, "reply_count": 0}}],
                "includes": {"users": [{"id": "u1", "name": "Ana", "username": "ana",
                                        "profile_image_url": "https://pbs/a.jpg", "verified": True}]},
                "meta": {"result_count": 1}},
            "/2/tweets/": {"data": {"id": "1234567890123456789",
                                    "conversation_id": "1234567890123456789",
                                    "public_metrics": {"reply_count": 1}}}}

PLATFORM_CASES = [
    ("facebook", "META_ACCESS_TOKEN", FB_BODY, {"author": "Ana", "avatar": "https://cdn/a.jpg",
                                                "likes": 9, "replies": 2, "profile": "https://www.facebook.com/100001"}),
    ("instagram", "INSTAGRAM_ACCESS_TOKEN", IG_BODY, {"author": "nasa", "avatar": "https://cdn/i.jpg",
                                                      "likes": 4, "replies": None, "profile": "https://www.instagram.com/nasa/"}),
    ("tiktok", "TIKTOK_CLIENT_KEY", TT_BODIES, {"author": "Ana", "avatar": None, "likes": 3, "replies": 1,
                                                "profile": "https://www.tiktok.com/@ana"}),
    ("twitter", "X_BEARER_TOKEN", X_BODIES, {"author": "Ana", "avatar": "https://pbs/a.jpg", "likes": 5,
                                           "replies": 0, "profile": "https://x.com/ana"}),
]


@pytest.mark.parametrize("platform,env,body,expected", PLATFORM_CASES)
def test_viewer_gets_the_same_fields_from_every_platform(client, monkeypatch, platform, env, body, expected):
    """Each platform is exercised through the viewer's own endpoint, one at a time."""
    monkeypatch.setenv(env, "value")
    if platform == "tiktok":
        monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "secret")
    if platform == "instagram":
        monkeypatch.setattr(comments, "_ig_cookie_header", lambda: "sessionid=abc")
    # Only TikTok needs more than one endpoint (token, then the list); the others answer one call.
    handler = _platform_handler(body) if platform in ("tiktok", "twitter") else None
    _mock_client(monkeypatch, body, handler=handler)

    r = client.get("/api/comments/analytics", params={"url": URIS[platform]})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["ok"] is True, data.get("reason")
    assert data["comments"], "the viewer needs at least one real record to render"
    c = data["comments"][0]
    assert c["author"] == expected["author"]
    assert c["avatar"] == expected["avatar"]          # None stays None — never a placeholder URL
    assert c["likes"] == expected["likes"]
    assert c["replies"] == expected["replies"]
    assert c["profile_url"] == expected["profile"]
    assert c["text"]
    assert c["source"] in ("platform", "retrieved_public")
    assert "verified" in c
    assert data["platform"] == platform


@pytest.mark.parametrize("platform", ["facebook", "instagram", "tiktok", "twitter"])
def test_viewer_reports_the_platform_reason_when_it_cannot_read(client, platform):
    """No credentials, no fabricated rows: the viewer gets a status it can explain."""
    data = client.get("/api/comments/analytics", params={"url": URIS[platform]}).json()
    assert data["ok"] is False
    assert data["status"] in ("needs_credentials", "unsupported")
    assert data["reason"] and data["comments"] == [] and data["report"] is None


def test_youtube_never_reaches_the_viewer(client):
    html = client.get("/app").text
    assert "comments-viewer.js" in html
    data = client.get("/api/comments/analytics", params={"url": URIS["youtube"]}).json()
    assert data["status"] == "excluded" and data["comments"] == []


# ------------------------------------------------------------------ the contracts "Load more" depends on
def test_analytics_hands_back_the_cursor_that_continues_the_collection(client, monkeypatch):
    """The viewer's "Load more" POSTs this cursor. Without it the button could only repeat page one."""
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    monkeypatch.setattr(settings, "comments_max_pages", 1)   # stop while the platform still has more
    _mock_client(monkeypatch, FB_PAGE)
    body = client.get("/api/comments/analytics", params={"url": FB_URL}).json()
    assert body["has_more"] is True
    assert body["next_cursor"] == "CURSOR2", "the cursor the next request needs must travel with the answer"


def test_analytics_never_offers_a_cursor_when_there_is_nothing_more(client, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {**FB_PAGE, "paging": {}})
    body = client.get("/api/comments/analytics", params={"url": FB_URL}).json()
    assert body["has_more"] is False and body["next_cursor"] is None


def test_a_repeated_cursor_cannot_loop_forever(monkeypatch):
    """A provider that echoes the same cursor must not make fetch_all spin to the record cap."""
    calls = {"n": 0}

    def fake_fetch(url, *, cursor=None, limit=25, refresh=False, info=None):
        calls["n"] += 1
        return {"ok": True, "platform": "facebook", "comments": [{"id": f"c{calls['n']}"}],
                "next_cursor": "SAME", "platform_total": None, "support": {}}

    monkeypatch.setattr(comments, "fetch", fake_fetch)
    out = comments.fetch_all(FB_URL, max_pages=8)
    assert calls["n"] == 2, "page one + the page that stopped it — not all eight"
    assert out["has_more"] is False and out["next_cursor"] is None


def test_the_record_ceiling_is_not_reported_as_more_available(monkeypatch):
    monkeypatch.setattr(settings, "comments_max_records", 2)
    pages = {"n": 0}

    def fake_fetch(url, *, cursor=None, limit=25, refresh=False, info=None):
        pages["n"] += 1
        return {"ok": True, "platform": "facebook", "comments": [{"id": f"p{pages['n']}{i}"} for i in range(2)],
                "next_cursor": f"C{pages['n']}", "platform_total": None, "support": {}}

    monkeypatch.setattr(comments, "fetch", fake_fetch)
    out = comments.fetch_all(FB_URL, max_pages=8)
    assert out["retrieved"] == 2 and out["has_more"] is False and out["next_cursor"] is None


# ------------------------------------------------------------------ records the platform sends without ids
def test_a_comment_without_an_id_is_kept_and_not_merged_into_another(monkeypatch):
    """``str(raw.get("id"))`` used to make every id-less record the string "None" — dedupe then ate all
    but the first one, silently shortening the list the reader sees."""
    page = {"data": [{"message": "first, id-less", "from": {"name": "A"}},
                     {"message": "second, id-less", "from": {"name": "B"}},
                     {"id": "7", "message": "has an id", "from": {"name": "C"}}],
            "paging": {}, "summary": {"total_count": 3}}
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, page)
    out = comments.fetch_all(FB_URL)
    texts = [c["text"] for c in out["comments"]]
    assert texts == ["first, id-less", "second, id-less", "has an id"], texts
    assert out["comments"][0]["id"] is None, 'a missing id must be null, never the string "None"'


def test_the_same_id_less_record_from_two_pages_is_still_deduplicated(monkeypatch):
    identical = {"message": "same", "from": {"name": "A"}, "created_time": "2026-11-20T10:00:00+0000"}
    pages = [{"data": [identical], "paging": {"cursors": {"after": "N"}, "next": "x"}},
             {"data": [identical], "paging": {}}]
    state = {"i": 0}

    def handler(request):
        body = pages[min(state["i"], len(pages) - 1)]
        state["i"] += 1
        return httpx.Response(200, json=body, request=request)

    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    monkeypatch.setattr(comments, "_client",
                        lambda extra=None: httpx.Client(transport=httpx.MockTransport(handler)))
    out = comments.fetch_all(FB_URL, max_pages=2)
    assert len(out["comments"]) == 1


# ------------------------------------------------------------------ replies: counts are not records
def test_reply_records_are_only_offered_where_they_can_be_read(monkeypatch):
    """A reply *count* is always available; the reply *records* need the Graph surface plus a token."""
    ref = comments.media_ref(URIS["facebook"])
    assert comments._replies_readable(ref) is False, "no token → no promise of reply records"

    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    comments.cache.clear()
    _mock_client(monkeypatch, FB_PAGE)
    assert comments.fetch(URIS["facebook"], limit=5)["replies_available"] is True


@pytest.mark.parametrize("platform,expected", [("facebook", False), ("instagram", False),
                                               ("tiktok", False), ("twitter", False)])
def test_platforms_without_a_reply_edge_never_offer_reply_records(platform, expected, monkeypatch):
    """The single predicate the viewer's button depends on: no edge (TikTok, X) or no token → no button."""
    ref = comments.media_ref(URIS[platform])
    assert comments._replies_readable(ref) is expected


ICON = re.compile(r"^\s{2}'?([A-Za-z0-9-]+)'?:\s*['\"<]", re.MULTILINE)


def _js(name):
    root = Path(__file__).resolve().parent
    for candidate in (root / "static" / "js" / name, root / name):
        if candidate.exists():
            return candidate.read_text()
    raise AssertionError(f"{name} is missing from the tree")


def test_every_icon_name_the_comment_ui_uses_exists():
    """A name the set does not define renders an empty box (or, for a tab array, the info glyph).

    The names below are the ones the comment UI passes to icon() — literal calls plus the lookup tables it
    builds for tabs, sentiment classes and source badges.
    """
    known = set(ICON.findall(_js("icons.js")))
    used = set()
    for name in ("comments.js", "comments-viewer.js"):
        src = _js(name)
        used |= set(re.findall(r"icon\(\s*'([a-z0-9-]+)'", src))
        # tab tables: [id, i18n key, icon] — the third slot is an icon name, the sentiment table's is a CSS class
        used |= set(re.findall(r"\[\s*'(?:preview|top|sentiment|activity|emoji|timeline|replies)'\s*,\s*'ci\.[A-Za-z]+'"
                               r"\s*,\s*'([a-z0-9-]+)'\s*\]", src))
        used |= set(re.findall(r"\[\s*'ci\.[A-Za-z]+'\s*,\s*'ci-lb-[a-z]+'\s*,\s*'([a-z0-9-]+)'\s*\]", src))
    missing = sorted(used - known)
    assert not missing, f"icon names with no glyph: {missing}"


def test_the_no_match_copy_has_one_query_slot_and_a_count():
    src = _js("comments-i18n.js")
    for lang in ("en", "bn"):
        block = src.split(f"  {lang}: {{", 1)[1]
        line = next(ln for ln in block.splitlines() if "'cv.noMatchBody'" in ln)
        assert line.count("{q}") == 1, f"{lang}: the query is substituted once, not twice — {line.strip()}"
        assert "{n}" in line, f"{lang}: the reader is told how many comments were searched — {line.strip()}"


def test_the_replies_button_is_gated_on_readability_in_the_viewer_source():
    src = (Path(__file__).resolve().parent / "static" / "js" / "comments-viewer.js")
    if not src.exists():                    # flat uploads keep it in the repo root
        src = Path(__file__).resolve().parent / "comments-viewer.js"
    text = src.read_text()
    assert "state.repliesOk && c.id" in text, "a reply count alone must not produce an expandable button"
    assert "hint: state.hint || undefined" in text, "page 2 must carry the same content hint as page 1"
    assert "cursor: state.cursor" in text


# ------------------------------------------------------------------ photo / carousel posts carry a count too
def test_a_carousel_post_keeps_the_platform_comment_count():
    """Without the counter a photo/carousel post could never offer the viewer — the button is built from it."""
    from app.media import build_gallery
    d = build_gallery({"platform": "instagram", "media_type": "carousel", "id": "A", "title": "T",
                       "comment_count": 87, "items": [
                           {"index": 1, "type": "image", "url": "https://scontent.cdninstagram.com/a.jpg",
                            "preview": "https://scontent.cdninstagram.com/a.jpg", "ext": "jpg"}]},
                      "https://www.instagram.com/p/A/")
    assert d["type"] == "gallery" and d["comment_count"] == 87


def test_a_gallery_without_a_counter_stays_null_instead_of_zero():
    from app.media import build_gallery
    d = build_gallery({"platform": "facebook", "media_type": "album", "id": "B", "title": "T", "items": [
        {"index": 1, "type": "image", "url": "https://scontent.xx.fbcdn.net/a.jpg",
         "preview": "https://scontent.xx.fbcdn.net/a.jpg", "ext": "jpg"}]},
        "https://www.facebook.com/media/set/?set=a.1")
    assert d["comment_count"] is None, "an unknown count must not be reported as zero comments"


def test_the_queue_offers_comments_without_waiting_for_the_transfer():
    """The chip lives on the job card, not the result panel, so it is rendered for every live status."""
    app = _js("app.js")
    assert "viewerButton(j.url, j.platform, null)" in app, "the queue chip must use the same trigger"
    start = app.index("function itemContent(j)")
    end = app.index("function fileExpiry(j)")
    body = app[start:end]
    assert "actions: actions + commentsChip" in body
    assert "j.kind === 'convert' ? ''" in body, "a converted file has no post to read comments from"


def test_the_gallery_result_panel_pairs_the_count_with_the_viewer():
    app = _js("app.js")
    assert "galleryComments(d)" in app
    start = app.index("function galleryComments(d)")
    body = app[start:start + 420]
    assert "commentStat(d.platform, url, d.comment_count" in body
    assert "viewerButton" not in body, "commentStat already renders the trigger — one button, not two"
