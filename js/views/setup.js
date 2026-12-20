import { esc } from "../format.js";

export function html({ state }) {
  const p = state.profile;
  return `<h1>Setup</h1><p class="lead">Connect the app to your two GitHub repos.</p>
    <section class="panel"><h2>Connection</h2>
      <label for="owner">GitHub username</label><input id="owner" value="${esc(state.owner)}" autocapitalize="none" autocomplete="off">
      <div class="row"><div><label for="repo">Clipper repo</label><input id="repo" value="${esc(state.repo)}" autocapitalize="none"></div>
        <div><label for="branch">Branch</label><input id="branch" value="${esc(state.branch)}" autocapitalize="none"></div></div>
      <label for="sched">Scheduler repo</label><input id="sched" value="${esc(state.sched)}" placeholder="username/clipper-app" autocapitalize="none">
      <label for="token">GitHub key ${state.tokenSealed ? "(protected by your PIN)" : ""}</label>
      <input id="token" type="password" autocomplete="off" placeholder="${state.token ? "••••••••  (saved)" : "paste the key"}">
      <button class="primary" data-act="saveconn">Save and test</button><p class="hint" id="conn"></p></section>
    <section class="panel"><h2>Protect the key</h2>
      <p class="hint">Where it lives: only in this browser on this phone, never in a repo. ${state.tokenSealed ? "It is stored <b>encrypted</b>; you unlock the app with your PIN." : "Right now it is stored as plain text. A PIN encrypts it and locks the app when you are away."}</p>
      ${state.tokenSealed ? `<button class="small" data-act="removepin">Remove PIN (store the key as plain text)</button>`
        : `<label for="pin">Choose a PIN (4 or more characters)</label><input id="pin" type="password" autocomplete="new-password"><button class="small" data-act="setpin" style="margin-top:10px">Protect with this PIN</button>`}
      <label for="lockmin">Lock after (minutes without use)</label><input id="lockmin" type="number" min="1" max="120" inputmode="numeric" value="${state.lockMinutes}">
      <button class="small danger" data-act="removekey" style="margin-top:10px">Remove key from this phone</button></section>
    <section class="panel"><h2>Your channel</h2>
      <label for="slots">Posting times (your phone's clock, comma separated)</label><input id="slots" value="${esc(p.slotTimes.join(", "))}" placeholder="18:00, 21:00">
      <p class="hint">Scheduling suggests the next free of these times and keeps posts 90 minutes apart.</p>
      <label>Approval</label><div class="switch">Review everything before anything is scheduled</div>
      <p class="hint">Auto-scheduling and hands-off posting stay locked until duplicate prevention, a kill switch and a supervised trial are in place. The Pause switch on the Posts tab is the kill switch.</p></section>
    <section class="panel"><h2>What is public</h2>
      <p class="hint">The scheduler repo is public: titles, descriptions, tags, times and video statistics are visible to anyone. Clips, keys and cookies never go there.</p>
      <button class="small danger" data-act="wipe">Delete all app data on this phone</button></section>`;
}

export function bind(root, ctx) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const v = (id) => (root.querySelector("#" + id) || {}).value || "";
    const a = b.dataset.act;
    if (a === "saveconn") ctx.actions.saveConnection({ owner: v("owner").trim(), repo: v("repo").trim(), branch: v("branch").trim() || "main", sched: v("sched").trim(), token: v("token").trim() });
    else if (a === "setpin") ctx.actions.setPin(v("pin"));
    else if (a === "removepin") ctx.actions.removePin();
    else if (a === "removekey") ctx.actions.removeKey();
    else if (a === "wipe") ctx.actions.wipe();
  });
  root.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "lockmin") { ctx.state.lockMinutes = Math.max(1, Math.min(120, parseInt(t.value, 10) || 15)); ctx.save(); }
    if (t.id === "slots") { ctx.state.profile.slotTimes = t.value.split(/[\s,]+/).filter((x) => /^\d{1,2}:\d{2}$/.test(x)); if (!ctx.state.profile.slotTimes.length) ctx.state.profile.slotTimes = ["18:00"]; ctx.save(); }
  });
}
