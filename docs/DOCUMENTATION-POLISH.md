# Documentation workspace refinement

- Add localized section navigation and an endpoint filter with a live count and explicit no-results message. No examples are executed and no API traffic is generated.
- Give the endpoint table its own focusable horizontal scroll container instead of scrolling the entire documentation card.
- Separate sample labels/Copy controls from code into toolbars; preserve code text and keyboard scrolling. Clipboard failure selects the code and explains manual copying.
- Render sample API roots using this request's base URL, rather than a potentially placeholder configured canonical URL. Canonical/SEO site configuration is not modified.
- Keep current endpoint contracts and configured limits unchanged. Examples still contain illustrative source URLs and IDs; they are reference snippets, not a fully automated client.

Validation: 595 Python tests passed, 2 skipped; jsdom checks cover endpoint filtering/reset/empty state and clipboard success/failure without toolbar text contamination. JavaScript syntax/whitespace checks passed. Browser visual review and live deployment remain unverified.
