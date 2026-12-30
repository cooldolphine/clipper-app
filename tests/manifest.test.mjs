import test from "node:test";
import assert from "node:assert/strict";
import { buildManifest, validateManifest, cleanOverrides } from "../js/manifest.js";

test("a simple link run builds a valid manifest", () => {
  const m = buildManifest({ mode: "links", urls: "https://youtu.be/aaaaaaaaaaa\nhttps://youtu.be/bbbbbbbbbbb", preset: "auto", clips: 3, language: "auto", length: { mode: "auto" } });
  assert.equal(m.schema_version, 2);
  assert.deepEqual(m.source.urls.length, 2);
  assert.equal(m.profile, "auto");
  assert.deepEqual(validateManifest(m), { ok: true, errors: [] });
});

test("topics mode needs topics, channels are optional", () => {
  const m = buildManifest({ mode: "topics", topics: "GTA, glitch ,", channels: "https://www.youtube.com/@x https://www.youtube.com/@y", videos: 2, preset: "auto", clips: 3, language: "hi", length: { mode: "long" } });
  assert.deepEqual(m.source.topics, ["GTA", "glitch"]);
  assert.equal(m.source.channels.length, 2);
  assert.equal(m.source.videos, 2);
  assert.ok(validateManifest(m).ok);
  const empty = buildManifest({ mode: "topics", topics: "", channels: "", preset: "auto", clips: 3, length: {} });
  assert.match(validateManifest(empty).errors.join(), /topics/);
});

test("only the Custom preset sends overrides, and bad ones are dropped", () => {
  const ov = { framing: "blur", min_score: 70, nope: 1, height: 999, emoji: "maybe", caption_script: "roman", english: "on" };
  const auto = buildManifest({ mode: "links", urls: "https://youtu.be/aaaaaaaaaaa", preset: "auto", overrides: ov });
  assert.deepEqual(auto.overrides, { caption_script: "roman", english: "on" });       // language preferences always travel
  const custom = buildManifest({ mode: "links", urls: "https://youtu.be/aaaaaaaaaaa", preset: "custom", overrides: ov });
  assert.deepEqual(custom.overrides, { framing: "blur", min_score: 70, caption_script: "roman", english: "on" });
});

test("the publishing settings are accepted for Custom and match the engine", () => {
  const m = buildManifest({ mode: "links", urls: "https://youtu.be/aaaaaaaaaaa", preset: "custom", overrides: { metadata: "off", trends: "off", effects: "minimal" } });
  assert.deepEqual(m.overrides, { metadata: "off", trends: "off", effects: "minimal" });
  assert.deepEqual(cleanOverrides({ metadata: "maybe" }), {});
});

test("bad input is explained", () => {
  const m = buildManifest({ mode: "links", urls: "not-a-link", preset: "auto", clips: 99, language: "xx", length: { mode: "custom", seconds: 120 } });
  const e = validateManifest(m).errors.join(" | ");
  assert.match(e, /video link/);
  assert.match(e, /clips must be/);
  assert.match(e, /between 10 and 59/);
});

test("an improve run needs the saved recipe", () => {
  const bad = buildManifest({ mode: "improve", improve: { changes: {} }, preset: "auto" });
  assert.match(validateManifest(bad).errors.join(), /recipe/);
  const ok = buildManifest({ mode: "improve", improve: { recipe: { source: "https://youtu.be/aaaaaaaaaaa", start: 1, end: 40 }, changes: { crop: "blur" } }, preset: "auto" });
  assert.ok(validateManifest(ok).ok);
  assert.deepEqual(ok.source, {});
});

test("cleanOverrides checks heights and ranges", () => {
  assert.deepEqual(cleanOverrides({ height: 1080, min_score: 95, facecam_size: 0.3 }), { height: 1080, facecam_size: 0.3 });
});
