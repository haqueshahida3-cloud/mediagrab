# Unified home glass polish

A home-only final stylesheet aligns the provided screenshots: download workspace, dashboard tiles/panels, quick benefits, feature/platform cards, steps, power tools, FAQ, footer, Appearance popover and settings drawer. It uses semantic theme tokens, shallow highlights, restrained shadows, consistent corners, comfortable typography and mobile spacing. Existing radio checked states and keyboard focus remain visible.

No content claims, counters, extraction behavior, permissions, download actions, theme/background/wallpaper choices, preference storage, privacy controls or destructive reset scope are changed. No new JavaScript, remote images, assets or dependencies. Existing previews keep their individual theme/background colors.

Blur is limited to the workspace and overlay surfaces rather than every repeated card; the dashboard's existing expensive blur is disabled when filtering is supported. Solid themed backgrounds remain the unsupported-filter fallback. Reduced transparency, forced colors, low-quality and constrained-device modes disable blur. No new animation or backdrop-based text clipping.

Regression checks cover EN/BN route/asset wiring, unchanged key control IDs, home-only inclusion, surface coverage and accessibility/performance CSS contracts. Existing appearance, workspace, studio and dock DOM suites are rerun; Python regressions include settings/dashboard contracts. These are structural/interaction checks, not a full visual or contrast audit across all user colors; real-device/screen-reader review and production deployment are not claimed.
