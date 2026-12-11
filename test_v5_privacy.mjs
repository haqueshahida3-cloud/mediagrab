import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync('core.js', 'utf8');
function harness() {
  const data = new Map();
  const localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  const code = source.slice(source.indexOf('function privacyAllows'), source.indexOf('const meta =')).replace('export const store =', 'globalThis.store =');
  const context = vm.createContext({ localStorage });
  vm.runInContext(code, context);
  return { store: context.store, data };
}
test('optional link history is opt-in while queue recovery defaults on', () => {
  const { store, data } = harness();
  store.set('history', ['private']); store.set('recent', ['private']); store.set('jobs', { abc: {} });
  assert.equal(data.has('mg.history'), false); assert.equal(data.has('mg.recent'), false); assert.equal(data.has('mg.jobs'), true);
});
test('saved privacy choices govern future writes and reads', () => {
  const { store, data } = harness();
  store.set('privacy', { history: true, recovery: false });
  store.set('history', ['allowed']); store.set('pending', ['blocked']);
  assert.equal(data.has('mg.history'), true); assert.equal(data.has('mg.pending'), false);
  store.set('privacy', { history: false, recovery: false });
  assert.equal(store.get('history', null), null);
});
test('malformed privacy state fails closed', () => {
  const { store, data } = harness(); data.set('mg.privacy', '{');
  store.set('history', ['private']); assert.equal(data.has('mg.history'), false);
});
