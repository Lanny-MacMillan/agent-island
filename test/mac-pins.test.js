// Pins the macOS (and Linux) behavior as it is today, so that adding Windows support cannot change it.
// Every expected value here is a literal copied from the current code, on purpose: if one of these
// fails, a change touched the Mac path and needs a second look.
const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const Module = require('module');
const path = require('path');

// --- (b) the ps call: stub execFile before bridge.js destructures it ---
const calls = [];
let psOutput = {};
childProcess.execFile = (cmd, args, cb) => {
  calls.push([cmd, args]);
  const pid = args[args.length - 1];
  const out = psOutput[pid];
  if (out === undefined) cb(new Error('no such process'));
  else cb(null, out);
};
const { resolveAgentPid } = require('../src/bridge');

// --- (c) the tray: stub electron before tray.js loads ---
const trayCalls = [];
const electronStub = {
  Tray: class { constructor(img) { trayCalls.push(['Tray', img]); } setToolTip() {} setContextMenu() {} on() {} },
  Menu: { buildFromTemplate: (t) => t },
  nativeImage: {
    createFromPath: (p) => {
      trayCalls.push(['createFromPath', p]);
      return { setTemplateImage: (v) => trayCalls.push(['setTemplateImage', v]) };
    },
  },
  dialog: {}, shell: {}, app: { quit() {} }, screen: { getAllDisplays: () => [], getPrimaryDisplay: () => ({ id: 1 }) },
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? electronStub : realLoad.call(this, request, ...rest);
};
const tray = require('../src/tray');
Module._load = realLoad;

const { SHORTCUTS } = require('../src/shortcuts');
const hooks = require('./posix-hooks');

const commandOf = (h) => h.previewHooks().hooks.SessionStart[0].hooks[0].command;

// --- (a) hook commands ---
test('Claude Code hook command is byte-for-byte the curl with $PPID', () => {
  assert.equal(
    commandOf(hooks.claude),
    `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" --data-binary @- http://127.0.0.1:4747/event >/dev/null 2>&1 || true`,
  );
});

test('Codex hook command adds only the kind header', () => {
  assert.equal(
    commandOf(hooks.codex),
    `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" -H 'X-Agent-Kind: codex' --data-binary @- http://127.0.0.1:4747/event >/dev/null 2>&1 || true`,
  );
});

test('Gemini hook command adds the kind header and answers {}', () => {
  assert.equal(
    commandOf(hooks.gemini),
    `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" -H 'X-Agent-Kind: gemini' --data-binary @- http://127.0.0.1:4747/event >/dev/null 2>&1 || true; echo '{}'`,
  );
});

test('hook event lists and settings paths are unchanged', () => {
  assert.deepEqual(Object.keys(hooks.claude.previewHooks().hooks), ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop', 'SessionEnd']);
  assert.deepEqual(Object.keys(hooks.codex.previewHooks().hooks), ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'Stop', 'SessionEnd']);
  assert.deepEqual(Object.keys(hooks.gemini.previewHooks().hooks), ['SessionStart', 'BeforeAgent', 'BeforeTool', 'AfterAgent', 'Notification', 'SessionEnd']);
  const home = require('os').homedir();
  assert.equal(hooks.claude.settingsPath(), path.join(home, '.claude', 'settings.json'));
  assert.equal(hooks.codex.settingsPath(), path.join(home, '.codex', 'hooks.json'));
  assert.equal(hooks.gemini.settingsPath(), path.join(home, '.gemini', 'settings.json'));
});

// --- (b) ps lookup ---
test('process lookup runs exactly `ps -o ppid=,comm= -p <pid>`', { skip: process.platform === 'win32' && 'Windows looks processes up with PowerShell (see platform.test.js)' }, async () => {
  calls.length = 0;
  psOutput = { 500: '  400 claude\n' };
  assert.equal(await resolveAgentPid(500), 500);
  assert.deepEqual(calls, [['ps', ['-o', 'ppid=,comm=', '-p', '500']]]);
});

test('process lookup skips sh, bash, zsh, dash and fish (and login-shell dashes) up to the agent', { skip: process.platform === 'win32' && 'Windows looks processes up with PowerShell (see platform.test.js)' }, async () => {
  for (const shell of ['sh', 'bash', 'zsh', 'dash', 'fish', '-zsh', '/bin/bash']) {
    calls.length = 0;
    psOutput = { 700: `  600 ${shell}\n`, 600: '  1 node\n' };
    assert.equal(await resolveAgentPid(700), 600, shell);
    assert.deepEqual(calls.map((c) => c[1][3]), ['700', '600'], shell);
  }
});

test('process lookup keeps the name when it has spaces, and uses the last path part', { skip: process.platform === 'win32' && 'Windows looks processes up with PowerShell (see platform.test.js)' }, async () => {
  psOutput = { 800: '  1 /Applications/Some App/claude\n' };
  assert.equal(await resolveAgentPid(800), 800);
});

test('process lookup gives up after 4 hops, on ps errors, and on pids <= 1 or non-integers', { skip: process.platform === 'win32' && 'Windows looks processes up with PowerShell (see platform.test.js)' }, async () => {
  psOutput = { 10: '  9 sh\n', 9: '  8 sh\n', 8: '  7 sh\n', 7: '  6 sh\n', 6: '  5 sh\n' };
  calls.length = 0;
  assert.equal(await resolveAgentPid(10), null);
  assert.equal(calls.length, 4);
  psOutput = {};
  assert.equal(await resolveAgentPid(999), null);
  assert.equal(await resolveAgentPid(1), null);
  assert.equal(await resolveAgentPid(0), null);
  assert.equal(await resolveAgentPid('12'), null);
});

// --- (c) tray and shortcuts ---
test('tray icon is the template PNG and is marked as a macOS template image', () => {
  assert.equal(tray.ICON, path.join(__dirname, '..', 'src', 'icons', 'trayTemplate.png'));
  trayCalls.length = 0;
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'darwin' }); // the tray picks its icon by OS
  try {
  tray.createTray({
    sceneNames: [], getSceneIndex() {}, setScene() {}, getLabels() {}, setLabels() {}, getSceneName() {}, getLayout: () => ({}), setLayout() {},
    isCollapsed() {}, setCollapsed() {}, hooksInstalled() {}, connectClaude() {}, disconnectClaude() {}, codexInstalled() {}, connectCodex() {},
    disconnectCodex() {}, geminiInstalled() {}, connectGemini() {}, disconnectGemini() {}, getWindow() {}, getShortcutsFailed: () => [],
    loginItem: () => ({}), setHandler() {},
  });
  } finally {
    Object.defineProperty(process, 'platform', realPlatform);
  }
  assert.deepEqual(trayCalls.slice(0, 2), [['createFromPath', tray.ICON], ['setTemplateImage', true]]);
});

test('global shortcut accelerators and labels are unchanged', () => {
  assert.deepEqual(SHORTCUTS, [
    { key: 'add', accelerator: 'CommandOrControl+Shift+=', label: '⇧⌘=' },
    { key: 'remove', accelerator: 'CommandOrControl+Shift+-', label: '⇧⌘−' },
    { key: 'scene', accelerator: 'CommandOrControl+Shift+]', label: '⇧⌘]' },
    { key: 'menu', accelerator: 'CommandOrControl+Shift+M', label: '⇧⌘M' },
    { key: 'collapse', accelerator: 'CommandOrControl+Shift+H', label: '⇧⌘H' },
    { key: 'quit', accelerator: 'CommandOrControl+Shift+Q', label: '⇧⌘Q' },
  ]);
});
