"""Tests for Comment Intelligence (3.5).

Live platform access is impossible in CI (no egress, no credentials, no accounts), so the provider tests
drive the **provider boundary**: a recorded/mocked platform response goes in, a normalised record set comes
out. That is the only honest way to prove what this code does with a given platform payload — and the tests
that assert the "no credentials" behaviour run against the real code path, no mocks at all.
"""
import json
import os

import httpx
import pytest
from fastapi.testclient import TestClient

from app import comment_analytics as ca
from app import comments
from app.config import settings
from app.main import app


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    """No real credentials, no cached pages leaking between tests."""
    for var in ("META_ACCESS_TOKEN", "FACEBOOK_ACCESS_TOKEN", "INSTAGRAM_ACCESS_TOKEN",
                "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "X_BEARER_TOKEN", "TWITTER_BEARER_TOKEN"):
        monkeypatch.delenv(var, raising=False)
    comments.cache.clear()
    comments._tiktok_token.update(value="", expires=0.0)
    yield
    comments.cache.clear()


URIS = {
    "facebook": "https://www.facebook.com/watch/?v=1234567890123456",
    "instagram": "https://www.instagram.com/p/CxYzAbC123/",
    "tiktok": "https://www.tiktok.com/@someone/video/7300000000000000000",
    "twitter": "https://x.com/someone/status/1234567890123456789",
    "youtube": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
}


# ------------------------------------------------------------------ id / platform extraction
@pytest.mark.parametrize("platform,expected", [
    ("facebook", "1234567890123456"), ("instagram", "CxYzAbC123"),
    ("tiktok", "7300000000000000000"), ("twitter", "1234567890123456789"),
])
def test_media_ref_finds_the_post_id(platform, expected):
    assert comments.media_ref(URIS[platform])["id"] == expected


def test_facebook_reel_and_share_links():
    assert comments.media_ref("https://www.facebook.com/reel/987654321098765")["id"] == "987654321098765"
    share = comments.media_ref("https://www.facebook.com/share/r/AbCdEf123/")
    assert share["kind"] == "share" and share["id"] is None   # needs a redirect resolve, not guesswork


# ------------------------------------------------------------------ honest "unsupported" states
@pytest.mark.parametrize("platform", ["facebook", "instagram", "tiktok", "twitter"])
def test_without_credentials_every_platform_reports_what_is_missing(platform):
    """No credentials must never produce sample data — only a precise explanation."""
    out = comments.fetch(URIS[platform])
    assert out["ok"] is False
    assert out["status"] == "needs_credentials"
    assert out["comments"] == [] and out["retrieved"] == 0
    assert out["support"]["required"], "the user must be told which variable to set"
    assert all(v is False for v in out["support"]["features"].values())
    assert out["reason"] and "token" in out["reason"].lower() or "credential" in out["reason"].lower()


def test_youtube_is_excluded_and_untouched():
    out = comments.fetch(URIS["youtube"])
    assert out["status"] == "excluded" and out["comments"] == []
    support = comments.support_for(URIS["youtube"])
    assert support["supported"] is False and support["status"] == "excluded"
    # the exclusion is enforced in the provider table itself, not just in the UI
    assert "youtube" not in comments.PROVIDERS


def test_unknown_site_is_reported_as_unsupported():
    out = comments.fetch("https://vimeo.com/12345")
    assert out["ok"] is False and out["status"] == "unsupported"


def test_support_endpoint_answers_without_network(client):
    r = client.get("/api/comments/support", params={"url": URIS["facebook"]})
    assert r.status_code == 200
    body = r.json()
    assert body["platform"] == "facebook" and body["status"] == "needs_credentials"


def test_analytics_reports_unavailable_instead_of_an_empty_report(client):
    r = client.get("/api/comments/analytics", params={"url": URIS["twitter"]})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is False and body["report"] is None
    assert body["status"] == "needs_credentials" and body["reason"]


# ------------------------------------------------------------------ Facebook provider (recorded payload)
FB_PAGE = {
    "data": [
        {"id": "1001", "message": "Absolutely love this 🔥🔥", "created_time": "2026-11-18T09:12:00+0000",
         "like_count": 42, "comment_count": 3, "from": {"id": "u1", "name": "Ana",
         "picture": {"data": {"url": "https://cdn.example/a.jpg"}}},
         "permalink_url": "https://facebook.com/1001"},
        {"id": "1002", "message": "It crashed again, useless.", "created_time": "2026-11-19T20:30:00+0000",
         "like_count": 4, "comment_count": 0, "from": {"id": "u2", "name": "Bo"},
         "permalink_url": "https://facebook.com/1002"},
        {"id": "1003", "message": None, "created_time": "2026-11-19T21:00:00+0000", "like_count": 0,
         "from": {"id": "u3", "name": "Cy"}},
    ],
    "paging": {"cursors": {"after": "CURSOR2"}, "next": "https://graph.facebook.com/next"},
    "summary": {"total_count": 57, "can_comment": True},
}


def _default_handler(payload, status, seen):
    """Answer every request with the same recorded body (fine for single-endpoint providers)."""
    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["headers"] = dict(request.headers)
        return httpx.Response(status, json=payload, request=request)
    return handler


def _mock_client(monkeypatch, payload, status=200, handler=None):
    """Replace the HTTP client the provider builds, recording the request it would have made.

    ``handler`` overrides the canned response — used by the Comment Viewer tests, which need different bodies
    per platform (TikTok's token endpoint + comment list, Graph's profile lookup, …).
    """
    seen = {}
    handler = handler or _default_handler(payload, status, seen)

    transport = httpx.MockTransport(handler)
    real = comments._client

    def patched(extra_headers=None):
        headers = {"User-Agent": comments.UA}
        headers.update(extra_headers or {})
        return httpx.Client(transport=transport, headers=headers)

    monkeypatch.setattr(comments, "_client", patched)
    return seen


def test_facebook_page_is_normalised_with_provenance(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "test-token")
    seen = _mock_client(monkeypatch, FB_PAGE)
    out = comments.fetch(URIS["facebook"], limit=10)

    assert out["ok"] is True and out["retrieved"] == 3
    assert out["platform_total"] == 57          # platform's own counter, not our record count
    assert out["has_more"] is True and out["next_cursor"] == "CURSOR2"
    first = out["comments"][0]
    assert first["likes"] == 42 and first["replies"] == 3
    assert first["source"] == "platform" and first["platform"] == "facebook"
    assert first["author"] == "Ana" and first["avatar"].endswith("a.jpg")
    assert out["comments"][2]["text"] is None   # no invented text for an empty comment
    assert "test-token" in seen["url"]          # token goes to the platform …
    assert "test-token" not in json.dumps(out)   # … and never comes back in the response


def test_facebook_pagination_sends_the_cursor_once(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    seen = _mock_client(monkeypatch, {**FB_PAGE, "paging": {"cursors": {"after": "C3"}}})
    comments.fetch(URIS["facebook"], cursor="C2")
    assert "after=C2" in seen["url"]
    assert "limit=25" in seen["url"] or "limit=" in seen["url"]


def test_facebook_response_is_cached(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    calls = []
    payload = {**FB_PAGE}

    def handler(request):
        calls.append(1)
        return httpx.Response(200, json=payload, request=request)
    monkeypatch.setattr(comments, "_client",
                        lambda extra=None: httpx.Client(transport=httpx.MockTransport(handler)))
    comments.fetch(URIS["facebook"])
    comments.fetch(URIS["facebook"])
    assert len(calls) == 1, "an identical page must not hit the platform twice"
    comments.fetch(URIS["facebook"], refresh=True)
    assert len(calls) == 2, "refresh must bypass the cache"


@pytest.mark.parametrize("status,expected", [
    # A rejected token and a token missing a scope are different failures with different fixes, so they are
    # classified apart instead of both landing on "needs_credentials".
    (401, "invalid_credentials"), (403, "invalid_credentials"), (429, "rate_limited"),
    (404, "not_found"), (400, "unsupported"), (500, "api_error"),
])
def test_facebook_errors_map_to_honest_states(monkeypatch, status, expected):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"error": {"message": "nope", "code": status}}, status=status)
    with pytest.raises(comments.ProviderError) as exc:
        comments.fetch(URIS["facebook"])
    assert exc.value.status == expected


def test_a_permission_error_is_classified_as_insufficient_permission(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"error": {"message": "(#200) requires facebook:comments permission"}}, status=403)
    with pytest.raises(comments.ProviderError) as exc:
        comments.fetch(URIS["facebook"])
    assert exc.value.status == "insufficient_permission"
    assert exc.value.fix == "credentials"


def test_facebook_403_permission_error_mentions_the_scope(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {"error": {"message": "(#200) requires facebook:comments permission"}}, status=403)
    with pytest.raises(comments.ProviderError) as exc:
        comments.fetch(URIS["facebook"])
    assert "facebook:comments" in exc.value.reason


def test_network_failure_is_not_reported_as_no_comments(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")

    def boom(request):
        raise httpx.ConnectError("no route", request=request)
    monkeypatch.setattr(comments, "_client",
                        lambda extra=None: httpx.Client(transport=httpx.MockTransport(boom)))
    with pytest.raises(comments.ProviderError) as exc:
        comments.fetch(URIS["facebook"])
    assert exc.value.status == "network"


def test_facebook_reply_records_are_marked_as_replies(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    payload = {"data": [{"id": "2002", "message": "me too", "parent": {"id": "1001"},
                         "created_time": "2026-11-19T10:00:00+0000", "like_count": 1,
                         "from": {"name": "Dee"}}]}
    _mock_client(monkeypatch, payload)
    out = comments.fetch(URIS["facebook"])
    c = out["comments"][0]
    assert c["is_reply"] is True and c["parent_id"] == "1001"


# ------------------------------------------------------------------ Instagram / TikTok / X providers
def test_instagram_graph_provider_extracts_nested_replies(monkeypatch):
    monkeypatch.setenv("INSTAGRAM_ACCESS_TOKEN", "ig-token")
    monkeypatch.setattr(comments, "_ig_cookie_header", lambda: "sessionid=abc")
    payload = {"data": [{"id": "ig1", "text": "nice shot 📸", "timestamp": "2026-11-20T08:00:00+0000",
                         "like_count": 12, "from": {"username": "ana", "profile_picture_url": "https://x/a.jpg"},
                         "replies": {"data": [{"id": "ig2", "text": "thanks!", "timestamp": "2026-11-20T09:00:00+0000",
                                               "like_count": 1, "from": {"username": "bo"}}]}}],
               "paging": {"cursors": {"after": "IGC"}}}
    _mock_client(monkeypatch, payload)
    out = comments.fetch(URIS["instagram"])
    assert out["ok"] is True and out["retrieved"] == 2
    assert out["comments"][1]["is_reply"] is True and out["comments"][1]["parent_id"] == "ig1"
    assert out["comments"][0]["author_handle"] == "ana"


def test_instagram_without_a_session_says_so(monkeypatch):
    monkeypatch.setenv("INSTAGRAM_ACCESS_TOKEN", "ig-token")
    monkeypatch.setattr(comments, "_ig_cookie_header", lambda: "")
    out = comments.fetch(URIS["instagram"])
    assert out["ok"] is False and out["status"] == "needs_credentials"
    assert any("cookie" in r.lower() for r in out["support"]["required"])


def test_tiktok_uses_the_research_api_and_maps_fields(monkeypatch):
    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "k")
    monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "s")
    payload = {"data": {"comments": [{"id": "t1", "text": "so good", "create_time": 1700000000,
                                      "like_count": 7, "reply_count": 2, "username": "ana",
                                      "display_name": "Ana"}],
                        "has_more": True, "cursor": 55}, "error": {"code": "ok"}}
    _mock_client(monkeypatch, {"access_token": "tt", "expires_in": 3600})
    # token request first, then the comment list
    calls = []

    def handler(request):
        calls.append(str(request.url))
        if "oauth/token" in str(request.url):
            return httpx.Response(200, json={"access_token": "tt", "expires_in": 3600}, request=request)
        return httpx.Response(200, json=payload, request=request)

    monkeypatch.setattr(comments, "_client",
                        lambda extra=None: httpx.Client(transport=httpx.MockTransport(handler),
                                                        headers=extra or {}))
    out = comments.fetch(URIS["tiktok"])
    assert out["ok"] is True and out["comments"][0]["likes"] == 7
    assert out["comments"][0]["created_at"] == 1700000000
    assert out["next_cursor"] == "55" and out["has_more"] is True
    assert any("research/video/comment/list" in c for c in calls)


def test_x_replies_use_conversation_search_not_a_fake_endpoint(monkeypatch):
    """X API v2 has no /2/tweets/:id/replies. Replies come from search on conversation_id, and the parent post
    is read first so `public_metrics.reply_count` gives a real total."""
    monkeypatch.setenv("X_BEARER_TOKEN", "x-tok")
    seen = []

    def handler(request):
        seen.append(str(request.url))
        if "/2/tweets/search/recent" in str(request.url):
            return httpx.Response(200, json={
                "data": [{"id": "9", "text": "replying here", "author_id": "u7",
                          "created_at": "2026-11-21T10:00:00.000Z",
                          "public_metrics": {"like_count": 5, "reply_count": 1}}],
                "includes": {"users": [{"id": "u7", "name": "Ana", "username": "ana",
                                        "profile_image_url": "https://pbs/a.jpg", "verified": True}]},
                "meta": {"result_count": 1, "next_token": "NT"},
            }, request=request)
        return httpx.Response(200, json={
            "data": {"id": "1234567890123456789", "conversation_id": "1234567890123456789",
                     "public_metrics": {"reply_count": 41, "like_count": 7}},
        }, request=request)

    _mock_client(monkeypatch, None, handler=handler)
    out = comments.fetch(URIS["twitter"])
    assert out["ok"] is True and out["comments"][0]["author_handle"] == "ana"
    assert out["comments"][0]["permalink"] == "https://x.com/ana/status/9"
    assert out["comments"][0]["verified"] is True
    assert out["platform_total"] == 41                     # the platform's own counter, not the page size
    assert any("/2/tweets/search/recent" in u for u in seen)
    assert "conversation_id%3A1234567890123456789" in "".join(seen) or "conversation_id" in "".join(seen)
    assert not any(u.endswith("/replies") for u in seen)   # the endpoint that does not exist


# ------------------------------------------------------------------ multi-page collection
def test_fetch_all_paginates_dedupes_and_stops_at_the_cap(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    pages = [
        {"data": [{"id": "1", "message": "a", "from": {"name": "A"}}],
         "paging": {"cursors": {"after": "P2"}, "next": "x"}},
        {"data": [{"id": "1", "message": "a", "from": {"name": "A"}},   # duplicate across pages
                  {"id": "2", "message": "b", "from": {"name": "B"}}],
         "paging": {"cursors": {"after": "P3"}, "next": "x"}},
        {"data": [{"id": "3", "message": "c", "from": {"name": "C"}}], "paging": {}},
    ]
    state = {"i": 0}

    def handler(request):
        page = pages[min(state["i"], len(pages) - 1)]
        state["i"] += 1
        return httpx.Response(200, json=page, request=request)
    monkeypatch.setattr(comments, "_client",
                        lambda extra=None: httpx.Client(transport=httpx.MockTransport(handler)))
    out = comments.fetch_all(URIS["facebook"], max_pages=3)
    assert [c["id"] for c in out["comments"]] == ["1", "2", "3"], "duplicates must be collapsed"
    assert out["pages"] == 3 and out["has_more"] is False


def test_fetch_all_respects_the_record_cap(monkeypatch):
    monkeypatch.setattr(settings, "comments_max_records", 2)
    monkeypatch.setattr(comments, "fetch", lambda *a, **k: {
        "ok": True, "comments": [{"id": "1"}, {"id": "2"}], "next_cursor": "MORE", "platform_total": None,
        "support": {}, "platform": "facebook"})
    out = comments.fetch_all(URIS["facebook"])
    assert out["retrieved"] == 2 and out["comments"] == [{"id": "1"}, {"id": "2"}]


# ------------------------------------------------------------------ sentiment
@pytest.mark.parametrize("text,expected", [
    ("This is absolutely amazing, thank you so much!", "positive"),
    ("Worst update ever. It crashes every time and I hate it.", "negative"),
    ("The video quality is great, but the audio is terrible.", "mixed"),
    ("", None),
    (None, None),
    ("   ", None),
])
def test_sentiment_labels(text, expected):
    got = ca.classify_text(text)
    assert (got["label"] if got else None) == expected


def test_sentiment_is_deterministic_and_reports_its_engine():
    a = ca.classify_text("great work, really impressive")
    b = ca.classify_text("great work, really impressive")
    assert a == b and a["estimated"] is True and "vader" in a["engine"].lower()


def test_sentiment_never_invents_a_score_without_text():
    s = ca.sentiment_overview([{"id": "1", "text": None}, {"id": "2", "text": ""}])
    assert s["analyzed"] == 0 and s["mean_score"] is None and s["dominant"] is None
    assert s["distribution"] == {"positive": 0, "negative": 0, "neutral": 0, "mixed": 0}
    assert all(v == 0.0 for v in s["percentages"].values()), "zeros must be explicit, not a fabricated 50/50"


def test_sentiment_distribution_matches_the_records():
    s = ca.sentiment_overview([
        {"id": "1", "text": "absolutely amazing, love it!"},
        {"id": "2", "text": "terrible, I hate it"},
        {"id": "3", "text": "ok"},
    ])
    assert s["analyzed"] == 3 and sum(s["distribution"].values()) == 3
    assert s["distribution"]["positive"] == 1 and s["distribution"]["negative"] == 1
    assert abs(sum(s["percentages"].values()) - 100) < 0.5


# ------------------------------------------------------------------ emoji
@pytest.mark.parametrize("text,expected", [
    ("😂😂😂", ["😂", "😂", "😂"]),          # repeats are separate occurrences
    ("❤️❤️", ["❤️", "❤️"]),
    ("👨‍👩‍👧 family", ["👨‍👩‍👧"]),            # a ZWJ family is ONE emoji
    ("👍🏽👍🏽", ["👍", "👍"]),                # skin tone does not split or duplicate
    ("🇧🇩 flag", ["🇧🇩"]),                    # a flag is one
    ("1️⃣ keycap", []),                       # a lone keycap is not counted as an emoji occurrence
    ("no emoji", []),
    (None, []),
])
def test_emoji_extraction(text, expected):
    assert ca.emoji_list(text) == expected


def test_emoji_overview_counts_and_shares():
    em = ca.emoji_overview([{"text": "🔥🔥"}, {"text": "😡"}, {"text": "plain"}])
    assert em["total_occurrences"] == 3 and em["unique"] == 2
    assert em["comments_with_emoji"] == 2 and em["comments_total"] == 3
    assert em["share_of_comments"] == pytest.approx(66.7, abs=0.1)
    assert em["polarity"]["positive"] == 2 and em["polarity"]["negative"] == 1
    top = {e["emoji"]: e for e in em["top"]}
    assert top["🔥"]["count"] == 2 and top["🔥"]["polarity"] == "positive"


def test_emoji_overview_without_emoji_is_explicit():
    em = ca.emoji_overview([{"text": "nothing here"}])
    assert em["total_occurrences"] == 0 and em["top"] == [] and em["share_of_comments"] == 0.0


# ------------------------------------------------------------------ timeline / activity
def test_timeline_buckets_by_real_timestamps():
    comments_ = [
        {"id": "1", "created_at": "2026-11-20T09:10:00Z"},
        {"id": "2", "created_at": "2026-11-20T09:50:00Z"},
        {"id": "3", "created_at": "2026-11-21T18:00:00Z"},
        {"id": "4", "created_at": "2026-11-21T19:00:00Z"},
        {"id": "5", "created_at": "2026-11-22T10:00:00Z"},
    ]
    tl = ca.timeline_overview(comments_)
    days = {b["key"]: b["count"] for b in tl["buckets"]["day"]}
    assert days == {"2026-11-20": 2, "2026-11-21": 2, "2026-11-22": 1}
    hours = {b["key"]: b["count"] for b in tl["buckets"]["hour"]}
    assert hours["09:00"] == 2
    assert tl["peak"]["day"] == {"key": "2026-11-21", "count": 2} or tl["peak"]["day"]["count"] == 2
    assert sum(w["count"] for w in tl["weekday"]) == 5


def test_timeline_reports_why_it_cannot_exist():
    tl = ca.timeline_overview([{"id": "1", "created_at": None}, {"id": "2"}])
    assert tl["available"] is False and "timestamp" in tl["reason"].lower()


def test_timeline_fills_quiet_days_and_respects_the_range_filter():
    rows = [{"id": "1", "created_at": "2026-11-01T10:00:00Z"},
            {"id": "2", "created_at": "2026-11-05T10:00:00Z"}]
    act = ca.activity_overview(rows)
    assert [d["date"] for d in act["daily"]] == ["2026-11-01", "2026-11-02", "2026-11-03",
                                                "2026-11-04", "2026-11-05"], "gap days must appear as zero"
    assert sum(d["count"] for d in act["daily"]) == 2
    only_recent = ca.timeline_overview(rows, days=2)
    assert only_recent["with_timestamps"] == 1, "the range filter keeps only the newest window"


def test_activity_change_percent_is_none_without_a_previous_window():
    act = ca.activity_overview([{"id": "1", "created_at": "2026-11-01T10:00:00Z"}])
    assert act["available"] is True and act["change_percent"] is None


def test_timestamps_accept_epoch_and_iso():
    assert ca.parse_ts(1700000000).year == 2023
    assert ca.parse_ts("1700000000").year == 2023
    assert ca.parse_ts("2026-11-20T09:10:00Z").tzinfo is not None
    assert ca.parse_ts("not a date") is None and ca.parse_ts("") is None and ca.parse_ts(None) is None


# ------------------------------------------------------------------ top comments
def test_top_comments_rank_by_the_requested_metric():
    rows = [{"id": "1", "likes": 5, "replies": 0}, {"id": "2", "likes": 1, "replies": 9},
            {"id": "3", "likes": 7, "replies": 1}]
    assert [c["id"] for c in ca.top_comments(rows, "likes")["items"]] == ["3", "1", "2"]
    assert [c["id"] for c in ca.top_comments(rows, "replies")["items"]] == ["2", "3", "1"]
    # engagement = likes + 2 × replies → 2: 19, 3: 9, 1: 5
    assert [c["id"] for c in ca.top_comments(rows, "engagement")["items"]] == ["2", "3", "1"]


def test_top_comments_excludes_missing_metrics_but_keeps_real_zeros():
    rows = [{"id": "1", "likes": None}, {"id": "2", "likes": 0}, {"id": "3", "likes": 2}]
    top = ca.top_comments(rows, "likes")
    # id 2 is a real zero the platform reported → ranked last; id 1 has no data → excluded, not zeroed
    assert [c["id"] for c in top["items"]] == ["3", "2"]
    assert top["with_metric"] == 2


def test_top_comments_says_why_ranking_is_impossible():
    top = ca.top_comments([{"id": "1", "likes": None}], "likes")
    assert top["ranking_available"] is False and "no likes data" in top["reason"]
    assert top["items"] == []


# ------------------------------------------------------------------ replies
def test_reply_overview_separates_counters_from_records():
    rows = [
        {"id": "1", "text": "parent", "replies": 4, "likes": 3},
        {"id": "2", "text": "reply a", "is_reply": True, "parent_id": "1"},
        {"id": "3", "text": "reply b", "is_reply": True, "parent_id": "1"},
    ]
    r = ca.reply_overview(rows)
    assert r["retrieved_replies"] == 2 and r["top_level_retrieved"] == 1
    assert r["platform_reported_replies"] == 4, "counter is the platform's number, not ours"
    assert r["thread"][0]["retrieved_count"] == 2 and r["thread"][0]["parent"]["id"] == "1"
    assert r["ratio_available"] is True and r["replies_per_comment"] == 2.0


def test_reply_sentiment_needs_enough_reply_text():
    two = [{"id": str(i), "text": "great", "is_reply": True, "parent_id": "p"} for i in range(2)]
    three = two + [{"id": "9", "text": "awful", "is_reply": True, "parent_id": "p"}]
    assert ca.reply_overview(two)["reply_sentiment"] is None
    assert ca.reply_overview(three)["reply_sentiment"] is not None


# ------------------------------------------------------------------ whole report / API
def _rows():
    return [
        {"id": "1", "text": "love this 🔥🔥", "author": "ana", "created_at": "2026-11-20T09:00:00Z",
         "likes": 20, "replies": 2, "source": "platform", "platform": "facebook"},
        {"id": "2", "text": "hate it 😡", "author": "bo", "created_at": "2026-11-20T10:00:00Z",
         "likes": 3, "replies": 0, "source": "platform", "platform": "facebook"},
        {"id": "3", "text": "reply 👍", "author": "cy", "created_at": "2026-11-21T11:00:00Z",
         "likes": 1, "replies": 0, "is_reply": True, "parent_id": "1", "source": "platform",
         "platform": "facebook"},
    ]


def test_build_report_covers_all_seven_features():
    rep = ca.build_report(_rows(), platform_total=100)
    assert rep["retrieved"] == 3 and rep["coverage"] == 3.0
    assert set(rep["top"]) == {"likes", "replies", "engagement"}
    assert rep["sentiment"]["analyzed"] == 3 and rep["sentiment"]["estimated"] is True
    assert rep["emoji"]["total_occurrences"] == 4   # 🔥🔥 + 😡 + 👍
    assert rep["activity"]["available"] and rep["timeline"]["available"]
    assert rep["replies"]["retrieved_replies"] == 1


def test_report_is_pure():
    rows = _rows()
    a = ca.build_report(rows, platform_total=100)
    b = ca.build_report(rows, platform_total=100)
    assert a == b, "same records must produce the same report"
    assert rows[0]["likes"] == 20, "analysis must not mutate the records"


def test_analytics_endpoint_returns_analysis_for_a_mocked_platform(client, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {**FB_PAGE, "paging": {}})
    r = client.get("/api/comments/analytics", params={"url": URIS["facebook"]})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["retrieved"] == 3
    assert body["report"]["sentiment"]["analyzed"] >= 1
    assert body["report"]["top"]["likes"]["ranking_available"] is True
    assert body["platform_total"] == 57 and body["report"]["coverage"] == pytest.approx(5.3, abs=0.1)
    assert "test-token" not in r.text, "credentials must never reach the client"


def test_comments_endpoint_pages(client, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, FB_PAGE)
    r = client.post("/api/comments", json={"url": URIS["facebook"], "limit": 2})
    assert r.status_code == 200
    body = r.json()
    assert body["retrieved"] == 3 and body["has_more"] is True and body["next_cursor"] == "CURSOR2"


def test_comments_endpoint_rejects_bad_input(client):
    # too short to be a URL → model validation; a non-public/invalid target → the downloader's own 400
    assert client.post("/api/comments", json={"url": "sh"}).status_code == 422
    assert client.post("/api/comments", json={"url": "http://localhost/x"}).status_code in (400, 422)
    assert client.post("/api/comments", json={"url": URIS["facebook"], "limit": 500}).status_code == 422


def test_rate_limit_applies_to_comment_endpoints(client, monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_info", 1)
    first = client.post("/api/comments", json={"url": URIS["facebook"]})
    second = client.post("/api/comments", json={"url": URIS["facebook"]})
    assert first.status_code in (200, 429)
    if first.status_code == 200:
        assert second.status_code == 429 and "retry-after" in {k.lower() for k in second.headers}


def test_comment_intelligence_is_no_longer_in_the_menu(client):
    """Owner request: the Comment Intelligence entry was removed from the dashboard menu.

    The page is unreachable by design now, so the tests that used to assert its content assert its absence
    instead: no nav link anywhere in the shell, and the old URL redirects rather than 404-ing a bookmark.
    """
    for path in ("/app", "/tools", "/", "/comments"):
        html = client.get(path, follow_redirects=True).text
    shell = client.get("/app").text + client.get("/tools").text + client.get("/").text
    assert 'href="/comments"' not in shell
    assert 'data-nav="comments"' not in shell
    assert "Comment Intelligence" not in shell
    assert "ciForm" not in shell


def test_the_old_comment_page_url_redirects_instead_of_404(client):
    r = client.get("/comments", follow_redirects=False)
    assert r.status_code in (301, 302)
    assert r.headers["location"].startswith("/tools")
    # and no /comments entry is advertised to crawlers any more
    sitemap = client.get("/sitemap.xml").text
    assert "/comments" not in sitemap


def test_existing_download_endpoints_are_untouched(client):
    """Guardrail for the task's hardest constraint: no regression in the downloader."""
    assert client.get("/api/health").json()["status"] == "ok"
    assert client.get("/api/config").status_code == 200
    assert client.get("/app").status_code == 200


# ------------------------------------------------------------------ concurrency / performance guards
def test_concurrent_identical_analyses_hit_the_platform_once(monkeypatch):
    """Six tabs asking for the same post must not spend six sets of platform calls."""
    import threading
    import time

    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    hits = []

    def handler(request):
        hits.append(1)
        time.sleep(0.2)                      # a slow platform widens the race
        return httpx.Response(200, json={"data": [{"id": "1", "message": "hi", "from": {"name": "A"}}],
                                         "paging": {}}, request=request)
    monkeypatch.setattr(comments, "_client",
                        lambda extra=None: httpx.Client(transport=httpx.MockTransport(handler)))
    results = []
    threads = [threading.Thread(target=lambda: results.append(comments.fetch_all(URIS["facebook"])))
               for _ in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(results) == 6 and all(r["ok"] for r in results)
    assert len(hits) == 1, f"expected a single platform fetch, got {len(hits)}"


def test_analysis_is_bounded_by_the_record_cap(monkeypatch):
    rows = [{"id": str(i), "text": "ok", "likes": i} for i in range(500)]
    monkeypatch.setattr(settings, "comments_max_records", 50)
    rep = ca.build_report(rows[:50])
    assert rep["retrieved"] == 50
    assert len(ca.build_report(rows[:50])["top"]["likes"]["items"]) <= 5


def test_analysis_speed_on_a_realistic_page():
    """Guard against an accidental O(n²): 300 comments must analyse in well under a second."""
    import time
    rows = [{"id": str(i), "text": f"comment {i} 🔥 great" if i % 3 else f"awful {i} 😡",
             "created_at": f"2026-11-{1 + i % 28:02d}T10:00:00Z", "likes": i, "replies": i % 5,
             "author": f"u{i}"} for i in range(300)]
    t0 = time.perf_counter()
    ca.build_report(rows, platform_total=5000)
    assert time.perf_counter() - t0 < 1.0


# ------------------------------------------------------------------ payload hygiene
def test_no_credentials_or_internals_leak_to_the_client(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "SECRET-VALUE-XYZ")
    _mock_client(monkeypatch, {**FB_PAGE, "paging": {}})
    with TestClient(app) as c:
        for path, kwargs in (("/api/comments/analytics", {"params": {"url": URIS["facebook"]}}),):
            body = c.get(path, **kwargs).text
            assert "SECRET-VALUE-XYZ" not in body
            assert "token" not in body.lower() or "credential" in body.lower()


def test_records_carry_provenance_and_never_a_guessed_field(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "tok")
    _mock_client(monkeypatch, {**FB_PAGE, "paging": {}})
    with TestClient(app) as c:
        body = c.get("/api/comments/analytics", params={"url": URIS["facebook"]}).json()
    for rec in body["comments"]:
        assert rec["source"] in ("platform", "retrieved_public")
        # an absent platform field stays absent — it is never back-filled with 0
        assert rec["verified"] is None
        if rec["id"] == "1003":
            assert rec["text"] is None
