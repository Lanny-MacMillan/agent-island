const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { spawn } = require('child_process');
const { startBridge, resolveAgentPid } = require('../src/bridge');

function post(port, body, headers = {}, urlPath = '/event', method = 'POST') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(body);
  });
}

// Starts the bridge on a free port and collects the events it reports.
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
const until = async (cond) => {
  for (let i = 0; i < (process.platform === 'win32' ? 600 : 100) && !cond(); i++) await new Promise((r) => setTimeout(r, 20));
};

test('a hook event is accepted and reported', async () => {
  await withBridge(async (port, events) => {
    const status = await post(port, JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Bash' }));
    assert.equal(status, 204);
    await until(() => events.length);
    assert.deepEqual(events[0], { id: 's1', event: 'PreToolUse', tool: 'Bash', project: null, title: null, kind: 'claude', pid: null });
  });
});

test('malformed JSON is a 400 and reports nothing', async () => {
  await withBridge(async (port, events) => {
    assert.equal(await post(port, '{nope'), 400);
    assert.equal(events.length, 0);
  });
});

test('events missing a session or event name are ignored', async () => {
  await withBridge(async (port, events) => {
    assert.equal(await post(port, JSON.stringify({ hook_event_name: 'Stop' })), 204);
    assert.equal(await post(port, JSON.stringify({ session_id: 's' })), 204);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(events.length, 0);
  });
});

test('only POST /event is served', async () => {
  await withBridge(async (port) => {
    assert.equal(await post(port, '', {}, '/event', 'GET'), 404);
    assert.equal(await post(port, '{}', {}, '/other'), 404);
  });
});

test('a bad pid header is dropped, a real one comes through', async () => {
  await withBridge(async (port, events) => {
    await post(port, JSON.stringify({ session_id: 'a', hook_event_name: 'Stop' }), { 'X-Agent-Pid': 'abc' });
    await post(port, JSON.stringify({ session_id: 'b', hook_event_name: 'Stop' }), { 'X-Agent-Pid': String(process.pid) });
    await until(() => events.length === 2);
    const byId = Object.fromEntries(events.map((e) => [e.id, e.pid]));
    assert.equal(byId.a, null);
    assert.equal(byId.b, process.pid);
  });
});

test('the pid lookup walks up past a shell wrapper to the agent', async () => {
  // `;` after sleep stops the shell from exec-ing into sleep, so the wrapper stays a real shell.
  const shell = spawn('sh', ['-c', 'sleep 5; true'], { stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await resolveAgentPid(shell.pid), process.pid);
  } finally {
    shell.kill();
  }
});

test('the pid lookup returns null for nonsense', async () => {
  assert.equal(await resolveAgentPid(NaN), null);
  assert.equal(await resolveAgentPid(1), null);
  assert.equal(await resolveAgentPid(2 ** 30), null);
});

test('a web page cannot post events: Origin, wrong content type and foreign Host are refused', async () => {
  await withBridge(async (port, events) => {
    const body = JSON.stringify({ session_id: 'evil', hook_event_name: 'PreToolUse' });
    assert.equal(await post(port, body, { Origin: 'https://example.com' }), 403);
    assert.equal(await post(port, body, { 'Content-Type': 'text/plain' }), 415);
    assert.equal(await post(port, body, { Host: 'attacker.test' }), 403);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(events.length, 0);
  });
});

test('oversized or non-string fields are dropped', async () => {
  await withBridge(async (port, events) => {
    await post(port, JSON.stringify({ session_id: 'x'.repeat(500), hook_event_name: 'Stop' }));
    await post(port, JSON.stringify({ session_id: { a: 1 }, hook_event_name: 'Stop' }));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(events.length, 0);
  });
});

test('only the folder name of cwd is passed on, never the full path', async () => {
  await withBridge(async (port, events) => {
    await post(port, JSON.stringify({ session_id: 'p', hook_event_name: 'Stop', cwd: '/Users/someone/secret-client/api-server' }));
    await until(() => events.length);
    assert.equal(events[0].project, 'api-server');
    assert.ok(!JSON.stringify(events[0]).includes('someone'));
  });
});

const restore = (k, v) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
test('the session title is read from the transcript for turn events only, and only under ~/.claude/projects', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'island-bridge-home-'));
  const dir = path.join(home, '.claude', 'projects', '-x');
  fs.mkdirSync(dir, { recursive: true });
  const transcript = path.join(dir, 's.jsonl');
  fs.writeFileSync(transcript, '{"type":"ai-title","aiTitle":"Low-cost fun app ideas"}\n');
  const outside = path.join(home, 'other.jsonl');
  fs.writeFileSync(outside, '{"aiTitle":"leaked"}\n');
  const oldHome = process.env.HOME;
  const oldProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    await withBridge(async (port, events) => {
      const send = (event, file) => post(port, JSON.stringify({ session_id: 's', hook_event_name: event, transcript_path: file }));
      await send('Stop', transcript);
      await send('PreToolUse', transcript);
      await send('Notification', outside);
      await until(() => events.length === 3);
      const title = (event) => events.find((e) => e.event === event).title; // events resolve asynchronously, in any order
      assert.equal(title('Stop'), 'Low-cost fun app ideas');
      assert.equal(title('PreToolUse'), null);
      assert.equal(title('Notification'), null);
    });
  } finally {
    restore('HOME', oldHome);
    restore('USERPROFILE', oldProfile);
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a Codex payload is translated: approval request is a Notification, apply_patch is a Write', async () => {
  await withBridge(async (port, events) => {
    await post(port, JSON.stringify({ session_id: 'cx', hook_event_name: 'PermissionRequest', tool_name: 'Bash', cwd: '/w/proj', transcript_path: '/w/.codex/rollout.jsonl', model: 'x', turn_id: 't1' }));
    await post(port, JSON.stringify({ session_id: 'cx', hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: 'patch' } }));
    await until(() => events.length === 2);
    const by = (name) => events.find((e) => e.event === name);
    assert.equal(by('Notification').id, 'cx');
    assert.equal(by('Notification').project, 'proj');
    assert.equal(by('PreToolUse').tool, 'Write');
  });
});

test('a Gemini CLI payload is translated: BeforeAgent, BeforeTool, AfterAgent', async () => {
  await withBridge(async (port, events) => {
    const base = { session_id: 'gm', cwd: '/w/proj', transcript_path: '/w/.gemini/chat.json', timestamp: '2026-01-01T00:00:00Z' };
    await post(port, JSON.stringify({ ...base, hook_event_name: 'BeforeAgent', prompt: 'hi' }));
    await post(port, JSON.stringify({ ...base, hook_event_name: 'BeforeTool', tool_name: 'run_shell_command', tool_input: { command: 'ls' } }));
    await post(port, JSON.stringify({ ...base, hook_event_name: 'AfterAgent', prompt_response: 'done' }));
    await until(() => events.length === 3);
    const summary = events.map((e) => [e.event, e.tool]).sort((a, b) => a[0].localeCompare(b[0]));
    assert.deepEqual(summary, [['PreToolUse', 'Bash'], ['Stop', null], ['UserPromptSubmit', null]]);
    assert.ok(events.every((e) => e.id === 'gm' && e.project === 'proj'));
  });
});

test('the agent kind comes from X-Agent-Kind; no header, or anything unknown, means Claude Code', async () => {
  await withBridge(async (port, events) => {
    const body = (id) => JSON.stringify({ session_id: id, hook_event_name: 'Stop' });
    await post(port, body('none'));
    await post(port, body('cx'), { 'X-Agent-Kind': 'codex' });
    await post(port, body('gm'), { 'X-Agent-Kind': 'gemini' });
    await post(port, body('odd'), { 'X-Agent-Kind': 'cursor' });
    await post(port, body('proto'), { 'X-Agent-Kind': 'constructor' });
    await post(port, body('loud'), { 'X-Agent-Kind': 'CODEX' });
    await post(port, body('two'), { 'X-Agent-Kind': 'codex, gemini' });
    await until(() => events.length === 7);
    const kinds = Object.fromEntries(events.map((e) => [e.id, e.kind]));
    assert.deepEqual(kinds, { none: 'claude', cx: 'codex', gm: 'gemini', odd: 'claude', proto: 'claude', loud: 'claude', two: 'claude' });
  });
});
