// Best-effort notice for keyboard screenshot shortcuts. Browsers do not expose a reliable
// event for OS-level screenshots, so this never claims to detect every captured image.
export function isScreenshotShortcut(event) {
  return event?.key === 'PrintScreen' || event?.code === 'PrintScreen' || event?.key === 'Snapshot';
}

export function installScreenshotHint(doc = document) {
  const win = doc.defaultView;
  if (!win) return () => {};
  let node = doc.getElementById('screenshotHint');
  if (!node) {
    node = doc.createElement('div');
    node.id = 'screenshotHint';
    node.className = 'screenshot-hint';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.hidden = true;
    doc.body.append(node);
  }
  let timer = 0;
  const onKeyDown = (event) => {
    if (!isScreenshotShortcut(event)) return;
    const bn = doc.documentElement.lang === 'bn';
    node.textContent = bn
      ? 'MediaGrab: screenshot shortcut detected. অতিরিক্ত browsing privacy-র জন্য Private/Incognito window ব্যবহার করতে পারেন। ওয়েবসাইট OS screenshot নির্ভরযোগ্যভাবে শনাক্ত করতে পারে না; Incognito-ও screenshot আটকায় না।'
      : 'MediaGrab: screenshot shortcut detected. For extra browsing privacy, you can use a Private/Incognito window. Websites cannot reliably detect OS screenshots, and Incognito does not prevent screenshots.';
    node.hidden = false;
    node.classList.add('is-visible');
    win.clearTimeout(timer);
    timer = win.setTimeout(() => { node.hidden = true; node.classList.remove('is-visible'); }, 9000);
  };
  doc.addEventListener('keydown', onKeyDown, true);
  return () => { doc.removeEventListener('keydown', onKeyDown, true); win.clearTimeout(timer); node.remove(); };
}

if (typeof document !== 'undefined') installScreenshotHint(document);
