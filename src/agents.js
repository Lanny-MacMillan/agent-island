// Tracks which agent processes are alive, so a worker can be removed when its terminal is closed
// without a SessionEnd, and brought back after the island restarts.
const { isKind, DEFAULT } = require('./kinds');

// pid 0 and negative pids would signal a whole process group, so only real pids are ever probed.
const validPid = (pid) => Number.isInteger(pid) && pid > 1;

function isProcessAlive(pid) {
  if (!validPid(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // alive, just not ours to signal
  }
}

function createAgentWatch(isAlive = isProcessAlive) {
  const watched = new Map(); // session id -> pid
  // The first project folder seen for a session. A session's cwd wanders (subfolders, a cd), so the
  // label is pinned to where it started instead of following it.
  const projects = new Map();
  const titles = new Map(); // the latest session title, which can change as the conversation goes on
  const kinds = new Map(); // which agent a session is, pinned by the first event: a session never changes agent

  return {
    // Records an event. Returns true when the watched set changed (so callers can save it).
    note({ id, event, pid, project, title, kind }) {
      if (event === 'SessionEnd') {
        projects.delete(id);
        titles.delete(id);
        kinds.delete(id);
        return watched.delete(id);
      }
      let changed = false;
      if (typeof project === 'string' && project && !projects.has(id)) {
        projects.set(id, project);
        changed = true;
      }
      if (isKind(kind) && !kinds.has(id)) {
        kinds.set(id, kind);
        changed = true;
      }
      if (typeof title === 'string' && title && titles.get(id) !== title) {
        titles.set(id, title);
        changed = true;
      }
      if (validPid(pid) && watched.get(id) !== pid) {
        watched.set(id, pid);
        changed = true;
      }
      return changed;
    },
    projectOf: (id) => projects.get(id) ?? null,
    kindOf: (id) => kinds.get(id) ?? DEFAULT,
    // What to show under the agent: its session title, else the folder it started in.
    labelOf: (id) => titles.get(id) ?? projects.get(id) ?? null,
    // Forgets agents whose process has exited and returns them.
    reap() {
      const gone = [];
      for (const [id, pid] of watched) {
        if (isAlive(pid)) continue;
        watched.delete(id);
        projects.delete(id);
        titles.delete(id);
        kinds.delete(id);
        gone.push({ id, pid });
      }
      return gone;
    },
    // Takes agents saved from the last run, keeps those still running, and returns their ids.
    restore(saved) {
      const back = [];
      for (const entry of Array.isArray(saved) ? saved : []) {
        if (!entry || typeof entry.id !== 'string' || !validPid(entry.pid) || !isAlive(entry.pid)) continue;
        watched.set(entry.id, entry.pid);
        if (typeof entry.project === 'string' && entry.project) projects.set(entry.id, entry.project);
        if (typeof entry.title === 'string' && entry.title) titles.set(entry.id, entry.title);
        if (isKind(entry.kind)) kinds.set(entry.id, entry.kind);
        back.push(entry.id);
      }
      return back;
    },
    entries: () =>
      [...watched].map(([id, pid]) => ({
        id,
        pid,
        ...(projects.has(id) ? { project: projects.get(id) } : {}),
        ...(titles.has(id) ? { title: titles.get(id) } : {}),
        ...(kinds.has(id) ? { kind: kinds.get(id) } : {}),
      })),
    size: () => watched.size,
  };
}

module.exports = { createAgentWatch, isProcessAlive, validPid };
