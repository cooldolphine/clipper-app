import test from "node:test";
import assert from "node:assert/strict";
import { createApi } from "../js/api.js";

const state = { owner: "me", repo: "auto-clipper", branch: "main", sched: "me/clipper-app", token: "TOKEN" };
const resp = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, opt) => { calls.push({ url, opt, body: opt.body ? JSON.parse(opt.body) : null }); return handler(url, opt, calls.length); };
  f.calls = calls;
  return f;
}

test("a run is sent as urls + preset + the full manifest", async () => {
  const f = fakeFetch(() => resp(204));
  const api = createApi(state, f);
  const m = { schema_version: 2, mode: "create", profile: "fast", source: { urls: ["https://youtu.be/aaaaaaaaaaa"] }, output: { clips: 3, language: "auto", length: { mode: "auto", seconds: 58 } }, overrides: {} };
  await api.dispatch(m);
  const c = f.calls[0];
  assert.match(c.url, /\/repos\/me\/auto-clipper\/actions\/workflows\/clip\.yml\/dispatches$/);
  assert.equal(c.opt.headers.Authorization, "Bearer TOKEN");
  assert.deepEqual(Object.keys(c.body.inputs).sort(), ["manifest", "preset", "urls"]);
  assert.equal(c.body.inputs.preset, "fast");
  assert.deepEqual(JSON.parse(c.body.inputs.manifest), m);
});

test("errors become sentences", async () => {
  for (const [status, text] of [[401, /rejected the key/], [403, /blocked/], [404, /Not found/], [422, /refused/]]) {
    const api = createApi(state, fakeFetch(() => resp(status, { message: "x" })));
    await assert.rejects(() => api.dispatch({ source: {}, profile: "auto" }), text);
  }
  await assert.rejects(() => createApi({ ...state, token: "" }, fakeFetch(() => resp(200))).listRuns(), /Add your GitHub key/);
  await assert.rejects(() => createApi({ ...state, sched: "bad" }, fakeFetch(() => resp(200))).readQueue(), /scheduler repo/);
});

test("the schedule is read in either format and written in the new one", async () => {
  const api0 = createApi(state, fakeFetch(() => resp(200, { sha: "s1", content: createApi(state).b64enc(JSON.stringify([{ id: "a" }])) })));
  assert.deepEqual(await api0.readQueue(), [{ id: "a" }]);
  const f = fakeFetch((url, opt) => opt.method === "PUT" ? resp(200, {}) : resp(200, { sha: "s1", content: api0.b64enc(JSON.stringify([{ id: "a" }])) }));
  const api = createApi(state, f);
  await api.updateQueue((q) => q.concat([{ id: "b" }]));
  const put = f.calls.find((c) => c.opt.method === "PUT");
  assert.equal(put.body.sha, "s1");
  const written = JSON.parse(api.b64dec(put.body.content));
  assert.deepEqual(written, { schema_version: 2, items: [{ id: "a" }, { id: "b" }] });
});

test("a clash while saving is retried, then reported", async () => {
  let puts = 0;
  const api = createApi(state, fakeFetch((url, opt) => {
    if (opt.method === "PUT") { puts++; return puts < 2 ? resp(409, { message: "conflict" }) : resp(200, {}); }
    return resp(200, { sha: "s" + puts, content: createApi(state).b64enc("[]") });
  }));
  await api.updateQueue((q) => q);
  assert.equal(puts, 2);
  const always = createApi(state, fakeFetch((url, opt) => opt.method === "PUT" ? resp(409, { message: "c" }) : resp(200, { sha: "s", content: createApi(state).b64enc("[]") })));
  await assert.rejects(() => always.updateQueue((q) => q), /same moment/);
});

test("missing files fall back; control has safe defaults and is written back", async () => {
  const api = createApi(state, fakeFetch(() => resp(404, {})));
  assert.deepEqual(await api.readQueue(), []);
  assert.deepEqual(await api.readStatus(), {});
  assert.deepEqual((await api.readControl()).data, { paused: false, daily_limit: 0 });
  const f = fakeFetch((url, opt) => opt.method === "PUT" ? resp(200, {}) : resp(404, {}));
  await createApi(state, f).writeControl({ paused: true, daily_limit: "3" });
  const put = f.calls.find((c) => c.opt.method === "PUT");
  assert.deepEqual(JSON.parse(createApi(state).b64dec(put.body.content)), { schema_version: 1, paused: true, daily_limit: 3 });
});

test("progress for a run is found by its own status", async () => {
  const api = createApi(state, fakeFetch(() => resp(200, { statuses: [{ context: "progress-1", description: "10|a" }, { context: "progress-77", description: "42|Transcribing" }] })));
  assert.equal((await api.progressFor({ id: 77, head_sha: "abc" })).description, "42|Transcribing");
  assert.equal(await api.progressFor({ id: 5, head_sha: "abc" }), null);
});
