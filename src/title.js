// The session title Claude Code shows on a terminal tab, read from the end of the session's transcript
// (an `ai-title` record). Only files under ~/.claude/projects are ever opened, and only their tail.
const fs = require('fs');
const os = require('os');
const path = require('path');

const TAIL_BYTES = 256 * 1024;
const MAX_TITLE = 80;

async function readTitle(file, root = path.join(os.homedir(), '.claude', 'projects')) {
  try {
    if (typeof file !== 'string' || !file.endsWith('.jsonl')) return null;
    const [real, base] = await Promise.all([fs.promises.realpath(file), fs.promises.realpath(root)]);
    if (!real.startsWith(base + path.sep)) return null;
    const handle = await fs.promises.open(real, 'r');
    try {
      const { size } = await handle.stat();
      const length = Math.min(size, TAIL_BYTES);
      const buf = Buffer.alloc(length);
      await handle.read(buf, 0, length, size - length);
      const found = [...buf.toString('utf8').matchAll(/"aiTitle":"((?:[^"\\]|\\.)*)"/g)];
      if (!found.length) return null;
      const title = JSON.parse(`"${found[found.length - 1][1]}"`).trim();
      return title ? title.slice(0, MAX_TITLE) : null;
    } finally {
      await handle.close();
    }
  } catch {
    return null; // a missing, unreadable or odd file just means no title
  }
}

module.exports = { readTitle };
