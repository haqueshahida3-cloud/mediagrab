# MediaGrab Firefox extension (Manifest V3)

A real Firefox desktop extension for the existing MediaGrab service. It recognizes a single public Facebook, Instagram, TikTok or X/Twitter post, asks the **existing MediaGrab API** what is genuinely available, starts a real background job, and saves the finished file through Firefox's Downloads API.

The older `extension/firefox/` package is a link-handoff extension and is intentionally left unchanged. This directory is the API-backed replacement and uses the requested `extensions/firefox/` path.

## Audit findings

The extension was built only after inspecting the repository's web app and backend:

| Repository evidence | What it establishes |
| --- | --- |
| `main.py` — `api_info`, `api_download`, `get_job`, `job_file` | The real detection, job creation, polling and file endpoints below. |
| `detect.py`, `media.py`, `gallery.py`, `ytdl.py` | Response shapes for video/audio, galleries and playlists; genuine error codes; no guaranteed extraction. |
| `jobs.py` | Active/finished/error statuses, `progress`, `filename`, `file_url`, expiry and cancellation behavior. |
| `app.js`, `core.js` | The website uses the same endpoints and treats `finished` as the only file-ready state. |
| `security.py`, `botguard.py`, `botguard.js` | API requests can require MediaGrab's human check. The extension must not load remote challenge code or pretend to bypass it. |
| `utils.py` | Supported public platform hosts and server-side URL validation. |
| `comments.py` and the live `/api/health` response | The deployed API origin is `https://mediagrab-ws9w.onrender.com`; API version 4.3.0 was reachable during the audit. |

### Endpoints used — no invented routes

| Method and path | Extension use |
| --- | --- |
| `POST /api/info` with `{ "url": "…", "playlist": false }` | Detect the actual media type and list only formats/gallery items MediaGrab can access. |
| `POST /api/download` | Start a `video`, `audio` or `gallery` job using an option returned by `/api/info`. |
| `GET /api/jobs/{id}` | Poll real queued/preparing/downloading/processing/finished/error state. |
| `GET /api/jobs/{id}/file` | Let Firefox download the file **only after** the job reports `finished`. |
| `POST /api/jobs/{id}/cancel` | Cancel a job that MediaGrab is still preparing. |

`Open MediaGrab` uses the website's existing `/app?url=…` deep link. It is also the honest fallback when a human check, playlist selection, trimming, or another web-only feature is required.

## How it works

1. Firefox grants `activeTab` access when the user opens the toolbar popup.
2. `js/core.js` recognizes a single public post URL, rejects profiles/home pages/unsafe hosts, and removes tracking parameters without dropping required post IDs.
3. The popup asks the MV3 event page to call `POST /api/info`.
4. The popup displays the title and only the video/audio/gallery choices returned by MediaGrab.
5. On **Download**, the event page validates the choice again and calls `POST /api/download`.
6. A 30-second alarm polls the job even after the popup closes. Temporary network failures remain “retrying”; expired jobs and backend errors become explicit errors.
7. When the backend reports `finished`, the event page calls `browser.downloads.download` with a sanitized filename and `conflictAction: "uniquify"`.
8. `browser.downloads.onChanged` reports when Firefox actually completes or interrupts the save. A bounded retry handles failures to start the browser download.

The background implementation deliberately uses Firefox's MV3 `background.scripts` event page. It does **not** use Chromium's `background.service_worker` key.

## Permissions and host access

| Permission | Why it is necessary |
| --- | --- |
| `activeTab` | Read the current tab's URL only after the user opens the popup. No broad `tabs` permission. |
| `storage` | Keep a small local job record so polling/download completion survives popup closure and event-page restarts. At most 10 records are kept; terminal records expire after 24 hours. |
| `alarms` | Continue polling a real MediaGrab job after the popup closes. |
| `downloads` | Save the finished file through Firefox and observe completion/interruption. |
| `https://mediagrab-ws9w.onrender.com/*` | Call the existing MediaGrab API and its same-origin thumbnail proxy. This is the only host permission. |

There are no content scripts, cookie permissions, broad host permissions, analytics, remote scripts, `eval`, or user-configurable fetch destinations. The extension sends the detected public post URL, selected format, title and same-origin thumbnail reference to MediaGrab. It does not read page contents, passwords, private accounts, or platform cookies.

The manifest declares required `browsingActivity` and `websiteContent` data-collection permissions because the public post URL and media title/metadata leave the extension for processing by MediaGrab. Transmission happens only after the user clicks **Check available media** or **Download**; that explicit action is the user control on Firefox versions before built-in data consent. No analytics or `technicalAndInteraction` data is collected.

The production API origin is intentionally fixed for a reviewable permission scope. A self-hosted fork must change `API_ORIGIN` in `js/core.js`, the manifest host permission, and the matching tests together.

## Human verification and inaccessible content

The live deployment had bot protection enabled during the audit. If `/api/info` or `/api/download` returns `403 {"code":"bot_check_required"}`:

- the popup says **Human check required**;
- **Open MediaGrab to verify** opens the normal website, which runs MediaGrab's existing challenge;
- **Retry** sends the API request with `credentials: "include"` so Firefox can reuse a valid MediaGrab cookie when its cookie policy permits;
- if Firefox still refuses, the user can continue the entire workflow in MediaGrab. The extension never loads Cloudflare/Google challenge code and never claims it bypassed verification.

Private, deleted, age-restricted, login-required, geo-blocked, unsupported, live, over-limit and no-media responses are shown as errors or web fallbacks. A job is never shown as saved until Firefox reports the download complete.

## Requirements

- Firefox desktop **140 or newer**.
- Node.js 20+ and Python 3 for tests/building.
- Internet access to `https://mediagrab-ws9w.onrender.com`.

Firefox for Android and other browsers are not targets for this package.

## Test, lint and build

From the repository root:

```bash
cd extensions/firefox
npm ci
npm test
npm run lint
npm run build
npm run verify
# or all four steps:
npm run check
```

- `npm test` uses Node's built-in test runner. It covers the URL matrix, API contracts and errors, bot-check handoff, background polling/restart/cancellation, Firefox Downloads API behavior, Firefox version/API checks, manifest permissions, local-only code and deterministic packaging.
- `npm run lint` runs Mozilla's `web-ext` validator with warnings treated as errors. `web-ext` is a development dependency and is not included in the extension ZIP.
- `npm run build` creates the submission package at:

  `static/ext/mediagrab-firefox-v3.zip`

- `npm run verify` checks the ZIP's exact allowlist, CRCs, manifest and source bytes.

To build somewhere else without touching the repository's served asset:

```bash
python3 build.py --output /tmp/mediagrab-firefox-1.0.0.zip
python3 build.py --verify /tmp/mediagrab-firefox-1.0.0.zip
```

The ZIP is deterministic and contains exactly 12 files: `manifest.json`, `popup.html`, `popup.css`, `popup.js`, `background.js`, `js/core.js`, `js/api-client.js`, four PNG icons and `LICENSE`. Tests, documentation, npm files and build output are excluded.

## Load temporarily in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on…**.
3. Select `extensions/firefox/manifest.json`.
4. Open a public post from a supported platform and use the MediaGrab toolbar button.

A temporary add-on is removed when Firefox restarts. Use a signed build or an Add-ons listing for permanent installation.

## Mozilla Add-ons submission

1. Run `npm run check` and confirm every command passes.
2. Upload `static/ext/mediagrab-firefox-v3.zip` to the Mozilla Add-ons Developer Hub.
3. Select Firefox desktop and supply the listing details, screenshots and privacy disclosures.
4. Privacy policy URL: <https://mediagrab-ws9w.onrender.com/privacy>.
5. Permission justification for reviewers:
   - `activeTab`: current public post URL, user-invoked only;
   - `storage`: resumable job metadata, no browsing history;
   - `alarms`: poll the user-started job after the popup closes;
   - `downloads`: save and verify the finished file;
   - host permission: the fixed MediaGrab API origin only.
6. Disclose that the selected public post URL and media metadata are sent to MediaGrab, and that MediaGrab may set its existing human-verification cookie when the user visits the website. Keep the manifest's required `browsingActivity` and `websiteContent` declarations aligned with that disclosure.
7. If Mozilla requests source, provide this repository directory, including `README.md`, `build.py` and `tests/`. No minified or remotely hosted code is used.
8. Complete the owner's account, signing and listing steps. A passing local build is **not approved**, signed, published, or a guarantee of Mozilla acceptance.

### Review-readiness checklist

- [x] Firefox MV3 manifest with an explicit Gecko ID and Firefox 140 minimum.
- [x] Narrow, documented permissions and one API host permission.
- [x] Real repository endpoints and real response/status handling.
- [x] No fabricated formats, extraction claims, remote code or broad host access.
- [x] Popup survives neither assumption: jobs continue in the event page and Firefox reports the actual save result.
- [x] Automated URL/API/background/package tests and `web-ext` lint.
- [x] Deterministic ZIP and source-byte verification.
- [ ] Owner completes Add-ons listing disclosures, screenshots and signing.
- [ ] Mozilla reviews and approves the submission.

The package is technically ready to upload for public Mozilla review after `npm run check` passes. It is not approved until Mozilla completes its review.

## Manual Firefox test matrix

Before submission, exercise these in a real Firefox profile:

1. Public Facebook watch/reel/photo/post and an `fb.watch` share link.
2. Public Instagram post/reel/carousel and a share link.
3. Public TikTok video/photo and a `vm.tiktok.com` share link.
4. Public X/Twitter status, photo suffix and a `t.co` share link.
5. Profile, home, unsupported site and `about:config` tabs show clear unsupported/unavailable states.
6. A public post with no accessible media shows MediaGrab's real error.
7. Complete MediaGrab's human check in a tab, return to the popup and retry.
8. Close the popup while a job is queued; reopen it and confirm real progress.
9. Confirm Firefox's Downloads panel reports completion and the popup says **Saved to Firefox downloads**.
10. Deny/interrupt a browser download and confirm an explicit error plus **Download again**.
11. Restart Firefox with an active job and confirm the event page resumes polling.
12. Confirm no request leaves the MediaGrab origin and no platform page content is read.

## Known limits

- Only public, single-post pages are recognized. Private/inaccessible content is not bypassed.
- Playlists, trimming and other web-only choices are handed to MediaGrab rather than approximated.
- Only formats returned by `/api/info` are offered. Source restrictions, server credentials, region, size and duration limits still apply.
- The live bot check can require a website visit. Cookie reuse depends on Firefox's cookie policy; the web fallback always remains available.
- The extension tracks one active job at a time to avoid accidental duplicate server jobs.
- Users must have the right to download the content and comply with platform terms and copyright law.
