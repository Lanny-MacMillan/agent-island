const test = require('node:test');
const assert = require('node:assert/strict');
const { claimSlot } = require('../src/slots');

const agent = (station = 'desk') => ({ station, desk: null });

test('agents get different desks', () => {
  const npcs = [agent(), agent(), agent()];
  const got = npcs.map((n) => claimSlot(npcs, n, 'desk', 4));
  assert.deepEqual(got, [0, 1, 2]);
});

test('an agent facing you keeps its desk and the next agent takes another', () => {
  const a = agent();
  const npcs = [a];
  claimSlot(npcs, a, 'desk', 4);
  a.attention = true; // stands up, still at the desk station
  const b = agent();
  npcs.push(b);
  assert.equal(claimSlot(npcs, b, 'desk', 4), 1);
  assert.equal(claimSlot(npcs, a, 'desk', 4), 0, 'the first agent still holds desk 0');
});

test('extras beyond the desk count get no slot', () => {
  const npcs = [agent(), agent(), agent()];
  const got = npcs.map((n) => claimSlot(npcs, n, 'desk', 2));
  assert.deepEqual(got, [0, 1, null]);
});

test('a freed desk is taken by the next agent in line', () => {
  const [a, b, c] = [agent(), agent(), agent()];
  const npcs = [a, b, c];
  npcs.forEach((n) => claimSlot(npcs, n, 'desk', 2));
  assert.equal(c.desk, null);
  b.station = 'copier'; // b leaves its desk
  assert.equal(claimSlot(npcs, c, 'desk', 2), 1);
});

test('slots are tracked per station, so a desk and a seat do not collide', () => {
  const worker = agent('desk');
  const rester = { station: 'rest', seat: null };
  const npcs = [worker, rester];
  assert.equal(claimSlot(npcs, worker, 'desk', 4), 0);
  assert.equal(claimSlot(npcs, rester, 'seat', 3), 0);
});

test('a slot beyond a shrunk list is reassigned', () => {
  const a = { station: 'rest', seat: 5 };
  assert.equal(claimSlot([a], a, 'seat', 3), 0);
});
