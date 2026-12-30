// Builds and validates the run manifest (schema v2). The rules mirror manifest.py in the clipper repo, so the app
// never sends a run the engine would refuse.
export const SCHEMA = 2;
export const PRESETS = ["auto", "fast", "custom"];
export const LENGTH_MODES = ["auto", "short", "standard", "long", "custom"];
export const LANGUAGES = ["auto", "hi", "en"];

export const ENUMS = {
  ai: ["on", "off"], director: ["on", "off"], review: ["on", "off"], quality_gate: ["on", "off"], repair: ["on", "off"],
  model: ["tiny", "base", "small"], caption_model: ["off", "small", "medium", "large-v3"], caption_fix: ["on", "off"],
  caption_script: ["keep", "roman"], english: ["off", "on"], framing: ["auto", "stack", "blur", "face", "center"],
  facecam: ["auto", "tl", "tr", "bl", "br", "none"], punch: ["on", "off"], emoji: ["on", "off"], broll: ["off", "auto"],
  transitions: ["off", "fade", "flash", "slide", "wipe", "zoom", "circle", "mix"], captions: ["karaoke", "classic", "off"],
  hook: ["auto", "off"], audio: ["on", "off"], cut_silence: ["on", "off"], comments: ["on", "off"],
  effects: ["conservative", "energetic", "minimal"], metadata: ["on", "off"], trends: ["on", "off"],
};
export const RANGES = { min_score: [30, 90], height: [720, 1440], candidates: [1, 6], caption_margin: [60, 600], facecam_size: [0.1, 0.5], budget_minutes: [30, 280] };

const urlOk = (u) => typeof u === "string" && /^https?:\/\/\S+$/.test(u);

/** Keep only overrides the engine accepts (unknown names and bad values are dropped). */
export function cleanOverrides(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (ENUMS[k]) { if (ENUMS[k].includes(v)) out[k] = v; }
    else if (RANGES[k]) {
      const n = Number(v), [lo, hi] = RANGES[k];
      if (Number.isFinite(n) && n >= lo && n <= hi && (k !== "height" || [720, 1080, 1440].includes(n))) out[k] = n;
    }
  }
  return out;
}

export function splitList(text) { return String(text || "").split(/[\s,]+/).filter(Boolean); }

/**
 * input: { mode: "links"|"topics"|"improve", urls, topics, channels, videos, preset, clips, language,
 *          length: {mode, seconds}, overrides, improve }
 */
export function buildManifest(input) {
  const m = {
    schema_version: SCHEMA,
    mode: input.mode === "improve" ? "improve" : "create",
    source: input.mode === "topics"
      ? { topics: String(input.topics || "").split(",").map((t) => t.trim()).filter(Boolean), channels: splitList(input.channels), videos: Number(input.videos) || 1 }
      : { urls: splitList(input.urls) },
    profile: PRESETS.includes(input.preset) ? input.preset : "auto",
    output: { clips: Number(input.clips) || 3, language: LANGUAGES.includes(input.language) ? input.language : "auto", length: { mode: (input.length && input.length.mode) || "auto", seconds: Number(input.length && input.length.seconds) || 58 } },
    overrides: input.preset === "custom" ? cleanOverrides(input.overrides) : cleanOverrides({ caption_script: (input.overrides || {}).caption_script, english: (input.overrides || {}).english }),
  };
  if (m.mode === "improve") { m.source = {}; m.improve = input.improve; }
  return m;
}

/** -> { ok, errors[] } */
export function validateManifest(m) {
  const errors = [];
  if (m.schema_version !== SCHEMA) errors.push("schema_version must be " + SCHEMA);
  const src = m.source || {};
  if (m.mode === "create") {
    const urls = src.urls || [];
    if (urls.some((u) => !urlOk(u))) errors.push("every video link must start with http:// or https://");
    if (!urls.length && !(src.topics || []).length && !(src.channels || []).length) errors.push("paste a video link, or enter topics");
    if ((src.channels || []).some((u) => !urlOk(u))) errors.push("every channel link must start with http:// or https://");
    if (src.videos != null && !(Number.isInteger(src.videos) && src.videos >= 1 && src.videos <= 5)) errors.push("videos must be 1 to 5");
  }
  if (m.mode === "improve" && !(m.improve && m.improve.recipe && m.improve.recipe.source)) errors.push("this clip cannot be improved (no recipe was saved with it)");
  if (!PRESETS.includes(m.profile)) errors.push("unknown preset");
  const o = m.output || {};
  if (!(Number.isInteger(o.clips) && o.clips >= 1 && o.clips <= 15)) errors.push("clips must be 1 to 15");
  if (!LANGUAGES.includes(o.language)) errors.push("unknown language");
  const l = o.length || {};
  if (!LENGTH_MODES.includes(l.mode)) errors.push("unknown clip length");
  if (!(l.seconds >= 10 && l.seconds <= 59)) errors.push("clip length must be between 10 and 59 seconds");
  return { ok: errors.length === 0, errors };
}
