const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');

// Draw at low resolution and scale up so every "pixel" is chunky.
const SCALE = 3;
canvas.width = Math.floor(window.innerWidth / SCALE);
canvas.height = Math.floor(window.innerHeight / SCALE);
canvas.style.width = `${canvas.width * SCALE}px`;
canvas.style.height = `${canvas.height * SCALE}px`;

const W = canvas.width;
const FLOOR_Y = canvas.height - 6;

// Everything about how the office looks and where work happens comes from the active scene.
let scene = null;
let stars = [];

const npcs = [];
let nextId = 0;

function applyScene(next) {
  scene = next;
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
    x: Math.random() * (W - 20) + 10,
    dir: 1,
    shirtIndex: nextId,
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

function onAgentEvent({ id, event, tool }) {
  if (!scene) return;
  if (event === 'SessionEnd') return removeNpc(id);
  const npc = npcs.find((n) => n.sessionId === id) || addNpc(id);
  // Claude is asking for something: stay put, turn to face the user.
  if (event === 'Notification') {
    npc.attention = true;
    return;
  }
  npc.attention = false;
  if (event === 'PreToolUse') npc.station = scene.toolStations[tool] || 'desk';
  else if (event === 'UserPromptSubmit') npc.station = 'desk';
  else npc.station = 'rest'; // SessionStart, Stop: done and waiting for the next prompt
}

function restX() {
  return scene.stations[scene.rest.station] * W + scene.rest.dx;
}

// Where an agent wants to be and whether that spot is a seat. Agents sharing a station are
// ranked so they spread out instead of stacking on one pixel.
function placement(n) {
  if (n.attention) return { x: n.x, seated: false };
  const mates = npcs.filter((o) => o.station === n.station && !o.attention);
  const rank = mates.indexOf(n);
  if (n.station === 'desk') {
    const lap = Math.floor(rank / scene.desks.length);
    return { x: scene.desks[rank % scene.desks.length] * W + 6 + lap * 8, seated: false };
  }
  if (n.station === scene.rest.station) {
    const seats = scene.rest.seats;
    if (rank < seats.length) return { x: restX() + seats[rank], seated: true };
    // More agents than seats: the rest stand beside the couch.
    return { x: restX() - 8 - (rank - seats.length) * 8, seated: false };
  }
  return { x: scene.stations[n.station] * W + (rank - (mates.length - 1) / 2) * 8, seated: false };
}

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

function drawFurniture(layer, t) {
  for (const item of scene.furniture) {
    if ((item.layer || 'back') !== layer) continue;
    if (item.at.desk != null) {
      scene.desks.forEach((_, d) => drawShapes(item.shapes, anchorX(item.at, d), t));
    } else {
      drawShapes(item.shapes, anchorX(item.at), t);
    }
  }
}

function drawBackground(t) {
  rect(scene.background.wall, 0, 0, W, canvas.height);
  for (const s of stars) rect(Math.sin(t / 600 + s.p) > 0.2 ? '#ffffff' : '#8892b0', s.x, s.y, 1, 1);
  rect(scene.background.floor, 0, FLOOR_Y, W, canvas.height - FLOOR_Y);
}

// ---- NPCs ------------------------------------------------------------------

// Which animation and facing an agent uses, from what it is doing and the scene's `poses`.
function poseFor(n, walking, seated) {
  if (walking) return ['walk', n.dir > 0 ? 'right' : 'left'];
  if (n.attention) return ['idle', 'down'];
  if (n.station === scene.rest.station && !seated) return ['idle', 'down'];
  return (scene.poses && scene.poses[n.station]) || ['idle', 'up'];
}

function drawBubble(cx, topY, t) {
  const bob = Math.floor(t / 350) % 2;
  rect('#f4f4f0', cx - 4, topY - 9 - bob, 8, 8);
  rect('#e4572e', cx, topY - 8 - bob, 1, 4);
  rect('#e4572e', cx, topY - 3 - bob, 1, 1);
}

function drawSpriteNpc(n, sheet, t, walking, seated) {
  const [pose, facing] = poseFor(n, walking, seated);
  const bottom = !walking && seated ? FLOOR_Y - scene.rest.sitDrop : FLOOR_Y;
  const cx = n.x + 3;
  Characters.draw(ctx, sheet, pose, facing, t, cx, bottom, n.phase);
  if (n.attention) drawBubble(cx, bottom - Characters.HEIGHT, t);
}

function drawNpc(n, t, walking, seated) {
  const sheet = Characters.spriteFor(spriteKey(n));
  if (sheet) return drawSpriteNpc(n, sheet, t, walking, seated);

  const sitting = !walking && seated;
  const facingFront = sitting || n.attention;
  const step = walking ? Math.floor((t / 160 + n.phase) % 2) : 0;
  const x = Math.round(n.x);
  // Seated NPCs drop so the front of the rest furniture hides their legs.
  const y = sitting ? FLOOR_Y - scene.rest.sitDrop : FLOOR_Y;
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

function tick(t) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (scene) {
    drawBackground(t);
    drawFurniture('back', t);

    for (const n of npcs) {
      const spot = placement(n);
      const dx = spot.x - n.x;
      const walking = Math.abs(dx) > 1;
      if (walking) {
        n.dir = dx > 0 ? 1 : -1;
        n.x += Math.sign(dx) * Math.min(0.9, Math.abs(dx));
      }
      drawNpc(n, t, walking, spot.seated);
    }

    drawFurniture('front', t);
  }
  requestAnimationFrame(tick);
}

window.island.onAdd(() => addNpc());
window.island.onRemove(() => removeNpc());
window.island.onAgentEvent(onAgentEvent);
window.island.onScene(applyScene);

Promise.all([window.island.getScene(), Characters.init()]).then(([initial]) => {
  applyScene(initial);
  addNpc();
});
requestAnimationFrame(tick);
