/* =========================================================
   article.js — 記事化（プロンプト / 正規化 / フォールバック）
   ========================================================= */
window.BS = window.BS || {};

BS.article = (function () {

  function prompt(ctx, rounds, analysis, personas) {
    var log = rounds.map(function (r) {
      return "## " + r.label + "\n" + r.items.map(function (it) {
        return "【" + it.name + "】\n" + it.blocks.map(function (b) { return b.label + "：" + b.text; }).join("\n");
      }).join("\n\n");
    }).join("\n\n");

    var analysisText = "";
    if (analysis) {
      analysisText = "\n【分析サマリー】\n" + (analysis.summary || "") +
        "\n課題: " + (analysis.issues || []).map(function (i) { return i.title; }).join(" / ") +
        "\n推奨案: " + (analysis.best && analysis.best.name ? analysis.best.name : "");
    }

    return [
      {
        role: "system",
        content: "あなたは Blue Stamp の編集者です。討論ログを、技術メディアに掲載できる水準の記事へ再構成します。主張の出所を人格に帰属させ、誇張せず、必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content: "議題: " + ctx.topic + (ctx.summary ? "\n議題サマリー: " + ctx.summary : "") +
          "\n\n【討論ログ】\n" + log + analysisText +
          "\n\n【執筆要件】\n" +
          "・title は問いの形（例：AIは農業の人手不足を解決できるのか？）。20〜40字。\n" +
          "・summary は 100〜300 字のエグゼクティブサマリー。結論を先に書く。\n" +
          "・keyPoints は 3〜5 件。討論で実際に争点になったことだけ。\n" +
          "・personaSummaries は討論に参加した全員分。point は 60〜120 字で、その人の立場が分かる要約。\n" +
          "・agreements は 2〜4 件、disagreements は 2〜4 件。討論で実際に対立した点のみ。\n" +
          "・conclusion は 150〜300 字。断定しすぎず、次に検証すべきことを含める。\n" +
          "・tags は 3〜5 個。日本語の短い名詞（例：農業DX、人手不足）。\n" +
          "・share.short は 120 字以内（ハッシュタグ込み）。share.thread は 3〜5 投稿の配列（各 130 字以内）。share.promo は 100 字以内で記事閲覧へ誘導する文。\n" +
          "・事実として確認できない数値を創作しない。\n\n" +
          "【出力JSON】\n" +
          '{"title":"","summary":"","keyPoints":[""],"personaSummaries":[{"name":"","role":"","point":""}],' +
          '"agreements":[""],"disagreements":[""],"conclusion":"","tags":[""],' +
          '"share":{"short":"","thread":[""],"promo":""}}'
      }
    ];
  }

  function str(v, fallback) {
    return (typeof v === "string" && v.trim()) ? v.trim() : (fallback || "");
  }

  function arr(v, max) {
    if (!Array.isArray(v)) return [];
    return v.filter(function (x) { return typeof x === "string" && x.trim(); })
      .map(function (x) { return x.trim(); }).slice(0, max || 12);
  }

  function normalize(raw, ctx, personas, rounds) {
    var r = raw || {};
    var names = (personas || []).map(function (p) { return p.name; });

    var summaries = Array.isArray(r.personaSummaries) ? r.personaSummaries : [];
    summaries = summaries.filter(function (s) { return s && s.name; }).map(function (s) {
      return {
        name: str(s.name),
        role: str(s.role, roleOf(names, s.name)),
        point: str(s.point)
      };
    });
    if (!summaries.length && rounds && rounds.length) {
      var first = rounds[0].items;
      summaries = first.map(function (it) {
        return { name: it.name, role: roleOf(names, it.name), point: it.blocks[0] ? it.blocks[0].text : "" };
      });
    }

    var share = r.share || {};
    return {
      title: str(r.title, defaultTitle(ctx)),
      summary: str(r.summary, ""),
      keyPoints: arr(r.keyPoints, 6),
      personaSummaries: summaries,
      agreements: arr(r.agreements, 5),
      disagreements: arr(r.disagreements, 5),
      conclusion: str(r.conclusion, ""),
      tags: arr(r.tags, 6),
      share: {
        short: str(share.short),
        thread: arr(share.thread, 6),
        promo: str(share.promo)
      }
    };
  }

  function roleOf(names, name) {
    return "";
  }

  function defaultTitle(ctx) {
    var t = str(ctx.topic, "議題");
    t = t.replace(/^https?:\/\/\S+/, "ニュース記事");
    return t.length > 26 ? t.slice(0, 26) + "…" : t;
  }

  /* LLM 失敗時でも記事を空にしないための決定論的フォールバック */
  function fallback(ctx, rounds, analysis, personas) {
    var issues = (analysis && analysis.issues) || [];
    var props = (analysis && analysis.proposals) || [];
    var best = (analysis && analysis.best) || {};

    var firstRound = (rounds && rounds[0] && rounds[0].items) || [];
    var summaries = (personas || []).map(function (p) {
      var said = firstRound.filter(function (it) { return it.name === p.name; })[0];
      var claim = said && said.blocks[0] ? said.blocks[0].text : (p.values || "");
      return { name: p.name, role: p.role, point: claim };
    });

    var lastRound = (rounds && rounds[rounds.length - 1] && rounds[rounds.length - 1].items) || [];
    var chairSeen = lastRound.filter(function (it) { return /議長/.test(it.name); })[0];
    var chairBlocks = chairSeen ? chairSeen.blocks : [];

    return {
      title: defaultTitle(ctx) + "はどこから変えられるのか？",
      summary: (analysis && analysis.summary) || (ctx.summary || ""),
      keyPoints: issues.map(function (i) { return i.title; }).slice(0, 5),
      personaSummaries: summaries,
      agreements: chairBlocks.filter(function (b) { return b.label === "合意"; }).map(function (b) { return b.text; }),
      disagreements: chairBlocks.filter(function (b) { return b.label === "対立"; }).map(function (b) { return b.text; }),
      conclusion: (analysis && analysis.summary) || "",
      tags: ["AI討論", (ctx.domain || "事業開発")].slice(0, 4),
      share: {
        short: "",
        thread: [],
        promo: ""
      },
      generatedFallback: true,
      recommendation: best.name ? "推奨案：" + best.name : "",
      proposals: props
    };
  }

  return { prompt: prompt, normalize: normalize, fallback: fallback };
})();
