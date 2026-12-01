# Comment Intelligence — implementation plan & platform support

Status: 3.5.0. This document is the audit + plan the feature was built from, and it is the place where the
honest limits live. Read the support matrix before trusting any number the UI shows.

## 1. Audit of the existing project (what was there before this feature)

| Area | Finding |
| --- | --- |
| Comment functionality | **None.** The only comment-related code was `comment_count` shown as a stat on the download page (`media.py`, `app.js`) — no extraction, no storage, no UI. |
| Extraction | `ytdl.py` (yt-dlp wrapper, player-client fallbacks, private cookie copies) + `gallery.py` (photo engine: Instagram GraphQL, Facebook HTML, X syndication API, TikTok). |
| Routes | `pages.py` (server-rendered Jinja pages), `main.py` (API), plus `tools/account/admin/botguard` routers. |
| Caching | `InfoCache` (TTL dict) used for media metadata. |
| Design system | Premium glass shell: `style.css` tokens + `.card`, `.chip-btn`, `.q-*`, `.progress`; nav groups in `_nav.html`. |
| Tests | `test_regressions.py` (114 tests) + `harness/*.mjs` jsdom suites + `bench.py`. |

So all seven requested features were missing and had to be built.

## 2. What each platform can actually provide

Comments are not equal per platform. This is the matrix the code enforces — it is data, not a promise:
`comments.py` returns `unsupported` with a reason for anything not listed here, and the UI never offers a
feature the matrix marks unavailable.

| | Facebook | Instagram | TikTok | X |
| --- | --- | --- | --- | --- |
| Public comment text | ✅ public post/page video, **with access token + page cookies** | ✅ public post, **with cookies**; else honest empty state | ✅ via official Research API only (approval + credentials) | ❌ requires authenticated API (paid tier) |
| Commenter name / handle | ✅ | ✅ | ✅ (Research API) | — |
| Avatar | ✅ | ✅ | ✅ | — |
| Timestamp | ✅ (second precision) | ✅ | ✅ | — |
| Like count | ✅ `like_count` | ✅ (when exposed) | ✅ | — |
| **Reply count** | ✅ (non-zero → replies exist) | ✅ | ✅ | — |
| Verified badge | ⚠️ only if the API returns it | ⚠️ only if returned | ⚠️ only if returned | — |
| Comment permalink | ✅ | ✅ | ✅ | — |
| Pagination / Load more | ✅ cursor (`after`) | ✅ cursor (`after`) | ✅ cursor | — |
| Reply records | ✅ **only with `facebook:comments` permission** | ⚠️ top-level comments only | ✅ | ❌ |
| Sentiment / emoji / timeline | derived from whatever text was retrieved — never invented | same | same | n/a |

**X is available when a bearer token is configured** (`X_BEARER_TOKEN`): `GET /2/tweets/:id/replies` is the
official endpoint, but it is part of the paid API tier, so without a token the engine reports
`unsupported: API credentials not configured` instead of scraping the web page. Scraping x.com's internal
GraphQL is an access-control bypass and is not implemented.

**YouTube is deliberately absent** from this feature: no extractor branch, no route, no page, no nav entry.
The downloader's existing YouTube behaviour is untouched.

## 3. Why "real data" means "credentialed data" here

Facebook and Instagram comment APIs require an access token (and Instagram additionally needs the account's
cookies, which this project already supports for downloads via `COOKIES_DIR`). Public scraping is not a
legitimate substitute: it bypasses access controls, is rate-limited/blocked, and would break privacy rules.
So:

- No token / no cookies → the engine returns **`unsupported`** with the exact configuration needed, and the
  UI shows that explanation. It never shows sample comments, guessed numbers or placeholder analytics.
- With credentials → live retrieval through the official endpoints, paginated, cached, and every field
  carries its own provenance so the UI can label exactly what came from the platform.

## 4. Feature implementation map

All seven requested features share one retrieval + analysis pipeline. Nothing is computed unless the
underlying records exist.

| # | Feature | How it is produced |
| --- | --- | --- |
| 1 | Comment preview | Paginated records from the provider, each field marked `platform` (real) or absent. |
| 2 | Top comments | Ranked by the metric the platform actually exposes (likes / replies / likes+2×replies). The metric and the record count are stated next to the ranking; ties are broken by time. |
| 3 | Sentiment | Lexicon engine (`vaderSentiment`) over the real comment text + a negation-aware emoji prior. Reported as **estimated**, with the record count analysed, per-class counts and representative examples. No text → `insufficient_data`, not zeros. |
| 4 | Comment activity | Counts per day/week/hour from real timestamps, plus "newest/oldest retrieved" and reply counts. Always labelled "of N retrieved", never "N total". |
| 5 | Emoji analytics | Codepoint-level counting of the real text (skin-tone/ZWJ safe), with share of comments and a positive/negative grouping of the top emoji. |
| 6 | Timeline | Day / week / hour buckets from real timestamps, peak bucket, and a date-range filter that filters the retrieved records. If no record has a timestamp → explicit "timeline unavailable" state. |
| 7 | Reply analysis | Uses reply *records* when the provider returns them; otherwise splits `reply_count` (platform metric) from retrieved replies and says which one is being shown. Reply sentiment only when enough reply text exists. |

## 5. API surface

```
POST /api/comments            {url, cursor?, limit?}        -> posts/comments page + support report
GET  /api/comments/analytics?url=…&days=…                    -> full 7-feature analysis (cached)
GET  /api/comments/support?url=…                             -> matrix for that exact URL, no network call
```

Every response carries `source` per record and, at the top level, `retrieved` / `platform_total` /
`coverage` so "retrieved" can never be mistaken for "all".

## 6. Deployment

Requires (all optional — absent credentials produce honest `unsupported` states, never fake data):

| Variable | Purpose |
| --- | --- |
| `META_ACCESS_TOKEN` | Facebook Page/Graph API token with `pages_read_engagement` + `facebook:comments` |
| `FACEBOOK_ACCESS_TOKEN` | alternative name for the same token, used only for Facebook |
| `INSTAGRAM_ACCESS_TOKEN` | Instagram Graph token (falls back to `META_ACCESS_TOKEN`) |
| `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` | TikTok Research API credentials |
| `X_BEARER_TOKEN` | X API v2 bearer token (paid tier) |
| `COMMENTS_CACHE_TTL` | seconds to cache a retrieval (default 300) |
| `COMMENTS_MAX_RECORDS` | hard cap per retrieval (default 300) |
| `COOKIES_DIR` | already used by the downloader; Instagram comment retrieval reuses it |

No credential is ever sent to the browser, logged, or embedded in a response — the API reports only
configured/not configured.
