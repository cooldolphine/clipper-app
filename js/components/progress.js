import { STAGES, stageOf, parseProgress, estimate } from "../stages.js";
import { esc } from "../format.js";

/** A bar, the six plain-language steps, an honest estimate, and the technical text folded away. */
export function trackerHtml(status, history, run, info) {
  if (!status && info) return noProgressHtml(info, run);
  const p = parseProgress(status && status.description);
  const idx = stageOf(p.text, p.pct);
  const steps = STAGES.map((s, i) => `<li class="${i < idx ? "done" : i === idx ? "now" : ""}">${esc(s)}</li>`).join("");
  return `<div class="bar" role="progressbar" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p.pct}%"></i></div>
    <div class="meta">${p.pct}% · ${esc(STAGES[idx])}</div>
    <ol class="steps">${steps}</ol>
    <p class="hint">${esc(estimate(history))}</p>
    <details><summary>Technical details</summary><div class="meta">${esc(p.text || "Starting")}${run ? ` · run #${run.run_number}` : ""}</div></details>`;
}

/** No live numbers: say why, and still show that the run is alive. */
export function noProgressHtml(info, run) {
  const job = info.job;
  const doing = job ? `${esc(job.step)}${job.minutes ? " for " + job.minutes + " min" : ""} (step ${Math.min(job.total, job.done + 1)} of ${job.total})` : "Working";
  const fix = info.why === "permission"
    ? "To see the steps here, add the permission <b>Commit statuses: Read</b> to your GitHub key (GitHub → Settings → Developer settings → Fine-grained tokens → your key → Edit)."
    : "Live progress could not be read just now. It will retry.";
  return `<div class="bar indet" role="progressbar" aria-label="Working"><i></i></div>
    <div class="meta">Working: ${doing}</div>
    <p class="hint">Live progress is unavailable. ${fix}</p>
    <details><summary>Technical details</summary><div class="meta">${run ? "run #" + run.run_number : ""}</div></details>`;
}
