# API Engine X Ultra

- GET /api/v1/capabilities: contract discovery; no-store.
- POST /api/v1/media/batch-info: entries array of 1–5 InfoRequest objects. Results contain index and status (ok, duplicate, error). HTTP 429 aborts inspection.
- POST /api/v1/jobs/batch: entries array of 1–5 DownloadRequest objects. Results contain index and status (created, duplicate, error, not_submitted). Partial success is possible; never automatically replay submission.
- Both batch endpoints reject invalid array lengths with HTTP 422.
- Worker network failures may retry with bounded backoff. Upstream forbidden and rate_limited failures do not trigger outer automatic job retries. This does not guarantee source availability.

## Discover, preview and download media

| Request | Response and client behavior |
| --- | --- |
| `GET /api/config` | The `platforms` array exposes Facebook, Instagram, YouTube, TikTok and X (Twitter). It is also available from `/api/v1/capabilities`. `max_concurrent_downloads` is the configured ceiling. Use the authenticated Titan dashboard for effective worker capacity. |
| `POST /api/info` | Send `{"url":"…","playlist":false}` to inspect a public link. For a single video or audio item, read the `video` and `audio` arrays for selectable options. For photo or mixed posts, use the items returned by the gallery response. |
| `POST /api/formats` | Send `{"url":"…"}` to obtain extractor format metadata, including codecs, dimensions and size estimates when known. A returned format `id` is an upstream extractor identifier. Use the selected option's `id` from `/api/info` as the download `quality`. |
| `POST /api/download` | Send the URL, `kind` and selected `quality`. Add `items` for a gallery selection where applicable. Save the returned job ID and poll its status. An accepted response can represent a queued job. |
| `GET /api/jobs/{job_id}` | Read `status`, `stage` and progress while the worker runs. Read `error_code` and `error` when the job fails. Use `file_url` after `finished`. |
| `GET /api/jobs/{job_id}/file` | Download the completed output. Use `?inline=1` for an inline response. Byte ranges return HTTP 206 when satisfiable. HTTP 404 means the job is missing or expired, 409 means the file is still unavailable, and 410 means previously completed output is missing. |

A format choice can represent an exact video resolution, an audio preset or `best`. When possible, compare the completed job's codec and dimensions with the selected option. Size estimates remain estimates until the file is produced.

The `thumbnail` field can provide a signed same-origin image URL. The optional `preview_url` is a direct source preview only when the server finds a permitted progressive file. Some sources rely on the platform player or finished-file preview. A null `preview_url` is a supported result. Finished-file range playback and direct source preview are separate paths.

Unsupported domains return HTTP 400 with `invalid_url`. Batch requests report this per entry. Invalid video quality returns HTTP 400. Schema validation, such as an empty or oversized batch, returns HTTP 422. HTTP 429 can indicate a request rate limit or saturated queue. A source can also fail after job acceptance. Poll the job, show its reported error, and wait for an explicit retry action. Avoid automatic batch replay after a timeout, because individual jobs may already have been accepted.

Run against staging: `API_BASE_URL=http://127.0.0.1:8000 python -m unittest discover -s tests -p test_api_engine_x_contract.py`.

### YouTube extraction cooldown

Metadata endpoints can return HTTP 429 with `rate_limited` on upstream
YouTube throttling or `upstream_cooldown` during the shared cooldown.
Both include `Retry-After` in seconds. Wait at least that long before
sending another YouTube metadata request.
