// Reads and edits the agent hooks Agent Island listens to: Claude Code's in ~/.claude/settings.json,
// Codex's in ~/.codex/hooks.json. Both use the same shape, so one implementation serves both.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PORT } = require('./bridge');

const COMMAND = `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" --data-binary @- http://127.0.0.1:${PORT}/event >/dev/null 2>&1 || true`;
const MARKER = `127.0.0.1:${PORT}/event`;

// Codex and Gemini say who they are with a header; Claude Code's command is unchanged, so hooks it
// already has installed still match (hooksInstalled compares the exact command) and mean "claude".
const withKind = (kind) => COMMAND.replace('-H "X-Agent-Pid: $PPID"', `-H "X-Agent-Pid: $PPID" -H 'X-Agent-Kind: ${kind}'`);

const isOurs = (h) => String(h.command || '').includes(MARKER);

// Everything in the group list except our own hooks.
function withoutOurs(groups) {
  return (groups || [])
    .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) }))
    .filter((g) => g.hooks.length);
}

// `settingsPath` is a function so tests can point HOME at a scratch folder after loading.
function createHooks({ settingsPath, events, command = COMMAND }) {
  function read() {
    try {
      return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return {};
      throw err; // an unreadable or invalid settings file is never overwritten
    }
  }

  function write(settings) {
    const file = settingsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-${Date.now()}`);
    fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
    return file;
  }

  // True only when every event carries the current hook command.
  function hooksInstalled() {
    try {
      const hooks = read().hooks || {};
      return events.every((e) => (hooks[e] || []).some((g) => (g.hooks || []).some((h) => h.command === command)));
    } catch {
      return false;
    }
  }

  function installHooks() {
    const settings = read();
    settings.hooks = settings.hooks || {};
    for (const event of events) {
      settings.hooks[event] = [...withoutOurs(settings.hooks[event]), { hooks: [{ type: 'command', command }] }];
    }
    return write(settings);
  }

  function removeHooks() {
    const settings = read();
    for (const event of events) {
      if (!settings.hooks || !settings.hooks[event]) continue;
      const rest = withoutOurs(settings.hooks[event]);
      if (rest.length) settings.hooks[event] = rest;
      else delete settings.hooks[event];
    }
    return write(settings);
  }

  function previewHooks() {
    return { hooks: Object.fromEntries(events.map((e) => [e, [{ hooks: [{ type: 'command', command }] }]])) };
  }

  return { hooksInstalled, installHooks, removeHooks, previewHooks, settingsPath };
}

const claude = createHooks({
  settingsPath: () => path.join(os.homedir(), '.claude', 'settings.json'),
  events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop', 'SessionEnd'],
});

// Codex has no Notification event: PermissionRequest is where it waits on you, and the bridge maps it.
const codex = createHooks({
  settingsPath: () => path.join(os.homedir(), '.codex', 'hooks.json'),
  events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'Stop', 'SessionEnd'],
  command: withKind('codex'),
});

// Gemini CLI parses a hook's stdout as JSON and wants nothing else on it, so this one answers "{}".
// Its hooks are registered in the same shape as Claude Code's.
const gemini = createHooks({
  settingsPath: () => path.join(os.homedir(), '.gemini', 'settings.json'),
  events: ['SessionStart', 'BeforeAgent', 'BeforeTool', 'AfterAgent', 'Notification', 'SessionEnd'],
  command: `${withKind('gemini')}; echo '{}'`,
});

// The unprefixed exports stay Claude Code's, which is what the rest of the app and its tests use.
module.exports = { ...claude, claude, codex, gemini };
