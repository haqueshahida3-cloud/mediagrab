# API Engine X Ultra

- GET /api/v1/capabilities: contract discovery; no-store.
- POST /api/v1/media/batch-info: entries array of 1–5 InfoRequest objects. Results contain index and status (ok, duplicate, error). HTTP 429 aborts inspection.
- POST /api/v1/jobs/batch: entries array of 1–5 DownloadRequest objects. Results contain index and status (created, duplicate, error, not_submitted). Partial success is possible; never automatically replay submission.
- Both batch endpoints reject invalid array lengths with HTTP 422.
- Worker network failures may retry with bounded backoff. Upstream forbidden and rate_limited failures do not trigger outer automatic job retries. This does not guarantee source availability.

Run against staging: `API_BASE_URL=http://127.0.0.1:8000 python -m unittest discover -s tests -p test_api_engine_x_contract.py`.
