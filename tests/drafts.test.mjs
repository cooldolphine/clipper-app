import test from "node:test";
import assert from "node:assert/strict";
import { titleSuggestions, packageTitles, draftTags, draftDesc, cleanTitle, tagsLen, sourceLink } from "../js/drafts.js";

const clip = { source_title: "FINALLY PLAYING GTA 6", channel: "BeastBoyShub", source: "https://www.youtube.com/live/abc", start: 627, topics: ["GTA"], game: "GTA 6",
  ai_titles: ["Glitch In GTA 6 Breaks Him", "Wait For The Glitch"], ai_description: "A car glitch makes the streamer lose it.", ai_tags: ["GTA 6", "glitch", "funny moments"] };

test("the AI's titles come first, then templates", () => {
  const t = titleSuggestions(clip);
  assert.equal(t[0], "Glitch In GTA 6 Breaks Him #Shorts");
  assert.equal(t[1], "Wait For The Glitch #Shorts");
  assert.match(t[2], /Finally Playing GTA 6/);
  assert.ok(t.every((x) => x.length <= 100));
});

test("description is about this clip, with the credit and a link to the moment", () => {
  const tags = draftTags(clip);
  const d = draftDesc(clip, "x", tags);
  assert.ok(d.startsWith("A car glitch makes the streamer lose it."));
  assert.match(d, /Watch the full video: https:\/\/www\.youtube\.com\/live\/abc\?t=627s/);
  assert.match(d, /Original video by BeastBoyShub/);
  assert.match(d, /#GTA6/);
  assert.ok(tagsLen(tags) <= 480);
  assert.deepEqual(tags.slice(0, 3), ["GTA 6", "glitch", "funny moments"]);
});

test("the AI's publishing package is used as it is", () => {
  const pkg = { ...clip, publish: { titles: [{ text: "This Glitch Broke Him", why: "curiosity" }, { text: "Why Did The Car Fly?", why: "question" }] }, ai_description: "Hook.\n\nOriginal video by BeastBoyShub\n\n#GTA6 #Shorts", ai_tags: ["gta 6", "glitch"] };
  assert.deepEqual(titleSuggestions(pkg), ["This Glitch Broke Him", "Why Did The Car Fly?"]);     // no " #Shorts" added
  assert.equal(draftDesc(pkg, "x", []), pkg.ai_description);
  assert.deepEqual(draftTags(pkg), ["gta 6", "glitch"]);
  assert.equal(packageTitles(pkg)[0].why, "curiosity");
  assert.deepEqual(packageTitles(clip), []);                                                       // older clips still get the templates
  assert.match(titleSuggestions(clip)[0], /#Shorts$/);
});

test("hindi titles and shouting are cleaned", () => {
  assert.equal(cleanTitle("जीटीए 6 में बग", []), "Gaming Moment");
  assert.equal(cleanTitle("WHAT A WILD MOMENT", []), "What A Wild Moment");
  assert.equal(sourceLink({ source: "https://youtu.be/x", start: 5.9 }), "https://youtu.be/x?t=5s");
});
