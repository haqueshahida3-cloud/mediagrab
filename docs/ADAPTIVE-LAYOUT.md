# Adaptive layout

Automatic layout uses viewport width, not user-agent sniffing. At <=760px: show the existing quick dock automatically without modifying stored dock preference, hide desktop sidebar, full-width/height drawer, one-column cards/result and full-width format actions. At 761–1100px use two card columns; wide desktop keeps sidebar behavior and split result. Short landscape uses a static dock to avoid obstructing content. Mobile menu remains for all routes.

Motion Studio gets saved Comfortable/Compact density (mg.density), synchronized between its desktop/mobile copies. Compact reduces padding/gaps but keeps 44px minimum control targets. Existing themes, wallpapers, glass, sidebar/dock settings and download capabilities remain intact; viewport changes do not rewrite them.

Device layout preview opens a native modal with 390/820/1280px same-origin /app iframe and horizontal scrolling on smaller hosts. The query guard prevents nested preview launchers; close/Escape removes iframe and restores focus. This is a real-width CSS layout simulation, not OS keyboard, GPU or touch emulation. It runs the normal app and can use the same browser storage; not a sandboxed account/session. No forced full-desktop override on a phone.

Tests cover density sync/persistence, dock preference preservation, preview resizing/cleanup/recursion guard and route/viewport contracts. CSS !important is limited to the mobile dock visibility and short-screen positioning to override existing hidden/position rules. No new device data sent to a server. No real-device visual, screen-reader or pixel audit and no deployment claimed.
