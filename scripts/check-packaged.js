#!/usr/bin/env node
// Launches a packaged build and checks it ran and, when it carries the art, that the art loads from
// inside the app. Usage: node scripts/check-packaged.js "dist/mac-arm64/Agent Island.app" [--expect-art|--expect-no-art]
// (on Linux or Windows pass the executable, e.g. dist/linux-unpacked/agent-island)
// Runs against a scratch HOME and user-data folder, never your settings. Close is automatic.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const app = process.argv[2];
const mode = process.argv[3] || '--expect-art';
if (!app) {
  console.error('usage: check-packaged.js <path to Agent Island.app> [--expect-art|--expect-no-art]');
  process.exit(2);
}
// A macOS .app is a folder; on Linux and Windows the path names the executable itself.
const binary = app.endsWith('.app') ? path.join(app, 'Contents', 'MacOS', path.basename(app, '.app')) : app;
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

// GET a JSON endpoint of the app's debugger. Plain http rather than fetch, because fetch reports every
// failure as "fetch failed" and hides the cause (refused, reset, proxy), which is what we need in CI.
const getJson = (route) =>
  new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: route, agent: false, timeout: 4000 }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error(`${route} answered ${res.statusCode} with ${body.slice(0, 80) || 'nothing'}`));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error(`${route} timed out`)));
    req.on('error', (err) => reject(new Error(`${route}: ${err.code || err.message}`)));
  });

async function page() {
  const targets = await getJson('/json');
  const t = targets.find((x) => x.type === 'page' && x.url.endsWith('index.html'));
  if (!t) throw new Error(`no index.html page yet; the debugger lists: ${targets.map((x) => `${x.type} ${x.url.slice(-30)}`).join(' | ') || 'nothing'}`);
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
}, 330000).unref();

// Starts the app on fresh ports and a scratch home, keeping its output so a failure can say why.
function launch() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'island-packaged-'));
  const run = { scratch, output: '', exited: null, port: 0 };
  run.ready = (async () => {
    run.port = await freePort();
    const bridgePort = await freePort();
    PORT = run.port;
    // Don't pop the first-run "Connect to Claude Code?" dialog: it is a modal alert that blocks the
    // app's main thread until someone clicks it, which nobody does on a CI runner. The smoke test
    // seeds its settings the same way. HOME is the scratch folder, so no real settings are read.
    fs.mkdirSync(path.join(scratch, 'data'), { recursive: true });
    fs.writeFileSync(path.join(scratch, 'data', 'settings.json'), JSON.stringify({ askedAboutHooks: true }));
    // A fresh Linux unpack has no setuid chrome-sandbox, which a CI runner can't grant; this is only the check.
    const flags = process.platform === 'linux' ? ['--no-sandbox'] : [];
    run.child = spawn(binary, [`--remote-debugging-port=${run.port}`, `--user-data-dir=${path.join(scratch, 'data')}`, '--enable-logging=stderr', ...flags], {
      env: { ...process.env, HOME: scratch, USERPROFILE: scratch, AGENT_ISLAND_PORT: String(bridgePort) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const keep = (d) => (run.output = (run.output + d).slice(-6000));
    run.child.stdout.on('data', keep);
    run.child.stderr.on('data', keep);
    run.child.on('exit', (code, signal) => (run.exited = { code, signal }));
    run.child.on('error', (err) => (run.exited = { code: null, signal: null, error: err.message }));
  })();
  // Wait for the app to exit: it is still writing to its scratch folder until it does.
  run.stop = async () => {
    await run.ready;
    await new Promise((resolve) => {
      if (run.child.exitCode !== null) return resolve();
      run.child.once('exit', resolve);
      run.child.kill();
      setTimeout(() => (run.child.kill('SIGKILL'), resolve()), 3000).unref();
    });
    try {
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // A leftover temp folder is not a failed check.
    }
  };
  return run;
}

// Waits for the app's page and scene. A cold launch can be slow, and the page may reload while we wait,
// so keep reconnecting until the scene has loaded, the app exits or the time is up.
async function waitForScene(run, ms) {
  await run.ready;
  PORT = run.port;
  let evaluate = null;
  let lastError = 'the page never appeared';
  for (const end = Date.now() + ms; Date.now() < end && !run.exited; await sleep(500)) {
    try {
      evaluate = evaluate || (await page());
      const scene = await evaluate('typeof scene !== "undefined" && scene ? scene.name : null');
      if (scene) return { evaluate, scene };
    } catch (err) {
      evaluate = null;
      lastError = err.message;
    }
  }
  const why = run.exited
    ? `the app exited before its page loaded (code ${run.exited.code}, signal ${run.exited.signal}${run.exited.error ? `, ${run.exited.error}` : ''})`
    : `no scene loaded within ${ms / 1000}s (${lastError})`;
  return { why };
}

// Raw TCP connect, to tell "nothing is listening" from "something answers but not HTTP".
const tryConnect = (host, port) =>
  new Promise((resolve) => {
    const sock = net.connect({ host, port, timeout: 3000 });
    sock.once('connect', () => (sock.destroy(), resolve(`${host} connects`)));
    sock.once('timeout', () => (sock.destroy(), resolve(`${host} timed out`)));
    sock.once('error', (err) => resolve(`${host} ${err.code || err.message}`));
  });

// A short stack sample of the app's main process: if the main thread is blocked in a system call, this
// names it. The debug port accepting a connection but never answering is what a blocked process looks like.
function mainThread(run) {
  if (process.platform !== 'darwin' || !run.child || run.exited) return '(not available)';
  const r = spawnSync('sample', [String(run.child.pid), '1', '-mayDie'], { encoding: 'utf8', timeout: 30000 });
  const text = r.stdout || r.stderr || '';
  const start = text.indexOf('Call graph:');
  const lines = (start >= 0 ? text.slice(start) : text).split('\n').filter((l) => l.trim());
  // The first thread listed is the main one; keep its deepest frames, which are the interesting ones.
  return lines.slice(0, 60).map((l) => l.slice(0, 160)).join('\n') || '(sample gave nothing)';
}

// What the machine says about the app and its port, for the log when a launch fails.
async function diagnose(run) {
  const sh = (cmd, args) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 8000 });
    return (r.stdout || r.stderr || `(${cmd} gave nothing)`).trim().split('\n').slice(0, 14).join('\n');
  };
  const connects = await Promise.all(['127.0.0.1', '::1', 'localhost'].map((h) => tryConnect(h, run.port)));
  return [
    `connect tests: ${connects.join('; ')}`,
    `who has port ${run.port}:\n${sh('lsof', ['-nP', `-iTCP:${run.port}`])}`,
    `app processes:\n${sh('sh', ['-c', "ps -axo pid,ppid,stat,etime,command | grep -i 'Agent Island' | grep -v grep | cut -c1-170"])}`,
    `listening sockets of the app:\n${sh('sh', ['-c', "lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null | grep -i 'Agent' | head -8"])}`,
    `main thread of the app (macOS sample, where it is stuck):\n${mainThread(run)}`,
  ].join('\n');
}

function describe(run, why, n, extra = '') {
  const lines = run.output.split('\n').filter(Boolean).slice(-15).join('\n') || '(none)';
  return `attempt ${n}: ${why}\n--- app output (last lines) ---\n${lines}\n--- app exit: ${run.exited ? JSON.stringify(run.exited) : 'still running'}, debug port ${run.port} ---${extra ? `\n${extra}` : ''}`;
}

(async () => {
  // A launch that never opens its window is retried with a fresh app, a few times, and each try is
  // reported. A launch that opens but is wrong (art missing, art unloadable) is a real failure at once.
  const ATTEMPTS = 3;
  const failures = [];
  for (let n = 1; n <= ATTEMPTS; n++) {
    const run = launch();
    let real = null;
    try {
      const found = await waitForScene(run, 60000);
      if (!found.scene) {
        failures.push(describe(run, found.why, n, await diagnose(run)));
        continue;
      }
      const { evaluate, scene } = found;
      if (process.argv.includes('--diagnose')) console.log(await diagnose(run));
      const base = await evaluate('window.island.getArtBase()');
      const parts = await evaluate('window.island.getCharacterParts().then((p) => p && p.outfits.length)');
      console.log(JSON.stringify({ scene, artBase: Boolean(base), outfits: parts, scenesLoaded: true, attempt: n }));
      if (mode === '--expect-art') {
        if (!base || !parts) throw new Error('the art is missing from the packaged app');
        const ok = await evaluate(`(async () => { const p = await window.island.getCharacterParts(); const i = new Image(); i.src = p.base + '/Bodies/16x16/' + encodeURIComponent(p.bodies[0]); await i.decode(); return i.width > 0; })()`);
        if (!ok) throw new Error('an art image would not load inside the packaged app');
        console.log('art loads from inside the app: ok');
      } else if (base || parts) {
        throw new Error('this build was meant to have no art but it does');
      }
    } catch (err) {
      real = err;
    } finally {
      await run.stop();
    }
    if (real) {
      console.error(`FAIL: ${real.message}`);
      process.exit(1);
    }
    // Reaching here means this launch opened its window and passed every check.
    if (n > 1) console.log(`note: the app needed ${n} launches to open its window (${n - 1} did not)\n${failures.join('\n')}`);
    console.log('OK');
    return;
  }
  console.error(`FAIL: the app did not open its window in ${ATTEMPTS} launches`);
  console.error(`node ${process.version}, platform ${process.platform}/${process.arch}, proxy env: ${['HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'NO_PROXY'].filter((k) => process.env[k]).join(',') || 'none'}`);
  console.error(failures.join('\n\n'));
  process.exit(1);
})();
