# Real account authentication

The `/account` interface now uses real `/api/auth` endpoints. The previous preview completion message is removed. The downloader remains public. This account does **not** sign into social platforms or grant access to private posts/comments.

## Deployment prerequisites

- Set `AUTH_DB_PATH` to an SQLite database **on a persistent disk**, for example `/var/data/accounts.sqlite3`. Back up the DB securely using SQLite backup tooling. Default development storage is `DATA_DIR/accounts.sqlite3`, which may be ephemeral on Render; the UI warns if an explicit DB path is missing. An explicit path alone does not prove the disk is durable.
- Use one host/shared persistent volume. Do not put this SQLite database on ephemeral serverless instances or assume replicas have the same accounts. Multi-host deployment requires a shared database migration.
- Serve over HTTPS. `AUTH_COOKIE_SECURE=true` is the default. Only local HTTP development should use `AUTH_COOKIE_SECURE=false`.
- Set `AUTH_PUBLIC_URL=https://your-real-site.example` for password reset links and allowed auth Origin. Never use a placeholder or an untrusted host. Trusted proxy configuration must match the hosting infrastructure.
- Configure `SMTP_HOST`, `SMTP_PORT` (default 587), `SMTP_FROM`, and optionally `SMTP_USER` / `SMTP_PASSWORD`. SMTP always upgrades with STARTTLS and validates certificates. Port 465 implicit TLS is not supported by this implementation.
- Without SMTP and a valid HTTPS public URL, reset requests return 503 with an explicit setup message. A configured mail request has a generic enumeration-resistant response; it is not a delivery receipt. Delivery failures are logged without recipient, reset token or SMTP credentials.

No production disk, SMTP account or deployment credentials are provisioned by this PR.

## Account behavior

- Registration validates unique normalized email/username, optional phone, minimum 12-character password and acceptance of terms. Email ownership is **not verified** at registration; these accounts must not be treated as verified identities.
- Passwords use random salts and scrypt (`N=32768, r=8, p=3`). Plaintext passwords are never stored. Tokens are 32 random bytes; only SHA-256 hashes are stored in the DB.
- Sessions: up to 12 hours without Remember me (browser-session cookie), or 30 days with it. Login rotates the current token; logout revokes it. HttpOnly, SameSite=Lax, Secure, host-only cookies carry session and CSRF secrets. Browser storage holds no auth token/password.
- Mutating requests require an allowed Origin plus a matching CSRF header/cookie. Auth attempts are rate limited in SQLite per IP and identity, with Retry-After responses. Reverse-proxy trust settings remain important.
- Reset links expire after 30 minutes and are single-use. The email puts the token in a URL fragment, removed immediately by the client before form use. Reset revokes all prior sessions.
- Password-confirmed account deletion cascades to sessions/reset links. Browser history, files on the device and server download jobs are not deleted.
- Expired DB rows are cleaned on the next auth DB access, not by a scheduled retention worker. Deployment backups may have separate retention policies.

## Verification

Automated backend tests cover actual registration/login/logout, password hashing, cookie flags, CSRF/origin rejection, validation, duplicate identities, rate limits, expiration, mocked SMTP reset delivery, single-use reset, session revocation and deletion. Real SMTP delivery and production durability must be verified after hosting configuration. Client tests use mocked auth responses to check UI state and CSRF headers; they do not prove production email delivery.
