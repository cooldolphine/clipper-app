import test from "node:test";
import assert from "node:assert/strict";
import { seal, open } from "../js/crypto.js";

test("round trip, wrong PIN, and no plain text inside", async () => {
  const s = await seal("secret-token", "pin-1234", 1000);
  assert.ok(!JSON.stringify(s).includes("secret-token"));
  assert.equal(await open(s, "pin-1234"), "secret-token");
  await assert.rejects(() => open(s, "pin-9999"), /Wrong PIN/);
  const s2 = await seal("secret-token", "pin-1234", 1000);
  assert.notEqual(s.data, s2.data);                 // a fresh salt and iv every time
});
