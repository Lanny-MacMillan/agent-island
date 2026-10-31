const test = require('node:test');
const assert = require('node:assert/strict');
const { SHORTCUTS, registerAll } = require('../src/shortcuts');

const handlers = Object.fromEntries(SHORTCUTS.map((s) => [s.key, () => {}]));

test('every shortcut is registered and none is reported when all succeed', () => {
  const seen = [];
  const failed = registerAll((accel) => (seen.push(accel), true), handlers);
  assert.deepEqual(failed, []);
  assert.deepEqual(seen, SHORTCUTS.map((s) => s.accelerator));
});

test('a refused shortcut is reported by its label and the others still register', () => {
  const taken = new Set(['CommandOrControl+Shift+Q', 'CommandOrControl+Shift+H']);
  let ok = 0;
  const failed = registerAll((accel) => (taken.has(accel) ? false : (ok++, true)), handlers);
  assert.deepEqual(failed, ['⇧⌘H', '⇧⌘Q']);
  assert.equal(ok, SHORTCUTS.length - 2);
});

test('a throwing register counts as unavailable, not a crash', () => {
  const failed = registerAll(() => { throw new Error('bad accelerator'); }, handlers);
  assert.equal(failed.length, SHORTCUTS.length);
});

test('accelerators are unique and every one has a handler key', () => {
  assert.equal(new Set(SHORTCUTS.map((s) => s.accelerator)).size, SHORTCUTS.length);
  assert.ok(SHORTCUTS.every((s) => typeof handlers[s.key] === 'function'));
});
