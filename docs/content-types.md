# Content-type coverage — audit & implementation (MediaGrab 3.6.0 → 3.6.1)

The brief asks for comment retrieval on **every eligible public post type**, with honest answers where a type
cannot be read. This document is the audit that decided those answers, then the implementation that enforces
them.

## 1. What the repository already had

| Piece | State before 3.6 |
| --- | --- |
| Comment retrieval | Graph API (FB/IG), TikTok Research API, X API v2 — all **keyed by a post id only** |
| URL parsing | One regex per platform, collapsing everything into `kind = video / media / post` |
| Content types | Not distinguished at all: an Instagram `/p/` (photo **or** carousel **or** video) was all "media" |
| Eligibility | Only "platform-level": no notion that a group post or a story can never be read |

So the missing work was exactly what the brief says: **detect the content type, then decide eligibility per
type**, and never present one type as another.

## 2. How content type is detected (and why it can't lie)

Two signals, in this order:

1. **The URL path** — narrow, explicit patterns (`/reel/`, `/videos/`, `/photo.php?fbid=`, `/media/set/?set=`,
   `/posts/`, `/groups/<id>/posts/`, `/permalink.php?story_fbid=`, `/stories/`, `/p/`, `/tv/`, `/photo/`,
   `/status/<id>/photo/1`, …). An unrecognised shape stays `unknown` and is reported as such.
2. **The post metadata the downloader already fetched** — `refine_content()` upgrades the guess: multiple
   entries ⇒ `carousel`/`album`, a video codec ⇒ `video`, an image extension ⇒ `photo`. This is why a photo
   URL is never labelled a Reel.

The client may send a **tiny hint** (`media_type`, `entries`, `has_video`, `ext`) with a comment request. It is
length-bounded, only influences the *label*, and is tested not to change records or counts.

## 3. Eligibility matrix — what can actually be read

`CONTENT_SUPPORT` in `comments.py` is the single source of truth for this table; the API and the UI both read
it, so they cannot drift.

### Instagram

| Content type | Detected from | Comments readable? | Requires |
| --- | --- | --- | --- |
| Reel | `/reel/<code>/`, `/reels/<code>/` | ✅ yes | `INSTAGRAM_ACCESS_TOKEN` (+ session cookie for public posts) |
| Single photo | `/p/<code>/` + metadata says image | ✅ yes | same |
| Single video | `/p/<code>/` + metadata says video, or `/tv/<code>/` | ✅ yes | same |
| Carousel | `/p/<code>/` + metadata shows >1 entry | ✅ yes — one media item, comments on the post | same |
| Story | `/stories/<user>/<id>/` | ❌ **no** | Ephemeral, audience-restricted; no permitted endpoint |

### Facebook

| Content type | Detected from | Comments readable? | Requires |
| --- | --- | --- | --- |
| Reel | `/reel/<id>` | ✅ yes | `META_ACCESS_TOKEN` |
| Video | `/watch/?v=`, `/videos/<id>/`, `?v=` | ✅ yes | same |
| Photo | `/photo.php?fbid=`, `/photos/…` | ✅ yes (comments live on the photo's post) | same |
| Public page post | `/<page>/posts/<id>`, `/permalink.php?story_fbid=` | ✅ yes | same |
| Album | `/media/set/?set=`, `/albums/<id>` | ❌ **no** | The Graph API has no album-comments edge; open a photo from the album instead |
| Group post | `/groups/<gid>/posts/<id>` | ❌ **no** | Members-only; Graph exposes group content to approved apps only — reading it here would bypass a group's access rules |
| Story | `/stories/<id>/` | ❌ **no** | Ephemeral, poster-chosen audience |

### TikTok

| Content type | Detected from | Comments readable? | Requires |
| --- | --- | --- | --- |
| Public video | `/@user/video/<id>` | ✅ yes | `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` (Research API) |
| Photo post | `/@user/photo/<id>` | ✅ yes — same endpoint, TikTok treats photo posts as videos | same |

### X (Twitter)

| Content type | Detected from | Comments readable? | Requires |
| --- | --- | --- | --- |
| Text post | `/status/<id>` | ✅ yes | `X_BEARER_TOKEN` (paid API tier) |
| Photo post | `/status/<id>/photo/<n>` | ✅ yes — replies are on the post | same |
| Video post | `/status/<id>/video/<n>` | ✅ yes | same |
| Media post (multi-photo) | metadata shows >1 entry | ✅ yes | same |

### YouTube

Excluded everywhere: no row in `CONTENT_SUPPORT`, no provider, no button, and the downloader's YouTube path is
untouched.

## 4. Field availability per platform (unchanged rules, still enforced)

| Field | Facebook | Instagram | TikTok | X |
| --- | --- | --- | --- | --- |
| Commenter name/username | ✅ | ✅ | ✅ | ✅ |
| Comment text | ✅ | ✅ | ✅ | ✅ |
| Avatar | ✅ | ✅ | ❌ | ✅ |
| Timestamp | ✅ | ✅ | ✅ | ✅ |
| Likes | ✅ | ✅ | ✅ | ✅ |
| Reply count | ✅ | ✅ | ✅ | ✅ |
| Reply records (nested) | ✅ `/{comment-id}/comments` | ✅ `/{comment-id}/replies` | ❌ count only | ❌ flat list |
| Verified badge | ❌ | ⚠️ | ❌ | ✅ |
| Profile link | ✅ numeric id | ✅ handle | ✅ handle | ✅ handle |
| Comment permalink | ✅ | ✅ | ❌ | ✅ |

Fields a platform does not return are omitted — never `0`, never a placeholder.

## 5. What the UI shows for each case

| Case | Viewer |
| --- | --- |
| Eligible, credentials present | header `Comments · <content label>` (e.g. "Comments · Instagram carousel"), real records, pagination, sort, search, reply expansion |
| Eligible, credentials missing | "Comments unavailable for this post" + the exact env var(s) |
| Detected but **not eligible** (album / group post / story) | "Unsupported content type" + the specific reason; explicitly **no** credential list, because a token would not help |
| Unrecognised link shape | the platform is asked; if it refuses, its reason is shown |

## 6. Verification

| Suite | Result |
| --- | --- |
| `pytest` (whole suite, clean checkout) | **289 passed** — 221 previous + 68 new |
| `test_content_types.py` | 68 tests: detection for all 14 supported URL shapes + 4 ineligible ones, eligible/ineligible matrix, photo-vs-Reel separation, carousel/video refinement from metadata, Graph/TikTok/X endpoint targeting per type, support + analytics endpoints echoing the type, hint tamper test, YouTube absence |
| `cv.mjs` (Comment Viewer) | **40/40** — adds content-type header check and the ineligible-state assertions |
| `ci.mjs` / `ci-mobile.mjs` | 22/22, 15/15 |
| `cv-mobile.mjs` | 22/22 |
| downloader suites (`check`, `reqlayer`, `rendertest`, `dedupe`) | 6/5/11/8 — all pass |

**Still unverified:** a live round-trip to facebook.com / instagram.com / tiktok.com / x.com. This sandbox has
no egress to those hosts and no accounts or tokens, so retrieval is verified against recorded platform payloads
at the provider boundary (the production code path) plus the real credential-state paths. A deployment with
credentials should spot-check one photo, one carousel, one Reel and one video per platform.

## 7. Files

**New:** `test_content_types.py`, `docs/content-types.md` (this file).
**Modified:** `comments.py` (detection, `CONTENT_SUPPORT`, `content_support`, `refine_content`, gate in
`fetch`/`fetch_all`, content fields in every response), `main.py` (`ContentHint`, hint → metadata, content
type echoed in analytics), `comments-viewer.js` (content label in the header, hint from the result panel),
`comments.js` (content chip + type in the unavailable state), `comments-i18n.js` (2 new bilingual keys),
`app.js` (`contentHint(d)` passed to the button), `test_comment_viewer.py` (import fix), `CHANGELOG.md`,
`config.py` (`VERSION = "3.6.0"` (3.6.1 for share-link resolution)).

---

## 3.6.1 — short / share links

Some links carry no post id at all: `facebook.com/share/p/<code>`, `fb.watch/<code>`, `fb.me/<code>`,
`tiktok.com/t/<code>`, `vm.tiktok.com` / `vt.tiktok.com`, `t.co/<code>`, `instagram.com/share/<type>/<code>`.
The code is opaque — only the platform knows where it points, and it says so with a redirect.

| Step | What happens | Why |
| --- | --- | --- |
| `needs_redirect(url)` | recognises the nine short-link shapes | detection must not pretend an opaque code is an id |
| `media_ref(url)` | marks them `kind="share"`, `profile=None` | otherwise they fell through to "Facebook post", and some (`fb.watch`, `vm.tiktok.com`, `t.co`) were read as **profiles** |
| `resolve_short_link(url)` | GETs the link, follows the platform's `Location:`, re-runs `media_ref` on the result | the redirect target is the only source of truth for platform + content type + id |
| failure | `not_found` (expired) or `unsupported_kind` (profile / login wall / album) | a credential cannot fix either, so none is requested |
| success | `resolved_url` in the support, page and analytics responses | the page and viewer show the post that was actually opened |

Unresolved share links are labelled **"Facebook share link"**, never "Facebook post". No id is ever derived from
the short code, and no network call happens for a normal post URL.

The unavailable panel now separates three situations that used to share one contradictory template:

1. **needs_credentials** — "No comments can be retrieved until the credential above is configured", with a
   collapsed *How do I connect a platform?* section (env var → redeploy → refresh) and capability chips shown
   as *pending* (lock), not failed (×).
2. **unsupported_kind / excluded** — the platform's reason, plus "Nothing is shown rather than a partial guess".
3. **not_found / network** — the headline names the real failure instead of asking for a token.

The "These are only the comments this request retrieved" line appears **only** beside retrieved records; with
zero comments it reads "This request retrieved no comments, so nothing is shown rather than an empty summary."

### Verification (3.6.1)

- **314 tests pass** in a clean `git archive` checkout (221 → 294 in 3.6.0 → 314 here; +20 short-link/admin tests).
- Harnesses: `cv` 40, `cv-mobile` 22, `ci` 22, `ci-mobile` 15, **`ci-states` 22 (new)**, `check` 6, `reqlayer` 5,
  `rendertest` 11, `dedupe` 8 — all passing. `ci-states.mjs` reproduces the reported screenshot and asserts the
  dead-link, network, refusal and zero-comment states separately.
- Live server (3.6.1): all nine short-link shapes across FB/IG/TikTok/X report the honest state and request **no**
  credential; normal post URLs still resolve their real type (`Instagram photo`, `X post`).
- **Unverified here:** the actual redirect resolution, because this sandbox has no platform egress. The mocked
  tests cover success, expiry, login-wall and no-redirect paths; real-world codes were not followed.

**New:** `.dev/harness/ci-states.mjs`.
**Modified:** `comments.py` (`_SHORT_LINKS`, `needs_redirect`, `resolve_short_link`, `media_ref`, share label),
`main.py` (resolution + `resolved_url` in support/page/analytics), `admin.py` (read-only provider status),
`admin.js` (provider panel), `comments.js` (panel rewrite, pending chips, how-to), `comments-i18n.js` (13 new
bilingual keys — `assertParity()` 156), `comments-viewer.js` (resolved target in the header), `style.css`,
`test_content_types.py`, `CHANGELOG.md`, `config.py` (`VERSION = "3.6.1"`).
