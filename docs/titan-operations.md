# Titan X operations and API

## Download admission

The default worker count is `MAX_CONCURRENT_DOWNLOADS`. `TITAN_DYNAMIC_CONCURRENCY=1` samples cgroup v2 memory at startup and every two seconds. At 80% or higher it limits new work to one concurrent job. At 95% or higher it stops dispatching new jobs. At 70% or lower it restores the configured worker count. Between 71% and 79% capacity stays reduced after pressure. When a cgroup memory limit or reading is unavailable, adaptive mode uses one slot. Active jobs keep running when capacity shrinks. These are download worker slots. Metadata extraction keeps its separate limits.

`TITAN_MEMORY_GUARD=1` enables the existing worker-side 95% memory guard in fixed mode. Adaptive mode also checks that threshold at the start of each worker attempt. The worker still checks free disk space using `MIN_FREE_DISK_MB`. The dispatcher admits at most `TITAN_MAX_PENDING_JOBS` queued and running jobs combined (default 128, clamped to 1–256). It also enforces the existing per-client cap and a maximum of 1,024 retained job records.

## Persistent recovery

Set `TITAN_PERSISTENT_JOBS=1` and mount a persistent disk at the configured `DATA_DIR` to survive instance replacement. Use one Linux service instance per data directory. In durable mode the container entrypoint starts one Uvicorn worker even if the platform sets a higher worker count. Startup fails if another process holds the journal lock. With an ephemeral filesystem, recovery only works for restarts that preserve that filesystem.

SQLite checkpoints live in the private `DATA_DIR/titan` directory. Job IDs, source URLs, executed options, client addresses and output metadata follow the existing job retention rules. Protect this directory and its backups. Paused jobs keep their partial data and can resume explicitly. Finished jobs retain their original IDs and files until the usual expiry if the files are valid and present. Queued or in-flight jobs surface as failed with `error_code: interrupted` after a restart. They require explicit retry, which clears incomplete output before starting, or a fresh upload for conversion jobs. Jobs created before persistence was enabled have no checkpoint.

## API contract

| Endpoint | Titan X behavior |
| --- | --- |
| `GET /api/health` | HTTP 200 includes `status`, `ffmpeg`, and `revision`. `revision` is a string containing the Render Git commit SHA, or an empty string without it. |
| `POST /api/download` | HTTP 429 with `code: queue_full` when the global queue or retained-job cap is full. Existing rate limits also use HTTP 429. HTTP 503 with `code: job_storage_unavailable` if the queue checkpoint cannot be saved. |
| `GET /api/jobs/{job_id}` | The original ID can return HTTP 200 with `status: error`, `error_code: interrupted`, and `retryable: true` for interrupted downloads, or `retryable: false` for interrupted conversions. Unknown or expired IDs return HTTP 404. |
| `POST /api/jobs/{job_id}/retry` | HTTP 200 returns the existing job after accepting a retry. HTTP 409 with `code: not_retryable` when the job cannot be retried. HTTP 429 with `code: queue_full` when admission is saturated. |
| `GET /api/admin/overview` | HTTP 200 requires the admin session cookie. The response sends `Cache-Control: no-store`. HTTP 401 means an admin login is required. HTTP 404 means admin is disabled. |

The admin overview adds these fields inside `titan`.

| Field | Meaning |
| --- | --- |
| `platform_downloads` | Per-platform download success and failure counts and success percentage. |
| `recent_error_codes` | Counts by code in the bounded recent error log. |
| `timing_seconds` | Total seconds observed by each instrumented subsystem. |
| `scope` | `process_lifetime`. |
| `concurrency.adaptive`, `concurrency.memory_guard` | Whether adaptive concurrency and the independent worker memory guard are configured. |
| `concurrency.maximum`, `concurrency.effective`, `concurrency.running`, `concurrency.pending`, `concurrency.queue_limit` | Configured workers, current permitted workers, reserved worker slots, waiting jobs, and queue capacity. |
| `concurrency.memory_percent` | Last sampled cgroup usage as an integer percent in adaptive mode, or null when unavailable. |
| `recovery.enabled`, `recovery.restored`, `recovery.journal_errors` | Whether persistence is active, records recovered during startup, and failed journal writes. |

## Render promotion and automatic rollback

Configure the GitHub environment `render-production` with secret `RENDER_API_KEY` and variable `RENDER_SERVICE_ID`. Keep Render autodeploy off for the managed service and use the protected `main` branch. Dispatch **Titan X Render Promotion** from `main` after both **CI** and **Titan X Regression** pass for that exact commit. The workflow serializes promotions, checks the current live baseline and submits the exact Git SHA to Render.

Render keeps serving the previous healthy release if a candidate fails before going live. Once Render reports the candidate live, the workflow verifies the new revision through `/api/health`, including FFmpeg availability. Three consecutive failed candidate probes can trigger an automatic rollback to the captured healthy deployment after Render confirms the same candidate is still live. A network-only or rate-limited health signal leaves the result inconclusive. An attempted rollback fails the workflow visibly even when the prior release is successfully restored. Job state stays on its existing disk during code rollback. Check Render and the GitHub job log before retrying a failed or inconclusive promotion.

The workflow has no PR or push deployment trigger. Use staging to exercise live Render promotion and rollback before using this workflow on production.
