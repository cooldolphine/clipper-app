// Turns the engine's technical progress text into the six steps a person understands.
export const STAGES = ["Downloading video", "Finding strong moments", "Checking context", "Editing clips", "Checking quality", "Ready for review"];

export function stageOf(text, pct) {
  const t = String(text || "").toLowerCase();
  if (/ready/.test(t)) return 5;
  if (/review|repair|quality/.test(t)) return 4;
  if (/editing|cutting|making the clip/.test(t)) return 3;
  if (/download|looking up|checking the video|finding videos|starting/.test(t) && !/moment/.test(t)) return 0;
  if (/transcrib|measuring|extracting|scoring moments|listening/.test(t)) return 1;
  if (/looking at|ai is|preview|director|facecam|moment/.test(t)) return 2;
  const p = Number(pct) || 0;
  return p < 30 ? 0 : p < 66 ? 1 : p < 80 ? 2 : p < 94 ? 3 : p < 99 ? 4 : 5;
}

export function parseProgress(description) {
  const parts = String(description || "").split("|");
  return { pct: Math.max(0, Math.min(100, parseInt(parts[0], 10) || 0)), text: parts.slice(1).join("|") };
}

/** "About 18 min" from earlier runs on this phone (median), or an honest range when there is no history. */
export function estimate(history) {
  const h = (history || []).filter((x) => x > 0).sort((a, b) => a - b);
  if (h.length < 2) return "Usually 15 to 40 minutes";
  const mid = h[Math.floor(h.length / 2)];
  return "Usually about " + mid + " min (based on your last " + h.length + " runs)";
}
