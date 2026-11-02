// Launches the real Electron app and drives it the way Claude Code does: hook events over HTTP.
// The page is inspected through Chromium's debug port, so the app needs no test-only code. It runs
// against a scratch user-data folder and HOME, never your settings. Run with `npm run test:smoke`.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const electronPath = require('electron');
const rand = (lo) => lo + Math.floor(Math.random() * 500);
const BRIDGE_PORT = rand(4800);
const DEBUG_PORT = rand(9300);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000, what = 'condition') {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (err) {
      last = err;
    }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ''}`);
}

function post(event) {
  const { pid, kind, ...body } = event;
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(pid ? { 'X-Agent-Pid': String(pid) } : {}), ...(kind ? { 'X-Agent-Kind': kind } : {}) };
    const req = http.request({ host: '127.0.0.1', port: BRIDGE_PORT, path: '/event', method: 'POST', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ session_id: body.id, hook_event_name: body.event, tool_name: body.tool, cwd: body.cwd, transcript_path: body.transcript }));
  });
}

// A tiny Chrome DevTools Protocol client: enough to evaluate an expression in the page.
async function connectPage() {
  const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json();
  const page = targets.find((t) => t.type === 'page' && t.url.endsWith('index.html'));
  if (!page) throw new Error('page not up yet');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('debug socket failed'));
  });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (waiting.has(msg.id)) waiting.get(msg.id)(msg);
  };
  return {
    evaluate(expression) {
      return new Promise((resolve, reject) => {
        const mine = ++id;
        waiting.set(mine, (msg) => {
          if (msg.error || msg.result.exceptionDetails) reject(new Error(JSON.stringify(msg.error || msg.result.exceptionDetails.text)));
          else resolve(msg.result.result.value);
        });
        ws.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
      });
    },
    close: () => ws.close(),
  };
}

function launch(home, userData) {
  const child = spawn(electronPath, ['.', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${userData}`], {
    cwd: ROOT,
    env: { ...process.env, HOME: home, AGENT_ISLAND_PORT: String(BRIDGE_PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (d) => log.push(String(d)));
  child.stderr.on('data', (d) => log.push(String(d)));
  return { child, log };
}

const stop = (app) =>
  new Promise((resolve) => {
    if (app.child.exitCode !== null) return resolve();
    app.child.once('exit', resolve);
    app.child.kill();
    setTimeout(() => app.child.kill('SIGKILL'), 3000).unref();
  });

// Reads the agents the page is showing.
const state = (page) =>
  page.evaluate(
    `JSON.stringify(npcs.map((n) => ({ id: n.sessionId, station: n.station, attention: n.attention, desk: n.desk, seat: n.seat })))`
  ).then(JSON.parse);

test('the app starts, tracks agents through a session, and restores them after a restart', { timeout: 120000 }, async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'island-smoke-home-'));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'island-smoke-data-'));
  // Don't pop the first-run "Connect to Claude Code?" dialog.
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ askedAboutHooks: true }));
  const children = []; // stand-ins for the agent processes
  const agentProc = () => {
    const c = spawn('sleep', ['300'], { stdio: 'ignore' });
    children.push(c);
    return c;
  };
  let app;
  let page;

  t.after(async () => {
    if (page) page.close();
    if (app) await stop(app);
    children.forEach((c) => c.kill());
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(userData, { recursive: true, force: true });
  });

  await t.test('starts, loads the office and shows the placeholder worker', async () => {
    app = launch(home, userData);
    page = await until(connectPage, 30000, 'the page');
    const name = await until(() => page.evaluate('scene && scene.name'), 20000, 'the scene to load');
    assert.equal(name, 'office');
    assert.deepEqual((await state(page)).map((n) => n.id), ['placeholder']);
  });

  const [a, b, c] = [agentProc(), agentProc(), agentProc()];

  await t.test('real agents replace the placeholder and take separate desks', async () => {
    for (const [id, proc] of [['sess-a', a], ['sess-b', b], ['sess-c', c]]) {
      assert.equal(await post({ id, event: 'UserPromptSubmit', pid: proc.pid }), 204);
    }
    const agents = await until(async () => {
      const s = await state(page);
      return s.length === 3 && s.every((n) => n.desk != null) && s;
    }, 10000, 'three agents with desks');
    assert.deepEqual(agents.map((n) => n.id).sort(), ['sess-a', 'sess-b', 'sess-c']);
    assert.equal(new Set(agents.map((n) => n.desk)).size, 3, 'each agent has its own desk');
    assert.ok(agents.every((n) => n.station === 'desk'));
  });

  await t.test('each agent is labeled with its session title, else the folder it started in', async () => {
    assert.equal(await post({ id: 'sess-a', event: 'UserPromptSubmit', pid: a.pid, cwd: '/Users/someone/clients/proj-alpha' }), 204);
    const tags = await until(async () => {
      const found = JSON.parse(await page.evaluate(`JSON.stringify([...document.querySelectorAll('.agent-name')].map((e) => e.textContent))`));
      return found.length ? found : null;
    }, 10000, 'a project name tag');
    assert.deepEqual(tags, ['proj-alpha']);
    // Later events from a subfolder must not rename it.
    assert.equal(await post({ id: 'sess-a', event: 'UserPromptSubmit', pid: a.pid, cwd: '/Users/someone/clients/proj-alpha/src/api' }), 204);
    await new Promise((r) => setTimeout(r, 400));
    const after = JSON.parse(await page.evaluate(`JSON.stringify([...document.querySelectorAll('.agent-name')].map((e) => e.textContent))`));
    assert.deepEqual(after, ['proj-alpha']);
    // A session title in the transcript, the one the terminal tab shows, takes over from the folder.
    const projectsDir = path.join(home, '.claude', 'projects', '-Users-someone-clients-proj-alpha');
    fs.mkdirSync(projectsDir, { recursive: true });
    const transcript = path.join(projectsDir, 'sess-a.jsonl');
    fs.writeFileSync(transcript, '{"type":"ai-title","aiTitle":"Low-cost fun app ideas"}\n');
    assert.equal(await post({ id: 'sess-a', event: 'UserPromptSubmit', pid: a.pid, cwd: '/Users/someone/clients/proj-alpha', transcript }), 204);
    const titled = await until(async () => {
      const found = JSON.parse(await page.evaluate(`JSON.stringify([...document.querySelectorAll('.agent-name')].map((e) => e.textContent))`));
      return found[0] === 'Low-cost fun app ideas' ? found : null;
    }, 10000, 'the session title tag');
    assert.deepEqual(titled, ['Low-cost fun app ideas']);
  });

  await t.test('a waiting agent faces you and keeps its desk', async () => {
    await post({ id: 'sess-a', event: 'Notification', pid: a.pid });
    const agents = await until(async () => {
      const s = await state(page);
      return s.find((n) => n.id === 'sess-a').attention && s;
    }, 5000, 'attention');
    assert.equal(agents.find((n) => n.id === 'sess-a').station, 'desk');
  });

  await t.test('finished agents rest in separate chairs', async () => {
    for (const [id, proc] of [['sess-a', a], ['sess-b', b], ['sess-c', c]]) await post({ id, event: 'Stop', pid: proc.pid });
    const agents = await until(async () => {
      const s = await state(page);
      return s.every((n) => n.station === 'rest' && n.seat != null) && s;
    }, 10000, 'three seated agents');
    assert.equal(new Set(agents.map((n) => n.seat)).size, 3);
    assert.ok(agents.every((n) => !n.attention));
  });

  await t.test('the couch seats more at smaller sizes, inside the strip, and agents keep their chairs', async () => {
    // Switch the size the way the main process does (the page replans from its width and size).
    const seatsFor = (size) => page.evaluate(`(() => { islandSize = '${size}'; planSeats(); return scene.rest.seats.length; })()`);
    const inside = () => page.evaluate('Behavior.restX(scene, W) + scene.rest.seats[scene.rest.seats.length - 1] + 19 <= W');
    try {
      const large = await seatsFor('large');
      assert.ok(large >= 3, 'the scene keeps at least its own seats');
      assert.ok(await inside() || large === 3, 'extra chairs stay inside the strip');
      const medium = await seatsFor('medium');
      const small = await seatsFor('small');
      assert.ok(small >= large && medium >= large, 'a smaller size never seats fewer');
      assert.ok(await inside() || small === 3, 'extra chairs stay inside the strip');
      // The three resting agents keep their own chairs through the switch: none lost, none shared.
      await sleep(400);
      const seats = (await state(page)).map((n) => n.seat);
      assert.deepEqual([...seats].sort(), [0, 1, 2]);
    } finally {
      await seatsFor('large');
    }
  });

  await t.test('a crowd at one station fans out, and the name tags never overprint', async () => {
    const ids = Array.from({ length: 8 }, (_, i) => `crowd-${i}`);
    for (const id of ids) {
      assert.equal(await post({ id, event: 'PreToolUse', tool: 'Bash', cwd: `/Users/someone/clients/${id}-with-a-rather-long-project-name` }), 204);
    }
    await until(async () => (await state(page)).filter((n) => ids.includes(n.id)).length === 8, 10000, 'eight agents at the rack');
    const spots = JSON.parse(
      await page.evaluate(`JSON.stringify(npcs.filter((n) => n.station === 'rack').map((n) => { const p = Behavior.placement(n, npcs, scene, W); return [p.x, p.lane]; }))`)
    );
    assert.equal(spots.length, 8);
    assert.equal(new Set(spots.map(([x, lane]) => `${lane}:${x}`)).size, 8, 'each agent has its own spot');
    assert.ok(spots.some(([, lane]) => lane > 0), 'a crowd forms rows');
    const tags = await until(async () => {
      const found = JSON.parse(
        await page.evaluate(`JSON.stringify([...document.querySelectorAll('.agent-name')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }))`)
      );
      return found.length >= 8 ? found : null;
    }, 10000, 'the crowd name tags');
    let overlapping = 0;
    for (let i = 0; i < tags.length; i++) {
      for (let j = i + 1; j < tags.length; j++) {
        const [a, b] = [tags[i], tags[j]];
        if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) overlapping++;
      }
    }
    assert.equal(overlapping, 0, 'no two name tags overlap');
    for (const id of ids) await post({ id, event: 'SessionEnd' });
    await until(async () => (await state(page)).every((n) => !ids.includes(n.id)), 5000, 'the crowd to leave');
  });

  await t.test('badges appear only while two kinds of agent are on the island', async () => {
    const tags = async () =>
      JSON.parse(await page.evaluate(`JSON.stringify([...document.querySelectorAll('.agent-name')].map((e) => [e.textContent, e.dataset.badge || null]))`));
    await until(async () => (await tags()).length === 1, 10000, 'the earlier crowd tags to clear'); // tags are removed a frame after their agent
    assert.deepEqual(await tags(), [['Low-cost fun app ideas', null]], 'a single kind has no badges');
    assert.equal(await post({ id: 'cx-1', event: 'Stop', kind: 'codex', cwd: '/Users/someone/clients/codex-proj' }), 204);
    const both = await until(async () => {
      const found = await tags();
      return found.length === 2 && found.every(([, badge]) => badge) && found;
    }, 10000, 'badges once a second kind arrives');
    assert.deepEqual(both.map(([text, badge]) => [text, badge]).sort(), [['Low-cost fun app ideas', 'C'], ['codex-proj', 'X']], 'tag text stays just the label');
    assert.equal(await post({ id: 'cx-1', event: 'SessionEnd' }), 204);
    await until(async () => {
      const found = await tags();
      return found.length === 1 && found[0][1] === null;
    }, 10000, 'badges to go away with the second kind');
  });

  await t.test('the process check removes an agent whose process exits', async () => {
    c.kill();
    await until(async () => (await state(page)).every((n) => n.id !== 'sess-c'), 15000, 'the dead agent to leave');
    assert.deepEqual((await state(page)).map((n) => n.id).sort(), ['sess-a', 'sess-b']);
  });

  await t.test('a clean SessionEnd removes an agent', async () => {
    await post({ id: 'sess-b', event: 'SessionEnd' });
    await until(async () => (await state(page)).every((n) => n.id !== 'sess-b'), 5000, 'the ended agent to leave');
  });

  await t.test('after a restart, agents whose process is still running come back resting', async () => {
    const saved = await until(() => {
      const s = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
      return s.agents.length === 1 && s;
    }, 5000, 'settings to record the one live agent');
    assert.deepEqual(saved.agents, [{ id: 'sess-a', pid: a.pid, project: 'proj-alpha', title: 'Low-cost fun app ideas', kind: 'claude' }]);

    page.close();
    await stop(app);
    app = launch(home, userData);
    page = await until(connectPage, 30000, 'the page after restart');
    const agents = await until(async () => {
      const s = await state(page);
      return s.some((n) => n.id === 'sess-a') && s;
    }, 20000, 'the agent to be restored');
    const restored = agents.find((n) => n.id === 'sess-a');
    assert.equal(restored.station, 'rest');
    assert.ok(!agents.some((n) => n.id === 'placeholder'), 'the placeholder gives way to the restored agent');
  });

  // Closing the window is how Quit ends the app. The timers and late events that outlive the window
  // are guarded in src/alive.js (unit tested); this checks the real shutdown stays clean.
  await t.test('closing the window shuts the app down without a crash', async () => {
    const before = app.log.length;
    const exited = new Promise((resolve) => app.child.once('exit', resolve));
    page.evaluate('window.close()').catch(() => {}); // the page goes away mid-call
    const timer = setTimeout(() => app.child.kill('SIGKILL'), 10000).unref();
    await exited;
    clearTimeout(timer);
    const output = app.log.slice(before).join('');
    assert.doesNotMatch(output, /Uncaught Exception|has been destroyed/);
  });
});
