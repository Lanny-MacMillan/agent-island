// Payloads shaped exactly like the ones the agents document, sent through the real bridge.
//
// Codex: the generated schemas in openai/codex, codex-rs/hooks/schema/generated/<event>.command.input.schema.json.
// Their `required` lists are copied below (all six events share session_id, hook_event_name, cwd and a
// transcript_path that may be null). The schemas do not enumerate tool names; those were checked in
// codex-rs/core/src/tools/hook_names.rs (see src/normalize.js).
// Gemini CLI: https://geminicli.com/docs/hooks/reference/ (base input: session_id, transcript_path, cwd,
// hook_event_name, timestamp) and https://geminicli.com/docs/reference/tools.
// Neither has been run live; these tests keep the island honest against what the docs promise.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { startBridge } = require('../src/bridge');
const hooks = require('../src/hooks');

const post = (port, body) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/event', method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });

async function collect(bodies) {
  const events = [];
  const server = startBridge((e) => events.push(e), 0);
  await new Promise((r) => server.once('listening', r));
  try {
    for (const body of bodies) assert.equal(await post(server.address().port, body), 204);
    for (let i = 0; i < 100 && events.length < bodies.length; i++) await new Promise((r) => setTimeout(r, 20));
  } finally {
    server.close();
  }
  return events;
}

const base = { session_id: 'thr_1', cwd: '/work/proj', transcript_path: '/work/.codex/rollout.jsonl', model: 'gpt', permission_mode: 'default' };
// One payload per event, with every field its schema marks required.
const CODEX = {
  SessionStart: { ...base, hook_event_name: 'SessionStart', source: 'startup' },
  UserPromptSubmit: { ...base, hook_event_name: 'UserPromptSubmit', turn_id: 't1', prompt: 'hi' },
  PreToolUse: { ...base, hook_event_name: 'PreToolUse', turn_id: 't1', tool_name: 'Bash', tool_use_id: 'c1', tool_input: { command: 'ls' } },
  PermissionRequest: { ...base, hook_event_name: 'PermissionRequest', turn_id: 't1', tool_name: 'Bash', tool_input: { command: 'rm x' } },
  Stop: { ...base, hook_event_name: 'Stop', turn_id: 't1', stop_hook_active: false, last_assistant_message: 'done' },
  SessionEnd: { session_id: 'thr_1', cwd: '/work/proj', transcript_path: '/work/.codex/rollout.jsonl', hook_event_name: 'SessionEnd', reason: 'other' },
};

test('the Codex hooks we install are exactly the events its schemas define for what we use', () => {
  assert.deepEqual(Object.keys(hooks.codex.previewHooks().hooks).sort(), Object.keys(CODEX).sort());
});

test('every Codex event is accepted and reaches the island under our name, with the folder as its project', async () => {
  const got = await collect(Object.values(CODEX));
  const expected = { SessionStart: 'SessionStart', UserPromptSubmit: 'UserPromptSubmit', PreToolUse: 'PreToolUse', PermissionRequest: 'Notification', Stop: 'Stop', SessionEnd: 'SessionEnd' };
  assert.deepEqual(got.map((e) => e.event).sort(), Object.values(expected).sort());
  assert.ok(got.every((e) => e.id === 'thr_1' && e.project === 'proj'));
});

test('a Codex shell command is a Bash tool call and a patch is a Write', async () => {
  const got = await collect([
    CODEX.PreToolUse,
    { ...CODEX.PreToolUse, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch' } },
    { ...CODEX.PreToolUse, tool_name: 'spawn_agent', tool_input: {} },
    { ...CODEX.PreToolUse, tool_name: 'mcp__filesystem__read_file', tool_input: {} },
  ]);
  assert.deepEqual(got.map((e) => e.tool).sort(), ['Agent', 'Bash', 'Write', 'mcp__filesystem__read_file']);
});

test('a null transcript_path, which the Codex schemas allow, is accepted', async () => {
  const [e] = await collect([{ ...CODEX.Stop, transcript_path: null }]);
  assert.equal(e.event, 'Stop');
  assert.equal(e.title, null);
});

test('subagent fields on Codex tool events (agent_id, agent_type) do not change the worker', async () => {
  const [e] = await collect([{ ...CODEX.PreToolUse, agent_id: 'a1', agent_type: 'explorer' }]);
  assert.equal(e.id, 'thr_1');
  assert.equal(e.tool, 'Bash');
});

// Gemini CLI.
const gbase = { session_id: 'g1', cwd: '/work/gproj', transcript_path: '/work/.gemini/chat.json', timestamp: '2026-01-01T00:00:00.000Z' };
const GEMINI = {
  SessionStart: { ...gbase, hook_event_name: 'SessionStart', source: 'startup' },
  BeforeAgent: { ...gbase, hook_event_name: 'BeforeAgent', prompt: 'hi' },
  BeforeTool: { ...gbase, hook_event_name: 'BeforeTool', tool_name: 'run_shell_command', tool_input: { command: 'ls' } },
  AfterAgent: { ...gbase, hook_event_name: 'AfterAgent', prompt: 'hi', prompt_response: 'done', stop_hook_active: false },
  Notification: { ...gbase, hook_event_name: 'Notification', notification_type: 'ToolPermission', message: 'Allow?', details: {} },
  SessionEnd: { ...gbase, hook_event_name: 'SessionEnd', reason: 'exit' },
};

test('the Gemini hooks we install are events its reference defines', () => {
  const documented = ['BeforeTool', 'AfterTool', 'BeforeAgent', 'AfterAgent', 'BeforeModel', 'BeforeToolSelection', 'AfterModel', 'SessionStart', 'SessionEnd', 'Notification', 'PreCompress'];
  const ours = Object.keys(hooks.gemini.previewHooks().hooks);
  assert.deepEqual(ours.sort(), Object.keys(GEMINI).sort());
  assert.ok(ours.every((name) => documented.includes(name)));
});

test('every Gemini event is accepted and reaches the island under our name', async () => {
  const got = await collect(Object.values(GEMINI));
  const expected = ['Notification', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop', 'UserPromptSubmit'];
  assert.deepEqual(got.map((e) => e.event).sort(), expected);
  assert.ok(got.every((e) => e.id === 'g1' && e.project === 'gproj'));
});

test('Gemini tool names from its tools reference map to stations', async () => {
  const names = ['run_shell_command', 'write_file', 'replace', 'read_file', 'read_many_files', 'list_directory', 'glob', 'grep_search', 'search_file_content', 'web_fetch', 'google_web_search'];
  const got = await collect(names.map((tool_name) => ({ ...GEMINI.BeforeTool, tool_name })));
  assert.deepEqual(got.map((e) => e.tool).sort(), ['Bash', 'Glob', 'Glob', 'Grep', 'Grep', 'Read', 'Read', 'WebFetch', 'WebSearch', 'Write', 'Write']);
});
