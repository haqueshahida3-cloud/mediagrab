# Quick-access dock mobile repair

The screenshot showed long translated sidebar names overflowing adjacent dock targets. The dock now builds clean links instead of cloning the sidebar's label/hint markup. Five short EN/BN captions plus More occupy six equal grid tracks; captions truncate within their own track, with source names preserved as accessible labels and titles. Each target retains its original route. More retains the existing quick-navigation launcher.

Both dock and island modes have equal tracks, bounded viewport width, safe-area spacing, 56px touch targets and separate focus/current states. Hidden/off behavior and stored dock preferences remain. Current routes refresh on hashchange/popstate, including the dashboard anchor. Existing reduced-motion and constrained-device rules still apply. No new libraries or asset requests.

Validation: EN/BN DOM tests cover routes, captions, absence of source hints/localization keys, dashboard/audio current-state updates and More activation. Python asset-contract test covers the bounded grid, safe area, captions and version wiring. DOM tests are not a substitute for a visual-device/browser audit; no production deployment or real-device screenshot review is claimed.
