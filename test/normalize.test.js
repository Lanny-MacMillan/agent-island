const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEvent, normalizeTool } = require('../src/normalize');

test('Codex approval requests become the "needs you" event', () => {
  assert.equal(normalizeEvent('PermissionRequest'), 'Notification');
});

test('event names the island already knows pass through', () => {
  for (const e of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop', 'SessionEnd']) {
    assert.equal(normalizeEvent(e), e);
  }
});

test('Codex tool names that differ from ours map to the stations the island already has', () => {
  assert.equal(normalizeTool('apply_patch'), 'Write');
  assert.equal(normalizeTool('spawn_agent'), 'Agent');
});

test('Codex reports shell commands as "Bash", so they need no mapping, and exec_command and write_stdin are not mapped', () => {
  assert.equal(normalizeTool('Bash'), 'Bash');
  // Codex's source never serializes these as a hook tool_name, so a mapping for them would be dead code.
  assert.equal(normalizeTool('exec_command'), 'exec_command');
  assert.equal(normalizeTool('write_stdin'), 'write_stdin');
});

test('Claude tool names, MCP tools, unknown tools and missing names are left alone', () => {
  assert.equal(normalizeTool('Bash'), 'Bash');
  assert.equal(normalizeTool('mcp__filesystem__read_file'), 'mcp__filesystem__read_file');
  assert.equal(normalizeTool('something_new'), 'something_new');
  assert.equal(normalizeTool(null), null);
});

test('inherited object keys are not mistaken for mappings', () => {
  assert.equal(normalizeEvent('constructor'), 'constructor');
  assert.equal(normalizeTool('toString'), 'toString');
});

test('Gemini CLI events map onto the island\'s own', () => {
  assert.equal(normalizeEvent('BeforeAgent'), 'UserPromptSubmit');
  assert.equal(normalizeEvent('BeforeTool'), 'PreToolUse');
  assert.equal(normalizeEvent('AfterAgent'), 'Stop');
  assert.equal(normalizeEvent('SessionStart'), 'SessionStart');
  assert.equal(normalizeEvent('Notification'), 'Notification');
});

test('Gemini CLI tool names map to stations', () => {
  const expected = { run_shell_command: 'Bash', write_file: 'Write', replace: 'Write', read_file: 'Read', read_many_files: 'Read', list_directory: 'Glob', glob: 'Glob', grep_search: 'Grep', search_file_content: 'Grep', web_fetch: 'WebFetch', google_web_search: 'WebSearch' };
  for (const [from, to] of Object.entries(expected)) assert.equal(normalizeTool(from), to);
});
