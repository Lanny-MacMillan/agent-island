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

test('a session keeps the first project folder it reported, even as its cwd wanders', () => {
  const w = createAgentWatch(() => true);
  assert.equal(w.projectOf('s'), null);
  w.note({ id: 's', event: 'SessionStart', pid: 500, project: 'next-holiday' });
  w.note({ id: 's', event: 'PreToolUse', pid: 500, project: 'api' });
  w.note({ id: 's', event: 'PreToolUse', pid: 500, project: 'slices' });
  assert.equal(w.projectOf('s'), 'next-holiday');
});

test('the pinned project is saved, restored, and forgotten when the session ends or is reaped', () => {
  let alive = true;
  const w = createAgentWatch(() => alive);
  w.note({ id: 's', event: 'Stop', pid: 500, project: 'glitchkin' });
  assert.deepEqual(w.entries(), [{ id: 's', pid: 500, project: 'glitchkin' }]);

  const back = createAgentWatch(() => true);
  back.restore(w.entries());
  assert.equal(back.projectOf('s'), 'glitchkin');

  back.note({ id: 's', event: 'SessionEnd' });
  assert.equal(back.projectOf('s'), null);

  alive = false;
  w.reap();
  assert.equal(w.projectOf('s'), null);
});

test('a project report alone counts as a change to save, and blank names are ignored', () => {
  const w = createAgentWatch(() => true);
  assert.equal(w.note({ id: 's', event: 'Stop', pid: null, project: 'x' }), true);
  assert.equal(w.note({ id: 's', event: 'Stop', pid: null, project: 'y' }), false);
  assert.equal(w.note({ id: 't', event: 'Stop', pid: null, project: '' }), false);
  assert.equal(w.projectOf('t'), null);
});

test('the label is the latest session title, else the pinned folder, and both are saved and restored', () => {
  const w = createAgentWatch(() => true);
  w.note({ id: 's', event: 'SessionStart', pid: 500, project: 'dev_portfolio' });
  assert.equal(w.labelOf('s'), 'dev_portfolio');
  w.note({ id: 's', event: 'Stop', pid: 500, project: 'dev_portfolio', title: 'Low-cost fun app ideas' });
  assert.equal(w.labelOf('s'), 'Low-cost fun app ideas');
  w.note({ id: 's', event: 'Stop', pid: 500, title: 'Renamed' });
  assert.equal(w.labelOf('s'), 'Renamed');
  w.note({ id: 's', event: 'PreToolUse', pid: 500, title: null }); // tool calls carry no title: keep the last one
  assert.equal(w.labelOf('s'), 'Renamed');
  assert.deepEqual(w.entries(), [{ id: 's', pid: 500, project: 'dev_portfolio', title: 'Renamed' }]);

  const back = createAgentWatch(() => true);
  back.restore(w.entries());
  assert.equal(back.labelOf('s'), 'Renamed');
  back.note({ id: 's', event: 'SessionEnd' });
  assert.equal(back.labelOf('s'), null);
});

test('a session keeps the agent kind it first reported, and unknown kinds are ignored', () => {
  const w = createAgentWatch(table(500).isAlive);
  assert.equal(w.kindOf('a'), 'claude', 'unseen sessions are Claude Code');
  assert.equal(w.note({ ...evt('a', 'Stop', 500), kind: 'codex' }), true);
  assert.equal(w.kindOf('a'), 'codex');
  w.note({ ...evt('a', 'Stop', 500), kind: 'gemini' });
  assert.equal(w.kindOf('a'), 'codex', 'a session never changes agent');
  w.note({ ...evt('b', 'Stop'), kind: 'cursor' });
  assert.equal(w.kindOf('b'), 'claude');
  w.note({ ...evt('c', 'Stop'), kind: 'toString' });
  assert.equal(w.kindOf('c'), 'claude');
});

test('the kind is saved, restored with validation, and forgotten when the session ends or is reaped', () => {
  const t = table(10, 20);
  const w = createAgentWatch(t.isAlive);
  w.note({ ...evt('a', 'Stop', 10), kind: 'gemini' });
  w.note({ ...evt('b', 'Stop', 20), kind: 'claude' });
  assert.deepEqual(w.entries(), [
    { id: 'a', pid: 10, kind: 'gemini' },
    { id: 'b', pid: 20, kind: 'claude' },
  ]);
  const fresh = createAgentWatch(t.isAlive);
  fresh.restore([...w.entries(), { id: 'c', pid: 10, kind: 'cursor' }, { id: 'd', pid: 20, kind: 7 }]);
  assert.equal(fresh.kindOf('a'), 'gemini');
  assert.equal(fresh.kindOf('b'), 'claude');
  assert.equal(fresh.kindOf('c'), 'claude', 'an unknown saved kind falls back to Claude Code');
  assert.equal(fresh.kindOf('d'), 'claude');
  assert.equal('kind' in fresh.entries().find((e) => e.id === 'c'), false, 'and is not saved back');
  fresh.note(evt('a', 'SessionEnd'));
  assert.equal(fresh.kindOf('a'), 'claude');
  t.alive.delete(20);
  fresh.reap();
  assert.equal(fresh.kindOf('b'), 'claude');
  assert.equal(fresh.entries().some((e) => e.id === 'b'), false);
});
