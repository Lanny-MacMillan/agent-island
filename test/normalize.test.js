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

test('Codex tool names map to the stations the island already has', () => {
  assert.equal(normalizeTool('apply_patch'), 'Write');
  assert.equal(normalizeTool('exec_command'), 'Bash');
  assert.equal(normalizeTool('write_stdin'), 'Bash');
  assert.equal(normalizeTool('spawn_agent'), 'Agent');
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
