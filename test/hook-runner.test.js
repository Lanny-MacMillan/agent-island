const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable, Writable } = require('stream');
const { spawn } = require('child_process');
const { startBridge, PORT } = require('../src/bridge');
const { hookKind, runHook, maybeRunHook } = require('../src/hook-runner');
const { makeAgents } = require('../src/hooks');

const WIN_EXE = 'C:\\Users\\sam\\AppData\\Local\\Programs\\Agent Island\\Agent Island.exe';
const slow = process.platform === 'win32' ? 600 : 100; // each Windows pid lookup starts PowerShell
const until = async (cond) => {
  for (let i = 0; i < slow && !cond(); i++) await new Promise((r) => setTimeout(r, 20));
};

// The island's bridge on a free port, collecting what it hears.
async function withBridge(fn) {
  const events = [];
  const server = startBridge((e) => events.push(e), 0);
  await new Promise((r) => server.once('listening', r));
  try {
    await fn(server.address().port, events);
  } finally {
    server.close();
  }
}
const sink = () => {
  const out = [];
  return Object.assign(new Writable({ write(c, _e, cb) { out.push(String(c)); cb(); } }), { out });
};
const payload = (extra = {}) => JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: '/work/island', ...extra });

// --- argument parsing ---
test('hook mode needs --hook and a known kind', () => {
  assert.equal(hookKind(['app', '--hook', 'codex']), 'codex');
  assert.equal(hookKind(['app', '.', '--hook', 'gemini', 'x']), 'gemini');
  assert.equal(hookKind(['app']), null);
  assert.equal(hookKind(['app', '--hook']), null);
  assert.equal(hookKind(['app', '--hook', 'evil']), null);
});

test('a normal launch is not hook mode and does nothing', () => {
  assert.equal(maybeRunHook(['app']), false);
});

// --- what reaches the bridge ---
test('the payload, the agent pid and (for Codex) the kind reach the bridge', async () => {
  await withBridge(async (port, events) => {
    const stdout = sink();
    await runHook({ kind: 'codex', stdin: Readable.from([payload()]), ppid: process.pid, port, stdout });
    await until(() => events.length === 1);
    assert.equal(events.length, 1);
    assert.equal(events[0].event, 'PreToolUse');
    assert.equal(events[0].tool, 'Bash');
    assert.equal(events[0].id, 's1');
    assert.equal(events[0].project, 'island');
    assert.equal(events[0].kind, 'codex');
    assert.equal(events[0].pid, process.pid);
    assert.deepEqual(stdout.out, []); // only Gemini answers on stdout
  });
});

test('Claude Code sends no kind header, like its curl hook, and still shows as claude', async () => {
  await withBridge(async (port, events) => {
    await runHook({ kind: 'claude', stdin: Readable.from([payload()]), ppid: process.pid, port, stdout: sink() });
    await until(() => events.length === 1);
    assert.equal(events[0].kind, 'claude');
  });
});

test('Gemini gets "{}" on stdout and nothing else', async () => {
  await withBridge(async (port, events) => {
    const stdout = sink();
    await runHook({ kind: 'gemini', stdin: Readable.from([payload()]), ppid: process.pid, port, stdout });
    await until(() => events.length === 1);
    assert.equal(events[0].kind, 'gemini');
    assert.deepEqual(stdout.out, ['{}']);
  });
});

test('a payload over the 64 KB limit is cut and the hook still exits cleanly', async () => {
  await withBridge(async (port) => {
    await runHook({ kind: 'claude', stdin: Readable.from(['x'.repeat(200 * 1024)]), ppid: process.pid, port, stdout: sink() });
  });
});

test('no island running: the hook returns quickly with no error (and Gemini still answers)', async () => {
  const stdout = sink();
  const t = Date.now();
  await runHook({ kind: 'gemini', stdin: Readable.from([payload()]), ppid: 1234, port: 1, stdout }); // nothing listens on port 1
  assert.ok(Date.now() - t < 2000);
  assert.deepEqual(stdout.out, ['{}']);
});

test('maybeRunHook exits 0 when done, even if sending failed', async () => {
  let code;
  const done = new Promise((resolve) => {
    assert.equal(
      maybeRunHook(['app', '--hook', 'claude'], { stdin: Readable.from([payload()]), stdout: sink(), ppid: 5, port: 1, exit: (c) => { code = c; resolve(); } }),
      true,
    );
  });
  await done;
  assert.equal(code, 0);
});

// --- integration: a real process, fed a fixture on stdin, against a real bridge ---
test('a real `--hook` process forwards stdin to the bridge with its parent pid, and exits 0', async () => {
  await withBridge(async (port, events) => {
    const script = "require('./src/hook-runner').maybeRunHook(process.argv)";
    const child = spawn(process.execPath, ['-e', script, '--', '--hook', 'gemini'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, AGENT_ISLAND_PORT: String(port) },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stdin.end(payload({ session_id: 'real' }));
    const code = await new Promise((resolve) => child.on('close', resolve));
    assert.equal(code, 0);
    assert.equal(out, '{}');
    await until(() => events.length === 1);
    assert.equal(events[0].id, 'real');
    assert.equal(events[0].kind, 'gemini');
    assert.equal(events[0].pid, process.pid); // the child's parent is this test process
  });
});

// --- what gets written into each agent's settings, per OS ---
function inScratchHome(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'island-winhooks-'));
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    return fn(home);
  } finally {
    for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
    fs.rmSync(home, { recursive: true, force: true });
  }
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test('on Windows, Claude Code gets the shell-free exec form', () => {
  inScratchHome(() => {
    const { claude } = makeAgents({ platform: 'win32', exePath: WIN_EXE });
    const file = claude.installHooks();
    const hooks = readJson(file).hooks;
    assert.equal(Object.keys(hooks).length, 6);
    assert.deepEqual(hooks.SessionStart, [
      { hooks: [{ type: 'command', command: 'C:/Users/sam/AppData/Local/Programs/Agent Island/Agent Island.exe', args: ['--hook', 'claude'] }] },
    ]);
    assert.equal(claude.hooksInstalled(), true);
  });
});

test('on Windows, Codex gets a command and a commandWindows, Gemini a plain command', () => {
  inScratchHome(() => {
    const { codex, gemini } = makeAgents({ platform: 'win32', exePath: 'C:\\Island\\AgentIsland.exe' });
    const c = readJson(codex.installHooks()).hooks.SessionStart[0].hooks[0];
    assert.deepEqual(c, { type: 'command', command: 'C:/Island/AgentIsland.exe --hook codex', commandWindows: 'C:/Island/AgentIsland.exe --hook codex' });
    const g = readJson(gemini.installHooks()).hooks.SessionStart[0].hooks[0];
    assert.deepEqual(g, { type: 'command', command: 'C:/Island/AgentIsland.exe --hook gemini' });
    assert.equal(codex.hooksInstalled() && gemini.hooksInstalled(), true);
  });
});

test('Windows install keeps unrelated hooks, writes a backup, replaces its own, and removes cleanly', () => {
  inScratchHome(() => {
    const { claude } = makeAgents({ platform: 'win32', exePath: 'C:\\Island\\AgentIsland.exe' });
    fs.mkdirSync(path.dirname(claude.settingsPath()), { recursive: true });
    const mine = { type: 'command', command: 'echo mine' };
    fs.writeFileSync(claude.settingsPath(), JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [mine] }] } }));
    claude.installHooks();
    claude.installHooks(); // idempotent: no duplicates
    const after = readJson(claude.settingsPath());
    assert.equal(after.theme, 'dark');
    assert.equal(after.hooks.Stop.length, 2);
    assert.deepEqual(after.hooks.Stop[0].hooks[0], mine);
    assert.ok(fs.readdirSync(path.dirname(claude.settingsPath())).some((f) => f.startsWith('settings.json.bak-')));
    claude.removeHooks();
    const removed = readJson(claude.settingsPath());
    assert.deepEqual(removed.hooks, { Stop: [{ hooks: [mine] }] });
    assert.equal(claude.hooksInstalled(), false);
  });
});

test('a Windows hook is replaced when the app moves, not duplicated', () => {
  inScratchHome(() => {
    const old = makeAgents({ platform: 'win32', exePath: 'C:\\Old\\AgentIsland.exe' }).codex;
    old.installHooks();
    const moved = makeAgents({ platform: 'win32', exePath: 'D:\\New\\AgentIsland.exe' }).codex;
    assert.equal(moved.hooksInstalled(), false);
    moved.installHooks();
    const list = readJson(moved.settingsPath()).hooks.SessionStart;
    assert.equal(list.length, 1);
    assert.equal(list[0].hooks[0].command, 'D:/New/AgentIsland.exe --hook codex');
  });
});

test('on macOS and Linux makeAgents writes the same curl hooks as before, with nothing added', () => {
  inScratchHome(() => {
    for (const target of ['darwin', 'linux']) {
      const { claude, codex, gemini } = makeAgents({ platform: target, exePath: '/Applications/Agent Island.app/Contents/MacOS/Agent Island' });
      for (const h of [claude, codex, gemini]) {
        const entry = Object.values(h.previewHooks().hooks)[0][0].hooks[0];
        assert.deepEqual(Object.keys(entry), ['type', 'command']);
        assert.match(entry.command, new RegExp(`^curl -s -m 1 .*127\\.0\\.0\\.1:${PORT}/event`));
        assert.ok(!entry.command.includes('--hook'));
      }
    }
  });
});
