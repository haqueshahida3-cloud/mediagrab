#!/usr/bin/env python3
"""Build and verify the minimal Firefox Add-ons ZIP using only the stdlib."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys
import zipfile

ROOT = Path(__file__).resolve().parent
PACKAGE_FILES = (
    "manifest.json",
    "popup.html",
    "popup.css",
    "popup.js",
    "background.js",
    "js/core.js",
    "js/api-client.js",
    "icons/icon-16.png",
    "icons/icon-32.png",
    "icons/icon-48.png",
    "icons/icon-128.png",
    "LICENSE",
)
FIXED_TIMESTAMP = (2026, 1, 1, 0, 0, 0)


def validate() -> dict:
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["manifest_version"] == 3
    assert manifest["browser_specific_settings"]["gecko"]["strict_min_version"] == "140.0"
    assert manifest["browser_specific_settings"]["gecko_android"]["strict_min_version"] == "142.0"
    assert manifest["browser_specific_settings"]["gecko"]["id"].endswith("@haqueshahida3-cloud.github.io")
    assert manifest["browser_specific_settings"]["gecko"]["data_collection_permissions"]["required"] == ["browsingActivity", "websiteContent"]
    assert manifest["host_permissions"] == ["https://mediagrab-ws9w.onrender.com/*"]
    assert set(manifest["permissions"]) == {"activeTab", "storage", "alarms", "downloads"}
    assert "service_worker" not in manifest["background"]
    assert manifest["background"]["scripts"] == ["js/core.js", "js/api-client.js", "background.js"]
    named = [manifest["action"]["default_popup"], *manifest["icons"].values(), *manifest["background"]["scripts"]]
    for rel in named:
        assert rel in PACKAGE_FILES, f"manifest references un-packaged file: {rel}"
    for rel in PACKAGE_FILES:
        path = ROOT / rel
        assert path.is_file() and not path.is_symlink(), f"missing package file: {rel}"
    return manifest


def build(output: Path) -> None:
    manifest = validate()
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_name(output.name + ".tmp")
    with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for rel in PACKAGE_FILES:
            info = zipfile.ZipInfo(rel, FIXED_TIMESTAMP)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, (ROOT / rel).read_bytes())
    temporary.replace(output)
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    print(f"Built {output} ({output.stat().st_size} bytes)")
    print(f"MediaGrab Firefox {manifest['version']} · sha256 {digest}")


def verify(path: Path) -> None:
    validate()
    with zipfile.ZipFile(path) as archive:
        names = set(archive.namelist())
        assert names == set(PACKAGE_FILES), f"unexpected ZIP contents: {sorted(names ^ set(PACKAGE_FILES))}"
        assert archive.testzip() is None, "ZIP CRC check failed"
        assert archive.read("manifest.json") == (ROOT / "manifest.json").read_bytes(), "stale manifest in ZIP"
        for rel in PACKAGE_FILES:
            assert archive.read(rel) == (ROOT / rel).read_bytes(), f"stale or modified file in ZIP: {rel}"
    print(f"Verified {path} · {len(PACKAGE_FILES)} files · CRCs and source bytes match")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="ZIP path (default: dist/mediagrab-firefox-<version>.zip)")
    parser.add_argument("--verify", type=Path, help="verify an existing ZIP instead of building")
    args = parser.parse_args()
    if args.verify:
        verify(args.verify)
    else:
        version = validate()["version"]
        build(args.output or ROOT / "dist" / f"mediagrab-firefox-{version}.zip")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (AssertionError, OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        print(f"Firefox package check failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
