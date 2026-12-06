# "How to Download" video tutorials

A premium, glass-styled tutorial section sits **above the footer on every MediaGrab page** —
the landing page `/` and `/app`, `/tools`, `/platforms`, `/how-to-use`, `/faq`, `/about`,
`/contact`, `/feedback`, `/privacy`, `/terms`, `/dmca`, `/api-docs`. It is hidden on `/admin`,
the offline page and the 404 page, where it would only be noise.

Everything a non-developer needs is in **`content/tutorials.json`** (in a flat-upload checkout it
lives at the repository root as `tutorials.json`; the build moves it to `content/`). No template,
CSS or Python edit is needed to add, replace or reorder a tutorial. To keep the content somewhere
else (a mounted disk, for example) set `TUTORIALS_FILE=/path/to/tutorials.json`; `CONTENT_DIR`
overrides the default `content/` folder.

---

## 1. How it is put together

| Piece | Purpose |
| --- | --- |
| `content/tutorials.json` | The whole section: heading, intro, labels, card order, copy, poster and video paths. |
| `templates/_tutorials.html` | Server-renders the section + the glass `<dialog>` player. Included by `base.html` above the footer. |
| `static/css/tutorials.css` | Scoped `.mg-tut-*` layer that reuses the existing liquid-glass tokens and all four themes. |
| `static/js/tutorials.js` | Opens the modal, attaches the video only on demand, stops/rewinds on close, focus handling. |
| `static/img/tutorials/*` | Poster thumbnails (card covers). |
| `static/video/tutorials/*` | Your self-hosted MP4 / WebM walkthroughs. |
| `app/pages.py` → `_tutorial_data()` | Reads, validates and localizes the JSON on each render. It also classifies each `video` as YouTube, Google Drive, a direct media file or unsupported, so the player always picks the right element. A missing/broken file hides the section instead of breaking a page. |

The section is **server-rendered first** (so cards are visible, crawlable and usable before any
JavaScript runs) and then progressively enhanced. If JS never loads, the cards and copy are still
there and a `<noscript>` line points people at the written guide.

---

## 2. Add or replace a video (no code)

1. **Choose a source.** Any of these work, with no code change:
   * a YouTube link — `watch?v=…`, `youtu.be/…`, `/shorts/…`, `/live/…` or `/embed/…`;
   * a Google Drive share link — `drive.google.com/file/d/<id>/view` (opens Drive's preview player);
   * a direct MP4/WebM/OGG/M4V/MOV file — self-hosted (`<platform>-tutorial.mp4`) or any HTTPS URL.
2. **Optional: add a thumbnail.** Name it `<platform>-tutorial.jpg` (or `.svg`, `.png`, `.webp`, `.avif`), or point `poster` at any image URL. A YouTube video can also run without one.
3. **Open `tutorials.json`** and fill in the card:

   ```json
   {
     "id": "facebook",
     "platform": "facebook",
     "name": { "en": "Facebook", "bn": "ফেসবুক" },
     "title": {
       "en": "How to download videos, Reels and photos",
       "bn": "ভিডিও, রিল ও ছবি ডাউনলোড করবেন কীভাবে"
     },
     "description": {
       "en": "Copy a link to a Facebook video, Reel or photo post, paste it into MediaGrab, then save the genuine quality or every original photo.",
       "bn": "Facebook ভিডিও, রিল বা ফটো পোস্টের লিংক কপি করে MediaGrab-এ পেস্ট করুন — তারপর আসল কোয়ালিটি বা সব অরিজিনাল ছবি সেভ করুন।"
     },
     "poster": "facebook-tutorial.jpg",
     "poster_alt": "Facebook video tutorial thumbnail",
     "video": "facebook-tutorial.mp4",
     "duration": "1:12"
   }
   ```

4. Deploy / rebuild. That is it.

**Path rules**

* `"video": "facebook-tutorial.mp4"` → `/static/video/tutorials/facebook-tutorial.mp4`
* `"poster": "facebook-tutorial.jpg"` → `/static/img/tutorials/facebook-tutorial.jpg`
* `"/static/video/tutorials/my-own-name.mp4"` → used exactly as written
* `"video": ""` → the card shows a polished **coming soon** state, never a fake video
* `"video": "https://youtu.be/VIDEO_ID"` → privacy-enhanced YouTube embed
  (`youtube-nocookie.com`, `rel=0`, `playsinline=1`; never autoplays)
* `"video": "https://drive.google.com/file/d/FILE_ID_VIEW"` → Drive preview embed
* `"video": "https://cdn.example.com/facebook.mp4"` → native `<video>` player (CSP allows HTTPS media)
* anything else (a page, a playlist without a video id, a malformed YouTube id) → the modal shows an
  honest **“This video can’t play here”** message with *Open in a new tab*

**Flat-upload checkouts** (this repository) keep source files at the root. Upload the video as
`facebook-tutorial.mp4` and the poster as `facebook-tutorial.jpg`; `python unflatten.py` — run by
CI and by the Docker image — files them into `static/video/tutorials/` and `static/img/tutorials/`.
A re-uploaded file with the same name replaces the previous one and the log says so.

**Hosting note:** self-hosted files still give the fastest, most private playback, but they are no
longer required. The CSP allows `media-src 'self' blob: https:` and `img-src … https:`, and permits
frames only from `youtube-nocookie.com`, `youtube.com`, `drive.google.com` and `docs.google.com`.
Nothing is requested until a visitor opens a card — no YouTube/Drive frame, no media request, and
never an autoplay. The only host contacted is the one you configure.

**Encoding:** MP4 (H.264 + AAC) with `-movflags +faststart` plays everywhere and starts instantly:

```bash
ffmpeg -i source.mov -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p \
       -c:a aac -b:a 128k -movflags +faststart facebook-tutorial.mp4
```

---

## 3. The JSON structure

```jsonc
{
  "version": 2,
  "enabled": true,                 // false = hide the section everywhere
  "eyebrow": { "en": "Video tutorials", "bn": "ভিডিও টিউটোরিয়াল" },
  "title":   { "en": "How to Download – Video Tutorials", "bn": "…" },
  "intro":   { "en": "…", "bn": "…" },
  "featured": {                    // optional wide "start here" intro card
    "id": "intro",
    "platform": "other",
    "name":  { "en": "Quick start", "bn": "কুইক স্টার্ট" },
    "title": { "en": "MediaGrab in 60 seconds", "bn": "…" },
    "description": { "en": "…", "bn": "…" },
    "poster": "intro-tutorial.svg",
    "video": "https://youtu.be/VIDEO_ID",
    "duration": "1:04"
  },
  "labels": {                      // every on-screen label (fallbacks exist in the template)
    "watch":       { "en": "Watch Tutorial", "bn": "টিউটোরিয়াল দেখুন" },
    "soon":        { "en": "Coming soon", "bn": "শীঘ্রই আসছে" },
    "close":       { "en": "Close tutorial", "bn": "…" },
    "guide":       { "en": "Read the 3-step guide", "bn": "…" },
    "emptyTitle":  { "en": "Tutorial video coming soon", "bn": "…" },
    "emptyText":   { "en": "…", "bn": "…" },
    "hint":        { "en": "Press play to start. Tutorials never autoplay.", "bn": "…" },
    "loading":     { "en": "Loading video…", "bn": "…" },
    "errorTitle":  { "en": "This video couldn’t load", "bn": "…" },
    "errorText":   { "en": "Check your connection or the video link, then try again.", "bn": "…" },
    "unsupportedTitle": { "en": "This video can’t play here", "bn": "…" },
    "unsupportedText":  { "en": "Open the link in a new tab instead.", "bn": "…" },
    "retry":       { "en": "Try again", "bn": "…" },
    "openTab":     { "en": "Open in a new tab", "bn": "…" },
    "featuredTag": { "en": "Start here", "bn": "…" }
  },
  "cards": [ /* one object per platform, in display order */ ]
}
```

* Every text field accepts either a plain string or a `{"en": "…", "bn": "…"}` map. For the other
  six languages the media/downloader UI translates itself, and the section falls back to English
  (exactly like the rest of the template copy).
* `platform` must be one of: `youtube`, `facebook`, `instagram`, `twitter`, `tiktok`, `vimeo`,
  `reddit`, `dailymotion`, `soundcloud`, `pinterest`, `threads`, `twitch`, `linkedin`, `snapchat`,
  `bilibili`, `other`. It drives the brand icon + accent colour.
* `duration` is optional; when present it is shown on the thumbnail and in the player header.
* `poster_alt` is optional and falls back to the card title.
* Cards are rendered in array order — reorder the array to reorder the grid.
* Remove a card from `cards` to remove it from the site.
* `featured` is optional and is **only rendered when it has a video**. It spans the full width above
  the four cards, so adding it cannot create another dead “coming soon” button.

### Add a fifth platform

Append a card with any supported `platform` value. The grid adapts automatically (4 → 2 → 1 column
as space runs out); for a brand-new icon, add the glyph to `static/js/icons.js` (`BRAND`) and make
sure `pages.py`'s `TUTORIAL_PLATFORMS` includes its name.

---

## 4. Design + behaviour guarantees

* **Liquid glass** — the cards reuse `--panel`/`--surface-*`, `--glass-blur`, `--sheen`, `--edge`
  and the gradient accents, so dark, light, AMOLED and gray themes all work without extra CSS.
* **Four responsive cards** — 4 columns on wide screens, 2 on tablets, 1 on phones. Each has a
  platform badge, poster thumbnail, play button, title, one-line description and *Watch Tutorial*.
* **Glass player modal** — a native `<dialog>` with blurred `::backdrop`, header (platform icon,
  title, close), video stage and footer (description, hint, link to the written guide). YouTube and
  Drive use a 16:9 iframe; files use the native `<video controls playsinline>` player.
* **Loading + failure states** — a spinner overlays the stage while the source loads (20 s safety
  timeout). A 404, a blocked embed, a bad YouTube id or an unsupported URL swaps in a glass error
  panel with *Try again* and *Open in a new tab*; the modal never sits on a silent black box.
* **No autoplay** — there is no `autoplay` attribute, no `autoplay=1` in the embed, and the script
  never calls `.play()`. The visitor's play press is the only start; audio does not leak behind a
  closed modal because closing pauses the file and resets the iframe to `about:blank`.
* **Accessible controls** — native `<video controls playsinline>` (keyboard, captions, fullscreen,
  volume all work), a labelled close button, labelled cover buttons with `aria-haspopup="dialog"`,
  focus moved into the player and restored to the trigger on close, Esc/backdrop dismissal, and a
  focus-trap fallback for browsers without `<dialog>`.
* **Performance** — posters use `loading="lazy" decoding="async" width/height` (no layout shift);
  the video element ships with `preload="none"` and **no `src`**, and the iframe has **no `src`**,
  until a card is opened. Only then does the file/embed load (`preload="metadata"`) — the page never
  downloads a video up front. Closing releases both again.
* **Bilingual** — English and Bengali copy ship in the JSON; UI labels fall back gracefully.

---

## 5. Quick checks

```bash
python -m pytest -q test_tutorials.py       # structure, rendering, assets, a11y hooks
python unflatten.py                         # flat checkout → templates/static/app layout
```

To preview: open `/app` (or any page) and scroll to the section above the footer.

---

## 6. Troubleshooting

**The live site still says “Tutorial video coming soon”.**
That is the honest empty state: the deployed `content/tutorials.json` has `"video": ""` for those cards.
Check the file in the deployed commit (not just your local copy), and check whether the server sets
`TUTORIALS_FILE` to a different JSON file. The section deliberately never substitutes a random video.
Set one of the sources from §2 and redeploy.

**A YouTube link shows “This video can’t play here”.**
Use a link that points at one video: `watch?v=…`, `youtu.be/…`, `/shorts/…`, `/live/…` or `/embed/…`.
A channel, a playlist, a search page or a malformed 11-character id cannot be embedded. The error
panel's *Open in a new tab* still reaches the link. Private/age-restricted videos will also refuse to
embed; make the video public or unlisted-embeddable.

**The video is on Google Drive.**
Use the normal share link (`drive.google.com/file/d/<id>/view`). The viewer must have permission to
view it; “Anyone with the link” is the simplest setting for a public tutorial. Drive's preview player
is used rather than the native `<video>`.

**An MP4 does not play.**
H.264 + AAC in an `.mp4` container is the safest combination (see the ffmpeg command above). A `.mov`
with an unusual codec, an `.mkv`, or a URL that does not end in a media extension (and has no
`?format=mp4`) is not treated as a playable file. The error panel reports it instead of a black box.

**The intro card is missing.**
`featured` is only rendered once it has a `video`. Fill in `featured.video` (YouTube, Drive or a file)
and it appears full-width above the four platform cards.
