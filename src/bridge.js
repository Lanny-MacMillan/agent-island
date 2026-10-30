const http = require('http');

const PORT = 4747;
const MAX_BODY = 64 * 1024;

// Starts a localhost-only server that agent hooks POST their event JSON to.
function startBridge(onEvent) {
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
        if (session_id && hook_event_name) {
          onEvent({ id: String(session_id), event: hook_event_name, tool: tool_name || null });
        }
        res.writeHead(204).end();
      } catch {
        res.writeHead(400).end();
      }
    });
  });

  server.on('error', (err) => console.error(`[bridge] ${err.message}`));
  server.listen(PORT, '127.0.0.1');
  return server;
}

module.exports = { startBridge, PORT };
