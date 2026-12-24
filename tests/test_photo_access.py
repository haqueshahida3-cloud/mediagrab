from types import SimpleNamespace

import pytest

from app import detect, gallery, ytdl
from yt_dlp.utils import DownloadError


def test_explicit_tiktok_photo_does_not_fall_through_to_video(monkeypatch):
    url = "https://www.tiktok.com/@creator/photo/123456789"
    monkeypatch.setattr(gallery, "tiktok_photo", lambda _: None)
    monkeypatch.setattr(detect, "extract_info", lambda *_: pytest.fail("photo sent to video extractor"))
    with pytest.raises(ytdl.MediaError) as caught:
        detect.analyze(url)
    assert caught.value.code == "no_media"


def test_facebook_photo_throttle_stops_metadata_fallback(monkeypatch):
    url = "https://www.facebook.com/photo.php?fbid=123456"
    monkeypatch.setattr(gallery, "has_cookies", lambda _: False)
    response = SimpleNamespace(url=url, status_code=429)
    monkeypatch.setattr(gallery, "_curl_session", lambda _: SimpleNamespace(get=lambda *a, **kw: response))
    monkeypatch.setattr(detect, "extract_info", lambda *_: pytest.fail("retried Facebook after throttle"))
    with pytest.raises(ytdl.MediaError) as caught:
        detect.analyze(url)
    assert (caught.value.code, caught.value.status) == ("rate_limited", 429)


def test_twitter_syndication_throttle_stops_metadata_fallback(monkeypatch):
    from contextlib import contextmanager

    def throttle(_):
        raise DownloadError("HTTP Error 429")

    @contextmanager
    def session(_):
        yield SimpleNamespace(get_info_extractor=lambda _: SimpleNamespace(_call_syndication_api=throttle))

    monkeypatch.setattr(gallery, "ydl_session", session)
    monkeypatch.setattr(detect, "extract_info", lambda *_: pytest.fail("retried X after throttle"))
    with pytest.raises(ytdl.MediaError) as caught:
        detect.analyze("https://x.com/creator/status/123456789")
    assert (caught.value.code, caught.value.status) == ("rate_limited", 429)


@pytest.mark.parametrize("error, code", [("There is no video in this post", None), ("Login required", "login_required")])
def test_instagram_only_recovers_photo_metadata_on_no_video(monkeypatch, error, code):
    class Downloader:
        def __init__(self, _):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def add_info_extractor(self, ie):
            self.ie = ie

        def extract_info(self, *_, **__):
            self.ie._mg_product = {"code": "photo123", "media_type": 1,
                                   "image_versions2": {"candidates": [{"url": "https://cdn.example/photo.jpg"}]}}
            raise DownloadError(error)

    monkeypatch.setattr(ytdl.yt_dlp, "YoutubeDL", Downloader)
    monkeypatch.setattr(ytdl, "has_cookies", lambda _: False)
    monkeypatch.setattr(gallery, "is_public_http_url", lambda _: True)
    url = "https://www.instagram.com/p/photo123/"
    if code:
        with pytest.raises(ytdl.MediaError) as caught:
            ytdl._extract_info(url)
        assert caught.value.code == code
    else:
        info = ytdl._extract_info(url)
        assert gallery.from_instagram(info, url)["items"][0]["type"] == "image"


def test_opaque_facebook_share_is_classified_after_resolution(monkeypatch):
    share = "https://www.facebook.com/share/opaque/"
    direct = "https://www.facebook.com/photo.php?fbid=123456"
    monkeypatch.setattr(detect, "resolve_media_share", lambda url: direct if url == share else url)
    photo = {"url": direct, "items": [{"type": "image"}]}
    monkeypatch.setattr(gallery, "facebook_media", lambda url: photo if url == direct else None)
    monkeypatch.setattr(detect, "extract_info", lambda *_: pytest.fail("photo sent to video extractor"))
    assert detect.analyze(share) == {"gallery": photo}
    assert detect.gallery_cache.peek(share) is photo
