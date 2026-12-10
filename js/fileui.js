/* =========================================================
   fileui.js — ファイルアップロード討論モード
   抽出 → AI要約 → 論点抽出 → テーマ生成 →（討論 / 記事化）
   ========================================================= */
window.BS = window.BS || {};

BS.fileui = (function () {
  var state = { file: null, data: null, busy: false, analysis: null, kind: "auto" };
  var MOUNTED = false;

  function $(s) { return document.querySelector(s); }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"]/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c];
    });
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1024 / 1024).toFixed(2) + " MB";
  }
  function fmtNum(n) {
    if (n === null || n === undefined) return "—";
    if (typeof n !== "number") return String(n);
    if (Math.abs(n) >= 1000) return n.toLocaleString("ja-JP", { maximumFractionDigits: 1 });
    return String(Math.round(n * 100) / 100);
  }
  function toast(msg, err) { if (window.BS.app && BS.app.toast) BS.app.toast(msg, err); }

  function key() {
    try { return sessionStorage.getItem("bs-key") || ""; } catch (e) { return ""; }
  }

  function miniMarkdown(src) {
    var lines = String(src || "").split("\n");
    var out = [], list = false;
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, "");
      if (/^\s*[-*・]\s+/.test(line)) {
        if (!list) { out.push("<ul>"); list = true; }
        out.push("<li>" + inline(line.replace(/^\s*[-*・]\s+/, "")) + "</li>");
        return;
      }
      if (list) { out.push("</ul>"); list = false; }
      if (!line.trim()) return;
      if (/^#{1,4}\s+/.test(line)) {
        out.push("<h5>" + inline(line.replace(/^#{1,4}\s+/, "")) + "</h5>");
      } else if (/^\d+[.)]\s+/.test(line)) {
        out.push("<p class=\"num\">" + inline(line) + "</p>");
      } else {
        out.push("<p>" + inline(line) + "</p>");
      }
    });
    if (list) out.push("</ul>");
    return out.join("");

    function inline(s) {
      return esc(s)
        .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");
    }
  }

  /* ---------------- rendering ---------------- */

  function renderFileCard() {
    var box = $("#fileCard");
    var d = state.data;
    if (!box || !d) return;
    var bits = [];
    if (d.meta.pages) bits.push(d.meta.pages + " ページ");
    if (d.meta.slides) bits.push(d.meta.slides + " スライド");
    if (d.meta.sheets) bits.push(d.meta.sheets + " シート");
    if (d.meta.rows !== undefined) bits.push(d.meta.rows.toLocaleString("ja-JP") + " 行");
    if (d.meta.cols) bits.push(d.meta.cols + " 列");
    bits.push(d.fullLength.toLocaleString("ja-JP") + " 文字");

    box.hidden = false;
    box.innerHTML =
      '<div class="filecard__head">' +
        '<span class="filecard__ext">' + esc(d.ext.toUpperCase()) + "</span>" +
        '<div class="filecard__name"><b>' + esc(d.name) + "</b>" +
        "<span>" + esc(d.typeLabel) + " · " + fmtSize(d.size) + "</span></div>" +
        '<button class="iconbtn" type="button" data-file-clear aria-label="ファイルを外す">×</button>' +
      "</div>" +
      '<div class="filecard__meta">' + esc(bits.join(" · ")) + "</div>" +
      (d.truncated ? '<p class="filecard__note">長い資料のため、冒頭 ' + BS.extract.MAX_CHARS.toLocaleString("ja-JP") + " 文字を解析対象にしています。</p>" : "");
  }

  function renderStats() {
    var box = $("#fileStats");
    var d = state.data;
    if (!box) return;
    if (!d || !d.stats || !d.stats.columns.length) { box.hidden = true; box.innerHTML = ""; return; }
    var s = d.stats;
    var rows = s.columns.map(function (c) {
      var cells = c.isNumeric
        ? [fmtNum(c.nums), fmtNum(c.mean), fmtNum(c.min), fmtNum(c.max)]
        : [fmtNum(c.count), "—", "—", (c.samples[0] || "—")];
      return "<tr><td>" + esc(c.name) + "</td>" + cells.map(function (x) { return "<td>" + esc(x) + "</td>"; }).join("") + "</tr>";
    }).join("");
    box.hidden = false;
    box.innerHTML =
      '<div class="stats__head"><span class="label">データ集計</span>' +
      '<span class="mono">' + s.rows.toLocaleString("ja-JP") + " 行 × " + s.cols + " 列 · 数値列 " + s.numeric + "</span></div>" +
      '<div class="stats__scroll"><table class="stats__table"><thead><tr><th>列</th><th>件数</th><th>平均</th><th>最小</th><th>最大</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
  }

  function busy(on, label) {
    state.busy = on;
    ["#fileSummaryBtn", "#fileAnalyzeBtn", "#fileDiscussBtn", "#fileArticleBtn"].forEach(function (sel) {
      var b = $(sel);
      if (b) b.disabled = on || !state.data;
    });
    var st = $("#fileStatus");
    if (st) {
      st.hidden = !on && !label;
      if (on) st.innerHTML = '<span class="spin"></span>' + esc(label || "解析しています…");
      else if (label) st.textContent = label;
    }
  }

  function showResult(title, bodyHtml, note) {
    var box = $("#fileResult");
    if (!box) return;
    box.hidden = false;
    box.innerHTML =
      '<div class="fileres__head"><span class="label">' + esc(title) + "</span>" +
      (note ? '<span class="mono">' + esc(note) + "</span>" : "") + "</div>" +
      '<div class="fileres__body">' + bodyHtml + "</div>";
    box.scrollIntoView({ block: "nearest" });
  }

  /* ---------------- prompts ---------------- */

  function isPaper(text) {
    var t = String(text || "");
    var hits = 0;
    ["abstract", "要旨", "概要", "実験", "手法", "考察", "参考文献", "doi", "et al", "hypothesis", "method", "results", "conclusion", "先行研究"].forEach(function (w) {
      if (t.toLowerCase().indexOf(w.toLowerCase()) >= 0) hits++;
    });
    return hits >= 3;
  }

  function kindOf() {
    if (state.kind !== "auto") return state.kind;
    var d = state.data;
    if (!d) return "doc";
    if (d.kind === "data") return "data";
    if (d.kind === "slides") return "slides";
    if (isPaper(d.text)) return "paper";
    return "doc";
  }

  function kindLabel(k) {
    return ({ paper: "論文", data: "データ", slides: "スライド", doc: "資料", text: "テキスト", auto: "自動判定" })[k] || "資料";
  }

  function systemPrompt() {
    return "あなたは Blue Stamp AI Council の解析担当です。アップロードされた資料だけを根拠に、日本語で簡潔かつ具体的に整理します。資料に書かれていないことは推測として明示し、断定しません。必ず JSON のみを出力します。";
  }

  function brief(data) {
    return "【ファイル】" + data.name + "（" + data.typeLabel + (data.meta.pages ? "・" + data.meta.pages + "ページ" : "") + "）\n" +
      (data.stats ? "【表の規模】" + data.stats.rows + " 行 × " + data.stats.cols + " 列（数値列 " + data.stats.numeric + "）\n" : "") +
      "\n【本文（抽出）】\n" + data.text;
  }

  function summaryPrompt(data, kind) {
    var extra = "";
    if (kind === "paper") {
      extra = "・paper には研究内容 / 実験方法 / 限界点 / 応用可能性を必ず含める。\n";
    } else if (kind === "data") {
      extra = "・data には「数値から読み取れる傾向」を必ず含め、行数を数え直さない（提示された規模を使う）。\n";
    }
    return [
      { role: "system", content: systemPrompt() },
      { role: "user", content: brief(data) +
        "\n\n【依頼】この資料を討論の題材にする準備をしてください。\n" +
        "・summary: 400〜600字の要約（何の資料か、主張、根拠、結論）。\n" +
        "・points: 主要論点を 4〜6 件（各 40 字以内の文）。\n" +
        "・theme: この資料から立てる討論テーマを 1 文（40 字以内、問いの形）。\n" +
        "・findings: 注目すべき数値・事実を 3〜5 件（資料にある値のみ）。\n" +
        "・paper: 論文と判断できる場合のみ {研究内容, 実験方法, 限界点, 応用可能性} を各 1〜2 文。\n" +
        "・data: 表や数値が中心の場合のみ {集計, 傾向, 外れ値, 注意点} を各 1〜2 文。\n" +
        extra +
        '\nJSON: {"summary":"","points":[],"theme":"","findings":[],"paper":null,"data":null}'
      }
    ];
  }

  function dataPrompt(data) {
    var cols = "";
    if (data.stats) {
      cols = data.stats.columns.filter(function (c) { return c.isNumeric; }).slice(0, 12).map(function (c) {
        return "- " + c.name + ": 平均 " + fmtNum(c.mean) + " / 最小 " + fmtNum(c.min) + " / 最大 " + fmtNum(c.max) + " / 件数 " + c.nums;
      }).join("\n");
    }
    return [
      { role: "system", content: systemPrompt() },
      { role: "user", content: brief(data) +
        (cols ? "\n【こちらで計算した数値】\n" + cols : "") +
        "\n\n【依頼】データ分析として整理してください。\n" +
        "・overview: データの全体像（2〜3 文）。\n" +
        "・trends: 傾向を 3〜5 件（数値を引用し、増減・偏り・相関の示唆）。\n" +
        "・outliers: 外れ値や欠損、注意すべき点を 2〜4 件。\n" +
        "・questions: このデータから立てられる討論テーマを 3 件。\n" +
        "・caution: 因果と相関の混同など、解釈上の注意を 1〜2 文。\n" +
        '\nJSON: {"overview":"","trends":[],"outliers":[],"questions":[],"caution":""}'
      }
    ];
  }

  async function callApi(messages, temperature) {
    var k = key();
    if (!k) throw new Error("API キーが未設定です。右上の設定から Gemini のキーを入力してください。");
    var st = window.BS.store ? BS.store.settings() : {};
    var text = await BS.api.chat({
      key: k,
      base: st.apiBase,
      model: $("#model") && $("#model").value ? $("#model").value : st.model,
      messages: messages,
      json: true,
      temperature: temperature || 0.4
    });
    var data = BS.api.parseJSON(text);
    if (!data) throw new Error("解析結果を読み取れませんでした。もう一度お試しください。");
    return data;
  }

  /* ---------------- flow ---------------- */

  function applyContext(sum) {
    var d = state.data;
    var theme = String(sum.theme || "").trim();
    if (!theme) {
      theme = d.name.replace(/\.[a-z0-9]+$/i, "") + " から見える課題";
    }
    var input = $("#briefInput");
    if (input) {
      input.value = theme;
      input.dispatchEvent(new Event("input"));
    }
    window.BS.fileCtx = {
      meta: {
        name: d.name,
        ext: d.ext,
        typeLabel: d.typeLabel,
        kind: kindOf(),
        size: d.size,
        pages: d.meta.pages || 0,
        slides: d.meta.slides || 0,
        sheets: d.meta.sheets || 0,
        rows: d.meta.rows || 0,
        cols: d.stats ? d.stats.cols : 0,
        chars: d.fullLength,
        truncated: d.truncated
      },
      summary: String(sum.summary || ""),
      points: sum.points || [],
      findings: sum.findings || [],
      theme: theme,
      paper: sum.paper || null,
      data: sum.data || null,
      stats: d.stats || null
    };
    return theme;
  }

  async function summarize(silent) {
    if (!state.data) return null;
    var kind = kindOf();
    busy(true, "AIが要約と論点を整理しています…");
    try {
      var sum = await callApi(summaryPrompt(state.data, kind), 0.3);
      var theme = applyContext(sum);
      var html = "";
      html += '<div class="fileres__block"><span class="eyebrow">要約</span>' + miniMarkdown(sum.summary || "") + "</div>";
      if ((sum.points || []).length) {
        html += '<div class="fileres__block"><span class="eyebrow">主要論点</span><ul class="fileres__list">' +
          sum.points.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>";
      }
      if ((sum.findings || []).length) {
        html += '<div class="fileres__block"><span class="eyebrow">注目すべき事実</span><ul class="fileres__list fileres__list--mono">' +
          sum.findings.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>";
      }
      if (sum.paper) {
        html += '<div class="fileres__block"><span class="eyebrow">論文としての分析</span><dl class="fileres__dl">' +
          [["研究内容", sum.paper["研究内容"] || sum.paper.research], ["実験方法", sum.paper["実験方法"] || sum.paper.method],
           ["限界点", sum.paper["限界点"] || sum.paper.limits], ["応用可能性", sum.paper["応用可能性"] || sum.paper.application]]
            .filter(function (x) { return x[1]; })
            .map(function (x) { return "<dt>" + esc(x[0]) + "</dt><dd>" + miniMarkdown(x[1]) + "</dd>"; }).join("") + "</dl></div>";
      }
      if (sum.data) {
        html += '<div class="fileres__block"><span class="eyebrow">データ所見</span><dl class="fileres__dl">' +
          [["集計", sum.data["集計"] || sum.data.aggregate], ["傾向", sum.data["傾向"] || sum.data.trend],
           ["外れ値", sum.data["外れ値"] || sum.data.outliers], ["注意点", sum.data["注意点"] || sum.data.caution]]
            .filter(function (x) { return x[1]; })
            .map(function (x) { return "<dt>" + esc(x[0]) + "</dt><dd>" + miniMarkdown(x[1]) + "</dd>"; }).join("") + "</dl></div>";
      }
      html += '<div class="fileres__block fileres__theme"><span class="eyebrow">討論テーマ</span><p>' + esc(theme) + "</p></div>";
      showResult("要約・論点", html, kindLabel(kind) + "として解析");
      state.analysis = sum;
      busy(false, "");
      return sum;
    } catch (err) {
      busy(false, "");
      showResult("要約できませんでした", '<p class="fileres__err">' + esc(err.message || String(err)) + "</p>");
      toast(err.message || "要約に失敗しました", true);
      return null;
    }
  }

  async function analyzeData() {
    if (!state.data) return;
    var d = state.data;
    if (!d.table) { return summarize(); }
    busy(true, "データを集計し、傾向を分析しています…");
    try {
      var res = await callApi(dataPrompt(d), 0.35);
      var html = "";
      if (res.overview) html += '<div class="fileres__block"><span class="eyebrow">全体像</span>' + miniMarkdown(res.overview) + "</div>";
      if ((res.trends || []).length) {
        html += '<div class="fileres__block"><span class="eyebrow">傾向</span><ul class="fileres__list">' +
          res.trends.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>";
      }
      if ((res.outliers || []).length) {
        html += '<div class="fileres__block"><span class="eyebrow">外れ値・注意点</span><ul class="fileres__list">' +
          res.outliers.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>";
      }
      if ((res.questions || []).length) {
        html += '<div class="fileres__block"><span class="eyebrow">討論テーマ候補</span><ol class="fileres__list">' +
          res.questions.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ol></div>";
      }
      if (res.caution) html += '<p class="fileres__caution">' + esc(res.caution) + "</p>";
      showResult("データ分析", html, d.stats ? d.stats.rows + " 行を集計" : "");
      state.analysis = res;
      if ((res.questions || []).length && !($("#briefInput").value || "").trim()) {
        applyContext({ theme: res.questions[0], summary: res.overview || "" });
      }
      busy(false, "");
    } catch (err) {
      busy(false, "");
      showResult("分析できませんでした", '<p class="fileres__err">' + esc(err.message || String(err)) + "</p>");
      toast(err.message || "分析に失敗しました", true);
    }
  }

  async function discuss(forceArticle) {
    if (!state.data) { toast("先にファイルを読み込んでください", true); return; }
    var sum = state.analysis && state.analysis.theme ? state.analysis : await summarize(true);
    if (!sum) return;
    if (!window.BS.fileCtx) applyContext(sum);
    else applyContext(sum);
    if (window.BS.app && BS.app.startRun) {
      BS.app.startRun({ forceArticle: !!forceArticle, fromFile: true });
    }
  }

  function clear() {
    state.file = null; state.data = null; state.analysis = null; state.kind = "auto";
    window.BS.fileCtx = null;
    var card = $("#fileCard"); if (card) { card.hidden = true; card.innerHTML = ""; }
    var res = $("#fileResult"); if (res) { res.hidden = true; res.innerHTML = ""; }
    var st = $("#fileStats"); if (st) { st.hidden = true; st.innerHTML = ""; }
    var input = $("#fileInput"); if (input) input.value = "";
    var kk = $("#fileKind"); if (kk) kk.value = "auto";
    busy(false, "");
  }

  async function handle(file) {
    if (!file) return;
    clear();
    var MAX = 12 * 1024 * 1024;
    if (file.size > MAX) { toast("ファイルサイズが大きすぎます（12MBまで）", true); return; }
    var okExt = BS.extract.detect(file);
    if (!okExt) { toast("対応していない形式です（PDF / DOCX / PPTX / XLSX / CSV / TXT / MD / JSON）", true); return; }
    state.file = file;
    busy(true, "ファイルを読み取り、内容を抽出しています…");
    try {
      var data = await BS.extract.extract(file);
      state.data = data;
      state.kind = "auto";
      renderFileCard();
      renderStats();
      busy(false, "内容を抽出しました。次に何をしますか。");
      var hint = $("#fileHint");
      if (hint) hint.textContent = data.kind === "data"
        ? "表データです。「データ分析」で集計と傾向を出せます。"
        : "内容を抽出しました。「要約のみ」で論点と討論テーマを生成します。";
    } catch (err) {
      busy(false, "");
      state.file = null;
      showResult("読み取れませんでした", '<p class="fileres__err">' + esc(err.message || String(err)) + "</p>");
      toast(err.message || "読み取りに失敗しました", true);
    }
  }

  function mount() {
    if (MOUNTED) return;
    MOUNTED = true;
    var drop = $("#fileDrop");
    var input = $("#fileInput");
    if (!drop || !input) return;

    drop.addEventListener("click", function (e) {
      if (e.target.closest("[data-file-clear]")) return;
      input.click();
    });
    drop.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); }
    });
    input.addEventListener("change", function () { handle(input.files && input.files[0]); });
    ["dragenter", "dragover"].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("is-over"); });
    });
    ["dragleave", "drop"].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("is-over"); });
    });
    drop.addEventListener("drop", function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handle(f);
    });
    var card = $("#fileCard");
    if (card) card.addEventListener("click", function (e) { if (e.target.closest("[data-file-clear]")) clear(); });
    var kk = $("#fileKind");
    if (kk) kk.addEventListener("change", function () { state.kind = kk.value; });
    var s = $("#fileSummaryBtn"); if (s) s.addEventListener("click", function () { summarize(false); });
    var a = $("#fileAnalyzeBtn"); if (a) a.addEventListener("click", function () { analyzeData(); });
    var d = $("#fileDiscussBtn"); if (d) d.addEventListener("click", function () { discuss(false); });
    var ar = $("#fileArticleBtn"); if (ar) ar.addEventListener("click", function () { discuss(true); });
  }

  /* 画面確認用のサンプル状態（?filedemo=1） */
  function demo() {
    mount();
    state.data = {
      ok: true, ext: "pdf", typeLabel: "PDF", kind: "doc", name: "スマート農業実証_中間報告.pdf",
      size: 842000, text: "…", fullLength: 18420, truncated: false,
      meta: { pages: 18 }, table: null,
      stats: null
    };
    state.kind = "paper";
    renderFileCard();
    var hint = $("#fileHint");
    if (hint) hint.textContent = "内容を抽出しました。「要約のみ」で論点と討論テーマを生成します。";
    ["#fileSummaryBtn", "#fileAnalyzeBtn", "#fileDiscussBtn", "#fileArticleBtn"].forEach(function (sel) {
      var b = $(sel); if (b) b.disabled = false;
    });
    showResult("要約・論点",
      '<div class="fileres__block"><span class="eyebrow">要約</span><p>北陸3農場・延べ120日の圃場試験をもとに、自動運転トラクタ導入の作業時間と燃料消費への影響を検証した報告書。作業時間は平均23%削減、燃料は11%減少した一方、対象が大規模経営に偏っており中山間地への一般化には条件整備が必要と結論づけている。</p></div>' +
      '<div class="fileres__block"><span class="eyebrow">主要論点</span><ul class="fileres__list"><li>作業時間23%削減の再現性</li><li>小規模経営での投資回収</li><li>中山間地の圃場条件への適応</li><li>オペレーター育成の負担</li></ul></div>' +
      '<div class="fileres__block"><span class="eyebrow">論文としての分析</span><dl class="fileres__dl"><dt>研究内容</dt><dd>自動運転トラクタの導入効果を作業時間・燃料の2指標で測定。</dd><dt>実験方法</dt><dd>北陸3農場、2024〜2025年に延べ120日の圃場試験。</dd><dt>限界点</dt><dd>大規模経営に標本が偏り、中山間地の検証がない。</dd><dt>応用可能性</dt><dd>平坦地の大規模水田作では即時適用が可能。</dd></dl></div>' +
      '<div class="fileres__block fileres__theme"><span class="eyebrow">討論テーマ</span><p>自動運転農機の導入効果は、小規模・中山間地の農家にも再現できるか</p></div>',
      "論文として解析");
  }

  return {
    demo: demo,
    mount: mount,
    handle: handle,
    clear: clear,
    summarize: summarize,
    analyze: analyzeData,
    discuss: discuss,
    kindOf: kindOf,
    state: state
  };
})();
