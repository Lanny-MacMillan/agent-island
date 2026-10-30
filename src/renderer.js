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
const SHIRTS = ['#e4572e', '#29a3a3', '#f3a712', '#7a5cfa', '#6bbf59', '#e0457b'];

// Where each kind of work happens, as a fraction of the strip's width.
const DESK_SLOTS = [0.04, 0.13, 0.22, 0.31];
const STATIONS = {
  copier: 0.40,
  shelf: 0.49,
  rack: 0.58,
  board: 0.67,
  meeting: 0.77,
  couch: 0.89,
};
const COUCH_SEATS = 3;

// Which tool sends the agent where. Anything unlisted means desk work.
const TOOL_STATION = {
  Write: 'copier',
  Read: 'shelf',
  Grep: 'shelf',
  Glob: 'shelf',
  Bash: 'rack',
  WebFetch: 'board',
  WebSearch: 'board',
  Task: 'meeting',
  Agent: 'meeting',
};

const npcs = [];
let nextId = 0;

function addNpc(sessionId = null) {
  const npc = {
    id: nextId++,
    sessionId,
    station: 'couch',
    attention: false, // true while the agent is waiting on the user
    x: Math.random() * (W - 20) + 10,
    dir: 1,
    shirt: SHIRTS[nextId % SHIRTS.length],
    phase: Math.random() * Math.PI * 2,
  };
  npcs.push(npc);
  return npc;
}

function removeNpc(sessionId) {
  const i = sessionId == null ? npcs.length - 1 : npcs.findIndex((n) => n.sessionId === sessionId);
  if (i >= 0) npcs.splice(i, 1);
}

function onAgentEvent({ id, event, tool }) {
  if (event === 'SessionEnd') return removeNpc(id);
  const npc = npcs.find((n) => n.sessionId === id) || addNpc(id);
  // Claude is asking for something: stay put, turn to face the user.
  if (event === 'Notification') {
    npc.attention = true;
    return;
  }
  npc.attention = false;
  if (event === 'PreToolUse') npc.station = TOOL_STATION[tool] || 'desk';
  else if (event === 'UserPromptSubmit') npc.station = 'desk';
  else npc.station = 'couch'; // SessionStart, Stop: done and waiting for the next prompt
}

function targetX(n) {
  if (n.attention) return n.x;
  const i = npcs.indexOf(n);
  if (n.station === 'desk') return DESK_SLOTS[i % DESK_SLOTS.length] * W + 6;
  if (n.station === 'couch') {
    const seat = npcs.filter((o) => o.station === 'couch' && !o.attention).indexOf(n);
    return couchX() + 3 + (seat % COUCH_SEATS) * 10;
  }
  // Spread agents sharing a station so they don't stack on one pixel.
  return STATIONS[n.station] * W + ((i % 3) - 1) * 9;
}

function couchX() {
  return STATIONS.couch * W - 17;
}

// ---- furniture -------------------------------------------------------------

function rect(color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function drawDesk(x, t) {
  rect('#8a5a34', x, FLOOR_Y - 9, 16, 2); // top
  rect('#6b4226', x + 1, FLOOR_Y - 7, 2, 7); // legs
  rect('#6b4226', x + 13, FLOOR_Y - 7, 2, 7);
  rect('#1d2433', x + 9, FLOOR_Y - 18, 7, 9); // monitor
  rect('#4cc9f0', x + 10, FLOOR_Y - 17, 5, 6);
  rect('#1d2433', x + 12, FLOOR_Y - 10, 1, 1);
}

function drawCopier(x, t) {
  rect('#b8bcc4', x, FLOOR_Y - 12, 18, 12);
  rect('#8d93a0', x, FLOOR_Y - 14, 18, 3); // lid
  rect('#2b2d42', x + 3, FLOOR_Y - 8, 12, 2); // paper slot
  rect(Math.floor(t / 300) % 2 ? '#6bbf59' : '#2f5d2b', x + 14, FLOOR_Y - 11, 2, 1);
}

function drawShelf(x) {
  rect('#6b4226', x, FLOOR_Y - 26, 20, 26);
  const books = ['#e4572e', '#29a3a3', '#f3a712', '#7a5cfa', '#e0457b'];
  for (let row = 0; row < 3; row++) {
    rect('#4a2e18', x + 1, FLOOR_Y - 24 + row * 8 + 6, 18, 1);
    for (let b = 0; b < 6; b++) rect(books[(b + row) % books.length], x + 2 + b * 3, FLOOR_Y - 24 + row * 8 + 1, 2, 5);
  }
}

function drawRack(x, t) {
  rect('#222736', x, FLOOR_Y - 22, 14, 22);
  for (let r = 0; r < 4; r++) {
    rect('#3a4157', x + 1, FLOOR_Y - 20 + r * 5, 12, 3);
    const on = Math.floor(t / (200 + r * 90)) % 2;
    rect(on ? '#6bbf59' : '#2f5d2b', x + 2, FLOOR_Y - 19 + r * 5, 1, 1);
    rect(on ? '#f3a712' : '#6b4f0a', x + 4, FLOOR_Y - 19 + r * 5, 1, 1);
  }
}

function drawBoard(x) {
  rect('#8d93a0', x, FLOOR_Y - 24, 22, 15);
  rect('#f4f4f0', x + 1, FLOOR_Y - 23, 20, 13);
  rect('#e4572e', x + 3, FLOOR_Y - 20, 8, 1);
  rect('#29a3a3', x + 3, FLOOR_Y - 17, 12, 1);
  rect('#7a5cfa', x + 3, FLOOR_Y - 14, 6, 1);
  rect('#6b4226', x + 10, FLOOR_Y - 9, 2, 9); // stand
}

function drawMeeting(x) {
  rect('#8a5a34', x, FLOOR_Y - 8, 24, 3); // table
  rect('#6b4226', x + 3, FLOOR_Y - 5, 2, 5);
  rect('#6b4226', x + 19, FLOOR_Y - 5, 2, 5);
  rect('#f4f4f0', x + 8, FLOOR_Y - 10, 5, 2); // papers
}

function drawCoffee(x, t) {
  rect('#7b4b2a', x, FLOOR_Y - 10, 10, 10);
  rect('#222736', x + 1, FLOOR_Y - 9, 8, 4);
  rect('#f4f4f0', x + 3, FLOOR_Y - 4, 4, 3); // cup
  if (Math.floor(t / 400) % 2) rect('#cfd4dc', x + 4, FLOOR_Y - 6, 1, 1); // steam
}

// The couch is drawn in two layers so seated NPCs sit between the back and the seat front.
function drawCouchBack(x) {
  rect('#7a3b4a', x, FLOOR_Y - 17, 34, 11);
}

function drawCouchFront(x) {
  rect('#a24d63', x, FLOOR_Y - 6, 34, 6); // seat
  rect('#8c3f54', x - 2, FLOOR_Y - 11, 3, 11); // arms
  rect('#8c3f54', x + 33, FLOOR_Y - 11, 3, 11);
}

function drawOffice(t) {
  rect('rgba(30, 34, 48, 0.55)', 0, 0, W, canvas.height); // back wall
  rect('rgba(48, 53, 74, 0.9)', 0, FLOOR_Y, W, canvas.height - FLOOR_Y); // floor

  const slots = Math.max(DESK_SLOTS.length, 1);
  for (let s = 0; s < slots; s++) drawDesk(DESK_SLOTS[s] * W, t);
  drawCopier(STATIONS.copier * W - 9, t);
  drawShelf(STATIONS.shelf * W - 10);
  drawRack(STATIONS.rack * W - 7, t);
  drawBoard(STATIONS.board * W - 11);
  drawMeeting(STATIONS.meeting * W - 12);
  drawCoffee(W - 14, t);
  drawCouchBack(couchX());
}

// ---- NPCs ------------------------------------------------------------------

function drawNpc(n, t, walking) {
  const sitting = !walking && !n.attention && n.station === 'couch';
  const facingFront = sitting || n.attention;
  const step = walking ? Math.floor((t / 160 + n.phase) % 2) : 0;
  const x = Math.round(n.x);
  // Seated NPCs drop 3px so the couch's seat front hides their legs.
  const y = sitting ? FLOOR_Y - 3 : FLOOR_Y;
  rect('#2b2d42', x + 1, y - 3, 1, 3 - step); // legs
  rect('#2b2d42', x + 4, y - 3, 1, 2 + step);
  rect(n.shirt, x, y - 8, 6, 5); // body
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
  drawOffice(t);

  for (const n of npcs) {
    const dx = targetX(n) - n.x;
    const walking = Math.abs(dx) > 1;
    if (walking) {
      n.dir = dx > 0 ? 1 : -1;
      n.x += Math.sign(dx) * Math.min(0.9, Math.abs(dx));
    }
    drawNpc(n, t, walking);
  }
  drawCouchFront(couchX());
  requestAnimationFrame(tick);
}

window.island.onAdd(() => addNpc());
window.island.onRemove(() => removeNpc());
window.island.onAgentEvent(onAgentEvent);

addNpc();
requestAnimationFrame(tick);
