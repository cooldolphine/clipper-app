import test from "node:test";
import assert from "node:assert/strict";
import { esc, ago, mmss, num, median, minutesBetween, duration } from "../js/format.js";

test("helpers", () => {
  assert.equal(esc('<b a="1">&\'</b>'), "&lt;b a=&quot;1&quot;&gt;&amp;&#39;&lt;/b&gt;");
  assert.equal(mmss(65), "1:05"); assert.equal(mmss(3723), "1:02:03");
  assert.equal(num(1234), "1.2K"); assert.equal(num(2500000), "2.5M"); assert.equal(num(null), "0");
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([1, 2, 3, 4]), 2.5); assert.equal(median([]), null);
  const now = Date.parse("2026-12-03T12:00:00Z");
  assert.equal(ago("2026-12-03T11:30:00Z", now), "30 min ago");
  assert.equal(minutesBetween("2026-12-03T11:00:00Z", "2026-12-03T11:42:00Z"), 42);
  assert.equal(duration(125), "2 h 5 min");
});
