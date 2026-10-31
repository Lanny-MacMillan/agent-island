const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadScene, listScenes } = require('../src/scene');

// A smallest-possible valid scene; each test breaks one thing.
const valid = () => ({
  title: 'Test',
  shirts: ['#fff'],
  background: { wall: '#000', floor: '#111' },
  desks: [0.1],
  stations: { copier: 0.4, rest: 0.8 },
  toolStations: { Write: 'copier' },
  rest: { station: 'rest', dx: 0, seats: [0], sitDrop: 4 },
  furniture: [{ id: 'desk', at: { desk: 'each' }, shapes: [{ c: '#8a5a34', r: [0, -9, 16, 2] }] }],
});

// Writes scenes into a scratch folder and returns a loader bound to it.
function scenes(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'island-scenes-'));
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(data));
  return { dir, load: (name) => loadScene(name, dir), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function fails(mutate, pattern) {
  const s = valid();
  mutate(s);
  const t = scenes({ bad: s });
  try {
    assert.throws(() => t.load('bad'), pattern);
  } finally {
    t.done();
  }
}

test('a minimal scene is valid', () => {
  const t = scenes({ ok: valid() });
  try {
    assert.equal(t.load('ok').name, 'ok');
  } finally {
    t.done();
  }
});

const cases = [
  ['empty shirts', (s) => (s.shirts = []), /shirts/],
  ['missing background colors', (s) => (s.background = { wall: '#000' }), /background/],
  ['no desks', (s) => (s.desks = []), /desks/],
  ['no stations', (s) => delete s.stations, /stations missing/],
  ['rest on an unknown station', (s) => (s.rest.station = 'nowhere'), /rest needs/],
  ['rest without seats', (s) => (s.rest.seats = []), /rest needs/],
  ['tool mapped to an unknown station', (s) => (s.toolStations.Edit = 'ghost'), /unknown station "ghost"/],
  ['emotes without an image', (s) => (s.emotes = { kinds: {} }), /emotes needs/],
  ['label for an unknown station', (s) => (s.labels = { ghost: ['A', 'b'] }), /label for unknown station/],
  ['label that is not a pair', (s) => (s.labels = { desk: ['only one'] }), /must be \[title/],
  ['label with a non-string', (s) => (s.labels = { desk: ['A', 3] }), /must be \[title/],
  ['furniture that is not a list', (s) => (s.furniture = {}), /furniture must be an array/],
  ['item without an anchor', (s) => delete s.furniture[0].at, /needs "at"/],
  ['item without shapes', (s) => delete s.furniture[0].shapes, /needs "at"/],
  ['item anchored to an unknown station', (s) => (s.furniture[0].at = { station: 'ghost' }), /anchors to unknown station/],
  ['malformed shape', (s) => (s.furniture[0].shapes = [{ c: '#fff', r: [1, 2] }]), /malformed shape/],
  ['sprite without an image', (s) => (s.furniture[0].sprite = { at: [0, 0] }), /sprite without an img/],
];
for (const [name, mutate, pattern] of cases) test(`rejects ${name}`, () => fails(mutate, pattern));

test('a scene that extends itself is rejected', () => {
  const t = scenes({ loop: { ...valid(), extends: 'loop' } });
  try {
    assert.throws(() => t.load('loop'), /extends itself/);
  } finally {
    t.done();
  }
});

test('a two-scene extends cycle is rejected', () => {
  const t = scenes({ a: { extends: 'b' }, b: { extends: 'a' } });
  try {
    assert.throws(() => t.load('a'), /extends itself \(a -> b -> a\)/);
  } finally {
    t.done();
  }
});

test('extending a missing scene is rejected', () => {
  const t = scenes({ child: { extends: 'gone' } });
  try {
    assert.throws(() => t.load('child'), /scene "gone" not found/);
  } finally {
    t.done();
  }
});

test('a child inherits the base and its own keys replace the base wholesale', () => {
  const t = scenes({ base: valid(), child: { extends: 'base', title: 'Child', desks: [0.2, 0.3] } });
  try {
    const child = t.load('child');
    assert.equal(child.title, 'Child');
    assert.deepEqual(child.desks, [0.2, 0.3]);
    assert.deepEqual(child.shirts, ['#fff']);
    assert.equal(child.extends, undefined);
  } finally {
    t.done();
  }
});

test('furnitureAdd appends to the inherited furniture', () => {
  const extra = { id: 'lamp', at: { x: 0.5 }, shapes: [{ c: '#ff0', r: [0, -4, 2, 4] }] };
  const t = scenes({ base: valid(), child: { extends: 'base', furnitureAdd: [extra] } });
  try {
    const ids = t.load('child').furniture.map((i) => i.id);
    assert.deepEqual(ids, ['desk', 'lamp']);
  } finally {
    t.done();
  }
});

test('itemPatch changes one inherited item and rejects an unknown id', () => {
  const sprite = { img: 'a/b.png', at: [1, 2] };
  const t = scenes({
    base: valid(),
    patched: { extends: 'base', itemPatch: { desk: { sprite } } },
    bad: { extends: 'base', itemPatch: { nope: { sprite } } },
  });
  try {
    assert.deepEqual(t.load('patched').furniture[0].sprite, sprite);
    assert.throws(() => t.load('bad'), /itemPatch targets unknown item "nope"/);
  } finally {
    t.done();
  }
});

test('recolor swaps shape colors case-insensitively, including blink colors', () => {
  const base = valid();
  base.furniture[0].shapes = [
    { c: '#8A5A34', r: [0, 0, 1, 1] },
    { c: '#111111', r: [0, 0, 1, 1], blink: { c2: '#8a5a34', ms: 300 } },
    { c: '#222222', r: [0, 0, 1, 1] },
  ];
  const t = scenes({ base, child: { extends: 'base', recolor: { '#8a5a34': '#6c7a96' } } });
  try {
    const shapes = t.load('child').furniture[0].shapes;
    assert.equal(shapes[0].c, '#6c7a96');
    assert.equal(shapes[1].blink.c2, '#6c7a96');
    assert.equal(shapes[2].c, '#222222', 'other colors are left alone');
    assert.equal(t.load('base').furniture[0].shapes[0].c, '#8A5A34', 'the base is not changed');
  } finally {
    t.done();
  }
});

test('listScenes returns sorted json names only', () => {
  const t = scenes({ zeta: valid(), alpha: valid() });
  fs.writeFileSync(path.join(t.dir, 'notes.txt'), 'x');
  try {
    assert.deepEqual(listScenes(t.dir), ['alpha', 'zeta']);
  } finally {
    t.done();
  }
});

test('a scene file that is not valid JSON is rejected', () => {
  const t = scenes({});
  fs.writeFileSync(path.join(t.dir, 'broken.json'), '{ nope');
  try {
    assert.throws(() => t.load('broken'), SyntaxError);
  } finally {
    t.done();
  }
});
