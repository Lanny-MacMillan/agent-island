const fs = require('fs');
const path = require('path');

const SCENE_DIR = path.join(__dirname, '..', 'scenes');
const NAME = /^[a-z0-9-]+$/;

function readJson(name, dir) {
  if (!NAME.test(name)) throw new Error(`invalid scene name "${name}"`);
  const file = path.join(dir, `${name}.json`);
  if (!fs.existsSync(file)) throw new Error(`scene "${name}" not found`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function recolor(furniture, map) {
  const lower = Object.fromEntries(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
  const swap = (c) => lower[String(c).toLowerCase()] || c;
  return furniture.map((item) => ({
    ...item,
    shapes: item.shapes.map((s) => ({
      ...s,
      c: swap(s.c),
      ...(s.blink ? { blink: { ...s.blink, c2: swap(s.blink.c2) } } : {}),
    })),
  }));
}

// A scene may `extends` another: its own keys replace the base's (shallow), `furnitureAdd`
// appends to the base's furniture, and `recolor` swaps shape colors across the result.
function resolve(name, dir, chain = []) {
  if (chain.includes(name)) throw new Error(`scene "${name}" extends itself (${[...chain, name].join(' -> ')})`);
  const raw = readJson(name, dir);
  if (!raw.extends) return { ...raw, name };

  const base = resolve(raw.extends, dir, [...chain, name]);
  const scene = { ...base, ...raw, name };
  scene.furniture = [...(raw.furniture || base.furniture), ...(raw.furnitureAdd || [])];
  // `itemPatch` swaps parts of one inherited item by id, e.g. { "shelf": { "sprite": {...} } }.
  for (const id of Object.keys(raw.itemPatch || {})) {
    if (!scene.furniture.some((item) => item.id === id)) throw new Error(`scene "${name}": itemPatch targets unknown item "${id}"`);
  }
  scene.furniture = scene.furniture.map((item) => ({ ...item, ...((raw.itemPatch || {})[item.id] || {}) }));
  if (raw.recolor) scene.furniture = recolor(scene.furniture, raw.recolor);
  delete scene.extends;
  delete scene.furnitureAdd;
  delete scene.itemPatch;
  delete scene.recolor;
  return scene;
}

function validate(scene) {
  const fail = (msg) => {
    throw new Error(`scene "${scene.name}": ${msg}`);
  };
  if (!Array.isArray(scene.shirts) || !scene.shirts.length) fail('shirts must be a non-empty array');
  if (!scene.background || !scene.background.wall || !scene.background.floor) fail('background needs wall and floor');
  if (!Array.isArray(scene.desks) || !scene.desks.length) fail('desks must be a non-empty array');
  if (!scene.stations || typeof scene.stations !== 'object') fail('stations missing');
  const rest = scene.rest;
  if (!rest || !(rest.station in scene.stations) || !Array.isArray(rest.seats) || !rest.seats.length) {
    fail('rest needs a known station and a seats array');
  }
  for (const [tool, station] of Object.entries(scene.toolStations || {})) {
    if (station !== 'desk' && !(station in scene.stations)) fail(`tool ${tool} maps to unknown station "${station}"`);
  }
  if (scene.emotes && (typeof scene.emotes.img !== 'string' || typeof scene.emotes.kinds !== 'object')) {
    fail('emotes needs an img path and a kinds map');
  }
  for (const [key, label] of Object.entries(scene.labels || {})) {
    if (key !== 'desk' && !(key in scene.stations)) fail(`label for unknown station "${key}"`);
    if (!Array.isArray(label) || label.length !== 2 || label.some((t) => typeof t !== 'string')) {
      fail(`label "${key}" must be [title, what happens here]`);
    }
  }
  if (!Array.isArray(scene.furniture)) fail('furniture must be an array');
  scene.furniture.forEach((item, i) => {
    if (!item.at || !Array.isArray(item.shapes)) fail(`furniture[${i}] needs "at" and "shapes"`);
    if (item.at.station != null && !(item.at.station in scene.stations)) {
      fail(`furniture[${i}] anchors to unknown station "${item.at.station}"`);
    }
    for (const s of item.shapes) {
      if (!s.c || !Array.isArray(s.r) || s.r.length !== 4) fail(`furniture[${i}] has a malformed shape`);
    }
    for (const s of [].concat(item.sprite || [])) {
      if (typeof s.img !== 'string') fail(`furniture[${i}] has a sprite without an img path`);
    }
  });
  return scene;
}

// `dir` lets tests load scenes from a scratch folder; the app always uses the bundled ones.
function loadScene(name, dir = SCENE_DIR) {
  return validate(resolve(name, dir));
}

function listScenes(dir = SCENE_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .sort();
}

module.exports = { loadScene, listScenes };
