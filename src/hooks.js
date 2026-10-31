// Reads and edits the Claude Code hooks Agent Island listens to, in ~/.claude/settings.json.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PORT } = require('./bridge');

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop', 'SessionEnd'];
const COMMAND = `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" --data-binary @- http://127.0.0.1:${PORT}/event >/dev/null 2>&1 || true`;
const MARKER = `127.0.0.1:${PORT}/event`;

const settingsPath = () => path.join(os.homedir(), '.claude', 'settings.json');
const isOurs = (h) => String(h.command || '').includes(MARKER);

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

// Everything in the group list except our own hooks.
function withoutOurs(groups) {
  return (groups || [])
    .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) }))
    .filter((g) => g.hooks.length);
}

// True only when every event carries the current hook command.
function hooksInstalled() {
  try {
    const hooks = read().hooks || {};
    return EVENTS.every((e) => (hooks[e] || []).some((g) => (g.hooks || []).some((h) => h.command === COMMAND)));
  } catch {
    return false;
  }
}

function installHooks() {
  const settings = read();
  settings.hooks = settings.hooks || {};
  for (const event of EVENTS) {
    settings.hooks[event] = [...withoutOurs(settings.hooks[event]), { hooks: [{ type: 'command', command: COMMAND }] }];
  }
  return write(settings);
}

function removeHooks() {
  const settings = read();
  for (const event of EVENTS) {
    if (!settings.hooks || !settings.hooks[event]) continue;
    const rest = withoutOurs(settings.hooks[event]);
    if (rest.length) settings.hooks[event] = rest;
    else delete settings.hooks[event];
  }
  return write(settings);
}

function previewHooks() {
  return { hooks: Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [{ type: 'command', command: COMMAND }] }]])) };
}

module.exports = { hooksInstalled, installHooks, removeHooks, previewHooks, settingsPath };
