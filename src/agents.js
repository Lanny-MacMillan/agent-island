// Tracks which agent processes are alive, so a worker can be removed when its terminal is closed
// without a SessionEnd, and brought back after the island restarts.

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

  return {
    // Records an event. Returns true when the watched set changed (so callers can save it).
    note({ id, event, pid, project }) {
      if (event === 'SessionEnd') {
        projects.delete(id);
        return watched.delete(id);
      }
      let changed = false;
      if (typeof project === 'string' && project && !projects.has(id)) {
        projects.set(id, project);
        changed = true;
      }
      if (validPid(pid) && watched.get(id) !== pid) {
        watched.set(id, pid);
        changed = true;
      }
      return changed;
    },
    projectOf: (id) => projects.get(id) ?? null,
    // Forgets agents whose process has exited and returns them.
    reap() {
      const gone = [];
      for (const [id, pid] of watched) {
        if (isAlive(pid)) continue;
        watched.delete(id);
        projects.delete(id);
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
        back.push(entry.id);
      }
      return back;
    },
    entries: () => [...watched].map(([id, pid]) => (projects.has(id) ? { id, pid, project: projects.get(id) } : { id, pid })),
    size: () => watched.size,
  };
}

module.exports = { createAgentWatch, isProcessAlive, validPid };
