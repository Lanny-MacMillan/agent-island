// Hook mode: `Agent Island --hook <kind>`. On Windows an agent's hook runs the app itself instead of
// curl, because no `curl ... $PPID` one-liner works in cmd, PowerShell and Git Bash alike. It reads the
// agent's JSON payload from stdin, forwards it to the running island, and exits without opening a
// window. It never fails the agent's hook: every error is swallowed and the exit code is 0.
const http = require('http');
const { PORT } = require('./bridge');
const { kindOf } = require('./kinds');

const MAX_BODY = 64 * 1024; // the bridge refuses more than this anyway
const TIMEOUT_MS = 1000; // same budget as the curl hook's -m 1

// `--hook <kind>` anywhere in argv, or null. Only the three known kinds are accepted.
function hookKind(argv) {
  const i = argv.indexOf('--hook');
  if (i === -1) return null;
  const kind = argv[i + 1];
  return ['claude', 'codex', 'gemini'].includes(kind) ? kind : null;
}

function readAll(stream, limit = MAX_BODY) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    const text = () => Buffer.concat(chunks).toString('utf8');
    stream.on('data', (c) => {
      const chunk = Buffer.isBuffer(c) ? c : Buffer.from(String(c)); // a stream with an encoding set gives strings
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    stream.on('end', () => resolve(text()));
    stream.on('error', () => resolve(text()));
  });
}

function post({ port, body, headers }) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/event', method: 'POST', headers, timeout: TIMEOUT_MS }, (res) => {
      res.resume();
      res.on('end', resolve);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', resolve);
    req.end(body);
  });
}

// Runs one hook. `ppid` is the agent's side of the hook: the process that launched us.
async function runHook({ kind, stdin, ppid, port, stdout }) {
  const body = await readAll(stdin);
  const headers = {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'X-Agent-Pid': String(ppid),
  };
  if (kind !== 'claude') headers['X-Agent-Kind'] = kindOf(kind); // Claude Code sends none, as with the curl hook
  await post({ port, body, headers });
  // Gemini CLI parses a hook's stdout as JSON and wants nothing else on it.
  if (kind === 'gemini') stdout.write('{}');
}

// Called first thing in main.js. Returns true when this launch is a hook (and so must not start the
// app); the process exits on its own once the event is sent.
function maybeRunHook(argv, deps = {}) {
  const kind = hookKind(argv);
  if (!kind) return false;
  const {
    stdin = process.stdin,
    stdout = process.stdout,
    ppid = process.ppid,
    port = Number(process.env.AGENT_ISLAND_PORT) || PORT, // the override lets tests run beside a real island
    exit = (code) => process.exit(code),
  } = deps;
  runHook({ kind, stdin, ppid, port, stdout }).then(
    () => exit(0),
    () => exit(0),
  );
  return true;
}

module.exports = { hookKind, readAll, runHook, maybeRunHook };
