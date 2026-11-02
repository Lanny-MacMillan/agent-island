#!/usr/bin/env node
// Launches a packaged build and checks it ran and, when it carries the art, that the art loads from
// inside the app. Usage: node scripts/check-packaged.js "dist/mac-arm64/Agent Island.app" [--expect-art|--expect-no-art]
// Runs against a scratch HOME and user-data folder, never your settings. Close is automatic.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const app = process.argv[2];
const mode = process.argv[3] || '--expect-art';
if (!app) {
  console.error('usage: check-packaged.js <path to Agent Island.app> [--expect-art|--expect-no-art]');
  process.exit(2);
}
const binary = path.join(app, 'Contents', 'MacOS', path.basename(app, '.app'));
const PORT = 9400 + Math.floor(Math.random() * 400);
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
      waiting.set(n, (m) => {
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
}, 90000).unref();

(async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'island-packaged-'));
  const child = spawn(binary, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(scratch, 'data')}`], {
    env: { ...process.env, HOME: scratch, AGENT_ISLAND_PORT: String(PORT + 1000) },
    stdio: 'ignore',
  });
  let failed = null;
  try {
    let evaluate;
    for (let i = 0; i < 100 && !evaluate; i++) {
      try { evaluate = await page(); } catch { await sleep(200); }
    }
    if (!evaluate) throw new Error('the packaged app never showed its page');
    // A cold first launch of a freshly built app can take several seconds.
    for (let i = 0; i < 200 && !(await evaluate('typeof scene !== "undefined" && scene !== null')); i++) await sleep(200);
    const scene = await evaluate('scene && scene.name');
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
    child.kill();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  if (failed) {
    console.error(`FAIL: ${failed.message}`);
    process.exit(1);
  }
  console.log('OK');
})();
