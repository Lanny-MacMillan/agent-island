const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScene } = require('../src/scene');
const B = require('../src/behavior');

const office = loadScene('office');
const W = 504; // art pixels across a 1512px laptop strip

const npc = (over = {}) => ({ station: 'rest', attention: false, emote: null, restSince: 0, x: 100, ...over });
const event = (name, tool) => ({ event: name, tool: tool || null });

// ---- applyAgentEvent -------------------------------------------------------

test('a known tool sends the agent to its station with the tool emote', () => {
  const scene = { toolStations: { Read: 'shelf' }, toolEmotes: { Read: 'book' } };
  const n = npc();
  B.applyAgentEvent(n, event('PreToolUse', 'Read'), scene);
  assert.equal(n.station, 'shelf');
  assert.equal(n.emote, 'book');
});

test('an unknown tool means desk work with the default think emote', () => {
  const n = npc();
  B.applyAgentEvent(n, event('PreToolUse', 'Mystery'), { toolStations: {} });
  assert.equal(n.station, 'desk');
  assert.equal(n.emote, 'think');
});

test('a prompt sends the agent to a desk, thinking', () => {
  const n = npc({ station: 'rest' });
  B.applyAgentEvent(n, event('UserPromptSubmit'), office);
  assert.equal(n.station, 'desk');
  assert.equal(n.emote, 'think');
});

test('Stop and SessionStart send the agent to rest and start its sleep timer', () => {
  for (const name of ['Stop', 'SessionStart']) {
    const n = npc({ station: 'desk', emote: 'think' });
    B.applyAgentEvent(n, event(name), office, 12345);
    assert.equal(n.station, 'rest');
    assert.equal(n.emote, null);
    assert.equal(n.restSince, 12345);
  }
});

test('a notification makes the agent face you and keeps its station', () => {
  const n = npc({ station: 'desk', emote: 'think' });
  B.applyAgentEvent(n, event('Notification'), office);
  assert.equal(n.attention, true);
  assert.equal(n.station, 'desk');
  assert.equal(n.emote, 'think');
});

test('the next real event clears attention', () => {
  const n = npc({ attention: true });
  B.applyAgentEvent(n, event('PreToolUse', 'Bash'), office);
  assert.equal(n.attention, false);
});

test('the office maps tools to real stations', () => {
  for (const tool of Object.keys(office.toolStations)) {
    const n = npc();
    B.applyAgentEvent(n, event('PreToolUse', tool), office);
    assert.ok(n.station === 'desk' || n.station in office.stations);
  }
});

// ---- restSeats / restX -----------------------------------------------------

test('restX anchors the rest area to its station', () => {
  assert.equal(B.restX(office, W), office.stations.rest * W + office.rest.dx);
});

test('a scene without fill keeps its seats', () => {
  const scene = { ...office, rest: { ...office.rest, fill: false } };
  assert.deepEqual(B.restSeats(scene, 2000), office.rest.seats);
});

test('the office row gets more chairs on wider strips and never fewer than its base', () => {
  const counts = [504, 605, 800, 1146].map((w) => B.restSeats(office, w).length);
  assert.equal(counts[0], 3, 'the laptop strip is full at three');
  assert.ok(counts[2] >= 4, 'an 800px strip fits a fourth chair');
  assert.deepEqual([...counts].sort((a, b) => a - b), counts, 'chairs never decrease with width');
  assert.ok(counts[3] > counts[0]);
});

test('every filled chair fits inside the strip with the reserve left clear', () => {
  for (const w of [504, 800, 1146, 1700]) {
    const seats = B.restSeats(office, w);
    const last = seats[seats.length - 1];
    assert.ok(B.restX(office, w) + last + 19 <= w - office.rest.reserve);
  }
});

// ---- placement -------------------------------------------------------------

test('agents at a desk each stand at their own desk', () => {
  const npcs = [npc({ station: 'desk' }), npc({ station: 'desk' })];
  const xs = npcs.map((n) => B.placement(n, npcs, office, W).x);
  assert.equal(xs[0], office.desks[0] * W + 6);
  assert.equal(xs[1], office.desks[1] * W + 6);
});

test('agents beyond the desk count queue to the left of the desks', () => {
  const count = office.desks.length;
  const npcs = Array.from({ length: count + 2 }, () => npc({ station: 'desk' }));
  const spots = npcs.map((n) => B.placement(n, npcs, office, W).x);
  assert.equal(new Set(spots).size, spots.length, 'no two agents share a spot');
  assert.equal(spots[count], office.desks[0] * W + 6 - 17);
  assert.equal(spots[count + 1], office.desks[1] * W + 6 - 17);
});

test('a waiting agent stays exactly where it is', () => {
  const n = npc({ station: 'desk', attention: true, x: 321 });
  assert.deepEqual(B.placement(n, [n], office, W), { x: 321, seated: false });
});

test('resting agents sit in separate chairs', () => {
  const npcs = [npc(), npc(), npc()];
  const spots = npcs.map((n) => B.placement(n, npcs, office, W));
  assert.ok(spots.every((s) => s.seated));
  assert.equal(new Set(spots.map((s) => s.x)).size, 3);
});

test('a standing agent keeps its chair reserved while a new agent rests', () => {
  const a = npc();
  const npcs = [a];
  const first = B.placement(a, npcs, office, W).x;
  a.attention = true;
  const b = npc();
  npcs.push(b);
  assert.notEqual(B.placement(b, npcs, office, W).x, first);
});

test('agents beyond the chairs stand beside the couch, unseated and apart', () => {
  const chairs = B.restSeats(office, W).length;
  const npcs = Array.from({ length: chairs + 2 }, () => npc());
  const spots = npcs.map((n) => B.placement(n, npcs, office, W));
  const extras = spots.slice(chairs);
  assert.ok(extras.every((s) => !s.seated));
  assert.notEqual(extras[0].x, extras[1].x);
  assert.ok(extras[0].x < B.restX(office, W));
});

test('leaving the rest area gives up the chair', () => {
  const a = npc();
  const npcs = [a];
  B.placement(a, npcs, office, W);
  assert.notEqual(a.seat, null);
  a.station = 'rack';
  B.placement(a, npcs, office, W);
  assert.equal(a.seat, null);
});

test('agents at another station spread around it, shifted by the scene stand offset', () => {
  const scene = { ...office, stand: { rack: -14 } };
  const npcs = [npc({ station: 'rack' }), npc({ station: 'rack' })];
  const xs = npcs.map((n) => B.placement(n, npcs, scene, W).x);
  const centre = scene.stations.rack * W - 14;
  assert.equal(xs[0], centre - 4);
  assert.equal(xs[1], centre + 4);
  const solo = [npc({ station: 'rack' })];
  assert.equal(B.placement(solo[0], solo, scene, W).x, centre);
});

// ---- poseFor / emoteKind ---------------------------------------------------

test('walking agents face the way they walk', () => {
  assert.deepEqual(B.poseFor(npc({ dir: 1 }), true, false, office), ['walk', 'right']);
  assert.deepEqual(B.poseFor(npc({ dir: -1 }), true, false, office), ['walk', 'left']);
});

test('a waiting agent faces the viewer', () => {
  assert.deepEqual(B.poseFor(npc({ attention: true, station: 'desk' }), false, false, office), ['idle', 'down']);
});

test('an agent at rest but not in a chair faces the viewer', () => {
  assert.deepEqual(B.poseFor(npc(), false, false, office), ['idle', 'down']);
});

test('stations use the scene pose, with an upward idle as the fallback', () => {
  const scene = { ...office, poses: { copier: ['phone', 'up'] } };
  assert.deepEqual(B.poseFor(npc({ station: 'copier' }), false, false, scene), ['phone', 'up']);
  assert.deepEqual(B.poseFor(npc({ station: 'rack' }), false, false, scene), ['idle', 'up']);
});

test('waiting beats everything for the emote', () => {
  assert.equal(B.emoteKind(npc({ attention: true, emote: 'think' }), office), 'attention');
});

test('a resting agent falls asleep only after the threshold', () => {
  const scene = { ...office, emotes: { sleepAfterSec: 60 } };
  const n = npc({ restSince: 1000 });
  assert.equal(B.emoteKind(n, scene, 1000 + 59_000), null);
  assert.equal(B.emoteKind(n, scene, 1000 + 61_000), 'sleep');
});

test('the default sleep threshold is three minutes', () => {
  const scene = { ...office, emotes: undefined };
  const n = npc({ restSince: 0 });
  assert.equal(B.emoteKind(n, scene, 179_000), null);
  assert.equal(B.emoteKind(n, scene, 181_000), 'sleep');
});

test('a working agent shows its tool emote', () => {
  assert.equal(B.emoteKind(npc({ station: 'desk', emote: 'hammer' }), office), 'hammer');
});
