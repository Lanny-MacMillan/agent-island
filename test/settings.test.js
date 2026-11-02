const test = require('node:test');
const assert = require('node:assert/strict');
const { defaults, parseSettings, serializeSettings } = require('../src/settings');

const sceneNames = ['office', 'space', 'gym'];
const parse = (obj) => parseSettings(typeof obj === 'string' ? obj : JSON.stringify(obj), { sceneNames });

test('missing, empty or corrupt files give the defaults', () => {
  for (const text of ['', '{ nope', 'null', '42', '"str"', '[]']) {
    assert.deepEqual(parseSettings(text, { sceneNames }), defaults(), JSON.stringify(text));
  }
});

test('name plates, the size and stacking default to off, large and on top', () => {
  const d = defaults();
  assert.equal(d.stationLabels, false);
  assert.equal(d.size, 'large');
  assert.equal(d.onTop, true);
  assert.equal(d.display, null);
});

test('valid saved values are kept', () => {
  const saved = {
    scene: 'space',
    stationLabels: true,
    size: 'small',
    onTop: false,
    fade: true,
    names: false,
    notify: false,
    display: 7,
    askedAboutHooks: true,
    agents: [{ id: 'a', pid: 500 }],
  };
  assert.deepEqual(parse(saved), saved);
});

test('an unknown scene falls back to none chosen', () => {
  assert.equal(parse({ scene: 'deleted-scene' }).scene, null);
  assert.equal(parse({ scene: 42 }).scene, null);
});

test('each field is validated on its own', () => {
  const out = parse({ scene: 'gym', stationLabels: 'yes', size: 'enormous', onTop: 1, display: 'left', askedAboutHooks: null, agents: 'x' });
  assert.equal(out.scene, 'gym', 'a good field survives bad neighbours');
  assert.equal(out.stationLabels, false);
  assert.equal(out.size, 'large');
  assert.equal(out.onTop, true);
  assert.equal(out.display, null);
  assert.equal(out.askedAboutHooks, false);
  assert.deepEqual(out.agents, []);
});

test('prototype names are not accepted as sizes', () => {
  for (const size of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) assert.equal(parse({ size }).size, 'large', size);
});

test('the old "labels" key does not turn plates on', () => {
  assert.equal(parse({ labels: true }).stationLabels, false);
});

test('unknown extra keys are dropped', () => {
  assert.equal('whatever' in parse({ whatever: 1 }), false);
});

test('a monitor id of 0 is kept (it is a valid id)', () => {
  assert.equal(parse({ display: 0 }).display, 0);
});

test('settings survive a save and load round trip', () => {
  const state = { ...defaults(), scene: 'gym', size: 'medium', onTop: false, display: 3, agents: [{ id: 'z', pid: 77 }] };
  assert.deepEqual(parse(serializeSettings(state)), state);
});

test('serializing fills in missing fields from the defaults', () => {
  const out = JSON.parse(serializeSettings({ scene: 'office' }));
  assert.deepEqual(Object.keys(out).sort(), Object.keys(defaults()).sort());
});

test('fade defaults off, is remembered, and ignores non-booleans', () => {
  assert.equal(defaults().fade, false);
  assert.equal(parse({ fade: true }).fade, true);
  assert.equal(parse({ fade: 'yes' }).fade, false);
  assert.equal(parse(serializeSettings({ ...defaults(), fade: true })).fade, true);
});

test('saved agents keep their kind across a save and load', () => {
  const state = { ...defaults(), agents: [{ id: 'z', pid: 77, kind: 'codex' }, { id: 'y', pid: 78 }] };
  assert.deepEqual(parse(serializeSettings(state)).agents, state.agents);
});
