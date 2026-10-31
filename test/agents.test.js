const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const { createAgentWatch, isProcessAlive, validPid } = require('../src/agents');

// A fake process table: pids in the set are "alive".
const table = (...pids) => {
  const alive = new Set(pids);
  return { alive, isAlive: (pid) => alive.has(pid) };
};
const evt = (id, event = 'Stop', pid = null) => ({ id, event, tool: null, pid });

test('only real pids are valid', () => {
  for (const bad of [0, 1, -1, -1234, 1.5, NaN, null, undefined, '42', Infinity]) assert.equal(validPid(bad), false, String(bad));
  assert.equal(validPid(2), true);
  assert.equal(validPid(99999), true);
});

test('a pid of 0 or below is never probed, so it cannot signal a process group', () => {
  assert.equal(isProcessAlive(0), false);
  assert.equal(isProcessAlive(-1), false);
});

test('this process is alive and a long-gone pid is not', () => {
  assert.equal(isProcessAlive(process.pid), true);
  assert.equal(isProcessAlive(2 ** 30), false);
});

test('a real child process is seen alive, then dead once it exits', async () => {
  const child = spawn('sleep', ['30'], { stdio: 'ignore' });
  assert.equal(isProcessAlive(child.pid), true);
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
  });
  assert.equal(isProcessAlive(child.pid), false);
});

test('note records a pid once and reports only changes', () => {
  const w = createAgentWatch(() => true);
  assert.equal(w.note(evt('a', 'PreToolUse', 500)), true);
  assert.equal(w.note(evt('a', 'Stop', 500)), false, 'same pid again is no change');
  assert.equal(w.note(evt('a', 'Stop', 501)), true, 'a new pid is a change');
  assert.deepEqual(w.entries(), [{ id: 'a', pid: 501 }]);
});

test('events without a usable pid are not tracked', () => {
  const w = createAgentWatch(() => true);
  for (const pid of [null, undefined, 0, -5, 1]) assert.equal(w.note(evt('a', 'Stop', pid)), false);
  assert.equal(w.size(), 0);
});

test('SessionEnd forgets the agent and reports whether it was tracked', () => {
  const w = createAgentWatch(() => true);
  w.note(evt('a', 'Stop', 500));
  assert.equal(w.note(evt('a', 'SessionEnd')), true);
  assert.equal(w.note(evt('a', 'SessionEnd')), false);
  assert.equal(w.size(), 0);
});

test('reap removes only agents whose process has exited', () => {
  const { alive, isAlive } = table(500, 600);
  const w = createAgentWatch(isAlive);
  w.note(evt('a', 'Stop', 500));
  w.note(evt('b', 'Stop', 600));
  assert.deepEqual(w.reap(), []);
  alive.delete(500); // a's terminal closes
  assert.deepEqual(w.reap(), [{ id: 'a', pid: 500 }]);
  assert.deepEqual(w.entries(), [{ id: 'b', pid: 600 }]);
  assert.deepEqual(w.reap(), [], 'a reaped agent is not reported twice');
});

test('restore keeps live agents and drops dead or malformed entries', () => {
  const { isAlive } = table(500);
  const w = createAgentWatch(isAlive);
  const saved = [
    { id: 'live', pid: 500 },
    { id: 'dead', pid: 999 },
    { id: 7, pid: 500 },
    { id: 'no-pid' },
    { id: 'group', pid: -1 },
    { id: 'init', pid: 1 },
    null,
    'junk',
  ];
  assert.deepEqual(w.restore(saved), ['live']);
  assert.deepEqual(w.entries(), [{ id: 'live', pid: 500 }]);
});

test('restore tolerates a missing or non-array list', () => {
  const w = createAgentWatch(() => true);
  assert.deepEqual(w.restore(undefined), []);
  assert.deepEqual(w.restore({ id: 'x', pid: 500 }), []);
});

test('a restored agent is then reaped when its process exits', () => {
  const { alive, isAlive } = table(500);
  const w = createAgentWatch(isAlive);
  w.restore([{ id: 'live', pid: 500 }]);
  alive.delete(500);
  assert.deepEqual(w.reap(), [{ id: 'live', pid: 500 }]);
});
