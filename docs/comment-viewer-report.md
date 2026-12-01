# Comment Viewer — implementation report (MediaGrab 3.5.1)

The result panel already printed a platform comment count ("7.1K comments"). That number says nothing about
whether the *records* behind it are readable, so the count is now paired with a **View comments** button that
opens a viewer containing only comments a platform actually returned.

## 1. Which platforms support actual comment retrieval

Retrieval is by **official API only** — no scraper, no logged-in session replay, no CAPTCHA/anti-bot bypass.

| Platform | Retrieval path | Works when | Live-verified here? |
|---|---|---|---|
| **Facebook** | Graph API `GET /{video-id}/comments` (+ `/{comment-id}/comments` for reply expansion, `/{page}/posts` for profile links) | `META_ACCESS_TOKEN` / `FACEBOOK_ACCESS_TOKEN` with `pages_read_engagement` + `facebook:comments` | ❌ no egress in this environment |
| **Instagram** | Graph API `GET /{media-id}/comments` + `/{comment-id}/replies`; public posts additionally need the session cookie the downloader already supports | `INSTAGRAM_ACCESS_TOKEN` (+ `COOKIES_DIR/instagram.txt` for public posts) | ❌ no egress |
| **TikTok** | Research API `POST /v2/research/video/comment/list/` | `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` from an approved developer app | ❌ no egress |
| **X (Twitter)** | API v2 `GET /2/tweets/{id}/replies` | `X_BEARER_TOKEN` (paid API tier) | ❌ no egress |
| **YouTube** | — | — | **Excluded by design**: no button, no endpoint, downloader untouched |

**On "verified":** retrieval is verified end-to-end against recorded platform payloads at the provider
boundary — the same code path production runs — for all four platforms, including pagination, errors and
credential states. A genuinely live round-trip against facebook.com / instagram.com / tiktok.com / x.com could
not be performed here: this sandbox has no network egress to those hosts and holds no accounts or tokens. That
is a limitation of this environment, not of the implementation; the first deployment with credentials should
re-check the "retrieved vs platform total" line on a real post.

## 2. Which data fields are available per platform

| Field shown in the viewer | Facebook | Instagram | TikTok | X |
|---|---|---|---|---|
| Username / name | ✅ | ✅ | ✅ `display_name` / `username` | ✅ |
| Comment text | ✅ | ✅ | ✅ | ✅ |
| Profile picture | ✅ | ✅ | ❌ not returned | ✅ |
| Timestamp | ✅ | ✅ | ✅ epoch → UTC | ✅ |
| Likes | ✅ `like_count` | ✅ `like_count` | ✅ `like_count` | ✅ `like_count` |
| Reply count | ✅ `comment_count` | ✅ (Graph payload) | ✅ `reply_count` | ✅ `reply_count` |
| Verified badge | ❌ never sent by the API for commenters | ⚠️ public endpoint only | ❌ | ✅ |
| Profile link | ✅ numeric id → `facebook.com/{id}` | ✅ `instagram.com/{handle}/` | ✅ `tiktok.com/@{handle}` | ✅ `x.com/{handle}` |
| Comment permalink | ✅ | ✅ | ❌ | ✅ |
| Expand replies (records) | ✅ | ✅ (Graph) | ❌ count only | ❌ flat list |

Anything not returned by the platform is **omitted**, never rendered as `0`, "unknown user", or a
placeholder avatar.

## 3. Platform restrictions (and what the UI says)

| Situation | What the viewer shows |
|---|---|
| No credentials for the platform | “Comments unavailable for this post” + the exact variable(s) the server needs |
| X without a paid token | explains that replies require X's paid API tier (no scraping) |
| TikTok without a Research app | explains that the Research API is required |
| Instagram public post without the session cookie | explains that the cookie is needed, because an empty result would otherwise look like "no comments" |
| Expand replies on TikTok / X | explains why the platform cannot serve per-comment replies |
| Platform returns zero comments | “No comments returned” — the request succeeded, there is simply nothing |
| Profile link instead of a post | lists the posts whose comments the server may read, with an “Open post” action |
| Comment count known, records unknown | `Showing 25 retrieved comments` (no fake total) |
| Both numbers known | `Showing 25 of 7,100 comments — load more for the rest` |

## 4. Files modified / created

**New**

| File | Purpose |
| --- | --- |
| `comments-viewer.js` | The viewer: trigger rendering, overlay, list, sort, search, copy, reply expansion, pagination, states |
| `test_comment_viewer.py` | 33 tests (per-platform field mapping, replies, profile links, endpoints, mobile contract) |
| `.dev/harness/cv.mjs` | 35 jsdom checks driving the real result panel → button → modal → interactions |
| `.dev/harness/cv-mobile.mjs` | 22 mobile/a11y/"never invent data" checks |
| `docs/comment-viewer-report.md` | This report |

**Modified**

| File | Change |
| --- | --- |
| `app.js` | The comment stat now renders count + **View comments** button (`commentStat()`), YouTube excluded |
| `comments.py` | `profile_url` on every record; `fetch_comment_replies()`; `resolve_profile()`; profile-vs-post detection |
| `main.py` | `POST /api/comments/replies`, `POST /api/comments/profile`; analytics on a profile URL returns its posts |
| `index (1).html` | Loads `comments-viewer.js` on the downloader page |
| `comments-i18n.js` | 52 new EN + BN keys (parity asserted at runtime) |
| `style.css` | `.cv-*` viewer styles + mobile rules (appended) |
| `test_comments.py` | Test helper refactor so a handler can be injected (no behaviour change) |
| `unflatten.py` | Manifest entry for the new module |
| `config.py` / `CHANGELOG.md` | `VERSION = "3.5.1"`, changelog entry |

## 5. Tests completed

| Suite | Result |
|---|---|
| `pytest` (clean unflattened checkout) | **221 passed** (188 previous + 33 new) |
| `cv.mjs` (viewer end-to-end) | **35/35** — button next to the count, modal opens, 25 records, `Showing 25 of 7,100`, avatar/verified/profile-link correctness, sort newest↔liked, search + empty state, copy, expand replies (nested), Load more (25 → 30 via the cursor endpoint), close, scroll-lock release, **YouTube has no button** |
| `cv-mobile.mjs` | **22/22** — full-screen sheet ≤640px, scroll lock, wrapping, reduced motion, dialog role/label, focus trap, Esc, and assertions that missing likes/replies/verified/profile links render nothing |
| `ci.mjs` / `ci-mobile.mjs` (the /comments page) | 22/22 and 15/15 |
| `check` / `reqlayer` / `rendertest` / `dedupe` (downloader regressions) | 6/5/11/8 — all pass |

## 6. Credentials / environment variables

All optional; without them the viewer explains what is missing instead of showing anything invented.

| Variable | Used for |
| --- | --- |
| `META_ACCESS_TOKEN` | Facebook (+ Instagram fallback) Graph API |
| `FACEBOOK_ACCESS_TOKEN` | Facebook alternative |
| `INSTAGRAM_ACCESS_TOKEN` | Instagram professional-account Graph API |
| `COOKIES_DIR/instagram.txt` (Secret File) | Instagram session cookie for public posts |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | TikTok Research API |
| `X_BEARER_TOKEN` | X API v2 (paid tier) |
| `COMMENTS_CACHE_TTL` (300) · `COMMENTS_MAX_RECORDS` (300) · `COMMENTS_PAGE_SIZE` (25) · `COMMENTS_MAX_PAGES` (4) | Caching + bounds |

Secrets stay server-side: a test asserts the token never appears in any API response, and the viewer only ever
receives records.

## 7. What was deliberately not done

* No scraping of logged-in web pages, no forged headers, no CAPTCHA solving, no private content.
* No placeholder avatars, no "Anonymous", no generated comment text, no simulated counts — anywhere.
* No change to the download, quality-selector, caption/hashtag or profile sections of the result panel; the
  viewer is an additive button and an overlay.
