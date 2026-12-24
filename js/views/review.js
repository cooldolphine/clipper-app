import { esc, ago } from "../format.js";
import { clipCardHtml, bestTitle } from "../components/clipcard.js";

export const keyOf = (tag, clip) => tag + "/" + clip.file;
const score = (c) => (c.quality ? c.quality.overall : c.virality != null ? c.virality : 0);

export function html({ state, data }) {
  const runs = (data.runs || []).filter((r) => r.status === "completed" && r.conclusion === "success");
  const rv = data.review;
  const picker = `<label for="rrun">Run</label><select id="rrun"><option value="">Choose a run…</option>${runs.map((r) => `<option value="run-${r.run_number}" ${rv && rv.tag === "run-" + r.run_number ? "selected" : ""}>Run ${r.run_number} · ${ago(r.created_at)}</option>`).join("")}</select>`;
  let body = `<p class="hint">Pick a finished run to see its clips, best first.</p>`;
  if (rv && rv.error) body = `<section class="panel"><p>${esc(rv.error)}</p></section>`;
  else if (rv) {
    const all = rv.clips.map((c, i) => ({ c, i, key: keyOf(rv.tag, c) }));
    const shown = all.filter((x) => !state.rejected[x.key]).sort((a, b) => score(b.c) - score(a.c));
    const gone = all.filter((x) => state.rejected[x.key]);
    const approved = shown.filter((x) => state.approved[x.key] && !(state.scheduled || {})[x.key]).length;
    body = (shown.length ? shown.map((x) => clipCardHtml(x.c, x.i, { blob: (data.blobs || {})[x.c.file], mode: data.repoPublic ? "direct" : "private", directUrl: (rv.assets[x.c.file] || {}).url, ghUrl: (rv.assets[x.c.file] || {}).url, fullSize: (rv.assets[x.c.file] || {}).size, hasPreview: !!(x.c.preview && data.previews && data.previews.has(x.c.preview)), note: (data.notes || {})[x.c.file], approved: !!state.approved[x.key], scheduled: !!(state.scheduled || {})[x.key] })).join("") : `<section class="panel"><p>No clips left to review in this run.</p></section>`) +
      (gone.length ? `<details><summary>Rejected (${gone.length})</summary>${gone.map((x) => `<div class="panel top"><div class="name">${esc(bestTitle(x.c))}</div><button class="small" data-act="undo" data-i="${x.i}">Undo</button></div>`).join("")}</details>` : "") +
      (approved ? `<div class="stickybar"><button class="primary" data-act="batch">Schedule ${approved} approved clip${approved > 1 ? "s" : ""}</button></div>` : "");
  }
  return `<h1>Review</h1><p class="lead">Best clips first. Approve what you like, improve or reject the rest.</p><section class="panel">${picker}</section>${body}`;
}

export function bind(root, ctx) {
  root.addEventListener("change", (e) => { if (e.target.id === "rrun" && e.target.value) ctx.actions.openReview(e.target.value); });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const card = b.closest("[data-i]"), i = card ? Number(card.dataset.i) : Number(b.dataset.i);
    const a = b.dataset.act;
    if (a === "approve") ctx.actions.toggleApprove(i);
    else if (a === "reject") ctx.actions.reject(i);
    else if (a === "undo") ctx.actions.undoReject(i);
    else if (a === "improve") ctx.actions.openImprove(i);
    else if (a === "batch") ctx.actions.openBatch();
    else if (a === "play") ctx.actions.playClip(i, card.querySelector(".player"));
  });
}
