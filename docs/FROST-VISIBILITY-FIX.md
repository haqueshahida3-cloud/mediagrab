# Frost visibility follow-up

Diagnosis from repository: v6.1.0's stylesheet was included on /app only, not /landing; its 86%-opaque surfaces were also subtle. Add the stylesheet to the actual standalone landing template, share selectors across both pages, increase supported-filter translucency to 76%, and provide a visible semantic tint/edge highlight. No background preference replacement. Reduced-transparency/forced-color opaque fallbacks remain last; constrained devices still avoid filters. Versioned stylesheet/cache suffix bumped to frost611.

Tests assert /app and /landing inclusion and current suffix/tint contracts. This is code-level diagnosis, not proof of which build the production browser is showing. Merge, deploy and reload are still required; production/cache/device inspection not performed.
