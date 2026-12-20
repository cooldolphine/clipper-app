import { esc } from "../format.js";
import { estimate } from "../stages.js";

const HINT = {
  auto: "Best quality: full analysis, automatic clip length and layout, a quality check and one automatic repair.",
  fast: "Quick draft: lighter processing at 720p, fewer candidates, no AI review. Good for testing a video.",
  custom: "You choose the details in Advanced settings.",
};
const LANG = [["auto", "Detect from the speech"], ["hi", "Hindi"], ["en", "English"]];

export function html({ state }) {
  const p = state.profile, c = state.create;
  const seg = (id, items, cur) => `<div class="seg" id="${id}">${items.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === cur ? "on" : ""}" aria-pressed="${v === cur}">${l}</button>`).join("")}</div>`;
  const source = c.mode === "links"
    ? `<label for="urls">Video link</label><textarea id="urls" rows="3" placeholder="https://www.youtube.com/watch?v=...">${esc(c.urls)}</textarea>
       <p class="hint">YouTube, Twitch, Kick or a direct video link. One per line. Live streams must have ended.</p>`
    : `<label for="topics">Topics</label><input id="topics" value="${esc(c.topics)}" placeholder="GTA, glitch, funny">
       <label for="channels">Channels (optional)</label><textarea id="channels" rows="2" placeholder="https://www.youtube.com/@channel">${esc(p.channels.join("\n"))}</textarea>
       <p class="hint">Leave channels empty to search all of YouTube. Only use channels you have permission to clip.</p>
       <label for="videos">Videos to look at</label><select id="videos">${[1, 2, 3, 4, 5].map((n) => `<option ${n === c.videos ? "selected" : ""}>${n}</option>`).join("")}</select>`;
  return `<h1>Create clips</h1><p class="lead">Paste a link and press Create. The app chooses the editing settings.</p>
    <section class="panel">${seg("srcmode", [["links", "A video"], ["topics", "Find videos"]], c.mode)}${source}
      <div class="row"><div><label for="language">Output language</label><select id="language">${LANG.map(([v, l]) => `<option value="${v}" ${v === p.language ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div><label for="clips">Clips</label><input id="clips" type="number" min="1" max="15" inputmode="numeric" value="${p.clips}"></div></div>
      <label>How should it edit?</label>${seg("preset", [["auto", "Auto"], ["fast", "Fast"], ["custom", "Custom"]], p.preset)}
      <p class="hint" id="presethint">${HINT[p.preset]}</p>
      ${p.preset === "custom" ? '<button type="button" class="ghost" id="adv">Advanced settings ›</button>' : ""}
      <button type="button" class="primary" id="create">Create clips</button>
      <p class="hint" id="eta">${esc(estimate(state.history))}</p></section>`;
}

export function bind(root, ctx) {
  const { state } = ctx;
  const num = (id, lo, hi, d) => Math.max(lo, Math.min(hi, parseInt(root.querySelector(id).value, 10) || d));
  root.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "urls") state.create.urls = t.value;
    else if (t.id === "topics") state.create.topics = t.value;
    else if (t.id === "channels") state.profile.channels = t.value.split(/[\s,]+/).filter(Boolean);
    else if (t.id === "language") state.profile.language = t.value;
    else if (t.id === "clips") state.profile.clips = num("#clips", 1, 15, 3);
    else if (t.id === "videos") state.create.videos = parseInt(t.value, 10) || 1;
    ctx.save();
  });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.parentElement.id === "srcmode") { state.create.mode = b.dataset.v; ctx.save(); ctx.rerender(); }
    else if (b.parentElement.id === "preset") { state.profile.preset = b.dataset.v; ctx.save(); ctx.rerender(); }
    else if (b.id === "adv") ctx.go("advanced");
    else if (b.id === "create") { b.disabled = true; ctx.actions.startRun().finally(() => { b.disabled = false; }); }
  });
}
