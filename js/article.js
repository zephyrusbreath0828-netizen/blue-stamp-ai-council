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

    var verifText = "";
    if (ctx.sve && ctx.sve.verification) {
      var vv = ctx.sve.verification;
      verifText = "\n\n【情報源の信頼性（記事に必ず反映）】\n" +
        "字幕取得: " + (vv.subtitleSource || "貼り付け") + " / 言語: " + (vv.language || "ja") +
        "\n字幕校正: SVE 候補 " + (vv.candidateCount || 0) + " 件 / 採用 " + (vv.accepted || 0) + " 件 / 保留 " + (vv.held || 0) + " 件" +
        "\n音声照合: " + (vv.audioChecked ? "実施" : "未実施") + " / ユーザー確認: " + (vv.userConfirmed ? "あり" : "なし") +
        "\n未確認事項: " + ((vv.unverified || []).slice(0, 6).join(" / ") || "なし") +
        "\n動画: " + (vv.title || "") + " " + (vv.videoUrl || "");
    }

    var debate = ctx.debate;
    var extra = "";
    if (debate && debate.style === "heated") {
      extra = "\n\n【激論モードの追加要件】\n" +
        "・flashpoints は最も意見が分かれた争点を 2〜3 件（各 60〜120 字）。\n" +
        "・keyRebuttals は議論を深めた反論を 2〜3 件。「誰が誰に、何を突いたか」を明記。\n" +
        "・stanceShifts は討論前後で見解が変化した人格と理由（変化が無ければ空配列）。\n" +
        "・unresolved は合意に至らなかった論点 2〜4 件。\n" +
        "・reflection は討論全体を踏まえた総合考察（200〜350 字）。\n" +
        "・nextChecks は追加調査が必要な事項 2〜4 件。\n" +
        "・記事の冒頭または末尾に、架空のAI人格による討論であることを明示する一文を入れる（fictionalNote）。";
    }

    return [
      {
        role: "system",
        content: "あなたは Blue Stamp の編集者です。討論ログを、技術メディアに掲載できる水準の記事へ再構成します。主張の出所を人格に帰属させ、誇張せず、必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content: "議題: " + ctx.topic + (ctx.summary ? "\n議題サマリー: " + ctx.summary : "") +
          "\n\n【討論ログ】\n" + log + analysisText + verifText + extra +
          "\n\n【執筆要件】\n" +
          "・title は問いの形（例：AIは農業の人手不足を解決できるのか？）。20〜40字。\n" +
          "・summary は 100〜300 字のエグゼクティブサマリー。結論を先に書く。\n" +
          "・keyPoints は 3〜5 件。討論で実際に争点になったことだけ。\n" +
          "・personaSummaries は討論に参加した全員分。point は 60〜120 字で、その人の立場が分かる要約。\n" +
          "・agreements は 2〜4 件、disagreements は 2〜4 件。討論で実際に対立した点のみ。\n" +
          "・conclusion は 150〜300 字。断定しすぎず、次に検証すべきことを含める。\n" +
          "・overview は 200〜400 字の記事概要。背景 → 争点 → 各立場 → 結論の順で、初読者に通じる文章にする。\n" +
          "・actions は「誰が・いつ・何を」まで落とした行動 3〜4 件。討論に出た提言だけを書く。\n" +
          "・tags は 3〜5 個。日本語の短い名詞（例：農業DX、人手不足）。\n" +
          "・share.short は 120 字以内（ハッシュタグ込み）。share.thread は 3〜5 投稿の配列（各 130 字以内）。share.promo は 100 字以内で記事閲覧へ誘導する文。\n" +
          "・事実として確認できない数値を創作しない。\n" +
          "・sourceNote には情報源の信頼性（字幕取得方法・校正方法・音声照合の有無・未確認事項）を 80〜200 字で書く。\n" +
          "・字幕に基づく内容とAIによる考察は、読者が区別できる書き方にする。\n\n" +
          "【出力JSON】\n" +
          '{"title":"","summary":"","sourceNote":"","keyPoints":[""],"personaSummaries":[{"name":"","role":"","point":""}],' +
          '"agreements":[""],"disagreements":[""],"conclusion":"","overview":"","actions":[""],"tags":[""],' +
          '"share":{"short":"","thread":[""],"promo":""},' +
          '"flashpoints":[""],"keyRebuttals":[""],"stanceShifts":[""],"unresolved":[""],' +
          '"reflection":"","nextChecks":[""],"fictionalNote":""}'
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
      sourceNote: str(r.sourceNote, ""),
      flashpoints: arr(r.flashpoints, 4),
      keyRebuttals: arr(r.keyRebuttals, 4),
      stanceShifts: arr(r.stanceShifts, 6),
      unresolved: arr(r.unresolved, 5),
      reflection: str(r.reflection, ""),
      nextChecks: arr(r.nextChecks, 5),
      fictionalNote: str(r.fictionalNote, ""),
      keyPoints: arr(r.keyPoints, 6),
      personaSummaries: summaries,
      agreements: arr(r.agreements, 5),
      disagreements: arr(r.disagreements, 5),
      conclusion: str(r.conclusion, ""),
      overview: str(r.overview, str(r.summary, "")),
      actions: arr(r.actions, 5),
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
      overview: (analysis && analysis.summary) || (ctx.summary || ""),
      actions: issues.slice(0, 3).map(function (i) { return (i.solvability || i.title || "").slice(0, 90); }),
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

  /* ---------------- 記事品質評価 ---------------- */

  function scorePrompt(ctx, article) {
    var text = [
      "タイトル: " + (article.title || ""),
      "要約: " + (article.summary || ""),
      "論点: " + (article.keyPoints || []).join(" / "),
      "結論: " + (article.conclusion || ""),
      "提言: " + (article.disagreements || []).join(" / ")
    ].join("\n");

    return [
      {
        role: "system",
        content: "あなたは技術メディアの編集長です。記事を 5 観点で採点します。甘い点は付けず、改善点は具体的な作業に落とします。必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content: "議題: " + (ctx.topic || "") + "\n\n【記事】\n" + text +
          "\n\n【採点基準】各 0〜20 点。\n" +
          "・originality 独自性：他メディアの要約以上の視点があるか\n" +
          "・logic 論理性：主張と根拠が接続しているか\n" +
          "・coverage 網羅性：反対意見・リスク・制約に触れているか\n" +
          "・readability 読みやすさ：結論が先にあり、一文が短いか\n" +
          "・practicality 実用性：読者が明日取れる行動があるか\n" +
          "improvements は 3 件、各 60 字以内の具体的な修正指示。verdict は 40 字以内の総評。\n\n" +
          '{"originality":0,"logic":0,"coverage":0,"readability":0,"practicality":0,"improvements":[""],"verdict":""}'
      }
    ];
  }

  function clamp20(v) {
    var n = Math.round(Number(v) || 0);
    return Math.max(0, Math.min(20, n));
  }

  function normalizeScore(raw) {
    var r = raw || {};
    var parts = {
      originality: clamp20(r.originality),
      logic: clamp20(r.logic),
      coverage: clamp20(r.coverage),
      readability: clamp20(r.readability),
      practicality: clamp20(r.practicality)
    };
    var total = parts.originality + parts.logic + parts.coverage + parts.readability + parts.practicality;
    return Object.assign(parts, {
      total: total,
      improvements: arr(r.improvements, 4),
      verdict: str(r.verdict, ""),
      at: new Date().toISOString()
    });
  }

  /* API 失敗時でも採点カードを空にしない決定論的スコア */
  function fallbackScore(article) {
    var len = String(article.summary || "").length;
    var pts = (article.keyPoints || []).length;
    var dis = (article.disagreements || []).length;
    var base = 12;
    var score = {
      originality: base + Math.min(4, Math.round(pts / 2)),
      logic: base + (len > 120 ? 3 : 1) + (dis ? 1 : 0),
      coverage: base + Math.min(5, dis * 2),
      readability: base + (len >= 100 && len <= 320 ? 4 : 1),
      practicality: base + Math.min(4, Math.round((article.keyPoints || []).length))
    };
    score.total = score.originality + score.logic + score.coverage + score.readability + score.practicality;
    score.improvements = ["冒頭に結論を 1 文で置き、判断を先に示す", "反対意見の根拠を数値か事例で補強する", "提言を「誰が・いつ・何を」まで具体化する"];
    score.verdict = "構成は成立しています。根拠の具体性を上げると読み手の行動が変わります。";
    score.at = new Date().toISOString();
    return score;
  }

  return { prompt: prompt, normalize: normalize, fallback: fallback, scorePrompt: scorePrompt, normalizeScore: normalizeScore, fallbackScore: fallbackScore };
})();
