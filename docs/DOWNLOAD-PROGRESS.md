# Live format-row download monitoring

Adds an inline monitoring panel below the selected format ticket: circular indicator, linear bar, stage, percentage and server-provided speed/ETA/downloaded bytes when available. Uses existing rowJobs mapping and updateRowButtons polling updates; no new polling loop, overlay blocking controls or fake progress timer.

0 is a valid known transfer value. Transfer percentages clamp to 99 until the job explicitly finishes; only finished renders 100. Queued/preparing/processing or unknown totals are indeterminate, without aria-valuenow. Error/cancelled/paused retain their actual stage and stop indefinite motion. Downloads report server transfer/processing, not confirmation that the browser wrote a local file. Existing save/retry actions stay unchanged.

Progressbar semantics and reduced-motion/forced-colors/mobile styling included. No new backdrop filter. Tests cover the pure presentation model, zero/unknown/out-of-range progress, completion gate, telemetry and live row wiring. No production transfer, physical device or pixel/assistive-technology audit performed. Unrelated pending result-comments work excluded.
