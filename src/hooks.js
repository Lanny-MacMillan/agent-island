// Reads and edits the agent hooks Agent Island listens to: Claude Code's in ~/.claude/settings.json,
// Codex's in ~/.codex/hooks.json. Both use the same shape, so one implementation serves both.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PORT } = require('./bridge');
const platform = require('./platform');

const COMMAND = `curl -s -m 1 -X POST -H 'Content-Type: application/json' -H "X-Agent-Pid: $PPID" --data-binary @- http://127.0.0.1:${PORT}/event >/dev/null 2>&1 || true`;
const MARKER = `127.0.0.1:${PORT}/event`;

// Codex and Gemini say who they are with a header; Claude Code's command is unchanged, so hooks it
// already has installed still match (hooksInstalled compares the exact command) and mean "claude".
const withKind = (kind) => COMMAND.replace('-H "X-Agent-Pid: $PPID"', `-H "X-Agent-Pid: $PPID" -H 'X-Agent-Kind: ${kind}'`);

// Ours: the curl hook (it carries the bridge address) or the Windows hook mode (`<exe> --hook <kind>`,
// as a command string, or as an executable plus args).
const HOOK_MODE = /(^|\s)--hook\s+(claude|codex|gemini)\s*$/;
const isOurs = (h) =>
  String(h.command || '').includes(MARKER) ||
  HOOK_MODE.test(String(h.command || '')) ||
  (Array.isArray(h.args) && h.args[0] === '--hook' && ['claude', 'codex', 'gemini'].includes(h.args[1]));

// An installed hook matches when it carries everything our entry does (the command, and on Windows the
// args or the Windows-only command). Anything else it has is not ours to judge.
const sameEntry = (h, entry) => Object.keys(entry).every((k) => k === 'type' || JSON.stringify(h[k]) === JSON.stringify(entry[k]));

// Everything in the group list except our own hooks.
function withoutOurs(groups) {
  return (groups || [])
    .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) }))
    .filter((g) => g.hooks.length);
}

// `settingsPath` is a function so tests can point HOME at a scratch folder after loading.
// `entry` is the hook as written to the settings file; it defaults to the curl command on macOS and Linux.
function createHooks({ settingsPath, events, command = COMMAND, entry = { type: 'command', command } }) {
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
      return events.every((e) => (hooks[e] || []).some((g) => (g.hooks || []).some((h) => sameEntry(h, entry))));
    } catch {
      return false;
    }
  }

  function installHooks() {
    const settings = read();
    settings.hooks = settings.hooks || {};
    for (const event of events) {
      settings.hooks[event] = [...withoutOurs(settings.hooks[event]), { hooks: [{ ...entry }] }];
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
    return { hooks: Object.fromEntries(events.map((e) => [e, [{ hooks: [{ ...entry }] }]])) };
  }

  return { hooksInstalled, installHooks, removeHooks, previewHooks, settingsPath };
}

// Builds the three agents' hooks for a platform. macOS and Linux get the curl commands they always had;
// Windows gets the app's own hook mode, since curl-with-$PPID needs a POSIX shell the agents may not use.
// `target` and `exePath` are arguments so tests can build any OS's hooks anywhere.
function makeAgents({ platform: target = process.platform, exePath = process.execPath } = {}) {
  const win = target === 'win32';
  const winCommand = (kind) => platform.hookCommand({ platform: target, kind, port: PORT, exePath });
  const home = (...parts) => () => path.join(os.homedir(), ...parts);

  // Claude Code's exec form on Windows runs the app directly, with no shell in between to get wrong.
  const exec = win ? platform.hookExec({ platform: target, kind: 'claude', exePath }) : null;
  const claude = createHooks({
    settingsPath: home('.claude', 'settings.json'),
    events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop', 'SessionEnd'],
    ...(exec && { entry: { type: 'command', command: exec.command, args: exec.args } }),
  });

  // Codex has no Notification event: PermissionRequest is where it waits on you, and the bridge maps it.
  // On Windows, `commandWindows` is the key Codex reads for its Windows command.
  const codex = createHooks({
    settingsPath: home('.codex', 'hooks.json'),
    events: ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'Stop', 'SessionEnd'],
    command: win ? winCommand('codex') : withKind('codex'),
    ...(win && { entry: { type: 'command', command: winCommand('codex'), commandWindows: winCommand('codex') } }),
  });

  // Gemini CLI parses a hook's stdout as JSON and wants nothing else on it, so this one answers "{}".
  // Its hooks are registered in the same shape as Claude Code's. In hook mode the app prints the "{}".
  const gemini = createHooks({
    settingsPath: home('.gemini', 'settings.json'),
    events: ['SessionStart', 'BeforeAgent', 'BeforeTool', 'AfterAgent', 'Notification', 'SessionEnd'],
    command: win ? winCommand('gemini') : `${withKind('gemini')}; echo '{}'`,
  });

  return { claude, codex, gemini };
}

const { claude, codex, gemini } = makeAgents();

// The unprefixed exports stay Claude Code's, which is what the rest of the app and its tests use.
module.exports = { ...claude, claude, codex, gemini, makeAgents };
