const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadScene, listScenes } = require('../src/scene');

const names = listScenes();
const ART = path.join(__dirname, '..', 'assets', 'modern-interiors');

test('there are scenes, including the free office', () => {
  assert.ok(names.includes('office'));
  assert.ok(names.length >= 2);
});

for (const name of names) {
  test(`scene ${name} loads and validates`, () => {
    const scene = loadScene(name);
    assert.equal(scene.name, name);
    assert.ok(scene.title, 'needs a title');
  });

  test(`scene ${name} labels every station and the desk`, () => {
    const scene = loadScene(name);
    const labels = Object.keys(scene.labels || {});
    for (const station of [...Object.keys(scene.stations), 'desk']) {
      assert.ok(labels.includes(station), `no label for "${station}"`);
    }
  });

  test(`scene ${name} sends every tool to a real station`, () => {
    const scene = loadScene(name);
    for (const station of Object.values(scene.toolStations || {})) {
      assert.ok(station === 'desk' || station in scene.stations, `unknown station ${station}`);
    }
  });

  test(`scene ${name} sprite paths are art-pack png files`, (t) => {
    const scene = loadScene(name);
    const imgs = [];
    for (const item of scene.furniture) for (const s of [].concat(item.sprite || [])) imgs.push(s.img);
    const bg = scene.background || {};
    if (bg.wallArt) imgs.push(bg.wallArt.img);
    if (bg.floorArt) imgs.push(bg.floorArt.img);
    for (const img of imgs) {
      assert.match(img, /^[\w./-]+\.png$/, `odd path ${img}`);
      assert.ok(!img.includes('..'), `path escapes the art folder: ${img}`);
    }
    // The art pack is licensed, not in the repo, so only check files where it is installed.
    if (!fs.existsSync(ART)) return t.skip('art pack not installed');
    for (const img of imgs) assert.ok(fs.existsSync(path.join(ART, img)), `missing art: ${img}`);
  });
}

test('invalid or unknown scene names are rejected', () => {
  assert.throws(() => loadScene('../package'), /invalid scene name/);
  assert.throws(() => loadScene('Office'), /invalid scene name/);
  assert.throws(() => loadScene('no-such-scene'), /not found/);
});

test('rest area has a seat per offset and a known station', () => {
  const { rest, stations } = loadScene('office');
  assert.ok(rest.station in stations);
  assert.ok(rest.seats.length >= 1);
});
