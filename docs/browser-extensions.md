# Browser extensions (Chrome + Firefox) — 4.3.0

The extension is a **shortcut**, not a second downloader. It sends the link of the page you are on (or the
link you right-clicked) to MediaGrab and opens it in a normal tab. MediaGrab does the extraction and the
download exactly as it does on the web.

## Sources

```
extensions/
  common/            shared by both packages
    popup.html/.css/.js
    background.js
    icons/16,32,48,128
  chrome/manifest.json    Manifest V3 · service_worker
  firefox/manifest.json   Manifest V3 · background scripts + gecko id
```

There is no content script, no injected code and no host permission. The only permissions are:

| Permission | Why |
| --- | --- |
| `activeTab` | read the current tab's address after the user clicks the action / context menu |
| `contextMenus` | add “Download this link with MediaGrab” to the right-click menu |
| `storage` | remember the MediaGrab address the user sets in Settings |

## Packages are built per deployment

`app/extensions.py` builds the ZIP on demand (`GET /api/extensions/{browser}.zip`):

* `manifest.json` gets the running version and `homepage_url`;
* `config.js` gets `globalThis.MG_DEFAULT_BASE = "<deployment>"`, taken from the request (or
  `PUBLIC_BASE_URL`). A self-hosted install therefore never points its users at somebody else's server;
* timestamps are fixed, so downloading twice gives byte-identical files (checksums and caches are meaningful).

`GET /api/extensions` returns the catalogue used by `/extensions`.

## Install

* **Chrome / Edge / Brave / Opera** — unzip → `chrome://extensions` → Developer mode → *Load unpacked*.
* **Firefox** — unzip, then `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → pick
  `manifest.json`. A permanent install needs a signed build (addons.mozilla.org).

Neither store listing exists yet, and the `/extensions` page says so instead of implying a one-click store
install.

## What it does with a link

`/app?url=<encoded>&quality=<rung>&source=extension` — the app auto-fetches the link and **highlights** the
suggested quality (it never starts a download on its own). If the source does not have that rung, the closest
lower one is offered; audio choices (`mp3`, `mp3-320`, …) select the audio button, `photos` selects the gallery,
and an invented quality is never shown.

## Privacy

No analytics, no remote code, no background requests. A network request happens only when the user activates
the extension, and it goes only to the configured MediaGrab origin.
