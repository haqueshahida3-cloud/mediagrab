import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const code = readFileSync(new URL('./file-drop.js', import.meta.url), 'utf8');
const { validateFiles, desktopDrop } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const image = { name: 'photo.PNG', type: 'image/png', size: 200 };
const video = { name: 'clip.mp4', type: 'video/mp4', size: 1000 };
test('file type, count, empty and upload-size checks', () => {
  assert.equal(validateFiles([image], { accept: 'image/*' }).error, null);
  assert.equal(validateFiles([image], { accept: '.png' }).error, null);
  assert.equal(validateFiles([image], { accept: 'video/*' }).error, 'type');
  assert.equal(validateFiles([image, image]).error, 'multiple');
  assert.equal(validateFiles([image, image], { multiple: true }).files.length, 2);
  assert.equal(validateFiles([video], { maxBytes: 999 }).error, 'size');
  assert.equal(validateFiles([{ ...image, size: 0 }]).error, 'empty');
  assert.equal(validateFiles([]).error, 'empty');
});
test('desktop lifecycle handles nested entry, Escape, zone deduplication and file-only drops', () => {
  const target = new EventTarget(); let active = false, drops = 0;
  desktopDrop(target, { onState: v => { active = v; }, onDrop: f => { drops++; assert.equal(f[0], image); } });
  function send(name, files = true, zone = false) {
    const e = new Event(name, { cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: files ? ['Files'] : ['text/plain'], files: files ? [image] : [], dropEffect: '' } });
    Object.defineProperty(e, 'target', { value: { closest: () => zone } });
    target.dispatchEvent(e); return e;
  }
  send('dragenter'); send('dragenter'); send('dragleave'); assert.equal(active, true);
  send('dragleave'); assert.equal(active, false);
  send('dragenter');
  const esc = new Event('keydown'); Object.defineProperty(esc, 'key', { value: 'Escape' }); target.dispatchEvent(esc); assert.equal(active, false);
  assert.equal(send('drop').defaultPrevented, true); assert.equal(drops, 1);
  send('drop', true, true); assert.equal(drops, 1);
  assert.equal(send('drop', false).defaultPrevented, false);
  send('dragenter'); target.dispatchEvent(new Event('blur')); assert.equal(active, false);
});
