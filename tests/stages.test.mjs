import test from "node:test";
import assert from "node:assert/strict";
import { stageOf, parseProgress, estimate, STAGES } from "../js/stages.js";

test("engine messages map to the six steps", () => {
  const cases = [["Downloading video 40%", 8, 0], ["Downloading the audio", 3, 0], ["Transcribing 40%", 40, 1], ["Measuring loudness", 20, 1],
    ["Looking at the best moments", 50, 2], ["AI is scoring the moments", 52, 2], ["The AI director is watching the moments", 60, 2], ["Looking for the facecam", 55, 2],
    ["Editing clip 2 of 5", 80, 3], ["The AI is reviewing the finished clips", 94, 4], ["Repairing small problems", 97, 4], ["Clips ready", 100, 5]];
  for (const [text, pct, expected] of cases) assert.equal(stageOf(text, pct), expected, text);
  assert.equal(STAGES.length, 6);
});

test("unknown text falls back to the percentage", () => {
  assert.equal(stageOf("???", 10), 0);
  assert.equal(stageOf("???", 70), 2);
  assert.equal(stageOf("???", 99.5), 5);
});

test("progress description is split safely", () => {
  assert.deepEqual(parseProgress("42|Transcribing 40%"), { pct: 42, text: "Transcribing 40%" });
  assert.deepEqual(parseProgress("x|a|b"), { pct: 0, text: "a|b" });
  assert.deepEqual(parseProgress(null), { pct: 0, text: "" });
});

test("estimates are honest", () => {
  assert.match(estimate([]), /15 to 40 minutes/);
  assert.match(estimate([20, 30, 24]), /about 24 min \(based on your last 3 runs\)/);
});
