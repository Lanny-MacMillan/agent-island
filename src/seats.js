// How many chairs the rest area has, and where. Loaded as a plain script by the page (global `Seats`)
// and required by the tests.
//
// Finished agents rest in seats on a couch. The Size setting asks for a minimum number of them (a
// smaller island has more art pixels across, so it can hold more), and a scene with `rest.fill` can
// always grow further into whatever room the strip has left. When a size's seats do not fit where the
// couch normally sits, the couch slides left, as far as the furniture to its left allows, and
// the chair art slides with it. If the wanted count still does not fit it gets as many as do.
(function (root) {
  const COUNT = { large: 4, medium: 5, small: 5 };
  const STEP = 32; // px between seats, and the width of one chair
  const TAIL = 19; // px a seat's chair reaches past its offset
  const GAP = 8; // free floor kept between the couch and the furniture on its left

  const countFor = (size) => COUNT[size] || COUNT.large;

  // The seat offsets, extended to `n` seats by the row's own last step.
  function extend(base, n) {
    const step = base.length > 1 ? base[base.length - 1] - base[base.length - 2] : STEP;
    const seats = base.slice();
    while (seats.length < n) seats.push(seats[seats.length - 1] + step);
    return seats;
  }

  // `restX`: where the couch starts; `limit`: the right-hand edge seats must stay inside;
  // `leftEdge`: where the furniture on the couch's left ends (-Infinity if there is none).
  function plan({ base, fill, restX, limit, leftEdge = -Infinity, size }) {
    if (!fill) return { seats: base.slice(), shift: 0 };
    const reach = (n) => extend(base, n)[n - 1] + TAIL;
    // What the scene already gets today: one more chair for as long as the next one still fits.
    let have = base.length;
    while (restX + reach(have + 1) <= limit) have++;
    // Never fewer than that, but up to the size's count by sliding left.
    for (let n = Math.max(have, countFor(size)); n > have; n--) {
      const x = Math.min(restX, limit - reach(n));
      if (x >= leftEdge + GAP) return { seats: extend(base, n), shift: x - restX };
    }
    return { seats: extend(base, have), shift: 0 };
  }

  // Where the furniture to the left of the rest area ends: the station just left of it, plus how far
  // its furniture reaches. `widthOf(sprite)` gives an image's drawn width, or null while it is unknown,
  // in which case the drawn shapes stand in.
  function neighborEdge(scene, W, widthOf) {
    const rest = scene.stations[scene.rest.station];
    const left = Object.entries(scene.stations)
      .filter(([, f]) => f < rest)
      .sort((a, b) => b[1] - a[1])[0];
    if (!left) return -Infinity;
    let reach = 0;
    for (const item of scene.furniture) {
      if (item.at.station !== left[0]) continue;
      const dx = item.at.dx || 0;
      const sprites = [].concat(item.sprite || []);
      const widths = sprites.map((s) => (s.clip ? s.clip[2] : widthOf(s)));
      if (sprites.length && widths.every((w) => w != null)) {
        sprites.forEach((s, i) => (reach = Math.max(reach, dx + (s.at ? s.at[0] : 0) + widths[i])));
      } else {
        for (const s of item.shapes) reach = Math.max(reach, dx + s.r[0] + s.r[2]);
      }
    }
    return left[1] * W + reach;
  }

  // The scene with its rest area planned for this strip width and size. The chair art slides with it.
  function apply(scene, { W, size, leftEdge }) {
    const rest = scene.rest;
    const restX = scene.stations[rest.station] * W + rest.dx;
    const { seats, shift } = plan({ base: rest.seats, fill: rest.fill, restX, limit: W - (rest.reserve || 0), leftEdge, size });
    return {
      ...scene,
      rest: { ...rest, seats, shift, planned: true },
      furniture: shift
        ? scene.furniture.map((item) => (item.fill === 'seats' ? { ...item, at: { ...item.at, dx: (item.at.dx || 0) + shift } } : item))
        : scene.furniture,
    };
  }

  const api = { COUNT, countFor, extend, plan, neighborEdge, apply };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Seats = api;
})(typeof window !== 'undefined' ? window : globalThis);
