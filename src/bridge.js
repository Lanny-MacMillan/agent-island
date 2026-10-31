const http = require('http');
const { execFile } = require('child_process');

const PORT = 4747;
const MAX_BODY = 64 * 1024;

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish']);

// The hook's $PPID is the shell that runs the hook command, which can be a short-lived wrapper
// around the agent. Walk up past shells so the pid we watch is the agent itself.
function resolveAgentPid(pid, hops = 4) {
  return new Promise((resolve) => {
    if (!Number.isInteger(pid) || pid <= 1 || hops === 0) return resolve(null);
    execFile('ps', ['-o', 'ppid=,comm=', '-p', String(pid)], (err, out) => {
      if (err) return resolve(null);
      const [ppid, ...rest] = out.trim().split(/\s+/);
      const name = rest.join(' ').split('/').pop().replace(/^-/, '');
      if (SHELLS.has(name)) resolveAgentPid(Number(ppid), hops - 1).then(resolve);
      else resolve(pid);
    });
  });
}

// Starts a localhost-only server that agent hooks POST their event JSON to.
function startBridge(onEvent, port = PORT) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/event') {
      res.writeHead(404).end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      try {
        const { session_id, hook_event_name, tool_name } = JSON.parse(body);
        const rawPid = Number(req.headers['x-agent-pid']);
        res.writeHead(204).end();
        if (session_id && hook_event_name) {
          resolveAgentPid(rawPid).then((pid) =>
            onEvent({ id: String(session_id), event: hook_event_name, tool: tool_name || null, pid })
          );
        }
      } catch {
        res.writeHead(400).end();
      }
    });
  });

  server.on('error', (err) => console.error(`[bridge] ${err.message}`));
  server.listen(port, '127.0.0.1');
  return server;
}

module.exports = { startBridge, resolveAgentPid, PORT };
