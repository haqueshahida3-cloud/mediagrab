# Quality selection glass polish

Adds scoped result-only styling for the screenshot's tab bar, source-quality notice, quality chips and format download tickets. Themes retain semantic colors; selected tabs/chips use their real aria-selected/aria-pressed state with a visible accent border, independent from hover. Borders/highlights provide the glass look without introducing per-row backdrop filters. Numeric sizes/counts use tabular figures.

Narrow screens wrap tabs into two columns, chips wrap naturally and existing 760px/400px download-row layouts remain in effect. Source dimensions, approximate sizes, original codec/container labels and all download/tab/filter event hooks are unchanged. No invented resolutions, new format support or download behavior changes. Keyboard focus, reduced motion/transparency, forced colors and low-cost device fallbacks included.

Python asset/style contract checks plus existing quality-label/render tests and appearance/preview regressions are run. No real-device visual audit or production deployment claimed. Pending unrelated result-comments work excluded.
