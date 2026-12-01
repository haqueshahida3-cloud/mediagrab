# Public comment access — what each platform actually allows (MediaGrab 3.7.1)

This is the audit behind the Comment Viewer. It separates two questions that are easy to conflate:

1. **Can MediaGrab recognise and resolve this URL?** (a parsing problem — we fixed it)
2. **Will the platform's official API return the comments of someone else's public post?** (a permissions
   problem — no amount of code changes it)

Only row 2 decides whether you see a real thread.

## 1. Bugs found and fixed in this release

These were defects in *our* code — correcting them was the only way any token could ever return a comment.

| # | Bug | Effect before | Fix |
| --- | --- | --- | --- |
| 1 | X adapter called `GET /2/tweets/:id/replies` | **The endpoint does not exist.** X could never return a reply, whatever token was configured. | Replies are read the documented way: the post is fetched for its `conversation_id`, then `GET /2/tweets/search/recent?query=conversation_id:<id>`. |
| 2 | X used the page size as the total | A 20-reply page would have looked like "20 comments total". | The parent post's `public_metrics.reply_count` is the platform's own counter and is reported as `platform_total`. |
| 3 | Facebook never asked for `summary=true` | The Graph API omits `summary.total_count` unless asked, so no total was ever shown. | `summary=true` is now sent, and `total_count` is the reported total. |
| 4 | Facebook "no id" message said *video* id | Wrong wording for photo and text posts. | Now `id_missing` with post-neutral wording. |
| 5 | X 403 bodies were unreadable | X returns `detail`/`title` for recent search, not `error.message`; the reason was lost and every 403 became "bad token". | All three shapes are parsed; "not enrolled / paid tier" is reported as `insufficient_permission`. |
| 6 | Viewer showed an empty list for zero records | "No comments", "not accessible to us" and "platform returned nothing" looked identical. | Three distinct states, plus the server's own notice (e.g. X's 7-day window). |

## 2. What each platform will actually give you

Researched against current platform documentation (sources at the end). "Third-party" means a public post that
belongs to someone who has not connected anything to your app.

| Platform | Recognised post types | Works for **your own** account | Works for **third-party public** posts | What you see |
| --- | --- | --- | --- | --- |
| **Facebook** | post, Reel, photo, video, page post | ✅ with a Page access token holding `pages_read_engagement` + `pages_read_user_content` | ⚠️ only if the app is approved for **Page Public Content Access**; otherwise `(#10) … requires Page Public Content Access`, shown verbatim | commenter name, avatar, text, time, likes, reply count, replies |
| **Instagram** | photo, Reel, video, carousel | ✅ Graph API `/media/{id}/comments` for media your professional account owns | ❌ **No.** Meta serves the comments edge only for media owned by the token's account. Business Discovery returns `comments_count` — a number, never the text | your own media: everything above; third-party: an explicit "empty — Meta does not serve this" state |
| **X** | text, photo, video, multi-media post | ✅ paid API tier | ✅ for replies in the **last 7 days**, paid tier; older threads are outside recent search; full-archive search is Enterprise | author name, handle, avatar, text, time, likes, reply count, verified |
| **TikTok** | video, photo | ⚠️ only with an **approved Research API** credential, which TikTok grants to non-profit academic researchers in the US/UK/EEA — not to apps or creators | ⚠️ same gate; no commercial route exists | username, display name, text, time (epoch), likes, reply count. No avatars: the Research API does not return them |
| **YouTube** | — | — | — | **Excluded** from this feature, unchanged |

### Why "any public post" cannot be fully honoured

This is the part worth reading before filing it as a bug. For **Instagram**, **TikTok** and most **Facebook**
pages, the official APIs are *authorization* APIs: they return data about accounts that granted access to your
app. Meta's own documentation states the comments edge returns comments on **owned** media. TikTok's is
academic-only. Reading those threads any other way means defeating login walls and anti-bot protections, which
MediaGrab does not do. So for those three the honest outcome for a stranger's post is a clear "the platform
does not give us this", not a thread.

X is the exception: its recent-search endpoint genuinely returns other people's public replies, subject to the
7-day window and the paid tier.

## 3. Test results

### 3.1 Automated (mocked platform payloads — verifies our request/parse logic)

- **383 tests pass**, including `test_url_resolver.py` (69 URL/classification cases), the new
  `test_x_never_calls_an_endpoint_that_does_not_exist`,
  `test_x_searches_the_conversation_and_reports_the_real_reply_total`,
  `test_facebook_asks_for_the_comment_summary`, and
  `test_facebook_fields_ask_for_the_commenter_identity`.
- Harnesses: `cv` **43**, `cv-mobile` 22, `ci` 22, `ci-mobile` 15, `ci-states` 41, `check` 6, `reqlayer` 5,
  `rendertest` 11, `dedupe` 8 — all passing.
- These prove the shape of the requests and the mapping of real fields (author, text, avatar, time, likes,
  replies) into the viewer. They do **not** prove a live thread.

### 3.2 Live (this environment)

This sandbox has **no outbound access to any platform and no credentials**, so:

- Every post resolves to the right platform, id and content type (verified live — see
  `docs/comment-url-resolver.md` §5.1).
- Every retrieval attempt stops at either `needs_credentials` or `network`. **No platform is claimed as
  verified for live comment retrieval in this environment.**

### 3.3 How to verify on Render (5 minutes per platform)

1. `GET /api/health` → `"version": "3.7.2"`.
2. Configure the variables for one platform only.
3. `GET /api/comments/analytics?url=<post>` and check:
   - **X**: `platform_total` equals the reply count X shows on the post itself; `comments[].author` and
     `.text` are filled; a post older than 7 days returns `retrieved: 0` with the 7-day notice.
   - **Facebook** (your own Page): `platform_total` equals the comment count on the post.
   - **Instagram** (your own media): same check.
   - **TikTok** (approved research credential only): `retrieved` ≤ the app's total, and the run
     is capped at TikTok's daily quota.
4. Then try a stranger's public post on each platform and confirm the reported reason matches §2 — a
   permission error for Facebook, an explicit "not served" state for Instagram, the 7-day notice for X.

## 3.4 What the panel now says (3.8.0)

The reported screenshot showed an Instagram post with *"Once a token is configured, all of the following become
available for this post"* above seven locked capability chips. For a stranger's post that sentence is false, and
it is exactly what makes a correct limitation look like a bug. The panel now:

1. **Shows the post's public preview** — `og:image` / `og:title` read from the logged-out page (no credential),
   served through the existing signed `/api/thumb` proxy so the browser never contacts a third-party host and
   the SSRF guard still applies. If the page exposes no preview, none is shown: nothing is invented.
2. **States whether a credential reaches *this* post**, per platform, before explaining why:
   "A credential will not unlock this particular post… works for your own professional account's media; this
   link is someone else's public post", followed by the full reason.
3. **Withholds the locked-capability list** when a credential would not help, and replaces the promise with
   "A token would make these available for your own account's posts — not for this link."
4. **Adds Copy post link / Open the post**, so the link is still actionable when the thread is out of reach.

## 4. Files changed

| File | Change |
| --- | --- |
| `comments.py` | X adapter rewritten onto conversation search + honest totals; Facebook `summary=true`; `_x_search_error`; capability texts state each platform's real limit; `id_missing` for Facebook |
| `comments-viewer.js` | three distinct zero-record states; server notice surfaced; `fix`-driven headline and icon |
| `comments-i18n.js` | 4 new bilingual strings (`assertParity()` 173) |
| `test_comments.py`, `test_content_types.py`, `test_comment_viewer.py`, `test_url_resolver.py` | X tests rewritten to the real endpoint; +6 regression tests for the bugs above |
| `.dev/harness/cv.mjs` | +3 assertions for zero-record states |
| `config.py` | `VERSION = "3.7.1"` |
| `CHANGELOG.md` | this release |

## 5. Sources

- Instagram Platform — `IG Media comments` reference: the edge returns comments on media owned by the
  authenticated professional account.
- Meta — Business Discovery returns `comments_count` for other accounts' media, not the comments themselves.
- TikTok for Developers — Research API: approved non-profit academic researchers in eligible regions;
  1,000 requests / 100,000 records per day.
- X API v2 — replies are read with `GET /2/tweets/search/recent?query=conversation_id:<id>`; there is no
  `/2/tweets/:id/replies` endpoint; recent search covers 7 days and requires a paid tier.
- Facebook Graph API — `(#10)` "Page Public Content Access" is required for pages your app does not administer.
