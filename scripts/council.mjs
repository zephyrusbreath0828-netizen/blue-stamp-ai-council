#!/usr/bin/env node
/* =========================================================
   council.mjs — RSS → 要約 → 討論 → 記事 → 採点 → 保存
   GitHub Actions 無料枠 + Gemini 無料枠だけで動作。
   Usage: node scripts/council.mjs [--dry] [--limit N]
   ========================================================= */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchFeed, parseFeed, hash } from "./lib/rss.mjs";
import { generate, parseJSON, hasKey, normalizeModel, DEFAULT_MODEL } from "./lib/gemini.mjs";
import { PERSONAS, summaryPrompt, roundPrompt, articlePrompt, scorePrompt, parseUtterances } from "./lib/prompts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const LIMIT = Number((args.includes("--limit") && args[args.indexOf("--limit") + 1]) || process.env.MAX_ITEMS || 1);
const MODEL = normalizeModel(process.env.GEMINI_MODEL || DEFAULT_MODEL);
const NOW = new Date().toISOString();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readJSON(rel, fallback) {
  try { return JSON.parse(await fs.readFile(path.join(ROOT, rel), "utf8")); }
  catch { return fallback; }
}

async function writeJSON(rel, data) {
  const file = path.join(ROOT, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function str(v, fb = "") { return typeof v === "string" && v.trim() ? v.trim() : fb; }
function arr(v, n = 6) {
  return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()).slice(0, n) : [];
}
function clamp20(v) { const n = Math.round(Number(v) || 0); return Math.max(0, Math.min(20, n)); }

function heuristicSummary(item) {
  const seed = (item.summary || item.title).replace(/\s+/g, " ").trim();
  const short = seed.slice(0, 180);
  return {
    summary: short || item.title,
    keyPoints: [item.title, "現場への影響", "制度・コストの制約"],
    stakeholders: ["生産者", "事業者", "利用者"],
    themes: [
      `${item.title.slice(0, 26)}は現場を変えるか？`,
      "導入コストと便益をどう配分するか",
      "誰が責任を持つべきか"
    ]
  };
}

function fallbackRound(topic, summary, personas, n, total) {
  const angles = [
    ["現場では人手と時間が最大の制約になる。", "作業時間の実測がない提案は定着しない。"],
    ["技術の効果は条件付きでしか出ない。", "導入効果を測る指標を先に決めるべきだ。"],
    ["コスト負担の配分が曖昧なままでは広がらない。", "補助依存は継続性を損なう。"],
    ["生活者の負担が増えるなら支持されない。", "価格と手間の両方で説明が必要だ。"],
    ["環境負荷の外部コストが見えていない。", "長期の持続性を評価軸に入れるべきだ。"]
  ];
  return personas.map((p, i) => ({
    name: p.name,
    blocks: [
      { label: "主張", text: `${topic}については、${angles[i % angles.length][0]}` },
      { label: "根拠", text: angles[i % angles.length][1] },
      { label: "リスク", text: "前提条件が揃わないまま導入すると、運用負荷だけが残る。" },
      { label: "機会", text: n === total ? "段階導入と評価設計をセットにすれば定着の余地がある。" : "小さく試して学ぶ余地はある。" },
      { label: "提言", text: `${p.role}の立場から、まず3か月の実証と指標の合意を提案する。` }
    ]
  })).concat(n === total ? [{
    name: "議長",
    blocks: [
      { label: "合意", text: "現場の負荷を測らずに導入を決めない、という点では一致した。" },
      { label: "対立", text: "コスト負担を誰が持つか、導入速度をどこまで上げるかで意見が分かれた。" }
    ]
  }] : []);
}

function fallbackArticle(ctx, personas) {
  const points = ctx.keyPoints?.length ? ctx.keyPoints : [ctx.topic];
  return {
    title: /[？?]$/.test(ctx.topic) ? ctx.topic : `${ctx.topic}はどこから変えられるのか？`,
    summary: ctx.summary,
    overview: `${ctx.summary}\n\n本稿では、現場・技術・制度・生活者・環境の各立場から議論した内容を整理する。結論は一つに収束していないが、導入前に測るべき指標と、負担の配分を決める必要性では一致した。`,
    keyPoints: points.slice(0, 5),
    personaSummaries: personas.map((p, i) => ({
      name: p.name, role: p.role,
      point: ["現場の作業時間を最優先に測るべきだと主張した。", "技術の効果は条件付きで、評価指標の事前合意が必要だと述べた。", "導入コストと便益の配分が曖昧だと指摘した。", "生活者の価格・手間の負担を軽視すべきでないと述べた。", "長期の環境負荷を評価軸に入れるべきだと主張した。", "段階導入と撤退条件の設計を提案した。"][i % 6]
    })),
    agreements: ["現場の負荷を測らずに導入を決めないこと", "評価指標を先に合意すること"],
    disagreements: ["コスト負担を誰が持つか", "導入速度と実証期間の取り方"],
    conclusion: "議論は導入の是非ではなく、条件設計に移っている。誰が負担し、何を測り、いつ撤退するかを先に決めることが、結果として定着率を高める。",
    actions: ["担当者は3か月の実証を設計し、作業時間とコストの指標を先に固定する", "現場代表が実証の評価会に参加し、撤退条件を事前に合意する", "制度側は補助の要件に継続性の評価を加える"],
    tags: ["AI討論", "RSS", ctx.domain || "社会課題"],
    share: {
      short: `${ctx.topic.slice(0, 60)}\nAI人格${personas.length}名が討論。結論は「導入の是非」ではなく条件設計に。`,
      thread: [`${ctx.topic}`, "現場・技術・制度・生活者・環境の5立場で討論しました。", "合意：負荷を測らずに導入を決めない。対立：コスト負担の配分。", "詳細は Blue Stamp AI Council で。"],
      promo: `新着：${ctx.topic.slice(0, 50)}。AI編集部の討論ノートを公開しました。`
    }
  };
}

function fallbackScore(article) {
  const len = String(article.summary || "").length;
  const s = {
    originality: 13 + Math.min(4, Math.round((article.keyPoints || []).length / 2)),
    logic: 13 + (len > 100 ? 3 : 1),
    coverage: 13 + Math.min(4, (article.disagreements || []).length * 2),
    readability: 14 + (len >= 100 && len <= 320 ? 3 : 0),
    practicality: 13 + Math.min(4, (article.actions || []).length)
  };
  s.total = s.originality + s.logic + s.coverage + s.readability + s.practicality;
  s.improvements = ["冒頭に結論を1文で置く", "反対意見の根拠を数値で補強する", "提言を担当者・期限まで具体化する"];
  s.verdict = "構成は成立。根拠の具体性を上げたい。";
  s.at = new Date().toISOString();
  return s;
}

function normalizeArticle(raw, ctx, personas) {
  const r = raw || {};
  const names = personas.map((p) => p.name);
  let ps = Array.isArray(r.personaSummaries) ? r.personaSummaries : [];
  ps = ps.filter((x) => x && x.name).map((x) => ({
    name: str(x.name), role: str(x.role, (personas.find((p) => p.name === x.name) || {}).role || ""), point: str(x.point)
  }));
  if (!ps.length) {
    ps = personas.map((p) => ({ name: p.name, role: p.role, point: "討論に参加し、自らの立場から条件とリスクを指摘した。" }));
  }
  const share = r.share || {};
  return {
    title: str(r.title, ctx.topic),
    summary: str(r.summary, ctx.summary),
    overview: str(r.overview, str(r.summary, ctx.summary)),
    keyPoints: arr(r.keyPoints, 6),
    personaSummaries: ps,
    agreements: arr(r.agreements, 5),
    disagreements: arr(r.disagreements, 5),
    conclusion: str(r.conclusion, ""),
    actions: arr(r.actions, 6),
    tags: arr(r.tags, 6),
    share: { short: str(share.short), thread: arr(share.thread, 6), promo: str(share.promo) },
    personaNames: names
  };
}

async function main() {
  const feedsCfg = await readJSON("config/feeds.json", { feeds: [] });
  const personasCfg = await readJSON("config/personas.json", { personas: PERSONAS });
  const personas = (personasCfg.personas || PERSONAS).slice(0, 6);
  const seenData = await readJSON("data/seen.json", { seen: {} });
  const seen = seenData.seen || {};
  const store = await readJSON("data/articles.json", { generatedAt: null, articles: [] });
  const articles = store.articles || [];

  const feeds = (feedsCfg.feeds || []).filter((f) => f.enabled !== false);
  console.log(`feeds=${feeds.length} mode=${DRY ? "dry" : "live"} model=${MODEL} limit=${LIMIT}`);

  const fresh = [];
  const errors = [];
  for (const feed of feeds) {
    try {
      const xml = await fetchFeed(feed.url);
      const items = parseFeed(xml).map((it) => ({
        ...it, feedId: feed.id, feedName: feed.name, category: feed.category || ""
      }));
      for (const it of items) {
        const key = it.hash || hash(it.link);
        if (seen[key]) continue;
        seen[key] = NOW;
        fresh.push(it);
      }
      console.log(`ok ${feed.name}: ${items.length} items`);
    } catch (err) {
      errors.push({ feed: feed.name, message: err.message });
      console.warn(`ng ${feed.name}: ${err.message}`);
    }
  }

  const picked = fresh.slice(0, LIMIT);
  console.log(`fresh=${fresh.length} picked=${picked.length}`);
  if (errors.length) console.log("feed errors:", JSON.stringify(errors));

  if (!picked.length) {
    await writeJSON("data/seen.json", { seen, updatedAt: NOW });
    console.log("no new items");
    return;
  }

  if (!DRY && !hasKey()) {
    await writeJSON("data/seen.json", { seen, updatedAt: NOW });
    throw new Error("GEMINI_API_KEY が未設定です（GitHub Secrets に登録してください）");
  }

  let seq = articles.reduce((m, a) => Math.max(m, Number(a.seq) || 0), 0);

  for (const item of picked) {
    seq += 1;
    const serial = `BS-${String(seq).padStart(4, "0")}`;
    const started = Date.now();
    console.log(`\n=== ${serial} ${item.title}`);

    let summary = heuristicSummary(item);
    if (!DRY) {
      try {
        const t = await generate({ ...summaryPrompt(item), model: MODEL });
        summary = { ...summary, ...(parseJSON(t) || {}) };
      } catch (e) { console.warn("summary fallback:", e.message); }
      await sleep(1200);
    }

    const topic = (summary.themes && summary.themes[0]) || item.title;
    const ctx = { topic, title: item.title, summary: summary.summary, keyPoints: summary.keyPoints, domain: item.category };

    const rounds = [];
    for (let n = 1; n <= 3; n++) {
      const label = n === 1 ? "初期意見" : n === 2 ? "反論・補足" : "結論整理";
      let items;
      if (DRY) {
        items = fallbackRound(topic, summary.summary, personas, n, 3);
      } else {
        try {
          const text = await generate({
            ...roundPrompt({ topic, summary: summary.summary, personas, prev: rounds, n, total: 3 }),
            model: MODEL,
            maxOutputTokens: 3000
          });
          items = parseUtterances(text);
        } catch (e) {
          console.warn(`round ${n} fallback:`, e.message);
          items = fallbackRound(topic, summary.summary, personas, n, 3);
        }
        await sleep(1200);
      }
      if (!items.length) items = fallbackRound(topic, summary.summary, personas, n, 3);
      rounds.push({ n, label, items });
    }

    let article = fallbackArticle(ctx, personas);
    if (!DRY) {
      try {
        const t = await generate({ ...articlePrompt({ topic, summary: summary.summary, rounds, personas }), model: MODEL, maxOutputTokens: 6000 });
        article = normalizeArticle(parseJSON(t), ctx, personas);
      } catch (e) { console.warn("article fallback:", e.message); }
      await sleep(1200);
    }

    let score = fallbackScore(article);
    if (!DRY) {
      try {
        const t = await generate({ ...scorePrompt(article), model: MODEL, maxOutputTokens: 1200 });
        const r = parseJSON(t) || {};
        const parts = {
          originality: clamp20(r.originality), logic: clamp20(r.logic), coverage: clamp20(r.coverage),
          readability: clamp20(r.readability), practicality: clamp20(r.practicality)
        };
        score = {
          ...parts,
          total: Object.values(parts).reduce((a, b) => a + b, 0),
          improvements: arr(r.improvements, 4),
          verdict: str(r.verdict),
          at: new Date().toISOString()
        };
      } catch (e) { console.warn("score fallback:", e.message); }
    }

    const record = {
      id: serial,
      seq,
      serial,
      permalink: serial,
      title: article.title,
      topic,
      domain: item.category || "RSS",
      summary: article.summary,
      overview: article.overview,
      keyPoints: article.keyPoints,
      personaSummaries: article.personaSummaries,
      agreements: article.agreements,
      disagreements: article.disagreements,
      conclusion: article.conclusion,
      actions: article.actions,
      tags: article.tags,
      share: article.share,
      source: {
        title: item.title,
        publisher: item.feedName,
        url: item.link,
        publishedAt: item.publishedAt,
        retrievedAt: NOW,
        via: "RSS"
      },
      status: "draft",
      origin: "actions",
      score,
      revisions: [{ at: NOW, note: "RSS から自動生成", model: DRY ? "dry-run" : MODEL }],
      createdAt: NOW,
      updatedAt: NOW,
      meta: {
        model: DRY ? "dry-run" : MODEL,
        rounds: 3,
        personaCount: personas.length,
        mode: "standard",
        durationMs: Date.now() - started,
        dryRun: DRY
      }
    };

    articles.push(record);
    console.log(`done ${serial} score=${score.total} title=${article.title}`);
  }

  const sorted = articles.sort((a, b) => (Number(b.seq) || 0) - (Number(a.seq) || 0)).slice(0, 200);
  await writeJSON("data/articles.json", { generatedAt: NOW, count: sorted.length, articles: sorted });
  await writeJSON("data/seen.json", { seen, updatedAt: NOW });
  console.log(`\nsaved articles=${sorted.length}`);
}

main().catch((err) => {
  console.error("FATAL:", err.message);
  process.exit(1);
});
