# Media Tools workspace refinement

`tools-polish.css` loads only on `/tools` through the page head block and is mapped by `unflatten.py`.

- Five balanced navigation tiles become a 3+2 arrangement on tablets and 2+2+1 on phones.
- Theme-derived opaque surfaces, larger body text, input/button targets and visible keyboard focus improve readability over chosen wallpapers.
- Main tabs have panel relationships, selected state and a roving tab stop, with Left/Right/Home/End navigation. Deep links and lazy tool initialization are retained.
- Source selectors are toggle buttons in a group, with synchronized `aria-pressed`, rather than incomplete ARIA tabs.
- Audio conversion explicitly discloses server upload; image conversion's existing local-only explanation remains scoped to that tool.
- Existing conversion, upload, download and format APIs are unchanged.

Validation: 586 Python tests passed, 2 skipped in reconstructed layout; JavaScript syntax and whitespace checks passed. Browser/device visual review and production deployment have not been verified.
