const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const platform = require('../src/platform');

// bridge.js destructures execFile when it loads, so stub it first.
let seen = [];
let reply = () => [null, ''];
childProcess.execFile = (file, args, cb) => {
  seen.push([file, args]);
  const [err, out] = reply(file, args);
  cb(err, out);
};
const { resolveAgentPid, PORT } = require('../src/bridge');
const hooks = require('./posix-hooks');

const ALL = ['darwin', 'linux', 'win32'];

// --- process lookup command ---
test('mac and linux look processes up with ps; windows asks PowerShell', () => {
  for (const os of ['darwin', 'linux']) {
    assert.deepEqual(platform.lookupCommand(os, 42), { file: 'ps', args: ['-o', 'ppid=,comm=', '-p', '42'] });
  }
  const win = platform.lookupCommand('win32', 42);
  assert.equal(win.file, 'powershell.exe');
  assert.deepEqual(win.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  assert.match(win.args[3], /Win32_Process -Filter 'ProcessId=42'/);
});

test('process lookup refuses anything but an integer pid', () => {
  for (const os of ALL) for (const bad of ['1; calc', 1.5, NaN, null, undefined]) assert.throws(() => platform.lookupCommand(os, bad), TypeError);
});

// --- parsing: fixtures are real output shapes ---
test('ps output (macOS and Linux fixtures) parses to ppid and a clean name', () => {
  const fixtures = [
    ['  401 -zsh\n', { ppid: 401, name: 'zsh' }],
    ['    1 /bin/bash\n', { ppid: 1, name: 'bash' }],
    [' 5120 /usr/local/bin/node\n', { ppid: 5120, name: 'node' }],
    ['  300 /Applications/Some App/claude\n', { ppid: 300, name: 'claude' }],
  ];
  for (const os of ['darwin', 'linux']) for (const [out, want] of fixtures) assert.deepEqual(platform.parseLookup(os, out), want);
});

test('PowerShell output parses on Windows, including .exe and case', () => {
  assert.deepEqual(platform.parseLookup('win32', '{"ParentProcessId":4412,"Name":"bash.exe"}\r\n'), { ppid: 4412, name: 'bash' });
  assert.deepEqual(platform.parseLookup('win32', '{"ParentProcessId":88,"Name":"PowerShell.EXE"}'), { ppid: 88, name: 'powershell' });
  assert.deepEqual(platform.parseLookup('win32', '[{"ParentProcessId":7,"Name":"node.exe"}]'), { ppid: 7, name: 'node' });
});

test('Windows lookup treats a missing process, bad output and errors as "not found"', () => {
  for (const out of ['', '   \r\n', 'null', '{}', 'not json', '{"ParentProcessId":"x","Name":"a.exe"}', '{"ParentProcessId":5}', undefined, null]) {
    assert.equal(platform.parseLookup('win32', out), null, String(out));
  }
});

test('shell names are recognized per platform', () => {
  for (const s of ['sh', 'bash', 'zsh', 'dash', 'fish']) for (const os of ALL) assert.ok(platform.isShell(os, s), `${os} ${s}`);
  for (const s of ['cmd', 'powershell', 'pwsh']) {
    assert.ok(platform.isShell('win32', s), s);
    assert.ok(!platform.isShell('darwin', s) && !platform.isShell('linux', s), s);
  }
  for (const s of ['node', 'claude', 'codex', 'gemini', 'Agent Island']) for (const os of ALL) assert.ok(!platform.isShell(os, s), `${os} ${s}`);
});

// --- hook commands: mac and linux are exactly what hooks.js writes today ---
test('mac and linux hook commands equal the ones hooks.js installs, for every agent', () => {
  const written = (h) => h.previewHooks().hooks.SessionStart[0].hooks[0].command;
  for (const os of ['darwin', 'linux']) {
    assert.equal(platform.hookCommand({ platform: os, kind: 'claude', port: PORT }), written(hooks.claude));
    assert.equal(platform.hookCommand({ platform: os, kind: 'codex', port: PORT }), written(hooks.codex));
    assert.equal(platform.hookCommand({ platform: os, kind: 'gemini', port: PORT }), written(hooks.gemini));
  }
});

test('windows hook command runs the app in hook mode, with forward slashes', () => {
  const exe = 'C:\\Users\\sam\\AppData\\Local\\Agent-Island\\AgentIsland.exe';
  assert.equal(platform.hookCommand({ platform: 'win32', kind: 'codex', port: PORT, exePath: exe }), 'C:/Users/sam/AppData/Local/Agent-Island/AgentIsland.exe --hook codex');
  assert.equal(
    platform.hookCommand({ platform: 'win32', kind: 'claude', port: PORT, exePath: 'C:\\Program Files\\Agent Island\\Agent Island.exe' }),
    '"C:/Program Files/Agent Island/Agent Island.exe" --hook claude',
  );
  assert.throws(() => platform.hookCommand({ platform: 'win32', kind: 'claude', port: PORT }), TypeError);
  assert.throws(() => platform.hookCommand({ platform: 'darwin', kind: 'claude', port: 'x' }), TypeError);
});

test('claude on windows gets the shell-free exec form; other platforms get none', () => {
  assert.deepEqual(platform.hookExec({ platform: 'win32', kind: 'claude', exePath: 'C:\\A B\\x.exe' }), { command: 'C:/A B/x.exe', args: ['--hook', 'claude'] });
  assert.equal(platform.hookExec({ platform: 'darwin', kind: 'claude' }), null);
  assert.equal(platform.hookExec({ platform: 'linux', kind: 'claude' }), null);
  assert.throws(() => platform.hookExec({ platform: 'win32', kind: 'claude' }), TypeError);
});

// --- tray icon ---
test('only macOS gets the template tray icon', () => {
  assert.deepEqual(platform.trayIcon('darwin'), { file: 'trayTemplate.png', template: true });
  for (const os of ['win32', 'linux']) assert.deepEqual(platform.trayIcon(os), { file: 'tray.png', template: false });
});

// --- bridge walks up past shells on every platform ---
test('resolveAgentPid walks past bash.exe and powershell.exe on Windows', async () => {
  seen = [];
  const table = {
    900: '{"ParentProcessId":800,"Name":"bash.exe"}',
    800: '{"ParentProcessId":700,"Name":"powershell.exe"}',
    700: '{"ParentProcessId":4,"Name":"claude.exe"}',
  };
  reply = (file, args) => [null, table[/ProcessId=(\d+)/.exec(args[3])[1]]];
  assert.equal(await resolveAgentPid(900, 4, 'win32'), 700);
  assert.deepEqual(seen.map(([f]) => f), ['powershell.exe', 'powershell.exe', 'powershell.exe']);
});

test('resolveAgentPid on Windows: process gone, lookup error and hop limit all give null', async () => {
  reply = () => [null, ''];
  assert.equal(await resolveAgentPid(900, 4, 'win32'), null);
  reply = () => [new Error('spawn powershell.exe ENOENT'), ''];
  assert.equal(await resolveAgentPid(900, 4, 'win32'), null);
  reply = () => [null, '{"ParentProcessId":900,"Name":"cmd.exe"}'];
  assert.equal(await resolveAgentPid(900, 4, 'win32'), null);
});

test('resolveAgentPid defaults to this machine and uses ps on mac and linux', async () => {
  seen = [];
  reply = () => [null, '  1 claude\n'];
  assert.equal(await resolveAgentPid(77, 4, 'darwin'), 77);
  assert.equal(await resolveAgentPid(77, 4, 'linux'), 77);
  assert.deepEqual(seen, [['ps', ['-o', 'ppid=,comm=', '-p', '77']], ['ps', ['-o', 'ppid=,comm=', '-p', '77']]]);
});
