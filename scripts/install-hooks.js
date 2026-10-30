#!/usr/bin/env node
// Prints the Claude Code hooks Agent Island needs. Pass --write to merge them
// into ~/.claude/settings.json (a timestamped backup is saved first).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PORT } = require('../src/bridge');

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop', 'SessionEnd'];
const COMMAND = `curl -s -m 1 -X POST -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:${PORT}/event >/dev/null 2>&1 || true`;

const ours = Object.fromEntries(
  EVENTS.map((e) => [e, [{ hooks: [{ type: 'command', command: COMMAND }] }]])
);

if (!process.argv.includes('--write')) {
  console.log(JSON.stringify({ hooks: ours }, null, 2));
  console.log('\n(preview only: re-run with --write to merge into ~/.claude/settings.json)');
  process.exit(0);
}

const file = path.join(os.homedir(), '.claude', 'settings.json');
const settings = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-${Date.now()}`);

settings.hooks = settings.hooks || {};
for (const [event, entries] of Object.entries(ours)) {
  const existing = settings.hooks[event] || [];
  const already = existing.some((g) => (g.hooks || []).some((h) => h.command === COMMAND));
  if (!already) settings.hooks[event] = [...existing, ...entries];
}
fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
console.log(`Hooks merged into ${file}`);
