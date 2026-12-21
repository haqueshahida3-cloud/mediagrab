# v11.0.0 — Desktop Liquid Glass Workspace

- Refreshes desktop layouts with a dark violet glass workspace inspired by the supplied concept: persistent left navigation, refined top search/actions, centered download prompt and a contextual quick-tools rail.
- Keeps all existing routes, download forms, controls and element contracts; the desktop rail points to the existing queue, library, collections and tools.
- Scope is desktop-only at 1100px and wider. Mobile and tablet styling and layout are left unchanged.
- Maintains the existing theme switch, with a coordinated light desktop palette; respects reduced motion and keyboard focus styles.
- Retires the standalone swipe-feed Reels page: `/reels` keeps the mobile login gate and otherwise returns visitors to the workspace, and the page assets are removed. Instagram Reel URL downloading remains supported.

# v10.0.0 — Local Smart Search & Link Analyzer

- Adds local heuristic Smart Search over saved history and collections, with platform, media-type, keyword and date interpretation. No AI model, API call, or network search is involved.
- Adds URL-only link analysis for platform/type hints and suspicious/local URL structures; never requests the destination or sends the URL to a provider.
- Discloses that URL-only inspection cannot verify AI-generated origin, remote availability, ownership, or content safety.
- No paid AI service is needed for these features.

# v9.1.1 — Screenshot Shortcut Privacy Notice

- Adds a best-effort notice when the page receives a PrintScreen/Snapshot keyboard event; explains how to use a Private/Incognito window for browsing privacy.
- Clearly states that browsers do not reliably expose OS-level screenshot events and Incognito does not prevent screenshots. No claim of universal screenshot detection.
- Does not capture the screen, read clipboard contents, request screen/capture permissions, or block screenshots.
- Loads the notice on all website routes; updates version/cache contracts and adds bilingual interaction tests.

# v9.0.0 — Professional Website Redesign

- Replaces the v8 decorative glass/glow treatment with a calmer professional interface: restrained blue palette, neutral surfaces, consistent borders, reduced shadows and clear type hierarchy.
- Refreshes homepage, top navigation, sidebar, cards, forms, tools, tables, drawers, results, settings, and information pages without removing existing features or element contracts.
- Keeps desktop quick navigation, advanced menu, Poppins/Hind typography, theme selection, responsive layouts, visible keyboard focus, and reduced-motion support.
- Preserves video/audio/photo/gallery/playlist, captions, batch, scheduler, collections, automation, profiles, history/recovery, privacy and diagnostics workflows.
- Adds cross-route design and feature-preservation contracts; version/cache bumped to 9.0.0.

# v8.0.0 — Full Website Redesign & Advanced Workspace UI

- Redesigns all routes with a consistent visual system, updated glass surfaces, navigation, focus states, responsive components and reduced-motion support while preserving existing feature hooks/IDs.
- Adds a persistent desktop quick-navigation bar for New Download, Media Tools, Queue and Library; advanced menu remains available for all workspace routes and on mobile.
- Reworks the homepage hierarchy and download dock, with responsive treatment for link entry, batch mode, trust chips and result sections.
- Applies the global UI system to tools, results, history, collections, recovery, settings, help and informational pages without removing existing workflows.
- Preserves v7 caption/subtitle tool and all prior download, batch, collection, automation, privacy, accessibility and recovery features.
- Bumps version/cache contracts and adds cross-route redesign test coverage. Makes SSRF filtering consistent for reserved 128.0.0.0/24 across Python ipaddress versions. No provider availability or production deployment claims.

# v7.0.0 — Unified Media Workspace

- Introduce a local-first **Captions & Subtitles** tool for inspecting SRT/WebVTT cues and exporting normalized WebVTT entirely in the browser (10 MB cap; no upload).
- Unify media workflows under existing Studio, Queue, Library, Collections, Tools and Recovery navigation; advanced menu now links directly to subtitle tools.
- Expand release readiness with v7 asset/version/cache contracts and caption parser tests; preserve previous batch, formats, automation, library and privacy flows.
- Retain v6.6 homepage refresh and self-hosted Poppins with Bengali fallback, accessibility preferences, and privacy-safe diagnostics.
- Do not claim provider support, availability or downloads from the new caption inspector; no cloud sync/backup added.

# v6.6.0 — Final Major Workspace Release

- **Unified Download Studio:** consolidate single, playlist/gallery and batch entry points with explicit source-information and pre-queue review; retain existing support and report source-dependent availability honestly.
- **Batch Review & Queue Orchestration:** preserve explicit link review, ordering, pause/resume, scheduler, concurrency and bounded retry controls; uncertain submissions remain gated from automatic replay.
- **Format & Quality Advisor:** recommend from available source metadata without invented size/quality claims.
- **Library & Recovery:** unify history/collections and recovery entry points; preserve local JSON export/import, duplicate review and retention tools.
- **Profiles & Rules:** retain local automation and saved profiles with user-visible controls and current-submission-only application.
- **Privacy & Data Control:** local-only retention/reset, explicit import/export warnings, allowlisted diagnostics; no cloud sync or backup added.
- **Accessibility & Localization:** maintain keyboard support, high contrast, larger text, reduced-motion compatibility, and Bengali/English UI.
- **Reliability:** preserve recovery flow, careful uncertain-submission handling and service-worker release diagnostics without claiming deployment verification.
- **Homepage UI refresh:** new centered link workspace, elevated gradient dock, responsive section spacing and clearer hero-to-action hierarchy.
- **Advanced menu bar:** accessible native menu exposes Download Studio, Queue/Recovery, Library, Collections/Rules, Tools, Settings/Privacy and Help.
- **Poppins typography:** self-hosted Poppins for Latin text and Hind Siliguri fallback for Bengali; no third-party font request. Font license included.
- **Release readiness:** regression contracts, focused module tests, cache/asset checks, and release documentation; no physical-device/live-provider/production verification claim.
- Version/cache contracts bumped to 6.6.0.

# v6.5.0 — Download Studio & Local Workspace

- **Download Studio / Batch Composer:** paste up to 500 links, preview valid, duplicate and invalid entries, then explicitly add valid unique links to the pending queue.
- **Job History & Recovery Center:** retain v6.3+ recovery controls; batch retry remains explicit, uncertain submissions are never replayed automatically.
- **Format & Quality Advisor:** shows a recommendation based on source-provided format metadata; no invented size estimate or availability claim.
- **Batch Composer & Queue Control:** includes current queue pause/reorder/cancel tools and scheduler policies from v6.4.0.
- **Media Library Workspace:** history search/filter, collections/saved views, and user-triggered local JSON export/import for history, recent records, collections and rules. Import is schema-checked, capped at 5 MB, previewed for confirmation, and merged without replacing existing IDs.
- **Privacy & Safety Center:** local retention pruning, explicit data reset, privacy-safe diagnostics, and clear warning that workspace exports may contain source URLs. No cloud upload or sync.
- **Accessibility & Localization:** high-contrast and larger-text preferences, explicit focus indicators; existing Bengali/English UI and keyboard support retained.
- **Reliability & Diagnostics:** local allowlisted diagnostics and visible recovery states; no claim that local worker state verifies production deployment.
- **Interface Refresh:** dedicated batch composition and workspace-management controls integrated into the existing responsive drawer/settings UI.
- Version/cache contracts bumped to 6.5.0; service worker precaches `workspace-tools.js`.

# v6.4.0 — Smart Collections, Automation, Scheduler & Performance

- **Smart Collections & Saved Views:** save any search (query, platform, type, date range) as a live collection over your local history, recent downloads, pending and uncertain queue; open, queue-all, or delete. Global advanced search spans the whole on-device catalog.
- **Automation Rules:** local "if a pasted/submitted link matches platform/type/creator/title → apply a saved profile and optionally route it into a collection" engine, applied at submission time. Source-dependent: the server still resolves real availability.
- **Bulk Scheduler & Batch Engine:** when enabled, caps concurrent in-flight submissions, enforces a per-item retry budget, and can hold submissions for an off-peak window. Disabled preserves the prior drop-on-failure behavior.
- **Virtualized Mega-Collections:** windowed rendering so 1,000+ playlist/gallery/catalog rows stay smooth; only the visible slice (plus overscan) is in the DOM. Selection/filter state lives in data, not the DOM.
- **Duplicate Detection & Merge:** finds the same link+format across history, recent, pending and uncertain; keeps the earliest and removes the rest on request. Local only.
- **Collections drawer tab** with three panes (search/collections, automation rules, duplicates). No Cloud Export in this release (deferred by request).
- Version/cache contracts bumped to 6.4.0; service worker precaches the four new modules.

# v6.3.0 — Advanced Download Workspace

- Add a review-before-queue Download Plan for playlist/batch: counts, link+format duplicate skips, known unavailable playlist entries, explicit confirmation, and a total-size estimate only when complete source metadata exists (otherwise Unknown).
- Add Queue Recovery Center with GET-only status checks, explicit selected retry for confirmed failed/expired jobs, source re-resolution, and durable uncertain-POST records that are never replayed automatically.
- Bound large playlist/gallery connected DOM to 40 source-ordered rows per page; preserve off-page selection/filter state, lazy-load thumbnails, and separate all-items from visible-page selection.
- Add named backend-supported saved download profiles (format, H.264 preference, video canvas), compatibility summary before apply, and future-submissions-only behavior.
- Add a gallery export planner with selected visual media review, source-order and filename previews, plus optional local source-metadata-only JSON manifest; no guessed size or media URL in the manifest.
- Add accessibility/performance gate coverage for real Chromium scan, keyboard selection/retry/reorder, large mocked collections, mobile overflow, and reduced-motion behavior. No live provider/download or physical-device verification claimed.

# v6.2.2 — Collections & control

- Search/range selection for loaded playlist entries with explicit unavailable labels; preserve source positions across missing entries.
- Pause/resume pending submissions and keyboard-accessible reorder controls without pausing server jobs.
- Saved collection preset shortcuts explain requested quality/conversion and source limitations.
- Gallery media-type filters preserve selection; selected downloads use explicit item indices, separate from All ZIP.
- Allowlisted local release diagnostics with explicit clipboard success/failure.
- Regression tests and QA limitations documented in docs/V6.2.2.md.

# v6.1.1 — Reliability & polish

- Follow-up flow QA: batched/bounded status reads, offline restoration gating, cancel-race and retry-record fixes, cooperative gallery/converter finalization check, separate local storage controls and dynamic viewport/slow-connection polish. See docs/DOWNLOAD-FLOW-QA.md for automated coverage and pending real-device checks.

- Conservative pasted-link media/playlist hints, playlist routing and canonical single-flight protection.
- Saved best/small-file/audio preference highlights available formats without auto-downloading; unavailable estimates are disclosed.
- Local history search/platform/type filters, safe JSON export, confirmed clear-all and fresh source resolution for expired files.
- Keyboard Space activation, labeled controls/statuses, narrow drawer layouts, reduced-motion/data skeletons and slow-source/timeout handling.

## 6.1.0 — Satin Frost homepage

- Reference-inspired theme-aware homepage panels, highlights and restrained translucency.
- Soft color backdrop only for the existing Aurora choice; saved backgrounds/wallpapers remain intact.
- Responsive corners, clear focus and low-cost/opaque fallbacks. No new downloads or motion loops.

## 6.0.0 — Focused platform presentation

- Remove remaining broad 1000+ site promotion from visible home/landing/platform copy and translated strings.
- Keep five primary shortcut services; no backend capability removal.
- Bump release and shell cache while retaining saved preferences and 1,000 wallpapers.

## 5.2.3 — Stability & Smooth Glass

- Bounded safe-read retries with backoff/Retry-After; no automatic POST replay.
- Failed-item retry single-flight/cooldown and clearer EN/BN recovery hints.
- Duplicate active/pending link+format warning and source-dependent queue labels.
- Wallpaper search, local favourites and recent successful selections.
- Narrow/short viewport layout, focus and low-cost glass fallbacks.
- Rotate application shell cache while preserving saved browser preferences.
- Browser-device QA remains pending: sandbox Chromium lacks libnspr4.so; no YouTube 429/403 production fix claimed.

# Changelog

## 5.2.2 — 2026-12-11

- Further polish the downloader surface, mobile title/status wrapping, FAQ answers, keyboard focus and tool action alignment; match speed-chart canvas resolution to display height.
- Refine homepage card grids, readable theme-aware surfaces and FAQ/touch-target typography while preserving selected wallpapers and motion preferences.
- Constrain inline download title/progress tracks, fix the dashboard Refresh button width, improve dashboard labels and show a bilingual idle speed-chart message.
- Replace the duplicate download walkthrough with one three-step guide and a detailed-help link; add homepage asset/layout regression tests.

- Redesign the support/legal footer with larger text, grouped navigation, visible email, FAQ/report actions and inline Privacy controls instead of a floating pill.
- Enlarge information-page body copy, FAQ summaries, contact cards, legal text and touch targets; add an English/Bengali information navigation strip.
- Expand FAQ and Documentation with honest data/storage, access-error and queue guidance; clarify About/Contact copy and preserve structured FAQ data.

- Expand Appearance with six themes (Midnight, Nord, Forest, Plum, Coffee, Abyss), thirteen accent presets, and twelve scene backgrounds.
- Bundle 500 original 3840×2160 vector wallpapers in ten categories, with a paginated/lazy picker shared by navigation and settings. No external photo service or bulk cache prefetch.
- Preserve up to 4K resolution for personal wallpaper uploads, with size/decode/storage checks and refresh recovery.
- Add wallpaper catalog/assets, DOM interactions and expanded appearance engine checks to CI.

- Withdraw Reddit support: remove platform/menu listings and refuse Reddit video, audio and photo requests before extraction, including recovered background jobs. Pinterest remains enabled.

- Resolve Reddit mobile share links for metadata and video jobs; use domain-scoped cookies for native photo HTTP requests, log upstream HTTP failures and expose the photo-engine revision plus Reddit/Pinterest cookie presence.

- Add independent Reddit JSON and Pinterest exact-pin structured-data photo extraction before gallery-dl; validate redirects, bound response sizes and reject video/related-pin previews.

- Fix missing Reddit/Pinterest photos by detecting native photos before video extraction; resolve single-post short-link queues, accept Reddit mobile share URLs, and pass configured proxy/cookies to the photo extractor.

- Add native Reddit/Pinterest single-post photo extraction with isolated, time-bounded gallery-dl jobs and deduplicated public media URLs.
- Retain yt-dlp video downloads (including normal video/audio merging) and existing photo selection/ZIP queue workflows.
- Never substitute a generic page preview for a Reddit/Pinterest photo post.
- Add explicit platform cards, table entries, sidebar links and honest access/quality limitations.
- Update runtime and landing asset versions to 5.2.2; add mocked routing, extraction and UI regression tests.

## 5.1.1 — 2026-12-11

- Add progressive page transitions, staggered scroll reveals, panel/dialog entrances and pointer-aware hover lifts; honor live system/app reduced-motion changes.

- Introduce Prism Glass, a shared visual layer for landing, downloader, tools, queue, dialogs, navigation, feedback and policy pages.
- Add theme-aware frosted panels, illuminated edges, refined inputs, consistent spacing and a mobile-friendly release banner.
- Preserve all four color themes and chosen accents; add opaque, reduced-motion, reduced-transparency and forced-color fallbacks.
- Bring landing-page asset versions up to date and show creator-rights/transparency links there too.
- Cache shared design and privacy assets in the offline shell; retain all v5 download and privacy workflows.

## 5.0.0 — 2026-12-11

- Prominent copyright/creator-rights notice and public quarterly transparency page with honest unpublished metrics, methodology, privacy commitments and operator publication guidance.

- Shared glass surfaces with opaque/reduced-transparency fallbacks.
- Explicit single-chapter clip guidance and precise-cut selection; fixed empty chapter selection.
- Strict TikTok original-watermarked-source option; platform aspect-ratio presets with padded FFmpeg conversion.
- Pause queued jobs, remove individual active jobs, retain expired jobs for retry, and recover local waiting requests after refresh.
- Privacy choices, opt-in link history, queue recovery toggle, browser-data export/erasure, and server rights-request contact.
- Expanded Feedback & Broken-Link Reporter description and v5 regression tests. See `docs/V5.md` for limitations.

## 4.5.0 — 2026-12-05

The tutorial section is now honest about what it has. A wide **YouTube** walkthrough card sits above
Facebook, Instagram, TikTok and X; platforms without an uploaded video show a static *Tutorial Video
Coming Soon* panel instead of a button that opens an empty player.

### Added
- `featured` in `content/tutorials.json` is now the YouTube card (poster, title, description and a
  `video` slot). It renders even before the video exists, so the YouTube slot is visible; it becomes a
  real player the moment a YouTube/Drive/MP4 link is configured.
- `TUTORIAL_YOUTUBE_URL` environment variable — point the YouTube card at a watch/Shorts/youtu.be link
  on Render without editing the JSON. It only fills an existing `platform: "youtube"` card.
- `youtube-tutorial.svg` cover, an **Open on YouTube** link in the player footer, and the exact
  *Tutorial Video Coming Soon* copy for cards with no source.

### Changed
- Cards with no playable source no longer render a *Watch Tutorial* button (or a modal trigger) at all;
  they show the coming-soon panel, the poster and a link to the 3-step guide. This removes the
  click → empty-player dead end completely.
- The player only exists for cards with a real source; YouTube, Drive and direct files keep the loading,
  error and retry behaviour added in 4.4.0. YouTube embeds now request `autoplay=1` and the iframe
  allows autoplay, so the video starts from the explicit *Watch Tutorial* click; if the browser blocks
  it, YouTube's own play button and the new *Open on YouTube* link are visible. A small hint explains
  that YouTube may block an embed, and a 20-second timeout still swaps in the full error panel.

## 4.4.0 — 2026-12-05

The tutorial buttons now play **real YouTube, Drive or MP4 videos** — with a loading state and a
useful error panel instead of a silent black box — and an optional wide intro ("quick start")
walkthrough can sit above the four platform cards.

### Fixed
- A tutorial configured with a YouTube link now opens in a privacy-enhanced
  `youtube-nocookie.com` iframe instead of being handed to a native `<video>` (which could never
  play a web page and failed silently). Same for Google Drive share links, which open in Drive's
  preview player.
- Direct MP4/WebM/OGG/M4V/MOV URLs — self-hosted or on any HTTPS host — now play in the native
  player; `pages.py` classifies each source at render time (YouTube / Drive / file / unsupported)
  rather than trusting the extension.
- If a video 404s, is blocked by the CSP, or is not a playable source, the modal shows an explicit
  error with **Try again** and **Open in a new tab**; the loading spinner can no longer spin forever.
- Closing the player also clears the iframe (`about:blank`), so a YouTube/Drive video stops and
  stops talking to the network immediately, exactly like the native file player.

### Added
- `featured` in `content/tutorials.json` — an optional full-width intro card. It is only rendered
  when it has a real video, so it can never add another dead "coming soon" button.
- Localized labels for loading, error, unsupported source, retry, open-in-new-tab and the featured
  tag (English + Bengali).
- `intro-tutorial.svg` cover, plus `.mov`/`.ogg`/`.ogv` in the flat-upload media mover.
- Tests for the URL classifier, YouTube/Drive/MP4 rendering, the featured card and the relaxed CSP.

### Changed
- CSP: `media-src 'self' blob: https:`, `img-src 'self' data: blob: https:`, and `frame-src` for
  `youtube-nocookie.com`, `youtube.com`, `drive.google.com` and `docs.google.com`. Playback remains
  click-to-play: no autoplay attribute, and no player source is attached until the modal opens.
- `docs/tutorials.md` and `TUTORIALS-VIDEO-README.md` document every accepted source and the exact
  JSON to paste.


## 4.3.0 — 2026-12-05

Chrome and Firefox extensions, with a page that explains how to load them.

### Added
- `extension/chrome/` and `extension/firefox/` — a real Manifest V3 extension: one button that takes the page you
  are on and opens `<your server>/app?url=…`. Same popup in both browsers (`globalThis.browser ?? globalThis.chrome`),
  only the manifest differs. Permissions are `activeTab` and `storage` — no host permissions, no content script,
  no background worker, no analytics, and the only host it ever talks to is the one you type.
- `extension/build.sh` — validates both manifests and produces `mediagrab-chrome.zip` / `mediagrab-firefox.zip`.
- `/extension` page (English and Bengali): the four steps to load each package, what it handles, and the honest
  limits — they are **not** in the Chrome Web Store or Firefox Add-ons yet, and Firefox's temporary add-on lasts
  only until the browser closes.
- The packaged zips are served from `/static/ext/` and linked from the page, so the page works without a store.
- `test_extension.py` — 16 checks: manifest validity per browser, every named file present, no unneeded
  permission, no hard-coded host in the popup, the served zip matching the source, and the page linking both.

### Unchanged
- Nothing in the download path: the extension hands over a link exactly like the share target and the bookmarklet.

## 4.2.1 — 2026-12-05

A content-driven **"How to Download – Video Tutorials"** section now sits above the footer on every
page: four glass cards (Facebook, Instagram, TikTok, X) with brand badges, poster thumbnails, play
buttons and a *Watch Tutorial* action, plus an accessible glass player modal.

### Added
- `content/tutorials.json` — the entire section (heading, intro, labels, card copy, poster/video
  paths, order, on/off). Add, replace or reorder a tutorial with no code change; every text field is
  either a plain string or an `{ "en": …, "bn": … }` map.
- `templates/_tutorials.html`, `static/css/tutorials.css`, `static/js/tutorials.js` and four
  branded SVG posters under `static/img/tutorials/`. The landing page gets the same section through
  the shared partial.
- `static/video/tutorials/` drop-in folder. Flat uploads named `<platform>-tutorial.mp4|webm`
  (and `-tutorial.svg|jpg|png|webp|avif` posters) are filed automatically by `unflatten.py`;
  `TUTORIALS_FILE` / `CONTENT_DIR` override the content location.
- `test_tutorials.py` (10 tests) and `docs/tutorials.md`.

### Behaviour
- **No autoplay**: the video source is attached only when a card is opened and there is no
  `autoplay` attribute or `.play()` call; closing pauses, rewinds and releases the file.
- **No invented videos**: the shipped config has empty `video` fields, so each card shows an honest
  "Coming soon" state (with the poster) until a real recording is added.
- Native `<video controls playsinline>` with poster thumbnails, `loading="lazy"` images,
  `preload="none"`, focus return, Esc/backdrop close and a fallback overlay without `<dialog>`.
- English + Bengali copy ships in the config; other languages fall back to English like the rest
  of the server-rendered chrome.

Tests: 445 passed, 2 skipped. All existing downloader, tools, gallery and page tests unchanged.


## 4.2.0 — 2026-11-30

The comment viewer is removed from the download UI, on request.

### Removed
- The result panel's **"View comments"** button and the comment modal behind it.
- The same trigger on photo/carousel results and on download-queue cards (added in 4.1.0).
- `static/js/comments-viewer.js`, every `.cv-*` style, and the extra `comment_count` field that was added to
  photo/carousel payloads only so the button could appear.
- The jsdom harnesses `cv.mjs`, `cv-mobile.mjs` and `cv-queue.mjs`.

### Unchanged
- The result panel shows the platform's own comment **count**, as before.
- Download flow, quality sheet, gallery, queue, history, languages, feedback and the contact address.
- The `/api/comments*` endpoints and `comments.py` themselves are untouched.

Tests: 437 passed. `cv`-related source assertions were replaced with ones that fail if the viewer is ever
re-imported by the page or by `app.js`.


## 4.1.0 — 2026-11-30

Comments are now reachable everywhere a download happens, for videos **and** photos, on all four supported
platforms.

### Added — "View comments" while a file is downloading
- Every download-queue card now carries the same comment trigger the result panel uses. It is present while the
  job is **queued, preparing, downloading, paused, finished or failed**, so the comments of a post can be read
  without waiting for the file — and without pausing, restarting or cancelling the transfer.
- The result panel already offered it for video and audio; **photo / carousel posts** now offer it too. Each
  extractor carries the platform's own comment counter through (`comment_count`), read from a structured field
  only — Facebook's post JSON, Instagram's media object, TikTok's `stats.commentCount`, X's `reply_count`. When a
  platform does not publish one, it stays `null`, so no button promises records that cannot be found.
- One implementation: `viewerButton()` in `comments-viewer.js` renders the trigger for every surface, so a single
  delegated listener opens a single viewer.

### What the viewer shows
Only records the platform actually returned for that post: the commenter's **name / @handle** (linked only when
the API supplied a profile URL), their **avatar** when provided, the **comment text as written**, plus timestamp,
like count, reply count, verification badge and a permalink when the platform returned them. Nothing is generated,
sampled or inferred, and a field that is missing stays missing.

### Honest limits (unchanged, restated in `docs/languages-and-feedback.md` §5)
| Platform | Records + author names | Needs |
| --- | --- | --- |
| Facebook | `/comments` edge | `META_ACCESS_TOKEN`; pages the token administers or Page Public Content Access |
| Instagram | Graph `/comments`, or the public web endpoint with a session | `INSTAGRAM_ACCESS_TOKEN` / `META_ACCESS_TOKEN`, or `INSTAGRAM` cookies |
| TikTok | Research API `video/comment/list` | approved `TIKTOK_CLIENT_KEY`/`SECRET` |
| X | API v2 `conversation_id:` search | `X_BEARER_TOKEN`, 7-day window |

A missing token is reported for that post, with the variable to set — never as "this post has no comments".

Two limits belong to the platforms, and the viewer states them plainly rather than working around them:
Facebook **albums** have no album-level comment list (comments live on each photo's own post — the viewer names the
photo to open), and Instagram's public path is rate-limited by Instagram itself, so some public posts stay
unavailable even with a session cookie.

### Tests
445 Python tests (7 new: gallery counters per platform, queue chip, no-count-stays-null) and a new jsdom harness
`cv-queue.mjs` (21 checks) that drives a real Facebook photo job through the queue and opens the viewer mid-download.


## 4.0.1 — 2026-11-30

Comment viewer and comment-page bug fix. No new features; every change makes an existing claim true.

### Fixed — "Load more" in the viewer
- The button read a cursor that was never stored (the state had `nextCursor`, not `cursor`), so a page-two
  request went out with `cursor: undefined`. `/api/comments/analytics` now returns the cursor that continues the
  collection, the viewer stores it, resets it when a new post is opened, and the second request now really
  continues where the first stopped.
- Page two also **carried the content hint** (media type / carousel / video) so the server classifies the link
  the same way on every page instead of falling back to the URL guess.
- A provider that echoes the same cursor can no longer loop to the record ceiling, and stopping *because of our
  own* record cap is no longer reported as "the platform has more".

### Fixed — comments the platform sends without an id
- `str(raw.get("id"))` turned a missing id into the string `"None"`, so every such record shared one identity and
  the cross-page dedupe silently dropped all but the first. Ids are now `null` when absent, and dedupe falls back
  to the fields the platform actually returned.

### Fixed — reply buttons that could only answer "not available"
- A reply **count** is not proof the reply **records** are readable. The API now reports `replies_available`
  (Graph surface + token for this post) and the viewer only renders "Replies" when it is true. TikTok and X never
  offer it; a comment's count is still displayed as a count.

### Fixed — copy and glyphs
- The no-results sentence substituted the query into `{q}` twice ("Nothing in the dog retrieved comments…").
  It now reads `None of the {n} retrieved comments contains “{q}”`, in English and Bangla, with matching
  placeholders in both languages.
- `smile`, `award` and `spark` were rendered by the comment UI but never defined in `icons.js` (an empty box and
  an info glyph on the Emoji tab). All three exist now, and a test fails if any icon name the comment UI uses has
  no glyph.
- Added the missing `.cv-more` (load-more status + spinner, disabled under reduced motion) and `.cv-profile`
  rules; every class the viewer emits now resolves in the stylesheet.


## 4.0.0 — 2026-11-30

Full-site update: liquid motion, a real language picker, a feedback/bug channel and an always-visible
how-to-download guide. Version bumped to **4.0.0**; nothing from 3.x was removed.

### Added — 15 languages, 8 fully translated
- The language button is now a **searchable picker** (`#langMenu`, a listbox with a filter field) instead of a
  two-way toggle. 15 languages: English, বাংলা, हिन्दी, العربية, Español, Français, Bahasa Indonesia,
  Português (Brasil), اردو, Türkçe, Русский, Deutsch, 简体中文, 日本語, 한국어.
- **113 core interface keys** are translated end to end for **en · bn · hi · ar · es · fr · id · pt-BR**:
  navigation, search/paste/download, batch bar, every quality preset, the download panel (stage names, pause,
  resume, retry, speed, ETA), the result panel, keyboard-shortcut help, the picker and the feedback form.
  The other seven are listed under *"interface in English"* and fall back **per key** — never a raw key.
- `assertLangParity()` fails the build if a fully translated language loses a key or a `{placeholder}`.
- **Arabic and Urdu render right-to-left**: `<html dir="rtl">` server-side, mirrored progress bars, rows and
  toasts in CSS.
- Numbers, bytes, dates, relative times and ETA use the chosen language's `Intl` locale.
- `?lang=hi|ar|es|fr|id|pt-BR` is accepted, remembered in `mg_lang`, and used for the canonical URL.

### Added — liquid progress
- New `liquid.js`: every queue bar animates from its current value to the reported one on a **critically
  damped spring at display refresh rate**, instead of teleporting on each poll. The displayed value is
  monotonic — a jittery poll can no longer make a bar go backwards; only a real restart resets it.
- Bars got a liquid treatment (travelling sheen, meniscus cap, gradient fill, green/amber/red states) and
  `role="progressbar"` with a live `aria-valuenow`.
- The readout shows whole percent (one decimal in the last stretch), real bytes `x / y`, an **averaged** MB/s
  and an ETA computed from the real byte counts. It deliberately does **not** print nanoseconds: a value that
  arrives once per ~0.9 s poll cannot honestly be shown to more precision than that.
- Respects `prefers-reduced-motion` and the app's own "reduce animations" switch.

### Added — quality sheet (8K → Other)
- The result panel opens with **liquid quality chips** built only from the formats the link really has:
  8K · 4K · 1440p · 1080p · 720p · 480p · 360p · 240p and **Other** for anything unusual. Tapping a chip
  filters the format table; tapping it again clears the filter; starting a download always clears it.
- A rung the source does not have is simply absent — the UI never offers an 8K a 4K video cannot deliver.
- The batch bar gained an explicit **8K (when available)** preset and the "other" label.

### Added — feedback & bug report
- `/feedback` page, sidebar entry, footer link and a card on the dashboard all open the same form: category,
  message, optional email, severity, an "email me when fixed" switch and the context that will be attached
  (page, language, version, the link you were using — never a file, never a password).
- `POST /api/feedback` stores one JSON line per report in `feedback.jsonl` (path configurable with
  `FEEDBACK_FILE`), rate-limited per IP. Unknown fields are dropped server-side; control characters are
  stripped; the IP is kept only as a 12-character hash.
- If the report **cannot** be stored the request fails with 503 and the form offers the email route — the UI
  never claims success it did not get. A failed send keeps the form open and pulses the email button.
- `/api/feedback` (read) and `/api/feedback/export` require the admin session.

### Added — contact + how to download
- **requirepart@gmail.com** is the published contact address: `/contact`, `/feedback`, the footer, the sidebar
  and the mailto fallback in the feedback form. Override with `CONTACT_EMAIL`.
- The dashboard now carries a full **How to download** description (copy the link → paste → choose a quality and
  save, with the live speed/time note) in addition to the three-step strip, and links to `/how-to-use`.

### Fixed
- `comments.js` threw on every page that did not contain the Comment Intelligence markup (it was removed in
  3.8.1) — it now returns early when the form is absent. This had been breaking every harness that loaded it.
- `feedback.js` passed an options object where `openModal()` expects HTML, so the form never opened.
- `.ci-prev-img` no longer uses a fixed 108 px width that could force a narrow dialog to overflow.
- The spring maths itself: the first version multiplied the position by the damping factor, which moved the bar
  *away* from a higher target (the bar dipped before it climbed). It is a real spring now.
- The landing page understands every language code in the picker instead of only `en`/`bn`.

### Tests
**424 Python tests** (33 new in `test_v4.py`: every language renders, RTL direction, contact address on every
page, feedback storage/whitelist/hash/validation/failure path, admin-only reads, 8K and every rung accepted by
request validation). **New `v4.mjs` harness: 52/52** (language engine + picker DOM + search, spring motion,
monotonicity, readout precision, quality sheet filtering, feedback form open/POST/failure, RTL switching).
Existing harnesses re-run green: cv 42, cv-mobile 22, ci-mobile 15, reqlert 5, dedupe 8, rendertest 11, check 6.

## 3.8.1 — 2026-11-30

### Removed — Comment Intelligence from the dashboard menu
Owner request: *"Comment intelligence feature ta dashboard menu theke remove please koren."*

- The **Comment Intelligence** entry is gone from the sidebar (Tools group), so nothing links to it from any
  page, the `/app` shell, the landing page or `/tools`.
- The page is no longer routed or included in `sitemap.xml`. `/comments` now **301s to `/tools?tool=image`**, so
  an existing bookmark or a shared link lands somewhere useful instead of hitting a 404.
- The backend API (`/api/comments/*`) and its tests are kept intact — the menu entry is what was removed, and
  restoring it is a one-line change in `_nav.html` plus the `pages.py` route if it is wanted again.

The "View Comments" button in the download result panel is untouched; it is not part of the menu.

### Tests
**391 pass.** The two tests that asserted the page's content now assert its absence: no `/comments` link in the
shell, no "Comment Intelligence" string, no sitemap entry, and a redirect from the old URL.

## 3.8.0 — 2026-11-30

### Fixed — the panel promised comments a credential could not deliver
Reported from a screenshot: an Instagram photo post showed *"Once a token is configured, all of the following
become available for this post"* over seven locked capability chips. For a third-party post that is untrue, so a
correct limitation read as a bug. The unavailable state now:

- shows the **post's public preview** (`og:image` / `og:title`, read from the logged-out page with no
  credential) through the existing signed `/api/thumb` proxy — the browser still never talks to a third-party
  host and the SSRF guard still applies. No preview on the page means no preview shown; nothing is invented;
- states, per platform, **whether a credential reaches this post at all** (`THIRD_PARTY_ACCESS`), naming what
  does work instead and why;
- **drops the locked-capability list** when a token would not unlock this post, and replaces the promise with
  "A token would make these available for your own account's posts — not for this link.";
- adds **Copy post link** and **Open the post**.

### Added
- `comments.preview_for()` — public preview only, tolerant of a refused or rate-limited page.
- `/api/comments/support` returns `preview` (with a signed `src`) and `third_party` for every unreadable post.

### Tests
**391 pass** (+6: the per-platform reachability verdict, preview extraction, non-http image rejection, a
refused page, and the signed-proxy contract). Harnesses: `ci-states` **49**, `cv` 43, `cv-mobile` 22, `ci` 22,
`ci-mobile` 15, `check` 6, `reqlayer` 5, `rendertest` 11, `dedupe` 8.

## 3.7.2 — 2026-11-30

### Fixed
- `/api/comments/analytics` dropped the failure classification: a `needs_credentials` answer arrived without
  `fix` or `title`, so the page fell back to its generic credential headline and the viewer could not tell a
  dead link from a missing token. Both fields are now passed through (regression test added).
- The X capability text still cited `GET /2/tweets/:id/replies`, the endpoint that does not exist, and which
  this release removed. It now describes the real route (conversation search, paid tier, last 7 days).

**385 tests pass.**

## 3.7.1 — 2026-11-30

### Fixed — backend defects that made comments impossible to retrieve
These were request/parse bugs, not wording. No credential could have worked around them.

- **X called an endpoint that does not exist.** The adapter used `GET /2/tweets/:id/replies`; X API v2 has no
  such endpoint. Replies are now read the documented way: fetch the post for its `conversation_id`, then
  `GET /2/tweets/search/recent?query=conversation_id:<id>`.
- **X reported the page size as the total.** The parent post's `public_metrics.reply_count` is now the
  reported total, with the retrieved count kept separate.
- **Facebook never asked for `summary=true`**, so the Graph API never returned `summary.total_count` and no
  total was shown. It is requested now.
- **X 403 bodies were unreadable** (recent search answers with `detail`/`title`, not `error.message`), so a
  missing paid tier looked like an invalid token. It is now `insufficient_permission` with the paid-tier reason.
- **Facebook's "no id" message said *video* id** for every post type; it is now `id_missing`.

### Fixed — the viewer could not tell three empty states apart
Zero records rendered as an empty list. It now says which case it is: the post has no comments (total 0), the
platform reports a total but returned none of it, or the platform returned nothing for another reason — plus
the server's own notice (for example X's 7-day recent-search window).

### Clarified — what each platform genuinely allows for third-party posts
Capability text now states the real limit instead of implying general access:

- **Facebook** — a Page token that administers the Page, or an app approved for *Page Public Content Access*.
- **Instagram** — Meta serves the comments edge only for media owned by the token's professional account;
  Business Discovery returns a count, never the thread.
- **TikTok** — the Research API is granted to approved non-profit academic researchers, not to apps.
- **X** — replies are reachable for the last 7 days on a paid tier.
- **YouTube** — still excluded.

`docs/public-comment-access.md` records the per-platform matrix, the test results and how to verify each
platform on Render.

### Tests
**383 pass** (+6 regression tests for the bugs above). Harnesses: `cv` **43**, `cv-mobile` 22, `ci` 22,
`ci-mobile` 15, `ci-states` 41, `check` 6, `reqlayer` 5, `rendertest` 11, `dedupe` 8.

## 3.7.0 — 2026-11-30

### Root cause — one shared fallback rejected valid post links
The previous release handled share links but still failed every platform for the same reason, and the reason
was in `media_ref()`: **one shared rule decided "no id found ⇒ this is a profile"**, and one shared table held
every platform's URL patterns. Any link whose id is not a plain path segment therefore fell through to
"profile", which the UI reported as *"This short link does not point to a single post"*:

| Link shape | Was seen as | Is |
| --- | --- | --- |
| `facebook.com/story.php?story_fbid=<id>&id=<page>` | profile `story.php` | page **post** |
| `facebook.com/<page>/permalink/<id>/` | profile | page **post** |
| `x.com/<user>/status/<id>/photo/1` | profile (no id matched) | **photo post** |
| `tiktok.com/@user` handle handling | profile `@user` | profile `user` (display bug) |

The same shared code also meant one platform's rules could reject another platform's link.

### Fixed — a real resolver per platform
`media_ref()` now dispatches to `_fb_resolve`, `_ig_resolve`, `_tiktok_resolve` or `_x_resolve`, each with its
own ordered pattern list, and the "is this a profile?" decision is a separate, explicit function
(`_looks_like_profile`) with a reserved-segment list instead of a side effect of "no id found".

Recognised now (all verified by `test_url_resolver.py`):

- **Facebook** — `/reel/<id>`, `/<page>/reel/<id>`, `/watch/?v=`, `/video.php?v=`, `/<page>/videos/<id>`,
  `/<page>/posts/<id>`, `/<page>/permalink/<id>`, `/permalink.php?story_fbid=`, `/story.php?story_fbid=`
  (incl. `m.facebook.com`), `/photo.php?fbid=`, `/photo/?fbid=`, `/<page>/photos/<slug>/<id>`, plus
  `/share/p|v|r/<code>`, `fb.watch`, `fb.me` (resolved by redirect). Groups and albums are detected and
  refused with their own reason.
- **Instagram** — `/p/<code>`, `/reel/<code>`, `/reels/<code>`, `/tv/<code>`, `/share/<type>/<code>`.
  Carousel is confirmed from downloader metadata, never guessed from the URL.
- **X** — `/status/<id>`, `/statuses/<id>`, `twitter.com` and `mobile.twitter.com`, and `…/status/<id>/photo|video/<n>`
  (which keeps the status id and reports `photo_post` / `video_post`), plus `t.co` (redirect).
- **TikTok** — `/@user/video/<id>`, `/@user/photo/<id>`, `vm.tiktok.com`, `vt.tiktok.com`, `tiktok.com/t/<code>`.

### Added — one error taxonomy for the whole pipeline
`comments.ERRORS` classifies every failure — invalid URL, short-link failure, expired/unavailable post,
profile link, login required, private post, unsupported post type, missing id, missing/invalid/insufficient
credentials, rate limit, API error, network failure, comments unavailable via API, no comments, unsupported
site, YouTube excluded — each with a stable `status`, a `fix` hint (`retry` / `credentials` / `url` / `none`),
a headline and a sentence. The API sends `status`, `fix`, `title` and `reason`; the page and the viewer
translate the category rather than guessing from prose. A rejected token and a token missing a scope are now
reported separately, as are expired links and missing credentials.

### Fixed — frontend error mapping
Headlines are chosen from the category, the capability "how do I connect" section appears **only** when the
fix is actually a credential, and transport failures inside the viewer say "try again" rather than pointing
at the link. 13 new bilingual strings (`assertParity()` 169).

### Evidence
- `test_url_resolver.py` — 63 tests over every shape above, cross-platform isolation, the taxonomy, and the
  API-level classification.
- **377 tests pass**; harnesses `cv` 40, `cv-mobile` 22, `ci` 22, `ci-mobile` 15, `ci-states` **41**,
  `check` 6, `reqlayer` 5, `rendertest` 11, `dedupe` 8.
- Live probe of 20 URLs against the running server: every supported post resolves to a platform, an id and a
  content type; unsupported/credential/transport states are distinct.

## 3.6.1 — 2026-11-30

### Fixed — share / short links (Instagram, TikTok, X, Facebook)
A link like `facebook.com/share/p/19iqxsw4Du/` has no post id in it: the code is opaque until the platform
redirects. MediaGrab was treating that as a generic "Facebook post" and asking for `META_ACCESS_TOKEN`, which
could never have worked, while `fb.watch`, `vm.tiktok.com` and `t.co` links were misread as *profiles*.

- **Short links are resolved before anything else is decided.** `needs_redirect()` recognises
  `facebook.com/share/*`, `fb.watch`, `fb.me`, `tiktok.com/t/*`, `vm.tiktok.com`, `vt.tiktok.com`, `t.co` and
  `instagram.com/share/*`; `resolve_short_link()` follows the platform's own `Location:` header and the
  **resolved** URL decides the platform and content type. The post id is never guessed from an opaque code.
- `/api/comments/support`, `/api/comments` and `/api/comments/analytics` all resolve first and return
  `resolved_url`, so the page and the viewer can show the post that was actually opened.
- Short links are now classified as `share` (never `profile`), so they are never offered as a profile-post link.
- An expired link reports `not_found`; a redirect to a profile, login wall or album reports `unsupported_kind`.
  Neither asks for a credential, because no credential can fix them.

### Fixed — the "Unavailable" panel contradicted itself
- The panel showed an × **Unavailable** chip next to "These are only the comments this request retrieved"
  even when zero comments existed. There are now three distinct closing lines: nothing *can* be retrieved yet
  (missing credential), nothing can be retrieved at all (unsupported type/expired link), and the partial-data
  notice that only ever appears beside actual retrieved records.
- The headline names the real situation — missing credential, invalid/expired link, or no response from the
  platform — instead of using the credential wording for every failure.
- Capability chips are shown as *pending* (lock) rather than failed (×), since an unconfigured token is not a
  failure of that post.
- Unresolved share links are labelled "Facebook share link" etc., never "Facebook post".
- Added a collapsed "How do I connect a platform?" section explaining the environment variable, the redeploy,
  and that no secret is ever entered in the browser.

### Added
- `/api/admin/overview` returns read-only `comments` provider status (configured / missing variable **names**
  only — never values), and the dashboard shows which comment provider still needs a token.

## 3.6.0 — 2026-12-01

### Comment Viewer: all eligible public post types

Content types are now detected instead of assumed, and eligibility is decided per type.

- **Detection** from the URL path (Reel / video / photo / carousel / album / page post / group post / story /
  TikTok photo / X photo-video-text post) and then refined from the post metadata the downloader already has.
  A photo URL is never reported as a Reel; a carousel is only called a carousel when the media list says so.
- **Eligibility registry** (`CONTENT_SUPPORT`): Instagram Reels, photos, videos and carousels; Facebook Reels,
  videos, photos and public page posts; TikTok videos and photo posts; X text, photo, video and media posts are
  readable with the documented credentials.
- **Refused, with a reason, before any credential check**: Facebook albums (no album-comments edge), Facebook
  group posts (members-only; reading them would bypass a group's rules) and Facebook/Instagram stories
  (ephemeral, audience-restricted). A token would not help, and the UI says so instead of asking for one.
- Every response now carries `content_type` / `content_label`; the viewer header reads e.g.
  “Comments · Instagram carousel”, and the /comments page shows the type as a chip.
- A bounded client hint (`media_type`, `entries`, `has_video`, `ext`) can refine the label only — tested not to
  alter records or counts.
- YouTube remains excluded from the type registry entirely.

Tests: 289 pytest (68 new in `test_content_types.py`), Comment Viewer 40/40, /comments 22/22, mobile/a11y
22/15, downloader suites 6/5/11/8. Live platform retrieval still unverified (no egress/accounts); see
`docs/content-types.md`.

## 3.5.1 — 2026-12-01

### Comment Viewer inside the download result panel

The result panel already showed a platform comment count ("7.1K comments"). That number never meant the
records behind it are readable, so the count now pairs with a **View comments** button that opens a viewer
showing only the comments the platform actually returned.

- **Every displayed field has a source**: username/name, text, avatar, timestamp, likes, reply count, verified
  badge and profile link. A field the platform does not send is not rendered — no zeros, no placeholders.
- **Interactions**: Load more (real cursor pagination, capped), expand replies per comment, sort by newest or
  most liked, search within the retrieved comments, copy a comment's text, and open the commenter's profile
  when the API supplied a link we can stand behind (a numeric Facebook id, an Instagram/TikTok/X handle).
- **Honest counts**: `Showing 25 of 7,100 comments` appears only when both numbers are genuinely known;
  otherwise it says how many were retrieved. "No more comments were returned" replaces "all comments".
- **Unavailable is a first-class state**: "Comments unavailable for this post", with the platform's reason, or
  the exact credential the server needs. Sample/generated comments are never shown.
- **Profile links** now list the posts whose comments the server may read, instead of failing as a broken post.
- YouTube never gets the button — the viewer only knows Facebook, Instagram, TikTok and X.

New endpoints: `POST /api/comments/replies` (one comment's replies) and `POST /api/comments/profile`
(profile → readable posts). Both rate-limited, cached, and validated the same way as the existing ones.

Tested: 212 pytest (24 new), 35 jsdom viewer checks (open → sort → search → copy → expand → paginate → close),
22 viewer mobile/a11y checks. Live platform retrieval remains unverified here (no egress, no accounts); see
`docs/comment-intelligence.md`.

## 3.5.0 — 2026-11-30

### Comment Intelligence Center (`/comments`)

A new page that analyses the comments of a public **Facebook, Instagram, TikTok or X** post. YouTube is
deliberately excluded: no extractor, no route, no nav entry, and the existing YouTube download path is
untouched.

Nothing on this page is fabricated. When a platform will not expose comments to this server, the page says
exactly what is missing instead of showing sample data:

- **Preview** — real comment records with author, avatar, time, likes, reply counter and a permalink, plus
  cursor pagination ("Load more") and a "retrieved vs platform-reported" counter.
- **Top comments** — ranked by likes, replies, or likes + 2 × replies. A metric the platform did not return is
  excluded from the ranking and stated; a platform-reported zero still ranks.
- **Sentiment** — lexicon model (`vaderSentiment` 3.3.2: negation, intensifiers, ALL-CAPS and punctuation
  emphasis) with a mixed/positive/negative/neutral split, mean compound score and example comments. Labelled
  *estimated* everywhere because it is text analysis, not a platform metric.
- **Activity** — per-day/week counts, quiet days as explicit zeros, newest/oldest retrieved, 7-day change.
- **Emoji** — codepoint-level counting: ZWJ families count once, flags once, skin tones stripped, repeats
  counted individually; share of comments and a positive/negative grouping for unambiguous emoji only.
- **Timeline** — daily/hourly/weekly buckets, peak day and hour, weekday split, and a 7/30/90-day range filter.
- **Replies** — retrieved reply *records* are kept strictly separate from the platform's reply *counters*, with
  thread expansion, replies-per-comment and reply sentiment once enough reply text exists.

Data sources: official APIs only — Facebook/Instagram Graph API (`META_ACCESS_TOKEN` /
`INSTAGRAM_ACCESS_TOKEN`, Instagram additionally needs the session cookie the downloader already supports),
TikTok Research API (`TIKTOK_CLIENT_KEY`/`TIKTOK_CLIENT_SECRET`), X API v2 (`X_BEARER_TOKEN`, paid tier).
No scraping of logged-in sessions, no anti-bot bypass, no private content. Every record carries its
provenance, and the API reports `retrieved` separately from `platform_total`.

New endpoints (rate-limited, TTL-cached, per-page deduped):

- `POST /api/comments` — one page of comments with cursor
- `GET /api/comments/analytics` — the seven-feature report
- `GET /api/comments/support` — what this link can do, answered without a network call

New env vars (all optional): `META_ACCESS_TOKEN`, `FACEBOOK_ACCESS_TOKEN`, `INSTAGRAM_ACCESS_TOKEN`,
`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `X_BEARER_TOKEN`, `COMMENTS_CACHE_TTL` (300),
`COMMENTS_MAX_RECORDS` (300), `COMMENTS_PAGE_SIZE` (25), `COMMENTS_MAX_PAGES` (4). No credential is ever
sent to the browser or written to a log.

Verification: 69 new tests (183 total pass), 22 jsdom UI checks, and the four pre-existing jsdom suites.
Not verified here: live platform retrieval — this sandbox has no egress to any platform API, so provider
tests drive recorded payloads at the provider boundary. See `docs/comment-intelligence.md`.

## 3.4.1 — 2026-11-30

**Facebook fix: every quality button failed on posts with a long caption.**

### Root cause

yt-dlp's Facebook extractor puts the whole post caption in `title`. That caption was passed straight
through to `/api/info` and then sent back verbatim as the `title` of the download request, where the
model limited it to 300 characters:

```
POST /api/download  ->  422 {"error": "Invalid title: String should have at most 300 characters"}
```

The rejection happened in request validation, *before* the handler ran the `[:200]` truncation it had
always applied — so the server refused a field it would have shortened anyway. Because the title is part
of the request body, this failed identically for 360p, 480p, 720p and 1080p: the quality selector was
never broken, the request carrying it was.

Facebook triggers it most because a caption is routinely longer than 300 characters (and contains
newlines and emoji); the same comparison over YouTube, Instagram, TikTok and X titles is unchanged, and a
before/after run of `build_single` on all five shapes produced byte-identical titles for normal-length
input.

### Fixed

- `nice_title()` now bounds the title it returns (whitespace collapsed, capped at 200 characters) instead
  of handing back whatever the extractor produced. The full caption is still available unchanged as
  `description`.
- `/api/download` normalises `title` before validating it, so a long caption is accepted and stored at the
  200 characters a job actually keeps. A title longer than 2000 characters is still rejected — the input
  bound was kept, not removed.
- Truncation never splits a character: whitespace is collapsed, cuts prefer a word boundary and a
  cut that would land inside an emoji's surrogate pair is backed off.
- The downloader UI also sends a normalised title (≤200 characters, whitespace collapsed) for every
  platform, so the request stays small and the queue card stays readable.

### Verified

- Reproduced first: a 344-character Facebook caption returned exactly the reported 422 on every quality.
- After the fix, 360p/480p/720p/1080p are all accepted, and each one **downloaded a real file** whose
  resolution matched the selection (ffprobe: 640×360, 852×480, 1280×720, 1920×1080) with matching bytes.
- `114 passed` (10 new tests: long-caption title bounding, metadata preservation, all four qualities
  accepted, over-long input normalised, input bound still enforced, surrogate-safe truncation,
  SD-only/HD-only format lists, silent-video audio list).
- Not verified here: a live `facebook.com` download — this environment has no route to Facebook, so the
  Facebook metadata is a real-shaped fixture and the transfer target is a local HTTP source. The request
  path, validation, job creation, yt-dlp format selection, file write and delivery are the real ones.

## 3.4.0 — 2026-11-30

**Elite download experience engine.** An upgrade of the existing download experience only — the URL
box, format list, quality picker, queue and file delivery all work exactly as before. Nothing was
redesigned, no feature was removed, and no new dependency was added (frontend is still plain ES modules,
backend still FastAPI + yt-dlp).

Every number below was measured on this machine with a reproducible harness (`bench.py`,
`harness/renderbench.mjs`, `harness/churn.mjs`); the raw runs are in the release report. Anything that
could **not** be measured here is labelled as unverified rather than claimed.

### Faster, and honest about it

| What | 3.1.1 | 3.4 | How it was measured |
|---|---|---|---|
| Queue render, 8 active jobs, per poll tick | 19.65 ms | 11.66 ms (**1.69×**) | jsdom, same job stream, median of 3×60 ticks |
| Queue render, 3 active jobs, per poll tick | 7.78 ms | 5.22 ms (**1.49×**) | same |
| Queue render, 1 active job, per poll tick | 2.93 ms | 2.88 ms (1.02×) | same — no regression, nothing to gain here |
| Single card redraw, per update | 0.399 ms | 0.137 ms (**2.9×**) | `harness/churn.mjs`, innerHTML vs patched nodes |
| Metadata call for a repeated URL | 1 request | **0 requests** | `harness/reqlayer.mjs` |
| Double submit of the same download | 2 jobs | **1 job** | `harness/dedupe.mjs` |
| Background requests while a job processes | 1 every 900 ms | 1 every 2000 ms (4000 ms hidden) | `harness/dedupe.mjs` |
| `/api/jobs`, `/api/info`, `/api/health`, `/app` latency | — | unchanged within noise (±0.4 ms) | `bench.py`, before/after JSON |

The last row matters: the API layer was already fast (~2–4 ms), so it was left alone instead of being
"optimised" into something slower. Real network throughput, real FFmpeg merge time and real end-to-end
download latency could **not** be measured in this environment (no route to the media platforms) and are
therefore not claimed.

### Frontend

- **Requests can be cancelled.** A new submit aborts the in-flight `/api/info` with an `AbortController`
  (surviving the bot-guard retry path), so a superseded extraction no longer keeps holding a server
  worker — or a mobile radio — awake.
- **Single-flight + cache for metadata.** Two identical requests in flight become one; a URL answered in
  the last 5 minutes renders instantly from cache with zero network calls. An explicit *Retry* always
  bypasses the cache so a user can never be stuck with a stale failure.
- **No more duplicate downloads.** `submitJob` dedupes on the request body while the POST is in flight,
  closing the hole where the row button, a double click and a playlist re-run could start two jobs for
  one file.
- **The queue card is patched, not rebuilt.** `renderQueueItem` now writes only the text, width and class
  that changed. Previously it replaced the whole subtree on every tick, which destroyed the thumbnail
  node, restarted every animation and made the CSS width transition impossible (the old node was gone
  before it could animate).
- **One paint per frame.** Progress updates are collected and flushed in a single
  `requestAnimationFrame`, so a burst of poll results costs one layout pass, not one per job.
- **Adaptive polling.** 900 ms while bytes are actually moving, 2 s while a job is queued/processing
  (where progress genuinely does not change), 4 s on a hidden tab, and a 4× back-off after a failed
  tick instead of hammering a struggling server.
- **Smoother progress.** The bar eases toward its new value (`cubic-bezier`), the sweep only animates
  while indeterminate, and a finished card settles once. All of it is disabled under
  `prefers-reduced-motion`.
- Platform recognition on input is coalesced to one paint per frame instead of one per keystroke.

### Backend

- **Bounded metadata extraction** (`MAX_CONCURRENT_EXTRACT`, default = download slots, 3): a burst of
  pasted links can no longer open more upstream connections than the instance can back. Waiting callers
  are served FIFO and a slot is always released — including on extractor errors — so the gate cannot
  deadlock. Measured: 20 extracts at limit 3 finish in 0.14 s (ideal 0.13 s), peak concurrency 3.
  Downloads are **not** routed through this gate — they stay bounded by the job executor — which is why a
  paste burst cannot delay a transfer that has already started.
- **Resumable downloads:** `.part` files are kept and `continuedl` is explicit, so an interrupted
  transfer resumes instead of restarting.
- 1 MB read buffer, fragment parallelism tied to the download slot count (still ≤ 4, chosen for Render's
  CPU where merging — not the network — is the bottleneck), and no rate limiting on legitimate traffic.

### Not changed, on purpose

- **File delivery** already streams with `Range`/`206`, `content-length`, `ETag`/`Last-Modified` and a
  6.4 ms `HEAD`; rewriting it would have been risk without upside.
- **Pause/resume/cancel/retry** were already real backend operations — no new UI pretends otherwise.
- No new progress, speed or ETA value is invented anywhere: when the backend has no exact number the
  indeterminate bar is still shown, exactly as before.

### Verified

`104 passed` (4 new tests), jsdom suites `check`/`reqlayer`/`rendertest`/`dedupe` all green, asset
resolver 19 templates clean. Live downloads on YouTube/Facebook/Instagram/TikTok/X and real-browser
pixel verification remain **unverified in this environment** — see the release notes.

## 3.1.1 — 2026-11-30

Audit-driven release. Every item below was reproduced against a running instance before it was fixed,
and each fix is pinned by a test in `test_regressions.py`.

### Fixed

- **`HEAD` answered `405 Method Not Allowed` on every page and API route.** Starlette only adds `HEAD`
  to bare `Route` objects, so every `@app.get(...)` endpoint rejected it — and the `405` carried a JSON
  *body*, which is itself invalid in a `HEAD` response. `HEAD` now runs through the `GET` path with the
  payload stripped, so uptime monitors (`render.yaml → healthCheckPath`), link checkers, proxies and
  CDNs see a correct `200` with `Content-Type`/`Content-Length` and zero bytes. Affects `<a download>`
  pre-flight in Safari and any monitoring built on `HEAD`.
- **Landing page (`/`) had no navigation below 900 px.** `style.css` hides `.nav-links` at
  `max-width: 900px` and only the *app shell* had a hamburger, so phones and tablets lost Downloader,
  Tools, Platforms, How-to-use and FAQ on the marketing page. Added a real mobile menu (button, sheet,
  outside-click/Escape dismissal, `aria-expanded`, reduced-motion aware).
- **`/tools?tool=…` deep links were ignored.** Tab routing preferred the `#hash` fallback, so a link to
  a specific tool always landed on the Audio tab. The query now wins, the hash still works, and
  `/tools#image` deep links are unaffected.
- **Platform deep links did nothing.** `/platforms#instagram` did not scroll or highlight anything.
  Platform cards are now scroll/highlight targets (and reduced-motion safe).
- **Raw extractor text could reach users.** Errors such as `[generic] 'x' is not a valid URL` were
  shown verbatim. They now map to a friendly `invalid_url` message.
- **Unhandled exceptions produced an unexplained `500`.** A catch-all handler now logs to the monitor
  (and therefore to Render's log stream) and returns the standard JSON error shape.

### Changed

- **Sidebar navigation rebuilt into the five requested groups** — Home, Tools, Platforms, Library,
  More — on both desktop and mobile, with an animated active indicator. Every entry points at a route
  that exists and is covered by `test_every_menu_destination_exists`. "Download History" opens the
  history drawer, "Dashboard"/"MediaVault" scroll to the live dashboard, per-platform entries deep-link
  into the platforms page. New `/dashboard` route redirects to the dashboard section.
- **Removed the fake "Go Premium / Upgrade Now" card.** It promised features and limits that do not
  exist and merely linked to `/contact`. The same slot now hosts the working PWA install action, which
  already had a correct fallback for browsers without an install prompt.
- **Production error visibility.** The in-memory error log was only readable through `/admin`, which is
  disabled unless `ADMIN_TOKEN` is set. Failures are now mirrored to stderr as well.
- Version bumped to `3.1.1` (it was still reporting `3.0.0`).

### Added

- `test_regressions.py` — 25 tests pinning the fixes above (HEAD across 15 routes, navigation groups and
  destinations, deep links, error humanisation, image probing, version).
- `.github/workflows/ci.yml` — the CI workflow referenced by the 2.0.0 notes but missing from the repo.

### Verified

- 100 tests pass (`pytest`), including the 75 pre-existing ones.
- All 22 menu destinations return `200`.
- Media Tools end-to-end with real FFmpeg: upload → probe → convert to MP3/M4A/WAV/FLAC/Opus → download,
  with correct MIME types, RFC 5987 filenames and bitrate (`mp3,320000`).
- Range requests (`206`), `inline` disposition, job cancel/retry/delete and rate limiting (`429` with
  `Retry-After`) behave correctly.
- SSRF guards reject loopback, link-local, `file://` and forged thumbnail signatures; oversized JSON
  bodies get `413`.
- Every page and every JS module loads with no console or module errors.

### Known limitations (unchanged by this release)

- YouTube, Facebook, Instagram, TikTok and X could **not** be exercised end-to-end: this environment has
  no route to those hosts. Their code paths are covered by unit tests and the existing error-mapping
  suite, but live downloads were not re-verified here.

## 2.0.0 — 2026-11-11

### Fixed (root causes found on the live site)
- **YouTube "Failed to extract any player response" / missing 4K.** Every player client failed with the configured
  cookies, and the fallback logic only reacted to "not a bot" messages — so no other client and no cookie-less
  attempt was ever tried, and the raw yt-dlp message was shown to users. Now: player-response, IP-block, 429/403 and
  "format not available" errors retry the fallback clients, then retry **without cookies**; when YouTube withholds
  formats (PO-token/SABR warnings) one extra attempt is made and the result with the highest genuine resolution wins.
  Friendly `yt_blocked` message; per-client diagnostics go to the admin error log; stale cookies are flagged.
- **Photo posts failed** ("No downloadable video was found"): yt-dlp only returns the video parts of Instagram posts,
  doesn't support TikTok `/photo/` URLs at all, and has no Facebook/X photo support. New photo engine (below).
- **Silent quality downgrade risk:** if the source can't deliver the requested resolution at download time, the job
  now fails *before* downloading with a clear `quality_unavailable` message instead of producing a lower quality.
- **Incomplete/broken files could be reported as finished:** every output is now verified with ffprobe (video and
  audio tracks present, duration complete, real resolution recorded).
- Disk-space check, automatic retry on network errors, FFmpeg/post-processing errors humanised, partial files kept for
  pause/resume and removed on cancel/failure, uploads cleaned up automatically.

### Added
- **Media detection engine** (`app/detect.py`): video, audio, photo, carousel, album, playlist, mixed.
- **Photo engine** (`app/gallery.py`): Instagram photos/carousels (incl. mixed), TikTok photo mode (images + sound),
  X photos in original quality (+ mixed posts), Facebook public post & album photos (gallery-dl when cookies exist),
  generic og:image fallback; original bytes, meaningful file names, ZIP for multiple items, resized previews.
- **Download manager:** pause / resume / retry / cancel endpoints, speed, ETA, size, verified output details,
  bulk actions, parallel-download setting, recent downloads + history.
- **Media Tools** page: audio extractor (link or upload), in-browser image converter (JPG/PNG/WebP + ZIP), thumbnail
  & frame grabber, image downloader, metadata viewer (formats table, EXIF, ffprobe analysis).
- **UI/UX:** redesigned app shell with themes (Light/Dark/AMOLED/Gray/System), accent colours, backgrounds (incl. own
  image), reduced motion, clipboard detection (with permission), keyboard shortcuts, favourite platforms, mobile menu,
  self-hosted fonts, PWA v2 (offline shell, shortcuts, update prompt).
- **Security:** CSP without inline scripts, HSTS, frame protection, COOP, request-size limits, optional HTTPS
  redirect, SSRF checks for media CDNs, gzip for text responses, safer caching for ES modules.
- **SEO:** server-rendered About, Platforms, How to use, FAQ, Contact, Privacy, Terms, DMCA and API docs pages in
  English & Bangla; canonical/hreflang, Open Graph image, JSON-LD, sitemap.xml, robots.txt.
- **Admin dashboard** (`/admin`, `ADMIN_TOKEN`): health, resources, success rates, queue, platforms, rate limits,
  cookies, error log with diagnostics.
- 22 new tests (75 total).

### Changed files
**Added:** `app/admin.py`, `app/detect.py`, `app/gallery.py`, `app/monitor.py`, `app/pages.py`, `app/security.py`,
`app/tools.py`, `templates/` (base, nav, footer, macros, index, tools, admin, 404, offline, `pages/` ×9),
`static/js/{core,boot,page,tools,admin,zip,exif,i18n-v2}.js`, `static/fonts/` (3 × woff2), `static/icons/og-image.png`,
`scripts/make_og_image.py`, `tests/{test_gallery,test_v2_core,test_v2_web}.py`, `docs/screenshots/{gallery,video-8k,tools,admin}.png`,
`CHANGELOG.md`.

**Modified:** `app/{config,jobs,main,media,ratelimit,utils,ytdl}.py`, `static/js/{app,icons}.js`, `static/css/style.css`,
`static/sw.js`, `static/manifest.webmanifest`, `requirements.txt` (+ jinja2, pillow, gallery-dl), `Dockerfile`,
`render.yaml`, `docker-compose.yml`, `.env.example`, `run.sh`, `cookies/README.md`, `README.md`,
`.github/workflows/ci.yml`, `docs/screenshots/{home,downloads,mobile-bn}.png`.

**Removed:** `static/index.html` (replaced by `templates/index.html`), `docs/screenshots/result.png`.

### New environment variables
`ADMIN_TOKEN`, `PUBLIC_BASE_URL`, `CONTACT_EMAIL`, `MAX_GALLERY_ITEMS`, `MAX_UPLOAD_MB`, `MIN_FREE_DISK_MB`,
`AUTO_RETRIES`, `RATE_LIMIT_TOOLS`, `SECRET_FILES_DIR`, `FORCE_HTTPS`, `ALLOW_FRAMING`, `MAX_JSON_BODY_KB`
(see README → Configuration).

## 1.0.0
Initial release: YouTube, Facebook, Instagram, X and TikTok video/audio downloads, playlists, batch, trim,
SponsorBlock, subtitles, PWA, English & Bangla.
