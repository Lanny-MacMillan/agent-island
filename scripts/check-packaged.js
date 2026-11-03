#!/usr/bin/env node
// Launches a packaged build and checks it ran and, when it carries the art, that the art loads from
// inside the app. Usage: node scripts/check-packaged.js "dist/mac-arm64/Agent Island.app" [--expect-art|--expect-no-art]
// Runs against a scratch HOME and user-data folder, never your settings. Close is automatic.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const app = process.argv[2];
const mode = process.argv[3] || '--expect-art';
if (!app) {
  console.error('usage: check-packaged.js <path to Agent Island.app> [--expect-art|--expect-no-art]');
  process.exit(2);
}
const binary = path.join(app, 'Contents', 'MacOS', path.basename(app, '.app'));
let PORT = 0; // the app's debugging port, chosen free at launch

// A port nothing is using right now, so a busy runner can't collide with a random guess.
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const t = targets.find((x) => x.type === 'page' && x.url.endsWith('index.html'));
  if (!t) throw new Error('page not up yet');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = () => reject(new Error('socket')))));
  const waiting = new Map();
  let id = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    waiting.get(m.id)?.(m);
  };
  return (expression) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      // A page that reloads mid-call never answers, so every call gets its own deadline.
      const timer = setTimeout(() => reject(new Error(`no answer to ${expression.slice(0, 40)}`)), 5000);
      waiting.set(n, (m) => {
        clearTimeout(timer);
        if (m.error) reject(new Error(m.error.message));
        else if (m.result.exceptionDetails) reject(new Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text));
        else resolve(m.result.result.value);
      });
      ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    });
}

setTimeout(() => {
  console.error('FAIL: timed out');
  process.exit(1);
}, 180000).unref();

(async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'island-packaged-'));
  PORT = await freePort();
  const bridgePort = await freePort();
  const child = spawn(binary, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(scratch, 'data')}`, '--enable-logging=stderr'], {
    env: { ...process.env, HOME: scratch, AGENT_ISLAND_PORT: String(bridgePort) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Keep the app's own output so a failure in CI says why the app did not answer.
  let output = '';
  const keep = (d) => (output = (output + d).slice(-6000));
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  let exited = null;
  child.on('exit', (code, signal) => (exited = { code, signal }));
  child.on('error', (err) => (exited = { code: null, signal: null, error: err.message }));
  let failed = null;
  try {
    // A cold first launch of a freshly built app, or a slow CI runner, can take a while, and the page
    // may reload while we wait. Keep reconnecting until the scene has loaded or the time is up.
    let evaluate = null;
    let scene = null;
    let lastError = 'the page never appeared';
    for (const end = Date.now() + 120000; Date.now() < end && !scene && !exited; await sleep(500)) {
      try {
        evaluate = evaluate || (await page());
        scene = await evaluate('typeof scene !== "undefined" && scene ? scene.name : null');
      } catch (err) {
        evaluate = null;
        lastError = err.message;
      }
    }
    if (exited) throw new Error(`the app exited before its page loaded (code ${exited.code}, signal ${exited.signal}${exited.error ? `, ${exited.error}` : ''})`);
    if (!scene) throw new Error(`no scene loaded within 120s (${lastError})`);
    const base = await evaluate('window.island.getArtBase()');
    const parts = await evaluate('window.island.getCharacterParts().then((p) => p && p.outfits.length)');
    console.log(JSON.stringify({ scene, artBase: Boolean(base), outfits: parts, scenesLoaded: Boolean(scene) }));
    if (!scene) throw new Error('no scene loaded');
    if (mode === '--expect-art') {
      if (!base || !parts) throw new Error('the art is missing from the packaged app');
      const ok = await evaluate(`(async () => { const p = await window.island.getCharacterParts(); const i = new Image(); i.src = p.base + '/Bodies/16x16/' + encodeURIComponent(p.bodies[0]); await i.decode(); return i.width > 0; })()`);
      if (!ok) throw new Error('an art image would not load inside the packaged app');
      console.log('art loads from inside the app: ok');
    } else if (base || parts) {
      throw new Error('this build was meant to have no art but it does');
    }
  } catch (err) {
    failed = err;
  } finally {
    // Wait for the app to exit: it is still writing to its scratch folder until it does.
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      child.kill();
      setTimeout(() => (child.kill('SIGKILL'), resolve()), 3000).unref();
    });
    try {
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // A leftover temp folder is not a failed check.
    }
  }
  if (failed) {
    console.error(`FAIL: ${failed.message}`);
    console.error(`--- app output (last lines) ---\n${output.split('\n').slice(-40).join('\n') || '(none)'}\n--- app exit: ${exited ? JSON.stringify(exited) : 'still running'}, debug port ${PORT} ---`);
    process.exit(1);
  }
  console.log('OK');
})();
