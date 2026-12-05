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
| `static/video/tutorials/*` | Your MP4 (or WebM) walkthroughs. |
| `app/pages.py` → `_tutorial_data()` | Reads, validates and localizes the JSON on each render. A missing/broken file hides the section instead of breaking a page. |

The section is **server-rendered first** (so cards are visible, crawlable and usable before any
JavaScript runs) and then progressively enhanced. If JS never loads, the cards and copy are still
there and a `<noscript>` line points people at the written guide.

---

## 2. Add or replace a video (no code)

1. Name the file `<platform>-tutorial.mp4`, e.g. `facebook-tutorial.mp4`.
2. Put a matching thumbnail next to it: `facebook-tutorial.jpg` (or `.svg`, `.png`, `.webp`, `.avif`).
3. Open `tutorials.json` and fill in the card:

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

**Flat-upload checkouts** (this repository) keep source files at the root. Upload the video as
`facebook-tutorial.mp4` and the poster as `facebook-tutorial.jpg`; `python unflatten.py` — run by
CI and by the Docker image — files them into `static/video/tutorials/` and `static/img/tutorials/`.
A re-uploaded file with the same name replaces the previous one and the log says so.

**Hosting note:** tutorial media must be served by MediaGrab itself. The site's CSP is
`media-src 'self' blob:` / `img-src 'self' data: blob:`, so a video on a third-party CDN will be
blocked by the browser (deliberately — no external calls, no tracking).

**Encoding:** MP4 (H.264 + AAC) with `-movflags +faststart` plays everywhere and starts instantly:

```bash
ffmpeg -i source.mov -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p \
       -c:a aac -b:a 128k -movflags +faststart facebook-tutorial.mp4
```

---

## 3. The JSON structure

```jsonc
{
  "version": 1,
  "enabled": true,                 // false = hide the section everywhere
  "eyebrow": { "en": "Video tutorials", "bn": "ভিডিও টিউটোরিয়াল" },
  "title":   { "en": "How to Download – Video Tutorials", "bn": "…" },
  "intro":   { "en": "…", "bn": "…" },
  "labels": {                      // every on-screen label (fallbacks exist in the template)
    "watch":       { "en": "Watch Tutorial", "bn": "টিউটোরিয়াল দেখুন" },
    "soon":        { "en": "Coming soon", "bn": "শীঘ্রই আসছে" },
    "close":       { "en": "Close tutorial", "bn": "…" },
    "guide":       { "en": "Read the 3-step guide", "bn": "…" },
    "emptyTitle":  { "en": "Tutorial video coming soon", "bn": "…" },
    "emptyText":   { "en": "…", "bn": "…" },
    "hint":        { "en": "Press play to start. Tutorials never autoplay.", "bn": "…" }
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
  title), video stage and footer (description, hint, link to the written guide).
* **No autoplay** — there is no `autoplay` attribute and the script never calls `.play()`. The
  visitor's play press is the only start; audio does not leak behind a closed modal because
  closing pauses, rewinds and detaches the source.
* **Accessible controls** — native `<video controls playsinline>` (keyboard, captions, fullscreen,
  volume all work), a labelled close button, labelled cover buttons with `aria-haspopup="dialog"`,
  focus moved into the player and restored to the trigger on close, Esc/backdrop dismissal, and a
  focus-trap fallback for browsers without `<dialog>`.
* **Performance** — posters use `loading="lazy" decoding="async" width/height` (no layout shift);
  the video element ships with `preload="none"` and **no `src`** until a card is opened, so the
  page never downloads a video up front. Closing releases the file again.
* **Bilingual** — English and Bengali copy ship in the JSON; UI labels fall back gracefully.

---

## 5. Quick checks

```bash
python -m pytest -q test_tutorials.py       # structure, rendering, assets, a11y hooks
python unflatten.py                         # flat checkout → templates/static/app layout
```

To preview: open `/app` (or any page) and scroll to the section above the footer.
