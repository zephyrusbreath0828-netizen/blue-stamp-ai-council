/* =========================================================
   debate.js — 討論スタイル / 司会AI / 指命反論 / 停滞検出 / 品質評価
   v2.4.0
   ========================================================= */
window.BS = window.BS || {};

BS.debate = (function () {
  var STYLES = {
    mild: { id: "mild", label: "穏健", note: "相互理解と合意形成", tone: "丁寧で協調的" },
    standard: { id: "standard", label: "標準", note: "多角的な意見交換", tone: "主張と根拠、必要に応じた反論" },
    heated: { id: "heated", label: "激論", note: "価値観と専門性を衝突させて深める", tone: "論点の鋭さで迫る" },
    verify: { id: "verify", label: "徹底検証", note: "事実・根拠・論理構造を検証", tone: "検証を優先し、断定を避ける" }
  };

  var MODERATORS = {
    calm: { id: "calm", name: "司会", label: "冷静な司会者", style: "感情を排し、論点を等間隔に並べる", tone: "落ち着いた進行" },
    sharp: { id: "sharp", name: "司会", label: "鋭い質問をする司会者", style: "短い問いで前提と数字を突く", tone: "鋭く、しかし礼を失わない" },
    logic: { id: "logic", name: "司会", label: "論理検証を重視する司会者", style: "主張の整合性と反証可能性を確認する", tone: "検証的で淡々とした進行" }
  };

  var KINDS = ["主張", "反論", "再反論", "質問", "回答", "見解修正", "総括", "進行"];
  var KIND_MAP = {
    "主張": "主張", "意見": "主張", "立場表明": "主張", "立場": "主張",
    "反論": "反論", "指摘": "反論", "批判": "反論",
    "再反論": "再反論", "再回答": "再反論", "応答": "回答", "回答": "回答",
    "質問": "質問", "問い": "質問",
    "見解修正": "見解修正", "修正": "見解修正", "立場変更": "見解修正",
    "総括": "総括", "まとめ": "総括", "整理": "総括", "進行": "進行", "司会": "進行"
  };

  var META = ["種別", "立場", "対象", "理由", "変化"];

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function norm(s) { return String(s || "").replace(/[\s。、,.!?！？「」]/g, "").slice(0, 60); }

  function styleOf(id) { return STYLES[id] || STYLES.standard; }
  function moderatorOf(id) { return MODERATORS[id] || MODERATORS.sharp; }

  /* ---------------- 進行段階 ---------------- */

  function phases(rounds, style) {
    var r = Math.max(1, Math.min(7, Number(rounds) || 3));
    if (style !== "heated") {
      var out = [];
      for (var i = 1; i <= r; i++) out.push({ n: i, key: "std" });
      return out;
    }
    if (r === 1) return [{ n: 1, key: "all" }];
    if (r === 2) return [{ n: 1, key: "stance" }, { n: 2, key: "clash-final" }];
    if (r === 3) return [{ n: 1, key: "stance" }, { n: 2, key: "clash" }, { n: 3, key: "press-final" }];
    if (r === 4) return [{ n: 1, key: "stance" }, { n: 2, key: "rebut" }, { n: 3, key: "rebuttal" }, { n: 4, key: "press-final" }];
    var five = [
      { n: 1, key: "stance" }, { n: 2, key: "rebut" }, { n: 3, key: "rebuttal" },
      { n: 4, key: "press" }, { n: 5, key: "final" }
    ];
    for (var k = 6; k <= r; k++) five.push({ n: k, key: "deepen" });
    return five;
  }

  var PHASE_LABEL = {
    all: "立場・反論・最終見解",
    stance: "立場表明",
    clash: "反論・再反論",
    "clash-final": "反論と最終見解",
    rebut: "直接反論",
    rebuttal: "再反論",
    press: "司会による論点追及",
    "press-final": "論点追及・最終見解",
    final: "最終見解・総括",
    deepen: "論点の深化",
    std: ""
  };

  function phaseBrief(key, total) {
    switch (key) {
      case "all":
        return "【Round 1：立場表明 → 反論 → 最終見解】\n各人格は、①立場（賛成／条件付き賛成／中立／反対）と理由、②他人格 1 名を名指しした反論、③簡潔な最終見解の順に述べる。最後に司会が争点を 3 点で整理する。";
      case "stance":
        return "【第1段階：立場表明】\n各人格は、賛成・反対・条件付き賛成のいずれかを明示し、主な理由・重視する評価基準・懸念事項を述べる。この段階では他人格への反論はしない。";
      case "clash":
        return "【反論・再反論】\n各人格は他人格 1 名を名指しして直接反論し、反論された側は必ず再回答する（受け入れる部分／同意できない部分／追加根拠／修正した見解）。それ以外の人格も、示された対立点に 1 点だけ補足する。";
      case "clash-final":
        return "【反論と最終見解】\n各人格は他人格 1 名への直接反論と、それに対する再回答を行ったうえで、簡潔な最終見解を述べる。";
      case "rebut":
        return "【第3段階：直接反論】\n司会が重要な対立点を 2〜3 点抽出したうえで、各人格は他人格 1 名の具体的な主張を引用して反論する。対象の名前と主張を必ず明示する。";
      case "rebuttal":
        return "【第4段階：再反論】\n前ラウンドで反論された人格が回答する。受け入れる部分、同意できない部分、追加根拠、修正した見解を必ず分けて書く。反論していない人格は、自分の立場への批判を 1 つ想定して先に応答する。";
      case "press":
        return "【第5段階：司会による追及】\n司会が未解決の論点を選び、財源・根拠データ・代替案・適用範囲を具体的に問う。各人格は司会の問いに答える形で発言する。";
      case "press-final":
        return "【論点追及・最終見解】\n司会が未解決論点を 2 つ提示し、各人格がそれに答えたうえで最終見解を述べる。初期意見から変化した場合は理由を明記する。";
      case "final":
        return "【第6〜7段階：最終見解・総括】\n各人格が最終立場を述べ、変化があれば理由と影響を受けた発言を明記する。最後に司会が、主な争点・合意事項・対立事項・有力な根拠・未解決の課題・今後の検証事項を整理する。";
      case "deepen":
        return "【論点の深化】\n未解決の論点を 1 つ選び、新しい根拠か新しい制約を加えて掘り下げる。同じ主張の繰り返しは禁止。";
      default:
        return total === 1 ? "【要点整理】各人格が立場と提言を短く述べる。" : "【論点の深化】新しい根拠を 1 つ加えて議論を進める。";
    }
  }

  var HEATED_RULES =
    "【激論モードの行動原則】\n" +
    "1. 自分の立場を最初に明示する。\n" +
    "2. その立場を支える根拠を示す。\n" +
    "3. 他人格の主張から重要な論点を選び、名指しで反論する。\n" +
    "4. 反論されたら必ず再回答する。\n" +
    "5. 必要なら相手に質問する。\n" +
    "6. 自分の主張の弱点も認める。\n" +
    "7. 説得力のある反論には見解を修正する（強制はしない）。\n" +
    "8. 最後に立場と理由を整理する。\n\n" +
    "【禁止】人格攻撃・差別的発言・根拠のない決めつけ・誤情報の生成・相手の発言の曲解・無意味な反論・同じ主張の繰り返し。\n" +
    "激しさは攻撃的な語彙ではなく、論点の鋭さと反論の深さで表現する。感情的罵倒は禁止。";

  var VERIFY_RULES =
    "【徹底検証モードの原則】\n" +
    "・主張ごとに「事実／推測／意見」を明示する。\n" +
    "・数値には出所と時点を添える。出所不明の数値は使わない。\n" +
    "・反証可能性（どんな観察があれば誤りと言えるか）を述べる。\n" +
    "・確認できない点は「未確認」と明記する。\n" +
    "・論理の飛躍（相関と因果の混同、例外の無視、定義のすり替え）を指摘する。";

  var MILD_RULES =
    "【穏健モードの原則】\n" +
    "・相手の主張から妥当な点を先に 1 つ認める。\n" +
    "・対立より共通の目的を確認する。\n" +
    "・反論は「条件」「前提」「優先順位」の違いとして述べる。\n" +
    "・最後に改善案を必ず添える。";

  function heatedFormat(modName) {
    return "【出力形式（厳守）】\n" +
      "まず司会の発言を 1 ブロック、続けて各人格のブロックを書く。\n\n" +
      "【" + modName + "】\n種別：進行\n発言：…\n\n" +
      "【人格名】\n種別：主張／反論／再反論／質問／回答／見解修正／総括\n立場：賛成／条件付き賛成／中立／反対\n対象：参照・反論した人格名（いなければ「—」）\n主張：…\n根拠：…\n反論：…（反論・再反論のとき、相手のどの発言に何を突くか）\nリスク：…\n提言：…\n\n" +
      "・人格名は付与された名前をそのまま使う。\n" +
      "・1 ブロック 120〜260 字。前置き・地の文・見出し記号は書かない。\n" +
      "・「反論」は必ず対象の人格名と、その主張の要点を引用してから述べる。\n" +
      "・同じ主張の言い換えは禁止。新しい根拠か新しい制約を必ず 1 つ加える。";
  }

  /* ---------------- 停滞検出（ローカル・API 不使用） ---------------- */

  function detectStagnation(rounds, personas) {
    var notes = [];
    var seen = {};
    var last = rounds[rounds.length - 1];
    if (!last) return notes;

    last.items.forEach(function (it) {
      var key = it.name + "|" + norm((it.blocks[0] || {}).text || "");
      rounds.slice(0, -1).forEach(function (r) {
        r.items.forEach(function (prev) {
          if (prev.name !== it.name) return;
          var pk = prev.name + "|" + norm((prev.blocks[0] || {}).text || "");
          if (pk === key) {
            if (!seen.repeat) { seen.repeat = it.name; }
          }
        });
      });
      var hasGround = (it.blocks || []).some(function (b) {
        return /根拠|データ|資料|出所|統計/.test(b.label) || /[0-9０-９]/.test(b.text || "");
      });
      if (it.kind === "反論" && !hasGround && !seen.noevidence) seen.noevidence = it.name;
    });

    var counts = {};
    last.items.forEach(function (it) { counts[it.name] = (counts[it.name] || 0) + 1; });
    var names = Object.keys(counts);
    var total = last.items.length || 1;
    var top = names.sort(function (a, b) { return counts[b] - counts[a]; })[0];
    if (top && counts[top] / total >= 0.6 && names.length >= 2) seen.concentration = top;

    var spoke = {};
    rounds.forEach(function (r) { r.items.forEach(function (it) { spoke[it.name] = true; }); });
    var silent = (personas || []).filter(function (p) { return !spoke[p.name]; }).map(function (p) { return p.name; });
    if (silent.length) seen.silent = silent;

    if (seen.repeat) notes.push(seen.repeat + " の発言が前ラウンドと実質同じ。新しい根拠を要求すること。");
    if (seen.noevidence) notes.push(seen.noevidence + " の反論に根拠が無い。データか出典を求めること。");
    if (seen.concentration) notes.push(seen.concentration + " に発言が集中している。他的人格に振ること。");
    if (silent.length) notes.push("未発言: " + silent.join("、") + "。意見を確認すること。");
    return notes;
  }

  function intervention(note) {
    if (/根拠が無い/.test(note)) return "反対するだけでなく、その判断の根拠となる数字か出典を示してください。";
    if (/同じ/.test(note)) return "その主張は既に提示されています。新しい根拠を示してください。";
    if (/集中/.test(note)) return "ここまで一方に偏っています。まだ発言していない人格の意見を確認します。";
    if (/未発言/.test(note)) return "まだ発言していない人格の意見を確認します。";
    return "議論を元のテーマに戻しましょう。";
  }

  /* ---------------- プロンプト ---------------- */

  function historyText(rounds) {
    return rounds.map(function (r) {
      var mod = r.moderator ? "【" + r.moderator.name + "／司会】" + (r.moderator.text || "") + "\n" : "";
      return "### " + r.label + "\n" + mod + r.items.map(function (it) {
        var head = "【" + it.name + "】" + (it.stance ? "（" + it.stance + "）" : "");
        var body = (it.blocks || []).map(function (b) { return b.label + "：" + b.text; }).join(" ");
        return head + " " + (it.replyTo ? "→" + it.replyTo + " " : "") + body;
      }).join("\n");
    }).join("\n\n");
  }

  function roundPrompt(ctx, personas, prevRounds, n, total, opts) {
    opts = opts || {};
    var style = styleOf(opts.style);
    var mod = moderatorOf(opts.moderator);
    var ph = phases(total, opts.style).filter(function (p) { return p.n === n; })[0] || { key: "std" };
    var notes = (opts.stagnation || []).slice(0, 3);

    var rules = style.id === "heated" ? HEATED_RULES
      : style.id === "verify" ? VERIFY_RULES
      : style.id === "mild" ? MILD_RULES
      : BS.council.QUALITY_RULES;

    var modLine = "・司会は「" + mod.label + "」の役割を担う。名前は「" + mod.name + "」。特定の立場を支持せず、事実誤認と論理的矛盾は積極的に指摘する。参加者として意見を主張してはならない。\n";

    var format = style.id === "heated" ? heatedFormat(mod.name) : BS.council.FORMAT_RULES;

    return [
      {
        role: "system",
        content: "あなたは Blue Stamp AI Council の討論進行シミュレーターです。" +
          (opts.style === "heated" ? "討論番組のように、立場の異なる論客が論点でぶつかる討論を進行します。" : "与えられた人格を忠実に演じ分け、日本語で討論します。") +
          "人格の立場を保ち、無難な合意に寄せないこと。出力は形式指定のみを守る。"
      },
      {
        role: "user",
        content: BS.council.topicBlock(ctx) +
          "\n\n【議題サマリー】\n" + (ctx.summary || "") +
          "\n\n【討論スタイル】" + style.label + "（" + style.note + "）\n" + rules +
          "\n\n【参加人格（参加者 " + personas.length + " 名）】\n" + BS.council.rosterText(personas) +
          (notes.length ? "\n\n【司会が検出した停滞（必ず介入すること）】\n" + notes.map(function (x) { return "・" + x + "／介入例：「" + intervention(x) + "」"; }).join("\n") : "") +
          "\n\n" + (prevRounds.length ? "【これまでの討論】\n" + historyText(prevRounds) + "\n\n" : "") +
          phaseBrief(ph.key, total) +
          "\n\n【進行ルール】\n" + modLine +
          "・参加者は " + personas.length + " 名全員が発言する。\n" +
          "・1 発言は 120〜260 字。冗長な前置きは禁止。\n" +
          "・司会は最後に、次に確認すべき論点を 1〜2 文で示す。\n\n" + format
      }
    ];
  }

  /* ---------------- パーサ ---------------- */

  function parse(text, personas, moderatorName) {
    var lines = String(text || "").split("\n");
    var blocks = [], cur = null;
    lines.forEach(function (line) {
      var h = line.match(/^\s*[【\[]\s*(.+?)\s*[】\]]\s*(.*)$/);
      if (h) {
        cur = { name: h[1].trim(), lines: [] };
        blocks.push(cur);
        if (h[2] && h[2].trim()) cur.lines.push(h[2]);
        return;
      }
      if (cur) cur.lines.push(line);
    });

    var known = {};
    (personas || []).forEach(function (p) { known[p.name] = p; });

    var items = [];
    blocks.forEach(function (b) {
      var meta = {}, out = [], block = null;
      function flush() { if (block && block.text.trim()) out.push({ label: block.label, text: block.text.trim() }); block = null; }
      b.lines.forEach(function (line) {
        var m = line.match(/^\s*[>*・\-]?\s*([^\s：:]{1,7})\s*[：:]\s*(.*)$/);
        if (m) {
          var k = m[1];
          if (META.indexOf(k) >= 0) { meta[k] = m[2].trim(); flush(); return; }
          var label = /^(主張|根拠|リスク|機会|提言|反論|回答|質問|補足|発言|見解)$/.test(k) ? k : null;
          if (label) { flush(); block = { label: label, text: m[2] }; return; }
        }
        if (!block) block = { label: meta["種別"] && meta["種別"] === "総括" ? "総括" : "主張", text: "" };
        block.text += (block.text ? "\n" : "") + line;
      });
      flush();
      if (!out.length) return;

      var isMod = (moderatorName && b.name === moderatorName) || /司会|議長/.test(b.name) || meta["種別"] === "進行";
      var kind = KIND_MAP[meta["種別"]] || (isMod ? "進行" : "主張");
      var p = known[b.name];
      var reply = meta["対象"] && meta["対象"] !== "—" && meta["対象"] !== "-" ? meta["対象"] : "";
      if (reply) {
        var hit = Object.keys(known).filter(function (n) { return reply.indexOf(n) >= 0; })[0];
        reply = hit || reply.replace(/[【】]/g, "").trim();
      }
      items.push({
        id: "u" + items.length,
        name: b.name,
        role: p ? p.role : (isMod ? "司会" : ""),
        moderator: !!isMod,
        kind: kind,
        stance: meta["立場"] || "",
        replyTo: reply,
        reason: meta["理由"] || "",
        change: meta["変化"] || "",
        blocks: out,
        text: out.map(function (x) { return x.label + "：" + x.text; }).join(" ")
      });
    });

    var mod = items.filter(function (i) { return i.moderator; });
    return {
      all: items,
      moderator: mod.length ? { name: mod[0].name, text: mod.map(function (m) { return m.text; }).join(" ") } : null,
      items: items.filter(function (i) { return !i.moderator; })
    };
  }

  /* ---------------- 立場の変化 ---------------- */

  function stanceTable(rounds) {
    var first = {}, last = {}, reason = {}, influenced = {};
    rounds.forEach(function (r) {
      r.items.forEach(function (it) {
        if (it.stance && !first[it.name]) first[it.name] = it.stance;
        if (it.stance) last[it.name] = it.stance;
        if (it.kind === "見解修正") {
          if (it.stance) last[it.name] = it.stance;
          reason[it.name] = it.reason || it.change || it.text.slice(0, 120);
          influenced[it.name] = it.replyTo || "";
        }
      });
    });
    return Object.keys(first).map(function (name) {
      var changed = last[name] && first[name] !== last[name];
      return {
        name: name,
        initial: first[name],
        final: last[name] || first[name],
        changed: !!changed,
        reason: changed ? (reason[name] || "議論を通じた再評価") : "",
        influencedBy: changed ? (influenced[name] || "") : ""
      };
    });
  }

  /* ---------------- 品質評価 ---------------- */

  var Q_ITEMS = [
    { key: "logic", label: "論理的整合性" },
    { key: "evidence", label: "根拠の具体性" },
    { key: "rebuttal", label: "反論への対応" },
    { key: "coverage", label: "論点の網羅性" },
    { key: "proposal", label: "建設的な提案" }
  ];

  function qualityPrompt(ctx, rounds, personas, style) {
    var log = historyText(rounds).slice(0, 14000);
    return [
      {
        role: "system",
        content: "あなたは討論の品質を評価する第三者の分析者です。特定の立場を支持せず、討論ログに現れた内容だけを根拠に評価します。必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content: "議題: " + ctx.topic + "\n討論スタイル: " + styleOf(style).label +
          "\n参加人格: " + personas.map(function (p) { return p.name; }).join("、") +
          "\n\n【討論ログ】\n" + log +
          "\n\n【評価要件】\n" +
          "次の 5 項目を各 20 点満点で採点する。合計は 100 点。\n" +
          "1. logic 論理的整合性（主張と結論のつながり、矛盾の有無）\n" +
          "2. evidence 根拠の具体性（数値・出典・事例の具体度）\n" +
          "3. rebuttal 反論への対応（反論を正しく受け止め再回答したか）\n" +
          "4. coverage 論点の網羅性（重要論点の抜け、偏り）\n" +
          "5. proposal 建設的な提案（実行可能性のある代替案）\n\n" +
          "・reasons には各項目の根拠を 1 文で書く。\n" +
          "・根拠が足りず判断できない項目は score を null にし、reasons に「評価不能」と書く。\n" +
          "・勝者を決める必要はない。\n" +
          "・点数は AI による参考評価であり、客観的な正答率ではない。\n" +
          "・unverified には、ログ中で確認できなかった事実を列挙する。\n\n" +
          "【出力JSON】\n" +
          '{"scores":{"logic":0,"evidence":0,"rebuttal":0,"coverage":0,"proposal":0},' +
          '"reasons":{"logic":"","evidence":"","rebuttal":"","coverage":"","proposal":""},' +
          '"verdict":"","caveat":"","unverified":[""],"improvements":[""]}'
      }
    ];
  }

  function normalizeQuality(raw, meta) {
    var r = raw || {};
    var scores = r.scores || {};
    var reasons = r.reasons || {};
    var items = Q_ITEMS.map(function (q) {
      var v = scores[q.key];
      var n = v === null || v === undefined || v === "" ? null : Math.max(0, Math.min(20, Math.round(Number(v))));
      return { key: q.key, label: q.label, score: isNaN(n) ? null : n, reason: String(reasons[q.key] || "") };
    });
    var scored = items.filter(function (i) { return i.score !== null; });
    var total = scored.length ? scored.reduce(function (a, b) { return a + b.score; }, 0) : null;
    var max = scored.length * 20;
    var verdict = String(r.verdict || "");
    if (scored.length < 3) verdict = "要検証（評価できる項目が不足）";
    return {
      available: scored.length > 0,
      items: items,
      total: total,
      max: max,
      comparable: scored.length === Q_ITEMS.length,
      verdict: verdict || (total >= 80 ? "議論として十分に成立" : total >= 60 ? "論点は出たが根拠に偏り" : "根拠と反論の深さに課題"),
      caveat: String(r.caveat || "") || "AI による参考評価であり、客観的な正答率ではありません。",
      unverified: Array.isArray(r.unverified) ? r.unverified.filter(Boolean).slice(0, 8) : [],
      improvements: Array.isArray(r.improvements) ? r.improvements.filter(Boolean).slice(0, 6) : [],
      style: (meta && meta.style) || "standard",
      moderator: (meta && meta.moderator) || "",
      evaluatedAt: new Date().toISOString(),
      model: (meta && meta.model) || ""
    };
  }

  /* ---------------- 見積り ---------------- */

  function estimate(rounds, people, style, maxChars) {
    var chars = maxChars || 240;
    var perRound = people * chars + (style === "heated" ? 220 : 120);
    var calls = rounds + 3; /* 討論 + 分析 + 記事 + 品質評価 */
    var tokens = Math.round((calls * 700 + perRound * rounds * 0.9) / 1);
    return { calls: calls, charsPerUtt: chars, tokens: tokens, rounds: rounds };
  }

  /* ---------------- 表示 ---------------- */

  var KIND_CLS = {
    "主張": "claim", "反論": "rebut", "再反論": "counter", "質問": "ask",
    "回答": "answer", "見解修正": "shift", "総括": "sum", "進行": "mod"
  };

  function utterHTML(it) {
    var kind = KIND_CLS[it.kind] || "claim";
    return '<div class="utter utter--' + kind + '" data-name="' + esc(it.name) + '" data-kind="' + esc(it.kind) + '">' +
      '<div class="utter__head"><span class="utter__name">' + esc(it.name) + "</span>" +
        (it.role ? '<span class="utter__role">' + esc(it.role) + "</span>" : "") +
        '<span class="utter__kind">' + esc(it.kind) + "</span>" +
        (it.stance ? '<span class="utter__stance">' + esc(it.stance) + "</span>" : "") +
      "</div>" +
      (it.replyTo ? '<div class="utter__reply">→ ' + esc(it.replyTo) + " への反論</div>" : "") +
      '<div class="utter__body">' + (it.blocks || []).map(function (b) {
        return '<div class="utter__line"><b>' + esc(b.label) + "</b>" + esc(b.text) + "</div>";
      }).join("") + "</div>" +
      "</div>";
  }

  function roundHTML(round, opts) {
    opts = opts || {};
    var mod = round.moderator
      ? '<div class="utter utter--mod" data-name="' + esc(round.moderator.name) + '" data-kind="進行">' +
          '<div class="utter__head"><span class="utter__name">' + esc(round.moderator.name) + '</span><span class="utter__kind">司会</span></div>' +
          '<div class="utter__body"><div class="utter__line">' + esc(round.moderator.text) + "</div></div></div>"
      : "";
    return mod + (round.items || []).map(utterHTML).join("");
  }

  function qualityHTML(q) {
    if (!q) return "";
    if (!q.available) {
      return '<div class="quality"><div class="quality__head"><b>討論品質の評価</b><span class="mono">要検証</span></div>' +
        '<p class="hint">評価できる項目が不足しています（' + esc(q.verdict) + "）。</p></div>";
    }
    return '<div class="quality"><div class="quality__head">' +
      '<b>討論品質の評価</b><span class="quality__total">' + q.total + "<small>/" + q.max + "</small></span></div>" +
      q.items.map(function (i) {
        var v = i.score === null ? 0 : i.score;
        return '<div class="quality__row"><span class="quality__label">' + esc(i.label) + "</span>" +
          '<span class="quality__track"><i style="width:' + Math.round(v / 20 * 100) + '%"></i></span>' +
          '<b class="mono">' + (i.score === null ? "—" : i.score) + "</b></div>" +
          (i.reason ? '<p class="quality__why">' + esc(i.reason) + "</p>" : "");
      }).join("") +
      (q.verdict ? '<p class="quality__verdict">' + esc(q.verdict) + "</p>" : "") +
      '<p class="quality__caveat">' + esc(q.caveat) + "</p>" +
      ((q.improvements || []).length ? '<ul class="quality__tips">' + q.improvements.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" : "") +
      "</div>";
  }

  function summaryHTML(info, q) {
    if (!info) return "";
    var st = info.stanceChanges || [];
    var changed = st.filter(function (s) { return s.changed; });
    return '<div class="dsummary">' +
      '<div class="dsummary__head"><b>討論の構造</b><span class="mono">' + esc(styleOf(info.style).label) + " / 司会 " + esc(moderatorOf(info.moderator).label) + "</span></div>" +
      '<div class="dsummary__grid">' +
        "<div><span>参加</span><b>" + (info.people || 0) + " 名</b></div>" +
        "<div><span>ラウンド</span><b>" + (info.rounds || 0) + "</b></div>" +
        "<div><span>発言</span><b>" + (info.utterances || 0) + " 件</b></div>" +
        "<div><span>反論</span><b>" + (info.rebuttals || 0) + " 件</b></div>" +
        "<div><span>立場変更</span><b>" + changed.length + " 名</b></div>" +
        "<div><span>API 呼び出し</span><b>" + (info.calls || 0) + " 回</b></div>" +
      "</div>" +
      (changed.length ? '<ul class="dsummary__list">' + changed.map(function (s) {
        return "<li><b>" + esc(s.name) + "</b>：" + esc(s.initial) + " → " + esc(s.final) +
          (s.reason ? "（" + esc(s.reason) + "）" : "") + "</li>";
      }).join("") + "</ul>" : "") +
      ((info.stagnation || []).length ? '<p class="hint">司会の介入: ' + esc(info.stagnation.join(" / ")) + "</p>" : "") +
      "</div>" + qualityHTML(q);
  }

  /* ---------------- ログのフィルター ---------------- */

  function mountFilters(rootSel) {
    var log = document.querySelector(rootSel || "#log");
    if (!log) return;
    var bar = document.getElementById("logFilters");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "logfilters";
      bar.id = "logFilters";
      bar.innerHTML = '<span class="logfilters__label">絞り込み</span>' +
        '<div class="logfilters__people" id="logPeople"></div>' +
        '<div class="logfilters__kinds" id="logKinds"></div>';
      log.parentNode.insertBefore(bar, log);
    }
    var state = { name: "", kind: "" };

    function apply() {
      Array.prototype.forEach.call(log.querySelectorAll(".utter"), function (el) {
        var okName = !state.name || el.getAttribute("data-name") === state.name;
        var okKind = !state.kind || el.getAttribute("data-kind") === state.kind;
        el.classList.toggle("is-filtered", !(okName && okKind));
      });
      Array.prototype.forEach.call(bar.querySelectorAll("[data-fname]"), function (b) {
        b.classList.toggle("is-on", b.getAttribute("data-fname") === state.name);
      });
      Array.prototype.forEach.call(bar.querySelectorAll("[data-fkind]"), function (b) {
        b.classList.toggle("is-on", b.getAttribute("data-fkind") === state.kind);
      });
    }

    function refresh() {
      var people = {}, kinds = {};
      Array.prototype.forEach.call(log.querySelectorAll(".utter"), function (el) {
        people[el.getAttribute("data-name")] = true;
        kinds[el.getAttribute("data-kind")] = true;
      });
      var pbox = bar.querySelector("#logPeople"), kbox = bar.querySelector("#logKinds");
      if (pbox) {
        pbox.innerHTML = '<button type="button" data-fname="">全員</button>' +
          Object.keys(people).map(function (n) {
            return '<button type="button" data-fname="' + esc(n) + '">' + esc(n) + "</button>";
          }).join("");
      }
      if (kbox) {
        kbox.innerHTML = '<button type="button" data-fkind="">全種別</button>' +
          Object.keys(kinds).map(function (k) {
            return '<button type="button" data-fkind="' + esc(k) + '">' + esc(k) + "</button>";
          }).join("");
      }
      apply();
    }

    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-fname")) state.name = b.getAttribute("data-fname");
      if (b.hasAttribute("data-fkind")) state.kind = b.getAttribute("data-fkind");
      apply();
    });

    return { refresh: refresh, apply: apply };
  }

  return {
    STYLES: STYLES,
    MODERATORS: MODERATORS,
    Q_ITEMS: Q_ITEMS,
    styleOf: styleOf,
    moderatorOf: moderatorOf,
    phases: phases,
    PHASE_LABEL: PHASE_LABEL,
    phaseLabel: function (k, total) { return PHASE_LABEL[k] || (total === 1 ? "要点整理" : "論点の深化"); },
    detectStagnation: detectStagnation,
    intervention: intervention,
    roundPrompt: roundPrompt,
    parse: parse,
    stanceTable: stanceTable,
    qualityPrompt: qualityPrompt,
    normalizeQuality: normalizeQuality,
    estimate: estimate,
    utterHTML: utterHTML,
    roundHTML: roundHTML,
    qualityHTML: qualityHTML,
    summaryHTML: summaryHTML,
    mountFilters: mountFilters,
    esc: esc
  };
})();


/* v2.4.0: 画面確認用のサンプル討論（?debatedemo=1） */
BS.debate.demo = function () {
  var personas = [
    { name: "高城 修一", role: "歴史研究者・評論家" },
    { name: "黒川 誠司", role: "経済ジャーナリスト" },
    { name: "三浦 玲子", role: "社会学者・人権研究者" },
    { name: "神谷 直樹", role: "行政改革研究者" },
    { name: "早川 隆志", role: "産業政策の専門家" },
    { name: "桐谷 真琴", role: "憲法・法制度研究者" }
  ];
  var log = document.getElementById("log");
  var res = document.getElementById("result");
  if (!log) return;

  var r1 = {
    n: 1, label: "立場表明", phase: "stance",
    moderator: { name: "司会", text: "本日の議題は「中小企業のAI導入に補助金を出すべきか」。まず立場を伺います。" },
    items: [
      { name: "高城 修一", role: personas[0].role, kind: "主張", stance: "条件付き賛成", replyTo: "", blocks: [
        { label: "主張", text: "補助は段階的に、既存の設備更新とセットで設計すべき" },
        { label: "根拠", text: "過去のIT投資補助は、単発導入だと3年で半減したという事業評価がある" },
        { label: "リスク", text: "補助終了後に更新費用が払えず、導入が止まる" },
        { label: "提言", text: "3年ごとの更新前提で、補助率を逓減させる" } ] },
      { name: "黒川 誠司", role: personas[1].role, kind: "主張", stance: "反対", replyTo: "", blocks: [
        { label: "主張", text: "AI導入は既に投資回収できる領域が多く、一律補助は不要" },
        { label: "根拠", text: "業務時間の削減幅は導入企業の中央値で月42時間" },
        { label: "リスク", text: "補助が入ると価格が上がり、補助前提の市場になる" },
        { label: "提言", text: "補助より、導入後の効果測定を公開する義務のほうが効く" } ] },
      { name: "三浦 玲子", role: personas[2].role, kind: "主張", stance: "条件付き賛成", replyTo: "", blocks: [
        { label: "主張", text: "恩恵が届いていない層を先に特定しないと、格差が固定される" },
        { label: "根拠", text: "従業員5人以下の事業所では、AI利用率が全体の3分の1" },
        { label: "リスク", text: "効果測定の義務が、小規模事業者の負担になる" },
        { label: "提言", text: "申請書を1枚にし、支援対象を小規模に限定する" } ] }
    ]
  };
  var r2 = {
    n: 2, label: "直接反論", phase: "rebut",
    moderator: { name: "司会", text: "対立点は「一律補助か、効果測定義務か」と「小規模への限定」です。反論をお願いします。" },
    items: [
      { name: "黒川 誠司", role: personas[1].role, kind: "反論", stance: "反対", replyTo: "高城 修一", blocks: [
        { label: "主張", text: "逓減補助は、結局は補助前提の価格を固定するだけ" },
        { label: "反論", text: "過去の事業評価は母集団が古い。当時のIT投資は現在より学習コストが高かった" },
        { label: "根拠", text: "2024年度の補助対象企業のうち、補助終了後も継続したのは58%" },
        { label: "提言", text: "補助は初年度だけ、2年目以降は測定結果の公開を条件にする" } ] },
      { name: "高城 修一", role: personas[0].role, kind: "再反論", stance: "条件付き賛成", replyTo: "黒川 誠司", blocks: [
        { label: "回答", text: "母集団が古いという指摘は受け入れる。58%という継続率も重い" },
        { label: "反論", text: "ただし継続率だけでは、導入しなかった層の機会損失が測れない" },
        { label: "提言", text: "補助率の逓減と、未導入層の調査を同時に実施する" } ] },
      { name: "神谷 直樹", role: personas[3].role, kind: "質問", stance: "中立", replyTo: "早川 隆志", blocks: [
        { label: "質問", text: "効果測定の公開を義務づける場合、誰が検証するのか" },
        { label: "根拠", text: "自治体の事務負担は、既に1事業あたり年120時間に達している" },
        { label: "提言", text: "商工会議所に検証を委託し、様式を統一する" } ] }
    ]
  };
  var r3 = {
    n: 3, label: "論点追及・最終見解", phase: "press-final",
    moderator: { name: "司会", text: "財源と検証主体が未解決です。最後に、立場を明確にしてください。" },
    items: [
      { name: "高城 修一", role: personas[0].role, kind: "見解修正", stance: "中立", replyTo: "黒川 誠司", reason: "継続率58%の提示が妥当だったため", blocks: [
        { label: "見解修正", text: "一律の逓減補助から、初年度限定＋測定公開の条件付き補助へ立場を移す" },
        { label: "根拠", text: "継続率の実測と、未導入層の調査を同時に行う案が最も副作用が小さい" },
        { label: "提言", text: "初年度50%、2年目は公開を条件に25%" } ] },
      { name: "早川 隆志", role: personas[4].role, kind: "主張", stance: "条件付き賛成", replyTo: "三浦 玲子", blocks: [
        { label: "主張", text: "小規模に限定するのは賛成。ただし申請の手間は競争環境の歪みになる" },
        { label: "根拠", text: "申請書1枚でも、税理士費用が実費で発生する" },
        { label: "提言", text: "申請をオンライン1画面に統一し、審査は自動化する" } ] },
      { name: "桐谷 真琴", role: personas[5].role, kind: "総括", stance: "中立", replyTo: "神谷 直樹", blocks: [
        { label: "総括", text: "補助の根拠は「市場の失敗」に置くべきで、業種一律の支援は法的根拠が弱い" },
        { label: "根拠", text: "補助金適正化法の枠組みでは、成果報告の義務づけが前提になる" },
        { label: "提言", text: "交付要綱に測定公開を明記し、検証は第三者に委ねる" } ] }
    ]
  };
  var rounds = [r1, r2, r3];
  log.innerHTML = rounds.map(function (r) {
    return '<div class="roundhead"><span class="roundhead__n">ROUND ' + r.n + "</span><span>" + r.label + "</span></div>" + BS.debate.roundHTML(r);
  }).join("");

  var info = {
    style: "heated", moderator: "sharp", people: 6, rounds: 3,
    utterances: 9, rebuttals: 3,
    stanceChanges: [
      { name: "高城 修一", initial: "条件付き賛成", final: "中立", changed: true, reason: "継続率58%の提示が妥当だったため", influencedBy: "黒川 誠司" },
      { name: "黒川 誠司", initial: "反対", final: "反対", changed: false, reason: "", influencedBy: "" },
      { name: "三浦 玲子", initial: "条件付き賛成", final: "条件付き賛成", changed: false, reason: "", influencedBy: "" }
    ],
    stagnation: ["高城 修一 の発言が前ラウンドと実質同じ。新しい根拠を要求すること。"],
    calls: 6
  };
  var quality = BS.debate.normalizeQuality({
    scores: { logic: 17, evidence: 15, rebuttal: 16, coverage: 14, proposal: 13 },
    reasons: {
      logic: "立場と結論の対応は一貫し、修正の理由も明示されている",
      evidence: "継続率58%、月42時間など具体値があるが、出所の明示が一部不足",
      rebuttal: "再反論で指摘を受け入れた点と反論した点が分かれている",
      coverage: "財源と検証主体は触れられたが、国際比較が欠けている",
      proposal: "逓減＋公開義務の組み合わせは実行可能だが、移行措置が粗い"
    },
    verdict: "論点の衝突と修正が両立した討論。数値の出所提示が次の課題",
    unverified: ["継続率58%の調査母集団", "月42時間の算出方法"],
    improvements: ["数値には出所と時点を添える", "小規模事業者の実費負担を試算する"]
  }, { style: "heated", moderator: "sharp" });

  if (res) res.innerHTML = BS.debate.summaryHTML(info, quality);
  try { BS.debate.mountFilters("#log").refresh(); } catch (e) {}
};
