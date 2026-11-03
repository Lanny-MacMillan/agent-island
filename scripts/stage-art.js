#!/usr/bin/env node
// Copies only the art the app uses from assets/modern-interiors/ into build-art/modern-interiors/,
// which electron-builder puts inside the packaged app. build-art/ is git-ignored like assets/.
//   - every image a scene names (any `img` key in scenes/*.json), and
//   - the 16x16 character layers, with accessories limited to the ones the scenes can pick.
// With --require-art it fails when the pack is missing (use it for builds you hand out); without it a
// missing pack is only a warning and the app falls back to its drawn shapes.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'assets', 'modern-interiors');
const TARGET = path.join(ROOT, 'build-art', 'modern-interiors');
const SCENE_DIR = path.join(ROOT, 'scenes');
const GENERATOR = path.join('2_Characters', 'Character_Generator');

// Mirrors ACCESSORY in src/characters.js (a test keeps the two in step).
const DEFAULT_ACCESSORIES = /^Accessory_(03_Backpack|04_Snapback|11_Beanie|12_Mustache|13_Beard|15_Glasses|16_Monocle)_/;

// Every value of the given key anywhere in a parsed JSON tree.
function collect(node, key, out = []) {
  if (Array.isArray(node)) node.forEach((n) => collect(n, key, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === key) out.push(v);
      else collect(v, key, out);
    }
  }
  return out;
}

function sceneNeeds(sceneDir = SCENE_DIR) {
  const images = new Set();
  const styles = new Set();
  for (const file of fs.readdirSync(sceneDir).filter((f) => f.endsWith('.json'))) {
    const json = JSON.parse(fs.readFileSync(path.join(sceneDir, file), 'utf8'));
    collect(json, 'img').forEach((v) => typeof v === 'string' && images.add(v));
    collect(json, 'accessoryStyles').forEach((v) => Array.isArray(v) && v.forEach((s) => styles.add(s)));
  }
  return { images: [...images].sort(), styles: [...styles].sort() };
}

function wantedAccessory(file, styles) {
  if (DEFAULT_ACCESSORIES.test(file)) return true;
  return styles.length > 0 && new RegExp(`^Accessory_(${styles.join('|')})_`).test(file);
}

function copy(rel, from, to) {
  fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
  fs.copyFileSync(path.join(from, rel), path.join(to, rel));
}

function stage({ source = SOURCE, target = TARGET, sceneDir = SCENE_DIR } = {}) {
  fs.rmSync(target, { recursive: true, force: true });
  if (!fs.existsSync(source)) return null;
  const { images, styles } = sceneNeeds(sceneDir);
  const missing = [];
  let count = 0;
  for (const rel of images) {
    if (!fs.existsSync(path.join(source, rel))) missing.push(rel);
    else copy(rel, source, target), count++;
  }
  for (const category of ['Bodies', 'Eyes', 'Outfits', 'Hairstyles', 'Accessories']) {
    const dir = path.join(GENERATOR, category, '16x16');
    for (const file of fs.readdirSync(path.join(source, dir)).filter((f) => f.endsWith('.png'))) {
      if (category === 'Accessories' && !wantedAccessory(file, styles)) continue;
      copy(path.join(dir, file), source, target);
      count++;
    }
  }
  return { count, missing };
}

module.exports = { stage, sceneNeeds, wantedAccessory, DEFAULT_ACCESSORIES };

if (require.main === module) {
  const result = stage();
  if (!result) {
    if (process.argv.includes('--require-art')) {
      console.error('assets/modern-interiors/ is missing; see docs/ASSETS.md');
      process.exit(1);
    }
    console.warn('No art pack found: building without it (the app will draw its fallback shapes).');
  } else if (result.missing.length) {
    console.error(`Scenes name images that are not in the pack:\n  ${result.missing.join('\n  ')}`);
    process.exit(1);
  } else {
    const bytes = (function size(dir) {
      return fs.readdirSync(dir, { withFileTypes: true }).reduce(
        (n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
    })(TARGET);
    console.log(`Staged ${result.count} art files (${(bytes / 1048576).toFixed(1)} MB) in build-art/`);
  }
}
