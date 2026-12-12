# Desktop file drag-and-drop

On `/tools`, drag files from the desktop onto the page. A file-only overlay identifies the selected-tool behavior. Dropping opens that tool's file mode and passes validated files to its existing local workflow. Image downloader is link-only and displays guidance instead. Image converter accepts multiple images; the other tools accept one file at a time.

The shared validator checks empty files, count, declared MIME/accepted extensions and the configured audio-upload size limit. These are UX checks, not a security boundary; server validation remains authoritative. Folders are not traversed. Local image/frame work is not subjected to an invented server-upload limit.

Nested drag events, Escape, blur and dragend clear the overlay. Dedicated dropzones own their events and are not processed twice. The same validation applies to file-picker selection. Upload-capable workflows still require their action buttons; dropping alone does not upload.

Validation: 588 Python tests passed, 2 skipped. Two Node tests cover validation, nested drag lifecycle, Escape/blur cleanup, text-drag exclusion and dedicated-zone deduplication; added to CI. Native OS drag-and-drop has not yet been verified in a desktop browser. Homepage link dragging is unchanged.
