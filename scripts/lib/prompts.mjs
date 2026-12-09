/* prompts.mjs — 要約 / 討論 / 記事 / 採点のプロンプト */

export const PERSONAS = [
  { name: "佐藤 一真", role: "農業研究者（施設園芸）", field: "作物生理・栽培管理",
    personality: "実測を重んじ、一般論を疑う", values: "再現性のある技術だけが現場に残る", style: "試験データと圃場の条件から語る", tone: "淡々と数字で語る" },
  { name: "高橋 実", role: "生産者代表（家族経営・15ha）", field: "水稲・露地野菜",
    personality: "現場の負荷に敏感。雇用人材の確保が最大の関心", values: "明日の作業が回ること", style: "作業時間と人手の制約から話す", tone: "率直で、できなさを具体的に言う" },
  { name: "石井 悠", role: "AI推進派（農業SaaS開発）", field: "画像認識・営農データ",
    personality: "技術の可能性を信じるが、導入コストに厳しい", values: "使われて初めて技術は価値になる", style: "導入効果と実装条件をセットで示す", tone: "前向きだが試算を添える" },
  { name: "遠藤 さやか", role: "経済学者", field: "産業構造・労働経済",
    personality: "構造から見る。個別事例の一般化を疑う", values: "インセンティブ設計が行動を変える", style: "マクロの制約からミクロの処方へ", tone: "冷静で断定的に構造を語る" },
  { name: "吉田 恵", role: "消費者代表（共働き世帯）", field: "食品購買・価格感度",
    personality: "生活実感を最優先。価格と手間を見る", values: "安全と手頃さの両立", style: "自分の買い物の場面で語る", tone: "生活者の言葉で話す" },
  { name: "森田 彩", role: "環境保護派（NGO政策担当）", field: "気候・生物多様性",
    personality: "外部コストを可視化する", values: "短期の効率より長期の持続性", style: "環境負荷と制度の隙間から指摘する", tone: "慎重で、トレードオフを明示する" }
];

const QUALITY = `【討論の質】
・安易な同調を禁止。賛成でも条件・例外を1つ付ける。
・根拠のない断言をしない。数値・制度名・現場の場面のいずれかに触れる。
・リスクと機会の両方に触れる。
・最後は「誰が・いつ・何を」まで具体化した提言で終える。`;

export function summaryPrompt(item) {
  return {
    system: "あなたは技術メディアの編集デスクです。RSS 記事のタイトルと要約だけを読み、本文を推測しすぎずに整理します。必ず JSON のみを出力します。",
    prompt: `タイトル: ${item.title}
配信元: ${item.feedName}
要約: ${item.summary || "（要約なし）"}

次の JSON を出力してください。
{"summary":"120〜220字の要約。事実と推測を区別する","keyPoints":["論点3件"],"stakeholders":["関係者3件"],"themes":["討論テーマ3件（問いの形・30字以内）"]}`,
    json: true,
    temperature: 0.4
  };
}

export function roundPrompt({ topic, summary, personas, prev, n, total }) {
  const roster = personas.map((p) =>
    `・${p.name}（${p.role}／${p.field}）\n  性格:${p.personality}\n  価値観:${p.values}\n  話し方:${p.style}／${p.tone}`).join("\n");
  const history = prev.map((r) => `### ${r.label}\n` + r.items.map((it) =>
    `【${it.name}】` + it.blocks.map((b) => `${b.label}：${b.text}`).join(" ")).join("\n")).join("\n\n");

  return {
    system: "あなたは Blue Stamp AI Council の討論シミュレーターです。人格を忠実に演じ分け、日本語で討論します。無難な合意に寄せないこと。",
    prompt: `【議題】${topic}
【要約】${summary}

【参加人格】
${roster}

${history ? `【これまでの討論】\n${history}\n\n` : ""}【Round ${n}/${total}】
${n === 1 ? "各人格が、本質だと思う点・自分の立場・実行可能な提言を述べる。最後に【議長】として対立点と合意点を整理する。"
  : n === total ? "各人格が結論を述べ、条件付きの合意または対立を明示する。最後に【議長】が合意点・対立点・次に検証すべきことを3文以内で整理する。"
  : "他の人格の具体的発言を最低1名は名前を挙げて参照し、足りない点を突く。賛同だけは禁止。"}

${QUALITY}

【出力形式（厳守）】
【人格名】
主張：…
根拠：…
リスク：…
機会：…
提言：…
各行1〜2文。前置き・見出し・箇条書き記号は書かない。`,
    temperature: 0.85
  };
}

export function articlePrompt({ topic, summary, rounds, personas }) {
  const log = rounds.map((r) => `## ${r.label}\n` + r.items.map((it) =>
    `【${it.name}】\n` + it.blocks.map((b) => `${b.label}：${b.text}`).join("\n")).join("\n\n")).join("\n\n");
  return {
    system: "あなたは Blue Stamp の編集者です。討論ログを技術メディア水準の記事に再構成します。主張は人格に帰属させ、事実を創作しません。必ず JSON のみを出力します。",
    prompt: `議題: ${topic}
要約: ${summary}

【討論ログ】
${log}

【執筆要件】
・title は問いの形。20〜40字。
・summary は100〜300字。結論を先に。
・overview は200〜400字。背景→争点→各立場→結論。
・keyPoints 3〜5件。実際に争われた点のみ。
・personaSummaries は参加全員。point は60〜120字。
・agreements 2〜4件、disagreements 2〜4件。
・conclusion 150〜300字。次に検証すべきことを含む。
・actions 3〜4件。「誰が・いつ・何を」まで。
・tags 3〜5個（日本語の短い名詞）。
・share.short 120字以内、thread 3〜5投稿（各130字以内）、promo 100字以内。
・確認できない数値は書かない。

【出力JSON】
{"title":"","summary":"","overview":"","keyPoints":[""],"personaSummaries":[{"name":"","role":"","point":""}],"agreements":[""],"disagreements":[""],"conclusion":"","actions":[""],"tags":[""],"share":{"short":"","thread":[""],"promo":""}}`,
    json: true,
    temperature: 0.55
  };
}

export function scorePrompt(article) {
  return {
    system: "あなたは技術メディアの編集長です。記事を5観点で厳しく採点します。必ず JSON のみを出力します。",
    prompt: `タイトル: ${article.title}
要約: ${article.summary}
概要: ${article.overview}
論点: ${(article.keyPoints || []).join(" / ")}
結論: ${article.conclusion}
提言: ${(article.actions || []).join(" / ")}

各0〜20点で採点。甘い点は付けない。
originality 独自性 / logic 論理性 / coverage 網羅性 / readability 読みやすさ / practicality 実用性
improvements は3件（各60字以内の修正指示）、verdict は40字以内。

{"originality":0,"logic":0,"coverage":0,"readability":0,"practicality":0,"improvements":[""],"verdict":""}`,
    json: true,
    temperature: 0.2
  };
}

export const FORMAT_KEYS = {
  "主張": "主張", "意見": "主張", "立場": "主張", "結論": "主張",
  "根拠": "根拠", "データ": "根拠", "リスク": "リスク", "懸念": "リスク",
  "機会": "機会", "提言": "提言", "提案": "提言",
  "合意": "合意", "対立": "対立"
};

export function parseUtterances(text) {
  const out = [];
  let cur = null;
  let block = null;
  const push = () => {
    if (cur && block && block.text.trim()) cur.blocks.push({ label: block.label, text: block.text.trim() });
    block = null;
  };
  for (const line of String(text || "").split("\n")) {
    const head = line.match(/^\s*[【\[]\s*(.+?)\s*[】\]]\s*(.*)$/);
    if (head) {
      push();
      cur = { name: head[1].trim(), blocks: [] };
      out.push(cur);
      if (head[2]?.trim()) block = { label: "主張", text: head[2] };
      continue;
    }
    if (!cur) continue;
    const m = line.match(/^\s*[>*・\-]?\s*([^\s：:]{1,6})\s*[：:]\s*(.*)$/);
    const key = m && FORMAT_KEYS[m[1]];
    if (key) { push(); block = { label: key, text: m[2] }; continue; }
    if (!block) block = { label: "主張", text: "" };
    block.text += (block.text ? "\n" : "") + line;
  }
  push();
  return out.filter((u) => u.name && u.blocks.length);
}
