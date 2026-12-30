import { esc, when } from "../format.js";
import { titleSuggestions, packageTitles, draftTags, draftDesc, parseTags, tagsLen } from "../drafts.js";
import { bestTitle } from "./clipcard.js";

const pad = (n) => String(n).padStart(2, "0");
export const toLocalInput = (d) => { d = new Date(d); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()); };

/** What can go wrong with a clip, as buttons. Nothing here needs knowing how the editor works. */
export function improveSheetHtml(clip) {
  const lines = (clip.caption_lines || []).map((l) => l.text).join("\n");
  const btn = (key, label, group) => `<button class="small" data-key="${key}" data-group="${group || key}" aria-pressed="false">${esc(label)}</button>`;
  return `<main><button class="small" data-act="close">‹ Back</button>
    <h1>Improve this clip</h1><p class="lead">Pick what to fix. The clip is made again from the original video; your first version stays in its run.</p>
    <div class="group"><h3>Timing</h3><div class="pick">${btn("start_later", "Start later (+1.5 s)")}${btn("start_earlier", "Start earlier (−3 s)")}${btn("end_earlier", "End earlier (−1.5 s)")}${btn("end_later", "End later (+3 s)")}</div></div>
    <div class="group"><h3>Wrong crop</h3><div class="pick">${btn("crop:blur", "Whole frame", "crop")}${btn("crop:face", "Follow the face", "crop")}${btn("crop:stack", "Face on top", "crop")}</div></div>
    <div class="group"><h3>Captions</h3><div class="pick">${btn("recaption", "Captions are wrong")}${btn("captions_up", "Captions cover the subject")}</div>
      ${lines ? `<label for="captext">Or fix the words yourself (one line per caption)</label><textarea id="captext" rows="6" data-orig="${esc(lines)}">${esc(lines)}</textarea>` : ""}</div>
    <div class="group"><h3>Style</h3><div class="pick">${btn("too_slow", "Too slow")}${btn("too_many_effects", "Too many effects")}${btn("remove_headline", "Remove headline")}</div></div>
    <button class="primary" data-act="apply">Make it again</button><p class="hint" id="imphint">Takes a few minutes. It appears in Runs when ready.</p></main>`;
}

export function improveChanges(sheet, clip) {
  const ch = {};
  sheet.querySelectorAll("button[data-key][aria-pressed='true']").forEach((b) => {
    const k = b.dataset.key;
    if (k.startsWith("crop:")) ch.crop = k.slice(5);
    else if (k === "start_later") ch.start_later = 1.5;
    else if (k === "start_earlier") ch.start_earlier = 3;
    else if (k === "end_earlier") ch.end_earlier = 1.5;
    else if (k === "end_later") ch.end_later = 3;
    else ch[k] = true;
  });
  const ta = sheet.querySelector("#captext");
  let caption_lines = null;
  if (ta && ta.value.trim() !== ta.dataset.orig.trim()) {
    const texts = ta.value.split("\n");
    caption_lines = (clip.caption_lines || []).map((l, i) => ({ ...l, text: (texts[i] != null ? texts[i] : l.text).trim() }));
  }
  return { changes: ch, caption_lines };
}

/** Rows for scheduling several approved clips at once, each with a suggested slot. */
export function batchSheetHtml(rows, conflicts) {
  const r = rows.map((x, i) => `<section class="panel" data-i="${i}">
      <label>Title <span class="count" data-count="t">${x.title.length}/100</span></label><input data-f="title" value="${esc(x.title)}" maxlength="100">
      ${x.alts && x.alts.length > 1 ? `<p class="hint">The AI's other ideas, best first. Tap one to use it:</p><div class="chips">${x.alts.map((t, j) => `<button type="button" class="chip altbtn" data-alt="${j}">${esc(t.text)}<span class="meta"> · ${esc(t.why || "")}</span></button>`).join("")}</div>` : ""}
      ${x.warnings && x.warnings.length ? `<div class="warnbox">The AI noticed: ${esc(x.warnings.join(", "))}. Check before posting.</div>` : ""}
      ${x.concept ? `<p class="hint">About: ${esc(x.concept)}</p>` : ""}
      <label>Publish at</label><input data-f="when" type="datetime-local" value="${toLocalInput(x.when)}">
      ${conflicts[i] ? `<div class="warnbox">Another post is within 90 minutes of this time.</div>` : ""}
      <details><summary>Description and tags</summary><label>Description</label><textarea data-f="description" rows="6">${esc(x.description)}</textarea>
      <label>Tags</label><input data-f="tags" value="${esc(x.tags.join(", "))}">
      ${x.pinned_comment ? `<label>Pinned comment (copy it and pin it yourself after the upload)</label><textarea data-f="pinned_comment" rows="2">${esc(x.pinned_comment)}</textarea><button type="button" class="small" data-act="copy" data-text="${esc(x.pinned_comment)}">Copy</button>` : ""}</details></section>`).join("");
  return `<main><button class="small" data-act="close">‹ Back</button><h1>Schedule ${rows.length} clip${rows.length > 1 ? "s" : ""}</h1>
    <p class="lead">Times come from your posting times in Setup, skipping slots that are taken. Nothing is public before its time.</p>${r}
    <button class="primary" data-act="save">Schedule all</button></main>`;
}

export function rowFor(clip, tag, repo, runNumber, when_) {
  const meta = { source_title: clip.source_title, channel: clip.channel, source: clip.source, start: clip.start, topics: clip.topics || [], game: clip.game, ai_title: clip.ai_title, ai_titles: clip.ai_titles, ai_description: clip.ai_description, ai_tags: clip.ai_tags, publish: clip.publish };
  const title = titleSuggestions(meta)[0];
  const tags = draftTags(meta);
  const pkg = clip.publish || {};
  return { clip, title, when: when_, tags, description: draftDesc(meta, title, tags), repo, run: runNumber, meta, alts: packageTitles(meta), pinned_comment: pkg.pinned_comment || "",
    warnings: pkg.warnings || [], concept: pkg.concept || "" };
}

export function postSheetHtml(it) {
  return `<main><button class="small" data-act="close">‹ Back</button><h1>Edit post</h1>
    <label>Title <span class="count" id="tc">${it.title.length}/100</span></label><input id="pt" value="${esc(it.title)}" maxlength="100">
    <label>Description</label><textarea id="pd" rows="8">${esc(it.description || "")}</textarea>
    <label>Tags <span class="count" id="tg">${tagsLen(it.tags || [])}/500</span></label><input id="ptags" value="${esc((it.tags || []).join(", "))}">
    <label>Publish at</label><input id="pw" type="datetime-local" value="${it.when ? toLocalInput(it.when) : ""}">
    <p class="hint">Leave empty to publish as soon as it uploads.</p>
    <button class="primary" data-act="save">Save changes</button></main>`;
}

export { parseTags, when, bestTitle };
