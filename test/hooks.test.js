const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// hooks.js resolves ~/.claude/settings.json from HOME on every call, so each test points HOME at a
// scratch folder and never touches the real settings.
function withHome(settings, fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'island-hooks-'));
  const saved = process.env.HOME;
  process.env.HOME = home;
  const hooks = require('../src/hooks');
  if (settings !== undefined) {
    fs.mkdirSync(path.join(home, '.claude'));
    fs.writeFileSync(hooks.settingsPath(), typeof settings === 'string' ? settings : JSON.stringify(settings));
  }
  try {
    return fn(hooks, () => JSON.parse(fs.readFileSync(hooks.settingsPath(), 'utf8')));
  } finally {
    process.env.HOME = saved;
    fs.rmSync(home, { recursive: true, force: true });
  }
}

test('install adds all six hooks and is idempotent', () => {
  withHome(undefined, (h, read) => {
    assert.equal(h.hooksInstalled(), false);
    h.installHooks();
    h.installHooks();
    assert.equal(h.hooksInstalled(), true);
    const hooks = read().hooks;
    assert.equal(Object.keys(hooks).length, 6);
    for (const groups of Object.values(hooks)) assert.equal(groups.length, 1, 'no duplicate group');
  });
});

test('install keeps unrelated settings and other hooks, and writes a backup', () => {
  const start = { model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };
  withHome(start, (h, read) => {
    h.installHooks();
    const after = read();
    assert.equal(after.model, 'x');
    assert.equal(after.hooks.Stop.length, 2);
    assert.ok(after.hooks.Stop.some((g) => g.hooks.some((x) => x.command === 'echo mine')));
    const backups = fs.readdirSync(path.dirname(h.settingsPath())).filter((f) => f.includes('.bak-'));
    assert.equal(backups.length, 1);
  });
});

test('remove deletes only our hooks', () => {
  const start = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };
  withHome(start, (h, read) => {
    h.installHooks();
    h.removeHooks();
    assert.equal(h.hooksInstalled(), false);
    assert.deepEqual(read().hooks, start.hooks);
  });
});

test('an older hook without a pid is replaced, not duplicated', () => {
  const old = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'curl http://127.0.0.1:4747/event' }] }] } };
  withHome(old, (h, read) => {
    h.installHooks();
    assert.equal(read().hooks.Stop.length, 1);
    assert.equal(h.hooksInstalled(), true);
  });
});

test('an invalid settings file is never overwritten', () => {
  withHome('{ not json', (h) => {
    assert.throws(() => h.installHooks());
    assert.equal(fs.readFileSync(h.settingsPath(), 'utf8'), '{ not json');
    assert.equal(h.hooksInstalled(), false);
  });
});

test('the hook command sends the agent pid', () => {
  withHome(undefined, (h) => {
    assert.match(JSON.stringify(h.previewHooks()), /X-Agent-Pid/);
  });
});
