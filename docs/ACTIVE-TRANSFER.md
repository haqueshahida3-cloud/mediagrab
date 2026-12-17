# Active photo/media transfer card

Polishes the existing active download card with theme-aware surfaces instead of hard-coded purple/white, bounded two-line titles, readable progress/status, 44px actions and a two-column mobile action layout. Existing save/pause/cancel/remove/queue/compact/hide actions remain unchanged.

The featured card now uses the same honest progress model as format rows: unknown/processing shows an ellipsis and indeterminate bar, zero is valid and only finished reaches 100. Initial unknown progress omits aria-valuenow. Finished byte summary is displayed once, avoiding repeated downloaded/total/size text. Server completion still does not prove browser disk save.

Tests cover source/style wiring alongside progress model and existing regressions. No new effects runtime/blur/dependencies. Reduced motion/transparency and forced colors supported. No production transfer or physical device/pixel audit claimed; pending unrelated comments excluded.
