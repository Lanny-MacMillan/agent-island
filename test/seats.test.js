const test = require('node:test');
const assert = require('node:assert/strict');
const Seats = require('../src/seats');
const Behavior = require('../src/behavior');
const Slots = require('../src/slots');
const { loadScene, listScenes } = require('../src/scene');

const BASE = [13, 45, 77];

test('each size asks for its own seat count, and an unknown size is treated as large', () => {
  assert.deepEqual(Seats.COUNT, { large: 4, medium: 5, small: 5 });
  assert.equal(Seats.countFor('small'), 5);
  assert.equal(Seats.countFor('nonsense'), 4);
});

test('seats extend by the row\'s own last step and never shrink', () => {
  assert.deepEqual(Seats.extend(BASE, 5), [13, 45, 77, 109, 141]);
  assert.deepEqual(Seats.extend([10, 50], 4), [10, 50, 90, 130], 'a row spaced 40 apart keeps its 40');
  assert.deepEqual(Seats.extend([5], 3), [5, 37, 69], 'a single seat steps by one chair width');
  assert.deepEqual(Seats.extend(BASE, 2), BASE);
});

test('a scene without fill keeps its seats whatever the size', () => {
  assert.deepEqual(Seats.plan({ base: BASE, fill: false, restX: 100, limit: 900, size: 'small' }), { seats: BASE, shift: 0 });
});

test('with plenty of room nothing slides, and the scene still grows into the room like it always did', () => {
  const got = Seats.plan({ base: BASE, fill: true, restX: 700, limit: 900, leftEdge: 300, size: 'large' });
  assert.equal(got.shift, 0);
  assert.equal(got.seats.length, 6, 'room for six: more than the four large asks for');
});

test('when the size\'s seats do not fit, the couch slides left just enough', () => {
  // A small island: five seats need the couch's start at or before limit - (141 + 19) = 541.
  const got = Seats.plan({ base: BASE, fill: true, restX: 566, limit: 701, leftEdge: 520.4, size: 'small' });
  assert.equal(got.seats.length, 5);
  assert.equal(got.shift, 541 - 566);
});

test('the couch never slides into the furniture on its left, even if that means fewer seats than asked', () => {
  // Large asks for four but the couch would have to start at 329, inside the table that ends at 352.
  const tight = Seats.plan({ base: BASE, fill: true, restX: 361.08, limit: 457, leftEdge: 352.03, size: 'large' });
  assert.deepEqual(tight, { seats: BASE, shift: 0 });
  // Five asked for, only four fit: it takes four.
  const partial = Seats.plan({ base: BASE, fill: true, restX: 443, limit: 555, leftEdge: 392, size: 'medium' });
  assert.equal(partial.seats.length, 4);
  assert.equal(partial.shift, 427 - 443);
  assert.ok(443 + partial.shift >= 392 + 8, 'a gap is left beside the table');
});

test('no furniture on the left means there is nothing to slide into the way of', () => {
  const got = Seats.plan({ base: BASE, fill: true, restX: 100, limit: 220, size: 'medium' });
  assert.equal(got.seats.length, 5);
  assert.equal(100 + got.shift + got.seats[4] + 19, 220, 'the last chair ends at the edge');
});

// A scene shaped like the real ones, for apply().
const scene = () => ({
  stations: { meeting: 0.69, rest: 0.84 },
  rest: { station: 'rest', dx: -48, seats: BASE, fill: true, reserve: 30, sitDrop: 8 },
  furniture: [
    { id: 'meeting', at: { station: 'meeting', dx: -12 }, shapes: [{ c: '#000', r: [0, -10, 28, 10] }] },
    { id: 'couch', fill: 'seats', at: { station: 'rest', dx: -48 }, shapes: [] },
    { id: 'plant', at: { station: 'rest', dx: 60 }, shapes: [] },
  ],
});

test('the furniture to the couch\'s left is measured from the art when it is loaded, else from the drawn shapes', () => {
  const s = scene();
  assert.equal(Seats.neighborEdge(s, 1000, () => null), 690 + -12 + 28, 'shapes');
  s.furniture[0].sprite = [{ img: 'table.png', at: [0, 0] }];
  assert.equal(Seats.neighborEdge(s, 1000, () => null), 690 - 12 + 28, 'art not loaded yet: shapes stand in');
  assert.equal(Seats.neighborEdge(s, 1000, () => 40), 690 - 12 + 40, 'loaded: the image width');
  s.furniture[0].sprite = [{ img: 'table.png', at: [4, 0], clip: [0, 0, 16, 20] }];
  assert.equal(Seats.neighborEdge(s, 1000, () => 99), 690 - 12 + 4 + 16, 'a clipped sprite is as wide as its clip');
  assert.equal(Seats.neighborEdge({ ...s, stations: { rest: 0.84 } }, 1000, () => 1), -Infinity);
});

test('apply slides the chair art with the seats and leaves other furniture where it was', () => {
  const planned = Seats.apply(scene(), { W: 731, size: 'small', leftEdge: 520 });
  assert.equal(planned.rest.seats.length, 5);
  assert.ok(planned.rest.shift < 0);
  assert.equal(planned.rest.planned, true);
  const byId = Object.fromEntries(planned.furniture.map((f) => [f.id, f]));
  assert.equal(byId.couch.at.dx, -48 + planned.rest.shift);
  assert.equal(byId.plant.at.dx, 60);
  assert.equal(byId.meeting.at.dx, -12);
  assert.equal(scene().furniture[1].at.dx, -48, 'the scene it was given is not changed');
});

test('apply with no slide returns the same furniture', () => {
  const s = scene();
  const planned = Seats.apply(s, { W: 487, size: 'large', leftEdge: 352 });
  assert.equal(planned.rest.shift, 0);
  assert.equal(planned.furniture, s.furniture);
});

test('behavior follows the plan: the couch start includes the slide and the seat count is not re-grown', () => {
  const planned = Seats.apply(scene(), { W: 731, size: 'small', leftEdge: 520 });
  assert.equal(Behavior.restX(planned, 731), 0.84 * 731 - 48 + planned.rest.shift);
  assert.equal(Behavior.restSeats(planned, 731).length, 5);
  assert.equal(Behavior.restX(scene(), 731), 0.84 * 731 - 48, 'an unplanned scene behaves as before');
});

test('every bundled scene gets a couch that stays inside the strip and clear of its neighbour, at every size and width', () => {
  for (const name of listScenes()) {
    const base = loadScene(name);
    for (const cssWidth of [1280, 1463, 1728, 1920, 2560]) {
      for (const [size, zoom] of [['large', 1], ['medium', 5 / 6], ['small', 2 / 3]]) {
        const W = Math.floor(cssWidth / zoom / 3);
        const edge = Seats.neighborEdge(base, W, () => null);
        const planned = Seats.apply(base, { W, size, leftEdge: edge });
        const where = `${name} ${size} ${cssWidth}px`;
        const today = Behavior.restSeats(base, W).length;
        assert.ok(planned.rest.seats.length >= today, `${where}: never fewer seats than before`);
        assert.ok(planned.rest.shift <= 0, `${where}: only ever slides left`);
        const x = Behavior.restX(planned, W);
        if (planned.rest.seats.length > today) {
          assert.ok(x + planned.rest.seats.at(-1) + 19 <= W - base.rest.reserve, `${where}: extra chairs stay inside the strip`);
          assert.ok(x >= edge + 8, `${where}: the couch keeps clear of the furniture on its left`);
        }
        const couch = planned.furniture.filter((f) => f.fill === 'seats');
        assert.ok(couch.length > 0 && couch.every((f) => f.at.dx === -48 + planned.rest.shift), `${where}: the art moves with the seats`);
      }
    }
  }
});

test('agents keep their seats across a size change: none lost, none sharing', () => {
  const resting = [0, 1, 2, 3, 4].map((seat) => ({ station: 'rest', seat }));
  const settle = (count) => resting.forEach((n) => Slots.claimSlot(resting, n, 'seat', count));
  const seats = () => resting.map((n) => n.seat);

  settle(5);
  assert.deepEqual(seats(), [0, 1, 2, 3, 4]);
  settle(4); // the island grew to large: one chair fewer
  assert.deepEqual(seats().slice(0, 4), [0, 1, 2, 3], 'those with a seat keep it');
  assert.equal(seats()[4], null, 'the one without a chair stands, and is still on the island');
  assert.equal(new Set(seats().filter((s) => s != null)).size, 4, 'no seat is shared');
  settle(5); // and back to small
  assert.deepEqual(seats(), [0, 1, 2, 3, 4], 'the standing agent takes the new chair, nobody else moves');
});
