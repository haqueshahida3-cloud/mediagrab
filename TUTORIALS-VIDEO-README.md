# Tutorial videos (MP4)

Drop your own walkthrough files here — **no code changes are needed.**

| What | Where | Naming |
| --- | --- | --- |
| Video | `static/video/tutorials/` | `facebook-tutorial.mp4`, `instagram-tutorial.mp4`, `tiktok-tutorial.mp4`, `twitter-tutorial.mp4` |
| Poster / thumbnail | `static/img/tutorials/` | `facebook-tutorial.svg` (or `.jpg`, `.png`, `.webp`, `.avif`) |
| Subtitles (optional) | `static/video/tutorials/` | `facebook-tutorial.en.vtt` |

In a flat-upload checkout, upload the files to the repository root with `<platform>-tutorial.<ext>`
and the build (`python unflatten.py`, also run by the Docker image) files them into the folders above.

Then point the card at the file in `content/tutorials.json`:

```json
{ "platform": "facebook", "video": "facebook-tutorial.mp4", "duration": "1:12" }
```

A bare filename resolves to `/static/video/tutorials/<filename>`; a path starting with `/` or an
absolute URL is used as-is. Keep videos self-hosted — the Content-Security-Policy allows
`media-src 'self' blob:` only. Leave `"video": ""` to show the polished "coming soon" state instead.

Recommended encode (fast start so playback begins before the file finishes downloading):

```bash
ffmpeg -i source.mov -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p \
       -c:a aac -b:a 128k -movflags +faststart facebook-tutorial.mp4
```

Full instructions: `docs/tutorials.md`.
