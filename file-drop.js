// File validation and desktop drag lifecycle. No uploads or file reads in this layer.
export function validateFiles(files, { accept = '', multiple = false, maxBytes = Infinity } = {}) {
  const list = Array.from(files || []);
  if (!list.length) return { error: 'empty', files: [] };
  if (!multiple && list.length > 1) return { error: 'multiple', files: [] };
  const rules = accept.toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
  for (const file of list) {
    if (!file.size) return { error: 'empty', files: [] };
    if (file.size > maxBytes) return { error: 'size', files: [] };
    const type = (file.type || '').toLowerCase();
    const name = (file.name || '').toLowerCase();
    if (rules.length && !rules.some(rule => rule.startsWith('.') ? name.endsWith(rule) : rule.endsWith('/*') ? type.startsWith(rule.slice(0, -1)) : type === rule)) return { error: 'type', files: [] };
  }
  return { error: null, files: list };
}

export function desktopDrop(target, { onState, onDrop }) {
  let depth = 0;
  const hasFiles = e => Array.from(e.dataTransfer?.types || []).includes('Files');
  const reset = () => { depth = 0; onState(false); };
  target.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; onState(true); });
  target.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  target.addEventListener('dragleave', () => { if (depth) depth--; if (!depth) onState(false); });
  target.addEventListener('drop', e => {
    if (!hasFiles(e) && !e.dataTransfer?.files?.length) return;
    e.preventDefault(); reset();
    // Dedicated zones own their drops; do not process the same files twice.
    if (e.target.closest?.('.dropzone')) return;
    onDrop(Array.from(e.dataTransfer?.files || []));
  });
  target.addEventListener('dragend', reset);
  target.addEventListener('blur', reset);
  target.addEventListener('keydown', e => { if (e.key === 'Escape') reset(); });
}
