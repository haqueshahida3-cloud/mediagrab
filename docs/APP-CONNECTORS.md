# App connectors directory

Adds `/connectors` to desktop and mobile menus with EN/BN labels. The server-rendered directory contains one Google Drive logo card, an explicit planned/not-available status, an in-page details link, prerequisites, privacy/contact links and trademark disclaimer. Native links work without JS. Local inline SVG avoids external image/tracking requests. Styles are route-scoped, theme-aware and responsive with 44px links and visible focus.

**Directory only:** no OAuth callback, identity/session binding, Drive scopes, token store, account access, folder picker or upload is implemented. No fake Connect button, success badge, verified endorsement or chat-connection inheritance. Actual integration needs a dedicated provider app, least-privilege consent, encrypted server token handling, disconnect/revoke and end-to-end tests; remains follow-up work. No existing account feature is reintroduced, no download/media/security behavior changed, and pending unrelated comments are excluded.

Tests cover EN/BN rendering, logo/card/status, internal details anchor, no credential form/provider auth link, desktop/mobile discovery, sitemap, HEAD and stylesheet availability/isolation. No real-device visual audit or production deployment performed.
