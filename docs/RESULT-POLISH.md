# Result and quality workspace

- Fix missing English/Bengali `qs` strings, so translation keys no longer appear in the quality sheet.
- Use 1080p and 1440p rather than fractional-K labels; retain 4K/8K for their conventional source heights.
- Add an All formats control to reset highlighting; Other highlights nonstandard heights. All source formats remain available.
- Improve responsive result metadata, action controls, quality descriptions and format tickets. Phone download buttons have their own row.
- Add result tab/panel relationships, roving tab stops and arrow/Home/End navigation; preview also accepts Space.
- Source fetching and download selection IDs are unchanged. The visible thumbnail remains source-provided; no new external embed is introduced.

Validation: 589 Python tests passed, 2 skipped. Two Node tests cover quality labels and rendered English/Bengali sheets, including All and Other. JavaScript syntax and whitespace checks passed. Browser screenshot comparison and live extraction/deployment have not been verified.
