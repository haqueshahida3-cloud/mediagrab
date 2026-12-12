# Homepage refinement

`homepage-polish.css` is a scoped, late-loaded enhancement after appearance styles. It does not change stored theme, accent, wallpaper or motion preferences. `unflatten.py` maps it into deployment assets; the service worker uses a new shell cache revision.

- Download title and progress use zero-minimum grid tracks, allowing long media names to truncate without pushing the progress outside its card.
- Refresh uses a normal content-sized dashboard button, not a fixed-width icon button containing text.
- Stats wrap to two columns on small screens, with bytes spanning the row. Activity timestamps remain available below titles on narrow screens.
- Five-card grids use a balanced 3+2 tablet arrangement, then one column on phones; features use three/two/one columns and tools two/one.
- Stronger theme-derived surfaces improve wallpaper readability without replacing the selected background.
- A single three-step guide links to `/how-to-use` rather than repeating the same instructions.
- The chart shows a localized idle label when the sample window contains no positive transfer measurements; no simulated data is added.

Validation: disposable reconstructed layout, 581 Python tests passed, 2 skipped; 218 theme checks; 7 catalog/privacy tests; appearance DOM interactions passed. Automated tests do not verify pixel layout or production deployment. Browser/device visual review is still required.

Follow-up: give the downloader its own theme-aware surface, stack long status/title rows on mobile, keep two title lines visible, improve tool action alignment and keyboard focus, target the actual `.faq .ans` markup, and render the canvas at its displayed height. Shell/asset revisions are `home2`. Preview available from the reconstructed layout on port 8002; visual review remains pending.

Hero follow-up: a left-aligned responsive heading, reserved rotating-platform row, shorter source-qualified bilingual description, quieter high-contrast capability chips, and a two-column mobile badge layout. Quality labels now say “Up to 8K” and “MP3 audio” rather than suggesting every source provides 8K or 320 kbps. Wallpaper and motion settings remain unchanged. Validation: 582 Python tests passed, 2 skipped; no browser screenshot comparison performed. Shell revision: `home3`.
