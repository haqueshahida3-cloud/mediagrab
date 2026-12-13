# YouTube player-response recovery

Reported example: `https://youtu.be/cFnLRjJ-mlI` (share tracking is discarded before extraction).

## Changes

- Normalize recognized youtu.be/watch/Shorts/embed/live video links to a canonical HTTPS watch URL for metadata and fresh downloads. Single-video requests discard playlist/share parameters; explicit playlist metadata retains `list`. Unrecognized hosts/paths are not rewritten.
- Prefer installed yt-dlp's current default clients instead of combining default and embedded clients on the first attempt. Fallbacks are independent `web_safari`, `web_embedded`, `tv`, `mweb` attempts. Existing environment overrides still take precedence. The existing bounded cookie/cookie-less plan and cached-download refresh remain active.
- Metadata with no usable formats (only empty/storyboard output) no longer ends the retry plan as a false success. Private/removed/region restrictions are not treated as permission to bypass access controls.
- Bound metadata's internal network/extractor retries to one per attempt, while leaving download fragment recovery unchanged.
- Raise the minimum extractor package version to 2026.12.6. The `default` extra includes the companion yt-dlp-ejs challenge package. Docker already supplies Deno; runtime startup updates remain configured as before.
- Authenticated `/api/admin/overview` includes a `youtube` diagnostic section with extractor/challenge versions, runtime executables detected and boolean cookie/proxy presence. No cookie contents, proxy credentials or file paths are exposed. Presence checks do not prove valid cookies, supported runtime versions or network access.
- Replace misleading “waiting usually helps”/“cookies permanently fix this” wording with actionable, conditional guidance.

## Deployment checklist if the server is still blocked

1. Deploy/rebuild this commit so updated dependencies and code actually reach the server. Old running instances do not update when a PR is opened.
2. Check authenticated admin overview: installed extractor version, challenge package and available JS runtimes. Confirm Deno/Node is sufficiently current for that yt-dlp release; simply finding the binary is not a version test.
3. If custom `YOUTUBE_CLIENTS`/`YOUTUBE_FALLBACK_CLIENTS` variables are set, review them: code defaults do not override deployment environment values. Reset to defaults where appropriate.
4. If YouTube asks for authentication and you are authorized, refresh the deployment's YouTube secret cookie file and restart. Do not commit cookies, paste credentials in chat, or assume cookie presence means validity. Avoid repeated login/export churn.
5. If a public video plays normally in a browser but every request from the host fails, inspect server egress/IP reputation, hosting restrictions and the configured authorized proxy route. Application retries cannot guarantee that YouTube accepts a data-center IP. Never expose proxy credentials in reports.
6. Retry one public video after remediation, then test its actual file download. Compare private/removed/geo errors separately. Do not repeatedly hammer a rate-limited server.

No YouTube endpoint is reachable from this coding environment's network allowlist, and production settings/logs have not been accessed. Tests are offline mocked recovery/regression tests, not proof that the reported video's metadata or bytes now download on the deployed server. This does not introduce a third-party bypass service or disable SSRF/access restrictions.

## Deployment-local admin check and cookie challenge recovery

The admin dashboard now displays the existing challenge/runtime/proxy presence information and offers **YouTube server check**. Enter just the 11-character video ID (the reported example is prefilled) and run one check. It calls `POST /api/admin/youtube/probe` on the actual hosting server, bypassing the browser's network and metadata cache. The endpoint requires an authenticated admin and the existing CSRF header, allows only a video ID (no arbitrary host), and shares a one-check-per-minute limit. It does not download bytes or expose signed stream URLs, cookie contents or proxy addresses. Auto-refresh pauses while the check runs. Missing challenge dependencies return a preflight result without a YouTube request; extraction failures return the existing safe error code. Raw authenticated error logs remain separate.

A cookie-backed bot challenge now skips the remaining cookie-backed attempts and tries the first anonymous attempt once. This fixes an early-stop regression where existing bot-check handling prevented the promised stale-cookie fallback. If that anonymous request also hits a bot challenge, extraction stops rather than cycling every client. Private, age, region and rate-limit stop behavior remains unchanged.

This cannot remove a hosting/IP or YouTube policy restriction. After deploying, open the authenticated admin dashboard and run the check once. A preflight dependency failure needs a rebuild/runtime correction. An extraction-stage `yt_blocked`/`bot_check` with dependencies present requires examining server-side extractor diagnostics and authorized network/cookie configuration; dependency presence alone does not identify the cause. A successful metadata check still requires a separate real download test. No successful live extraction or production remediation is claimed by these offline tests.
