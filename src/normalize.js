// Other agents say the same things in their own words. The island speaks Claude Code's, so events
// and tool names from Codex are translated here, at the edge, and nothing downstream needs to know.
const EVENTS = {
  PermissionRequest: 'Notification', // Codex asks for approval here; this is "needs you"
  BeforeAgent: 'UserPromptSubmit', // Gemini CLI: a prompt was submitted
  BeforeTool: 'PreToolUse',
  AfterAgent: 'Stop', // the agent finished its turn
};

const TOOLS = {
  apply_patch: 'Write', // editing files: the copier
  exec_command: 'Bash',
  write_stdin: 'Bash', // polling a command that is still running
  shell: 'Bash',
  spawn_agent: 'Agent',
  // Gemini CLI. The docs name read_file, run_shell_command, write_file and list_directory; the rest
  // are its other well-known built-ins and are harmless if a version names them differently.
  run_shell_command: 'Bash',
  write_file: 'Write',
  replace: 'Write',
  read_file: 'Read',
  list_directory: 'Glob',
  glob: 'Glob',
  search_file_content: 'Grep',
  grep_search: 'Grep',
  web_fetch: 'WebFetch',
  google_web_search: 'WebSearch',
};

// Own keys only: a hook that sends "constructor" must not get Object's function back.
const lookup = (map, name) => (typeof name === 'string' && Object.hasOwn(map, name) ? map[name] : name);
const normalizeEvent = (name) => lookup(EVENTS, name);
const normalizeTool = (name) => lookup(TOOLS, name);

module.exports = { normalizeEvent, normalizeTool };
