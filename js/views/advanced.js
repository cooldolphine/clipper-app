import { esc } from "../format.js";
import { BASE_DEFAULTS } from "../presets.js";

const opts = (pairs) => pairs;
export const GROUPS = [
  { title: "Layout", fields: [
    { key: "framing", label: "Vertical layout", options: opts([["auto", "Automatic (recommended)"], ["stack", "Face on top, gameplay below"], ["blur", "Whole frame on blurred background"], ["face", "Follow the face"], ["center", "Center crop"]]) },
    { key: "facecam", label: "Facecam position", options: opts([["auto", "Find it automatically"], ["tl", "Top left"], ["tr", "Top right"], ["bl", "Bottom left"], ["br", "Bottom right"], ["none", "There is no facecam"]]) } ] },
  { title: "Editing style", fields: [
    { key: "effects", label: "How many effects", options: opts([["conservative", "Balanced"], ["energetic", "Energetic"], ["minimal", "Minimal"]]) },
    { key: "punch", label: "Zoom and slow motion", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "emoji", label: "Emoji pop-ups and highlights", options: opts([["off", "Off"], ["on", "On"]]) },
    { key: "broll", label: "Stock B-roll", options: opts([["off", "Off"], ["auto", "Auto"]]) },
    { key: "transitions", label: "Transitions", options: opts([["off", "Off"], ["fade", "Fade"], ["flash", "Flash"], ["slide", "Slide"], ["wipe", "Wipe"], ["zoom", "Zoom"], ["circle", "Circle"], ["mix", "Mix"]]) } ] },
  { title: "Captions", fields: [
    { key: "captions", label: "Captions", options: opts([["karaoke", "Word by word"], ["classic", "Classic lines"], ["off", "None"]]) },
    { key: "hook", label: "Headline at the start", options: opts([["auto", "Automatic"], ["off", "Off"]]) },
    { key: "caption_model", label: "Caption accuracy", options: opts([["medium", "Better (slower)"], ["off", "Standard"], ["large-v3", "Best (very slow)"]]) } ] },
  { title: "Quality", fields: [
    { key: "review", label: "AI watches each finished clip", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "quality_gate", label: "Drop clips below the bar", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "repair", label: "One automatic repair", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "min_score", label: "Lowest quality to keep (30 to 90)", number: [30, 90] } ] },
  { title: "Titles, description and tags", fields: [
    { key: "metadata", label: "AI writes them from the finished clip", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "trends", label: "Use what is popular on YouTube today", options: opts([["on", "On"], ["off", "Off"]]) } ] },
  { title: "Sound and source", fields: [
    { key: "audio", label: "Clean audio", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "cut_silence", label: "Cut out silence", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "comments", label: "Use viewer comments", options: opts([["on", "On"], ["off", "Off"]]) },
    { key: "height", label: "Source quality", options: opts([[720, "720p"], [1080, "1080p"], [1440, "1440p"]]) },
    { key: "candidates", label: "How hard to look (1 to 6)", number: [1, 6] } ] },
];

export function html({ state }) {
  const p = state.profile, a = state.advanced;
  const cur = (k) => (a[k] !== undefined ? a[k] : BASE_DEFAULTS[k]);
  const field = (f) => f.number
    ? `<label for="o_${f.key}">${f.label}</label><input id="o_${f.key}" data-key="${f.key}" type="number" min="${f.number[0]}" max="${f.number[1]}" inputmode="numeric" value="${cur(f.key)}">`
    : `<label for="o_${f.key}">${f.label}</label><select id="o_${f.key}" data-key="${f.key}">${f.options.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur(f.key)) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  const len = p.length;
  return `<button class="small" data-act="back">‹ Back</button><h1>Advanced settings</h1>
    <p class="lead">These apply when the preset is <b>Custom</b>. Auto and Fast ignore them.</p>
    <section class="panel"><h2>Clip length</h2>
      <label for="lenmode">Length</label><select id="lenmode">${[["auto", "Automatic (18 to 45 s)"], ["short", "Short (about 25 s)"], ["standard", "Standard (about 40 s)"], ["long", "Long (up to 58 s)"], ["custom", "My own seconds"]].map(([v, l]) => `<option value="${v}" ${v === len.mode ? "selected" : ""}>${l}</option>`).join("")}</select>
      <div ${len.mode === "custom" ? "" : "hidden"} id="lensec"><label for="lensecs">Seconds (10 to 59)</label><input id="lensecs" type="number" min="10" max="59" inputmode="numeric" value="${len.seconds}"></div></section>
    <section class="panel"><h2>Languages</h2>
      <label for="capscript">Hindi captions in</label><select id="capscript"><option value="keep" ${p.captionScript === "keep" ? "selected" : ""}>Original script</option><option value="roman" ${p.captionScript === "roman" ? "selected" : ""}>Roman letters (Hinglish)</option></select>
      <label for="english">English subtitles</label><select id="english"><option value="off" ${p.english === "off" ? "selected" : ""}>Off</option><option value="on" ${p.english === "on" ? "selected" : ""}>On screen</option></select></section>
    ${GROUPS.map((g) => `<section class="panel"><h2>${g.title}</h2>${g.fields.map(field).join("")}</section>`).join("")}
    <button class="ghost" data-act="reset">Reset to the Auto defaults</button>`;
}

export function bind(root, ctx) {
  const { state } = ctx;
  root.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.key) {
      const v = t.type === "number" ? Number(t.value) : (t.tagName === "SELECT" && /^\d+$/.test(t.value) ? Number(t.value) : t.value);
      if (String(v) === String(BASE_DEFAULTS[t.dataset.key])) delete state.advanced[t.dataset.key]; else state.advanced[t.dataset.key] = v;
    } else if (t.id === "lenmode") { state.profile.length.mode = t.value; root.querySelector("#lensec").hidden = t.value !== "custom"; }
    else if (t.id === "lensecs") state.profile.length.seconds = Math.max(10, Math.min(59, parseInt(t.value, 10) || 58));
    else if (t.id === "capscript") state.profile.captionScript = t.value;
    else if (t.id === "english") state.profile.english = t.value;
    ctx.save();
  });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    if (b.dataset.act === "back") ctx.go("create");
    if (b.dataset.act === "reset") { state.advanced = {}; state.profile.length = { mode: "auto", seconds: 58 }; ctx.save(); ctx.rerender(); ctx.toast("Back to the Auto defaults."); }
  });
}
export { esc };
