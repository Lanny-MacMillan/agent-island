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

  return {
    // Records an event. Returns true when the watched set changed (so callers can save it).
    note({ id, event, pid }) {
      if (event === 'SessionEnd') return watched.delete(id);
      if (validPid(pid) && watched.get(id) !== pid) {
        watched.set(id, pid);
        return true;
      }
      return false;
    },
    // Forgets agents whose process has exited and returns them.
    reap() {
      const gone = [];
      for (const [id, pid] of watched) {
        if (isAlive(pid)) continue;
        watched.delete(id);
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
        back.push(entry.id);
      }
      return back;
    },
    entries: () => [...watched].map(([id, pid]) => ({ id, pid })),
    size: () => watched.size,
  };
}

module.exports = { createAgentWatch, isProcessAlive, validPid };
