// The schedule: reading both file formats, finding free slots, warning about clashes.
export function migrateQueue(raw) {
  const items = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : []);
  return items.filter((q) => q && typeof q === "object" && q.id);
}

export function migrateStatus(raw) {
  if (raw && typeof raw === "object" && raw.items && typeof raw.items === "object" && !Array.isArray(raw.items)) return raw.items;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const out = {};
    for (const [k, v] of Object.entries(raw)) if (v && typeof v === "object" && k !== "schema_version") out[k] = v;
    return out;
  }
  return {};
}

export const wrapQueue = (items) => ({ schema_version: 2, items });

export const newId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

const GAP_MS = 90 * 60 * 1000; // keep uploads at least 90 minutes apart

/** Posts closer than 90 minutes to `whenIso` (excluding `exceptId`). */
export function findConflicts(whenIso, queue, exceptId) {
  const t = new Date(whenIso).getTime();
  return queue.filter((q) => q.id !== exceptId && q.when && Math.abs(new Date(q.when).getTime() - t) < GAP_MS);
}

/**
 * The next n free slots from the saved posting times ("18:00", "21:00" on the phone's clock),
 * skipping the past and anything that would clash with a post already scheduled.
 */
export function suggestSlots(slotTimes, queue, n, now = new Date()) {
  const times = (slotTimes && slotTimes.length ? slotTimes : ["18:00"]).slice().sort();
  const taken = queue.filter((q) => q.when).map((q) => new Date(q.when).getTime());
  const out = [];
  for (let day = 0; day < 60 && out.length < n; day++) {
    for (const hhmm of times) {
      const [h, m] = hhmm.split(":").map(Number);
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, h || 0, m || 0, 0, 0);
      const t = d.getTime();
      if (t < now.getTime() + 30 * 60000) continue;
      if (taken.some((x) => Math.abs(x - t) < GAP_MS)) continue;
      out.push(d);
      taken.push(t);
      if (out.length >= n) break;
    }
  }
  return out;
}

/** Plain-language label for what happened to a scheduled post. */
export function postState(item, st, now = new Date()) {
  if (st && st.rev === (item.rev || 1) && st.state === "uploaded") {
    if (st.scheduled && item.when && new Date(item.when) > now) return { key: "scheduled", label: "Scheduled on YouTube", cls: "ok" };
    return { key: "published", label: "Published", cls: "ok" };
  }
  if (st && st.rev === (item.rev || 1) && st.state === "uploading") return { key: "uploading", label: "Uploading", cls: "live" };
  if (st && st.rev === (item.rev || 1) && st.state === "check") return { key: "check", label: "Check YouTube Studio", cls: "bad", note: st.error };
  if (st && st.rev === (item.rev || 1) && st.state === "failed") return { key: "failed", label: "Failed", cls: "bad", note: st.error };
  return { key: "waiting", label: "Waiting to upload", cls: "live" };
}
