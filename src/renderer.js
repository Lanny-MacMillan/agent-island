const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');

// Draw at low resolution and scale up so every "pixel" is chunky.
const SCALE = 3;
canvas.width = Math.floor(window.innerWidth / SCALE);
canvas.height = Math.floor(window.innerHeight / SCALE);
canvas.style.width = `${canvas.width * SCALE}px`;
canvas.style.height = `${canvas.height * SCALE}px`;

let W = canvas.width;
let FLOOR_Y = canvas.height - 6;

// The window can be shrunk (page zoom), which changes how many art pixels fit across it.
window.addEventListener('resize', () => {
  if (document.body.classList.contains('collapsed')) return; // the pill window is tiny on purpose
  const width = Math.floor(window.innerWidth / SCALE);
  const height = Math.floor(window.innerHeight / SCALE);
  if (width === canvas.width && height === canvas.height) return;
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width * SCALE}px`;
  canvas.style.height = `${height * SCALE}px`;
  W = width;
  FLOOR_Y = height - 6;
  if (scene) {
    stars = buildStars(scene.background.stars || 0);
    renderLabels();
  }
});

// Everything about how the office looks and where work happens comes from the active scene.
// `sceneBase` is the scene as it was loaded; `scene` is that with the rest area planned (see seats.js)
// for this strip width, the chosen size and how far the furniture beside the couch reaches.
let scene = null;
let sceneBase = null;
let islandSize = 'large';
let seatKey = '';
let stars = [];

const npcs = [];
let nextId = 0;

let labelsOn = true;

// Name plates for the stations. Positions are scene data (station fractions), drawn as crisp DOM text.
function renderLabels() {
  const box = document.getElementById('labels');
  box.replaceChildren();
  if (!labelsOn || !scene.labels) return;
  const add = (text, canvasX) => {
    const el = document.createElement('div');
    el.className = 'label';
    el.textContent = text;
    el.style.left = `${Math.round(canvasX * SCALE)}px`;
    box.append(el);
  };
  for (const [key, [title]] of Object.entries(scene.labels)) {
    if (key === 'desk') scene.desks.forEach((d) => add(title, d * W + 25));
    else if (key === scene.rest.station) add(title, restX() + scene.rest.seats[Math.floor(scene.rest.seats.length / 2)] + 8);
    else add(title, scene.stations[key] * W + 4);
  }
}

// Project-name tags under each agent. Real DOM text stays crisp; positions follow the agents every frame.
// Tags that would overprint each other stack in rows, and shorten if even the rows are full (see tags.js).
let namesOn = true;
const TAG_ROW = 15; // css px between stacked tag rows
const nameTags = new Map(); // npc id -> element
function syncNames() {
  const live = new Set();
  const shown = [];
  const badges = Kinds.showBadges(npcs.map((n) => n.kind));
  for (const n of namesOn ? npcs : []) {
    if (!n.label) continue;
    live.add(n.id);
    let el = nameTags.get(n.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'agent-name';
      document.getElementById('names').append(el);
      nameTags.set(n.id, el);
    }
    const badge = badges && n.kind ? n.kind : '';
    // The badge is a CSS ::before, so the tag's text stays just the label.
    if (el._badge !== badge) {
      el._badge = badge;
      if (badge) {
        el.dataset.badge = Kinds.KINDS[badge].badge;
        el.style.setProperty('--kind', Kinds.KINDS[badge].color);
      } else {
        delete el.dataset.badge;
        el.style.removeProperty('--kind');
      }
      el._width = null; // the badge changes the tag's width, so measure it again
    }
    if (el.textContent !== n.label) {
      el.textContent = n.label;
      el._width = null;
    }
    if (el._width == null) {
      el.style.maxWidth = 'none'; // measure the full text once; the layout below decides how much to show
      el._width = el.offsetWidth;
      el._cap = null;
    }
    shown.push({ el, center: (n.x + 3) * SCALE, width: el._width });
  }
  const placed = Tags.layoutTags(shown);
  shown.forEach(({ el, center }, i) => {
    el.style.transform = `translate(${Math.round(center)}px, ${-placed.rows[i] * TAG_ROW}px) translateX(-50%)`;
    if (el._cap !== placed.cap) {
      el._cap = placed.cap;
      el.style.maxWidth = `${placed.cap}px`;
    }
  });
  for (const [id, el] of nameTags) {
    if (live.has(id)) continue;
    el.remove();
    nameTags.delete(id);
  }
}

const spriteWidth = (s) => {
  const img = Artwork.get(s.img);
  return img ? img.width : null;
};

// Cheap to call every frame: it only re-plans when the width, the size or the measured furniture changes.
function planSeats() {
  if (!sceneBase) return;
  const edge = Seats.neighborEdge(sceneBase, W, spriteWidth);
  const key = `${W}|${islandSize}|${edge}`;
  if (key === seatKey) return;
  seatKey = key;
  scene = Seats.apply(sceneBase, { W, size: islandSize, leftEdge: edge });
  renderLabels();
}

function applyScene(next) {
  sceneBase = next;
  scene = next;
  seatKey = '';
  planSeats();
  renderLabels();
  Characters.configure(scene.characters);
  stars = buildStars(scene.background.stars || 0);
}

// Deterministic so the sky doesn't reshuffle every time the scene is applied.
function buildStars(count) {
  let seed = 7;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  return Array.from({ length: count }, () => ({
    x: Math.floor(rnd() * W),
    y: Math.floor(rnd() * (FLOOR_Y - 2)),
    p: rnd() * Math.PI * 2,
  }));
}

function addNpc(sessionId = null) {
  const npc = {
    id: nextId++,
    sessionId,
    station: 'rest',
    attention: false, // true while the agent is waiting on the user
    emote: null, // bubble kind shown while working, from the scene's `emotes`
    restSince: Date.now(),
    x: Math.random() * (W - 20) + 10,
    dir: 1,
    shirtIndex: nextId,
    lane: 0, // which row of a crowd it stands in (0 = front); laneY eases toward it
    laneY: 0,
    phase: Math.random() * Math.PI * 2,
  };
  npcs.push(npc);
  return npc;
}

const spriteKey = (n) => n.sessionId ?? `npc-${n.id}`;

function removeNpc(sessionId) {
  const i = sessionId == null ? npcs.length - 1 : npcs.findIndex((n) => n.sessionId === sessionId);
  if (i >= 0) {
    Characters.release(spriteKey(npcs[i]));
    npcs.splice(i, 1);
  }
}

// The worker shown at launch so the island isn't empty; real agents replace it.
let placeholder = null;

// Events that arrive while the scene is still loading (restored agents) are replayed afterwards.
const earlyEvents = [];

function onAgentEvent(evt) {
  if (!scene) return void earlyEvents.push(evt);
  const { id, event } = evt;
  if (placeholder) {
    removeNpc(placeholder.sessionId);
    placeholder = null;
  }
  if (event === 'SessionEnd') return removeNpc(id);
  const npc = npcs.find((n) => n.sessionId === id) || addNpc(id);
  if (evt.label) npc.label = evt.label;
  if (Kinds.isKind(evt.kind)) npc.kind = evt.kind;
  Behavior.applyAgentEvent(npc, evt, scene);
}

const restX = () => Behavior.restX(scene, W);
const restSeats = () => Behavior.restSeats(scene, W);
const placement = (n) => Behavior.placement(n, npcs, scene, W);

function targetX(n) {
  return placement(n).x;
}

// ---- scene drawing ---------------------------------------------------------

function rect(color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function anchorX(at, deskIndex) {
  if (at.desk != null) return scene.desks[deskIndex] * W + (at.dx || 0);
  if (at.station != null) return scene.stations[at.station] * W + (at.dx || 0);
  if (at.fromRight != null) return W - at.fromRight;
  return (at.x || 0) * W + (at.dx || 0);
}

// Shape colors may blink between `c` and `blink.c2` (the string "none" skips the draw).
function drawShapes(shapes, ox, t) {
  for (const s of shapes) {
    const color = s.blink && !(Math.floor(t / s.blink.ms) % 2) ? s.blink.c2 : s.c;
    if (color === 'none') continue;
    rect(color, ox + s.r[0], FLOOR_Y + s.r[1], s.r[2], s.r[3]);
  }
}

// Sprites sit on the floor line (or `top` pixels from the strip's top); `clip` draws only part of
// the image, which lets one sprite be split into a layer behind agents and one in front. Items
// fall back to their drawn shapes until every sprite has loaded, or when no art is installed.
function drawItem(item, ox, t) {
  let sprites = item.sprite ? [].concat(item.sprite) : [];
  // `fill: "seats"` repeats the sprite row (cycling its images) to cover every chair.
  if (item.fill === 'seats' && sprites.length) {
    const [x0, y0] = sprites[0].at || [0, 0];
    sprites = restSeats().map((_, i) => ({ ...sprites[i % sprites.length], at: [x0 + i * 32, y0] }));
  }
  const images = sprites.map((s) => Artwork.get(s.img));
  if (!sprites.length || images.some((img) => !img)) return drawShapes(item.shapes, ox, t);

  sprites.forEach((s, k) => {
    const img = images[k];
    const [dx, dy] = s.at || [0, 0];
    const [sx, sy, sw, sh] = s.clip || [0, 0, img.width, img.height];
    const y = s.top != null ? s.top + sy : FLOOR_Y + dy - img.height + sy;
    ctx.drawImage(img, sx, sy, sw, sh, Math.round(ox + dx), Math.round(y), sw, sh);
  });
}

function drawFurniture(layer, t) {
  for (const item of scene.furniture) {
    if ((item.layer || 'back') !== layer) continue;
    if (item.at.desk != null) {
      scene.desks.forEach((_, d) => drawItem(item, anchorX(item.at, d), t));
    } else {
      drawItem(item, anchorX(item.at), t);
    }
  }
}

const TILE = 16;
const WALL_HEIGHT = 2 * TILE;

function drawTile(sheet, [col, row], x, y) {
  ctx.drawImage(sheet, col * TILE, row * TILE, TILE, TILE, x, y, TILE, TILE);
}

function drawBackground(t) {
  const bg = scene.background;
  const walls = bg.wallArt && Artwork.get(bg.wallArt.img);
  const floors = bg.floorArt && Artwork.get(bg.floorArt.img);

  if (walls && floors) {
    // Tiled wall (two tiles tall) above a tiled floor that fills the rest of the strip.
    for (let x = 0; x < W; x += TILE) {
      drawTile(walls, bg.wallArt.top, x, 0);
      drawTile(walls, bg.wallArt.bottom, x, TILE);
      for (let y = WALL_HEIGHT; y < canvas.height; y += TILE) drawTile(floors, bg.floorArt.tile, x, y);
    }
    return;
  }

  rect(bg.wall, 0, 0, W, canvas.height);
  for (const s of stars) rect(Math.sin(t / 600 + s.p) > 0.2 ? '#ffffff' : '#8892b0', s.x, s.y, 1, 1);
  rect(bg.floor, 0, FLOOR_Y, W, canvas.height - FLOOR_Y);
}

// ---- NPCs ------------------------------------------------------------------

const poseFor = (n, walking, seated) => Behavior.poseFor(n, walking, seated, scene);

function drawBubble(cx, topY, t) {
  const bob = Math.floor(t / 350) % 2;
  rect('#f4f4f0', cx - 4, topY - 9 - bob, 8, 8);
  rect('#e4572e', cx, topY - 8 - bob, 1, 4);
  rect('#e4572e', cx, topY - 3 - bob, 1, 1);
}

const emoteKind = (n) => Behavior.emoteKind(n, scene);

// Returns false when the scene has no emotes or the art isn't loaded, so callers can fall back.
function drawEmote(kind, cx, headTop) {
  const cfg = scene.emotes;
  const sheet = cfg && Artwork.get(cfg.img);
  if (!sheet || !cfg.kinds[kind]) return false;
  const [col, row] = cfg.kinds[kind];
  const frame = Math.floor(performance.now() / (cfg.ms || 450)) % 2;
  ctx.drawImage(sheet, (col + frame) * TILE, row * TILE, TILE, TILE, Math.round(cx - TILE / 2), Math.round(headTop - 13), TILE, TILE);
  return true;
}

// The floor line an agent stands on: crowds stand a few px higher in each row further back.
const floorOf = (n) => FLOOR_Y - Math.round(n.laneY);
const bottomOf = (n, walking, seated) => (!walking && seated ? floorOf(n) - scene.rest.sitDrop : floorOf(n));

function drawSpriteNpc(n, sheet, t, walking, seated) {
  const [pose, facing] = poseFor(n, walking, seated);
  Characters.draw(ctx, sheet, pose, facing, t, n.x + 3, bottomOf(n, walking, seated), n.phase);
}

// Bubbles are drawn after every agent so a neighbour never covers one, least of all a waiting agent's "!".
function drawSpriteBubble(n, t, walking, seated) {
  const kind = walking ? null : emoteKind(n);
  const cx = n.x + 3;
  const headTop = bottomOf(n, walking, seated) - Characters.HEIGHT;
  if (kind && !drawEmote(kind, cx, headTop) && n.attention) drawBubble(cx, headTop, t);
}

function drawNpc(n, t, walking, seated) {
  const sheet = Characters.spriteFor(spriteKey(n));
  if (sheet) return drawSpriteNpc(n, sheet, t, walking, seated);
  const floor = floorOf(n);

  const sitting = !walking && seated;
  const facingFront = sitting || n.attention;
  const step = walking ? Math.floor((t / 160 + n.phase) % 2) : 0;
  const x = Math.round(n.x);
  // Seated NPCs drop so the front of the rest furniture hides their legs.
  const y = sitting ? floor - scene.rest.sitDrop : floor;
  const shirt = scene.shirts[n.shirtIndex % scene.shirts.length];
  rect('#2b2d42', x + 1, y - 3, 1, 3 - step); // legs
  rect('#2b2d42', x + 4, y - 3, 1, 2 + step);
  rect(shirt, x, y - 8, 6, 5); // body
  rect('#f2c9a0', x + 1, y - 13, 4, 5); // head
  if (facingFront) {
    rect('#111', x + 1, y - 11, 1, 1); // both eyes
    rect('#111', x + 4, y - 11, 1, 1);
  } else {
    rect('#111', x + (n.dir > 0 ? 4 : 1), y - 11, 1, 1); // eye on the facing side
  }

  if (n.attention) {
    // Waving hand and a bobbing "!" bubble.
    const wave = Math.floor((t / 200 + n.phase) % 2);
    rect('#f2c9a0', x + 6, y - 10 - wave, 1, 2);
    const bob = Math.floor(t / 350) % 2;
    rect('#f4f4f0', x - 1, y - 24 - bob, 8, 8);
    rect('#e4572e', x + 3, y - 23 - bob, 1, 4);
    rect('#e4572e', x + 3, y - 18 - bob, 1, 1);
  } else if (!walking && !sitting) {
    // Working: hands moving out in front of the body.
    const tap = Math.floor((t / 120 + n.phase) % 2);
    rect('#f2c9a0', x + (n.dir > 0 ? 6 : -1), y - 7 + tap, 1, 1);
  }
}

// Redraw only as fast as the scene needs: full rate while someone walks, a slow idle rate otherwise,
// and almost nothing while collapsed. An always-on app has to be quiet on the CPU and battery.
const FRAME_MS = { walking: 33, idle: 66, collapsed: 250 };
let lastDraw = -Infinity;
let wasWalking = true;

// Between slow frames a timer sleeps instead of waking at 60Hz just to skip the draw.
function nextFrame(ms) {
  if (ms > 40) setTimeout(() => requestAnimationFrame(tick), ms - 20);
  else requestAnimationFrame(tick);
}

function tick(t) {
  const collapsed = document.body.classList.contains('collapsed');
  const wait = collapsed ? FRAME_MS.collapsed : wasWalking ? FRAME_MS.walking : FRAME_MS.idle;
  if (t - lastDraw < wait - 4) return nextFrame(0);
  const frames = Math.min(4, (t - lastDraw) / 16.7); // keeps walking speed the same at any frame rate
  lastDraw = t;
  wasWalking = false;
  if (collapsed) return nextFrame(FRAME_MS.collapsed);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (scene) {
    planSeats();
    drawBackground(t);
    drawFurniture('back', t);

    const drawn = [];
    for (const n of npcs) {
      const spot = placement(n);
      const dx = spot.x - n.x;
      const walking = Math.abs(dx) > 1;
      if (walking) {
        wasWalking = true;
        n.dir = dx > 0 ? 1 : -1;
        n.x += Math.sign(dx) * Math.min(0.9 * (Number.isFinite(frames) ? frames : 1), Math.abs(dx));
      }
      // Step into the row (a few px back or forward) instead of jumping.
      const rowY = (spot.lane || 0) * Behavior.LANE_STEP;
      if (n.laneY !== rowY) {
        wasWalking = true;
        n.laneY = Math.abs(rowY - n.laneY) < 0.3 ? rowY : n.laneY + (rowY - n.laneY) * 0.35;
      }
      drawn.push({ n, walking, seated: spot.seated });
    }
    // Rows further back first so the front row covers them, and a waiting agent last within its row.
    drawn.sort((a, b) => b.n.laneY - a.n.laneY || a.n.attention - b.n.attention);
    for (const d of drawn) drawNpc(d.n, t, d.walking, d.seated);

    drawFurniture('front', t);
    for (const d of drawn) if (Characters.spriteFor(spriteKey(d.n))) drawSpriteBubble(d.n, t, d.walking, d.seated);
  }
  syncNames();
  nextFrame(wasWalking ? FRAME_MS.walking : FRAME_MS.idle);
}

// The window ignores the mouse; it only catches clicks while the pointer is over the Menu button.
const menuCta = document.getElementById('menu-cta');
menuCta.addEventListener('mouseenter', () => window.island.setClickable(true));
menuCta.addEventListener('mouseleave', () => window.island.setClickable(false));
menuCta.addEventListener('click', () => window.island.openMenu());

window.island.onAdd(() => addNpc());
window.island.onRemove(() => removeNpc());
window.island.onPeek((on) => document.body.classList.toggle('peek', on));
window.island.onNames((on) => {
  namesOn = on;
  syncNames();
});
window.island.onSize((size) => {
  islandSize = size;
  planSeats();
});
window.island.onCollapsed((on) => document.body.classList.toggle('collapsed', on));
const showCta = document.getElementById('show-cta');
showCta.addEventListener('mouseenter', () => window.island.setClickable(true));
showCta.addEventListener('mouseleave', () => window.island.setClickable(false));
showCta.addEventListener('click', () => {
  window.island.setClickable(false);
  window.island.showIsland();
});
window.island.onAgentEvent(onAgentEvent);
window.island.onScene(applyScene);
window.island.onLabels((on) => {
  labelsOn = on;
  renderLabels();
});

Promise.all([window.island.getScene(), window.island.getLabels(), Characters.init(), Artwork.init()]).then(([initial, labels]) => {
  labelsOn = labels;
  applyScene(initial);
  placeholder = addNpc('placeholder');
  earlyEvents.splice(0).forEach(onAgentEvent);
});
requestAnimationFrame(tick);
