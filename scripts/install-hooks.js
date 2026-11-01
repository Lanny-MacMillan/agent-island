#!/usr/bin/env node
// Prints the hooks Agent Island needs. Pass --write to merge them into ~/.claude/settings.json
// (a timestamped backup is saved first), or add --codex / --gemini to target ~/.codex/hooks.json or ~/.gemini/settings.json instead.
// The app can also do this itself from its menu; this is for setting up without the app running.
const { claude, codex, gemini } = require('../src/hooks');

const target = process.argv.includes('--codex') ? codex : process.argv.includes('--gemini') ? gemini : claude;
if (!process.argv.includes('--write')) {
  console.log(JSON.stringify(target.previewHooks(), null, 2));
  console.log(`\n(preview only: re-run with --write to merge into ${target.settingsPath()})`);
  process.exit(0);
}
console.log(`Hooks merged into ${target.installHooks()}`);
