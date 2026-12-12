# Settings refinement

- Scoped `settings-polish.css` enlarges descriptions, rows and controls without changing appearance picker logic, queue layout or stored preferences.
- A bilingual introduction explains device/browser scope. Section links lead to Downloads, Appearance, Privacy and Help headings.
- Settings checkboxes have accessible names; download-setting descriptions are associated with their controls. Favorite buttons expose pressed state.
- Reset requires confirmation and accurately describes its limited scope: download records, link history and download preferences only. It does not delete appearance/privacy choices, device files or server jobs.
- Enabling notifications on unsupported browsers now fails visibly rather than silently saving a nonfunctional setting.
- No invented server statistics or new retention guarantees are added.

Validation: 587 Python tests passed, 2 skipped; appearance DOM interactions, JavaScript syntax and whitespace checks passed. Browser visual review and production deployment are still unverified.
