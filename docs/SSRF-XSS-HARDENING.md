# SSRF / XSS hardening and preview polish

## Server-side URL and image proxy boundaries

The URL validator rejects credentials, control characters, backslashes, scoped IPv6, nonstandard ports, local hostname suffixes and non-global DNS answers (including mixed public/private answers, CGNAT and mapped private IPv6). Standard HTTP(S) ports 80/443 remain supported. IPv6 tunnel transition addresses are rejected. Extractor entry URLs use this validation; this alone cannot guarantee the safety of every request made inside external extractors.

The signed `/api/thumb` image proxy no longer follows unchecked automatic redirects. It validates DNS answers on each hop, connects to a vetted literal IP, retains the original HTTP Host and TLS SNI/certificate identity, and stops after three redirects. Each hop gets an isolated HTTP client to avoid carrying cookies or reusing TLS sessions across original hosts on the same IP. Environment/application proxies are intentionally not used for these image requests, because a proxy could re-resolve the original destination outside this boundary. Signatures are still required; a signature is not treated as proof a destination is safe.

Image responses stream with an 8 MiB raw-byte cap (previously fully buffered before a 25 MiB check), a 25-second overall deadline and per-connect/read timeouts. Declared excessive sizes fail before reading; streamed overflow and HTTP content encodings are rejected. Only an explicit raster-image MIME allowlist is served: SVG/HTML/XML are blocked. Responses carry `nosniff` and a restrictive sandbox CSP for defense against mislabeled active content. The MIME allowlist is not an image-decoder authenticity check. No private-network or signed URL values appear in client-facing errors.

The first vetted address is used; there is no multi-address fallback. A CDN that requires an application proxy, nonstandard port, SVG or compressed HTTP response may no longer preview. Downloads and original-post links remain independent. This deliberately fails closed.

## Frontend XSS boundaries and usability

Dynamic result, gallery, thumbnail, queue and history image URLs plus original/download links are checked for HTTP(S) or root-relative URLs before HTML escaping. Executable schemes, credentials, protocol-relative hosts, controls and backslash normalization tricks are rejected. Creator cards retain text escaping and stricter URL checks. This is defense in depth, not a claim that all app DOM sinks have been audited.

Broken result images show an EN/BN text fallback instead of silently collapsing. Keyboard focus is more visible in result controls; loading/security error text does not promise that downloading will succeed. Existing playback controls and removal of Audio Balance are preserved. Asset cache versions are bumped.

## Verification and limits

Offline tests cover local/metadata/CGNAT/mapped IPs, ambiguous URLs, mixed DNS, pinned IP/Host/SNI behavior, redirect-to-private prevention, redirect loops and cross-host cookie isolation, content type/encoding/size restrictions, sandbox response headers and frontend executable URL rejection. These use mocked transports, not real DNS rebinding/TLS penetration tests. The full Python suite and targeted Node/DOM suites are also run.

This is targeted hardening, not a complete security audit. External yt-dlp/gallery-dl/native provider fetchers have their own networking stacks: the pinned transport is currently specific to the application image proxy. Production egress rules must block private, metadata and internal networks for *all* subprocesses and extractor traffic. Also deploy edge request/concurrency limits, trusted-proxy settings, dependency updates and monitoring. No live load test, whole-site XSS audit, penetration test or production deployment is claimed.
