# Comment Intelligence Center — final report (MediaGrab 3.5.0)

## 1. Features implemented

All seven requested features are live at **`/comments`** and share one retrieval + analysis pipeline. Nothing
is computed unless the underlying records exist.

| # | Feature | What it does | Data provenance shown in the UI |
|---|---------|--------------|--------------------------------|
| 1 | **Comment Preview** | Real comment cards (author, avatar, verified badge when the platform returns one, timestamp, likes, reply counter, permalink), 10 per page with **Load more** over the retrieved records | `Platform data` / `Public retrieval` badge |
| 2 | **Top Comments** | Ranked by **likes**, **replies** or **engagement (likes + 2 × replies)**. The metric, its formula, and `N of M retrieved` are printed next to the ranking. A platform-reported `0` ranks; a missing value is excluded and named | `Platform data`, or `Unavailable` + reason |
| 3 | **Comment Sentiment** | `vaderSentiment` 3.3.2 (lexicon + negation/intensifier/CAPS/punctuation rules), positive / negative / neutral / **mixed** split, mean compound score, dominant label, representative comments per class, published thresholds | `Estimated analysis` |
| 4 | **Comment Activity** | Per-day and per-week counts with quiet days as explicit zeros, first/latest retrieved comment, span in days, last-7-days vs previous-7-days change (or `—` when there is no previous window) | `Platform data` (timestamps) |
| 5 | **Emoji Analytics** | Codepoint-accurate counting: ZWJ families count once, flags once, skin tones stripped, repeats counted individually; occurrences, unique emoji, share of comments, average per emoji-comment, top-12 grid, positive/negative/neutral grouping for unambiguous emoji only | `Estimated analysis` |
| 6 | **Comment Timeline** | Daily, hourly and weekday buckets, peak day + peak hour, 7 / 30 / 90-day range filter, explicit "timeline cannot be generated" state when no timestamps exist | `Platform data`, or `Unavailable` + reason |
| 7 | **Reply Analysis** | **Retrieved reply records** kept strictly apart from the platform's **reply counters**, thread expansion (`<details>`), most-replied comments, replies-per-comment (or `—`), reply sentiment once ≥ 3 reply texts exist | `Platform data` / `Unavailable` |

Cross-cutting: request cancellation (a superseded search never overwrites a newer one), TTL response cache,
single-flight de-duplication, record cap, skeletons with staged status text, empty/error/rate-limit states,
refresh, `?url=` deep link, bilingual EN/BN copy with a parity assertion, and reduced-motion support.

## 2. Features that already existed and were reused

Nothing comment-related existed before this work — the audit found only `comment_count` displayed as a stat on
the download page. What *was* reused:

| Reused | Where |
| --- | --- |
| Design system (tokens, `.card`, `.chip-btn`, `.btn`, `--surface-*`, `--grad-h`, `--ok/--err/--warn`) | `style.css` — the new block only lays out analytics |
| App shell, nav, i18n chrome, SEO/JSON-LD plumbing | `base.html`, `_nav.html`, `pages.py` (`render()`, `PAGES`) |
| Rate limiter (`limiter.enforce`, 429 + `Retry-After`) | `ratelimit.py` |
| URL validation / SSRF guard (`validate_public_url`) | `utils.py` → reused for every comment request |
| Platform detection and URL helpers | `utils.detect_platform` |
| Cookie store for Instagram (`COOKIES_DIR`, `ytdl._cookie_source`) | reused as-is, no new credential mechanism |
| X syndication precedent | `gallery.twitter_media` (recorded in the provider notes) |
| jsdom harness pattern, test fixtures | `.dev/harness/*`, `test_regressions.py` conventions |

## 3. Platform-wise real-data support matrix

Legend: ✅ supported through an official API · ⚠️ partial (see note) · ❌ not available.

| Capability | Facebook | Instagram | TikTok | X |
|---|---|---|---|---|
| Comment text | ✅ Graph API | ✅ Graph API (⚠️ public posts also need the session cookie) | ✅ Research API | ✅ API v2 `/replies` |
| Author name / handle | ✅ | ✅ | ✅ | ✅ |
| Avatar | ✅ | ✅ | ❌ not returned | ✅ |
| Timestamp | ✅ | ✅ | ✅ (epoch) | ✅ |
| Like count | ✅ `like_count` | ✅ `like_count` | ✅ `like_count` | ✅ `like_count` |
| Reply **count** | ✅ | ⚠️ only inside the Graph payload | ✅ | ✅ |
| Reply **records** | ✅ with `facebook:comments` | ⚠️ nested replies only on Graph | ✅ `parent_comment_id` | ✅ |
| Verified badge | ⚠️ only if the API returns it (Facebook does not) | ⚠️ public endpoint only | ❌ | ✅ |
| Comment permalink | ✅ | ✅ | ❌ | ✅ |
| Cursor pagination | ✅ `after` | ✅ `after` | ✅ `cursor` | ✅ `next_token` |
| Platform-reported total | ✅ `summary.total_count` | ❌ | ❌ | ⚠️ `result_count` per page |
| Sentiment / emoji / timeline | ✅ derived from retrieved text | ✅ | ✅ | ✅ |
| **No credentials configured** | `needs_credentials` → `META_ACCESS_TOKEN` | `needs_credentials` → `INSTAGRAM_ACCESS_TOKEN` + cookie | `needs_credentials` → `TIKTOK_CLIENT_KEY/SECRET` | `needs_credentials` → `X_BEARER_TOKEN` |

## 4. API / data source per platform

| Platform | Endpoint | Auth | Notes |
|---|---|---|---|
| Facebook | `GET https://graph.facebook.com/v21.0/{video-id}/comments` | Page/user access token (`META_ACCESS_TOKEN` or `FACEBOOK_ACCESS_TOKEN`), scopes `pages_read_engagement` + `facebook:comments` | `fields=id,message,created_time,like_count,comment_count,from,permalink_url,parent`, `order=reverse_chronological`, `limit` ≤ 100 |
| Instagram | `GET https://graph.facebook.com/v21.0/{ig-media-id}/comments` | `INSTAGRAM_ACCESS_TOKEN` (professional account) + the account's `sessionid` cookie from `COOKIES_DIR` | nested `replies{…}` expanded into reply records; fallback to the public web comments endpoint **only** when a session already exists (marked `retrieved_public`) |
| TikTok | `POST https://open.tiktokapis.com/v2/oauth/token/` then `POST …/v2/research/video/comment/list/` | `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` (approved Research API app) | client-credentials token cached until 60 s before expiry |
| X | `GET https://api.twitter.com/2/tweets/{id}/replies` | `X_BEARER_TOKEN` (paid tier) | `expansions=author_id`, `public_metrics` → likes/replies |
| All | `GET /api/comments/support`, `POST /api/comments`, `GET /api/comments/analytics` | none (rate-limited per IP) | TTL cache + single-flight + record cap |

Not implemented, deliberately: scraping logged-in web sessions, defeating anti-bot checks, reading private
accounts, or any endpoint the platform does not publish.

## 5. Features unavailable due to platform restrictions

* **X without a paid API token** — replies are not public; the panel explains the paid API requirement instead
  of scraping. (X's public syndication endpoint still gives the reply *count* only.)
* **TikTok without a Research API app** — no public comment read path exists.
* **Instagram without a professional token and a session cookie** — the endpoint returns an empty set for
  public posts, which would look like "no comments"; the provider explicitly reports the missing pieces
  instead.
* **verified badge** for Facebook commenters, **avatars** for TikTok, and comment **permalinks** for TikTok —
  not returned by those APIs, so the fields stay absent (never invented).
* **Full comment coverage** — every response reports `retrieved` separately from `platform_total`, plus a
  `notice` that the platform may hold more. "All comments" is never claimed.
* **YouTube** — out of scope by instruction: excluded at the provider table, in the page copy, and untouched in
  the downloader.

## 6. Files created / modified

**New**

| File | Purpose |
|---|---|
| `comments.py` | Provider layer: capability matrix, URL→id parsing, Graph/TikTok/X clients, error mapping, TTL cache, single-flight, pagination |
| `comment_analytics.py` | Pure analysis: sentiment, emoji, activity, timeline, top comments, replies, `build_report` |
| `comments.html` | Page template (extends `base.html`, bilingual, JSON-LD) |
| `comments.js` | Page controller: seven panels, tabs, pagination, charts, states, provenance labels |
| `comments-i18n.js` | EN/BN strings + `assertParity()` |
| `test_comments.py` | 74 tests |
| `docs/comment-intelligence.md` | Audit, plan, platform matrix, why credentialed data is the only honest source |
| `docs/comment-intelligence-report.md` | This report |
| `.dev/harness/ci.mjs` | jsdom UI suite (22 checks) |
| `.dev/harness/ci-mobile.mjs` | Mobile/a11y suite (15 checks) |

**Modified** (append-only where possible)

| File | Change |
|---|---|
| `main.py` | `CommentsRequest` model + 3 endpoints, imports |
| `pages.py` | `"comments"` entry in `PAGES` (EN + BN meta), `/comments` route, `comments` chrome key |
| `_nav.html` | one entry in the **existing** Tools group |
| `style.css` | +182 lines of `.ci-*` layout appended at the end |
| `config.py` | `VERSION = "3.5.0"`, `comments_cache_ttl`, `comments_max_records`, `comments_page_size`, `comments_max_pages` |
| `requirements.txt` | `vaderSentiment>=3.3.2` |
| `unflatten.py` | manifest entries for the 5 new files |
| `render.yaml` | new optional env vars |
| `CHANGELOG.md` | 3.5.0 entry |

## 7. Database / schema changes

**None.** Comment data is not persisted: retrieval is cached in memory (TTL, bounded to 120 entries), and
nothing is written to disk or to any store. No migration is required, and no user data is retained.

## 8. Tests executed and results

| Suite | Result |
|---|---|
| `pytest` (whole suite, clean unflattened checkout) | **188 passed** — 114 pre-existing (no regression) + 74 new |
| `test_comments.py` | 74 passed: URL→id parsing, per-platform credential states, YouTube exclusion, recorded-payload normalisation for FB/IG/TikTok/X, pagination + dedupe + record cap, cursor sending, cache hit/refresh, 401/403/429/404/400/500 → honest states, network failure ≠ "no comments", sentiment labels (positive/negative/mixed/empty), emoji edge cases (ZWJ, flags, skin tones, keycaps, repeats), timeline buckets + gap days + range filter + epoch/ISO parsing, top-comment ranking rules, reply counters vs records, report purity, API rate limit, bilingual render, secret-leak check, single-flight (6 concurrent → 1 platform call), 300-comment analysis under 1 s |
| `.dev/harness/ci.mjs` | **22/22 checks** — all seven panels render real values, tab switching and metric switching make no extra network call, Load more paginates locally, status shows retrieved vs platform total |
| `.dev/harness/ci-mobile.mjs` | **15/15 checks** — 640 px breakpoint, 2-column KPIs, full-width CTA, stacked blocks, scrollable tabs, reduced motion, viewport meta, no fixed 3-digit widths, ARIA live region |
| `check.mjs` / `reqlayer.mjs` / `rendertest.mjs` / `dedupe.mjs` | 6 / 5 / 11 / 8 checks — all passing (no regression in the downloader UI) |
| Clean-checkout deploy simulation (`git archive` + `unflatten.py`) | `188 passed`, all 4 new routes resolve, `VERSION 3.5.0` |
| Live smoke on the preview server | `/api/health` → `ok 3.5.0`; 17 pages GET+HEAD 200; new assets 200; nav entry on `/app`, `/tools`, `/comments`; sitemap includes `/comments` |

**Not verified here, and why:** this sandbox has **no egress** to `graph.facebook.com`, `open.tiktokapis.com`,
`api.twitter.com` or `cdn.syndication.twimg.com`, and holds no platform accounts or tokens. So live retrieval
against real posts could not be exercised. Provider tests therefore drive **recorded/mocked payloads at the
provider boundary** — the exact code path that runs in production — and the credential-state tests run against
the real, unmocked code. No test claims a live platform round-trip.

## 9. Required environment variables

All optional. Unset → honest `needs_credentials` states, never fabricated data.

| Variable | Default | Purpose |
|---|---|---|
| `META_ACCESS_TOKEN` | — | Facebook + Instagram Graph API token (`pages_read_engagement`, `facebook:comments`) |
| `FACEBOOK_ACCESS_TOKEN` | — | Alternative name, Facebook only |
| `INSTAGRAM_ACCESS_TOKEN` | falls back to `META_ACCESS_TOKEN` | Instagram professional-account token |
| `COOKIES_DIR` / `instagram.txt` | existing setting | Instagram session cookie (already used by the downloader) |
| `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` | — | TikTok Research API app |
| `X_BEARER_TOKEN` | — | X API v2 bearer token (paid tier) |
| `COMMENTS_CACHE_TTL` | `300` | Seconds a retrieved page is reused |
| `COMMENTS_MAX_RECORDS` | `300` | Hard cap per analysis |
| `COMMENTS_PAGE_SIZE` | `25` | Records requested per platform page |
| `COMMENTS_MAX_PAGES` | `4` | Pages fetched per analysis |

Secrets are read from the environment at call time, never returned to the browser, never logged. A test asserts
the token does not appear in any API response.

## 10. Render deployment instructions

1. **Blueprint (recommended):** Push this branch, then Render → **New → Blueprint** → pick the repo.
   `render.yaml` now declares every new variable with `sync: false`, so Render prompts for values instead of
   committing them.
2. **Manual service:** Runtime **Docker** (repo `Dockerfile`), health check `/api/health`, and set
   `FORCE_HTTPS=true`, `PUBLIC_BASE_URL=https://<your-service>.onrender.com`.
3. **Credentials (optional, per platform you want):**
   * Facebook: `META_ACCESS_TOKEN` (Page token with `pages_read_engagement` + `facebook:comments`).
   * Instagram: `INSTAGRAM_ACCESS_TOKEN` **and** a Secret File `instagram.txt` (Dashboard → Environment →
     Secret Files; mounted at `/etc/secrets` and picked up through `SECRET_FILES_DIR`/`COOKIES_DIR`).
   * TikTok: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` from an approved Research API app.
   * X: `X_BEARER_TOKEN` from a paid API tier.
4. **Deploy**, then verify:
   * `GET /api/health` → `"version":"3.5.0"`.
   * `GET /api/comments/support?url=<a post link>` → `status: ok` when the platform is configured,
     `needs_credentials` with the exact variable name otherwise.
   * Open `/comments`, paste a post link from a configured platform, and check the "retrieved vs
     platform-reported" line before trusting any percentage.
5. **Memory/time:** comment retrieval adds no worker processes and no persistent storage; on the free plan the
   record cap (300) plus the TTL cache keeps a single analysis well under a second of CPU (measured: 300
   comments analysed in < 1 s).
6. **Rollback:** the feature is additive — reverting the merge removes only `/comments`, its three endpoints
   and its nav entry; no schema or data migration is involved.
