import { esc, when, num, ago } from "../format.js";
import { postState } from "../queue.js";

export function html({ state, data }) {
  const q = data.queue, st = data.status || {}, ctl = data.control || { paused: false, daily_limit: 0 };
  const perf = {};
  ((data.perf && data.perf.videos) || []).forEach((v) => { perf[v.video_id] = v; });
  const control = `<section class="panel"><h2>Safety</h2>
    <label class="switch"><input type="checkbox" id="paused" ${ctl.paused ? "checked" : ""}>Pause all uploads</label>
    <p class="hint">While paused, nothing new is uploaded. Clips that are already uploaded and scheduled on YouTube still go public at their time: change those in YouTube Studio.</p>
    <label for="dlimit">Most uploads per day (0 = no limit)</label><input id="dlimit" type="number" min="0" max="50" inputmode="numeric" value="${ctl.daily_limit}">
    <button class="small" data-act="savecontrol" style="margin-top:10px">Save safety settings</button></section>`;
  if (!q) return `<h1>Posts</h1><p class="lead">Loading…</p>`;
  const last = (data.schedRuns || []).find((r) => r.status === "completed");
  const broken = last && last.conclusion !== "success" && last.conclusion !== "cancelled"
    ? `<div class="warnbox"><b>The scheduler failed on its last run</b> (${ago(last.created_at)}). Nothing uploads until that is fixed. <a href="${esc(last.html_url)}" target="_blank" rel="noopener">Open the log</a> and read the red line.</div>` : "";
  const rows = q.slice().sort((a, b) => String(a.when || "").localeCompare(String(b.when || ""))).map((it) => {
    const s = st[it.id], ps = postState(it, s), pv = s && s.video_id ? perf[s.video_id] : null;
    const stats = pv && pv.views != null ? `<div class="meta">${num(pv.views)} views · ${num(pv.likes)} likes${pv.relative != null ? ` · ${pv.relative}x your usual` : ""}${pv.avg_view_pct != null ? ` · ${pv.avg_view_pct}% watched on average` : ""}</div>` : "";
    return `<section class="panel" data-id="${esc(it.id)}">
      <div class="top"><div class="name">${esc(it.title)}</div><span class="badge ${ps.cls}">${ps.label}</span></div>
      <div class="meta">${it.when ? "Publishes " + esc(when(it.when)) : "As soon as it uploads"}</div>${stats}
      ${it.pinned_comment ? `<details><summary>Pinned comment</summary><p>${esc(it.pinned_comment)}</p><button class="small" data-act="copy" data-text="${esc(it.pinned_comment)}">Copy</button></details>` : ""}
      ${ps.note ? `<p class="${ps.key === "check" ? "warnbox" : "bad-text"}">${esc(ps.note)}</p>` : ""}
      <div class="actions">
        ${s && s.url ? `<a class="btn small" href="${esc(s.url)}" target="_blank" rel="noopener">Open on YouTube</a>` : ""}
        ${ps.key === "waiting" ? `<button class="small" data-act="now">Upload now</button>` : ""}
        ${ps.key === "failed" || ps.key === "check" ? `<button class="small" data-act="retry">${ps.key === "check" ? "Retry anyway" : "Retry"}</button>` : ""}
        ${ps.key !== "uploading" ? `<button class="small" data-act="edit">Edit</button>` : ""}
        <button class="small danger" data-act="remove">Remove</button></div></section>`;
  }).join("");
  return `<h1>Posts</h1><p class="lead">Everything you scheduled.</p>${broken}${control}${rows || `<section class="panel"><p>No posts yet. Approve clips on the Review tab to schedule them.</p></section>`}`;
}

export function bind(root, ctx) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const sec = b.closest("[data-id]"), id = sec && sec.dataset.id, a = b.dataset.act;
    if (a === "savecontrol") ctx.actions.saveControl(root.querySelector("#paused").checked, root.querySelector("#dlimit").value);
    else if (a === "now") ctx.actions.uploadNow();
    else if (a === "copy") ctx.actions.copyText(b.dataset.text);
    else if (a === "retry") ctx.actions.retryPost(id);
    else if (a === "edit") ctx.actions.editPost(id);
    else if (a === "remove") ctx.actions.removePost(id);
  });
}
