# Frosted tutorial cards

A scoped `.mg-tutorials` visual refresh keeps the existing featured YouTube walkthrough, four platform cards and click-to-open player behavior. It adds tinted edge lighting, restrained aura, consistent spacing and readable theme-token typography, plus frosted Play and Watch controls. No new JavaScript, image/font assets, player requests or autoplay are introduced.

Cards use a solid surface by default and enhance to bounded 18px backdrop blur only with browser support. Narrow screens (620px and below) and reduced-transparency preferences retain opaque card surfaces. The grid becomes two columns at 860px and one at 480px. Existing light/dark/accent/background variables remain authoritative; no user preferences are reset. Keyboard focus, Bengali line height and system/app reduced-motion rules are preserved. Reduced motion removes new transitions and animations; hover styling is limited to fine pointers.

Tests verify stylesheet delivery/cache version, tutorial card/modal contracts and responsive/accessibility fallback rules. After merging current main, the older transition regression test is scoped to the entrance-animation module: newer optional keyboard launcher/workspace controls legitimately prevent arrow-key defaults and are not entrance-navigation interception.

These are structural tests, not proof of visual contrast on every wallpaper. Screenshot, real-device and production-deployment review remain unverified. This change does not address YouTube server-side download restrictions.
