// The hooks module as macOS and Linux get it. These tests describe the curl hooks, so on Windows,
// where the real module writes the app's hook mode instead, they build the POSIX ones explicitly.
// Everywhere else this is the real module, so the tests still pin what actually ships.
const real = require('../src/hooks');

module.exports = process.platform === 'win32'
  ? (({ claude, codex, gemini }) => ({ ...claude, claude, codex, gemini, makeAgents: real.makeAgents }))(real.makeAgents({ platform: 'linux' }))
  : real;
