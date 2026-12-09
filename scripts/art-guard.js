#!/usr/bin/env node
// Fails if the licensed LimeZu art, or a built app that carries it, is (or ever was) tracked in git.
// Reads file paths on stdin, one per line: `git ls-files` for the current tree and
// `git log --all --name-only --pretty=format:` for everything ever committed.
const PATTERNS = [
  /^assets\//,
  /^build-art\//,
  /^dist\//,
  /modern-interiors/i,
  /(^|\/)(1_Interiors|2_Characters|3_Animated_objects|4_User_Interface_Elements|6_Home_Designs|Character_Generator)(\/|$)/,
  /\.(aseprite|asar|dmg|zip|pkg|app|exe|msi|appimage|deb|rpm|snap|7z|tgz|nupkg)$/i,
  /\.tar\.(gz|xz|bz2)$/i,
  /(^|\/)(win|linux)-unpacked\//,
  /\.app\//,
];

const offenders = (paths) => [...new Set(paths.filter(Boolean))].filter((p) => PATTERNS.some((re) => re.test(p)));

module.exports = { offenders, PATTERNS };

if (require.main === module) {
  const input = require('fs').readFileSync(0, 'utf8').split('\n');
  const bad = offenders(input);
  if (bad.length) {
    console.error(`Licensed art (or a built app) is tracked in git; see docs/ASSETS.md:\n  ${bad.slice(0, 20).join('\n  ')}`);
    process.exit(1);
  }
  console.log(`No art files in ${new Set(input.filter(Boolean)).size} paths checked.`);
}
