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
  assert.deepEqual(B.placement(n, [n], office, W), { x: 321, seated: false, lane: 0 });
  n.lane = 2;
  assert.equal(B.placement(n, [n], office, W).lane, 2, 'and in the row it was in');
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
  assert.equal(xs[0], centre - B.SPACING / 2);
  assert.equal(xs[1], centre + B.SPACING / 2);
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

// ---- crowds ----------------------------------------------------------------

const spots = (list, scene = office, w = W) => list.map((n) => B.placement(n, list, scene, w));
// Two workers "overlap" when they share a row and stand closer than half a body (16px) apart.
const overlaps = (list) => {
  let worst = Infinity;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[i].lane === list[j].lane) worst = Math.min(worst, Math.abs(list[i].x - list[j].x));
    }
  }
  return worst;
};

test('a single worker stands in the middle of its spot, in the front row', () => {
  assert.deepEqual(B.fan(0, 1, 60), { dx: 0, lane: 0 });
});

test('a few workers share one row, a full step apart', () => {
  const room = 64;
  const out = [0, 1, 2, 3].map((i) => B.fan(i, 4, room));
  assert.ok(out.every((o) => o.lane === 0));
  assert.deepEqual(out.map((o) => o.dx), [-19.5, -6.5, 6.5, 19.5]);
});

test('a crowd that does not fit one row forms rows behind, each staggered sideways', () => {
  const out = Array.from({ length: 8 }, (_, i) => B.fan(i, 8, 64));
  assert.deepEqual([...new Set(out.map((o) => o.lane))].sort(), [0, 1]);
  const keys = out.map((o) => `${o.lane}:${o.dx}`);
  assert.equal(new Set(keys).size, 8, 'nobody shares a spot');
  const front = out.filter((o) => o.lane === 0).map((o) => o.dx);
  const back = out.filter((o) => o.lane === 1).map((o) => o.dx);
  assert.ok(back.every((x) => !front.includes(x)), 'the back row stands between the front row');
});

test('a worker never stands on top of another in the same row, from 1 to 24 workers in any room', () => {
  for (const room of [32, 48, 64, 96]) {
    for (let count = 1; count <= 24; count++) {
      const out = Array.from({ length: count }, (_, i) => B.fan(i, count, room));
      const keys = out.map((o) => `${o.lane}:${o.dx}`);
      assert.equal(new Set(keys).size, count, `room ${room}, ${count} workers share a spot`);
      assert.ok(out.every((o) => o.lane >= 0 && o.lane < B.MAX_LANES));
      if (count <= 3 * (Math.floor(room / B.SPACING) + 1)) {
        for (let i = 0; i < count; i++) {
          for (let j = i + 1; j < count; j++) {
            if (out[i].lane === out[j].lane) assert.ok(Math.abs(out[i].dx - out[j].dx) >= 8, `room ${room}, ${count} workers: two stand ${Math.abs(out[i].dx - out[j].dx)}px apart`);
          }
        }
      }
    }
  }
});

test('the crowd stays within the room it was given', () => {
  for (const room of [32, 64, 96]) {
    const out = Array.from({ length: 12 }, (_, i) => B.fan(i, 12, room));
    const xs = out.map((o) => o.dx);
    assert.ok(Math.max(...xs) - Math.min(...xs) <= room + B.SPACING, `room ${room}`);
  }
});

test('room around a station is bounded by its neighbours', () => {
  for (const station of Object.keys(office.stations)) {
    for (const w of [400, 504, 975, 1600]) {
      const r = B.roomAround(office, w, station);
      assert.ok(r >= 32 && r <= 96, `${station} at ${w}: ${r}`);
    }
  }
});

test('twelve workers at one station each get their own spot, none on another', () => {
  for (const station of ['rack', 'copier', 'shelf', 'board', 'meeting']) {
    const list = Array.from({ length: 12 }, () => npc({ station }));
    const out = spots(list);
    assert.equal(new Set(out.map((s) => `${s.lane}:${s.x}`)).size, 12, station);
    assert.ok(out.every((s) => !s.seated));
    assert.ok(overlaps(out) >= 4, `${station}: closest pair in a row is ${overlaps(out)}px`);
  }
});

test('eight workers at the rack fit between the neighbouring stations at a wide strip', () => {
  const wide = 975;
  const list = Array.from({ length: 8 }, () => npc({ station: 'rack' }));
  const xs = spots(list, office, wide).map((s) => s.x);
  const x = office.stations.rack * wide;
  assert.ok(Math.min(...xs) > x - 48 && Math.max(...xs) < x + 48);
  assert.ok(overlaps(spots(list, office, wide)) >= 12);
});

test('twelve finished agents: three seated, nine standing apart on the floor beside the couch', () => {
  const list = Array.from({ length: 12 }, () => npc());
  const out = spots(list);
  const seats = B.restSeats(office, W).length;
  assert.equal(out.filter((s) => s.seated).length, seats);
  const standing = out.filter((s) => !s.seated);
  assert.equal(standing.length, 12 - seats);
  assert.equal(new Set(standing.map((s) => `${s.lane}:${s.x}`)).size, standing.length);
  assert.ok(standing.every((s) => s.x < B.restX(office, W)), 'beside the couch, not behind it');
  assert.ok(overlaps(standing) >= 4);
  // A wide strip has the floor for them; a laptop strip is tight, so they only have to stay apart there.
  const wide = 975;
  const wideSpots = spots(Array.from({ length: 12 }, () => npc()), office, wide).filter((s) => !s.seated);
  assert.ok(wideSpots.every((s) => s.x > office.stations.meeting * wide), 'not in the next station');
  assert.ok(overlaps(wideSpots) >= 12);
});

test('more agents than desks queue in rows, none on another', () => {
  const list = Array.from({ length: 12 }, () => npc({ station: 'desk' }));
  const out = spots(list);
  assert.equal(new Set(out.map((s) => `${s.lane}:${s.x}`)).size, 12);
  assert.ok(out.slice(0, 4).every((s) => s.lane === 0), 'desks are in the front row');
  assert.ok(out.slice(4).every((s) => s.lane >= 1));
});

test('a waiting agent is counted in its station\'s crowd, so others make room for it', () => {
  const waiting = npc({ station: 'rack', attention: true, x: 300 });
  const others = [npc({ station: 'rack' }), npc({ station: 'rack' })];
  const list = [waiting, ...others];
  const out = spots(list);
  assert.equal(out[0].x, 300);
  const spread = new Set(out.map((s) => `${s.lane}:${s.x}`));
  assert.equal(spread.size, 3);
});
