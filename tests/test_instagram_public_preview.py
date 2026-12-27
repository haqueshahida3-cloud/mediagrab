from contextlib import contextmanager
from types import SimpleNamespace

import pytest

from app import detect, gallery, ytdl


@pytest.mark.parametrize("source,expected", [("photo123", True), ("different", False)])
def test_public_cover_must_belong_to_requested_instagram_post(monkeypatch, source, expected):
    url = "https://www.instagram.com/p/photo123/?img_index=4"
    page = (f'<meta property="og:url" content="https://www.instagram.com/creator/p/{source}/">'
            '<meta property="og:type" content="article">'
            '<meta property="og:image" content="https://scontent.example.cdninstagram.com/photo.jpg">'
            '</head>').encode()

    @contextmanager
    def stream(*_):
        yield SimpleNamespace(status_code=200, headers={"content-type": "text/html"},
                              iter_bytes=lambda **_: iter([page]))

    @contextmanager
    def client(**kwargs):
        assert kwargs["follow_redirects"] is False
        yield SimpleNamespace(stream=stream)

    monkeypatch.setattr(gallery.httpx, "Client", client)
    monkeypatch.setattr(gallery, "is_public_http_url", lambda _: True)
    result = gallery.instagram_public_preview(url)
    assert bool(result) is expected
    if expected:
        assert result["note"] == "preview_only"
        assert len(result["items"]) == 1


def test_instagram_login_refusal_is_not_replaced_by_preview(monkeypatch):
    def refuse(*_):
        raise ytdl.MediaError("Sign-in required", "login_required")

    monkeypatch.setattr(detect, "extract_info", refuse)
    monkeypatch.setattr(gallery, "instagram_public_preview", lambda *_: pytest.fail("retried sign-in refusal"))
    with pytest.raises(ytdl.MediaError, match="Sign-in required"):
        detect.analyze("https://www.instagram.com/p/anotherphoto/")


def test_x_photo_refusal_is_reported_when_video_extractor_has_no_media(monkeypatch):
    def blocked(*_):
        raise ytdl.MediaError("X refused the photo metadata request", "forbidden", 403)

    def no_video(*_):
        raise ytdl.MediaError("No video", "no_video")

    monkeypatch.setattr(gallery, "twitter_media", blocked)
    monkeypatch.setattr(detect, "extract_info", no_video)
    with pytest.raises(ytdl.MediaError) as error:
        detect.analyze("https://x.com/example/status/123456789")
    assert error.value.status == 403
