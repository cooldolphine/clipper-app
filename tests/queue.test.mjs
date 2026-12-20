import test from "node:test";
import assert from "node:assert/strict";
import { migrateQueue, migrateStatus, wrapQueue, findConflicts, suggestSlots, postState } from "../js/queue.js";

const item = (id, when) => ({ id, when, rev: 1 });

test("both file formats are read", () => {
  assert.equal(migrateQueue([item("a"), "junk", {}]).length, 1);
  assert.equal(migrateQueue({ schema_version: 2, items: [item("a"), item("b")] }).length, 2);
  assert.deepEqual(migrateQueue(null), []);
  assert.deepEqual(migrateStatus({ a: { state: "uploaded" }, schema_version: 2 }), { a: { state: "uploaded" } });
  assert.deepEqual(migrateStatus({ schema_version: 2, items: { a: { state: "failed" } } }), { a: { state: "failed" } });
  assert.deepEqual(wrapQueue([1]), { schema_version: 2, items: [1] });
});

test("slots skip the past and clashes, in order", () => {
  const now = new Date(2026, 11, 3, 17, 50);                         // 17:50 on a Thursday
  const busy = [item("x", new Date(2026, 11, 3, 18, 0).toISOString())];
  const slots = suggestSlots(["18:00", "21:00"], busy, 3, now);
  assert.equal(slots.length, 3);
  assert.deepEqual(slots.map((d) => [d.getDate(), d.getHours()]), [[3, 21], [4, 18], [4, 21]]);   // 18:00 today is taken
  assert.ok(slots.every((d) => d.getTime() > now.getTime() + 30 * 60000));
});

test("slots never clash with each other or with existing posts", () => {
  const now = new Date(2026, 11, 3, 8, 0);
  const slots = suggestSlots(["09:00", "09:30"], [], 4, now);       // two times only 30 minutes apart
  for (let i = 1; i < slots.length; i++) assert.ok(slots[i] - slots[i - 1] >= 90 * 60000 || slots[i].getDate() !== slots[i - 1].getDate());
});

test("conflict warning", () => {
  const q = [item("a", "2026-12-03T18:00:00.000Z"), item("b", "2026-12-03T22:00:00.000Z")];
  assert.deepEqual(findConflicts("2026-12-03T19:00:00.000Z", q).map((x) => x.id), ["a"]);
  assert.deepEqual(findConflicts("2026-12-03T18:30:00.000Z", q, "a").map((x) => x.id), []);
});

test("post state in plain words", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const it = { id: "a", rev: 1, when: "2026-12-04T12:00:00Z" };
  assert.equal(postState(it, undefined, now).key, "waiting");
  assert.equal(postState(it, { rev: 1, state: "uploaded", scheduled: true }, now).key, "scheduled");
  assert.equal(postState({ ...it, when: "2026-12-01T12:00:00Z" }, { rev: 1, state: "uploaded", scheduled: true }, now).key, "published");
  assert.equal(postState(it, { rev: 1, state: "uploading" }, now).key, "uploading");
  assert.equal(postState(it, { rev: 1, state: "check", error: "look" }, now).note, "look");
  assert.equal(postState(it, { rev: 1, state: "failed", error: "x" }, now).key, "failed");
  assert.equal(postState({ ...it, rev: 2 }, { rev: 1, state: "failed" }, now).key, "waiting");     // edited since: starts fresh
});
