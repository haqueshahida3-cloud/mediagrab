# Inline video preview

The single-video result uses `inline-preview.js` for YouTube, TikTok, Facebook, Instagram and X, using the existing source-selected progressive URL when available and platform embeds as fallback. Photo-only results do not create a video player. Download APIs and the media URL safety rules on the server remain unchanged.

- Native preview: muted, inline, controls, metadata preload, best-effort autoplay when at least 35% visible. The user can turn sound on or use native fullscreen/PiP when supported.
- Pause native video offscreen, on tab hiding/pagehide, and release media on result replacement/removal. Explicit user pauses are not intentionally overridden by lifecycle autoplay.
- Platform embeds: YouTube/TikTok use muted autoplay parameters and lazy viewport activation. Facebook, Instagram and X fallback embeds require an explicit Play because their playback/muting/autoplay is controlled upstream. Frame loading is never described as confirmed playback.
- Unload embeds when offscreen/hidden. They reload from the beginning, not a saved position. Muted autoplay can be turned off; reduced motion and Save-Data disable automatic startup by default. Browsers may still require a tap.
- Keep Open original visible for expired, blocked, login-required, CSP-rejected or unsupported playback. Cross-origin iframe playback errors cannot reliably be detected.
- Embedded players/contact with CDNs may expose normal request information to the selected platform. They are not an authentication or content-access bypass.

Tests use jsdom for URL construction, platform host checks, viewport lifecycle, reduced-motion behavior, native muted controls and rejected play promises. Live cross-platform autoplay, visual browser review and production deployment remain unverified.

## Fullscreen, PiP and zoom controls

The toolbar offers a fullscreen toggle for the entire preview (including zoom controls), with native iOS video fullscreen fallback where available. Escape/browser controls can exit fullscreen. API rejections show a readable message.

Native videos expose Picture-in-Picture on browsers with the standard API or supported Safari presentation mode. Start the video before requesting PiP. Native PiP keeps playing when scrolled offscreen or the page is hidden; replacing/removing a result releases its PiP session. Provider iframe PiP remains controlled by the provider: the external toolbar disables PiP and zoom for embeds. Fullscreen remains available where the browser supports it.

Zoom is centered, from 100% to 300% in 25% steps, with a reset button and percentage. It crops the native video within the stage and may crop native controls: reset zoom to access them. Fullscreen toolbar controls remain outside the zoomed stage. Zoom is visual only: downloads, resolution and PiP output are unchanged; PiP temporarily renders at 100%. Unsupported controls are disabled. Keyboard users can Tab to each button and activate it with Enter/Space.

DOM tests mock fullscreen and PiP APIs to check toggles, API rejection, native-only availability, zoom bounds/reset and PiP lifecycle. Real mobile/desktop browser playback remains to be verified.

## Size, speed and photos

- Native video size selector: Fit (contain), Fill (cover, crops edges), Original size (unscaled decoded dimensions, centered and clipped if larger than the stage). Zoom remains an independent visual crop. Neither changes downloads.
- Native playback speed: 0.25× through 3× in 0.25 steps, default 1×. Embedded providers keep their own controls. Browser rejections show a message.
- Gallery photo lightbox has a fullscreen/exit button with previous/next, download and close still available. Escape/browser exit updates the label. Unsupported browsers retain the normal modal viewer. Closing the modal exits its fullscreen session. Arrow-key gallery navigation is retained; Enter or Space opens a focused thumbnail.

Tests cover speed range/application, object-fit modes, absence of audio-balance controls/Web Audio routing and photo fullscreen success/exit/rejection. These are DOM/API mock tests, not real browser media validation.

## PiP and zoom refinements

PiP waits for native media metadata, shows an in-progress state to prevent duplicate requests, reflects actual browser PiP state with aria-pressed, supports Safari presentation-mode exit, and cleans up requests that resolve after a result has been replaced. It attempts to exit container fullscreen before requesting PiP. A denied request leaves the button retryable; browser user-activation rules can still require another click. Unsupported provider frames remain provider-controlled.

Zoom adds a 100–300% range slider (5% steps) alongside the existing 25% buttons. A focused preview stage supports +/− and 0 reset; arrow keys pan at zoom >100%. Dragging with mouse/touch/pen pans the enlarged video, clamped to its edges. Reset returns to 100% and centers the view. PiP temporarily disables zoom/pan and restores the selected zoom on return. Gestures intentionally apply only to the zoomed native video; scrolling at 100% and iframe interactions are unchanged. Zoom still crops native controls, so use Reset to restore them. No global wheel handler or keyboard interception is installed.

Mocked DOM tests additionally cover metadata gating, PiP denial/retry, pending-request deduplication/replacement cleanup, Safari entry/exit, slider values, keyboard reset/pan and pointer pan bounds. Live browser/mobile behavior is not verified by these tests.
