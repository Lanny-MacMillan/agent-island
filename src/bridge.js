const http = require('http');
const { execFile } = require('child_process');

const PORT = 4747;
const MAX_BODY = 64 * 1024;

const platform = require('./platform');

// The hook's $PPID is the shell that runs the hook command, which can be a short-lived wrapper
// around the agent. Walk up past shells so the pid we watch is the agent itself. `os` is the
// platform to look processes up on (a `process.platform` string); tests pass the others.
function resolveAgentPid(pid, hops = 4, os = process.platform) {
  return new Promise((resolve) => {
    if (!Number.isInteger(pid) || pid <= 1 || hops === 0) return resolve(null);
    const { file, args } = platform.lookupCommand(os, pid);
    execFile(file, args, (err, out) => {
      if (err) return resolve(null);
      const proc = platform.parseLookup(os, out);
      if (!proc) return resolve(null);
      if (platform.isShell(os, proc.name)) resolveAgentPid(proc.ppid, hops - 1, os).then(resolve);
      else resolve(pid);
    });
  });
}

const MAX_FIELD = 200;
const TITLE_EVENTS = new Set(['SessionStart', 'UserPromptSubmit', 'Stop', 'Notification']);
const path = require('path');
const { readTitle } = require('./title');
const { normalizeEvent, normalizeTool } = require('./normalize');
const { kindOf } = require('./kinds');
const text = (v) => (typeof v === 'string' && v.length <= MAX_FIELD ? v : null);

// Browsers can be pointed at 127.0.0.1 by any web page, so the hook's curl is told apart from a page:
// pages always send an Origin header and cannot send application/json without a preflight we refuse,
// and a DNS-rebinding page arrives with its own hostname in Host.
function refusal(req, port) {
  if (req.headers.origin) return 403;
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return 415;
  if (!new Set([`127.0.0.1:${port}`, `localhost:${port}`]).has(req.headers.host)) return 403;
  return 0;
}

// Starts a localhost-only server that agent hooks POST their event JSON to.
function startBridge(onEvent, port = PORT) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/event') {
      res.writeHead(404).end();
      return;
    }
    const refused = refusal(req, server.address().port);
    if (refused) {
      res.writeHead(refused).end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        const session_id = text(parsed.session_id);
        const hook_event_name = normalizeEvent(text(parsed.hook_event_name));
        const tool_name = normalizeTool(text(parsed.tool_name));
        // Only the folder name, as a label: the full path stays on the machine's side of the hook.
        const transcript = typeof parsed.transcript_path === 'string' && parsed.transcript_path.length <= 1024 ? parsed.transcript_path : null;
        const project = text(parsed.cwd) ? path.basename(parsed.cwd) || null : null;
        const rawPid = Number(req.headers['x-agent-pid']);
        const kind = kindOf(req.headers['x-agent-kind']); // only known agents; anything else is Claude Code
        res.writeHead(204).end();
        if (session_id && hook_event_name) {
          resolveAgentPid(rawPid).then(async (pid) => {
            // Reading the transcript tail on every tool call would be wasteful; the title only changes between turns.
            const title = TITLE_EVENTS.has(hook_event_name) ? await readTitle(transcript) : null;
            onEvent({ id: session_id, event: hook_event_name, tool: tool_name || null, project, title, kind, pid });
          });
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
