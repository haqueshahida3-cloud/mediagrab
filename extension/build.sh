#!/usr/bin/env bash
# Build the two browser-extension packages from the shared sources in extension/.
#
#   bash extension/build.sh            # -> extension/dist/mediagrab-chrome.zip, mediagrab-firefox.zip
#
# The popup is the same file in both browsers (globalThis.browser ?? globalThis.chrome); only the manifest
# differs, so there is no second copy of the logic to drift. No network, no minifier, no dependency.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dist="$root/dist"
mkdir -p "$dist"
rm -f "$dist"/mediagrab-chrome.zip "$dist"/mediagrab-firefox.zip

# One manifest.json per browser, validated before it is packaged: a manifest with a field Chrome rejects
# makes the extension uninstallable, and the error only shows up in the browser.
python3 - "$root" <<'PY'
import json, sys, pathlib
root = pathlib.Path(sys.argv[1])
need = {"manifest_version", "name", "version", "action", "icons"}
for browser in ("chrome", "firefox"):
    m = json.loads((root / browser / "manifest.json").read_text())
    missing = need - set(m)
    assert not missing, f"{browser}: manifest is missing {sorted(missing)}"
    assert m["manifest_version"] == 3, browser
    for f in [m["action"]["default_popup"], *m["action"]["default_icon"].values(), *m["icons"].values()]:
        assert (root / browser / f).is_file(), f"{browser}: missing file {f}"
    if browser == "chrome":
        assert "browser_specific_settings" not in m, "Chrome warns about gecko keys — keep them firefox-only"
        assert "background" not in m, "no background page is needed; activeTab covers this"
    else:
        assert m["browser_specific_settings"]["gecko"]["id"], "Firefox needs a gecko id to install"
print("manifests ok")
PY

for browser in chrome firefox; do
  ( cd "$root/$browser" && zip -qr "$dist/mediagrab-$browser.zip" . -x '.*' -x '*/.*' )
  printf '%-8s %s\n' "$browser" "$(du -h "$dist/mediagrab-$browser.zip" | cut -f1)"
done

echo
echo "Load unpacked (developer mode):  $root/chrome"
echo "Load temporary add-on (about:debugging): $root/firefox/manifest.json"
echo "Upload to the stores:            $dist/"
