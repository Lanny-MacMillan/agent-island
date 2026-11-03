#!/usr/bin/env node
// Preflight for `npm run dist:mac:signed`. electron-builder quietly skips signing when it finds no
// certificate, which would hand out an unsigned build labelled as signed. Fail early instead.
// See docs/PACKAGING.md for where each value comes from.
const { execFileSync } = require('child_process');

function hasDeveloperId(env, run) {
  if (env.CSC_LINK || env.CSC_NAME) return true;
  try {
    return /Developer ID Application/.test(run('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' }));
  } catch {
    return false;
  }
}

function hasNotarizeCredentials(env) {
  const appleId = env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID;
  const apiKey = env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER;
  return Boolean(appleId || apiKey);
}

// The reasons the build can't be signed and notarized, empty when it can.
function problems(env = process.env, run = execFileSync) {
  const out = [];
  if (!hasDeveloperId(env, run)) out.push('no "Developer ID Application" certificate: install it in your keychain, or set CSC_LINK (and CSC_KEY_PASSWORD)');
  if (!hasNotarizeCredentials(env)) out.push('no notarization credentials: set APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID (or APPLE_API_KEY, APPLE_API_KEY_ID and APPLE_API_ISSUER)');
  return out;
}

module.exports = { problems };

if (require.main === module) {
  const found = problems();
  if (found.length) {
    console.error(`Cannot make a signed build:\n  - ${found.join('\n  - ')}\nSee docs/PACKAGING.md. Use \`npm run dist:mac\` for the unsigned test build.`);
    process.exit(1);
  }
  console.log('Signing and notarization credentials found.');
}
