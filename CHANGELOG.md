# Changelog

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
