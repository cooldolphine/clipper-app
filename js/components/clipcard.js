import { esc, mmss } from "../format.js";
import { titleSuggestions } from "../drafts.js";

export const qualityClass = (n) => (n >= 75 ? "good" : n >= 60 ? "mid" : "low");

export function bestTitle(clip) {
  return titleSuggestions(clip)[0].replace(/\s*#Shorts\s*$/i, "").trim();
}

/** One reviewable clip: preview, title, quality with a reason, and the three decisions. */
const mb = (n) => (n ? (n / 1048576).toFixed(1) + " MB" : "");

/**
 * One reviewable clip. Two situations:
 *  - the clipper repo is PUBLIC: the browser can play and download the clip straight from its release link;
 *  - it is PRIVATE: a web page may not fetch private release files, so a small preview is played from the `previews`
 *    branch, and the full-quality clip is a normal link that opens on GitHub (you are signed in there).
 */
export function clipCardHtml(clip, i, { blob, mode, directUrl, hasPreview, ghUrl, fullSize, note, approved, scheduled }) {
  const q = clip.quality;
  const score = q ? q.overall : (clip.virality != null ? clip.virality : null);
  const why = (q && q.why) || clip.reason || "";
  const chips = [clip.layout ? "Layout: " + ({ stack: "face on top", face: "follows the face", blur: "whole frame", center: "center crop" }[clip.layout] || clip.layout) : "",
    clip.game || "", clip.captions && clip.captions.english ? "English subtitles" : "", q && q.fixed ? "auto-repaired" : ""].filter(Boolean);
  const warns = ((clip.publish && clip.publish.warnings) || []).map((w) => "⚠ " + w);
  const warn = q && q.below_bar ? '<div class="warnbox">Below your quality bar. It was kept because nothing else passed.</div>' : "";
  const issues = q && q.issues && q.issues.length ? `<p class="meta">Notes: ${esc(q.issues.join("; "))}</p>` : "";
  const strip = clip.source_duration ? `<div class="strip" title="Where in the source video"><i style="left:${(clip.start / clip.source_duration) * 100}%;width:${Math.max(0.5, ((clip.end - clip.start) / clip.source_duration) * 100)}%"></i></div>` : "";
  return `<article class="panel card${approved ? " approved" : ""}" data-i="${i}">
    <div class="top"><div><div class="name">${esc(bestTitle(clip))}</div><div class="meta">${Math.round(clip.length)} s · from ${mmss(clip.start)}</div></div>
      ${score != null ? `<div class="score ${qualityClass(score)}" title="Quality score">${Math.round(score)}</div>` : ""}</div>
    ${why ? `<p class="why">${esc(why)}</p>` : ""}${warn}
    <div class="chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join("")}${warns.map((c) => `<span class="chip warn">${esc(c)}</span>`).join("")}</div>
    ${player(mode, blob, directUrl, hasPreview, ghUrl)}
    ${note ? `<p class="bad-text">${esc(note)}</p>` : ""}
    ${strip}${issues}
    <div class="actions">${scheduled ? `<button class="small" disabled>Scheduled ✓</button>` : `<button class="small" data-act="approve" aria-pressed="${approved}">${approved ? "Approved ✓" : "Approve"}</button>`}
      <button class="small" data-act="improve">Improve</button><button class="small danger" data-act="reject">Reject</button></div>
    <div class="actions">${mode === "direct" && directUrl ? `<a class="btn small" href="${esc(directUrl)}" download>⬇ Download full quality${fullSize ? " (" + mb(fullSize) + ")" : ""}</a>`
      : ghUrl ? `<a class="btn small" href="${esc(ghUrl)}" target="_blank" rel="noopener">⬇ Download full quality (opens GitHub${fullSize ? ", " + mb(fullSize) : ""})</a>` : ""}</div>
  </article>`;
}

function player(mode, blob, directUrl, hasPreview, ghUrl) {
  if (mode === "direct" && directUrl) return `<div class="player"><video controls playsinline preload="metadata" src="${esc(directUrl)}"></video></div>`;
  if (blob) return `<div class="player"><video controls autoplay playsinline src="${esc(blob)}"></video></div>`;
  if (hasPreview) return `<div class="player"><button class="playbtn" data-act="play">▶ Play preview</button></div>`;
  return `<div class="player"><p class="meta" style="padding:16px;text-align:center">No quick preview for this clip (it is from before previews existed, or the preview was removed).${ghUrl ? " Use the download link below to watch it." : ""}</p></div>`;
}
