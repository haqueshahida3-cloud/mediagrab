# API security and resource hardening

## Request handling

Small POST/PUT/PATCH request bodies are counted as they arrive, bounded by `MAX_JSON_BODY_KB` (default 64 KiB), and replayed to downstream parsing. An absent or understated Content-Length no longer bypasses this limit. Multipart/raw Media Tools uploads retain their separate streaming upload limit rather than being buffered by this middleware.

Duplicate Content-Length or Content-Length combined with Transfer-Encoding is rejected with 400 (`invalid_framing`). Invalid/oversized lengths return 413 (`too_large`); an enormous numeric header is rejected before integer conversion. Existing non-upload chunked requests without a length still return 411 (`length_required`). Disconnected bodies do not reach handlers. Edge servers must also reject ambiguous HTTP framing; ASGI middleware cannot repair a proxy's request parsing.

Early middleware responses now receive the same security headers, API no-store policy and HEAD body suppression as regular responses. Existing API error envelopes and route contracts remain unchanged. Static long-cache selection checks an actual nonempty `v` query parameter, not a substring such as `preview=1`.

## Rate limiter resource bounds

The per-process limiter tracks at most 10,000 keys by default (constructor override for tests/internal callers). New keys are denied while capacity is occupied rather than evicting active clients and resetting quotas. Expired entries are swept at most once a second on hits; the existing janitor also prunes. This caps client-key cardinality and avoids full-map scans on every new rejected key. Existing keys still receive their own quota. Queues remain bounded by the configured route request limit.

Expiry tracks each key's window: janitor cleanup no longer erases a still-live long-window quota after five minutes. Use a stable window/limit for each key namespace. Disabled limits do not allocate state. At capacity a legitimate new client may receive 429 until expiry; this is an intentional fail-closed availability tradeoff. This is not a shared/distributed limiter: each worker has separate state, and restarts clear it.

## Verification and remaining operational work

Offline regression tests cover framing, actual-byte caps, exact-limit body replay through real middleware, early security headers, disconnects, cache query matching, concurrent quotas, capacity/reclamation and long-window pruning. The complete Python suite is also run in a reconstructed deployment layout.

This is targeted hardening, not a security audit or a measured throughput claim. Configure reverse-proxy body/header limits, connection/read timeouts and trusted-proxy boundaries in production; use a shared limiter for multi-worker/global quotas and edge DDoS controls. No live load test, penetration test or deployment is performed by this change. Existing downloader/media functionality and platform access restrictions are unchanged.
