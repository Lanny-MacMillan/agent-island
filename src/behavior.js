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

  function restX(scene, W) {
    return scene.stations[scene.rest.station] * W + scene.rest.dx;
  }

  // Seat offsets for the rest area. A scene with `rest.fill` gets more chairs, one per 32px, for as
  // much room as the strip has left (minus `rest.reserve` px at the right edge for furniture).
  function restSeats(scene, W) {
    const base = scene.rest.seats;
    if (!scene.rest.fill) return base;
    const step = 32;
    const seats = [...base];
    const limit = W - (scene.rest.reserve || 0);
    while (restX(scene, W) + seats[seats.length - 1] + step + 19 <= limit) seats.push(seats[seats.length - 1] + step);
    return seats;
  }

  // Where an agent wants to be and whether that spot is a seat. Desks and seats are sticky (see
  // slots.js); other stations spread their agents out so they don't stack on one pixel.
  function placement(n, npcs, scene, W) {
    if (n.station !== scene.rest.station) n.seat = null;
    if (n.station !== 'desk') n.desk = null;
    if (n.attention) return { x: n.x, seated: false };
    if (n.station === 'desk') {
      const desk = Slots.claimSlot(npcs, n, 'desk', scene.desks.length);
      if (desk != null) return { x: scene.desks[desk] * W + 6, seated: false };
      // More agents than desks: the extras queue in the 16px gaps to the left of each desk.
      const queue = npcs.filter((o) => o.station === 'desk' && o.desk == null);
      const rank = queue.indexOf(n);
      const lap = 1 + Math.floor(rank / scene.desks.length);
      return { x: scene.desks[rank % scene.desks.length] * W + 6 - lap * 17, seated: false };
    }
    if (n.station === scene.rest.station) {
      const seats = restSeats(scene, W);
      const seat = Slots.claimSlot(npcs, n, 'seat', seats.length);
      if (seat != null) return { x: restX(scene, W) + seats[seat], seated: true };
      // More agents than seats: the rest stand beside the couch.
      const standing = npcs.filter((o) => o.station === n.station && o.seat == null);
      return { x: restX(scene, W) - 8 - standing.indexOf(n) * 8, seated: false };
    }
    // `stand` shifts where agents stand relative to a station so they don't hide small furniture.
    const mates = npcs.filter((o) => o.station === n.station && !o.attention);
    const rank = mates.indexOf(n);
    const stand = (scene.stand && scene.stand[n.station]) || 0;
    return { x: scene.stations[n.station] * W + stand + (rank - (mates.length - 1) / 2) * 8, seated: false };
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

  const api = { applyAgentEvent, restX, restSeats, placement, poseFor, emoteKind };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Behavior = api;
})(typeof window !== 'undefined' ? window : globalThis);
