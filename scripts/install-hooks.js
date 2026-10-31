#!/usr/bin/env node
// Prints the Claude Code hooks Agent Island needs. Pass --write to merge them
// into ~/.claude/settings.json (a timestamped backup is saved first). The app can also do this
// itself from its menu; this is for setting up without the app running.
const { installHooks, previewHooks } = require('../src/hooks');

if (!process.argv.includes('--write')) {
  console.log(JSON.stringify(previewHooks(), null, 2));
  console.log('\n(preview only: re-run with --write to merge into ~/.claude/settings.json)');
  process.exit(0);
}
console.log(`Hooks merged into ${installHooks()}`);
