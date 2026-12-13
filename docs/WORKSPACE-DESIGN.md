# Workspace UI refresh

The guest downloader homepage now uses a quieter two-column introduction with a real three-step workflow panel instead of the decorative 3D platform illustration. The link workspace stays the main action: its heading, segmented modes, input focus, platform rail and compact feature cards have consistent surfaces, radii and spacing.

`workspace-design.css` loads only on the homepage and uses existing theme/background/accent variables. It does not add image/font requests, override saved preferences, change the navigation or introduce another JavaScript runtime. At tablet/mobile widths the extra workflow panel is omitted; the existing dock help and full how-to guide remain available. The link form retains its mobile two-row layout and touch-sized controls. EN/BN workflow copy participates in existing instant language switching; other locales use the existing fallback. Bengali typography and RTL direction are accounted for.

All original input/tab/form IDs are preserved, along with batch downloads, result rendering, guest mode, media controls and security checks. Audio Balance stays removed. No fabricated download statistics or new account features are introduced.

Validation: homepage/control/asset isolation tests, EN/BN translation completeness, theme/CSS accessibility contracts, full Python regression suite, existing appearance DOM interactions, media-control and safe-URL tests. These are structural/DOM tests, not screenshot, contrast or real-device verification. The optional development preview is not a production deployment.

## Workflow card moved to menu

The “From link to library” card is now a native details/summary disclosure in both desktop sidebar and mobile menu, available on all pages. It is no longer in the homepage hero. Each instance has a unique heading ID and retains the shared translated copy, ordered steps and quick-guide link. The native summary supports keyboard activation without custom JavaScript. A small global `menu-guide.css` styles the card independently of home-only CSS. The homepage becomes a single-column introduction with no empty illustration column. Theme, Bengali/RTL and reduced-motion rules remain in place.

Updated regression tests verify both menu instances, unique heading references, absence from the hero, availability on information pages, stylesheet serving and translation keys. Real-device/visual review remains unverified.
