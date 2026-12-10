"""How-to-download video tutorials: content structure, rendering, a11y hooks and assets (no network).

The section is content-driven (content/tutorials.json). These tests pin the promises that matter:
it appears above the footer on every public page, the YouTube card is the featured walkthrough,
a card with no uploaded video shows the exact "Tutorial Video Coming Soon" copy and never opens an
empty player, a real YouTube/Drive/MP4 source becomes a working player, and posters lazy-load.
"""
import html as html_lib
import json
import re

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app

TUTORIAL_PAGES = ["/app", "/tools", "/platforms", "/how-to-use", "/faq", "/about", "/contact",
                  "/feedback", "/privacy", "/terms", "/dmca", "/api-docs"]
PLATFORM_ORDER = ["facebook", "instagram", "tiktok", "twitter"]
SOON_TITLE = "Tutorial Video Coming Soon"
SOON_TEXT = ("This walkthrough is being recorded. Until it is live, the three-step guide below "
             "covers the same flow.")


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def _content() -> dict:
    return json.loads(settings.tutorials_file.read_text(encoding="utf-8"))


@pytest.fixture()
def empty_tutorials(tmp_path, monkeypatch):
    data = _content()
    for card in [data["featured"], *data["cards"]]:
        card["video"] = ""
    path = tmp_path / "tutorials.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    monkeypatch.setattr(settings, "tutorials_file", path)
    monkeypatch.setattr(settings, "tutorial_youtube_url", "")


def _section(html: str) -> str:
    start = html.index('id="tutorials"')
    return html[start:html.index('<footer class="footer">')]


def _articles(section: str) -> list[str]:
    return re.findall(r'<article class="mg-tut-card[^"]*".*?</article>', section, re.S)


def _article(section: str, card_id: str) -> str:
    for article in _articles(section):
        if f'data-tut-id="{card_id}"' in article:
            return article
    raise AssertionError(f"card {card_id!r} not found in section")


def test_content_file_covers_youtube_and_the_four_requested_platforms():
    data = _content()
    assert data["enabled"] is True
    featured = data["featured"]
    # The wide card is the YouTube walkthrough; the four platform cards sit below it.
    assert featured["platform"] == "youtube"
    assert featured["title"]["en"] and featured["title"]["bn"]
    assert featured["description"]["en"] and featured["description"]["bn"]
    assert featured["poster"] == "youtube-tutorial.svg"
    assert featured["poster_alt"]["en"] and featured["poster_alt"]["bn"]
    assert [c["platform"] for c in data["cards"]] == PLATFORM_ORDER
    for card in data["cards"]:
        assert card["title"]["en"] and card["title"]["bn"]
        assert card["description"]["en"] and card["description"]["bn"]
        assert card["poster"] and card["poster_alt"]
    # Real tutorials may be added at any time; a made-up/placeholder URL must never ship.
    for card in [featured, *data["cards"]]:
        video = str(card.get("video") or "")
        assert not re.search(r"(example\.(com|org|net)|placeholder|dummy|todo|your[-_]?video)", video, re.I), video


def test_section_is_above_the_footer_on_every_public_page(client):
    for path in TUTORIAL_PAGES:
        for lang in ("en", "bn"):
            html = client.get(path, params={"lang": lang}).text
            assert 'class="container section mg-tutorials"' in html, (path, lang)
            assert html.index('id="tutorials"') < html.index('<footer class="footer">'), (path, lang)
            # one featured YouTube card + the four platform cards
            assert html.count('class="mg-tut-card mg-tut-featured"') == 1, (path, lang)
            assert html.count('class="mg-tut-card"') == 4, (path, lang)
            assert html.count('id="tutorialsModal"') == 1, (path, lang)
            assert "/static/css/tutorials.css" in html and "/static/js/tutorials.js" in html
            assert 'id="tutorialsTitle"' in html and "mg-tut-grid" in html


def test_landing_page_gets_the_same_section_above_its_footer(client):
    html = client.get("/").text
    assert 'id="tutorials"' in html
    assert html.index('id="tutorials"') < html.index('<footer class="l-footer">')
    assert "/static/css/tutorials.css" in html and "/static/js/tutorials.js" in html
    assert html.count('class="mg-tut-card mg-tut-featured"') == 1
    assert html.count('class="mg-tut-card"') == 4
    assert 'id="tutorialsModal"' in html
    # the landing copy follows the language cookie like the rest of the site
    client.cookies.set("mg_lang", "bn")
    assert "ভিডিও টিউটোরিয়াল" in client.get("/").text


def test_hidden_on_pages_where_it_would_be_noise(client):
    assert 'id="tutorials"' not in client.get("/no-such-page").text
    assert 'id="tutorials"' not in client.get("/offline").text


def test_empty_cards_show_the_exact_copy_and_never_open_a_player(empty_tutorials, client):
    section = _section(client.get("/app").text)
    assert section.count(SOON_TITLE) == 5
    assert section.count(SOON_TEXT) == 5
    # No uploaded video anywhere: there is no button, no dialog trigger and no "Watch Tutorial" CTA.
    assert "data-tut-open" not in section
    assert "aria-haspopup" not in section
    assert "Watch Tutorial" not in section
    for article in _articles(section):
        assert 'data-tut-kind=""' in article
        assert SOON_TITLE in article and SOON_TEXT in article
        assert '<div class="mg-tut-cover' in article  # poster is a static panel, not a button
        assert "<button" not in article
        assert "/how-to-use" in article  # every panel still points at the step-by-step guide


def test_player_is_lazy_accessible_and_never_autoplays(client):
    html = client.get("/app").text
    section = _section(html)
    video = re.search(r'<video id="tutVideo"[^>]*>', html)
    assert video, "player markup missing"
    tag = video.group(0)
    assert "controls" in tag and "playsinline" in tag
    assert 'preload="none"' in tag
    assert re.search(r"\bautoplay\b", tag) is None
    assert " src=" not in tag  # the source is attached only when a visitor opens a card
    # posters: lazy, async decoded and dimensioned so nothing shifts while loading
    posters = re.findall(r'<img class="mg-tut-poster"[^>]*>', section)
    assert len(posters) == 5
    for img in posters:
        assert 'loading="lazy"' in img and 'decoding="async"' in img
        assert 'width="1280"' in img and 'height="720"' in img
    # an explicit, labelled close control; the dialog only becomes reachable when a card has a source
    assert 'aria-label="Close tutorial"' in section


def test_shipped_posters_exist_in_the_static_folder():
    data = _content()
    for card in [data["featured"], *data["cards"]]:
        assert (settings.static_dir / "img" / "tutorials" / card["poster"]).is_file(), card["poster"]
    assert (settings.static_dir / "css" / "tutorials.css").is_file()
    assert (settings.static_dir / "js" / "tutorials.js").is_file()


def test_video_sources_are_configurable_without_touching_code(client, tmp_path, monkeypatch):
    config = {
        "enabled": True,
        "eyebrow": {"en": "Video tutorials", "bn": "ভিডিও টিউটোরিয়াল"},
        "title": {"en": "How to Download – Video Tutorials", "bn": "কীভাবে ডাউনলোড করবেন"},
        "intro": "One walkthrough.",
        "cards": [
            {"id": "facebook", "platform": "facebook", "name": "Facebook",
             "title": {"en": "Facebook walkthrough", "bn": "ফেসবুক গাইড"},
             "description": "Copy, paste, download.", "poster": "facebook-tutorial.svg",
             "video": "facebook-walkthrough.mp4", "duration": "1:12"},
            {"platform": "not-a-platform", "title": "Ignored"},
            "not-a-card",
        ],
    }
    path = tmp_path / "tutorials.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    monkeypatch.setattr(settings, "tutorials_file", path)

    html = client.get("/app").text
    section = _section(html)
    assert 'data-tut-video="/static/video/tutorials/facebook-walkthrough.mp4"' in section
    assert 'data-tut-duration="1:12"' in section
    assert 'class="mg-tut-soon"' not in section  # a real video means no coming-soon chip
    assert html.count('class="mg-tut-card"') == 1
    assert "Facebook walkthrough" in section
    assert "data-tut-open" in section
    assert SOON_TITLE not in section


def test_external_or_absolute_sources_pass_through(client, tmp_path, monkeypatch):
    config = {"enabled": True, "title": "Tutorials", "cards": [
        {"platform": "tiktok", "title": "TikTok", "video": "/static/video/tutorials/mine.mp4",
         "poster": "/static/img/tutorials/mine.webp"}]}
    path = tmp_path / "tutorials.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    monkeypatch.setattr(settings, "tutorials_file", path)
    section = _section(client.get("/app").text)
    assert 'data-tut-video="/static/video/tutorials/mine.mp4"' in section
    assert 'data-tut-poster="/static/img/tutorials/mine.webp"' in section


def test_content_is_html_escaped(client, tmp_path, monkeypatch):
    config = {"enabled": True, "title": 'A <img src=x onerror="alert(1)"> title', "cards": [
        {"platform": "twitter", "title": '<script>alert("x")</script>', "video": ""}]}
    path = tmp_path / "tutorials.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    monkeypatch.setattr(settings, "tutorials_file", path)
    html = client.get("/app").text
    assert '<script>alert("x")</script>' not in html
    assert 'onerror="alert(1)"' not in html
    assert "&lt;script&gt;" in html


def test_broken_or_missing_content_never_breaks_a_page(client, tmp_path, monkeypatch):
    broken = tmp_path / "broken.json"
    broken.write_text("{not json", encoding="utf-8")
    monkeypatch.setattr(settings, "tutorials_file", broken)
    r = client.get("/app")
    assert r.status_code == 200
    assert 'id="tutorials"' not in r.text
    assert 'class="skip-link"' in r.text  # the rest of the shell is intact

    monkeypatch.setattr(settings, "tutorials_file", tmp_path / "does-not-exist.json")
    assert client.get("/app").status_code == 200
    assert 'id="tutorials"' not in client.get("/app").text


# --------------------------------------------------------------------------- video sources
# A configured video can be a YouTube link, a Drive share link, a direct media file or something
# we cannot embed. The server classifies it once so the browser never has to guess (and so a polite
# error can replace a silent black box).

@pytest.mark.parametrize("url,kind", [
    ("", ""),
    ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123", "youtube"),
    ("https://youtu.be/dQw4w9WgXcQ?t=42", "youtube"),
    ("https://m.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"),
    ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube"),
    ("https://www.youtube.com/live/dQw4w9WgXcQ", "youtube"),
    ("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "youtube"),
    ("https://www.youtube.com/watch?v=too-short", "unsupported"),
    ("https://cdn.example.com/walkthrough.mp4?token=abc", "file"),
    ("https://cdn.example.com/walkthrough.WEBM", "file"),
    ("/static/video/tutorials/facebook-tutorial.mp4", "file"),
    ("https://cdn.example.com/play?format=mp4", "file"),
    ("https://drive.google.com/file/d/1AbC_dEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing", "drive"),
    ("https://drive.google.com/open?id=1AbC_dEfGhIjKlMnOpQrStUvWxYz", "drive"),
    ("https://example.com/a-page", "unsupported"),
])
def test_video_source_classification(url, kind):
    from app.pages import _video_source
    source = _video_source(url)
    assert source["kind"] == kind
    if kind == "youtube":
        assert source["embed"].startswith("https://www.youtube-nocookie.com/embed/")
        # autoplay is opt-in and only fires after the visitor clicks Watch Tutorial (never on page load).
        assert "autoplay=1" in source["embed"]
        assert source["link"].startswith("https://www.youtube.com/watch?v=")
    elif kind == "drive":
        assert source["embed"].startswith("https://drive.google.com/file/d/")
        assert source["embed"].endswith("/preview")
    elif kind == "file":
        assert source["src"] == url and source["embed"] == ""
    elif kind == "unsupported":
        assert source["link"] == url and source["src"] == "" and source["embed"] == ""


def test_youtube_and_mp4_sources_render_the_right_player(client, tmp_path, monkeypatch):
    config = {"enabled": True, "title": "Tutorials", "cards": [
        {"platform": "facebook", "title": "Facebook walkthrough",
         "video": "https://youtu.be/dQw4w9WgXcQ"},
        {"platform": "instagram", "title": "Instagram walkthrough",
         "video": "https://cdn.example.com/instagram.mp4?token=abc"},
        {"platform": "tiktok", "title": "TikTok walkthrough", "video": ""},
        {"platform": "twitter", "title": "X walkthrough",
         "video": "https://drive.google.com/file/d/1AbC_dEfGhIjKlMnOpQrStUvWxYz/view"},
    ]}
    path = tmp_path / "tutorials.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    monkeypatch.setattr(settings, "tutorials_file", path)

    import html as html_lib
    section = html_lib.unescape(_section(client.get("/app").text))
    assert 'data-tut-kind="youtube"' in section
    assert 'data-tut-embed="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1&autoplay=1"' in section
    assert 'data-tut-kind="file"' in section
    assert 'data-tut-src="https://cdn.example.com/instagram.mp4?token=abc"' in section
    assert 'data-tut-kind="drive"' in section
    assert 'data-tut-embed="https://drive.google.com/file/d/1AbC_dEfGhIjKlMnOpQrStUvWxYz/preview"' in section
    # the empty card keeps the honest coming-soon panel and has no player trigger
    empty = _article(section, "tiktok")
    assert 'data-tut-kind=""' in empty
    assert SOON_TITLE in empty and "data-tut-open" not in empty
    # nothing is attached to the <video> up front, and nothing autoplays
    tag = re.search(r'<video id="tutVideo"[^>]*>', section).group(0)
    assert " src=" not in tag and "autoplay" not in tag


def test_unsupported_links_are_marked_for_the_error_panel(client, tmp_path, monkeypatch):
    config = {"enabled": True, "title": "Tutorials", "cards": [
        {"platform": "twitter", "title": "X walkthrough", "video": "https://example.com/not-a-video"}]}
    path = tmp_path / "tutorials.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    monkeypatch.setattr(settings, "tutorials_file", path)
    section = _section(client.get("/app").text)
    assert 'data-tut-kind="unsupported"' in section
    assert 'data-tut-link="https://example.com/not-a-video"' in section
    assert 'class="mg-tut-soon"' not in section
    assert "data-tut-open" in section  # opens the explanatory error panel, never "coming soon"


def _featured_config(video: str) -> dict:
    return {"enabled": True, "title": "Tutorials", "featured": {
        "id": "youtube", "platform": "youtube", "name": "YouTube",
        "title": "YouTube walkthrough", "description": "Paste, pick, save.",
        "poster": "youtube-tutorial.svg", "video": video,
    }, "cards": [{"platform": "facebook", "title": "Facebook walkthrough", "video": ""}]}


def test_youtube_card_is_static_until_a_url_is_configured_then_becomes_a_player(client, tmp_path, monkeypatch):
    path = tmp_path / "tutorials.json"
    monkeypatch.setattr(settings, "tutorials_file", path)

    path.write_text(json.dumps(_featured_config("")), encoding="utf-8")
    section = _section(client.get("/app").text)
    featured = _article(section, "youtube")
    assert 'class="mg-tut-card mg-tut-featured"' in section
    assert 'data-tut-platform="youtube"' in featured
    assert 'data-tut-kind=""' in featured
    assert "data-tut-open" not in featured
    assert SOON_TITLE in featured and SOON_TEXT in featured
    assert "Watch Tutorial" not in section
    assert section.index('data-tut-id="youtube"') < section.index('data-tut-id="facebook"')

    path.write_text(json.dumps(_featured_config("https://youtu.be/dQw4w9WgXcQ")), encoding="utf-8")
    section = html_lib.unescape(_section(client.get("/app").text))
    featured = _article(section, "youtube")
    assert 'data-tut-kind="youtube"' in featured
    assert 'data-tut-embed="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1&autoplay=1"' in featured
    assert "data-tut-open" in featured
    assert "Watch Tutorial" in featured
    assert SOON_TITLE not in featured  # a configured YouTube URL must never show "coming soon"
    # the four platform cards are unaffected; only the YouTube card became playable
    facebook = _article(section, "facebook")
    assert SOON_TITLE in facebook and "data-tut-open" not in facebook


def test_youtube_env_override_fills_an_empty_youtube_card(empty_tutorials, client, monkeypatch):
    monkeypatch.setattr(settings, "tutorial_youtube_url", "https://www.youtube.com/shorts/dQw4w9WgXcQ")
    section = _section(client.get("/app").text)
    featured = _article(section, "youtube")
    assert 'data-tut-kind="youtube"' in featured
    assert "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" in featured
    assert "data-tut-open" in featured
    assert SOON_TITLE not in featured
    # the env override only fills the YouTube card, never invents another platform
    assert section.count(SOON_TITLE) == 4


def test_player_ships_loading_and_error_controls(client):
    html = client.get("/app").text
    assert 'id="tutLoading"' in html and 'class="mg-tut-spinner"' in html
    assert 'id="tutError"' in html and 'role="alert"' in html
    assert 'data-tut-retry' in html and 'id="tutOpen"' in html
    frame = re.search(r'<iframe id="tutFrame"[^>]*>', html)
    assert frame and "allowfullscreen" in frame.group(0)
    assert " src=" not in frame.group(0)  # the frame loads only after a visitor opens a card
    assert 'id="tutYouTubeLink"' in html and "Open on YouTube" in html
    assert 'id="tutYouTubeNote"' in html and "may be blocking the embed" in html


def test_client_starts_files_on_open_and_releases_embeds():
    js = (settings.static_dir / "js" / "tutorials.js").read_text(encoding="utf-8")
    assert "video.play()" in js and "frame.play(" not in js
    assert "frame.src = 'about:blank'" in js
    assert "data-label-unsupported-title" in (settings.templates_dir / "_tutorials.html").read_text(encoding="utf-8")


def test_csp_allows_the_supported_tutorial_players(client):
    csp = client.get("/app").headers["content-security-policy"]
    assert "media-src 'self' blob: https:" in csp
    assert "img-src 'self' data: blob: https:" in csp
    assert "https://www.youtube-nocookie.com" in csp
    assert "https://drive.google.com" in csp
    assert "frame-src" in csp


def test_shipped_covers_exist():
    for name in ("youtube-tutorial.svg", "intro-tutorial.svg"):
        assert (settings.static_dir / "img" / "tutorials" / name).is_file()
