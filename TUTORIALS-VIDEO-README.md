# Tutorial videos (MP4, WebM, YouTube or Drive)

The wide **YouTube** card is the featured walkthrough; Facebook, Instagram, TikTok and X sit below
it. Cards without a video show the exact **Tutorial Video Coming Soon** panel and are not buttons.
Point a card at a video — **no code changes are needed.** Four source types are supported:

| Source | Put this in `"video"` | Player |
| --- | --- | --- |
| YouTube | `https://youtu.be/VIDEO_ID` (or a `watch?v=…`, `/shorts/…`, `/live/…` link) | Privacy-enhanced `youtube-nocookie.com` iframe, `autoplay=1` on open |
| Google Drive | `https://drive.google.com/file/d/FILE_ID/view` | Drive preview iframe |
| Self-hosted file | `facebook-tutorial.mp4` (or `/static/video/tutorials/…`) | Native `<video controls playsinline>` |
| Any direct file URL | `https://cdn.example.com/facebook-tutorial.mp4` | Native `<video controls playsinline>` |

Accepted file extensions: `.mp4`, `.webm`, `.ogv`, `.ogg`, `.m4v`, `.mov`. Anything else (a page, a
YouTube playlist without a video id, a malformed link) gets a clear error panel with **Open in a new
tab** instead of a silent black box.

## Self-hosted files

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
absolute URL is used as-is. Leave `"video": ""` to show the exact “Tutorial Video Coming Soon” panel
instead — the card becomes static (no button, no player) and never substitutes a fake video.

The full-width YouTube card is the `"featured"` object at the top level of the JSON. It renders even
before it has a video; set `"video"` or the `TUTORIAL_YOUTUBE_URL` environment variable to make it
playable without touching the template.

## Hosting + privacy

* Nothing is fetched until a visitor opens a card: no iframe `src` and no `<video> src`. YouTube then
  gets `autoplay=1` (and the iframe `allow="autoplay"`) from that explicit click; if the browser
  blocks it, YouTube's play button and the *Open on YouTube* link are visible.
* Self-hosted files are served by MediaGrab itself. The CSP is
  `media-src 'self' blob: https:` / `img-src 'self' data: blob: https:` and allows frames only from
  `youtube-nocookie.com`, `youtube.com`, `drive.google.com` and `docs.google.com`.
* Closing the player pauses the file and resets the iframe to `about:blank`.

## Recommended encode (fast start so playback begins before the file finishes downloading)

```bash
ffmpeg -i source.mov -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p \
       -c:a aac -b:a 128k -movflags +faststart facebook-tutorial.mp4
```

Full instructions: `docs/tutorials.md`.
