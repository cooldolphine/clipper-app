// Clip Desk: wires the screens to GitHub. Screens live in views/, shared parts in components/, pure logic in the other modules.
import { load, save, protectToken, unlockToken, removePin, wipe, recordRun } from "./store.js";
import { createApi, AppError } from "./api.js";
import { buildManifest, validateManifest } from "./manifest.js";
import { suggestSlots, findConflicts, newId } from "./queue.js";
import { improveSheetHtml, improveChanges, batchSheetHtml, rowFor, postSheetHtml, parseTags } from "./components/sheets.js";
import { minutesBetween } from "./format.js";
import { tagsLen } from "./drafts.js";
import * as create from "./views/create.js";
import * as advanced from "./views/advanced.js";
import * as runs from "./views/runs.js";
import * as review from "./views/review.js";
import * as posts from "./views/posts.js";
import * as setup from "./views/setup.js";
import { keyOf } from "./views/review.js";

const VIEWS = { create, advanced, runs, review, posts, setup };
const state = load(localStorage);
const data = { runs: null, progress: {}, progressInfo: {}, blobs: {}, notes: {}, schedRuns: null, review: null, queue: null, status: null, perf: null, control: null };
const api = createApi(state);
const $ = (id) => document.getElementById(id);
const notifyRuns = new Set();
let tab = "create", seenActive = new Set(), toastTimer = null, idleTimer = null;

// ---------- small UI helpers ----------
export function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4500);
}
const persist = () => save(localStorage, state);
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e instanceof AppError || e.message ? e.message : String(e)); } };

function render() {
  const v = VIEWS[tab], root = document.createElement("div");
  root.innerHTML = v.html(ctx);
  $("view").replaceChildren(root);   // a fresh root each time, so listeners never pile up
  v.bind(root, ctx);
  document.querySelectorAll("#nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === (tab === "advanced" ? "create" : tab) ? "page" : "false"));
}

function go(t) {
  tab = t;
  render();
  window.scrollTo(0, 0);
  if (t === "runs" || t === "review") guard(loadRuns)();
  if (t === "posts") guard(loadPosts)();
}

function openSheet(html, bind) {
  const s = $("sheet");
  s.innerHTML = html; s.hidden = false; s.scrollTop = 0;
  s.onclick = (e) => { if (e.target.closest("[data-act='close']")) closeSheet(); };
  bind && bind(s);
}
function closeSheet() { const s = $("sheet"); s.hidden = true; s.innerHTML = ""; }

// ---------- runs ----------
async function loadRuns() {
  data.runs = await api.listRuns();
  const active = data.runs.filter((r) => r.status !== "completed");
  await Promise.all(active.map(async (r) => {
    let why = null;
    try { data.progress[r.id] = await api.progressFor(r); } catch (e) { why = e.status === 403 || e.status === 404 ? "permission" : "error"; }
    if (data.progress[r.id] || !why) { delete data.progressInfo[r.id]; return; }
    let job = null;
    try { job = await api.jobFor(r); } catch (e) { /* even this is optional */ }
    data.progressInfo[r.id] = { why, job };
  }));
  for (const r of data.runs) {  // a run that was working and has now finished
    if (seenActive.has(r.id) && r.status === "completed") {
      seenActive.delete(r.id);
      if (r.conclusion === "success") {
        recordRun(state, minutesBetween(r.created_at, r.updated_at)); persist();
        toast("Run " + r.run_number + " is ready to review.");
        if (notifyRuns.has(r.id) && "Notification" in window && Notification.permission === "granted") new Notification("Clips are ready", { body: "Run " + r.run_number + " finished. Open Clip Desk to review." });
      }
    }
  }
  seenActive = new Set(active.map((r) => r.id));
  if (tab === "runs" || tab === "review") render();
}

const actions = {
  startRun: guard(async () => {
    const p = state.profile, c = state.create;
    const m = buildManifest({ mode: c.mode, urls: c.urls, topics: c.topics, channels: p.channels.join(" "), videos: c.videos, preset: p.preset, clips: p.clips,
      language: p.language, length: p.preset === "custom" ? p.length : { mode: "auto", seconds: 58 }, overrides: { ...state.advanced, caption_script: p.captionScript, english: p.english } });
    const v = validateManifest(m);
    if (!v.ok) { toast(v.errors[0].charAt(0).toUpperCase() + v.errors[0].slice(1) + "."); return; }
    await api.dispatch(m);
    toast("Started. You can follow it on the Runs tab.");
    go("runs");
  }),
  cancelRun: guard(async (id) => { await api.cancelRun(id); toast("Cancelling…"); await loadRuns(); }),
  enableNotify: guard(async (id) => {
    if (!("Notification" in window)) { toast("This browser cannot show notifications."); return; }
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (perm === "granted") { notifyRuns.add(id); toast("You will get a notification when it finishes, as long as this page stays open."); }
    else toast("Notifications are blocked for this page.");
  }),
  openReview: guard(async (tag) => {
    tab = "review";
    try {
      const rel = await api.release(tag);
      const clips = JSON.parse(rel.body);
      const assets = {};
      (rel.assets || []).forEach((a) => { assets[a.name] = { id: a.id, size: a.size, url: a.browser_download_url }; });
      Object.values(data.blobs).forEach((u) => { if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(u); });
      data.blobs = {};
      data.notes = {};
      data.review = { tag, clips: Array.isArray(clips) ? clips : [], assets, runNumber: Number(tag.replace("run-", "")) };
    } catch (e) {
      data.review = { tag, error: e instanceof AppError ? e.message : "Could not read the clips of " + tag + ". Very old runs are deleted automatically." };
    }
    go("review");
  }),
  playClip: guard(async (i, el) => {
    const clip = data.review.clips[i];
    delete data.notes[clip.file];
    try {
      const url = await clipBlob(i, (got, total) => { if (el) el.innerHTML = '<span class="meta">Downloading the preview… ' + (total ? Math.round((got / total) * 100) + "%" : mbText(got)) + "</span>"; }, true);
      if (el) el.innerHTML = '<video controls autoplay playsinline src="' + url + '"></video>';
    } catch (e) {
      data.notes[clip.file] = "Could not load the preview here: " + (e.message || e) + " You can still open it on GitHub.";
      render();
    }
  }),
  saveClip: guard(async (i, note) => {
    const clip = data.review.clips[i];
    if (note) note.textContent = "Downloading the full-quality clip… 0%";
    try {
      const url = await clipBlob(i, (got, total) => { if (note) note.textContent = "Downloading the full-quality clip… " + (total ? Math.round((got / total) * 100) + "%" : mbText(got)); }, false);
      const a = document.createElement("a");
      a.href = url; a.download = clip.file;
      if (a.click) a.click();
      if (note) note.textContent = "Saved to your phone's downloads.";
    } catch (e) {
      data.notes[clip.file] = "Download failed: " + (e.message || e) + " Use Open on GitHub instead.";
      render();
    }
  }),
  toggleApprove(i) { const k = keyOf(data.review.tag, data.review.clips[i]); state.approved[k] = !state.approved[k]; persist(); render(); },
  reject(i) { const k = keyOf(data.review.tag, data.review.clips[i]); state.rejected[k] = true; delete state.approved[k]; persist(); render(); },
  undoReject(i) { delete state.rejected[keyOf(data.review.tag, data.review.clips[i])]; persist(); render(); },
  openImprove(i) {
    const clip = data.review.clips[i];
    if (!clip.recipe) { toast("This clip was made by an older version and cannot be improved. Make it again from the Create tab."); return; }
    openSheet(improveSheetHtml(clip), (s) => {
      s.addEventListener("click", guard(async (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.key) {
          const on = b.getAttribute("aria-pressed") !== "true";
          if (on) s.querySelectorAll(`button[data-group="${b.dataset.group}"]`).forEach((x) => x.setAttribute("aria-pressed", "false"));
          b.setAttribute("aria-pressed", String(on)); b.classList.toggle("on", on);
        } else if (b.dataset.act === "apply") {
          const { changes, caption_lines } = improveChanges(s, clip);
          if (!Object.keys(changes).length && !caption_lines) { toast("Pick at least one thing to fix."); return; }
          const m = buildManifest({ mode: "improve", preset: state.profile.preset === "custom" ? "custom" : "auto", clips: 1, language: state.profile.language,
            length: { mode: "auto" }, overrides: state.advanced, improve: { recipe: clip.recipe, changes, caption_lines, caption_length: clip.length } });
          const v = validateManifest(m);
          if (!v.ok) { toast(v.errors[0]); return; }
          await api.dispatch(m);
          closeSheet(); toast("Making it again. It appears in Runs when ready."); go("runs");
        }
      }));
    });
  },
  openBatch: guard(async () => {
    const rv = data.review, repo = state.owner + "/" + state.repo;
    const picked = rv.clips.filter((c) => state.approved[keyOf(rv.tag, c)] && !(state.scheduled || {})[keyOf(rv.tag, c)]);
    if (!picked.length) return;
    const queue = await api.readQueue();
    const slots = suggestSlots(state.profile.slotTimes, queue, picked.length);
    const rows = picked.map((c, i) => rowFor(c, rv.tag, repo, rv.runNumber, slots[i]));
    const conflicts = rows.map((r) => findConflicts(r.when.toISOString(), queue).length > 0);
    openSheet(batchSheetHtml(rows, conflicts), (s) => {
      s.addEventListener("input", (e) => { const c = e.target.closest("[data-i]"); if (c && e.target.dataset.f === "title") c.querySelector("[data-count]").textContent = e.target.value.length + "/100"; });
      s.addEventListener("click", guard(async (e) => {
        if (!e.target.closest("[data-act='save']")) return;
        const items = [...s.querySelectorAll("section[data-i]")].map((sec, i) => {
          const f = (n) => sec.querySelector(`[data-f="${n}"]`).value;
          const w = f("when");
          return { id: newId(), platform: "youtube", repo: rows[i].repo, run: rows[i].run, file: rows[i].clip.file, title: f("title").trim().slice(0, 100), description: f("description"),
            tags: parseTags(f("tags")), when: w ? new Date(w).toISOString() : null, rev: 1, meta: rows[i].meta };
        });
        if (items.some((x) => !x.title)) { toast("Every clip needs a title."); return; }
        await api.updateQueue((q) => q.concat(items));
        state.scheduled = state.scheduled || {};
        picked.forEach((c) => { const k = keyOf(rv.tag, c); state.scheduled[k] = true; delete state.approved[k]; });
        persist(); closeSheet();
        const kicked = await api.kickScheduler();
        toast(items.length + " clip" + (items.length > 1 ? "s" : "") + " scheduled." + (kicked ? " Uploading shortly." : " They upload within 15 minutes."));
        render();
      }));
    });
  }),
  uploadNow: guard(async () => { toast((await api.kickScheduler()) ? "Started. It uploads within a minute or two." : "Could not start it. It uploads within 15 minutes anyway."); }),
  saveControl: guard(async (paused, limit) => { await api.writeControl({ paused, daily_limit: limit }); data.control = (await api.readControl()).data; toast(paused ? "Uploads are paused." : "Saved."); render(); }),
  retryPost: guard(async (id) => { await api.updateQueue((q) => q.map((x) => (x.id === id ? { ...x, rev: (x.rev || 1) + 1 } : x))); await api.kickScheduler(); toast("Trying again."); await loadPosts(); }),
  removePost: guard(async (id) => { if (!confirm("Remove this post from the list? A video already uploaded stays on YouTube.")) return; await api.updateQueue((q) => q.filter((x) => x.id !== id)); await loadPosts(); }),
  editPost: guard(async (id) => {
    const it = (data.queue || []).find((x) => x.id === id);
    if (!it) return;
    openSheet(postSheetHtml(it), (s) => {
      s.addEventListener("input", () => { s.querySelector("#tc").textContent = s.querySelector("#pt").value.length + "/100"; s.querySelector("#tg").textContent = tagsLen(parseTags(s.querySelector("#ptags").value)) + "/500"; });
      s.addEventListener("click", guard(async (e) => {
        if (!e.target.closest("[data-act='save']")) return;
        const w = s.querySelector("#pw").value, title = s.querySelector("#pt").value.trim();
        if (!title) { toast("The title cannot be empty."); return; }
        await api.updateQueue((q) => q.map((x) => (x.id === id ? { ...x, title: title.slice(0, 100), description: s.querySelector("#pd").value, tags: parseTags(s.querySelector("#ptags").value), when: w ? new Date(w).toISOString() : null, rev: (x.rev || 1) + 1 } : x)));
        closeSheet(); await api.kickScheduler(); toast("Saved."); await loadPosts();
      }));
    });
  }),
  saveConnection: guard(async (c) => {
    if (c.token && state.tokenSealed) { toast("Remove the PIN first, then paste the new key and set the PIN again."); return; }
    Object.assign(state, { owner: c.owner, repo: c.repo, branch: c.branch, sched: c.sched });
    if (c.token) state.token = c.token;
    persist();
    const hint = document.getElementById("conn");
    hint.textContent = "Testing…";
    try { hint.textContent = await api.test(); hint.className = "hint ok-text"; } catch (e) { hint.textContent = e.message; hint.className = "hint bad-text"; }
  }),
  setPin: guard(async (pin) => { await protectToken(state, pin); persist(); toast("The key is now encrypted. The app locks after " + state.lockMinutes + " minutes unused."); render(); armIdle(); }),
  removePin: guard(async () => { if (!confirm("Store the key as plain text again?")) return; removePin(state); persist(); render(); }),
  removeKey() { if (!confirm("Remove the key from this phone?")) return; state.token = ""; state.tokenSealed = null; persist(); toast("Key removed."); render(); },
  wipe() { if (!confirm("Delete all Clip Desk data on this phone, including the key?")) return; wipe(localStorage); location.reload(); },
};

const mbText = (n) => (n / 1048576).toFixed(1) + " MB";

/** Download a clip (the small preview when asked and available, else the full file) with the key; kept in memory per file. */
async function clipBlob(i, onProgress, preferPreview) {
  const clip = data.review.clips[i], rv = data.review;
  const asset = (preferPreview && rv.assets[clip.preview]) || rv.assets[clip.file];
  if (!asset) throw new AppError("This clip's file is no longer in the release.");
  const key = (asset === rv.assets[clip.preview] ? "preview:" : "full:") + clip.file;
  if (!data.blobs[key]) data.blobs[key] = URL.createObjectURL(await api.assetBlob(asset.id, onProgress, asset.size));
  if (asset === rv.assets[clip.preview]) data.blobs[clip.file] = data.blobs[key];   // the card shows whichever was played
  return data.blobs[key];
}

async function loadPosts() {
  data.schedRuns = await api.schedulerRuns().catch(() => null);
  [data.queue, data.status, data.perf, data.control] = await Promise.all([api.readQueue(), api.readStatus(), api.readPerformance().catch(() => null), api.readControl().then((r) => r.data)]);
  if (tab === "posts") render();
}

const ctx = { state, data, actions, save: persist, toast, rerender: render, go };

// ---------- lock (only when a PIN protects the key) ----------
function showLock(msg) {
  const l = $("lock");
  l.hidden = false;
  l.innerHTML = `<div class="box panel"><h2>Clip Desk is locked</h2><p class="hint">${msg || "Enter your PIN."}</p><label for="lpin">PIN</label><input id="lpin" type="password" autocomplete="current-password"><button class="primary" id="unlock">Unlock</button><p class="hint bad-text" id="lerr"></p></div>`;
  const tryUnlock = async () => {
    try { await unlockToken(state, $("lpin").value); l.hidden = true; l.innerHTML = ""; armIdle(); render(); }
    catch (e) { $("lerr").textContent = "Wrong PIN."; }
  };
  $("unlock").onclick = tryUnlock;
  $("lpin").onkeydown = (e) => { if (e.key === "Enter") tryUnlock(); };
  $("lpin").focus();
}
function armIdle() {
  clearTimeout(idleTimer);
  if (!state.tokenSealed || !state.token) return;
  idleTimer = setTimeout(() => { state.token = ""; showLock("Locked because it was not used for a while."); }, state.lockMinutes * 60000);
}

// ---------- start ----------
document.querySelectorAll("#nav button").forEach((b) => b.addEventListener("click", () => go(b.dataset.tab)));
["click", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, armIdle, { passive: true }));
setInterval(() => { if (state.token && (tab === "runs" || seenActive.size)) guard(loadRuns)(); }, 8000);
if (state.tokenSealed && !state.token) showLock();
if (!state.token && !state.tokenSealed) tab = "setup";
render();
if (state.token) guard(loadRuns)();
