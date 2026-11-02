const test = require('node:test');
const assert = require('node:assert/strict');
const { alive, whenAlive } = require('../src/alive');

// A stand-in for a BrowserWindow: every method throws once it has been destroyed, like the real one.
function fakeWindow() {
  let destroyed = false;
  const guard = () => {
    if (destroyed) throw new TypeError('Object has been destroyed');
  };
  return {
    destroy: () => (destroyed = true),
    isDestroyed: () => destroyed,
    getBounds: () => (guard(), { x: 0, y: 0, width: 1, height: 1 }),
  };
}

test('a live window is alive; a destroyed or missing one is not', () => {
  const win = fakeWindow();
  assert.equal(alive(win), true);
  win.destroy();
  assert.equal(alive(win), false);
  assert.equal(alive(null), false);
  assert.equal(alive(undefined), false);
});

test('whenAlive runs the function with its arguments while the window exists', () => {
  const win = fakeWindow();
  assert.equal(whenAlive(win, (a, b) => a + b)(2, 3), 5);
});

test('whenAlive does nothing once the window is destroyed, instead of throwing', () => {
  const win = fakeWindow();
  const poll = whenAlive(win, () => win.getBounds());
  assert.deepEqual(poll(), { x: 0, y: 0, width: 1, height: 1 });
  win.destroy();
  assert.throws(() => win.getBounds(), /destroyed/, 'the unguarded call is what crashed');
  assert.doesNotThrow(poll);
  assert.equal(poll(), undefined);
});
