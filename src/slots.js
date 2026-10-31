// Sticky slot assignment for desks and chairs. Loaded as a plain script by the page (global
// `Slots`) and required by the tests.
(function (root) {
  // An agent keeps its slot until it leaves the station (even while it stands up to face you), and
  // others take the lowest free slot, so two agents never share one. Returns null when all are taken.
  function claimSlot(npcs, n, field, count) {
    const taken = new Set(npcs.filter((o) => o !== n && o.station === n.station && o[field] != null).map((o) => o[field]));
    if (n[field] == null || n[field] >= count || taken.has(n[field])) {
      n[field] = null;
      for (let i = 0; i < count; i++) {
        if (!taken.has(i)) {
          n[field] = i;
          break;
        }
      }
    }
    return n[field];
  }

  const api = { claimSlot };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Slots = api;
})(typeof window !== 'undefined' ? window : globalThis);
