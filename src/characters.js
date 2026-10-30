// Layered pixel characters from the Modern Interiors pack. When the art isn't installed (it is
// never committed), init() resolves false and the renderer falls back to its drawn stand-ins.
const Characters = (() => {
  const FW = 16;
  const FH = 32;
  // Every animation row stores its directions back to back, six frames each.
  const FACING = { right: 0, up: 6, left: 12, down: 18 };
  const ANIMS = {
    idle: { row: 1, frames: 6, ms: 180, dirs: FACING },
    walk: { row: 2, frames: 6, ms: 110, dirs: FACING },
    sit: { row: 4, frames: 6, ms: 220, dirs: { right: 0, left: 6 } }, // profile only
    phone: { row: 6, frames: 6, ms: 150, dirs: { down: 3 } }, // the looping part of the clip
    read: { row: 7, frames: 6, ms: 180, dirs: { down: 0 } },
  };
  // Costume accessories (zombie, policeman, ...) are held back for special characters.
  const ACCESSORY = /^Accessory_(03_Backpack|04_Snapback|11_Beanie|12_Mustache|13_Beard|15_Glasses|16_Monocle)_/;

  let parts = null;
  let style = {};
  const images = new Map();
  const sprites = new Map();

  // A scene can choose which accessories agents wear (`accessoryStyles`, like "09_Zombie") and how
  // often (`accessoryChance`). Changing it re-rolls every agent's look.
  function configure(next) {
    style = next || {};
    sprites.clear();
  }

  async function init() {
    parts = await window.island.getCharacterParts();
    return parts !== null;
  }

  function hash(text) {
    let h = 2166136261;
    for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
  }

  function rng(seed) {
    let s = seed;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The same session id always produces the same character.
  function look(id) {
    const rand = rng(hash(id));
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const layers = [
      ['Bodies', pick(parts.bodies)],
      ['Eyes', pick(parts.eyes)],
      ['Outfits', pick(parts.outfits)],
      ['Hairstyles', pick(parts.hairstyles)],
    ];
    const allowed = style.accessoryStyles
      ? new RegExp(`^Accessory_(${style.accessoryStyles.join('|')})_`)
      : ACCESSORY;
    const accessories = parts.accessories.filter((f) => allowed.test(f));
    const chance = style.accessoryChance ?? 0.4;
    if (accessories.length && rand() < chance) layers.push(['Accessories', pick(accessories)]);
    return layers;
  }

  function loadImage(category, file) {
    const url = `${parts.base}/${category}/16x16/${encodeURIComponent(file)}`;
    if (!images.has(url)) {
      images.set(
        url,
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`could not load ${url}`));
          img.src = url;
        })
      );
    }
    return images.get(url);
  }

  // Returns the composited sheet once its layers have loaded, null until then.
  function spriteFor(id) {
    if (!parts) return null;
    const known = sprites.get(id);
    if (known) return known.canvas;

    const entry = { canvas: null };
    sprites.set(id, entry);
    Promise.all(look(id).map(([category, file]) => loadImage(category, file)))
      .then((layers) => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(...layers.map((i) => i.width));
        canvas.height = Math.max(...layers.map((i) => i.height));
        const cx = canvas.getContext('2d');
        layers.forEach((img) => cx.drawImage(img, 0, 0));
        entry.canvas = canvas;
      })
      .catch((err) => console.error(`[characters] ${err.message}`));
    return null;
  }

  function release(id) {
    sprites.delete(id);
  }

  // Draws one frame with its feet at (cx, bottomY).
  function draw(ctx, sheet, pose, facing, t, cx, bottomY, phase = 0) {
    const anim = ANIMS[pose] || ANIMS.idle;
    const start = facing in anim.dirs ? anim.dirs[facing] : Object.values(anim.dirs)[0];
    const frame = start + (Math.floor((t + phase * 200) / anim.ms) % anim.frames);
    ctx.drawImage(sheet, frame * FW, anim.row * FH, FW, FH, Math.round(cx - FW / 2), Math.round(bottomY - FH), FW, FH);
  }

  return { init, configure, spriteFor, release, draw, HEIGHT: FH };
})();
