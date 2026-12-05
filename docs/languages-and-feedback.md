# Languages, feedback and the v4 UI

This document covers the four v4.0.0 additions and, more importantly, what each one deliberately does **not**
do. If a claim here and the code disagree, the code is right and this file is a bug.

---

## 1. Languages

### What ships

| Group | Languages | Interface |
| --- | --- | --- |
| Fully translated | `en` English · `bn` বাংলা · `hi` हिन्दी · `ar` العربية · `es` Español · `fr` Français · `id` Bahasa Indonesia · `pt-BR` Português (Brasil) | 113 core keys: navigation, the paste/download bar, batch bar, quality presets, download panel, result panel, shortcut help, picker, feedback form |
| Interface in English | `ur` اردو · `tr` Türkçe · `ru` Русский · `de` Deutsch · `zh-Hans` 简体中文 · `ja` 日本語 · `ko` 한국어 | Menus and buttons; long-form copy stays English |

The picker says which group a language is in. It never presents a half-translated language as finished.

### Where the strings live

| File | Contents |
| --- | --- |
| `static/js/i18n.js` | 3.x base strings (en, bn) |
| `static/js/i18n-v2.js` | 3.x v2 strings (en, bn) |
| `static/js/i18n-langs.js` | `CORE` (the required keys), `CORE_LANGS`, `LANG_NAMES`, `NEW_EN`/`NEW_BN`, `LANGS` (the six new full packs), `SMALL`, `PARTIAL` (the seven chrome-only packs), `LANG_LIST`, `assertLangParity()` |

`core.js` merges them in that order and falls back **per key** to English inside `t()`, so a missing string
shows English — never a raw key and never an empty element.

### Contract

* Every key in `CORE` **must** exist for every language in `CORE_LANGS`. `assertLangParity(core.STRINGS)`
  throws otherwise, and the `v4.mjs` harness calls it on every run.
* A translation must keep every `{placeholder}` of its English source (`{n}`, `{t}`, `{m}`, `{id}`, `{q}`).
  The parity check enforces this too.
* No flags. A language is not a country, and a flag next to "English" or "Arabic" would be a lie.
* `dir=rtl` for `ar`/`ur` (and `fa`/`he` if ever added). The server sets `<html dir>`; `core.js` updates it
  when the picker is used without a reload.

### Adding a language

1. Add the code to `LANG_NAMES`, and its `Intl` locale to `INTL_LOCALE` in `core.js`.
2. Fill `LANGS[code]` with every key in `CORE` (or add it to `PARTIAL` and leave it in the second group).
3. Run `node .dev/harness/v4.mjs` — parity failures name the missing key.
4. Server-rendered page copy (`CHROME` in `pages.py`) is only translated for `en`/`bn`; other languages fall
   back to English there by design. Add a `CHROME[code]` block before moving a language into the first group
   if the marketing/legal pages must be translated too.

---

## 2. Progress: liquid, monotonic, honest

`static/js/liquid.js`.

**Motion.** Raw progress arrives at most once per poll (~0.9 s while bytes move, slower while processing). A
bar that jumps to the new number and then sits still reads as broken. Every bar therefore animates from its
current value to the reported one on a critically damped spring, on `requestAnimationFrame`.

**Monotonic.** The displayed value never travels backwards. A slightly lower number in the next poll is
measurement noise (a stalled fragment, a CDN switch), not lost progress. Only `resetSpring()` — a genuine
restart (`queued`/`preparing`) — may go back to zero.

**Precision.** The readout shows whole percent, one decimal only in the last stretch, real bytes
`downloaded / total`, an EMA-averaged MB/s and an ETA derived from the real byte counts. It does **not** show
nanoseconds, microseconds or three decimal places: the value is sampled once per poll, so extra digits would be
invented, not measured. What is shown is the most precision the data can support.

**Accessibility.** Bars carry `role="progressbar"` and an `aria-valuenow` that updates with the real value.
`prefers-reduced-motion` (and the app's own motion switch) turns the spring into a direct width set.

---

## 3. Quality sheet

The result panel lists **only** the qualities the link actually offers, as liquid chips: 8K · 4K · 1440p ·
1080p · 720p · 480p · 360p · 240p, plus **Other** when the source has something unusual. Tapping a chip filters
the format table below it; tapping again clears the filter; starting any download clears it automatically.

A rung the source does not have is absent rather than disabled-with-a-promise. If a video is 4K, there is no 8K
chip — the interface never offers a download the platform cannot deliver. Availability comes from
`media.video_options()` (the same list the download buttons use), so the chips and the rows can never disagree.

The batch bar offers the same ladder (`video:4320`, `video:2160`, `video:1080`, `video:720`, `video:480`,
`video:360`); each preset asks for *that* rung and degrades to the best available, which is stated in the
option text ("when available").

---

## 4. Feedback and bug reports

### Flow

`/feedback`, the sidebar entry, the footer link, the dashboard card and the contact page all open the same
form (`static/js/feedback.js`). On submit it POSTs to `/api/feedback`.

The report is appended as **one JSON line** to `settings.feedback_file` (`DATA_DIR/feedback.jsonl`,
overridable with `FEEDBACK_FILE`). One line per report, append-only, no database.

### What is stored

| Field | Notes |
| --- | --- |
| `id`, `created` | random 12-hex id, UTC ISO timestamp |
| `kind`, `severity` | whitelisted (`bug`, `idea`, `quality`, `slow`, `ui`, `other`; `low`, `normal`, `high`, `blocker`) |
| `message` | ≤ 4000 chars, control characters stripped |
| `email`, `reply` | optional; validated; only stored when typed |
| `meta` | whitelist only: `url`, `platform`, `quality`, `job_status`, `error_code`, `page`, `lang`, `screen`, `version` |
| `ip` | **SHA-256 hash truncated to 12 chars** — enough to spot spam bursts, not the visitor's address |

Anything else the client sends is discarded. No cookies, no uploads, no file contents.

### Failure behaviour

If the line cannot be written (read-only mount, full disk), the endpoint returns **503** with the contact
address in the message. The form keeps itself open, shows the error and pulses the email button. It never
reports success for a report that was not stored.

### Reading reports

`GET /api/feedback` (recent, with stats) and `POST /api/feedback/export` (whole file as JSON) both require the
admin session (`require_admin`). There is no public read path.

---

## 5. The browser extensions

`extension/chrome/` and `extension/firefox/` are the same popup with two manifests. What the extension may do is
deliberately narrow, and the tests enforce it:

| Concern | Decision |
| --- | --- |
| Permissions | `activeTab` + `storage` only. No host permissions, so it cannot read or change any page. |
| Network | None. It builds `<server>/app?url=<page>` and opens it with `tabs.create`. No fetch, no telemetry. |
| Storage | One value: the server address the user typed. |
| Content script | None — there is nothing to inject; the app already accepts `?url=` (share target, bookmarklet). |
| Manifest | Chrome MV3 without gecko keys; Firefox MV3 with `browser_specific_settings.gecko.id`. |
| Version | `version` in both manifests must equal the packaged zip's, or `test_extension.py` fails. |

`bash extension/build.sh` revalidates the manifests (every named file must exist, Chrome must not see gecko keys)
and rebuilds `static/ext/mediagrab-{chrome,firefox}.zip`, which `/extension` serves. The zips are committed because
the page's download buttons are the only install path until a store listing exists — and a store listing needs the
owner's developer account, which is stated on the page instead of implied away.

## 6. The comment viewer was removed from the download UI

The result panel's "View comments" button, the gallery/queue triggers and the viewer modal are gone, on request.
The result panel shows the platform's own comment **count** again, exactly as it did before 3.5.

* `static/js/comments-viewer.js` is deleted; `app.js` no longer imports it and the app page no longer loads it.
* No `.cv-*` styles remain, and photo/carousel posts no longer carry an extra `comment_count` field.
* Nothing else changed: the download flow, quality selection, gallery, queue, history, languages, feedback and
  the `/api/comments*` endpoints are untouched.

## 7. Contact address

`requirepart@gmail.com` is published on `/contact`, `/feedback`, in the footer, in the sidebar and as the
mailto fallback in the feedback form. Override per deployment with `CONTACT_EMAIL`; `feedback.py` falls back to
the same address so the failure message can never point at an empty inbox.

---

## 8. Verification

```bash
cd .dev/build2 && python -m pytest -q            # 453 tests
cd .dev/harness && BASE=http://127.0.0.1:8000 node v4.mjs     # 52 checks
```

`v4.mjs` drives the real modules in jsdom: parity across the eight full languages, the picker's DOM and search,
spring motion/monotonicity/reset, readout precision, the quality sheet's chip set and filtering, the feedback
form opening, POSTing the right body and behaving correctly on a 503, and the RTL switch.
