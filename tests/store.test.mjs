import test from "node:test";
import assert from "node:assert/strict";
import { migrate, defaults, load, save, protectToken, unlockToken, KEY, OLD_KEY, recordRun } from "../js/store.js";

const memory = () => { const d = {}; return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); }, removeItem: (k) => { delete d[k]; }, d }; };

test("a person who never changed anything lands on Auto", () => {
  const old = { owner: "me", repo: "auto-clipper", branch: "main", sched: "me/clipper-app", token: "T", mode: "links", urls: "https://youtu.be/aaaaaaaaaaa",
    num: 3, length: 40, lengthmode: "ai", language: "hi", framing: "auto", facecam: "auto", captions: "karaoke", hook: "auto", height: "1080", ai: "on",
    director: "on", punch: "on", cutsilence: "on", emoji: "on", broll: "off", transitions: "off", gate: "on", minscore: 60, capacc: "better", audio: "on",
    capscript: "keep", english: "off", comments: "on", channels: "https://www.youtube.com/@a\nhttps://www.youtube.com/@b" };
  const s = migrate(old);
  assert.equal(s.profile.preset, "auto");
  assert.equal(s.owner, "me");
  assert.equal(s.token, "T");
  assert.equal(s.profile.language, "hi");
  assert.deepEqual(s.profile.channels.length, 2);
  assert.deepEqual(s.advanced, {});
  assert.equal(s.create.urls, "https://youtu.be/aaaaaaaaaaa");
});

test("customised old settings become the Custom preset and keep their choices", () => {
  const s = migrate({ owner: "me", framing: "blur", facecam: "tl", broll: "auto", transitions: "mix", gate: "off", minscore: 70, capacc: "standard", cutsilence: "off",
    capscript: "roman", english: "on", length: 58, lengthmode: "target", height: "720", num: 5 });
  assert.equal(s.profile.preset, "custom");
  assert.deepEqual(s.advanced, { framing: "blur", facecam: "tl", broll: "auto", transitions: "mix", quality_gate: "off", review: "off", min_score: 70, caption_model: "off", caption_fix: "off", cut_silence: "off", height: 720 });
  assert.equal(s.profile.captionScript, "roman");
  assert.equal(s.profile.english, "on");
  assert.deepEqual(s.profile.length, { mode: "long", seconds: 58 });
  assert.equal(s.profile.clips, 5);
});

test("an old fixed length that is not 58 becomes a custom length", () => {
  const s = migrate({ length: 40, lengthmode: "target" });
  assert.deepEqual(s.profile.length, { mode: "custom", seconds: 40 });
  assert.equal(s.profile.preset, "custom");
});

test("garbage and new-format input are handled", () => {
  assert.deepEqual(migrate(null), defaults());
  assert.deepEqual(migrate("x"), defaults());
  const fresh = defaults(); fresh.owner = "z";
  assert.equal(migrate(fresh).owner, "z");
  assert.equal(migrate({ ...fresh, version: 2, profile: { clips: 9 } }).profile.language, "auto");     // missing parts are filled
});

test("loading reads the old key once and saving replaces it", () => {
  const st = memory();
  st.setItem(OLD_KEY, JSON.stringify({ owner: "me", framing: "blur" }));
  const s = load(st);
  assert.equal(s.profile.preset, "custom");
  save(st, s);
  assert.equal(st.getItem(OLD_KEY), null);
  assert.equal(JSON.parse(st.getItem(KEY)).owner, "me");
  assert.equal(load(memory()).profile.preset, "auto");
  const bad = memory(); bad.setItem(KEY, "{broken");
  assert.deepEqual(load(bad), defaults());
});

test("with a PIN the key is never saved in plain text", async () => {
  const st = memory();
  const s = defaults(); s.token = "github_pat_SECRET";
  await protectToken(s, "1234");
  save(st, s);
  assert.ok(!st.getItem(KEY).includes("github_pat_SECRET"));
  assert.equal(JSON.parse(st.getItem(KEY)).token, "");
  const back = load(st);
  assert.equal(back.token, "");
  await assert.rejects(() => unlockToken(back, "0000"), /Wrong PIN/);
  await unlockToken(back, "1234");
  assert.equal(back.token, "github_pat_SECRET");
  await assert.rejects(() => protectToken(defaults(), "12"), /at least 4/);
});

test("run history keeps the last eight", () => {
  const s = defaults();
  for (let i = 1; i <= 10; i++) recordRun(s, i);
  assert.deepEqual(s.history, [3, 4, 5, 6, 7, 8, 9, 10]);
});
