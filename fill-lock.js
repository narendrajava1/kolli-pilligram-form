// Both engines share this worker module. Never interleave fills on the same tab.
const active = new Set();
export function acquire(tabId) {
  if (active.has(tabId)) return false;
  active.add(tabId);
  return true;
}
export function release(tabId) { active.delete(tabId); }
