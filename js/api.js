// Everything that talks to GitHub. One small client; every error becomes a sentence a person can act on.
import { migrateQueue, migrateStatus, wrapQueue } from "./queue.js";

export class AppError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export function createApi(state, fetchImpl = (...a) => fetch(...a)) {
  const repoPath = () => "/repos/" + encodeURIComponent(state.owner) + "/" + encodeURIComponent(state.repo);
  const schedPath = () => {
    if (!/^[\w.-]+\/[\w.-]+$/.test(state.sched || "")) throw new AppError("Set the scheduler repo in Setup (like username/clipper-app).");
    return "/repos/" + state.sched;
  };

  async function api(path, opt = {}) {
    if (!state.token) throw new AppError("Add your GitHub key in Setup first (or unlock the app).");
    const headers = { Accept: opt.accept || "application/vnd.github+json", Authorization: "Bearer " + state.token, "X-GitHub-Api-Version": "2022-11-28" };
    if (opt.body) headers["Content-Type"] = "application/json";
    return fetchImpl("https://api.github.com" + path, { method: opt.method || "GET", headers, cache: "no-store", body: opt.body ? JSON.stringify(opt.body) : undefined });
  }

  async function fail(r) {
    let m = "";
    try { m = (await r.json()).message; } catch (e) { /* no body */ }
    if (r.status === 401) return new AppError("GitHub rejected the key. Make a new one and save it in Setup.", 401);
    if (r.status === 403) return new AppError("GitHub blocked this: " + (m || "the key may lack permission, or you hit a rate limit."), 403);
    if (r.status === 404) return new AppError("Not found. Check the repo names in Setup and that the key can open them.", 404);
    if (r.status === 422) return new AppError("GitHub refused the request: " + (m || "check the inputs."), 422);
    return new AppError(m || "GitHub error " + r.status, r.status);
  }

  async function getJSON(path) {
    const r = await api(path);
    if (!r.ok) throw await fail(r);
    return r.json();
  }

  const b64enc = (str) => { const bytes = new TextEncoder().encode(str); let bin = ""; bytes.forEach((b) => { bin += String.fromCharCode(b); }); return btoa(bin); };
  const b64dec = (b64) => { const bin = atob(String(b64).replace(/\s/g, "")); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); };

  async function readFile(name, fallback) {
    const r = await api(schedPath() + "/contents/" + name + "?ref=" + encodeURIComponent(state.branch || "main"));
    if (r.status === 404) return { data: fallback, sha: null };
    if (!r.ok) throw await fail(r);
    const j = await r.json();
    let data = fallback;
    try { data = JSON.parse(b64dec(j.content)); } catch (e) { /* unreadable: use the fallback */ }
    return { data, sha: j.sha };
  }

  const writeFile = (name, data, sha, msg) => {
    const body = { message: msg, content: b64enc(JSON.stringify(data, null, 1)), branch: state.branch || "main" };
    if (sha) body.sha = sha;
    return api(schedPath() + "/contents/" + name, { method: "PUT", body });
  };

  /** Read-modify-write the schedule with a retry when someone else changed it at the same moment. */
  async function updateQueue(fn) {
    for (let i = 0; i < 3; i++) {
      const cur = await readFile("queue.json", []);
      const next = fn(migrateQueue(cur.data).slice());
      const r = await writeFile("queue.json", wrapQueue(next), cur.sha, "queue update");
      if (r.ok) return next;
      if (r.status !== 409 && r.status !== 422) throw await fail(r);
    }
    throw new AppError("The schedule changed at the same moment. Please try again.");
  }

  async function readQueue() { const r = await readFile("queue.json", []); return migrateQueue(r.data); }
  async function readStatus() { const r = await readFile("status.json", {}); return migrateStatus(r.data); }
  async function readPerformance() { const r = await readFile("performance.json", { videos: [] }); return r.data || { videos: [] }; }

  async function readControl() {
    const r = await readFile("control.json", {});
    const c = r.data || {};
    return { data: { paused: !!c.paused, daily_limit: Math.max(0, parseInt(c.daily_limit, 10) || 0) }, sha: r.sha };
  }
  async function writeControl(c) {
    const cur = await readFile("control.json", {});
    const r = await writeFile("control.json", { schema_version: 1, paused: !!c.paused, daily_limit: Math.max(0, parseInt(c.daily_limit, 10) || 0) }, cur.sha, "control update");
    if (!r.ok) throw await fail(r);
  }

  async function kickScheduler() {
    try { const r = await api(schedPath() + "/actions/workflows/publish.yml/dispatches", { method: "POST", body: { ref: state.branch || "main" } }); return r.status === 204; }
    catch (e) { return false; }
  }

  /** Start a run. The manifest carries every setting; the two simple inputs make the run readable in GitHub. */
  async function dispatch(manifest, preset) {
    const json = JSON.stringify(manifest);
    if (json.length > 60000) throw new AppError("This run is too large to send. Remove some captions or settings.");
    const urls = ((manifest.source && manifest.source.urls) || []).join(" ");
    const r = await api(repoPath() + "/actions/workflows/clip.yml/dispatches", { method: "POST", body: { ref: state.branch || "main", inputs: { urls, preset: preset || manifest.profile || "auto", manifest: json } } });
    if (r.status !== 204) throw await fail(r);
  }

  async function listRuns() { const d = await getJSON(repoPath() + "/actions/workflows/clip.yml/runs?per_page=15"); return d.workflow_runs || []; }
  async function cancelRun(id) { const r = await api(repoPath() + "/actions/runs/" + id + "/cancel", { method: "POST" }); if (r.status !== 202) throw await fail(r); }
  async function release(tag) { return getJSON(repoPath() + "/releases/tags/" + encodeURIComponent(tag)); }
  async function progressFor(run) {
    const d = await getJSON(repoPath() + "/commits/" + run.head_sha + "/status?per_page=100");
    return (d.statuses || []).find((s) => s.context === "progress-" + run.id) || null;
  }
  /** Download a file with the key, with progress. Used for the small previews on the `previews` branch. */
  async function blobFrom(path, accept, onProgress, size) {
    const r = await api(path, { accept });
    if (!r.ok) throw await fail(r);
    if (!onProgress || !r.body || !r.body.getReader) return r.blob();
    const total = Number(size) || Number(r.headers && r.headers.get && r.headers.get("content-length")) || 0;
    const reader = r.body.getReader(), chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      onProgress(got, total);
    }
    return new Blob(chunks, { type: "video/mp4" });
  }
  const previewPath = (tag, name) => repoPath() + "/contents/" + encodeURIComponent(tag) + (name ? "/" + encodeURIComponent(name) : "") + "?ref=previews";
  /** The small preview of a clip (the clipper puts these on the `previews` branch). */
  const previewBlob = (tag, name, onProgress) => blobFrom(previewPath(tag, name), "application/vnd.github.raw+json", onProgress, 0);
  /** Names of the previews that exist for a run (empty if there are none, e.g. a run from before previews). */
  async function previewNames(tag) {
    const r = await api(previewPath(tag));
    if (r.status === 404) return [];
    if (!r.ok) throw await fail(r);
    return (await r.json()).map((x) => x.name);
  }
  const repoInfo = () => getJSON(repoPath());
  async function schedulerRuns() { const d = await getJSON(schedPath() + "/actions/workflows/publish.yml/runs?per_page=3"); return d.workflow_runs || []; }

  /** What the job is doing right now, from the Actions data the key can always read (no extra permission). */
  async function jobFor(run) {
    const d = await getJSON(repoPath() + "/actions/runs/" + run.id + "/jobs");
    const job = (d.jobs || [])[0];
    if (!job) return null;
    const steps = job.steps || [];
    const cur = steps.find((s) => s.status === "in_progress") || null;
    return { step: cur ? cur.name : (job.status === "queued" ? "Waiting for a runner" : "Starting"), done: steps.filter((s) => s.status === "completed").length, total: steps.length,
      minutes: cur && cur.started_at ? Math.max(0, Math.round((Date.now() - new Date(cur.started_at).getTime()) / 60000)) : 0 };
  }
  async function test() {
    const d = await getJSON(repoPath());
    const w = await api(repoPath() + "/actions/workflows/clip.yml");
    if (!w.ok) throw new AppError("Connected to " + d.full_name + ", but clip.yml was not found in .github/workflows.");
    let msg = "Connected to " + d.full_name + ".";
    try { const s = await getJSON(schedPath()); msg += " Scheduler repo " + s.full_name + " works too."; } catch (e) { msg += " Scheduler repo: " + e.message; }
    try { await getJSON(repoPath() + "/commits/" + encodeURIComponent(state.branch || "main") + "/status"); msg += " Live progress: OK."; }
    catch (e) { msg += " Live progress is OFF: add the permission 'Commit statuses: Read' to your key."; }
    return msg;
  }

  return { api, getJSON, fail, readFile, writeFile, updateQueue, readQueue, readStatus, readPerformance, readControl, writeControl, kickScheduler, dispatch, listRuns, cancelRun, release, progressFor, jobFor, previewBlob, previewNames, repoInfo, schedulerRuns, test, repoPath, schedPath, b64enc, b64dec };
}
