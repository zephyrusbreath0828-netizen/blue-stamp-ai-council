/* Blue Stamp AI Council — UI / state / orchestration */
(function () {
  "use strict";

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var els = {
    input: $("#input"),
    inputLabel: $("#inputLabel"),
    inputHint: $("#inputHint"),
    personaCount: $("#personaCount"),
    model: $("#model"),
    apiKey: $("#apiKey"),
    baseUrl: $("#baseUrl"),
    runBtn: $("#runBtn"),
    demoBtn: $("#demoBtn"),
    resetBtn: $("#resetBtn"),
    themeBtn: $("#themeBtn"),
    log: $("#log"),
    roster: $("#roster"),
    result: $("#result"),
    steps: $("#steps"),
    runState: $("#runState"),
    resNote: $("#resNote"),
    apiState: $("#apiState"),
    keyState: $("#keyState"),
    settings: $("#settings"),
    seg: $(".seg")
  };

  var MODES = {
    theme: {
      label: "自由テーマ",
      placeholder: "例：農業DX / 高齢化社会 / 生成AI活用 / サイバーセキュリティ",
      hint: "キーワードひとつでも討論は成立します。"
    },
    url: {
      label: "ニュース記事 URL",
      placeholder: "https://example.com/news/...",
      hint: "記事本文は取得しません。URL と見出しから主題を推定して討論します。"
    },
    text: {
      label: "ニュース本文",
      placeholder: "記事本文をそのまま貼り付けてください。",
      hint: "長文の場合は冒頭 3,000 字程度までを推奨します。"
    }
  };

  var state = {
    mode: "theme",
    running: false,
    sample: false,
    abort: null,
    personas: [],
    rounds: {},
    analysis: null
  };

  var AVATAR_COLORS = ["#1c46c8", "#0f7a6a", "#8a4b12", "#7a2f6a", "#2b5e8a", "#8a6a12", "#3f4a5a"];

  /* ---------------- theme ---------------- */

  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("bs-theme", t); } catch (e) {}
  }

  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem("bs-theme"); } catch (e) {}
    var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var params = new URLSearchParams(location.search);
    applyTheme(params.get("theme") === "dark" ? "dark" : params.get("theme") === "light" ? "light" : (saved || (prefersDark ? "dark" : "light")));
  }

  els.themeBtn.addEventListener("click", function () {
    var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
  });

  /* ---------------- input mode ---------------- */

  function setMode(mode) {
    state.mode = mode;
    var conf = MODES[mode];
    $$(".seg button").forEach(function (b) {
      var on = b.dataset.mode === mode;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    els.inputLabel.textContent = conf.label;
    els.input.placeholder = conf.placeholder;
    els.inputHint.textContent = conf.hint;
    els.input.rows = mode === "text" ? 8 : 5;
    try { localStorage.setItem("bs-mode", mode); } catch (e) {}
  }

  els.seg.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-mode]");
    if (btn) setMode(btn.dataset.mode);
  });

  /* ---------------- api key ---------------- */

  function getKey() {
    try { return sessionStorage.getItem("bs-key") || ""; } catch (e) { return ""; }
  }

  function syncKeyState() {
    var has = !!getKey();
    if (state.sample) {
      els.apiState.dataset.state = "demo";
      els.apiState.lastElementChild.textContent = "サンプル表示";
    } else {
      els.apiState.dataset.state = has ? "on" : "off";
      els.apiState.lastElementChild.textContent = has ? "API 接続可" : "API 未設定";
    }
    els.keyState.textContent = has ? "設定済み" : "未設定";
    els.apiKey.value = has ? els.apiKey.value || "••••••••••••" : "";
  }

  els.apiKey.addEventListener("input", function () {
    var v = els.apiKey.value.trim();
    if (v.indexOf("••") === 0) return;
    try {
      if (v) sessionStorage.setItem("bs-key", v); else sessionStorage.removeItem("bs-key");
    } catch (e) {}
    syncKeyState();
  });

  els.apiKey.addEventListener("focus", function () {
    if (getKey()) { els.apiKey.value = getKey(); }
  });

  /* ---------------- helpers ---------------- */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function nl2br(s) { return esc(s).replace(/\n/g, "<br>"); }

  function initial(name) {
    var n = String(name || "?").replace(/\s/g, "");
    return n.slice(0, 1) || "?";
  }

  function avatarFor(name) {
    var idx = 0;
    state.personas.forEach(function (p, i) { if (p.name === name) idx = i; });
    return AVATAR_COLORS[idx % AVATAR_COLORS.length];
  }

  function roleFor(name) {
    var hit = state.personas.filter(function (p) { return p.name === name; })[0];
    return hit ? hit.role : "";
  }

  function setRunState(label, kind) {
    els.runState.dataset.state = kind;
    els.runState.lastElementChild.textContent = label;
  }

  function step(name, kind) {
    $$("li", els.steps).forEach(function (li) {
      if (li.dataset.step === name) {
        li.classList.remove("is-active", "is-done", "is-error");
        if (kind) li.classList.add("is-" + kind);
      }
    });
  }

  function resetSteps() {
    $$("li", els.steps).forEach(function (li) { li.classList.remove("is-active", "is-done", "is-error"); });
  }

  function scrollLog() {
    var col = document.querySelector(".col--log");
    if (col) col.scrollTop = col.scrollHeight;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ---------------- prompting ---------------- */

  function newsContext() {
    var v = els.input.value.trim();
    if (state.mode === "url") {
      return "以下のニュース記事 URL を対象に討論します。\nURL: " + v +
        "\n（本文は取得できません。URL と一般的な文脈から主題を推定し、断定できない点は推定として扱ってください）";
    }
    if (state.mode === "text") return "以下はニュース本文です。\n---\n" + v + "\n---";
    return "テーマ: " + v;
  }

  function personaPrompt(count) {
    return [
      {
        role: "system",
        content: "あなたは Blue Stamp AI Council の議長AIです。ニュースやテーマを分析し、建設的な討論に必要な専門家人格を設計します。必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content:
          newsContext() +
          "\n\n【設計要件】\n" +
          "・討論に適した人格を " + count + " 名。立場と利害がぶつかるように設計する（現場 / 専門家 / 経営 / 制度 / 利用者 など）。\n" +
          "・社会課題が主題なら、当事者（利用者・生活者）を最低 1 名含める。\n" +
          "・名前は日本語のフルネーム。役割は具体的に（所属・経験年数など）。\n" +
          "・stance はその人格の主張を 1 文（40〜70 字）。focus は注目点を短い名詞句で。\n" +
          "・summary は議題の要約（120〜200 字）。domain は分野名（例：農業DX）。\n\n" +
          "【出力JSON】\n" +
          '{"summary":"...","domain":"...","personas":[{"name":"...","role":"...","expertise":"...","stance":"...","focus":"..."}]}'
      }
    ];
  }

  var ROUND_STYLE =
    "【出力形式（厳守）】\n" +
    "各人格の発言を、必ず次の形式で書く。\n" +
    "【人格名】\n" +
    "発言本文\n\n" +
    "・人格名は付与された名前をそのまま使う。\n" +
    "・前置き・見出し・箇条書き・地の文は書かない。\n" +
    "・1 人格あたり 2〜4 文。抽象的すぎる一般論は避け、具体的な現場・数値・制約に触れる。";

  function rosterText() {
    return state.personas.map(function (p) {
      return "・" + p.name + "（" + p.role + "／" + p.expertise + "）主張：" + p.stance + "／注目点：" + p.focus;
    }).join("\n");
  }

  function transcript(rounds) {
    return rounds.map(function (r) {
      return "## " + r.label + "\n" + r.items.map(function (it) {
        return "【" + it.name + "】\n" + it.text;
      }).join("\n\n");
    }).join("\n\n");
  }

  function roundPrompt(n, prev) {
    var agree =
      n === 1
        ? "【Round 1：初期意見】\n議題に対するあなたの初期意見を述べる。問題のどこが本質か、自分の立場から見える事実を中心に。"
        : n === 2
        ? "【Round 2：反論・補足】\n他の人格の具体的な発言を最低 1 名は名前を挙げて参照し、同意しつつ足りない点を突く。単なる賛同や水掛け論は禁止。"
        : "【Round 3：結論整理】\nここまでの議論を踏まえ、自分の立場からの結論を 1〜2 文で述べる。最後に「【議長】」として、対立点と合意できた点を 3 文以内で整理する。";
    return [
      {
        role: "system",
        content: "あなたは Blue Stamp AI Council の討論シミュレーターです。与えられた人格を忠実に演じ分け、日本語で討論します。人格同士の立場の違いを保ち、無難な合意に寄せすぎない。"
      },
      {
        role: "user",
        content:
          newsContext() + "\n\n【議題サマリー】\n" + (state.summary || "") +
          "\n\n【参加人格】\n" + rosterText() +
          "\n\n" + (prev ? "【これまでの討論】\n" + transcript(prev) + "\n\n" : "") +
          agree + "\n\n" + ROUND_STYLE
      }
    ];
  }

  function analysisPrompt() {
    return [
      {
        role: "system",
        content: "あなたは Blue Stamp の事業開発責任者です。討論ログから課題を構造化し、実装可能なアプリ案を評価します。必ず JSON のみを出力します。"
      },
      {
        role: "user",
        content:
          newsContext() + "\n\n【討論ログ】\n" + transcript([
            { label: "Round", items: state.rounds.r1 },
            { label: "Round", items: state.rounds.r2 },
            { label: "Round", items: state.rounds.r3 }
          ]) +
          "\n\n【分析要件】\n" +
          "・issues は 3 件。現場で観測できる課題に限定し、cause（原因）/ impact（社会的影響）/ solvability（解決可能性と根拠）を具体的に。\n" +
          "・proposals は 3 件。討論に出た論点を必ず 1 つ以上反映し、既存サービスとの違いが説明できるもの。\n" +
          "・features は 3 つ、動詞で始める。effect は定量的な見込み。\n" +
          "・scores は 5 項目を 0〜100 の整数。全部を高くせず、案ごとに強み弱みをはっきり差をつける（40〜90 の範囲）。\n" +
          "・best は最も実現価値が高い案の index（0〜2）と、その理由・想定ユーザー・実装難易度・開発優先度。\n\n" +
          "【出力JSON】\n" +
          '{"summary":"...","issues":[{"title":"...","detail":"...","cause":"...","impact":"...","solvability":"..."}],' +
          '"proposals":[{"name":"...","summary":"...","target":"...","features":["...","...","..."],"effect":"...",' +
          '"scores":{"market":0,"feasibility":0,"revenue":0,"social":0,"uniqueness":0}}],' +
          '"best":{"index":0,"reason":"...","target":"...","difficulty":"...","priority":"..."}}'
      }
    ];
  }

  /* ---------------- rendering: log ---------------- */

  function parseUtterances(text) {
    var lines = String(text).split("\n");
    var out = [];
    var cur = null;
    lines.forEach(function (line) {
      var m = line.match(/^\s*【(.+?)】\s*(.*)$/);
      if (m) {
        cur = { name: m[1].trim(), text: m[2] ? m[2] : "" };
        out.push(cur);
      } else if (cur) {
        cur.text += (cur.text ? "\n" : "") + line;
      }
    });
    return out.filter(function (u) { return u.name && u.text.trim(); });
  }

  function utterHTML(u) {
    var isChair = /議長/.test(u.name);
    var color = isChair ? "var(--stamp)" : avatarFor(u.name);
    return (
      '<article class="utter' + (isChair ? " utter--chair" : "") + '">' +
        '<div class="utter__av" style="background:' + color + '">' + esc(initial(u.name)) + "</div>" +
        '<div class="utter__body">' +
          '<div class="utter__head"><span class="utter__name">' + esc(u.name) + "</span>" +
            (roleFor(u.name) ? '<span class="utter__role">' + esc(roleFor(u.name)) + "</span>" : "") +
          "</div>" +
          '<div class="utter__text">' + nl2br(u.text.trim()) + "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function roundHead(no, label) {
    return '<div class="roundbar"><span class="roundbar__no">ROUND ' + no + '</span><span class="roundbar__label">' +
      esc(label) + '</span><span class="roundbar__line"></span></div>';
  }

  function clearEmpty() {
    var e = $(".empty", els.log);
    if (e) e.remove();
  }

  function renderStream(container, text, showCaret) {
    var list = parseUtterances(text);
    var html = list.map(utterHTML).join("");
    if (!list.length) {
      html = '<div class="thinking">発言を生成中 <b><i></i><i></i><i></i></b></div>';
    }
    if (showCaret && list.length) html += '<span class="caret"></span>';
    container.innerHTML = html;
  }

  /* ---------------- rendering: roster ---------------- */

  function renderRoster() {
    els.roster.hidden = !state.personas.length;
    els.roster.innerHTML = state.personas.map(function (p, i) {
      return '<span class="pchip" title="' + esc(p.role + "／" + p.expertise) + '">' +
        '<span class="pchip__av" style="background:' + AVATAR_COLORS[i % AVATAR_COLORS.length] + '">' + esc(initial(p.name)) + "</span>" +
        esc(p.name) + "</span>";
    }).join("");
  }

  /* ---------------- rendering: results ---------------- */

  var SCORE_LABELS = [
    ["market", "市場性"],
    ["feasibility", "実現性"],
    ["revenue", "収益性"],
    ["social", "社会貢献性"],
    ["uniqueness", "差別化"]
  ];

  function scoreRows(scores, best) {
    return SCORE_LABELS.map(function (pair) {
      var v = Math.max(0, Math.min(100, Number(scores[pair[0]]) || 0));
      return '<div class="scorerow"><span class="scorerow__label">' + pair[1] + "</span>" +
        '<span class="bar"><i style="width:' + v + '%"></i></span>' +
        '<span class="scorerow__val">' + v + "</span></div>";
    }).join("");
  }

  function renderResults(analysis) {
    var issues = analysis.issues || [];
    var proposals = (analysis.proposals || []).map(function (p) {
      var total = Math.round(SCORE_LABELS.reduce(function (a, k) { return a + (Number(p.scores && p.scores[k[0]]) || 0); }, 0) / 5);
      p._total = total;
      return p;
    });
    var bestIdx = analysis.best ? Number(analysis.best.index) || 0 : 0;
    var best = proposals[bestIdx];
    if (!best) bestIdx = 0, best = proposals[0];

    var html = "";

    html +=
      '<div class="resblock">' +
        '<div class="resblock__head"><h2 class="resblock__title">課題抽出<small>Issues</small></h2>' +
        '<span class="colhead__note">' + esc((analysis.domain || "") || (state.domain || "")) + "</span></div>" +
        (analysis.summary ? '<div class="sumbox"><div><b>SUMMARY</b>' + nl2br(analysis.summary) + "</div></div>" : "") +
        '<div class="resblock__body">' +
          issues.map(function (it, i) {
            return '<div class="issue">' +
              '<div class="issue__head"><span class="issue__no">' + String(i + 1).padStart(2, "0") + "</span>" +
              '<h3 class="issue__title">' + esc(it.title) + "</h3></div>" +
              '<p class="issue__detail">' + nl2br(it.detail) + "</p>" +
              '<dl class="kv">' +
                "<dt>原因</dt><dd>" + nl2br(it.cause) + "</dd>" +
                "<dt>社会的影響</dt><dd>" + nl2br(it.impact) + "</dd>" +
                "<dt>解決可能性</dt><dd>" + nl2br(it.solvability) + "</dd>" +
              "</dl></div>";
          }).join("") +
        "</div>" +
      "</div>";

    html +=
      '<div class="resblock">' +
        '<div class="resblock__head"><h2 class="resblock__title">アプリ提案<small>3 Proposals</small></h2>' +
        '<span class="colhead__note">100 点満点</span></div>' +
        '<div class="resblock__body">' +
          proposals.map(function (p, i) {
            var isBest = i === bestIdx;
            return '<div class="prop' + (isBest ? " prop--best" : "") + '">' +
              '<div class="prop__top"><span class="prop__tag">案 ' + "ABC"[i] + "</span>" +
                '<h3 class="prop__name">' + esc(p.name) + "</h3>" +
                '<span class="prop__score">' + p._total + "<span>/100</span></span></div>" +
              '<p class="prop__summary">' + nl2br(p.summary) + "</p>" +
              '<div class="prop__meta"><span><b>対象</b>' + esc(p.target) + "</span></div>" +
              '<ul class="prop__feat">' + (p.features || []).map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>" +
              '<div class="prop__meta" style="margin-top:8px"><span><b>期待効果</b>' + esc(p.effect) + "</span></div>" +
              '<div class="scores">' + scoreRows(p.scores || {}, isBest) + "</div>" +
            "</div>";
          }).join("") +
        "</div>" +
      "</div>";

    if (best) {
      var b = analysis.best || {};
      html +=
        '<div class="verdict">' +
          '<div class="verdict__kicker">Recommended</div>' +
          '<h2 class="verdict__name">' + esc(best.name) + "</h2>" +
          '<div class="stampmark"><strong>推奨</strong>BLUE STAMP<br>COUNCIL</div>' +
          '<p class="verdict__reason">' + nl2br(b.reason || "") + "</p>" +
          '<div class="verdict__grid">' +
            '<div class="vcell"><b>想定ユーザー</b><span>' + esc(b.target || best.target) + "</span></div>" +
            '<div class="vcell"><b>実装難易度</b><span>' + esc(b.difficulty || "—") + "</span></div>" +
            '<div class="vcell"><b>開発優先度</b><span>' + esc(b.priority || "—") + "</span></div>" +
          "</div>" +
        "</div>";
    }

    els.result.innerHTML = html;
    els.resNote.textContent = "生成済み";
    state.analysis = analysis;
  }

  function renderError(msg) {
    var box = document.createElement("div");
    box.className = "alert";
    box.innerHTML = "<b>実行できませんでした</b>" + esc(msg);
    els.log.appendChild(box);
    scrollLog();
  }

  /* ---------------- run ---------------- */

  function validate() {
    var v = els.input.value.trim();
    if (!v) {
      els.input.focus();
      els.input.classList.add("is-invalid");
      setTimeout(function () { els.input.classList.remove("is-invalid"); }, 1200);
      return "議題を入力してください。";
    }
    if (state.mode === "url" && !/^https?:\/\//i.test(v)) return "URL は http:// または https:// で始めてください。";
    return null;
  }

  function setBusy(on) {
    state.running = on;
    els.runBtn.disabled = on;
    els.demoBtn.disabled = on;
    els.input.disabled = on;
    els.runBtn.querySelector("span").textContent = on ? "討論中…" : "評議会を招集";
  }

  function freshLog() {
    els.log.innerHTML = "";
    els.roster.hidden = true;
    els.roster.innerHTML = "";
    els.result.innerHTML = '<div class="empty empty--result"><div class="empty__seal">案</div>' +
      '<p class="empty__title">討論が始まりました</p><p class="empty__text">3 ラウンドの議論が終わると、ここに分析結果が表示されます。</p></div>';
    els.resNote.textContent = "進行中";
    resetSteps();
    state.personas = [];
    state.rounds = {};
    state.analysis = null;
  }

  async function runReal() {
    var key = getKey();
    if (!key) {
      els.settings.open = true;
      els.apiKey.focus();
      setRunState("API キーが必要", "error");
      renderError("OpenAI API キーが未設定です。左のカラムの「API 設定」を開いてキーを入力するか、「サンプルで試す」で画面を確認できます。");
      return;
    }

    var model = els.model.value.trim() || "gpt-4.1-mini";
    var count = Number(els.personaCount.value) || 6;
    var base = els.baseUrl.value.trim() || "https://api.openai.com/v1";
    var controller = new AbortController();
    state.abort = controller;
    state.sample = false;
    syncKeyState();

    var opts = { key: key, base: base, model: model, signal: controller.signal };

    try {
      /* 1. personas */
      step("personas", "active");
      setRunState("人格を編成中", "running");
      els.log.innerHTML = '<div class="thinking">ニュースを読み、討論に必要な人格を設計しています <b><i></i><i></i><i></i></b></div>';

      var pText = await BS.api.chat(Object.assign({}, opts, { messages: personaPrompt(count), json: true, temperature: 0.7 }));
      var pData = safeJSON(pText);
      if (!pData || !Array.isArray(pData.personas) || !pData.personas.length) throw new Error("人格の生成結果を解釈できませんでした。もう一度お試しください。");

      state.personas = pData.personas.slice(0, 7);
      state.summary = pData.summary || "";
      state.domain = pData.domain || "";
      step("personas", "done");
      renderRoster();

      els.log.innerHTML =
        '<div class="roundbar"><span class="roundbar__no">OPENING</span><span class="roundbar__label">議題と参加者</span><span class="roundbar__line"></span></div>' +
        '<div class="sumbox" style="margin:0 0 4px"><div><b>' + esc(pData.domain || "TOPIC") + "</b>" + nl2br(pData.summary || "") + "</div></div>";

      /* 2-4. rounds */
      var prev = [];
      var roundDefs = [
        { n: 1, key: "r1", label: "初期意見", el: "round1" },
        { n: 2, key: "r2", label: "反論・補足", el: "round2" },
        { n: 3, key: "r3", label: "結論整理", el: "round3" }
      ];

      for (var i = 0; i < roundDefs.length; i++) {
        var def = roundDefs[i];
        step(def.el, "active");
        setRunState("Round " + def.n + " 討論中", "running");

        var head = document.createElement("div");
        head.innerHTML = roundHead(def.n, def.label);
        els.log.appendChild(head.firstChild);

        var holder = document.createElement("div");
        holder.className = "round-holder";
        els.log.appendChild(holder);
        renderStream(holder, "", false);

        var buf = "";
        var text = await BS.api.chat(Object.assign({}, opts, {
          messages: roundPrompt(def.n, prev),
          temperature: 0.85,
          onDelta: function (piece, all) {
            buf = all;
            renderStream(holder, buf, true);
            scrollLog();
          }
        }));
        renderStream(holder, text, false);
        scrollLog();

        var items = parseUtterances(text);
        state.rounds[def.key] = items;
        prev.push({ label: "Round " + def.n + " " + def.label, items: items });
        step(def.el, "done");
      }

      /* 5. analysis */
      step("analysis", "active");
      setRunState("課題と事業案を分析中", "running");
      var thinking = document.createElement("div");
      thinking.className = "thinking";
      thinking.innerHTML = "討論を課題・事業案・評価に整理しています <b><i></i><i></i><i></i></b>";
      els.log.appendChild(thinking);
      scrollLog();

      var aText = await BS.api.chat(Object.assign({}, opts, { messages: analysisPrompt(), json: true, temperature: 0.4 }));
      var aData = safeJSON(aText);
      if (!aData || !aData.issues || !aData.proposals) throw new Error("分析結果を解釈できませんでした。もう一度お試しください。");
      thinking.remove();
      step("analysis", "done");
      setRunState("完了", "done");
      renderResults(aData);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      $$("li.is-active", els.steps).forEach(function (li) { li.classList.remove("is-active"); li.classList.add("is-error"); });
      setRunState("エラー", "error");
      renderError(err.message || String(err));
    } finally {
      setBusy(false);
      state.abort = null;
    }
  }

  function safeJSON(text) {
    try { return JSON.parse(text); } catch (e) {}
    var m = String(text || "").match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }

  async function runDemo(instant) {
    var topic = els.input.value.trim() || "農業DX";
    if (!els.input.value.trim()) els.input.value = topic;
    var count = Number(els.personaCount.value) || 6;
    state.sample = true;
    syncKeyState();

    var data = BS.demo.run(topic, count);
    var wait = instant ? 0 : 420;

    state.personas = data.personas;
    state.summary = data.summary;
    state.domain = data.domain;
    renderRoster();
    step("personas", "done");
    setRunState("サンプル実行中", "running");

    els.log.innerHTML =
      '<div class="roundbar"><span class="roundbar__no">SAMPLE</span><span class="roundbar__label">議題と参加者</span><span class="roundbar__line"></span></div>' +
      '<div class="sumbox" style="margin:0 0 4px"><div><b>' + esc(data.domain) + '／サンプル</b>' + nl2br(data.summary) + "</div></div>";

    var defs = [
      { n: 1, key: "r1", label: "初期意見", items: data.rounds.r1, step: "round1" },
      { n: 2, key: "r2", label: "反論・補足", items: data.rounds.r2, step: "round2" },
      { n: 3, key: "r3", label: "結論整理", items: data.rounds.r3, step: "round3" }
    ];

    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      step(d.step, "active");
      var head = document.createElement("div");
      head.innerHTML = roundHead(d.n, d.label);
      els.log.appendChild(head.firstChild);
      var holder = document.createElement("div");
      holder.className = "round-holder";
      els.log.appendChild(holder);

      if (instant) {
        holder.innerHTML = d.items.map(function (it) { return utterHTML({ name: it.name, text: it.text }); }).join("");
      } else {
        var acc = [];
        for (var j = 0; j < d.items.length; j++) {
          acc.push(d.items[j]);
          holder.innerHTML = acc.map(function (it) { return utterHTML({ name: it.name, text: it.text }); }).join("");
          scrollLog();
          await sleep(wait / d.items.length + 80);
        }
      }
      state.rounds[d.key] = d.items;
      step(d.step, "done");
    }

    step("analysis", "active");
    setRunState("分析を表示中", "running");
    if (!instant) await sleep(500);
    renderResults(data.analysis);
    step("analysis", "done");
    setRunState("サンプル表示", "done");
    els.resNote.textContent = "サンプル";
  }

  async function start(instant) {
    if (state.running) return;
    var invalid = validate();
    if (invalid) { setRunState("入力待ち", "idle"); renderError(invalid); return; }

    setBusy(true);
    freshLog();
    try {
      var params = new URLSearchParams(location.search);
      if (params.get("demo") === "1" && !els.input.value.trim()) {
        els.input.value = params.get("topic") || "農業DX";
      }
      await runReal();
    } finally {
      setBusy(false);
      state.abort = null;
    }
  }

  /* ---------------- events ---------------- */

  els.runBtn.addEventListener("click", function () { start(false); });

  els.demoBtn.addEventListener("click", async function () {
    if (state.running) return;
    setBusy(true);
    freshLog();
    try { await runDemo(false); } finally { setBusy(false); }
  });

  els.resetBtn.addEventListener("click", function () {
    if (state.abort) state.abort.abort();
    state.sample = false;
    syncKeyState();
    els.input.value = "";
    els.log.innerHTML = '<div class="empty"><div class="empty__seal">議</div>' +
      '<p class="empty__title">議題がまだありません</p>' +
      '<p class="empty__text">左のカラムにニュースやテーマを入れて「評議会を招集」を押してください。6 名の人格が 3 ラウンド討論します。</p></div>';
    els.roster.hidden = true;
    els.roster.innerHTML = "";
    els.result.innerHTML = '<div class="empty empty--result"><div class="empty__seal">案</div>' +
      '<p class="empty__title">分析はまだありません</p>' +
      '<p class="empty__text">討論が終わると、課題・原因・社会的影響・解決可能性、アプリ案 3 件の事業評価、最優秀案がここに並びます。</p></div>';
    els.resNote.textContent = "未生成";
    resetSteps();
    setRunState("待機中", "idle");
    state.personas = [];
    state.rounds = {};
    if (els.settings) els.settings.open = false;
  });

  /* ---------------- init ---------------- */

  initTheme();

  if (new URLSearchParams(location.search).get("flat") === "1") {
    document.documentElement.classList.add("qa-flat");
  }

  (function boot() {
    try {
      var savedMode = localStorage.getItem("bs-mode");
      if (savedMode && MODES[savedMode]) setMode(savedMode); else setMode("theme");
      var savedModel = localStorage.getItem("bs-model");
      if (savedModel) els.model.value = savedModel;
      var savedCount = localStorage.getItem("bs-count");
      if (savedCount) els.personaCount.value = savedCount;
    } catch (e) { setMode("theme"); }
  })();

  els.model.addEventListener("change", function () { try { localStorage.setItem("bs-model", els.model.value); } catch (e) {} });
  els.personaCount.addEventListener("change", function () { try { localStorage.setItem("bs-count", els.personaCount.value); } catch (e) {} });

  syncKeyState();
  var params = new URLSearchParams(location.search);
  if (params.get("demo") === "1") {
    els.input.value = params.get("topic") || "農業DX";
    setMode("theme");
    setBusy(true);
    freshLog();
    runDemo(params.get("instant") === "1").then(function () { setBusy(false); boom(); });
  }

  // JS が動いていることを計測側に知らせる
  function boom() { document.documentElement.setAttribute("data-ready", "1"); }
  boom();
})();
