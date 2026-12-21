# Mobile login preview
Set `MOBILE_LOGIN_ENABLED=1` and `MOBILE_LOGIN_PREVIEW=1` in the preview service. Mobile visitors to / or /landing are redirected to /login, then /app after authentication. Existing desktop routes, downloader /app and public media APIs are unchanged. The standalone /reels page is retired: /reels keeps the login gate and otherwise redirects to /app. This is an opt-in feature, not a global security boundary.
The free Render instance's filesystem is ephemeral. Use test credentials, not real passwords. The accounts database is at MOBILE_AUTH_DATA_DIR/mobile-auth/accounts.sqlite (defaults to the existing DATA_DIR). Public registration requires verified-email implementation before switching off preview mode. Production account data requires persistent storage and a security review.
Optional OAuth: configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and the authorized redirect URI <public-origin>/api/mobile-auth/google/callback. Google identities are separate from password identities. Password reset delivery: configure RESEND_API_KEY and MAIL_FROM (verified sender). Neither provider is configured by default.
The login origin defaults to MOBILE_AUTH_ORIGIN, RENDER_EXTERNAL_URL, PUBLIC_BASE_URL, or the request base URL. Configure an explicit HTTPS origin for production.

## Brevo (optional alternative to Resend)
Create a Brevo account on its Free plan and verify the sender email in its sender settings. Transactional sending must be enabled on the account. Set these in Render's Environment settings (never commit the key):
- MOBILE_AUTH_MAIL_PROVIDER=brevo
- BREVO_API_KEY=<private API key>
- BREVO_SENDER_EMAIL=<verified sender email address, without display name>
The default provider remains resend; existing settings still work. Without credentials the selected provider is not ready. A successful API request does not guarantee inbox delivery. Brevo may rewrite unauthenticated free sender addresses; verify actual delivery with a test recipient. Keep preview mode enabled until persistent account storage and email verification are implemented.

Google OAuth Web application: use authorized JavaScript origin https://mediagrab-ws9w.onrender.com and redirect URI https://mediagrab-ws9w.onrender.com/api/mobile-auth/google/callback. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET privately in Render. Configure required consent-screen details and authorized test users where applicable. No paid hosting is required for the preview.
