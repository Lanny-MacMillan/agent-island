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
  const savedProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home; // os.homedir() reads this one on Windows
  const hooks = require('./posix-hooks');
  if (settings !== undefined) {
    fs.mkdirSync(path.join(home, '.claude'));
    fs.writeFileSync(hooks.settingsPath(), typeof settings === 'string' ? settings : JSON.stringify(settings));
  }
  try {
    return fn(hooks, () => JSON.parse(fs.readFileSync(hooks.settingsPath(), 'utf8')));
  } finally {
    process.env.HOME = saved;
    if (savedProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = savedProfile;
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

// Codex keeps its hooks in ~/.codex/hooks.json, in the same shape Claude Code uses.
test('Codex: install writes ~/.codex/hooks.json with its own six events, idempotently', () => {
  withHome(undefined, (h) => {
    const { codex } = h;
    assert.ok(codex.settingsPath().endsWith(path.join('.codex', 'hooks.json')));
    assert.equal(codex.hooksInstalled(), false);
    codex.installHooks();
    codex.installHooks();
    assert.equal(codex.hooksInstalled(), true);
    const hooks = JSON.parse(fs.readFileSync(codex.settingsPath(), 'utf8')).hooks;
    assert.deepEqual(Object.keys(hooks).sort(), ['PermissionRequest', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop', 'UserPromptSubmit']);
    for (const groups of Object.values(hooks)) assert.equal(groups.length, 1, 'no duplicate group');
    assert.equal(h.hooksInstalled(), false, "connecting Codex does not connect Claude Code");
  });
});

test('Codex: other hooks and keys are kept, and remove deletes only ours', () => {
  withHome(undefined, (h) => {
    const { codex } = h;
    fs.mkdirSync(path.dirname(codex.settingsPath()), { recursive: true });
    const start = { description: 'mine', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };
    fs.writeFileSync(codex.settingsPath(), JSON.stringify(start));
    codex.installHooks();
    const after = JSON.parse(fs.readFileSync(codex.settingsPath(), 'utf8'));
    assert.equal(after.description, 'mine');
    assert.equal(after.hooks.Stop.length, 2);
    codex.removeHooks();
    assert.deepEqual(JSON.parse(fs.readFileSync(codex.settingsPath(), 'utf8')), start);
    assert.equal(codex.hooksInstalled(), false);
  });
});

test('Codex: an invalid hooks file is never overwritten', () => {
  withHome(undefined, (h) => {
    const { codex } = h;
    fs.mkdirSync(path.dirname(codex.settingsPath()), { recursive: true });
    fs.writeFileSync(codex.settingsPath(), '{ not json');
    assert.throws(() => codex.installHooks());
    assert.equal(fs.readFileSync(codex.settingsPath(), 'utf8'), '{ not json');
  });
});

test('Codex: the preview names its events and sends the agent pid', () => {
  withHome(undefined, (h) => {
    const preview = JSON.stringify(h.codex.previewHooks());
    assert.match(preview, /PermissionRequest/);
    assert.match(preview, /X-Agent-Pid/);
  });
});

// Gemini CLI keeps hooks in ~/.gemini/settings.json, beside many unrelated settings.
test('Gemini: install adds its six events to ~/.gemini/settings.json, idempotently, keeping other settings', () => {
  withHome(undefined, (h) => {
    const { gemini } = h;
    assert.ok(gemini.settingsPath().endsWith(path.join('.gemini', 'settings.json')));
    fs.mkdirSync(path.dirname(gemini.settingsPath()), { recursive: true });
    fs.writeFileSync(gemini.settingsPath(), JSON.stringify({ theme: 'dark', tools: { enableHooks: true } }));
    assert.equal(gemini.hooksInstalled(), false);
    gemini.installHooks();
    gemini.installHooks();
    assert.equal(gemini.hooksInstalled(), true);
    const after = JSON.parse(fs.readFileSync(gemini.settingsPath(), 'utf8'));
    assert.equal(after.theme, 'dark');
    assert.deepEqual(after.tools, { enableHooks: true });
    assert.deepEqual(Object.keys(after.hooks).sort(), ['AfterAgent', 'BeforeAgent', 'BeforeTool', 'Notification', 'SessionEnd', 'SessionStart']);
    for (const groups of Object.values(after.hooks)) assert.equal(groups.length, 1, 'no duplicate group');
    assert.equal(h.hooksInstalled(), false, 'connecting Gemini does not connect Claude Code');
    assert.equal(h.codex.hooksInstalled(), false, 'connecting Gemini does not connect Codex');
  });
});

test('Gemini: the hook prints only {} on stdout, since Gemini parses stdout as JSON', () => {
  withHome(undefined, (h) => {
    const command = h.gemini.previewHooks().hooks.BeforeTool[0].hooks[0].command;
    assert.match(command, /X-Agent-Pid/);
    assert.ok(command.endsWith("; echo '{}'"));
    assert.match(command, />\/dev\/null 2>&1/, 'curl output is discarded');
  });
});

test('Gemini: remove deletes only our hooks and leaves the rest of the file', () => {
  withHome(undefined, (h) => {
    const { gemini } = h;
    fs.mkdirSync(path.dirname(gemini.settingsPath()), { recursive: true });
    const start = { theme: 'dark', hooks: { AfterAgent: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo mine' }] }] } };
    fs.writeFileSync(gemini.settingsPath(), JSON.stringify(start));
    gemini.installHooks();
    gemini.removeHooks();
    assert.deepEqual(JSON.parse(fs.readFileSync(gemini.settingsPath(), 'utf8')), start);
    assert.equal(gemini.hooksInstalled(), false);
  });
});

test('Gemini: an invalid settings file is never overwritten', () => {
  withHome(undefined, (h) => {
    const { gemini } = h;
    fs.mkdirSync(path.dirname(gemini.settingsPath()), { recursive: true });
    fs.writeFileSync(gemini.settingsPath(), '{ not json');
    assert.throws(() => gemini.installHooks());
    assert.equal(fs.readFileSync(gemini.settingsPath(), 'utf8'), '{ not json');
  });
});

// The kind header: Codex and Gemini identify themselves, Claude Code's command must not change.
test('Claude Code\'s hook command is exactly what it was, so installed hooks keep matching', () => {
  withHome(undefined, (h) => {
    const command = h.previewHooks().hooks.Stop[0].hooks[0].command;
    assert.equal(
      command,
      `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" --data-binary @- http://127.0.0.1:4747/event >/dev/null 2>&1 || true`
    );
    assert.doesNotMatch(command, /X-Agent-Kind/);
  });
});

test('Codex and Gemini hooks say which agent they are', () => {
  withHome(undefined, (h) => {
    const codex = h.codex.previewHooks().hooks.PreToolUse[0].hooks[0].command;
    const gemini = h.gemini.previewHooks().hooks.BeforeTool[0].hooks[0].command;
    assert.match(codex, /-H 'X-Agent-Kind: codex'/);
    assert.match(gemini, /-H 'X-Agent-Kind: gemini'/);
    assert.match(codex, /X-Agent-Pid/);
    assert.ok(gemini.endsWith("; echo '{}'"), 'Gemini still answers {}');
  });
});

test('hooks installed before the kind header existed are replaced, not duplicated', () => {
  withHome(undefined, (h) => {
    const { codex } = h;
    fs.mkdirSync(path.dirname(codex.settingsPath()), { recursive: true });
    const old = `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" --data-binary @- http://127.0.0.1:4747/event >/dev/null 2>&1 || true`;
    fs.writeFileSync(codex.settingsPath(), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: old }] }] } }));
    assert.equal(codex.hooksInstalled(), false, 'the old command no longer counts as connected');
    codex.installHooks();
    const stop = JSON.parse(fs.readFileSync(codex.settingsPath(), 'utf8')).hooks.Stop;
    assert.equal(stop.length, 1);
    assert.match(stop[0].hooks[0].command, /X-Agent-Kind: codex/);
    assert.equal(codex.hooksInstalled(), true);
  });
});
