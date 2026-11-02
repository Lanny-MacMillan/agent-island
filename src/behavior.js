// What agents do and where they stand, as pure functions of the scene and the agent list. Loaded as
// a plain script by the page (global `Behavior`) and required by the tests. The renderer only draws.
(function (root) {
  const Slots = typeof require === 'function' ? require('./slots') : root.Slots;

  // Updates one agent for a hook event. Creating and removing agents (and SessionEnd) is the
  // caller's job; this only decides station, emote and attention.
  function applyAgentEvent(npc, { event, tool }, scene, now = Date.now()) {
    // Claude is asking for something: stay put, turn to face the user.
    if (event === 'Notification') {
      npc.attention = true;
      return;
    }
    npc.attention = false;
    npc.emote = null;
    if (event === 'PreToolUse') {
      npc.station = scene.toolStations[tool] || 'desk';
      npc.emote = (scene.toolEmotes && scene.toolEmotes[tool]) || 'think';
    } else if (event === 'UserPromptSubmit') {
      npc.station = 'desk';
      npc.emote = 'think';
    } else {
      npc.station = 'rest'; // SessionStart, Stop: done and waiting for the next prompt
      npc.restSince = now;
    }
  }

  // `rest.shift` is how far Seats slid the couch left to make room for more chairs.
  function restX(scene, W) {
    return scene.stations[scene.rest.station] * W + scene.rest.dx + (scene.rest.shift || 0);
  }

  // Seat offsets for the rest area. A scene with `rest.fill` gets more chairs, one per 32px, for as
  // much room as the strip has left (minus `rest.reserve` px at the right edge for furniture).
  function restSeats(scene, W) {
    const base = scene.rest.seats;
    if (!scene.rest.fill || scene.rest.planned) return base; // planned: Seats already chose the count
    const step = 32;
    const seats = [...base];
    const limit = W - (scene.rest.reserve || 0);
    while (restX(scene, W) + seats[seats.length - 1] + step + 19 <= limit) seats.push(seats[seats.length - 1] + step);
    return seats;
  }

  // Crowds spread out sideways and into depth: workers stand `SPACING` px apart, and when a spot
  // runs out of room the extras form a second and third row a few px further back (drawn behind,
  // staggered half a step sideways) instead of piling onto one pixel.
  const SPACING = 13;
  const MAX_LANES = 3;
  const LANE_STEP = 3; // art px each row stands higher on the floor
  const LANE_SHIFT = [0, 0.5, 0.25]; // sideways offset of each row, in steps, so rows interleave

  // Where one of `count` workers stands in a spot with `room` px to spread across: its offset from
  // the middle of that spot and which row (0 = front) it is in.
  function fan(rank, count, room) {
    const perRow = Math.max(2, Math.floor(room / SPACING) + 1);
    const rows = Math.min(MAX_LANES, Math.ceil(count / perRow));
    const lane = rank % rows;
    const index = Math.floor(rank / rows);
    const size = Math.floor(count / rows) + (lane < count % rows ? 1 : 0);
    // Past three full rows the workers squeeze together rather than leave their spot.
    const spacing = size > 1 ? Math.min(SPACING, room / (size - 1 + (rows > 1 ? 0.5 : 0))) : 0;
    return { dx: (index - (size - 1) / 2 + LANE_SHIFT[lane]) * spacing, lane };
  }

  // Free floor around a station: the distance to its nearest neighbour (stations and desks), less a body.
  function roomAround(scene, W, station) {
    const x = scene.stations[station] * W;
    const others = [
      ...Object.entries(scene.stations).filter(([k]) => k !== station).map(([, f]) => f * W),
      ...scene.desks.map((d) => d * W),
    ];
    const gap = Math.min(...others.map((o) => Math.abs(o - x)));
    return Math.max(32, Math.min(96, gap - 6));
  }

  // Where an agent wants to be, whether that spot is a seat, and which row it stands in. Desks and
  // seats are sticky (see slots.js); other stations fan their agents out so none stand on another.
  function placement(n, npcs, scene, W) {
    if (n.station !== scene.rest.station) n.seat = null;
    if (n.station !== 'desk') n.desk = null;
    // A waiting agent stays exactly where it is, in the row it was in.
    if (n.attention) return { x: n.x, seated: false, lane: n.lane || 0 };
    const spot = (x, seated, lane = 0) => {
      n.lane = lane;
      return { x, seated, lane };
    };
    if (n.station === 'desk') {
      const desk = Slots.claimSlot(npcs, n, 'desk', scene.desks.length);
      if (desk != null) return spot(scene.desks[desk] * W + 6, false);
      // More agents than desks: the extras queue in the gaps to the left of each desk, a row back per lap.
      const queue = npcs.filter((o) => o.station === 'desk' && o.desk == null);
      const rank = queue.indexOf(n);
      const lap = 1 + Math.floor(rank / scene.desks.length);
      return spot(scene.desks[rank % scene.desks.length] * W + 6 - lap * 17, false, Math.min(lap, MAX_LANES - 1));
    }
    if (n.station === scene.rest.station) {
      const seats = restSeats(scene, W);
      const seat = Slots.claimSlot(npcs, n, 'seat', seats.length);
      if (seat != null) return spot(restX(scene, W) + seats[seat], true);
      // More agents than seats: the rest stand on the floor beside the couch, as far left as the next station allows.
      const standing = npcs.filter((o) => o.station === n.station && o.seat == null);
      const right = restX(scene, W) - 8;
      const nearest = Math.max(0, ...Object.values(scene.stations).map((f) => f * W).filter((x) => x < right));
      const room = Math.max(32, Math.min(120, right - nearest - 20));
      const f = fan(standing.indexOf(n), standing.length, room);
      return spot(right - room / 2 + f.dx, false, f.lane);
    }
    // `stand` shifts where agents stand relative to a station so they don't hide small furniture.
    const mates = npcs.filter((o) => o.station === n.station);
    const stand = (scene.stand && scene.stand[n.station]) || 0;
    const f = fan(mates.indexOf(n), mates.length, roomAround(scene, W, n.station));
    return spot(scene.stations[n.station] * W + stand + f.dx, false, f.lane);
  }

  // Which animation and facing an agent uses, from what it is doing and the scene's `poses`.
  function poseFor(n, walking, seated, scene) {
    if (walking) return ['walk', n.dir > 0 ? 'right' : 'left'];
    if (n.attention) return ['idle', 'down'];
    if (n.station === scene.rest.station && !seated) return ['idle', 'down'];
    return (scene.poses && scene.poses[n.station]) || ['idle', 'up'];
  }

  // Which emote bubble an agent shows: waiting on the user, working, or asleep after a long rest.
  function emoteKind(n, scene, now = Date.now()) {
    if (n.attention) return 'attention';
    if (n.station === scene.rest.station) {
      const after = ((scene.emotes && scene.emotes.sleepAfterSec) || 180) * 1000;
      return now - n.restSince > after ? 'sleep' : null;
    }
    return n.emote;
  }

  const api = { applyAgentEvent, restX, restSeats, placement, poseFor, emoteKind, fan, roomAround, SPACING, MAX_LANES, LANE_STEP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Behavior = api;
})(typeof window !== 'undefined' ? window : globalThis);
