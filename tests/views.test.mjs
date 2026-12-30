import test from "node:test";
import assert from "node:assert/strict";
import { defaults } from "../js/store.js";
import * as create from "../js/views/create.js";
import * as advanced from "../js/views/advanced.js";
import * as runs from "../js/views/runs.js";
import * as review from "../js/views/review.js";
import * as posts from "../js/views/posts.js";
import * as setup from "../js/views/setup.js";
import { improveSheetHtml, improveChanges, batchSheetHtml, rowFor, postSheetHtml } from "../js/components/sheets.js";
import { trackerHtml } from "../js/components/progress.js";

const fakeRoot = (fields = {}) => {
  const h = {};
  return { addEventListener: (t, f) => { (h[t] = h[t] || []).push(f); }, fire: (t, e) => (h[t] || []).forEach((f) => f(e)), querySelector: (s) => fields[s] || { value: "", checked: false, hidden: false } };
};
const btn = (props) => ({ ...props, closest(sel) { return sel.startsWith("button") || sel === "[data-run]" ? this : null; } });
const ctxFor = (state, extra = {}) => { const log = { saves: 0, rerenders: 0, goes: [], toasts: [], calls: [] }; return { state, data: {}, log, save: () => log.saves++, rerender: () => log.rerenders++, go: (t) => log.goes.push(t), toast: (m) => log.toasts.push(m), actions: new Proxy({}, { get: (_, k) => (...a) => { log.calls.push([k, ...a]); return Promise.resolve(); } }), ...extra }; };

test("Create shows only what a person needs, nothing technical", () => {
  const s = defaults();
  const h = create.html({ state: s });
  assert.match(h, /id="urls"/); assert.match(h, /id="language"/); assert.match(h, /id="clips"/); assert.match(h, /id="create"/);
  for (const technical of ["framing", "facecam", "Whisper", "director", "caption_model", "min_score", "transitions"]) assert.ok(!h.includes(technical), technical);
  assert.ok(!h.includes('id="adv"'));                       // Advanced only appears for Custom
  s.profile.preset = "custom";
  assert.match(create.html({ state: s }), /id="adv"/);
  s.create.mode = "topics";
  const t = create.html({ state: s });
  assert.match(t, /id="topics"/); assert.match(t, /id="channels"/);
});

test("Create saves what is typed and starts the run", () => {
  const s = defaults(), ctx = ctxFor(s), root = fakeRoot({ "#clips": { value: "7" } });
  create.bind(root, ctx);
  root.fire("input", { target: { id: "urls", value: "https://youtu.be/aaaaaaaaaaa" } });
  root.fire("input", { target: { id: "language", value: "hi" } });
  root.fire("input", { target: { id: "clips", value: "7" } });
  assert.equal(s.create.urls, "https://youtu.be/aaaaaaaaaaa"); assert.equal(s.profile.language, "hi"); assert.equal(s.profile.clips, 7);
  root.fire("click", { target: btn({ parentElement: { id: "preset" }, dataset: { v: "fast" } }) });
  assert.equal(s.profile.preset, "fast"); assert.equal(ctx.log.rerenders, 1);
  root.fire("click", { target: btn({ id: "create", parentElement: {}, dataset: {}, set disabled(v) {} }) });
  assert.equal(ctx.log.calls[0][0], "startRun");
});

test("Advanced shows real defaults and stores only real changes", () => {
  const s = defaults(), ctx = ctxFor(s), root = fakeRoot();
  const h = advanced.html({ state: s });
  assert.match(h, /<option value="auto" selected>Automatic \(recommended\)/);
  assert.match(h, /id="o_min_score"[^>]*value="60"/);
  advanced.bind(root, ctx);
  root.fire("change", { target: { dataset: { key: "framing" }, tagName: "SELECT", value: "blur", type: "select-one" } });
  assert.deepEqual(s.advanced, { framing: "blur" });
  root.fire("change", { target: { dataset: { key: "framing" }, tagName: "SELECT", value: "auto", type: "select-one" } });
  assert.deepEqual(s.advanced, {});                         // back to the default: no override kept
  root.fire("change", { target: { dataset: { key: "height" }, tagName: "SELECT", value: "720", type: "select-one" } });
  assert.deepEqual(s.advanced, { height: 720 });
});

test("Runs: a working run shows the steps, a finished one offers review", () => {
  const s = defaults();
  const live = { id: 1, run_number: 5, status: "in_progress", created_at: new Date().toISOString(), display_title: "Clip: from the app" };
  const done = { id: 2, run_number: 4, status: "completed", conclusion: "success", created_at: new Date(Date.now() - 3600e3).toISOString(), display_title: "Clip: https://youtu.be/x" };
  const bad = { id: 3, run_number: 3, status: "completed", conclusion: "failure", created_at: new Date().toISOString(), html_url: "https://github.com/x", display_title: "Clip" };
  const h = runs.html({ state: s, data: { runs: [live, done, bad], progress: { 1: { description: "42|Transcribing 40%" } } } });
  assert.match(h, /Downloading video/); assert.match(h, /Finding strong moments/); assert.match(h, /42%/);
  assert.match(h, /Cancel run/); assert.match(h, /Notify me when ready/); assert.match(h, /Technical details/);
  assert.match(h, /Review clips/); assert.match(h, /Open log/); assert.match(h, /not a bot/);
  assert.match(runs.html({ state: s, data: { runs: [] } }), /Nothing yet/);
});

const clips = [
  { file: "a_clip_01.mp4", length: 40, start: 100, end: 140, source_duration: 3600, source_title: "GTA stream", channel: "C", ai_titles: ["Weak one"], quality: { overall: 62, verdict: "post", why: "Okay", issues: [] }, layout: "blur", recipe: { source: "https://youtu.be/aaaaaaaaaaa" } },
  { file: "a_clip_02.mp4", length: 55, start: 900, end: 955, source_duration: 3600, source_title: "GTA stream", channel: "C", ai_titles: ["Best one"], quality: { overall: 91, verdict: "post", why: "Strong reaction in the first 2 seconds", issues: [] }, layout: "stack" },
  { file: "a_clip_03.mp4", length: 30, start: 2000, end: 2030, source_duration: 3600, source_title: "GTA stream", channel: "C", ai_titles: ["Meh"], quality: { overall: 45, verdict: "drop", below_bar: true, why: "", issues: ["not funny"] } },
];

test("Review ranks best first, hides rejected, counts approved", () => {
  const s = defaults();
  const data = { runs: [{ run_number: 9, status: "completed", conclusion: "success", created_at: new Date().toISOString() }], review: { tag: "run-9", clips, assets: { "a_clip_02.mp4": { id: 7, size: 18874368, url: "https://github.com/me/r/releases/download/run-9/a_clip_02.mp4" } } }, blobs: {}, notes: {}, previews: new Set(), repoPublic: false };
  let h = review.html({ state: s, data });
  assert.ok(h.indexOf("Best one") < h.indexOf("Weak one") && h.indexOf("Weak one") < h.indexOf("Meh"));
  assert.match(h, /Strong reaction in the first 2 seconds/); assert.match(h, /Below your quality bar/);
  // a private repo and no preview on the previews branch: say so, and give the real download link
  assert.match(h, /No quick preview for this clip/);
  assert.match(h, /⬇ Download full quality \(opens GitHub, 18\.0 MB\)/);
  assert.match(h, /href="https:\/\/github\.com\/me\/r\/releases\/download\/run-9\/a_clip_02\.mp4" target="_blank"/);
  assert.ok(!h.includes("<video"));
  // the preview exists: one big Play button
  data.review.clips[1].preview = "a_clip_02_preview.mp4";
  data.previews = new Set(["a_clip_02_preview.mp4"]);
  assert.match(review.html({ state: s, data }), /▶ Play preview/);
  data.notes["a_clip_02.mp4"] = "Could not load the preview: Not found.";
  assert.match(review.html({ state: s, data }), /Could not load the preview: Not found\./);   // errors stay on the card
  delete data.notes["a_clip_02.mp4"];
  data.blobs["a_clip_02.mp4"] = "blob:abc";
  assert.match(review.html({ state: s, data }), /<video controls autoplay playsinline src="blob:abc">/);
  delete data.blobs["a_clip_02.mp4"];
  // a PUBLIC repo: the browser plays and downloads straight from the release link, nothing to fetch
  data.repoPublic = true;
  const pub = review.html({ state: s, data });
  assert.match(pub, /<video controls playsinline preload="metadata" src="https:\/\/github\.com\/me\/r\/releases\/download\/run-9\/a_clip_02\.mp4">/);
  assert.match(pub, /download>⬇ Download full quality \(18\.0 MB\)/);
  data.repoPublic = false;
  s.rejected["run-9/a_clip_03.mp4"] = true; s.approved["run-9/a_clip_02.mp4"] = true;
  h = review.html({ state: s, data });
  assert.ok(!/<article[^>]*data-i="2"/.test(h));              // the rejected card is gone from the list
  assert.match(h, /Rejected \(1\)/); assert.match(h, /Schedule 1 approved clip</); assert.match(h, /Approved ✓/);
  s.scheduled = { "run-9/a_clip_02.mp4": true };
  assert.match(review.html({ state: s, data }), /Scheduled ✓/);
});

test("Review buttons call the right action for the right clip", () => {
  const s = defaults(), ctx = ctxFor(s), root = fakeRoot();
  review.bind(root, ctx);
  const card = { dataset: { i: "1" } };
  const press = (act, extra = {}) => root.fire("click", { target: { closest: (sel) => { if (!sel.startsWith("button")) return null; const b = { dataset: { act, ...extra } }; b.closest = () => (extra.i ? b : card); return b; } } });
  press("approve"); press("improve"); press("reject"); press("batch"); press("undo", { i: "2" });
  assert.deepEqual(ctx.log.calls.map((c) => c.slice(0, 2)), [["toggleApprove", 1], ["openImprove", 1], ["reject", 1], ["openBatch"], ["undoReject", 2]].map((x) => x.slice(0, 2)));
});

test("the batch sheet offers the AI's other titles, warnings and a copyable pinned comment", () => {
  const clip = { file: "x_clip_01.mp4", source_title: "GTA stream", channel: "C", source: "https://youtu.be/abc", start: 10, ai_description: "Hook.", ai_tags: ["gta 6"],
    publish: { concept: "A car flies.", titles: [{ text: "Car Flies Away", why: "plain" }, { text: "Why Did It Fly?", why: "question" }], pinned_comment: "Which glitch is best?", warnings: ["copyrighted music"] } };
  const row = rowFor(clip, "run-9", "me/r", 9, new Date(2026, 11, 5, 18, 0));
  assert.equal(row.title, "Car Flies Away");
  assert.equal(row.alts.length, 2);
  const h = batchSheetHtml([row], [false]);
  assert.match(h, /data-alt="1"[^>]*>Why Did It Fly\?/);
  assert.match(h, /The AI noticed: copyrighted music/);
  assert.match(h, /A car flies\./);
  assert.match(h, /data-act="copy" data-text="Which glitch is best\?"/);
  assert.match(h, /data-f="pinned_comment"/);
  const card = review.html({ state: defaults(), data: { runs: [], review: { tag: "run-9", clips: [{ ...clip, length: 30, start: 1, end: 31, quality: { overall: 80, verdict: "post", issues: [] } }], assets: {} }, blobs: {}, notes: {}, previews: new Set(), repoPublic: false } });
  assert.match(card, /⚠ copyrighted music/);                                         // the warning is on the review card too
});

test("Posts keeps the pinned comment with a copy button", () => {
  const h = posts.html({ state: defaults(), data: { queue: [{ id: "a", title: "One", rev: 1, pinned_comment: "Which one?" }], status: {}, control: {} } });
  assert.match(h, /Pinned comment/); assert.match(h, /data-act="copy" data-text="Which one\?"/);
});

test("the new publishing settings are in Advanced", () => {
  const h = advanced.html({ state: defaults() });
  assert.match(h, /AI writes them from the finished clip/); assert.match(h, /Use what is popular on YouTube today/);
});

test("Posts warns when the scheduler itself is failing", () => {
  const s = defaults();
  const base = { queue: [{ id: "a", title: "One", rev: 1 }], status: {}, control: {} };
  const bad = posts.html({ state: s, data: { ...base, schedRuns: [{ status: "completed", conclusion: "failure", created_at: new Date().toISOString(), html_url: "https://github.com/x/actions/runs/1" }] } });
  assert.match(bad, /The scheduler failed on its last run/); assert.match(bad, /Open the log/);
  const good = posts.html({ state: s, data: { ...base, schedRuns: [{ status: "completed", conclusion: "success", created_at: new Date().toISOString() }] } });
  assert.ok(!/scheduler failed/.test(good));
  const cancelled = posts.html({ state: s, data: { ...base, schedRuns: [{ status: "in_progress" }, { status: "completed", conclusion: "cancelled", created_at: new Date().toISOString() }] } });
  assert.ok(!/scheduler failed/.test(cancelled));
});

test("Posts: states in plain words, safety controls, stats", () => {
  const s = defaults();
  const q = [{ id: "a", title: "One", when: "2099-01-01T10:00:00Z", rev: 1 }, { id: "b", title: "Two", rev: 1 }, { id: "c", title: "Three", rev: 1 }, { id: "d", title: "Four", rev: 1 }];
  const st = { a: { rev: 1, state: "uploaded", scheduled: true, video_id: "V1", url: "https://youtu.be/V1" }, b: { rev: 1, state: "check", error: "Check YouTube Studio first." }, c: { rev: 1, state: "failed", error: "quota" } };
  const h = posts.html({ state: s, data: { queue: q, status: st, perf: { videos: [{ video_id: "V1", views: 1500, likes: 40, relative: 1.8, avg_view_pct: 71.5 }] }, control: { paused: true, daily_limit: 3 } } });
  assert.match(h, /Scheduled on YouTube/); assert.match(h, /1\.5K views/); assert.match(h, /1\.8x your usual/); assert.match(h, /71\.5% watched/);
  assert.match(h, /Check YouTube Studio/); assert.match(h, /Retry anyway/); assert.match(h, /Failed/); assert.match(h, /Upload now/);
  assert.match(h, /id="paused" checked/); assert.match(h, /id="dlimit"[^>]*value="3"/); assert.match(h, /still go public at their time/);
});

test("Setup explains where the key lives, with and without a PIN", () => {
  const s = defaults();
  let h = setup.html({ state: s });
  assert.match(h, /plain text/); assert.match(h, /id="pin"/); assert.match(h, /public/);
  s.tokenSealed = { v: 1 };
  h = setup.html({ state: s });
  assert.match(h, /encrypted/); assert.match(h, /Remove PIN/); assert.ok(!h.includes('id="pin"'));
});

test("Improve sheet collects exactly what was picked", () => {
  const clip = { caption_lines: [{ t0: 0, t1: 2, text: "arre bhai" }, { t0: 2, t1: 4, text: "kya hua" }] };
  const h = improveSheetHtml(clip);
  for (const t of ["Start later", "Whole frame", "Captions are wrong", "Too many effects", "Remove headline", "captext"]) assert.match(h, new RegExp(t));
  const pressed = ["start_later", "crop:blur", "too_slow"];
  const ta = { value: "arre bhai\nkya hua yaar", dataset: { orig: "arre bhai\nkya hua" } };
  const sheet = { querySelectorAll: () => pressed.map((k) => ({ dataset: { key: k } })), querySelector: () => ta };
  const { changes, caption_lines } = improveChanges(sheet, clip);
  assert.deepEqual(changes, { start_later: 1.5, crop: "blur", too_slow: true });
  assert.deepEqual(caption_lines.map((l) => l.text), ["arre bhai", "kya hua yaar"]);
  assert.equal(caption_lines[1].t0, 2);                       // times are kept, only the words change
  ta.value = ta.dataset.orig;
  assert.equal(improveChanges(sheet, clip).caption_lines, null);
});

test("Schedule sheets show slots, conflicts and editable drafts", () => {
  const clip = { file: "x_clip_01.mp4", source_title: "GTA stream", channel: "C", source: "https://youtu.be/abc", start: 10, ai_titles: ["Glitch In GTA 6 Breaks Him"], ai_description: "A glitch.", ai_tags: ["GTA 6"], topics: [] };
  const row = rowFor(clip, "run-9", "me/auto-clipper", 9, new Date(2026, 11, 5, 18, 0));
  assert.equal(row.title, "Glitch In GTA 6 Breaks Him #Shorts"); assert.equal(row.run, 9);
  const h = batchSheetHtml([row], [true]);
  assert.match(h, /datetime-local[^>]*value="2026-12-05T18:00"/); assert.match(h, /within 90 minutes/); assert.match(h, /Schedule all/);
  assert.match(postSheetHtml({ title: "T", tags: ["a"], when: "2026-12-05T18:00:00Z" }), /Save changes/);
});

test("with no live progress the tracker says why and still shows the job is alive", () => {
  const h = runs.html({ state: defaults(), data: { runs: [{ id: 1, run_number: 48, status: "in_progress", created_at: new Date().toISOString(), display_title: "x" }], progress: {},
    progressInfo: { 1: { why: "permission", job: { step: "Run clipper", done: 6, total: 12, minutes: 39 } } } } });
  assert.match(h, /Working: Run clipper for 39 min \(step 7 of 12\)/);
  assert.match(h, /Commit statuses: Read/);
  assert.match(h, /class="bar indet"/);
  assert.ok(!/0% ·/.test(h));                                  // no fake "0%"
});

test("the tracker never shows a percentage outside 0 to 100", () => {
  assert.match(trackerHtml({ description: "250|Clips ready" }, []), /100%/);
  assert.match(trackerHtml(null, [20, 30]), /0% · Downloading video/);
});
