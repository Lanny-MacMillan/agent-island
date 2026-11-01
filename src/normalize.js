// Other agents say the same things in their own words. The island speaks Claude Code's, so events
// and tool names from Codex are translated here, at the edge, and nothing downstream needs to know.
const EVENTS = {
  PermissionRequest: 'Notification', // Codex asks for approval here; this is "needs you"
};

const TOOLS = {
  apply_patch: 'Write', // editing files: the copier
  exec_command: 'Bash',
  write_stdin: 'Bash', // polling a command that is still running
  shell: 'Bash',
  spawn_agent: 'Agent',
};

// Own keys only: a hook that sends "constructor" must not get Object's function back.
const lookup = (map, name) => (typeof name === 'string' && Object.hasOwn(map, name) ? map[name] : name);
const normalizeEvent = (name) => lookup(EVENTS, name);
const normalizeTool = (name) => lookup(TOOLS, name);

module.exports = { normalizeEvent, normalizeTool };
