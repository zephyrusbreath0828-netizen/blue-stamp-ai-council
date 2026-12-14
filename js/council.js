/* =========================================================
   council.js — 討論エンジン（プロンプト / 発言パーサ）
   ========================================================= */
window.BS = window.BS || {};

BS.council = (function () {
  var MODES = {
    quick: { id: "quick", label: "クイック討論", rounds: 1, note: "1ラウンドで要点だけ" },
    standard: { id: "standard", label: "標準討論", rounds: 3, note: "初期意見 → 反論 → 結論" },
    deep: { id: "deep", label: "詳細分析", rounds: 5, note: "検証と優先順位まで踏み込む" },
    custom: { id: "custom", label: "カスタム討論", rounds: 4, note: "ラウンド数を指定" }
  };

  function roundsFor(mode, customRounds) {
    if (mode === "custom") return Math.max(1, Math.min(7, Number(customRounds) || 4));
    return (MODES[mode] || MODES.standard).rounds;
  }

  /* 1ラウンドあたりの生成時間の目安（秒） */
  function estimate(rounds, people) {
    var perRound = 13 + people * 2.4;
    var total = Math.round(rounds * perRound + 14);
    if (rounds >= 4) total = Math.round(total * 1.12);
    return total;
  }

  var PRICE = { input: 0.4 / 1000000, output: 1.6 / 1000000 };

  /* 推定トークンとコスト（gpt-4.1-mini: 入力 $0.40 / 出力 $1.60 per 1M） */
  function cost(rounds, people) {
    var inTok = 0, outTok = 0;
    for (var n = 1; n <= rounds; n++) {
      inTok += 900 + 380 * (n - 1) + 150 * people;
      outTok += 170 * people + 120;
    }
    inTok += 2600 + 3600 + 700;      /* 分析 / 記事化 / 品質評価 */
    outTok += 1300 + 1500 + 520;
    var usd = inTok * PRICE.input + outTok * PRICE.output;
    return { calls: rounds + 3, inTok: Math.round(inTok), outTok: Math.round(outTok), usd: usd };
  }

  function fmtDuration(sec) {
    if (sec < 60) return "約 " + sec + " 秒";
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return "約 " + m + " 分" + (s ? " " + s + " 秒" : "");
  }

  /* ---------------- prompts ---------------- */

  function topicBlock(ctx) {
    if (ctx.sve && ctx.sve.material) {
      var sv = ctx.sve, vid = sv.video || {};
      return "【動画資料（字幕校正済み / SVE）】\n" +
        "タイトル: " + (vid.title || "不明") + "\nチャンネル: " + (vid.channel || "不明") +
        (vid.url ? "\nURL: " + vid.url : "") + (vid.publishedAt ? "\n公開日: " + vid.publishedAt : "") +
        "\n字幕: " + (vid.sourceType || "貼り付け") + " / 音声照合: " + (sv.audioChecked ? "実施" : "未実施") +
        "\n討論可否: " + (sv.gate || "conditional") + "\n\n" + sv.material +
        "\n\n【討論テーマ】\n" + ctx.topic +
        "\n\n【信頼性ルール（全人格に適用・厳守）】\n" +
        "1. 元動画の主張を無条件に事実と認定しない。\n" +
        "2. 推定校正を確定情報として扱わない。\n" +
        "3. 不確実な数値を根拠に断定しない。\n" +
        "4. 動画の主張と自分自身の意見を区別して述べる。\n" +
        "5. 根拠が不足する場合は「根拠不足」と明示する。\n" +
        "6. 異なる立場から建設的に討論する。\n" +
        "7. 確認できない情報を創作しない。\n" +
        "（字幕は音声確認前のテキスト。数値・単位・否定表現は特に慎重に扱うこと）";
    }
    if (ctx.file) {
      var f = ctx.file;
      return "【アップロード資料】\nファイル名: " + (f.name || "") +
        "\n種類: " + (f.typeLabel || f.ext || "") +
        (f.pages ? "\nページ数: " + f.pages : "") +
        (f.slides ? "\nスライド数: " + f.slides : "") +
        (f.rows ? "\nデータ規模: " + f.rows + " 行 × " + (f.cols || "?") + " 列" : "") +
        "\n\n【資料の要約】\n" + (ctx.summary || "") +
        ((f.points || []).length ? "\n\n【主要論点】\n" + f.points.map(function (p, i) { return (i + 1) + ". " + p; }).join("\n") : "") +
        "\n\n【討論テーマ】\n" + ctx.topic +
        "\n（資料に書かれていない数値・固有名詞を創作しない。資料の範囲で議論すること）";
    }
    if (ctx.source && ctx.source.url) {
      return "【題材ニュース】\nタイトル: " + (ctx.source.title || "") +
        "\n発行元: " + (ctx.source.publisher || "") + "\nURL: " + ctx.source.url +
        "\n\n【記事の要約（本文の転載ではなく要約）】\n" + (ctx.summary || "") +
        "\n\n【討論テーマ】\n" + ctx.topic +
        "\n（記事本文の丸写し・長文引用は禁止。要約と分析・批評に留めること）";
    }
    if (ctx.mode === "url") {
      return "対象のニュース記事 URL: " + ctx.topic +
        "\n（本文は取得していません。URL と一般的な文脈から主題を推定し、断定できない点は「推定」として扱うこと）";
    }
    if (ctx.mode === "text") {
      return "以下はニュース本文です。\n---\n" + ctx.topic + "\n---";
    }
    return "テーマ: " + ctx.topic;
  }

  function personaBuildPrompt(ctx, count) {
    return [
      {
        role: "system",
        content: "あなたは Blue Stamp AI Council の議長AIです。ニュースやテーマを読み、建設的な論争が成立する専門家人格を設計します。必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content: topicBlock(ctx) +
          "\n\n【設計要件】\n" +
          "・人格は " + count + " 名。立場と利害がぶつかる組み合わせにする（現場 / 専門家 / 経営 / 制度 / 利用者 / 投資家 など）。\n" +
          "・社会課題が主題なら、当事者（生活者・利用者）を最低 1 名含める。\n" +
          "・安易に同調しないよう、価値観と重視する証拠を互いにずらす。\n" +
          "・名前は日本語のフルネーム。role は所属や経験年数まで具体的に。\n" +
          "・各項目は簡潔に。personality は性格、style は議論スタイル、values は価値観、evidence は重視する評価軸、tone は発言トーン（例：淡々と数字で語る）。\n\n" +
          "【出力JSON】\n" +
          '{"summary":"議題の要約120〜200字","domain":"分野名（例：農業DX）",' +
          '"personas":[{"name":"","role":"","expertise":"","personality":"","style":"","values":"","evidence":"","tone":""}]}'
      }
    ];
  }

  function rosterText(personas) {
    return personas.map(function (p) {
      var lines = ["・" + p.name + "（" + p.role + "／" + p.expertise + "）"];
      if (p.personality) lines.push("  性格: " + p.personality);
      if (p.style) lines.push("  議論スタイル: " + p.style);
      if (p.values) lines.push("  価値観: " + p.values);
      if (p.tone) lines.push("  発言トーン: " + p.tone);
      if (p.evidence) lines.push("  重視する評価軸: " + p.evidence);
      return lines.join("\n");
    }).join("\n");
  }

  var FORMAT_RULES =
    "【出力形式（厳守）】\n" +
    "各人格について、必ず次の形式で書く。\n" +
    "【人格名】\n" +
    "主張：…\n" +
    "根拠：…\n" +
    "リスク：…\n" +
    "機会：…\n" +
    "提言：…\n\n" +
    "・人格名は付与された名前をそのまま使う。\n" +
    "・各行は 1〜2 文。ラベルは指定の 5 種類のみ（主張／根拠／リスク／機会／提言）。\n" +
    "・前置き、見出し、箇条書き記号、地の文は書かない。\n" +
    "・抽象論を禁止する。現場の具体的な場面、数値、制約、制度名のいずれかに必ず触れる。";

  var QUALITY_RULES =
    "【討論の質の要件】\n" +
    "・安易な同調を禁止する。誰も反対しない結論は討論ではない。\n" +
    "・必ず根拠を示す。根拠のない断言、根拠のない反論は書かない。\n" +
    "・賛成する場合も、条件・前提・例外を 1 つは付ける。\n" +
    "・リスクと機会の両方に触れる（片方だけの議論は評価しない）。\n" +
    "・最後に実行可能な提言で終える。誰が、いつ、何をするところまで具体化する。";

  function roundBrief(n, total) {
    if (total === 1) {
      return "【Round 1：要点整理】\n各人格が、議題の本質・自分の立場・実行可能な提言を短く述べる。最後に【議長】として、対立点と合意点を 2〜3 文で整理する。";
    }
    if (n === 1) {
      return "【Round 1：初期意見】\n議題のどこが本質か、自分の立場から見える事実とともに述べる。まだ他人格の意見は参照できない。";
    }
    if (n === 2) {
      return "【Round 2：反論と補足】\n他の人格の具体的な発言を最低 1 名は名前を挙げて参照し、同意しつつ足りない点を突く。賛同だけの回答は禁止。";
    }
    if (n === total && total >= 5) {
      return "【最終ラウンド：提言の確定】\nここまでの議論を踏まえ、実行可能な提言を優先順位つきで述べる。最後に【議長】として、合意点・対立点・次に検証すべきことを 3 文以内で整理する。";
    }
    if (n === total) {
      return "【Round " + n + "：結論整理】\n自分の立場からの結論を述べる。最後に【議長】として、合意点と対立点を 3 文以内で整理する。";
    }
    if (n === total - 1) {
      return "【Round " + n + "：実行可能性の検証】\nここまでの提案に対して、コスト・運用負荷・失敗しやすい条件を具体的に指摘し、修正案を出す。";
    }
    return "【Round " + n + "：論点の深化】\n直前の議論で残った論点を選び、根拠を追加して掘り下げる。新しい事実か、新しい制約を必ず 1 つ加える。";
  }

  function roundPrompt(ctx, personas, prevRounds, n, total) {
    var history = prevRounds.map(function (r) {
      return "### " + r.label + "\n" + r.items.map(function (it) {
        return "【" + it.name + "】" + it.blocks.map(function (b) { return b.label + "：" + b.text; }).join(" ");
      }).join("\n");
    }).join("\n\n");

    return [
      {
        role: "system",
        content: "あなたは Blue Stamp AI Council の討論シミュレーターです。与えられた人格を忠実に演じ分け、日本語で討論します。人格の立場を保ち、無難な合意に寄せないこと。"
      },
      {
        role: "user",
        content: topicBlock(ctx) +
          "\n\n【議題サマリー】\n" + (ctx.summary || "") +
          "\n\n【参加人格】\n" + rosterText(personas) +
          "\n\n" + (history ? "【これまでの討論】\n" + history + "\n\n" : "") +
          roundBrief(n, total) + "\n\n" + QUALITY_RULES + "\n\n" + FORMAT_RULES
      }
    ];
  }

  function analysisPrompt(ctx, rounds) {
    var log = rounds.map(function (r) {
      return "## " + r.label + "\n" + r.items.map(function (it) {
        return "【" + it.name + "】\n" + it.blocks.map(function (b) { return b.label + "：" + b.text; }).join("\n");
      }).join("\n\n");
    }).join("\n\n");

    return [
      {
        role: "system",
        content: "あなたは Blue Stamp の事業開発責任者です。討論ログから課題を構造化し、実装可能なアプリ案を厳しく評価します。必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content: topicBlock(ctx) + "\n\n【討論ログ】\n" + log +
          "\n\n【分析要件】\n" +
          "・issues は 3 件。現場で観測できる課題に限定し、cause / impact / solvability を具体的に書く。\n" +
          "・proposals は 3 件。討論の論点を最低 1 つずつ反映する。\n" +
          "・features は動詞で始まる 3 項目。effect は定量的な見込み。\n" +
          "・scores は 5 項目 0〜100 の整数。案ごとに強み弱みをはっきり差をつける（40〜90）。\n" +
          "・best は最も実現価値が高い案の index（0〜2）と理由・想定ユーザー・実装難易度・開発優先度。\n\n" +
          "【出力JSON】\n" +
          '{"summary":"","issues":[{"title":"","detail":"","cause":"","impact":"","solvability":""}],' +
          '"proposals":[{"name":"","summary":"","target":"","features":["","",""],"effect":"",' +
          '"scores":{"market":0,"feasibility":0,"revenue":0,"social":0,"uniqueness":0}}],' +
          '"best":{"index":0,"reason":"","target":"","difficulty":"","priority":""}}'
      }
    ];
  }

  /* ---------------- parser ---------------- */

  var KEYS = {
    "主張": "主張", "意見": "主張", "立場": "主張", "結論": "主張",
    "根拠": "根拠", "データ": "根拠", "証拠": "根拠", "事実": "根拠",
    "リスク": "リスク", "懸念": "リスク", "危険": "リスク",
    "機会": "機会", "チャンス": "機会", "効果": "機会",
    "提言": "提言", "提案": "提言", "改善": "提言", "実行": "提言",
    "反論": "反論", "補足": "補足",
    "合意": "合意", "合意点": "合意", "一致": "合意",
    "対立": "対立", "対立点": "対立", "相違": "対立"
  };

  function parseUtterances(text) {
    var lines = String(text || "").split("\n");
    var out = [];
    var cur = null;
    var block = null;

    function pushBlock() {
      if (cur && block && block.text.trim()) {
        cur.blocks.push({ label: block.label, text: block.text.trim() });
      }
      block = null;
    }

    lines.forEach(function (line) {
      var head = line.match(/^\s*[【\[]\s*(.+?)\s*[】\]]\s*(.*)$/);
      if (head) {
        pushBlock();
        cur = { name: head[1].trim(), blocks: [] };
        out.push(cur);
        if (head[2] && head[2].trim()) {
          block = { label: "主張", text: head[2] };
        }
        return;
      }
      if (!cur) return;

      var m = line.match(/^\s*[>*・\-]?\s*([^\s：:]{1,6})\s*[：:]\s*(.*)$/);
      var key = m && KEYS[m[1]];
      if (key) {
        pushBlock();
        block = { label: key, text: m[2] };
        return;
      }
      if (!block) block = { label: "主張", text: "" };
      block.text += (block.text ? "\n" : "") + line;
    });
    pushBlock();

    return out.filter(function (u) { return u.name && u.blocks.length; });
  }

  return {
    topicBlock: topicBlock,
    rosterText: rosterText,
    FORMAT_RULES: FORMAT_RULES,
    QUALITY_RULES: QUALITY_RULES,
    parseUtterances: parseUtterances,
    MODES: MODES,
    roundsFor: roundsFor,
    estimate: estimate, cost: cost,
    fmtDuration: fmtDuration,
    personaBuildPrompt: personaBuildPrompt,
    roundPrompt: roundPrompt,
    analysisPrompt: analysisPrompt,
    parseUtterances: parseUtterances,
    rosterText: rosterText
  };
})();
