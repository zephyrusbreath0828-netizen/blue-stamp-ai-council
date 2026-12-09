/* rss.mjs — 依存なし RSS / Atom / RDF パーサ */

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&([a-z]+);/gi, (m, k) => ENTITIES[k.toLowerCase()] ?? m);
}

export function stripHtml(s) {
  return decodeEntities(String(s || "").replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ").trim();
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"));
  if (!m) return "";
  return m[1];
}

function attr(xml, name, attrName) {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*\\b${attrName}=["']([^"']+)["'][^>]*>`, "i"));
  return m ? m[1] : "";
}

export function parseFeed(xml) {
  const blocks = [...String(xml).matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  const out = [];
  for (const b of blocks) {
    const title = stripHtml(tag(b, "title"));
    let link = stripHtml(tag(b, "link"));
    if (!link) link = attr(b, "link", "href");
    if (!link) link = stripHtml(tag(b, "guid")) || stripHtml(tag(b, "id"));
    if (!link) continue;
    const desc = stripHtml(tag(b, "description") || tag(b, "summary") || tag(b, "content"));
    const date = stripHtml(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
    out.push({
      title,
      link,
      summary: desc.slice(0, 800),
      publishedAt: date,
      hash: hash(link || title)
    });
  }
  return out.filter((x) => x.title);
}

export function hash(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export async function fetchFeed(url, timeoutMs = 20000) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "BlueStampCouncilBot/2.1 (+https://github.com/; RSS reader)",
      Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!/<rss|<feed|<rdf/i.test(text.slice(0, 1200))) throw new Error("RSS ではない応答");
  return text;
}
