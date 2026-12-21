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

## Current Free Plan profile

Use two download slots and two extraction slots as the configured ceilings on the current 512 MiB instance. Adaptive download concurrency and the admission guard are enabled. Keep `TITAN_PERSISTENT_JOBS=0` until a durable disk is available. The active admission cap is 128 queued and running jobs. The configured ceilings can be observed in service configuration and authenticated admin metrics. Actual admission depends on current pressure.

Production smoke testing should use authorized media, check the public health revision before and after the run, and keep concurrent probes within the current slot ceiling. Validate saturation, memory pressure, process replacement and failed-deploy rollback with local fixtures or a separate authorized staging service. The verified platform and operation results are in the [release compatibility report](titan-platform-compatibility.md).

## Render CI gate

The current standalone service tracks `main` and its live auto-deploy mode is **On Commit**. An authorized operator can select **After CI Checks Pass** in the service's Render Settings and verify that the service reports `autoDeployTrigger: checksPass`. Render treats GitHub checks marked success, neutral or skipped as passing and does not deploy a commit when it detects zero checks or a failing check. Keep **CI** and **Titan X Regression** running on `main` and verify the exact release SHA in both results. [Render deploy settings](https://render.com/docs/deploys#configuring-auto-deploys)

This setting is for Render's ordinary Git-triggered deployment. The manually dispatched guarded rollback workflow described below expects the managed service's autonomous auto-deploy to be off.

## Render promotion and automatic rollback

Configure the GitHub environment `render-production` with secret `RENDER_API_KEY` and variable `RENDER_SERVICE_ID`. Keep Render autodeploy off for the managed service and use the protected `main` branch. Dispatch **Titan X Render Promotion** from `main` after both **CI** and **Titan X Regression** pass for that exact commit. The workflow serializes promotions, checks the current live baseline and submits the exact Git SHA to Render.

Render keeps serving the previous healthy release if a candidate fails before going live. Once Render reports the candidate live, the workflow verifies the new revision through `/api/health`, including FFmpeg availability. Three consecutive failed candidate probes can trigger an automatic rollback to the captured healthy deployment after Render confirms the same candidate is still live. A network-only or rate-limited health signal leaves the result inconclusive. An attempted rollback fails the workflow visibly even when the prior release is successfully restored. Job state stays on its existing disk during code rollback. Check Render and the GitHub job log before retrying a failed or inconclusive promotion.

The workflow has no PR or push deployment trigger. Use staging to exercise live Render promotion and rollback before using this workflow on production.

For a hosted rollback rehearsal, use an authorized separate Render service with its own environment and recent rollback-eligible baseline. Check eligibility in Render before triggering the rehearsal. A rollback creates a new deployment using a previous artifact and selected settings. It does not rewind every saved configuration value or recover ephemeral job files. Render Dashboard rollback disables auto-deploy. API rollback leaves the existing auto-deploy setting in effect. [Render rollback behavior](https://render.com/docs/rollbacks)

Render persistent disks are available on paid service plans. The Free Plan service uses ephemeral storage. With a disk attached later, set `DATA_DIR` to the actual mount path and verify the single-worker lock and retained jobs in staging before enabling persistence. Render stops the existing disk-backed instance before starting its replacement, so deployments with a disk can have a brief interruption. [Render persistent disk limitations](https://render.com/docs/disks#disk-limitations-and-considerations)

## YouTube reliability and downloader upgrades

The admin overview reports process-local YouTube extraction/download counts,
the last successful download, recent failure codes, and cooldown time.
The authenticated metadata probe checks one authorized YouTube video ID per
minute. It reports metadata and formats. Verify download, preview, and
audio/video integrity separately. Cookie presence does not establish validity.

YouTube 429 responses share one process-local cooldown across metadata and
downloads. Metadata returns HTTP 429 with `Retry-After` while the cooldown is
active. Job polling reports `upstream_cooldown` for affected queued downloads.
Repeated throttling increases the cooldown from 60 seconds to a maximum of
300 seconds. Public downloads can be unavailable when YouTube refuses access.

Downloader and challenge-package versions are pinned in requirements.txt.
Test upgrades in a dependency PR using the normal CI checks, then build the
container and confirm FFmpeg, FFprobe and Deno start. Use authorized media for
format, download, preview and audio/video playback checks before approval.
If an upgrade fails, retain the previous pins or revert the upgrade commit.
Do not change packages inside a running production instance.
