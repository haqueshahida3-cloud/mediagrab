# Comment URL resolver — root cause, matrix, and limits (MediaGrab 3.7.0)

## 1. Root cause

The symptom was that Facebook, Instagram, X and TikTok all failed with the *same* sentence:

> This short link does not point to a single post we can read comments for …

That sentence came from `comments.content_support()`, and it was reached by **four different paths**, only one
of which was about share links. The audit found two shared pieces of code responsible:

### 1.1 `media_ref()` — one shared "no id ⇒ profile" fallback

```python
elif not out["id"] and out["kind"] in ("post", "unknown") and platform in (...):
    # No post id → this is a profile link.
    out.update(kind="profile", profile=handle)
```

"Could not find an id" is **not** evidence of a profile. Links whose id is not a plain path segment were filed
as profiles, and `support_for()` then treated the result as a *kind* problem:

| Link | Was detected as | Should be |
| --- | --- | --- |
| `facebook.com/story.php?story_fbid=<id>&id=<page>` | profile `story.php` | Facebook page post |
| `facebook.com/<page>/permalink/<id>/` | profile `<page>` | Facebook page post |
| `x.com/<user>/status/<id>/photo/1` | profile `<user>` | X photo post |
| `x.com/<user>/status/<id>/video/1` | profile `<user>` | X video post |
| `tiktok.com/@user` (handle) | profile `@user` | profile `user` |

The Facebook ones failed because their id lives in the **query string**, and the old table matched regular
expressions against the path for some rows and the whole URL for others; the X ones failed because
`/status/<id>/photo/1` left a trailing segment that changed the `_X_ID` match context. Both then hit the
fallback above.

### 1.2 One shared pattern table, applied to every platform

Facebook, Instagram, TikTok and X patterns lived in one block and were selected by `if platform == …` chains
inside one function. Any change to the shared "unknown" logic — like the fallback above — applied to all four
platforms at once, which is why the same error appeared everywhere. One platform's rules could reject another
platform's link.

### 1.3 Why the message was the *unsupported kind* one

`content_support()` is asked "is this content type eligible?" A profile-shaped ref produced
`kind="profile"`, `content_type="unknown"`; the share/unknown branch then returned `eligible=True` with a
`why` about share links, but the caller (`fetch`/`support_for`) had already decided the link was not a post.
The UI printed `why`, so every platform showed share-link wording for links that were never share links.

**Nothing was wrong with the shared URL validator.** `utils.validate_public_url()` only checks scheme, length
and that the host resolves to a public address; it does not classify links. It is unchanged.

## 2. What was rebuilt

```
receive URL
  └─ validate_public_url()            SSRF + scheme only (unchanged)
  └─ needs_redirect(url)?             short/share/fb.watch/t.co/vm.tiktok.com → follow the platform's
     │                                 own Location: header (never guess an id from the code)
  └─ detect_platform(url)             host → platform (unchanged)
  └─ media_ref(url)                   ── NEW: dispatch to that platform's own resolver ──
        _fb_resolve / _ig_resolve / _tiktok_resolve / _x_resolve     (ordered pattern lists)
        _looks_like_profile()                                      (explicit, reserved segments)
  └─ content_support(ref)             per-(platform, content type) eligibility table
  └─ provider capability              credential check per platform
  └─ fetch()                          real API call, pagination, replies
  └─ classify(status)                 category + fix hint + headline + sentence
```

The profile decision is now a separate function: a link is a profile only when it has **no** post shape and its
first path segment is not in a reserved list (`p`, `reel`, `share`, `status`, `watch`, `photo`, `groups`, …).

## 3. URL support matrix (all covered by `test_url_resolver.py`)

| Platform | Shapes | Content type |
| --- | --- | --- |
| Facebook | `/reel/<id>`, `/<page>/reel/<id>` | reel |
| | `/watch/?v=`, `/video.php?v=`, `/<page>/videos/<id>`, `/<page>/video/<id>` | video |
| | `/<page>/posts/<id>`, `/<page>/permalink/<id>`, `/permalink.php?story_fbid=`, `/story.php?story_fbid=` | page_post |
| | `/photo.php?fbid=`, `/photo/?fbid=`, `/<page>/photos/<slug>/<id>` | photo |
| | `/share/p/<code>`, `/share/v/<code>`, `/share/r/<code>`, `fb.watch/<code>`, `fb.me/<code>` | resolved by redirect |
| | `/groups/<g>/posts/<id>` | group_post — **refused** (members only) |
| | `/media/set/?set=`, `/albums/<id>` | album — **refused** (no album-comments edge) |
| | `/stories/<id>` | story — **refused** (ephemeral) |
| Instagram | `/p/<code>` | photo (video/carousel confirmed from metadata) |
| | `/reel/<code>`, `/reels/<code>` | reel |
| | `/tv/<code>` | video |
| | `/share/reel/<code>` | resolved by redirect |
| X | `/status/<id>`, `/statuses/<id>`, `twitter.com`, `mobile.twitter.com` | text_post |
| | `/status/<id>/photo/<n>` | photo_post |
| | `/status/<id>/video/<n>` | video_post |
| | `t.co/<code>` | resolved by redirect |
| TikTok | `/@user/video/<id>` | video |
| | `/@user/photo/<id>` | photo |
| | `vm.tiktok.com/<code>`, `vt.tiktok.com/<code>`, `/t/<code>` | resolved by redirect |
| YouTube | any | **excluded**, unchanged |

## 4. Error taxonomy (`comments.ERRORS`)

Every failure carries a stable `status`, a `fix` hint, a headline and a sentence. `fix` is what a person can
actually do — this is what stops an expired link from asking for a token.

| status | fix | when |
| --- | --- | --- |
| `invalid_url` | url | not an http(s) link |
| `short_failed` | url | short link did not redirect to a post |
| `not_found` | url | expired/deleted post |
| `profile_link` | url | a profile page, not a post |
| `login_required` | none | redirect lands on a login/checkpoint wall |
| `private_post` | none | platform says the post is private/restricted |
| `unsupported_kind` | none | group post, album, story, unknown type |
| `id_missing` | url | post shape recognised but no id extractable |
| `needs_credentials` | credentials | no token configured |
| `invalid_credentials` | credentials | token rejected (401/403) |
| `insufficient_permission` | credentials | token lacks the scope |
| `rate_limited` | retry | platform rate limit |
| `api_error` | retry | other platform error |
| `network` | retry | server could not reach the platform |
| `comments_inaccessible` | none | API exposes no comments for this type |
| `no_comments` | none | the post genuinely has no comments |
| `unsupported` | none | site not covered |
| `excluded` | none | YouTube |

## 5. Test results

### 5.1 Live probe against the running server (no credentials configured, no egress)

`status` and `fix` are what the API returned; `retrieved` is always 0 because this sandbox has **no outbound
access to the platforms**, so no live comment could be fetched for any URL.

| URL | Platform | Post id | Content type | Status | Fix |
| --- | --- | --- | --- | --- | --- |
| `facebook.com/share/p/19iqxsw4Du/` | facebook | — (redirect) | unknown until resolved | `network` | retry |
| `facebook.com/zuck/posts/10103925656110351` | facebook | 10103925656110351 | page_post | `needs_credentials` | credentials |
| `facebook.com/permalink.php?story_fbid=…` | facebook | 123456789012345 | page_post | `needs_credentials` | credentials |
| `facebook.com/story.php?story_fbid=…` | facebook | 123456789012345 | page_post | `needs_credentials` | credentials |
| `facebook.com/photo.php?fbid=…` | facebook | 123456789012345 | photo | `needs_credentials` | credentials |
| `facebook.com/reel/1234567890123456` | facebook | 1234567890123456 | reel | `needs_credentials` | credentials |
| `facebook.com/watch/?v=…` | facebook | 1234567890123456 | video | `needs_credentials` | credentials |
| `facebook.com/groups/1/posts/2` | facebook | — | group_post | `unsupported_kind` | none |
| `instagram.com/p/CxYz1234567/` | instagram | CxYz1234567 | photo | `needs_credentials` | credentials |
| `instagram.com/reel/CxYz1234567/` | instagram | CxYz1234567 | reel | `needs_credentials` | credentials |
| `instagram.com/tv/CxYz1234567/` | instagram | CxYz1234567 | video | `needs_credentials` | credentials |
| `instagram.com/share/reel/BAabc123/` | instagram | — (redirect) | unknown until resolved | `network` | retry |
| `x.com/user/status/1700000000000000000` | twitter | 1700000000000000000 | text_post | `needs_credentials` | credentials |
| `x.com/user/status/…/photo/1` | twitter | 1700000000000000000 | photo_post | `needs_credentials` | credentials |
| `t.co/aBcDeF1234` | twitter | — (redirect) | unknown until resolved | `network` | retry |
| `tiktok.com/@user/video/7300000000000000000` | tiktok | 7300000000000000000 | video | `needs_credentials` | credentials |
| `vm.tiktok.com/ZMabc123/` | tiktok | — (redirect) | unknown until resolved | `network` | retry |
| `tiktok.com/t/ZTabc123/` | tiktok | — (redirect) | unknown until resolved | `network` | retry |
| `youtube.com/watch?v=…` | youtube | — | — | `excluded` | none |

### 5.2 Automated

- `test_url_resolver.py` — 63 tests: every shape in §3, cross-platform isolation, the taxonomy, the
  API-level classification, and the "a dead link never asks for a token" rule.
- **377 tests pass** overall (union of `test_*.py`), plus `test_theme.mjs`.
- Harnesses: `cv` 40, `cv-mobile` 22, `ci` 22, `ci-mobile` 15, `ci-states` 41, `check` 6, `reqlayer` 5,
  `rendertest` 11, `dedupe` 8 — all green.

### 5.3 What is *not* verified here

Comment retrieval needs (a) platform egress and (b) real credentials. This environment has neither, so:

- **No live comment record was retrieved for any platform.** Every `needs_credentials` row above is decided
  before any network call.
- **Short-link redirect following** is exercised only against a mocked HTTP client (`test_content_types.py`).
- The API request/response shapes are exercised against mocked platform payloads (`test_comments.py`).

The honest summary: the **URL resolution pipeline** is verified by test and by live probe; the **live retrieval**
of comments cannot be verified in this sandbox and must be confirmed on Render with real tokens.

## 6. Per-platform limits (unchanged by this release)

| Platform | Needs | Real limits |
| --- | --- | --- |
| Facebook | `META_ACCESS_TOKEN` (Page token, `pages_read_engagement` + `facebook:comments`) | Only posts the token's page/app may read. Group posts refused. Albums have no comments edge. |
| Instagram | `INSTAGRAM_ACCESS_TOKEN` + `instagram.txt` session cookie | Graph API media comments; stories unsupported. |
| X | `X_BEARER_TOKEN` (paid tier) | Reply lookup needs a paid plan; rate limits are strict. |
| TikTok | `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` | Research API; per-comment replies not exposed. |
| YouTube | — | Excluded by scope. |

## 7. Render deployment

1. Push/merge this branch (or pull `main` after the PR is merged).
2. Render → the MediaGrab service → **Environment**, add the variables you have:
   `META_ACCESS_TOKEN`, `INSTAGRAM_ACCESS_TOKEN`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`,
   `X_BEARER_TOKEN`.
3. Optional: Secret File `instagram.txt` (Netscape cookie format) for Instagram sessions.
4. **Manual Deploy → Clear build cache & deploy** (nothing else changes; no new build step).
5. Verify: `GET /api/health` → `"version": "3.7.0"`, then
   `GET /api/comments/support?url=<your post>` → expect `"status": "ok"` and the real `content_type`.
6. `/api/admin/overview` (with `ADMIN_TOKEN`) lists which comment providers are configured — variable names
   only, never values.
