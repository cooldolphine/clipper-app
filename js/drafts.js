// Draft title / description / tags for a clip. Free, no AI of its own: it uses what the AI director already wrote
// (titles, description, tags, game) and falls back to simple templates. Everything stays editable in the app.
const STOP = new Set("a an the and or of to in on for with at by from is are was were be this that it its my i you we they he she as but if so do does did not no yes up out all just than then too very can will new full part live stream streaming video official hd 4k episode ep vs gameplay".split(" "));

export const cap = (s) => { s = String(s || "").trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };

export function cleanTitle(t, topics) {
  t = String(t || "").replace(/[\u0900-\u097F]+/g, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length < 3) return (topics && topics.length ? cap(topics[0]) + " " : "") + "Gaming Moment";
  if (letters.length > 6 && letters === letters.toUpperCase()) {
    t = t.toLowerCase().replace(/(^|[\s(\[-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  }
  return t.replace(/\b(Gta|Npc|Pubg|Bgmi|Fps|Rtx|Ai|Pc|Ps5|Ps4|Vi|Rp)\b/g, (m) => m.toUpperCase());
}

export function fit(pre, base, suf, max = 100) {
  const room = max - pre.length - suf.length;
  if (base.length > room) base = base.slice(0, Math.max(10, room - 1)).trim() + "…";
  return pre + base + suf;
}

/** The AI's ranked titles with the reason for each, when the clip has a publishing package. */
export const packageTitles = (m) => (m.publish && Array.isArray(m.publish.titles) ? m.publish.titles.filter((t) => t && t.text) : []);

export function titleSuggestions(m) {
  const pkg = packageTitles(m);
  if (pkg.length) return pkg.map((t) => t.text);   // already checked and shaped by the clipper: no suffix added
  const base = cleanTitle(m.source_title, m.topics), ch = String(m.channel || "").trim();
  const out = [fit("", base, " | Best Moment #Shorts"), fit("This Moment in ", base, " Is Wild #Shorts"), fit("", ch ? ch + " - " + base : base, " | Funniest Part #Shorts")];
  const ait = m.ai_titles && m.ai_titles.length ? m.ai_titles : m.ai_title ? [m.ai_title] : [];
  ait.slice().reverse().forEach((t) => out.unshift(fit("", String(t), " #Shorts")));
  return out;
}

export function words(t) {
  const seen = {}, out = [];
  String(t).split(/[^A-Za-z0-9]+/).forEach((w) => {
    const k = w.toLowerCase();
    if (w.length > 2 && !STOP.has(k) && !seen[k]) { seen[k] = 1; out.push(w); }
  });
  return out.slice(0, 8);
}

export const tagsLen = (list) => list.reduce((n, t) => n + t.length + (t.indexOf(" ") >= 0 ? 2 : 0) + 1, 0);

export function draftTags(m) {
  if (m.publish && Array.isArray(m.ai_tags) && m.ai_tags.length) return m.ai_tags;
  const list = [];
  (m.ai_tags || []).forEach((t) => list.push(String(t)));
  if (m.game) list.push(m.game);
  (m.topics || []).forEach((t) => list.push(cap(t)));
  words(cleanTitle(m.source_title, m.topics)).forEach((w) => list.push(w));
  if (m.channel) list.push(m.channel);
  ["Shorts", "Gaming", "Gameplay", "Funny moments", "Highlights"].forEach((t) => list.push(t));
  const seen = {}, out = [];
  list.forEach((t) => { const k = t.toLowerCase(); if (!seen[k] && tagsLen(out.concat([t])) <= 480) { seen[k] = 1; out.push(t); } });
  return out;
}

export function sourceLink(m) {
  try { const u = new URL(m.source); if (m.start != null) u.searchParams.set("t", Math.max(0, Math.floor(m.start)) + "s"); return u.toString(); }
  catch (e) { return m.source || ""; }
}

export function draftDesc(m, title, tags) {
  if (m.publish && m.ai_description) return m.ai_description;   // hook, summary, credit, link and hashtags are already in it
  const hook = title.replace(/\s*#Shorts\s*$/i, "").trim(), link = sourceLink(m);
  const pool = (m.game ? [m.game] : []).concat((m.topics || []).map(cap)).concat(tags).filter((t) => t !== "Shorts" && t !== "Gaming" && t !== "Gameplay");
  const seen = {}; let hs = [];
  pool.forEach((t) => { const h = "#" + t.replace(/[^A-Za-z0-9]/g, ""), k = h.toLowerCase(); if (h.length > 2 && !seen[k] && hs.length < (m.topics && m.topics.length >= 2 ? m.topics.length : 2)) { seen[k] = 1; hs.push(h); } });
  hs = hs.concat(["#Shorts", "#Gaming"]);
  const lines = [m.ai_description ? String(m.ai_description) : hook, ""];
  if (link) lines.push("Watch the full video: " + link);
  if (m.channel) lines.push("Original video by " + m.channel);
  lines.push(""); lines.push(hs.join(" "));
  return lines.join("\n");
}

export function parseTags(s) { return String(s).split(",").map((t) => t.trim()).filter(Boolean); }
