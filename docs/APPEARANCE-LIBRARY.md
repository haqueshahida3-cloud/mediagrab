# Appearance library

The shared menu/settings picker now provides **11 theme modes** (the original five plus Midnight, Nord, Forest, Plum, Coffee, Abyss), **20 accent presets** plus custom HEX, and **18 background options** (four original procedural presets, twelve new scenes, the wallpaper library, and personal upload).

## 500 original 4K wallpapers

These are original, programmatically authored **vector artworks**, not 500 stock photographs or externally scraped images. Each SVG declares a 3840×2160 canvas and scales to higher-density screens. There are ten categories with fifty color/composition variations each: Aurora, Dunes, Orbit, Peaks, Waves, Prism, Bloom, Grid, Ribbons and Eclipse. The self-hosted library has no external image-service tracking, API key or licensing dependency.

Open Appearance → **Browse 500 original 4K wallpapers**, choose a category, navigate pages of twenty, then select a card to apply immediately. A status message/selected border confirms application. Use Done or Escape to dismiss. The ID and background mode persist in browser storage and restore on other pages/reload. A wallpaper is decoded before saving; a failed load does not overwrite the current selection. System/app reduced-motion behavior remains unchanged.

The catalog is small metadata; artwork loads only for the current previews and selected background (plus the single library-card sample). SVG files are compact, about 2 MiB total on disk. The service worker intentionally does not prefetch/cache all 500. First use requires access to the site's static assets; persistent offline availability of every wallpaper is not promised.

Regenerate bundled artwork deterministically with `python scripts/generate_wallpapers.py`. The output lives under `static/wallpapers/`; do not run the flat-upload reconstruction against canonical source files during development—use a disposable deployment layout.

## Personal images

My image stays local in IndexedDB. Uploads must decode as images and be no larger than 32 MiB. Images larger than 3840 on either axis are resized proportionally to fit that bound; an existing 3840×2160 photo is not reduced to the old 2200px limit. Files above 8 MB are JPEG-encoded at 0.92 quality to limit storage costs. Browser storage refusal is reported without switching the background. Uploaded photographs are not sent to the server. The built-in library uses a stored catalog ID instead of storing all wallpaper bytes in IndexedDB.

## Validation

- `node test_theme.mjs` — 218 theme/accent/background persistence, preview and markup checks.
- `node --test test_appearance.mjs test_v5_privacy.mjs` — catalog uniqueness, all asset paths/4K sizes, paging boundaries, categories and localization/CSS coverage, privacy storage.
- `npm ci --prefix tests/appearance --ignore-scripts && npm test --prefix tests/appearance` — jsdom menu/picker interactions, including menu event propagation, filters, pagination, selection, restore, failed decode, Escape and upload-size guard. This does not replace browser visual testing.
- Python suite in the disposable reconstructed deployment layout — includes stylesheet and wallpaper delivery on landing, downloader, tools and platform pages.

Manual browser release checks remain recommended: mobile Appearance scroll, all new themes/scene previews, library apply/reload and storage-quota failures. Wallpaper styles deliberately retain a readability overlay rather than showing fully uncovered bright imagery behind text.
