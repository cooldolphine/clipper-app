// Loads the real main.js against a tiny fake browser and a scripted GitHub, and walks the main journeys:
// open each tab, review a run, approve a clip, schedule it, start a run from the Create screen.
import test from "node:test";
import assert from "node:assert/strict";

const els = {};
const mk = (id) => ({ id, innerHTML: "", textContent: "", hidden: false, dataset: {}, _l: {}, child: null, scrollTop: 0,
  addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); }, fire(t, e) { (this._l[t] || []).forEach((f) => f(e)); },
  replaceChildren(c) { this.child = c; }, querySelector: () => mk("q"), querySelectorAll: () => [], setAttribute() {}, getAttribute: () => null,
  classList: { toggle() {}, add() {} }, focus() {}, set onclick(f) { this._onclick = f; } });
const navButtons = ["create", "runs", "review", "posts", "setup"].map((t) => ({ ...mk("nav-" + t), dataset: { tab: t }, setAttribute() {} }));
const doc = { getElementById: (id) => (els[id] = els[id] || mk(id)), createElement: () => mk("div"), querySelectorAll: () => navButtons, addEventListener() {} };

const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
globalThis.document = doc;
globalThis.window = { scrollTo() {} };
globalThis.confirm = () => true;
globalThis.location = { reload() {} };
globalThis.setInterval = () => 0;
store["clipdesk.v2"] = JSON.stringify({ version: 2, owner: "me", repo: "auto-clipper", branch: "main", sched: "me/clipper-app", token: "TOKEN", lockMinutes: 15,
  profile: { language: "hi", clips: 3, preset: "auto", length: { mode: "auto", seconds: 58 }, captionScript: "keep", english: "off", slotTimes: ["18:00", "21:00"], channels: [], approvedSources: [], approval: "review" },
  create: { mode: "links", urls: "https://youtu.be/aaaaaaaaaaa", topics: "", videos: 1 }, advanced: {}, history: [20, 30, 25], rejected: {}, approved: {} });

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
const clips = [
  { file: "a_clip_01.mp4", length: 40, start: 100, end: 140, source_duration: 3600, source: "https://youtu.be/aaaaaaaaaaa", source_title: "GTA stream", channel: "C", ai_titles: ["Weak one"], quality: { overall: 62, verdict: "post", why: "Okay", issues: [] }, recipe: { source: "https://youtu.be/aaaaaaaaaaa", start: 100, end: 140 } },
  { file: "a_clip_02.mp4", length: 55, start: 900, end: 955, source_duration: 3600, source: "https://youtu.be/aaaaaaaaaaa", source_title: "GTA stream", channel: "C", ai_titles: ["Best one"], publish: { source: "ai", concept: "A funny thing happens.", titles: [{ text: "Best one", why: "plain" }, { text: "Why Did It Happen?", why: "question" }], pinned_comment: "Which part was best?", warnings: ["strong language"] }, ai_description: "Hook line.\n\nOriginal video by C\n\n#GTA6 #Shorts", ai_tags: ["gta 6", "funny"], quality: { overall: 91, verdict: "post", why: "Strong reaction in the first 2 seconds", issues: [] }, preview: "a_clip_02_preview.mp4", caption_lines: [{ t0: 0, t1: 2, text: "arre bhai" }], recipe: { source: "https://youtu.be/aaaaaaaaaaa", start: 900, end: 955 } },
];
const calls = [];
const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
globalThis.fetch = async (url, opt = {}) => {
  const body = opt.body ? JSON.parse(opt.body) : null;
  calls.push({ url, method: opt.method || "GET", body });
  if (/workflows\/clip\.yml\/runs/.test(url)) return json(200, { workflow_runs: [
    { id: 11, run_number: 5, status: "in_progress", created_at: new Date().toISOString(), updated_at: new Date().toISOString(), display_title: "Clip: from the app", head_sha: "abc" },
    { id: 12, run_number: 4, status: "completed", conclusion: "success", created_at: new Date(Date.now() - 36e5).toISOString(), updated_at: new Date().toISOString(), display_title: "Clip: https://youtu.be/aaaaaaaaaaa", head_sha: "def" }] });
  if (/\/commits\/abc\/status/.test(url)) return json(200, { statuses: [{ context: "progress-11", description: "45|Transcribing 40%" }] });
  if (/\/releases\/tags\/run-4/.test(url)) return json(200, { body: JSON.stringify(clips), assets: clips.map((c, i) => ({ id: 100 + i, size: 10, name: c.file, browser_download_url: "https://github.com/me/auto-clipper/releases/download/run-4/" + c.file })) });
  if (/\/contents\/run-4\?ref=previews$/.test(url)) return json(200, [{ name: "a_clip_02_preview.mp4" }]);
  if (/\/contents\/run-4\/a_clip_02_preview\.mp4\?ref=previews$/.test(url)) return { status: 200, ok: true, json: async () => ({}), blob: async () => new Blob(["clip-bytes"]) };
  if (/\/repos\/me\/auto-clipper$/.test(url)) return json(200, { private: true, full_name: "me/auto-clipper" });
  if (/workflows\/publish\.yml\/runs/.test(url)) return json(200, { workflow_runs: [{ status: "completed", conclusion: "failure", created_at: new Date().toISOString(), html_url: "https://github.com/me/clipper-app/actions/runs/288" }] });
  if (/\/dispatches/.test(url)) return json(204, null);
  if (opt.method === "PUT") return json(200, {});
  if (/\/contents\//.test(url)) return json(404, {});
  return json(404, {});
};
const flush = () => new Promise((r) => setTimeout(r, 15));
const view = () => els.view.child.innerHTML;
const press = (root, props) => root.fire("click", { target: { closest(sel) { return sel.startsWith("button") ? this : null; }, ...props } });
// a button inside a card: the button's own closest() finds the card
const pressIn = (root, act, parent) => root.fire("click", { target: { closest: (sel) => (sel.startsWith("button") ? { dataset: { act }, closest: () => parent } : null) } });

await import("../js/main.js");

test("it opens on Create (a key is saved) and every tab renders", async () => {
  await flush();
  assert.match(view(), /Create clips/);
  for (const [tab, text] of [["runs", /Run 5/], ["review", /Choose a run/], ["posts", /Safety/], ["setup", /Connection/], ["create", /Create clips/]]) {
    navButtons.find((b) => b.dataset.tab === tab).fire("click", {});
    await flush();
    assert.match(view(), text, tab);
  }
});

test("Runs shows the working run with its steps and the finished one", async () => {
  navButtons[1].fire("click", {}); await flush();
  assert.match(view(), /Transcribing|Finding strong moments/); assert.match(view(), /Review clips/); assert.match(view(), /Usually about 25 min/);
});

test("Reviewing a run ranks the clips, approving and scheduling writes the queue", async () => {
  navButtons[1].fire("click", {}); await flush();
  const runsRoot = els.view.child;
  pressIn(runsRoot, "review", { dataset: { run: "12", tag: "run-4" } });
  await flush();
  let h = view();
  assert.ok(h.indexOf("Best one") > 0 && h.indexOf("Best one") < h.indexOf("Weak one"));
  const rroot = els.view.child;
  const card = { dataset: { i: "1" } };
  pressIn(rroot, "approve", card);
  await flush();
  assert.match(view(), /Schedule 1 approved clip/);
  pressIn(els.view.child, "batch", null);
  await flush();
  assert.match(els.sheet.innerHTML, /Schedule 1 clip/);
  assert.match(els.sheet.innerHTML, /value="Best one"/);                          // the AI's own title: no suffix added
  assert.match(els.sheet.innerHTML, /Why Did It Happen\?/);                       // the other ideas are offered
  assert.match(els.sheet.innerHTML, /The AI noticed: strong language/);
  assert.match(els.sheet.innerHTML, /Which part was best\?/);
  // save from the sheet
  const fields = { title: { value: "Best one" }, when: { value: "2026-12-05T18:00" }, description: { value: "d" }, tags: { value: "GTA 6, funny" }, pinned_comment: { value: "Which part was best?" } };
  const count = { textContent: "" };
  const sec = { dataset: { i: "0" }, querySelector: (sel) => (sel === "[data-count]" ? count : fields[/data-f="(\w+)"/.exec(sel)[1]]) };
  const altBtn = { dataset: { alt: "1" }, closest: () => sec };
  els.sheet.fire("click", { target: { closest: (sel) => (sel === ".altbtn" ? altBtn : null) } });     // tap the second idea
  assert.equal(fields.title.value, "Why Did It Happen?");
  assert.equal(count.textContent, "18/100");
  els.sheet.querySelectorAll = (sel) => (sel.startsWith("section[data-i]") ? [sec] : []);
  els.sheet.fire("click", { target: { closest: (sel) => (sel.includes("save") ? {} : null) } });
  await flush(); await flush();
  const put = calls.find((c) => c.method === "PUT" && /queue\.json/.test(c.url));
  assert.ok(put, "queue.json was written");
  const written = JSON.parse(Buffer.from(put.body.content, "base64").toString());
  assert.equal(written.schema_version, 2);
  const it = written.items[0];
  assert.deepEqual([it.platform, it.repo, it.run, it.file, it.title, it.rev], ["youtube", "me/auto-clipper", 4, "a_clip_02.mp4", "Why Did It Happen?", 1]);
  assert.equal(it.pinned_comment, "Which part was best?");
  assert.deepEqual(it.tags, ["GTA 6", "funny"]);
  assert.equal(it.when, new Date("2026-12-05T18:00").toISOString());
  assert.ok(calls.some((c) => /workflows\/publish\.yml\/dispatches/.test(c.url)));    // the scheduler was kicked
  assert.match(view(), /Scheduled ✓/);
});

test("a private repo's clip plays from its small preview on the previews branch", async () => {
  navButtons[2].fire("click", {}); await flush();
  const root = els.view.child;
  assert.match(view(), /▶ Play preview/);                                 // only the clip that has a preview offers Play
  assert.match(view(), /No quick preview for this clip/);                 // the other one says so
  assert.match(view(), /⬇ Download full quality \(opens GitHub/);
  const player = { innerHTML: "" };
  const card = { dataset: { i: "1" }, querySelector: () => player };
  pressIn(root, "play", card);
  await flush(); await flush();
  assert.ok(calls.some((c) => /\/contents\/run-4\/a_clip_02_preview\.mp4\?ref=previews$/.test(c.url)), "the preview was fetched through the contents API");
  assert.ok(!calls.some((c) => /\/releases\/assets\//.test(c.url)), "the release file is never fetched from the page");
  assert.match(player.innerHTML, /<video controls autoplay playsinline src="blob:/);
});

test("a failed preview download says why on the card and offers the GitHub link", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => (/\/contents\/run-4\/a_clip_02_preview/.test(url) ? json(403, { message: "blocked" }) : realFetch(url, opt));
  navButtons[2].fire("click", {}); await flush();
  const player = { innerHTML: "" };
  pressIn(els.view.child, "play", { dataset: { i: "1" }, querySelector: () => player });
  await flush(); await flush();
  globalThis.fetch = realFetch;
  assert.match(view(), /Could not load the preview: GitHub blocked this/);
  assert.match(view(), /Download full quality \(opens GitHub/);
});

test("the Posts tab tells you the scheduler is broken", async () => {
  navButtons[3].fire("click", {}); await flush(); await flush();
  assert.match(view(), /The scheduler failed on its last run/);
});

test("Create starts a run with a valid manifest", async () => {
  navButtons[0].fire("click", {}); await flush();
  press(els.view.child, { id: "create", parentElement: {}, dataset: {}, set disabled(v) {} });
  await flush();
  const d = calls.find((c) => /workflows\/clip\.yml\/dispatches/.test(c.url));
  assert.ok(d);
  const m = JSON.parse(d.body.inputs.manifest);
  assert.deepEqual([m.schema_version, m.mode, m.profile, m.output.language, m.output.clips], [2, "create", "auto", "hi", 3]);
  assert.deepEqual(m.source.urls, ["https://youtu.be/aaaaaaaaaaa"]);
  assert.equal(d.body.inputs.urls, "https://youtu.be/aaaaaaaaaaa");
  assert.match(els.toast.textContent, /Started/);
});

test("an invalid input is explained instead of sent", async () => {
  navButtons[0].fire("click", {}); await flush();
  const before = calls.filter((c) => /clip\.yml\/dispatches/.test(c.url)).length;
  const root = els.view.child;
  root.fire("input", { target: { id: "urls", value: "not a link" } });
  press(root, { id: "create", parentElement: {}, dataset: {}, set disabled(v) {} });
  await flush();
  assert.equal(calls.filter((c) => /clip\.yml\/dispatches/.test(c.url)).length, before);
  assert.match(els.toast.textContent, /video link/i);
});
