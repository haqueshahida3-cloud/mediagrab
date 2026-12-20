# MediaGrab Titan X release compatibility

Verification date: 20 December 2026. Production ran on one Render Free instance. [MediaGrab production](https://mediagrab-ws9w.onrender.com/app)

| Release identity | Verified value |
| --- | --- |
| Git revision | `2060f4a60806db1fdbfc38a48f7256bbb5399689` |
| Render deployment | `dep-dcjll9e1egvs73c3h750` |
| Release checks | GitHub CI and Titan X Regression passed for the deployed commit |
| Production worker ceilings | Two downloads and two metadata extractions |
| Storage | Ephemeral. Durable job recovery disabled. |

## All 14 declared platforms

The live `GET /api/config` returned these fourteen keys. The results below apply to the specific media sampled. Video and audio integrity were checked with FFprobe and a full FFmpeg audio decode. For each completed sample, the signed thumbnail returned HTTP 200, the completed inline media endpoint returned a 206 byte range, and Chrome's media element advanced playback without reporting an error. The four completed source records did not advertise direct CDN previews. The local preview UI regression also passed.

| Platform | API key | Observed result |
| --- | --- | --- |
| YouTube | `youtube` | Download verified on authorized media. 640×360 H.264, AAC, 260.76 s. One extractor format and a 360p option returned. Thumbnail and inline range passed. |
| Facebook | `facebook` | Download verified on authorized media. Selected option `716` from the 720p bucket, actual output 716×1274 AV1 with AAC, 24.04 s. Nine extractor formats. Thumbnail and inline range passed. |
| Instagram | `instagram` | Download verified on authorized media. Selected option `716` from the 720p bucket, actual output 716×1274 VP9 with AAC, 21.39 s. Twelve extractor formats. Thumbnail and inline range passed. |
| X / Twitter | `twitter` | Declared. Authorized test media still needed. |
| TikTok | `tiktok` | Download verified on authorized media. 576×1024 H.264, AAC, 12.61 s. Six extractor formats and both 720p and 576p options returned. Thumbnail and inline range passed. |
| Vimeo | `vimeo` | An openly licensed sample reached `/api/info` and returned HTTP 400 `login_required`. Further download and preview checks remain open. [Sample](https://vimeo.com/153570469) · [Creator licensing note](https://studio.blender.org/blog/caminandes-3-caminandes-on-creative-commons-blog/) |
| Dailymotion | `dailymotion` | Declared. The proposed production test was blocked before execution because the link was discovered through search and had no user authorization for the live download. |
| SoundCloud | `soundcloud` | Declared. Authorized test media still needed. |
| Pinterest | `pinterest` | Declared. Authorized test media still needed. |
| Threads | `threads` | Declared. Authorized test media still needed. |
| Twitch | `twitch` | Declared. Authorized test media still needed. |
| LinkedIn | `linkedin` | Declared. Authorized test media still needed. |
| Snapchat | `snapchat` | Declared. Authorized test media still needed. |
| Bilibili | `bilibili` | Declared. Authorized test media still needed. |

The YouTube and TikTok outputs were previously completed on the same live deployment and were fetched and decoded again for this check. User-provided test URLs, job IDs and media files are excluded from this public repository report.

## Controlled production check

The production queue had no running or waiting jobs before the test. A single batch submitted the two authorized Instagram and Facebook links, and polling observed both jobs active. Both jobs finished. The batch request returned HTTP 200 in 3.13 seconds from the verification runner. The resulting 3.97 MB and 0.40 MB files were each downloaded and verified. The window from batch submission through file checks was 04:53:07–04:53:33 UTC. Render's available 30-second memory samples around the test were approximately 172–177 MiB out of 512 MiB. Sampled memory does not capture every short-lived peak.

An invalid download quality returned HTTP 400 and a missing job returned HTTP 404. The inspected live OpenAPI document contained 53 distinct operation IDs. Local tests covered bounded queues, memory protection and rollback policy without forcing those failures on production. The full Python regression suite passed 749 tests, including the local HTTP contract suite.

## Release limitations

- Render auto-deploy was **On Commit** during verification. Applying **After CI Checks Pass** requires an authorized Render operator session. The manually dispatched promotion workflow already checks both named GitHub workflows for the release SHA.
- The workspace had no separate MediaGrab hosted staging service. The local rollback emulator restored a captured baseline after a failed candidate. An actual Render rollback remains untested.
- The current Free service has ephemeral storage and durable recovery is disabled. A hosted recovery test requires a supported persistent disk and an authorized staging service.
- Codec support varies across client devices. The Facebook and Instagram outputs used AV1 and VP9 respectively. FFmpeg decoded AAC audio and Chrome played both previews. Other browsers and devices were outside this sample.

See [API Engine X Ultra](api-engine-x-ultra.md) and the [Titan X operations runbook](titan-operations.md).
