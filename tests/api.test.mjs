import test from "node:test";
import assert from "node:assert/strict";
import { createApi } from "../js/api.js";

const state = { owner: "me", repo: "auto-clipper", branch: "main", sched: "me/clipper-app", token: "TOKEN" };
const resp = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, blob: async () => new Blob(["clip-bytes"]) });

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

test("previews are read through the contents API, which a web page is allowed to call", async () => {
  const f = fakeFetch(() => resp(200, {}));
  const blob = await createApi(state, f).previewBlob("run-4", "a_clip_02_preview.mp4");
  assert.equal(await blob.text(), "clip-bytes");
  assert.match(f.calls[0].url, /\/repos\/me\/auto-clipper\/contents\/run-4\/a_clip_02_preview\.mp4\?ref=previews$/);
  assert.equal(f.calls[0].opt.headers.Accept, "application/vnd.github.raw+json");
  assert.equal(f.calls[0].opt.headers.Authorization, "Bearer TOKEN");
  await assert.rejects(() => createApi(state, fakeFetch(() => resp(404, {}))).previewBlob("run-4", "x.mp4"), /Not found/);
});

test("which previews exist, and whether the repo is public", async () => {
  const ok = createApi(state, fakeFetch(() => resp(200, [{ name: "a_clip_01_preview.mp4" }, { name: "a_clip_02_preview.mp4" }])));
  assert.deepEqual(await ok.previewNames("run-4"), ["a_clip_01_preview.mp4", "a_clip_02_preview.mp4"]);
  assert.deepEqual(await createApi(state, fakeFetch(() => resp(404, {}))).previewNames("run-1"), []);        // an older run: no previews
  await assert.rejects(() => createApi(state, fakeFetch(() => resp(403, { message: "x" }))).previewNames("run-4"), /blocked/);
  assert.equal((await createApi(state, fakeFetch(() => resp(200, { private: true }))).repoInfo()).private, true);
});

test("errors keep their status, and the job fallback needs no extra permission", async () => {
  const api = createApi(state, fakeFetch(() => resp(403, { message: "Resource not accessible by personal access token" })));
  await assert.rejects(() => api.progressFor({ id: 1, head_sha: "x" }), (e) => e.status === 403);
  const jobs = createApi(state, fakeFetch(() => resp(200, { jobs: [{ status: "in_progress", steps: [{ name: "Set up job", status: "completed" }, { name: "Run clipper", status: "in_progress", started_at: new Date(Date.now() - 39 * 60000).toISOString() }, { name: "Save", status: "queued" }] }] })));
  const j = await jobs.jobFor({ id: 1 });
  assert.deepEqual([j.step, j.done, j.total, j.minutes], ["Run clipper", 1, 3, 39]);
});

test("the connection test says when live progress is not allowed", async () => {
  const f = fakeFetch((url) => (/\/commits\//.test(url) ? resp(403, {}) : resp(200, { full_name: "me/auto-clipper" })));
  assert.match(await createApi(state, f).test(), /Live progress is OFF: add the permission 'Commit statuses: Read'/);
  const ok = fakeFetch(() => resp(200, { full_name: "me/auto-clipper" }));
  assert.match(await createApi(state, ok).test(), /Live progress: OK/);
});

test("progress for a run is found by its own status", async () => {
  const api = createApi(state, fakeFetch(() => resp(200, { statuses: [{ context: "progress-1", description: "10|a" }, { context: "progress-77", description: "42|Transcribing" }] })));
  assert.equal((await api.progressFor({ id: 77, head_sha: "abc" })).description, "42|Transcribing");
  assert.equal(await api.progressFor({ id: 5, head_sha: "abc" }), null);
});
