// The app's saved settings (in this browser only), the migration from the old format, and PIN-protected key storage.
import { seal, open } from "./crypto.js";
import { splitList } from "./manifest.js";

export const KEY = "clipdesk.v2", OLD_KEY = "clipdesk.v1", VERSION = 2;

export const defaults = () => ({
  version: VERSION, owner: "", repo: "auto-clipper", branch: "main", sched: "", token: "", tokenSealed: null, lockMinutes: 15,
  profile: { language: "auto", clips: 3, preset: "auto", length: { mode: "auto", seconds: 58 }, captionScript: "keep", english: "off",
             slotTimes: ["18:00", "21:00"], channels: [], approvedSources: [], approval: "review" },
  create: { mode: "links", urls: "", topics: "", videos: 1 },
  advanced: {},
  history: [],
  rejected: {},
  approved: {},
});

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** Old (v1) saved settings -> the new shape. Anything the person had customised becomes the Custom preset. */
export function migrate(old) {
  if (!old || typeof old !== "object") return defaults();
  if (old.version >= VERSION) return { ...defaults(), ...old, profile: { ...defaults().profile, ...(old.profile || {}) }, create: { ...defaults().create, ...(old.create || {}) } };
  const s = defaults();
  for (const k of ["owner", "repo", "branch", "sched", "token"]) if (old[k]) s[k] = old[k];
  const adv = {};
  if (old.framing && old.framing !== "auto") adv.framing = old.framing;
  if (old.facecam && old.facecam !== "auto") adv.facecam = old.facecam;
  if (old.captions && old.captions !== "karaoke") adv.captions = old.captions;
  if (old.hook && old.hook !== "auto") adv.hook = old.hook;
  if ([720, 1440].includes(Number(old.height))) adv.height = Number(old.height);
  for (const [from, to] of [["ai", "ai"], ["director", "director"], ["punch", "punch"], ["cutsilence", "cut_silence"], ["audio", "audio"], ["comments", "comments"]]) {
    if (old[from] === "off") adv[to] = "off";
  }
  if (old.broll === "auto") adv.broll = "auto";
  if (old.transitions && old.transitions !== "off") adv.transitions = old.transitions;
  if (old.gate === "off") { adv.quality_gate = "off"; adv.review = "off"; }
  if (old.minscore && Number(old.minscore) !== 60) adv.min_score = clamp(Number(old.minscore), 30, 90);
  if (old.capacc === "standard") { adv.caption_model = "off"; adv.caption_fix = "off"; }
  s.advanced = adv;
  s.profile.language = ["auto", "hi", "en"].includes(old.language) ? old.language : "auto";
  s.profile.clips = clamp(parseInt(old.num, 10) || 3, 1, 15);
  s.profile.captionScript = old.capscript === "roman" ? "roman" : "keep";
  s.profile.english = old.english === "on" ? "on" : "off";
  s.profile.channels = splitList(old.channels);
  let customLength = false;
  if (old.lengthmode === "ai") s.profile.length = { mode: "auto", seconds: 58 };
  else if (old.length) {
    const n = clamp(parseInt(old.length, 10) || 58, 10, 59);
    s.profile.length = n >= 56 ? { mode: "long", seconds: 58 } : { mode: "custom", seconds: n };
    customLength = true;
  }
  s.create.mode = old.mode === "topics" ? "topics" : "links";
  s.create.urls = old.urls || "";
  s.create.topics = old.topics || "";
  s.create.videos = clamp(parseInt(old.videos, 10) || 1, 1, 5);
  s.profile.preset = Object.keys(adv).length || customLength ? "custom" : "auto";
  return s;
}

export function load(storage) {
  try {
    const raw = storage.getItem(KEY) || storage.getItem(OLD_KEY);
    return migrate(raw ? JSON.parse(raw) : null);
  } catch (e) {
    return defaults();
  }
}

/** Saves the settings. When the key is PIN-protected, the plain key is never written. */
export function save(storage, state) {
  try {
    const out = { ...state };
    if (state.tokenSealed) out.token = "";
    storage.setItem(KEY, JSON.stringify(out));
    if (storage.getItem(OLD_KEY)) storage.removeItem(OLD_KEY);
  } catch (e) { /* storage full or blocked: keep working in memory */ }
}

export async function protectToken(state, pin) {
  if (!pin || pin.length < 4) throw new Error("Use a PIN of at least 4 characters");
  state.tokenSealed = await seal(state.token, pin);
  return state;
}

export async function unlockToken(state, pin) {
  state.token = await open(state.tokenSealed, pin);
  return state;
}

export function removePin(state) {
  state.tokenSealed = null;
  return state;
}

export function wipe(storage) {
  storage.removeItem(KEY);
  storage.removeItem(OLD_KEY);
}

export function recordRun(state, minutes) {
  state.history = [...state.history, minutes].slice(-8);
}
