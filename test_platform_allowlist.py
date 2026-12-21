from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from yt_dlp import YoutubeDL

from app.main import app
from app.utils import InvalidURL, validate_public_url
from app.ytdl import CollectLogger, base_opts

PLATFORMS = {
    "youtube": "https://youtu.be/abcdefghijk",
    "facebook": "https://www.facebook.com/reel/1234",
    "instagram": "https://www.instagram.com/reel/AbCdEf/",
    "tiktok": "https://www.tiktok.com/@example/video/7300000000000000000",
    "twitter": "https://x.com/example/status/1234567890123456789",
}


@pytest.mark.parametrize("platform,url", PLATFORMS.items())
def test_media_provider_selection(platform, url):
    with patch("app.utils.public_addresses"):
        assert validate_public_url(url) == url
    with YoutubeDL(base_opts(platform, CollectLogger())) as client:
        assert any(ie.suitable(url) and ie.ie_key().lower().startswith(platform) for ie in client._ies.values())
        assert "Generic" not in client._ies


@pytest.mark.parametrize("host", ["vimeo.com", "dai.ly", "soundcloud.com", "pin.it", "threads.com",
                                  "clips.twitch.tv", "linkedin.com", "snapchat.com", "b23.tv", "example.com"])
def test_unapproved_sites_stop_before_dns(host):
    with patch("app.utils.public_addresses") as dns:
        with pytest.raises(InvalidURL):
            validate_public_url(f"https://{host}/media")
        dns.assert_not_called()


def test_config_and_capabilities_agree():
    with TestClient(app) as client:
        for route in ("/api/config", "/api/v1/capabilities"):
            assert set(client.get(route).json()["platforms"]) == set(PLATFORMS)
        response = client.post("/api/download", json={"url": "https://vimeo.com/123"})
        assert response.status_code == 400
        assert response.json()["code"] == "invalid_url"


@pytest.mark.parametrize("target,allowed", [("https://www.facebook.com/reel/1234", True),
                                            ("https://vimeo.com/123", False)])
def test_facebook_short_link_target_is_validated(target, allowed):
    import httpx
    from app.ytdl import resolve_media_share
    original = httpx.Client
    transport = httpx.MockTransport(lambda _: httpx.Response(302, headers={"Location": target}))
    with patch.object(httpx, "Client", side_effect=lambda **kw: original(transport=transport, **kw)), \
            patch("app.ytdl.is_public_http_url", return_value=True):
        if allowed:
            assert resolve_media_share("https://www.facebook.com/share/r/abc/") == target
        else:
            with pytest.raises(InvalidURL):
                resolve_media_share("https://www.facebook.com/share/r/abc/")
