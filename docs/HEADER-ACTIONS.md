# Header utility control polish

The language, appearance and home-page downloads controls share theme-aware glass-style surfaces, tactile borders, matched icon sizes and visible focus. The language label truncates instead of pushing other controls out of view, and the chevron reflects its expanded state. Existing narrow-screen icon-only behavior and 44px targets remain. Styling uses gradients rather than adding backdrop blur or a new JavaScript effect loop.

Downloads now exposes aria-controls/aria-expanded linked to the existing drawer and updates accessible label/title with actual active and ready-to-save counts (EN/BN). Active/ready borders and the existing count badge communicate state without the old continuous pulse; one-shot feedback still respects reduced motion. No jobs or fake counters are introduced. RTL logical positioning and system/app reduced-motion fallbacks are included.

Tests check control/asset wiring, home-only downloads control, expanded-state updates and CSS state/focus rules. Existing appearance DOM tests are rerun. No full visual/device or screen-reader audit, production deployment or change to download networking is claimed.
