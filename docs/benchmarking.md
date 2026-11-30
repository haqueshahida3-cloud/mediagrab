# Benchmarking the download experience (3.4.0)

Every performance statement in `CHANGELOG.md` for 3.4.0 comes from one of the harnesses below, run on the
same machine against the same sources. Nothing here needs access to YouTube/Instagram/etc. — the
platform-facing stages are measured through the real code paths but with local fixtures, so the numbers
are reproducible anywhere.

## 1. Backend / API — `bench.py`

Measures the endpoints the downloader polls, plus a full local FFmpeg pipeline.

```bash
cd app-root                       # the tree that has app/ (run unflatten.py first on a flat upload)
python bench.py --label before --json bench_before.json
# ... deploy the change ...
python bench.py --label after  --json bench_after.json
```

Covered: `/api/info` validation latency, `/api/health`, `/api/config`, `/api/jobs` (6 jobs, exact byte
count returned), `/api/jobs/{id}`, `Range` download, `HEAD` download, `/app` page render, and an
upload → probe → convert → download pipeline with real FFmpeg.

## 2. Queue rendering — `harness/renderbench.mjs`

Head-to-head: loads the previous release's `static/js/app.js` and the new one in separate jsdom windows,
pushes an identical stream of job updates through the real `onJobUpdate` path, and reports the
synchronous main-thread time per tick.

```bash
BASE=http://127.0.0.1:8000 VARIANT=3.1.1 node harness/renderbench.mjs
BASE=http://127.0.0.1:8000 VARIANT=3.4   node harness/renderbench.mjs
```

Measured 2026-11-30 (median of 3 runs × 60 ticks):

| Active jobs | 3.1.1 per tick | 3.4 per tick | Change |
| --- | --- | --- | --- |
| 1 | 2.93 ms | 2.88 ms | 1.02× |
| 3 | 7.78 ms | 5.22 ms | 1.49× |
| 8 | 19.65 ms | 11.66 ms | 1.69× |

## 3. Behaviour tests — `harness/*.mjs`

| Script | Proves |
| --- | --- |
| `reqlayer.mjs` | a superseded `/api/info` is actually aborted; duplicate submits send one request; a repeated URL costs zero requests |
| `dedupe.mjs` | triple-clicking a download creates one job; a different quality is a new job; poll cadence adapts (900/2000/4000 ms) |
| `rendertest.mjs` | the progress bar and thumbnail nodes survive ticks (so the CSS transition runs); a status change reshapes the card |
| `check.mjs` | every module still loads with no console errors and the nav/menu/search/drawer still work |

## What is *not* measured here

- Real throughput, time-to-first-byte and FFmpeg merge time on live platform sources.
- Real-device frame times (no headless browser in the build environment; jsdom measures main-thread cost,
  not paint).
- Memory under load on a 512 MB instance.

Those require a machine with platform egress and a real browser; they are listed as unverified rather than
estimated.
