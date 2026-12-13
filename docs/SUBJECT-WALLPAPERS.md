# 500 additional subject wallpapers

The bundled library now contains 1,000 original SVG wallpapers at a 3840 × 2160 canvas size: all 500 existing `prism-*` abstract assets plus 500 additive `scene-*` subject illustrations. No existing artwork, ID or saved selection is replaced.

New categories (50 variants each): Animals, Food, Birds, Trees, People, Bridges, Cars, Rivers, Mountains and Gardens. These are deterministic stylized vector scenes, not stock photos or 500 separately photographed subjects. Each category has its own subject composition (foxes, fruit platters, perched birds, forests, anonymous hikers, suspension bridges, cars, winding rivers, peaks, flower gardens); variants change palette, geometry, subject placement and framing. People are generic silhouettes, not real-person likenesses.

Regenerate only the new assets with `python scripts/generate_subject_wallpapers.py`. It uses no network, external images, fonts, scripts or embedded raster content. SVG resolution is scalable; the declared canvas is 4K, not a claim of photographic detail. The added assets are small source artwork rather than large binary photos.

Appearance includes all 20 categories, maintains 20-card pagination (50 pages for all wallpapers), and loads only the current page's previews plus the selected background. Wallpapers are not bulk-added to the offline cache. Existing picker selection, image-load failure guard, restoration and custom upload behavior remain unchanged. EN/BN library descriptions and counts are updated; category/artwork names remain English.

Tests check all 1,000 unique asset hashes, safe SVG paths/content, dimensions, category counts, page traversal, old ID stability and new scene selection/restoration in jsdom. HTTP/XML checks cover representative scene assets. Tests are not a visual review of all 1,000 variants or a production deployment.
