"""Contracts for the Chrome / Firefox extension and the page that offers it.

The extension is small on purpose, so the things that can silently break are structural: a manifest the browser
refuses, a referenced file that was never packaged, a permission the extension does not need, or a popup that
starts talking to a host it should not. Each one is checked here rather than discovered by a user.
"""
from __future__ import annotations

import json
import re
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

ROOT = Path(__file__).resolve().parent


def _ext_dir() -> Path:
    """The repo keeps extension/ at the root; after flattening it may already be beside the tests."""
    return ROOT / "extension"


BROWSERS = ("chrome", "firefox")


def _manifest(browser: str) -> dict:
    return json.loads((_ext_dir() / browser / "manifest.json").read_text())


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize("browser", BROWSERS)
def test_the_manifest_is_one_the_browser_will_accept(browser):
    m = _manifest(browser)
    assert m["manifest_version"] == 3, "MV2 is refused by Chrome and deprecated in Firefox"
    for key in ("name", "version", "description", "action", "icons"):
        assert m.get(key), f"{browser}: manifest is missing {key}"
    assert m["action"]["default_popup"].endswith(".html")


@pytest.mark.parametrize("browser", BROWSERS)
def test_every_file_the_manifest_names_is_really_there(browser):
    m = _manifest(browser)
    named = [m["action"]["default_popup"], *m["action"]["default_icon"].values(), *m["icons"].values()]
    for rel in named:
        assert (_ext_dir() / browser / rel).is_file(), f"{browser}: manifest names a missing file {rel}"


@pytest.mark.parametrize("browser", BROWSERS)
def test_the_popup_files_are_referenced_by_it(browser):
    html = (_ext_dir() / browser / "popup.html").read_text()
    for asset in ("popup.js", "popup.css"):
        assert asset in html
        assert (_ext_dir() / browser / asset).is_file()


@pytest.mark.parametrize("browser", BROWSERS)
def test_the_extension_asks_for_nothing_it_does_not_use(browser):
    """No host permissions: reading the active tab is all this needs. A broad host list is unreviewable."""
    m = _manifest(browser)
    assert "host_permissions" not in m
    assert set(m["permissions"]) <= {"activeTab", "storage"}
    assert "background" not in m, "a service worker would imply work happening without the user"
    assert "content_scripts" not in m, "the extension never runs inside the page"


def test_only_firefox_carries_the_gecko_keys():
    assert _manifest("chrome").get("browser_specific_settings") is None
    gid = _manifest("firefox")["browser_specific_settings"]["gecko"]["id"]
    assert "@" in gid and len(gid) > 3


@pytest.mark.parametrize("browser", BROWSERS)
def test_the_popup_opens_the_app_and_talks_to_nobody_else(browser):
    src = (_ext_dir() / browser / "popup.js").read_text()
    assert "/app?url=" in src, "the one thing it must do: hand the link over in the address bar"
    assert "fetch(" not in src and "XMLHttpRequest" not in src and "WebSocket" not in src
    assert "api.tabs.create" in src
    # The only host it may contact is the one the user typed: every URL literal must be one of the
    # platform regexes above (never fetched) or the localhost check. Assert on code, not on comments.
    code = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    urls = set(re.findall(r"https?://[^\s'\"`)]+", code))
    assert urls == set(), f"unexpected hard-coded host(s): {sorted(urls)}"


@pytest.mark.parametrize("browser", BROWSERS)
def test_the_zip_in_static_is_the_extension_that_gets_served(browser):
    zpath = ROOT / "static" / "ext" / f"mediagrab-{browser}.zip"
    assert zpath.is_file(), f"{zpath} is missing — run extension/build.sh"
    with zipfile.ZipFile(zpath) as z:
        names = set(z.namelist())
        assert "manifest.json" in names
        packed = json.loads(z.read("manifest.json"))
        assert packed["manifest_version"] == 3
        assert packed["version"] == _manifest(browser)["version"], "the zip is stale — rebuild it"
        for rel in [packed["action"]["default_popup"], *packed["icons"].values()]:
            assert rel in names, f"zipped manifest names {rel}, which is not inside the zip"


def test_the_extension_page_offers_both_packages_and_the_install_steps(client):
    r = client.get("/extension")
    assert r.status_code == 200
    html = r.text
    for probe in ("/static/ext/mediagrab-chrome.zip", "/static/ext/mediagrab-firefox.zip",
                  "chrome://extensions", "about:debugging", "manifest.json"):
        assert probe in html, f"the page no longer tells the user about {probe}"
    assert "not in the Chrome Web Store" in html or "not in the Chrome Web Store or Firefox" in html, \
        "the page must not imply the extensions are published"


def test_the_extension_page_is_reachable_in_bengali_too(client):
    r = client.get("/extension?lang=bn")
    assert r.status_code == 200
    assert "ব্রাউজার এক্সটেনশন" in r.text


def test_the_extension_page_is_linked_from_the_site(client):
    for page in ("/tools", "/faq"):
        assert 'href="/extension"' in client.get(page).text, f"{page} does not link to the extensions page"
    assert "/extension" in client.get("/sitemap.xml").text
