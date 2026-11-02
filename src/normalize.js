// Other agents say the same things in their own words. The island speaks Claude Code's, so events
// and tool names from Codex and Gemini CLI are translated here, at the edge, and nothing downstream
// needs to know. Codex's event names (SessionStart, UserPromptSubmit, PreToolUse, PermissionRequest,
// Stop, SessionEnd) are confirmed against its generated schemas; only PermissionRequest differs from ours.
const EVENTS = {
  PermissionRequest: 'Notification', // Codex asks for approval here; this is "needs you"
  BeforeAgent: 'UserPromptSubmit', // Gemini CLI: a prompt was submitted
  BeforeTool: 'PreToolUse',
  AfterAgent: 'Stop', // the agent finished its turn
};

// Codex: what it sends as `tool_name` was checked against its source (codex-rs/core/src/tools/hook_names.rs
// and the handlers) and its generated hook schemas, which only say `tool_name` is a string.
//  - shell commands, including exec_command, arrive as "Bash", which the island already knows. Nothing
//    to map. write_stdin sends no PreToolUse at all (it continues a command that already ran as Bash).
//  - file edits arrive as "apply_patch" and sub-agents as "spawn_agent"; "Write", "Edit" and "Agent" are
//    only matcher aliases on Codex's side and never appear in the payload. Both confirmed.
//  - MCP tools arrive as mcp__<server>__<tool> and other local tools under their function name (such as
//    update_plan); those are left alone and stand at the desk.
// Gemini CLI: every name below is on https://geminicli.com/docs/reference/tools. search_file_content is
// the documented legacy alias of grep_search.
const TOOLS = {
  apply_patch: 'Write', // editing files: the copier
  spawn_agent: 'Agent',
  // Unconfirmed: current Codex has no separate `shell` hook name (shell commands are "Bash"), so this
  // only matters if an older or different build sends it. Harmless otherwise.
  shell: 'Bash',
  run_shell_command: 'Bash',
  write_file: 'Write',
  replace: 'Write',
  read_file: 'Read',
  read_many_files: 'Read',
  list_directory: 'Glob',
  glob: 'Glob',
  grep_search: 'Grep',
  search_file_content: 'Grep',
  web_fetch: 'WebFetch',
  google_web_search: 'WebSearch',
};

// Own keys only: a hook that sends "constructor" must not get Object's function back.
const lookup = (map, name) => (typeof name === 'string' && Object.hasOwn(map, name) ? map[name] : name);
const normalizeEvent = (name) => lookup(EVENTS, name);
const normalizeTool = (name) => lookup(TOOLS, name);

module.exports = { normalizeEvent, normalizeTool };
