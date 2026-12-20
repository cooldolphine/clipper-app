import { STAGES, stageOf, parseProgress, estimate } from "../stages.js";
import { esc } from "../format.js";

/** A bar, the six plain-language steps, an honest estimate, and the technical text folded away. */
export function trackerHtml(status, history, run) {
  const p = parseProgress(status && status.description);
  const idx = stageOf(p.text, p.pct);
  const steps = STAGES.map((s, i) => `<li class="${i < idx ? "done" : i === idx ? "now" : ""}">${esc(s)}</li>`).join("");
  return `<div class="bar" role="progressbar" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p.pct}%"></i></div>
    <div class="meta">${p.pct}% · ${esc(STAGES[idx])}</div>
    <ol class="steps">${steps}</ol>
    <p class="hint">${esc(estimate(history))}</p>
    <details><summary>Technical details</summary><div class="meta">${esc(p.text || "Starting")}${run ? ` · run #${run.run_number}` : ""}</div></details>`;
}
