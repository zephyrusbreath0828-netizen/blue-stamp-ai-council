/* =========================================================
   news.js — ニュースURL解析（取得 / 本文抽出 / AI要約 / テーマ生成）
   本文はメモリ上でのみ扱い、保存しない（著作権配慮）。
   ========================================================= */
window.BS = window.BS || {};

BS.news = (function () {
  var MAX_CHARS = 12000;
  var FETCH_TIMEOUT = 20000;

  /* CORS プロキシ。直 fetch が通るサイトはそのまま、通らなければ順に試す */
  var PROXIES = [
    { id: "direct", label: "直接取得", build: function (u) { return u; } },
    { id: "allorigins", label: "AllOrigins", build: function (u) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(u); } },
    { id: "codetabs", label: "CodeTabs", build: function (u) { return "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u); } },
    { id: "corsproxy", label: "corsproxy.io", build: function (u) { return "https://corsproxy.io/?url=" + encodeURIComponent(u); } }
  ];

  var ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", yen: "¥", hellip: "…", mdash: "—", ndash: "–", laquo: "«", raquo: "»" };

  function decode(s) {
    return String(s || "")
      .replace(/&#x([0-9a-f]+);/gi, function (_, h) { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ""; } })
      .replace(/&#(\d+);/g, function (_, d) { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return ""; } })
      .replace(/&([a-z]+);/gi, function (m, n) { return ENT[n.toLowerCase()] !== undefined ? ENT[n.toLowerCase()] : m; });
  }

  function normalizeUrl(raw) {
    var v = String(raw || "").trim();
    if (!v) return { ok: false, error: "URL を入力してください。" };
    if (!/^https?:\/\//i.test(v)) {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return { ok: false, error: "http / https の URL のみ対応しています。" };
      v = "https://" + v;
    }
    var u;
    try { u = new URL(v); } catch (e) { return { ok: false, error: "URL の形式が正しくありません。" }; }
    if (!/^https?:$/.test(u.protocol)) return { ok: false, error: "http / https の URL のみ対応しています。" };
    return { ok: true, url: u.href, host: u.hostname.replace(/^www\./, "") };
  }

  function hostLabel(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }

  function metaTags(html) {
    var out = {};
    var re = /<meta\b([^>]*)\/?>/gi, m;
    while ((m = re.exec(html))) {
      var attrs = m[1];
      var key = (attrs.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
      var val = (attrs.match(/content\s*=\s*["']([\s\S]*?)["']/i) || [])[1];
      if (key && val) out[key.toLowerCase()] = decode(val).trim();
    }
    return out;
  }

  function jsonLd(html) {
    var re = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, m, found = [];
    while ((m = re.exec(html))) {
      try {
        var data = JSON.parse(m[1].trim());
        var list = Array.isArray(data) ? data : (data["@graph"] || [data]);
        list.forEach(function (o) { if (o && typeof o === "object") found.push(o); });
      } catch (e) {}
    }
    return found;
  }

  function pickLd(nodes, keys) {
    for (var i = 0; i < nodes.length; i++) {
      for (var k = 0; k < keys.length; k++) {
        var v = nodes[i][keys[k]];
        if (typeof v === "string" && v.trim()) return v.trim();
        if (v && typeof v === "object" && typeof v.name === "string") return v.name;
      }
    }
    return "";
  }

  function bodyText(html) {
    var src = html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|iframe|form|nav|footer|aside|header)\b[\s\S]*?<\/\1>/gi, " ");

    var article = src.match(/<article\b[\s\S]*?<\/article>/i);
    var main = src.match(/<main\b[\s\S]*?<\/main>/i);
    var body = src.match(/<body\b[\s\S]*?<\/body>/i);
    var block = (article && article[0].length > 600 ? article[0] : (main && main[0].length > 600 ? main[0] : (body ? body[0] : src)));

    block = block
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ");

    var text = decode(block)
      .replace(/[ \t\u3000]+/g, " ")
      .split("\n")
      .map(function (l) { return l.trim(); })
      .filter(function (l) { return l.length >= 8 && !/^(advertisement|広告|関連記事|シェアする|この記事を)/.test(l); });

    /* 同じ行の繰り返しを除去 */
    var seen = {}, out = [];
    text.forEach(function (l) {
      var k = l.slice(0, 60);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(l);
    });
    return out.join("\n").slice(0, MAX_CHARS);
  }

  function metaFromHTML(html, url) {
    if (!html || html.length < 200) throw new Error("ページ本文を取得できませんでした（空のレスポンス）。");
    var meta = metaTags(html);
    var lds = jsonLd(html);

    var title = meta["og:title"] || meta["twitter:title"] || pickLd(lds, ["headline", "name"]) ||
      decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "") ||
      decode((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || "");

    var publisher = meta["og:site_name"] || pickLd(lds, ["publisher"]) || hostLabel(url);
    var published = meta["article:published_time"] || meta["datepublished"] || meta["pubdate"] ||
      meta["og:article:published_time"] || pickLd(lds, ["datePublished"]) || "";

    var desc = meta["og:description"] || meta["description"];
    var text = bodyText(html);

    return {
      url: url,
      host: hostLabel(url),
      title: String(title || "").replace(/\s*[|｜\-–—]\s*[^|｜\-–—]{1,30}$/, "").trim().slice(0, 160),
      publisher: String(publisher || "").trim().slice(0, 60),
      publishedAt: String(published || "").trim().slice(0, 40),
      description: String(desc || "").trim().slice(0, 400),
      text: text,
      chars: text.length
    };
  }

  function fetchWithTimeout(url, ms, signal) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, ms);
    if (signal) signal.addEventListener("abort", function () { ctl.abort(); });
    return fetch(url, { signal: ctl.signal, headers: { Accept: "text/html,application/xhtml+xml" } })
      .then(function (res) {
        clearTimeout(timer);
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.text();
      })
      .catch(function (e) { clearTimeout(timer); throw e; });
  }

  /* 取得：プロキシを順に試し、最初に本文らしき HTML が返ったものを採用 */
  async function fetchArticle(url, opts) {
    var o = opts || {};
    var errors = [];
    for (var i = 0; i < PROXIES.length; i++) {
      var p = PROXIES[i];
      if (o.skipDirect && p.id === "direct") continue;
      try {
        var html = await fetchWithTimeout(p.build(url), o.timeout || FETCH_TIMEOUT, o.signal);
        if (!html || html.length < 500) throw new Error("本文が短すぎます（" + (html ? html.length : 0) + " 文字）");
        var meta = metaFromHTML(html, url);
        if (!meta.text || meta.text.length < 120) throw new Error("本文を抽出できませんでした");
        meta.via = p.label;
        return meta;
      } catch (e) {
        errors.push(p.label + "：" + (e && e.message ? e.message : "失敗"));
      }
    }
    var err = new Error("記事を取得できませんでした。サイト側の制限か、ネットワークの制約が考えられます。");
    err.detail = errors;
    throw err;
  }

  /* ---------------- 要約 ---------------- */

  function summaryPrompt(meta) {
    return [
      {
        role: "system",
        content: "あなたは Blue Stamp の編集デスクです。ニュース記事の本文を読み、討論の題材になる形に整理します。本文の丸写し・長文引用はせず、要約と分析に留めます。必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content: "【記事】\nタイトル: " + meta.title + "\n発行元: " + meta.publisher +
          "\n公開日: " + (meta.publishedAt || "不明") + "\nURL: " + meta.url +
          "\n\n【本文（抜粋）】\n" + (meta.text || meta.description || "") +
          "\n\n【作成要件】\n" +
          "・summary は 120〜220 字。何が起きたか、なぜ重要かを先に書く。\n" +
          "・points は 3〜5 件。記事に書かれている事実のみ。\n" +
          "・issues は 2〜4 件。この記事が示す課題（導入障壁・副作用を含む）。\n" +
          "・opportunities は 2〜3 件。機会。\n" +
          "・angles は 3〜4 件。想定される賛否の論点（賛成側の言い分／反対側の言い分が想像できる形）。\n" +
          "・themes は 3 件。討論テーマの候補。title は 20 字以内の名詞句、question は「〜できるか」の問いの形。\n" +
          "・記事にない数値や固有名詞を追加しない。\n\n" +
          "【出力JSON】\n" +
          '{"summary":"","points":[""],"issues":[""],"opportunities":[""],"angles":[""],' +
          '"themes":[{"title":"","question":""}]}'
      }
    ];
  }

  function strArr(v, max) {
    if (!Array.isArray(v)) return [];
    return v.filter(function (x) { return typeof x === "string" && x.trim(); })
      .map(function (x) { return x.trim(); }).slice(0, max || 6);
  }

  function normalizeSummary(raw, meta) {
    var r = raw || {};
    var themes = Array.isArray(r.themes) ? r.themes.filter(function (t) { return t && (t.question || t.title); }).slice(0, 4).map(function (t) {
      return { title: String(t.title || "").slice(0, 40), question: String(t.question || t.title || "").slice(0, 80) };
    }) : [];
    if (!themes.length) themes = fallbackSummary(meta).themes;

    return {
      summary: String(r.summary || "").trim() || meta.description || "",
      points: strArr(r.points, 6),
      issues: strArr(r.issues, 5),
      opportunities: strArr(r.opportunities, 4),
      angles: strArr(r.angles, 5),
      themes: themes
    };
  }

  function fallbackSummary(meta) {
    var base = String(meta.title || "この記事").replace(/[?？!！。]+$/, "");
    var short = base.length > 20 ? base.slice(0, 20) + "…" : base;
    var desc = meta.description || (meta.text || "").split("\n").slice(0, 3).join(" ").slice(0, 220);
    return {
      summary: desc || (base + "についての報道です。本文の取得に制限があるため、見出しと要約のみを扱います。"),
      points: [],
      issues: ["導入・継続のコストを誰が負担するのか", "現場の運用負荷と学習コスト"],
      opportunities: ["既存業務のうち、繰り返し作業の置き換えから始められる"],
      angles: ["期待する側：人手不足の解消につながる", "慎重な側：コストと効果の検証が不十分"],
      themes: [
        { title: short, question: short + "はどこまで現実的か？" },
        { title: "導入コストと効果", question: "コストに見合う成果は出せるのか？" },
        { title: "現場の受容性", question: "現場は新しい仕組みを受け入れられるのか？" }
      ]
    };
  }

  /* サンプル（キー・ネットワーク不要の確認用） */
  function demo(url) {
    return {
      url: url || "https://example.com/news/agri-ai-robot",
      host: "example.com",
      title: "AI農業ロボット導入拡大、人手不足の現場で何が変わるのか",
      publisher: "サンプル・ニュース",
      publishedAt: new Date().toISOString().slice(0, 10),
      description: "収穫期の人手不足を受け、AI農業ロボットの導入が拡大している。導入コストと運用ノウハウの不足が課題として指摘される。",
      text: "",
      chars: 0,
      via: "サンプル",
      demo: true
    };
  }

  return {
    PROXIES: PROXIES,
    normalizeUrl: normalizeUrl,
    hostLabel: hostLabel,
    metaFromHTML: metaFromHTML,
    fetchArticle: fetchArticle,
    summaryPrompt: summaryPrompt,
    normalizeSummary: normalizeSummary,
    fallbackSummary: fallbackSummary,
    demo: demo,
    NOTICE: "本文は保存せず、要約・分析・出典情報のみを保存します。"
  };
})();
