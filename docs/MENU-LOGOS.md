# Menu logos and connector link removal

Desktop/mobile navigation share a decorative icon tile macro. The six platform entries use bundled brand SVGs (including a Pinterest glyph) rather than calling the line-icon renderer with unknown brand names, which previously fell back to an info icon. Other route icons stay line glyphs in matching tiles. Labels remain visible/accessibly named; compact mode explicitly retains tiles despite its broad span-hiding rule. No external images or tracking requests.

Removes Third-Party App Connectors from both generated menus as requested. The existing /connectors informational route is retained for bookmarks; no backend/cloud capability change. Existing route actions, active states and menu keyboard behavior remain.

Tests cover EN/BN desktop/mobile brand markup, compact icon visibility contract, connector link removal and existing routes. Physical device visual audit/deployment not claimed. Unrelated pending result-comments excluded.
