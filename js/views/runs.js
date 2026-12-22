import { esc, ago } from "../format.js";
import { trackerHtml } from "../components/progress.js";

const label = (r) => r.status !== "completed"
  ? { t: r.status === "queued" ? "Waiting to start" : "Working", c: "live" }
  : r.conclusion === "success" ? { t: "Ready", c: "ok" } : r.conclusion === "cancelled" ? { t: "Cancelled", c: "bad" } : { t: "Needs attention", c: "bad" };

export function html({ state, data }) {
  const runs = data.runs;
  if (!runs) return `<h1>Runs</h1><p class="lead">Loading…</p>`;
  if (!runs.length) return `<h1>Runs</h1><p class="lead">Nothing yet. Start on the Create tab.</p>`;
  const cards = runs.map((r) => {
    const l = label(r), live = r.status !== "completed";
    const title = (r.display_title || "Clip run").replace(/^Clip:\s*/, "");
    return `<section class="panel" data-run="${r.id}" data-tag="run-${r.run_number}">
      <div class="top"><div class="name">${esc(title.length > 70 ? title.slice(0, 70) + "…" : title)}</div><span class="badge ${l.c}">${l.t}</span></div>
      <div class="meta">Run ${r.run_number} · ${ago(r.created_at)}</div>
      ${live ? trackerHtml(data.progress[r.id], state.history, r, (data.progressInfo || {})[r.id]) : ""}
      <div class="actions">
        ${live ? `<button class="small" data-act="cancel">Cancel run</button><button class="small" data-act="notify">Notify me when ready</button>` : ""}
        ${r.status === "completed" && r.conclusion === "success" ? `<button class="small" data-act="review">Review clips</button>` : ""}
        ${r.status === "completed" && r.conclusion === "failure" ? `<a class="btn small" href="${esc(r.html_url)}" target="_blank" rel="noopener">Open log</a>` : ""}
      </div>
      ${r.status === "completed" && r.conclusion === "failure" ? `<p class="hint">If the log says "Sign in to confirm you're not a bot", refresh the YT_COOKIES secret. Otherwise open the log and read WHY CLIPS WERE NOT MADE.</p>` : ""}
    </section>`;
  }).join("");
  return `<h1>Runs</h1><p class="lead">You can close the app while a run works. It keeps going on GitHub.</p>${cards}`;
}

export function bind(root, ctx) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const sec = b.closest("[data-run]");
    const id = Number(sec.dataset.run), tag = sec.dataset.tag;
    if (b.dataset.act === "cancel") ctx.actions.cancelRun(id);
    if (b.dataset.act === "review") ctx.actions.openReview(tag);
    if (b.dataset.act === "notify") ctx.actions.enableNotify(id);
  });
}
