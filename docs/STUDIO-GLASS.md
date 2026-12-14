# Frosted Sidebar Motion Studio

Refreshes the existing studio with a translucent themed surface, restrained highlight gradient, inset border/shadow, segmented presets, inset fieldsets, consistent selects, native checkboxes, range value chips and a quieter dashed reset. Uses existing state/semantics and changes no preferences or actions. Existing desktop/mobile studios, persistence, preset sync, output values, reset placement and reduced-motion behavior remain.

The blur has WebKit and standard support checks. Solid themed surfaces are used without support and for low quality, constrained devices, reduced transparency and forced colors. Native form semantics remain; visible keyboard focus and 44px control rows are preserved. No external assets, added runtime effects or continuous animation.

Tests cover asset wiring and CSS fallback contracts, with the existing studio DOM tests exercising persistence and interactions. No production deployment, visual screenshot comparison or actual mobile/assistive-technology audit performed.
