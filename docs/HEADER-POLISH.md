# Shared header refinement

The late-loaded `header-polish.css` targets `#topbar` only. It adds a quieter theme-derived surface, consistent 44px controls, shorter localized search copy and balanced spacing. Tablet/phone search remains available as an icon instead of disappearing. Language text condenses on phones and the brand wordmark condenses only on very narrow screens; accessible names remain.

Search opens the existing command palette (it is not a video search engine). The trigger references its dialog and exposes expanded state. Escape, backdrop dismissal and command execution restore focus before command actions; Tab wraps within palette controls. Existing language, appearance and download handlers are retained. Theme trigger now explicitly references its popover.

Validation: 593 Python tests passed, 2 skipped in a fresh reconstructed deployment layout; JavaScript syntax and whitespace checks passed. Tests check asset wiring, header relationships and focus/state implementation. Browser visual/keyboard verification and production deployment are still pending.
