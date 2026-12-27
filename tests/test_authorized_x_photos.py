from unittest.mock import MagicMock
from app import comments, gallery


def test_x_photo_api_disabled_by_default(monkeypatch):
    monkeypatch.delenv("X_PHOTO_API_ENABLED", raising=False)
    monkeypatch.setattr(gallery.httpx, "Client", MagicMock(side_effect=AssertionError("unexpected HTTP")))
    assert gallery._authorized_x_photos("https://x.com/a/status/123456", "123456") is None


def test_x_photo_lookup_uses_only_current_post_attachments(monkeypatch):
    monkeypatch.setenv("X_PHOTO_API_ENABLED", "1")
    monkeypatch.setattr(comments, "x_token", lambda: "fixture")
    monkeypatch.setattr(gallery, "is_public_http_url", lambda _: True)
    response = MagicMock(status_code=200)
    response.json.return_value = {
        "data": {"id": "123456", "author_id": "456", "attachments": {"media_keys": ["3_second", "3_first"]}},
        "includes": {"users": [{"id": "456", "protected": False}], "media": [
            {"media_key": key, "type": "photo", "url": f"https://pbs.twimg.com/media/{key}.jpg"}
            for key in ("3_first", "3_second", "3_other")
        ]},
    }
    client = MagicMock()
    client.__enter__.return_value.get.return_value = response
    monkeypatch.setattr(gallery.httpx, "Client", lambda **_: client)
    result = gallery._authorized_x_photos("https://x.com/a/status/123456", "123456")
    assert [item["url"].rsplit("/", 1)[1] for item in result["items"]] == ["3_second.jpg", "3_first.jpg"]
    response.json.return_value["includes"]["users"][0]["protected"] = True
    assert gallery._authorized_x_photos("https://x.com/a/status/123456", "123456") is None
