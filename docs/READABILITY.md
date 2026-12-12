# Support, legal and information-page readability

The shared footer groups Explore, Information & help, and Legal & privacy under labelled navigation regions. A support header provides the FAQ and working report-form trigger; operator email wraps rather than truncating. Documentation, About, Contact, FAQ, Feedback, Privacy Policy, Terms, Transparency and DMCA remain direct routes. Copyright year/app/version remain server-rendered.

`readability.css` loads after the existing design layers and uses REM/clamp sizing so browser zoom remains supported. Footer links are approximately 16–17 px at default settings, information body copy 17–19 px, headings larger, and interactive targets at least 44 px. Small screens stack footer groups and contact cards; narrow screens allow single-column link lists. The downloader's compact result/queue typography is not globally enlarged.

Privacy controls is an inline footer button instead of an overlapping floating pill. Its existing preferences/export/erase dialog still opens; the floating fallback is used only on pages that do not provide an inline action. The static landing footer has a privacy button, module and modal/toast containers as well. This does not change what export/erase covers: browser data controls are not a server-report deletion request.

Information pages include a current-page-aware navigation strip. Documentation separates site-use guides from developer workflow/errors; FAQ answers include privacy, wallpapers, 403 failures, bug-report details and queue-recovery limitations. Configured file expiry is rendered dynamically rather than claiming every server uses thirty minutes. Visible FAQ answers and FAQPage structured data come from the same list. Contact guidance avoids asking users for credentials or identity documents, and no response-time/access guarantees are made.

Validation: 578 Python tests passed, 2 skipped; DOM tests confirm the inline privacy action opens and saves without injecting a floating duplicate. Manual rendering at mobile widths, 200% zoom, keyboard navigation and English/Bengali text remains recommended before release.
