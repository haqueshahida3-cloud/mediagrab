# Reference-inspired frosted menu

Applies the reference's thin frosted border, soft translucent surface, decorative traffic-light dots, spaced groups and clean icon rows to existing desktop/mobile navigation. No account/profile/logout feature is introduced. Existing destinations, current-page state, compact sidebar preference, mobile menu controls and Motion Studio remain intact. Expanded and compact widths continue to use the existing layout system.

Removes the older hard-coded inline !important blue sidebar block; replaces it with semantic theme tokens and the stored glass opacity. Solid fallback for unsupported filters, low quality/constrained devices, reduced transparency and forced colors. No remote wallpaper, images, dependencies or extra animation added. Decorative dots are aria-hidden, not fake window controls.

Tests cover shared page wiring, original menu IDs/routes, removal of inline override, compact/opacity/focus/touch/fallback contracts and existing navigation DOM suites. Physical device/pixel/assistive-technology audit and production deployment not performed.
