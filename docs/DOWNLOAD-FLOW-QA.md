# Download Flow QA & Bug Fixes (v6.1.1 follow-up)

## Audit findings fixed

1. **Status batching:** polling sent every active ID in one request but `/api/jobs` returns at most 100. Shared batched GET reader now covers all IDs in chunks of 100, with a 20-second abort deadline per batch. Restoration uses the same helper. GET retry behavior remains bounded by that signal; download-creation POSTs are never automatically replayed.
2. **Cancel race:** a poll started before a Cancel/action response could overwrite the newer local result. Poll applies results/missing IDs only if the job object hasn't changed since the read started. A subsequent poll reconciles again.
3. **Lost retry record:** resubmitting an expired job removed its old row/metadata before the POST succeeded. Replacement/remapping now happens only after successful creation; failures keep the retryable row.
4. **Cancel/finalization:** gallery/converter final output could be published after cancellation in its last step. All job kinds now check stop flags before publishing a finished file. This is cooperative cancellation, not a guarantee that every external subprocess stops instantly.
5. **Offline restore:** failed restoration used to silently stop forever, letting restored pending work submit before prior active jobs were known. Failed GET restoration now backs off 5–30 seconds and retries, gates pending pumping, and blocks manual creation until the previous queue is verified. An online event wakes restore/poll/pump; known offline state does not send status requests or shift pending work. No retry of ambiguous creation POSTs.
6. **Privacy state:** turning off history removed disk records but not the open app's in-memory list. A privacy event now clears those lists immediately. Separate confirmed controls clear/disable history, clear/disable future queue recovery, or reset download preferences. Theme/wallpaper and active server jobs are retained. Recovery erasure means active jobs will not be remembered after refresh; it does not cancel them. Preferences reset affects download settings/quality only, not all appearance preferences. Existing full-browser erase is retained separately.

## Accessibility / viewport / performance work

- History controls wrap to full width on very narrow viewports; drawers/mobile menu use dynamic viewport height where supported and scroll rather than overflow vertically.
- New privacy buttons have explicit action text, minimum 44px height and a status message. Confirmations prevent accidental erasure. Existing native controls and focus outlines retained.
- Existing reduced-motion behavior is preserved; history hover transform disabled in reduced-motion mode. Existing low-cost effects class also applies to reported 2G/slow-2G without changing saved effects/theme preferences.
- Existing cached lookup, coalesced progress painting, lazy thumbnails and paged wallpapers retained. No new polling loop, image downloads or provider calls on keystrokes. Metadata batching does not virtualize large playlist/gallery DOM; those remain a future measured optimization rather than an invented performance claim.

## Test matrix and limits

- Full isolated Python suite: **696 passed, 2 skipped**, one Starlette deprecation warning.
- New backend lifecycle tests: queued/paused cancellation, stale queued worker invalidation after pause/resume, explicit retry, finished-job stability, gallery cancellation immediately before final output. Uses fake local output/no provider or subprocess.
- New `tests/appearance/flow-qa.mjs`: 251-job pagination, hung-read abort, offline polling, cancel-vs-poll race, failed/successful retry remapping, actual privacy category handlers, restoration failure/read retry, unknown-queue POST guard, concurrent duplicate submissions. Existing Polish/Adaptive/Studio and reliability/privacy tests passed.
- CI runs the new DOM suite. These are behavior tests, not painted browser rendering.
- Optional `tests/browser/flow-qa.mjs` covers EN/BN 320/390/740px, reduced-height layout simulation, 40-entry history filters and mocked private-source retry/clear. Run against an isolated server using `TEST_BASE_URL=... node tests/browser/flow-qa.mjs`, with Playwright/@sparticuz/chromium in `.dev/browser`.
- **Browser launch attempted but blocked:** installed Chromium cannot start because `libnspr4.so` is missing. The optional browser suite therefore has NOT passed here. No physical Android Chrome/touch/OS keyboard/landscape, screen-reader or custom-color contrast audit. No live-provider video/photo/playlist downloading or deployment validation. Existing Python route/classifier/format tests and mocked client behavior do not replace that end-to-end QA.

## Manual release checklist (still pending)

On a real Android phone and desktop: valid public video, photo/carousel and playlist; private/expired/invalid source; smallest/audio/unavailable preference; download/save/history; cancellation during download and conversion; offline/reconnect and refresh with active/pending jobs; private browsing/local-storage denial; keyboard focus/announcements; 320px-equivalent screen, landscape and software keyboard; export/delete by category; large permitted playlist/gallery scroll with chosen wallpaper/effects. Verify that no duplicate files/jobs are created after uncertain network responses. Use only content you have permission to download.

Unrelated pending result-comments changes are excluded from this PR. Release stays v6.1.1; no deployment is implied by creating the PR.
