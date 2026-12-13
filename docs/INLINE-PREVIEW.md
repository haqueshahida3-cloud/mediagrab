# Inline video preview

The single-video result uses `inline-preview.js` for YouTube, TikTok, Facebook, Instagram and X, using the existing source-selected progressive URL when available and platform embeds as fallback. Photo-only results do not create a video player. Download APIs and the media URL safety rules on the server remain unchanged.

- Native preview: muted, inline, controls, metadata preload, best-effort autoplay when at least 35% visible. The user can turn sound on or use native fullscreen/PiP when supported.
- Pause native video offscreen, on tab hiding/pagehide, and release media on result replacement/removal. Explicit user pauses are not intentionally overridden by lifecycle autoplay.
- Platform embeds: YouTube/TikTok use muted autoplay parameters and lazy viewport activation. Facebook, Instagram and X fallback embeds require an explicit Play because their playback/muting/autoplay is controlled upstream. Frame loading is never described as confirmed playback.
- Unload embeds when offscreen/hidden. They reload from the beginning, not a saved position. Muted autoplay can be turned off; reduced motion and Save-Data disable automatic startup by default. Browsers may still require a tap.
- Keep Open original visible for expired, blocked, login-required, CSP-rejected or unsupported playback. Cross-origin iframe playback errors cannot reliably be detected.
- Embedded players/contact with CDNs may expose normal request information to the selected platform. They are not an authentication or content-access bypass.

Tests use jsdom for URL construction, platform host checks, viewport lifecycle, reduced-motion behavior, native muted controls and rejected play promises. Live cross-platform autoplay, visual browser review and production deployment remain unverified.
