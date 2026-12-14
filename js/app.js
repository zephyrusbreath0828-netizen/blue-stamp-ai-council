/* =========================================================
   app.js — 状態管理 / 実行フロー / 画面制御
   ========================================================= */
(function () {
  "use strict";

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var V = BS.views;
  var store = BS.store;

  var S = {
    view: "council",
    running: false,
    abort: null,
    sample: false,
    personas: [],
    rounds: [],
    analysis: null,
    article: null,
    ctx: null,
    share: { article: null, format: "short" },
    library: { q: "", tag: "", days: 0, sort: "new", status: "" },
    editingPersona: null
  };

  var MODE_COPY = {
    theme: { label: "自由テーマ", ph: "例：農業DX / 高齢化社会 / 生成AI活用 / サイバーセキュリティ", hint: "キーワードひとつでも討論は成立します。" },
    url: { label: "ニュース記事 URL", ph: "例：https://www.itmedia.co.jp/news/articles/2512/01/news000.html", hint: "記事を取得すると要約と討論テーマを生成します。本文は保存しません。" },
    text: { label: "ニュース本文", ph: "記事本文をそのまま貼り付けてください。", hint: "長文は冒頭 3,000 字程度までを推奨します。" },
    file: { label: "討論テーマ（資料から自動生成）", ph: "ファイルを読み込むと、AIがテーマを生成します", hint: "資料を読み込み、「要約のみ」→「討論実施」の順で進めます。" },
    video: { label: "討論テーマ（字幕から自動生成）", ph: "例：この動画の主張は小規模農家にも再現できるか", hint: "字幕を読み込み、「字幕校正」で確認してから討論します。" }
  };

  /* =========================================================
     init
     ========================================================= */

  function init() {
    S.quiet = new URLSearchParams(location.search).get("quiet") === "1";
    var rep = store.load();
    window.BS.storeReport = rep;
    /* v2.4.1: 既存データがある端末では初期化しない。読み込み失敗も「0件」として扱わない */
    var canSeed = !!(rep && rep.status === "new");
    if (canSeed) {
      try { BS.personas.seed(store); } catch (err) { console.warn("seed failed", err); }
      try { if (typeof BS.personas.seedDeck === "function") BS.personas.seedDeck(store); } catch (err) { console.warn("deck seed failed", err); }
    }
    migrateV1Theme();
    renderDataAlert(rep);
    /* 画面確認用: データ異常バナーの表示サンプル（データは変更しない） */
    if (new URLSearchParams(location.search).get("dataalert") === "1") {
      renderDataAlert({ status: "corrupt", corruptKeys: ["personas"], counts: store.counts(), notes: [], legacy: [] });
    }
    wireDataProtect();

    var st = store.settings();
    var paramTheme = new URLSearchParams(location.search).get("theme");
    applyTheme(paramTheme === "dark" || paramTheme === "light"
      ? paramTheme
      : (st.theme === "auto" ? (prefersDark() ? "dark" : "light") : st.theme));
    fillSettingsForm();
    setInputMode(st.inputMode || "theme");
    setDiscMode(st.discussionMode || "standard", true);
    setDebateStyle(st.debateStyle || "standard", true);
    setPersonaSource(st.personaSource || "library", true);

    if (!st.selectedPersonaIds || !st.selectedPersonaIds.length) {
      var first = store.enabledPersonas().slice(0, 6).map(function (p) { return p.id; });
      store.settings({ selectedPersonaIds: first });
    }

    fillModelSelects(st.provider || "gemini");
    $("#model").value = st.model || BS.api.DEFAULT_MODEL;
    $("#settingsModel").value = $("#model").value;
    $("#personaCount").value = String(st.personaCount);
    $("#customRounds").value = String(st.customRounds);

    renderPicker();
    if (window.BS.fileui) BS.fileui.mount();
    if (new URLSearchParams(location.search).get("filedemo") === "1") {
      setInputMode("file");
      if (window.BS.fileui) BS.fileui.demo();
    }
    renderSummaryCounts();
    updateEstimate();
    syncApiState();
    renderAllCounts();
    renderLibrary();
    renderPersonas();
    renderDashboard();

    bind();

    var params = new URLSearchParams(location.search);
    if (params.get("demo") === "1") {
      $("#briefInput").value = params.get("topic") || "農業DX";
      setInputMode("theme");
      startDemo(params.get("instant") === "1");
    }
    if (params.get("view")) showView(params.get("view"));
    if (window.BS.remote) BS.remote.load();
    document.documentElement.setAttribute("data-ready", "1");

  }

  function migrateV1Theme() {
    var st = store.settings();
    if (st.theme !== "auto") return;
    var v1 = null;
    try { v1 = localStorage.getItem("bs-theme"); } catch (e) {}
    if (v1 === "dark" || v1 === "light") store.settings({ theme: v1 });
  }

  function prefersDark() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    store.settings({ theme: t });
  }

  /* =========================================================
     view switching
     ========================================================= */

  function showView(name) {
    if (!$("#view-" + name)) return;
    S.view = name;
    $$(".view").forEach(function (v) { v.classList.toggle("is-on", v.id === "view-" + name); v.hidden = v.id !== "view-" + name; });
    $$(".tab").forEach(function (t) {
      var on = t.dataset.view === name;
      t.classList.toggle("is-on", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (name === "library") renderLibrary();
    if (name === "personas") renderPersonas();
    if (name === "dash") renderDashboard();
    if (name === "feeds" && window.BS.feedui) BS.feedui.render();
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }

  /* =========================================================
     brief controls
     ========================================================= */

  function setInputMode(mode) {
    var c = MODE_COPY[mode] || MODE_COPY.theme;
    $$(".seg [data-mode]").forEach(function (b) {
      var on = b.dataset.mode === mode;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("#briefLabel").textContent = c.label;
    $("#briefInput").placeholder = c.ph;
    $("#briefHint").textContent = c.hint;
    $("#briefInput").rows = mode === "text" ? 7 : (mode === "file" ? 3 : 4);
    var fp = $("#filePanel");
    if (fp) fp.hidden = mode !== "file";
    if (mode === "file" && window.BS.fileui) BS.fileui.mount();
    var vp = $("#videoPanel");
    if (vp) vp.hidden = mode !== "video";
    if (mode === "video" && window.BS.sveui) BS.sveui.mount();
    store.settings({ inputMode: mode });
  }

  function setDiscMode(mode, silent) {
    $$("#modeChips .chip").forEach(function (b) {
      var on = b.dataset.disc === mode;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    $("#customRoundsWrap").hidden = mode !== "custom";
    store.settings({ discussionMode: mode });
    if (!silent) updateEstimate();
    else updateEstimate();
  }

  function setDebateStyle(style, silent) {
    var s = BS.debate.styleOf(style);
    $$("#styleChips [data-style]").forEach(function (b) {
      var on = b.dataset.style === s.id;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    var note = $("#styleNote");
    if (note) note.textContent = s.note;
    store.settings({ debateStyle: s.id });
    if (!silent) updateEstimate();
  }

  function setPersonaSource(source, silent) {
    $$("[data-source]").forEach(function (b) {
      var on = b.dataset.source === source;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("#personaPicker").hidden = source !== "library";
    $("#autoPersonaNote").hidden = source !== "auto";
    $("#autoRow").hidden = source !== "auto";
    store.settings({ personaSource: source });
    updateEstimate();
  }

  function selectedIds() {
    var s = store.settings();
    var valid = {};
    store.personas().forEach(function (p) { valid[p.id] = true; });
    return (s.selectedPersonaIds || []).filter(function (id) { return valid[id]; });
  }

  function selectedPersonas() {
    return selectedIds().map(function (id) { return store.persona(id); }).filter(Boolean);
  }

  function renderPicker() {
    var ids = selectedIds();
    $("#personaPicker").innerHTML = V.pickerHTML(store.personas(), ids);
    renderSummaryCounts();
  }

  function renderSummaryCounts() {
    var src = store.settings().personaSource;
    var n = src === "library" ? selectedPersonas().length : Number($("#personaCount").value);
    var rounds = BS.council.roundsFor(store.settings().discussionMode, Number($("#customRounds").value));
    $("#rosterCount").textContent = n + " 名";
    $("#estPeople").textContent = n + " 名";
    var calls = rounds + (src === "auto" ? 3 : 2);
    $("#estCalls").textContent = rounds + " R / " + calls + " 回";
    $("#modeEstimate").textContent = rounds + " ラウンド";
    var sec = BS.council.estimate(rounds, n);
    $("#estTime").textContent = BS.council.fmtDuration(sec);
    if ($("#estCost") && store.settings().provider !== "openai") $("#estCost").textContent = "¥0（無料枠）";
  }

  function updateEstimate() {
    renderSummaryCounts();
    try {
      var s2 = store.settings();
      var people = (s2.personaSource === "auto" ? Number($("#personaCount").value) : selectedPersonas().length) || 0;
      var rds = BS.council.roundsFor(s2.discussionMode, Number($("#customRounds").value));
      var est = BS.debate.estimate(rds, Math.max(1, people), s2.debateStyle || "standard", s2.maxChars || 240);
      if ($("#estCalls")) $("#estCalls").textContent = est.calls + " 回（討論 " + rds + "＋分析・記事・評価）";
      if ($("#estChars")) $("#estChars").textContent = est.charsPerUtt + " 字";
    } catch (e) {}
  }

  /* =========================================================
     api state
     ========================================================= */

  function getKey() {
    try { return sessionStorage.getItem("bs-key") || ""; } catch (e) { return ""; }
  }

  function syncApiState() {
    var el = $("#apiState");
    var has = !!getKey();
    if (S.sample) {
      el.dataset.state = "demo";
      el.lastElementChild.textContent = "サンプル表示";
    } else if (S.running) {
      el.dataset.state = "busy";
      el.lastElementChild.textContent = "実行中";
    } else {
      el.dataset.state = has ? "on" : "off";
      el.lastElementChild.textContent = has ? "Gemini 接続可" : "API キー未設定";
    }
  }

  function setRun(label, kind) {
    var el = $("#runState");
    el.dataset.state = kind;
    el.lastElementChild.textContent = label;
  }

  function step(name, kind) {
    $$("#steps li").forEach(function (li) {
      if (li.dataset.step !== name) return;
      li.classList.remove("is-active", "is-done", "is-error");
      if (kind) li.classList.add("is-" + kind);
    });
  }

  function resetSteps() {
    $$("#steps li").forEach(function (li) { li.classList.remove("is-active", "is-done", "is-error"); });
  }

  function toast(msg, isError) {
    if (S.quiet) return;
    var el = $("#toast");
    el.textContent = msg;
    el.classList.toggle("is-error", !!isError);
    el.classList.add("is-on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("is-on"); }, 2600);
  }

  function scrollLog() {
    var pane = $(".pane--log");
    if (pane && pane.scrollHeight > pane.clientHeight) pane.scrollTop = pane.scrollHeight;
  }

  /* =========================================================
     run
     ========================================================= */

  function validate() {
    var v = $("#briefInput").value.trim();
    var modeNow = store.settings().inputMode;
    if (!v && modeNow === "video" && window.BS.sve && BS.sve.hasMaterial()) v = "（字幕から生成）";
    if (!v) {
      $("#briefInput").focus();
      $("#briefInput").classList.add("is-invalid");
      setTimeout(function () { $("#briefInput").classList.remove("is-invalid"); }, 1200);
      return "議題を入力してください。";
    }
    var mode = store.settings().inputMode;
    if (mode === "url" && !/^https?:\/\//i.test(v)) return "URL は http:// または https:// で始めてください。";
    if (mode === "url" && !(window.BS.newsCtx && window.BS.newsCtx.meta)) {
      return "先に「記事を取得」を押し、要約とテーマを生成してください。";
    }
    if (mode === "file") {
      var fc = window.BS.fileCtx;
      if (!fc || !fc.meta) return "先にファイルを読み込み、「要約のみ」で論点とテーマを生成してください。";
      if (!fc.summary) return "資料の要約がまだありません。「要約のみ」を押してください。";
    }
    if (mode === "video") {
      if (!window.BS.sve || !BS.sve.ready()) return "先に動画の字幕を読み込んでください（字幕タブ）。";
      var g = BS.sve.gate();
      if (g.state === "blocked") return "討論を保留しています：" + (g.reasons[0] || "");
      if (g.state === "need-review") return "確認待ちの候補があります。字幕校正タブで「採用」か「原字幕」を選んでください。";
      if (!BS.sve.hasMaterial()) return "字幕を読み込むか、討論テーマを入力してください。";
    }

    if (store.settings().personaSource === "library" && selectedPersonas().length < 3) {
      return "討論には 3 名以上の人格を選んでください（人格タブで追加できます）。";
    }
    return null;
  }

  function setBusy(on) {
    S.running = on;
    $("#runBtn").disabled = on;
    $("#demoBtn").disabled = on;
    $("#briefInput").disabled = on;
    $("#runBtn").querySelector("span").textContent = on ? "討論中…" : "評議会を招集";
    syncApiState();
  }

  function clearRun() {
    $("#log").innerHTML = "";
    $("#roster").hidden = true;
    $("#result").innerHTML = '<div class="empty empty--slim"><div class="empty__seal">案</div>' +
      '<p class="empty__title">討論を開始しました</p>' +
      '<p class="empty__text">3 ラウンドの議論が終わると、課題・アプリ案に続いて記事と共有文が生成されます。</p></div>';
    $("#resNote").textContent = "進行中";
    resetSteps();
    S.personas = [];
    S.rounds = [];
    S.analysis = null;
    S.article = null;
  }

  function ctxFromInput() {
    var st = store.settings();
    var ctx = {
      topic: $("#briefInput").value.trim(),
      mode: st.inputMode,
      summary: ""
    };
    var fc = window.BS.fileCtx;
    if (st.inputMode === "file" && fc && fc.meta) {
      ctx.file = {
        name: fc.meta.name, ext: fc.meta.ext, typeLabel: fc.meta.typeLabel,
        kind: fc.meta.kind, pages: fc.meta.pages, slides: fc.meta.slides,
        rows: fc.meta.rows, cols: fc.meta.cols, theme: fc.theme, points: fc.points || []
      };
      ctx.summary = fc.summary || "";
      ctx.source = {
        title: fc.meta.name,
        publisher: "アップロード資料",
        url: "",
        retrievedAt: new Date().toISOString(),
        via: "upload"
      };
    }
    if (st.inputMode === "video" && window.BS.sve && BS.sve.ready()) {
      var sv = BS.sve.state;
      var vmeta = BS.sve.verification();
      ctx.topic = ctx.topic || sv.topic || (sv.video && sv.video.title) || "";
      ctx.summary = (sv.normalized || "").slice(0, 1200);
      ctx.sve = {
        video: sv.video ? {
          id: sv.video.id, url: sv.video.url, title: sv.video.title, channel: sv.video.channel,
          publishedAt: sv.video.publishedAt, sourceType: sv.video.sourceType, language: sv.video.language
        } : null,
        material: BS.sve.materialText(),
        verification: vmeta,
        gate: sv.gate.state,
        corrected: BS.sve.correctedTranscript().slice(0, 6000),
        mode: sv.mode,
        audioChecked: sv.audioChecked
      };
      ctx.source = {
        title: (sv.video && sv.video.title) || "YouTube 動画",
        publisher: (sv.video && sv.video.channel) || "YouTube",
        url: (sv.video && sv.video.url) || "",
        publishedAt: (sv.video && sv.video.publishedAt) || "",
        retrievedAt: new Date().toISOString(),
        via: "youtube"
      };
      return ctx;
    }
    var news = window.BS.newsCtx;
    if (news && news.meta) {
      ctx.source = {
        title: news.meta.title || "",
        publisher: news.meta.publisher || "",
        url: news.meta.url,
        publishedAt: news.meta.publishedAt || "",
        retrievedAt: news.meta.retrievedAt || new Date().toISOString(),
        via: news.meta.via || ""
      };
      if (news.summary && news.summary.summary) ctx.summary = news.summary.summary;
    }
    return ctx;
  }

  async function startRun(runOpts) {
    runOpts = runOpts || {};
    if (S.running) return;
    var invalid = validate();
    if (invalid) { toast(invalid, true); setRun("入力待ち", "idle"); return; }

    var key = getKey();
    if (!key) {
      openDialog("#settingsDialog");
      $("#apiKey").focus();
      toast("API キーを入力するか、「サンプルで試す」で画面を確認できます。", true);
      return;
    }

    S.sample = false;
    S.quality = null;
    S.debateInfo = null;
    S.logFilters = null;
    var oldBar = document.getElementById("logFilters");
    if (oldBar) oldBar.remove();
    syncApiState();
    setBusy(true);
    clearRun();

    var st = store.settings();
    var model = $("#model").value.trim() || store.settings().model;
    var base = $("#baseUrl").value.trim() || store.settings().apiBase;
    var rounds = BS.council.roundsFor(st.discussionMode, Number($("#customRounds").value));
    var started = Date.now();
    var controller = new AbortController();
    S.abort = controller;
    var opts = { key: key, base: base, model: model, signal: controller.signal };

    var ctx = ctxFromInput();
    S.ctx = ctx;

    try {
      /* --- 1. personas --- */
      step("personas", "active");
      setRun("人格を編成中", "running");

      var personas;
      if (st.personaSource === "auto") {
        $("#log").innerHTML = '<div class="thinking">議題を読み、討論に必要な人格を設計しています <b><i></i><i></i><i></i></b></div>';
        var pText = await BS.api.chat(Object.assign({}, opts, {
          messages: BS.council.personaBuildPrompt(ctx, Number($("#personaCount").value)),
          json: true,
          temperature: 0.7
        }));
        var pData = BS.api.parseJSON(pText);
        if (!pData || !Array.isArray(pData.personas) || !pData.personas.length) {
          throw new Error("人格の生成結果を解釈できませんでした。もう一度お試しください。");
        }
        personas = pData.personas.slice(0, 7);
        if (!ctx.file) ctx.summary = pData.summary || "";
        ctx.domain = pData.domain || "";
        S.generatedPersonas = personas;
      } else {
        personas = selectedPersonas();
        ctx.domain = "";
        ctx.summary = "";
      }

      S.personas = personas;
      step("personas", "done");

      $("#roster").hidden = false;
      $("#roster").innerHTML = V.rosterHTML(personas);
      $("#log").innerHTML =
        V.roundHead(0, "議題と参加者").replace("ROUND 0", "OPENING") +
        (ctx.summary ? '<div class="sumbox"><div><b>' + V.esc(ctx.domain || "TOPIC") + "</b>" + V.nl2br(ctx.summary) + "</div></div>" : "");

      /* --- 2. rounds --- */
      step("rounds", "active");
      var prev = [];
      var styleId = st.debateStyle || "standard";
      var modId = st.moderator || "sharp";
      var mod = BS.debate.moderatorOf(modId);
      var calls = 0;
      var stagnationAll = [];

      for (var n = 1; n <= rounds; n++) {
        setRun("Round " + n + " / " + rounds, "running");

        var ph = BS.debate.phases(rounds, styleId).filter(function (p) { return p.n === n; })[0] || { key: "std" };
        var label = styleId === "heated" ? BS.debate.phaseLabel(ph.key, rounds) : roundLabel(n, rounds);

        var holder = document.createElement("div");
        holder.innerHTML = V.roundHead(n, label);
        $("#log").appendChild(holder.firstChild);

        var stream = document.createElement("div");
        stream.className = "round-holder";
        $("#log").appendChild(stream);
        stream.innerHTML = '<div class="thinking">発言を生成中 <b><i></i><i></i><i></i></b></div>';
        scrollLog();

        var stNotes = BS.debate.detectStagnation(prev, personas);
        var text = await BS.api.chat(Object.assign({}, opts, {
          messages: BS.debate.roundPrompt(ctx, personas, prev, n, rounds, { style: styleId, moderator: modId, stagnation: stNotes }),
          temperature: styleId === "heated" ? 0.9 : 0.85,
          onDelta: function (piece, all) {
            renderStream(stream, all, true);
            scrollLog();
          }
        }));
        calls++;

        var parsed = BS.debate.parse(text, personas, mod.name);
        var items = parsed.items;
        if (!items.length) {
          items = BS.council.parseUtterances(text).map(function (it, ix) {
            var hit = personas.filter(function (p) { return p.name === it.name; })[0];
            return { id: "u" + ix, name: it.name, role: hit ? hit.role : "", kind: "主張", stance: "", replyTo: "", blocks: it.blocks, text: "" };
          });
        }
        if (!items.length) throw new Error("討論の応答を解釈できませんでした（Round " + n + "）。");

        var round = { n: n, label: label, phase: ph.key, items: items, moderator: parsed.moderator, stagnation: stNotes };
        stream.innerHTML = BS.debate.roundHTML(round);
        stNotes.forEach(function (x) { if (stagnationAll.indexOf(x) < 0) stagnationAll.push(x); });

        S.rounds.push(round);
        prev.push(round);
        try {
          if (!S.logFilters) S.logFilters = BS.debate.mountFilters("#log");
          if (S.logFilters) S.logFilters.refresh();
        } catch (e) {}
        scrollLog();
      }
      step("rounds", "done");

      /* --- 3. analysis --- */
      step("analysis", "active");
      setRun("課題と事業案を分析中", "running");
      var think = document.createElement("div");
      think.className = "thinking";
      think.innerHTML = "討論を課題・事業案・評価に整理しています <b><i></i><i></i><i></i></b>";
      $("#log").appendChild(think);
      scrollLog();

      var aText = await BS.api.chat(Object.assign({}, opts, {
        messages: BS.council.analysisPrompt(ctx, S.rounds),
        json: true,
        temperature: 0.4
      }));
      var analysis = BS.api.parseJSON(aText);
      if (!analysis || !analysis.issues || !analysis.proposals) throw new Error("分析結果を解釈できませんでした。");
      S.analysis = analysis;
      think.remove();
      step("analysis", "done");

      /* --- 3.5 品質評価 --- */
      step("quality", "active");
      setRun("討論の品質を評価中", "running");
      var quality;
      try {
        var qText = await BS.api.chat(Object.assign({}, opts, {
          messages: BS.debate.qualityPrompt(ctx, S.rounds, personas, styleId),
          json: true,
          temperature: 0.2
        }));
        calls++;
        quality = BS.debate.normalizeQuality(BS.api.parseJSON(qText), { style: styleId, moderator: modId, model: model });
      } catch (qErr) {
        quality = BS.debate.normalizeQuality({ scores: {} }, { style: styleId, moderator: modId, model: model });
        quality.caveat = "品質評価に失敗しました（" + ((qErr && qErr.message) || qErr) + "）。討論そのものは保存されています。";
      }
      S.quality = quality;
      step("quality", "done");

      S.debateInfo = {
        style: styleId,
        moderator: modId,
        people: personas.length,
        rounds: rounds,
        utterances: S.rounds.reduce(function (a, r) { return a + r.items.length; }, 0),
        rebuttals: S.rounds.reduce(function (a, r) {
          return a + r.items.filter(function (i) { return i.kind === "反論" || i.kind === "再反論"; }).length;
        }, 0),
        stanceChanges: BS.debate.stanceTable(S.rounds),
        stagnation: stagnationAll,
        calls: calls,
        apiCalls: calls
      };
      ctx.debate = S.debateInfo;
      ctx.quality = S.quality;

      /* --- 4. article --- */
      var article = null;
      if (st.autoArticle || runOpts.forceArticle) {
        step("article", "active");
        setRun("記事を執筆中", "running");
        article = await makeArticle(opts, ctx, S.rounds, analysis, personas);
        S.article = article;
        step("article", "done");
      }

      /* --- 5. archive --- */
      step("archive", "active");
      var saved = archive(ctx, analysis, article, personas, rounds, Date.now() - started, st, model);
      step("archive", "done");

      setRun(S.sample ? "サンプル表示" : "完了", "done");
      renderResult();
      if (saved && saved.ok) toast("記事を保存しました " + saved.article.serial);
      else if (saved && !saved.ok) toast("保存に失敗しました（容量不足の可能性）。記事は表示されています。", true);
      renderAllCounts();
      renderLibrary();
      renderDashboard();
    } catch (err) {
      if (err && err.name === "AbortError") { setRun("中断しました", "idle"); return; }
      $$("#steps li.is-active").forEach(function (li) { li.classList.remove("is-active"); li.classList.add("is-error"); });
      setRun("エラー", "error");
      showError(err.message || String(err));
    } finally {
      setBusy(false);
      S.abort = null;
    }
  }

  function roundLabel(n, total) {
    if (total === 1) return "要点整理";
    if (n === 1) return "初期意見";
    if (n === 2) return "反論・補足";
    if (n === total) return "結論整理";
    if (n === total - 1) return "実行可能性の検証";
    return "論点の深化";
  }

  function renderStream(container, text, caret) {
    var items = BS.council.parseUtterances(text);
    if (!items.length) {
      container.innerHTML = '<div class="thinking">発言を生成中 <b><i></i><i></i><i></i></b></div>';
      return;
    }
    var names = S.personas.map(function (p) { return p.name; });
    items = items.map(function (it) {
      var hit = S.personas.filter(function (p) { return p.name === it.name; })[0];
      return { name: it.name, role: hit ? hit.role : "", blocks: it.blocks };
    });
    container.innerHTML = items.map(function (it) { return V.utterHTML(it, names); }).join("") +
      (caret ? '<span class="caret"></span>' : "");
  }

  function showError(msg) {
    var box = document.createElement("div");
    box.className = "alert";
    box.innerHTML = "<b>実行できませんでした</b>" + V.esc(msg);
    $("#log").appendChild(box);
    scrollLog();
  }

  async function makeArticle(opts, ctx, rounds, analysis, personas) {
    try {
      var aText = await BS.api.chat(Object.assign({}, opts, {
        messages: BS.article.prompt(ctx, rounds, analysis, personas),
        json: true,
        temperature: 0.5
      }));
      var raw = BS.api.parseJSON(aText);
      if (!raw) throw new Error("no json");
      return BS.article.normalize(raw, ctx, personas, rounds);
    } catch (e) {
      var fb = BS.article.fallback(ctx, rounds, analysis, personas);
      return BS.article.normalize(fb, ctx, personas, rounds);
    }
  }

  /* 記事の品質評価（5観点・100点）。失敗しても fallbackScore で必ず表示する */
  function scheduleScore(article, model) {
    if (!article || article.score) return;
    function apply(raw) {
      var sc = BS.article.normalizeScore(raw);
      var upd = store.patchArticle(article.id, { score: sc });
      if (upd) { S.article = upd; if (!S.running) renderResult(); }
    }
    if (S.sample) { apply(BS.article.fallbackScore(article)); return; }
    var key = getKey();
    if (!key) return;
    BS.api.chat({
      key: key,
      base: store.settings().apiBase,
      model: model,
      json: true,
      temperature: 0.3,
      messages: BS.article.scorePrompt(S.ctx || {}, article)
    }).then(function (t) {
      var data = BS.api.parseJSON(t);
      apply(data || BS.article.fallbackScore(article));
      store.addRevision(article.id, "品質評価を追加");
    }).catch(function () {
      apply(BS.article.fallbackScore(article));
    });
  }

  function archive(ctx, analysis, article, personas, rounds, durationMs, st, model) {
    var disc = store.addDiscussion({
      topic: ctx.topic,
      domain: (analysis && analysis.summary ? ctx.domain : ctx.domain) || "未分類",
      mode: st.discussionMode,
      rounds: rounds,
      personaNames: personas.map(function (p) { return p.name; }),
      durationMs: durationMs
    });

    store.bumpPersonaUse(personas.map(function (p) { return p.name; }));

    if (!article) return null;

    var payload = {
      title: article.title,
      topic: ctx.topic,
      domain: ctx.domain || (analysis && analysis.domain) || "未分類",
      tags: article.tags,
      summary: article.summary,
      keyPoints: article.keyPoints,
      personaSummaries: article.personaSummaries,
      agreements: article.agreements,
      disagreements: article.disagreements,
      conclusion: article.conclusion,
      share: article.share,
      transcript: S.rounds,
      meta: { model: model, rounds: rounds, personaCount: personas.length, mode: st.discussionMode, durationMs: durationMs },
      source: ctx.source || null,
      file: ctx.file || null,
      verification: ctx.sve ? ctx.sve.verification : null,
      debate: S.debateInfo || null,
      quality: S.quality || null,
      articleExtras: article.flashpoints ? {
        flashpoints: article.flashpoints, keyRebuttals: article.keyRebuttals,
        stanceShifts: article.stanceShifts, unresolved: article.unresolved,
        reflection: article.reflection, nextChecks: article.nextChecks
      } : null,
      sourceNote: article.sourceNote || "",
      score: null,
      overview: article.overview || article.summary,
      actions: article.actions || [],
      status: "draft",
      origin: "local",
      discussionId: disc.id
    };

    var res = store.saveArticle(payload);
    if (res.ok) {
      disc.articleId = res.article.id;
      S.article = res.article;
      scheduleScore(res.article, model);
    }
    return res;
  }

  /* =========================================================
     result rendering
     ========================================================= */

  function verifCard(v) {
    if (!v) return "";
    var g = { ready: "通常実行", conditional: "条件付き実行", "need-review": "確認待ち", blocked: "保留" }[v.gate] || v.gate || "—";
    return '<div class="verifcard"><div class="verifcard__head"><b>情報源の信頼性</b><span class="mono">SVE / ' + V.esc(g) + '</span></div>' +
      '<div class="verifcard__grid">' +
        "<div><span>字幕</span><b>" + V.esc(v.subtitleSource || "貼り付け") + "</b></div>" +
        "<div><span>校正候補</span><b>" + (v.candidateCount || 0) + " 件</b></div>" +
        "<div><span>採用</span><b>" + (v.accepted || 0) + " 件</b></div>" +
        "<div><span>音声照合</span><b>" + (v.audioChecked ? "実施" : "未実施") + "</b></div>" +
        "<div><span>ユーザー確認</span><b>" + (v.userConfirmed ? "あり" : "なし") + "</b></div>" +
        "<div><span>未確認</span><b>" + ((v.pending || 0) + (v.held || 0)) + " 件</b></div>" +
      "</div>" +
      ((v.unverified || []).length ? "<ul>" + v.unverified.slice(0, 4).map(function (x) { return "<li>" + V.esc(x) + "</li>"; }).join("") + "</ul>" : "") +
      (v.videoUrl ? '<p class="mono"><a href="' + V.esc(v.videoUrl) + '" target="_blank" rel="noopener noreferrer">元動画</a></p>' : "") +
      "</div>";
  }

  function renderResult() {
    var html = "";
    var a = S.article;

    html += '<div class="actionbar"><span class="actionbar__label">' +
      (a ? '<span class="art__serial">' + V.esc(a.serial) + "</span><span>ARCHIVED</span>" : "<span>OUTPUT</span>") +
      "</span>" +
      (a ? '<button class="btn btn--primary btn--sm" data-act="share-article" data-id="' + V.esc(a.id) + '">X 共有文</button>' +
           '<button class="btn btn--ghost btn--sm" data-act="open-article" data-id="' + V.esc(a.id) + '">記事を開く</button>' +
           '<button class="btn btn--quiet btn--sm" data-act="toggle-status" data-id="' + V.esc(a.id) + '">' + (a.status === "published" ? "非公開に戻す" : "公開する") + '</button>'
         : '<span class="mono">記事は手動生成できます（設定で自動生成をオン）</span>') +
      "</div>";

    if (a && !a.score && S.sample && BS.article && BS.article.fallbackScore) a.score = BS.article.fallbackScore(a);
    if (a) html += V.scoreHTML(a.score) + V.sourceHTML(a.source);
    if (S.ctx && S.ctx.sve) html += verifCard(S.ctx.sve.verification);
    if (S.debateInfo) html += BS.debate.summaryHTML(S.debateInfo, S.quality);
    html += V.analysisHTML(S.analysis);

    if (a) {
      html += '<div class="card article-preview"><div class="card__head">' +
        '<h3 class="card__title">記事化<small>Article</small></h3>' +
        '<span class="mono">' + V.esc(a.serial) + "</span></div>" +
        V.articleHTML(a, { actions: true }) + "</div>";
    }

    $("#result").innerHTML = html;
    $("#resNote").textContent = a ? "保存済み " + a.serial : "生成済み";
  }

  /* =========================================================
     demo
     ========================================================= */

  async function startDemo(instant) {
    if (S.running) return;
    var topic = $("#briefInput").value.trim() || "農業DX";
    if (!$("#briefInput").value.trim()) $("#briefInput").value = topic;

    S.sample = true;
    syncApiState();
    setBusy(true);
    clearRun();

    var st = store.settings();
    var rounds = BS.council.roundsFor(st.discussionMode, Number($("#customRounds").value));
    var data = BS.demo.run(topic, Number($("#personaCount").value) || 6, rounds);

    S.personas = data.personas;
    S.ctx = { topic: topic, mode: "theme", summary: data.summary, domain: data.domain };
    step("personas", "done");
    setRun("サンプル実行中", "running");

    $("#roster").hidden = false;
    $("#roster").innerHTML = V.rosterHTML(data.personas);
    $("#log").innerHTML =
      V.roundHead(0, "議題と参加者").replace("ROUND 0", "SAMPLE") +
      '<div class="sumbox"><div><b>' + V.esc(data.domain) + "／サンプル</b>" + V.nl2br(data.summary) + "</div></div>";

    var names = data.personas.map(function (p) { return p.name; });
    step("rounds", "active");

    for (var i = 0; i < data.rounds.length; i++) {
      var r = data.rounds[i];
      var head = document.createElement("div");
      head.innerHTML = V.roundHead(r.n, r.label);
      $("#log").appendChild(head.firstChild);

      var holder = document.createElement("div");
      holder.className = "round-holder";
      $("#log").appendChild(holder);

      var items = r.items.map(function (it) {
        var hit = data.personas.filter(function (p) { return p.name === it.name; })[0];
        return { name: it.name, role: hit ? hit.role : "", blocks: it.blocks };
      });

      if (instant) {
        holder.innerHTML = items.map(function (it) { return V.utterHTML(it, names); }).join("");
      } else {
        for (var j = 0; j < items.length; j++) {
          holder.insertAdjacentHTML("beforeend", V.utterHTML(items[j], names));
          scrollLog();
          await new Promise(function (r2) { setTimeout(r2, 160); });
        }
      }
      S.rounds.push({ n: r.n, label: r.label, items: items });
      scrollLog();
    }
    step("rounds", "done");

    setRun("分析を作成中", "running");
    step("analysis", "active");
    if (!instant) await new Promise(function (r) { setTimeout(r, 350); });
    S.analysis = data.analysis;
    step("analysis", "done");

    step("article", "active");
    step("article", "done");
    step("archive", "active");

    var articlePayload = Object.assign({}, data.article, {
      views: 0,
      meta: { model: "サンプル", rounds: rounds, personaCount: names.length, mode: st.discussionMode, durationMs: 0 }
    });
    var res = store.saveArticle(articlePayload);
    if (res.ok) S.article = res.article;
    store.bumpPersonaUse(names);
    store.addDiscussion({
      topic: topic,
      domain: data.domain,
      mode: st.discussionMode,
      rounds: rounds,
      personaNames: names,
      durationMs: 0,
      articleId: res.ok ? res.article.id : null
    });
    step("archive", "done");

    setRun("サンプル表示", "done");
    renderResult();
    renderAllCounts();
    renderLibrary();
    renderDashboard();
    setBusy(false);
    toast(res.ok ? "サンプル記事を保存しました（キー不要のデモ）" : "サンプルを表示しました（保存は失敗）", !res.ok);
  }

  /* =========================================================
     library
     ========================================================= */

  function renderLibrary() {
    var st = store.settings();
    var themes = store.stats().themes || [];
    var sel = $("#themeFilter");
    if (sel) {
      var cur = S.library.theme || "";
      sel.innerHTML = '<option value="">すべてのテーマ</option>' + themes.map(function (t) {
        return '<option value="' + V.esc(t.label) + '"' + (t.label === cur ? " selected" : "") + ">" + V.esc(t.label) + "</option>";
      }).join("");
    }
    var list = store.search({
      q: S.library.q,
      tag: S.library.tag,
      theme: S.library.theme || "",
      days: S.library.days,
      status: S.library.status || "",
      sort: S.library.sort
    });
    $("#libraryGrid").innerHTML = V.libraryHTML(list, {
      filtered: !!(S.library.q || S.library.tag || S.library.theme || S.library.days || S.library.status)
    });
    $("#tagBar").innerHTML = V.tagBarHTML(store.allTags(), S.library.tag);
  }

  /* =========================================================
     personas
     ========================================================= */

  function renderPersonas() {
    var list = store.personas();
    $("#personaGrid").innerHTML = list.map(function (p, i) { return V.personaCardHTML(p, i); }).join("") ||
      '<div class="empty"><div class="empty__seal">人</div><p class="empty__title">人格がいません</p>' +
      '<p class="empty__text">「人格を追加」または「プリセットを復元」から始めてください。</p></div>';
    $("#templateBar").innerHTML = V.templateBarHTML(store.templates());
    $("#tplCount").textContent = store.templates().length + " 件";
    renderPicker();
  }

  function dupPersona(id) {
    var p = id ? store.persona(id) : null;
    if (!p) return;
    var copy = Object.assign({}, p, { name: (p.name || "人格") + "（複製）", builtin: false, useCount: 0, enabled: true });
    delete copy.id;
    var fn = store.savePersona || store.upsertPersona || store.addPersona;
    var saved = fn ? fn(copy) : null;
    closeDialog($("#personaDialog"));
    renderPersonas();
    renderPicker();
    toast("人格を複製しました。");
    if (saved && saved.id) setTimeout(function () { openPersona(saved.id); }, 180);
  }

  function openPersona(id) {
    var p = id ? store.persona(id) : null;
    S.editingPersona = p ? p.id : null;
    $("#personaDlgTitle").textContent = p ? "人格を編集" : "人格を追加";
    $("#pId").value = p ? p.id : "";
    $("#pName").value = p ? p.name : "";
    $("#pRole").value = p ? p.role || "" : "";
    $("#pExpertise").value = p ? p.expertise || "" : "";
    $("#pPersonality").value = p ? p.personality || "" : "";
    $("#pStyle").value = p ? p.style || "" : "";
    $("#pValues").value = p ? p.values || "" : "";
    $("#pEvidence").value = p ? p.evidence || "" : "";
    if ($("#pTone")) $("#pTone").value = p ? p.tone || "" : "";
    var dup = $("#pDupBtn");
    if (dup) {
      dup.hidden = !p;
      if (!dup.dataset.bound) {
        dup.dataset.bound = "1";
        dup.addEventListener("click", function () { dupPersona(S.editingPersona); });
      }
    }
    $("#pEnabled").checked = p ? p.enabled !== false : true;
    openDialog("#personaDialog");
    setTimeout(function () { $("#pName").focus(); }, 60);
  }

  function submitPersona(e) {
    e.preventDefault();
    try {
      store.savePersona({
        id: $("#pId").value,
        name: $("#pName").value.trim(),
        role: $("#pRole").value.trim(),
        expertise: $("#pExpertise").value.trim(),
        personality: $("#pPersonality").value.trim(),
        style: $("#pStyle").value.trim(),
        values: $("#pValues").value.trim(),
        evidence: $("#pEvidence").value.trim(),
      tone: $("#pTone") ? $("#pTone").value.trim() : "",
        enabled: $("#pEnabled").checked
      });
      closeDialog("#personaDialog");
      renderPersonas();
      renderDashboard();
      renderAllCounts();
      toast("人格を保存しました");
    } catch (err) {
      toast(err.message, true);
    }
  }

  /* =========================================================
     dashboard
     ========================================================= */

  function renderDashboard() {
    var s = store.stats();
    $("#statsGrid").innerHTML = V.statsHTML(s);
    $("#themeBars").innerHTML = V.themeBarsHTML(s.themes);
    $("#tagBars").innerHTML = V.tagBarsHTML(store.allTags());
    $("#personaRank").innerHTML = V.personaRankHTML(s.personaRank);
    $("#recentList").innerHTML = V.recentHTML(s.recent);
    $("#dataInfo").textContent = fmtBytes(store.usage());
    $("#footStorage").textContent = store.isMemory() ? "memory only" : "local · " + fmtBytes(store.usage());
  }

  function fmtBytes(n) {
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1024 / 1024).toFixed(2) + " MB";
  }

  function renderAllCounts() {
    $("#tabCountArticles").textContent = store.articles().length;
    $("#tabCountPersonas").textContent = store.enabledPersonas().length;
  }

  /* =========================================================
     article / share dialogs
     ========================================================= */

  function openArticle(id) {
    var a = store.viewArticle(id);
    if (!a) { toast("記事が見つかりません", true); return; }
    $("#articleBody").innerHTML = V.articleHTML(a, { fromLibrary: true, actions: false, manage: true });
    var pb = $("#articlePublishBtn");
    if (pb) pb.textContent = a.status === "published" ? "非公開に戻す" : "公開する";
    $("#articleKicker").textContent = "Article " + (a.serial || "");
    $("#articleDialog").dataset.articleId = a.id;
    openDialog("#articleDialog");
    renderLibrary();
  }

  function openShare(id) {
    var a = id === "current" ? S.article : store.article(id);
    if (!a) { toast("記事が見つかりません", true); return; }
    S.share.article = a;
    S.share.format = "short";
    $$("#shareTabs [data-format]").forEach(function (b) {
      var on = b.dataset.format === "short";
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("#adapterList").innerHTML = V.adaptersHTML();
    setShareText(BS.share.compose(a, "short"));
    openDialog("#shareDialog");
  }

  function setShareText(text) {
    $("#shareText").value = text;
    updateShareCount();
  }

  function updateShareCount() {
    var n = BS.share.count($("#shareText").value);
    var el = $("#shareCount");
    el.textContent = n + " 字";
    el.classList.toggle("over", n > BS.share.LIMIT);
    var warn = $("#shareWarn");
    if (S.share.format === "thread") warn.textContent = "スレッドは " + BS.share.threadParts(S.share.article).length + " 投稿";
    else warn.textContent = n > BS.share.LIMIT ? "280 字を超えています" : "上限 280 字";
  }

  async function copyShare() {
    var ok = await BS.share.copy($("#shareText").value);
    toast(ok ? "コピーしました" : "コピーできませんでした（手動で選択してください）", !ok);
  }

  async function openX() {
    var text = $("#shareText").value;
    if (!text.trim()) { toast("投稿文が空です", true); return; }

    if (S.share.format === "thread") {
      var parts = BS.share.threadParts(S.share.article);
      await BS.share.copy(parts.slice(1).join("\n\n"));
      BS.share.openX(parts[0] || text);
      toast("1件目を X で開きました。2件目以降はコピー済みです。");
      return;
    }
    BS.share.openX(text);
    toast("X の投稿画面を開きました");
  }

  async function copyArticle(id) {
    var a = id === "current" ? S.article : store.article(id);
    if (!a) return;
    var ok = await BS.share.copy(V.articlePlain(a));
    toast(ok ? "記事本文をコピーしました" : "コピーできませんでした", !ok);
  }

  /* =========================================================
     dialogs helper
     ========================================================= */

  function openDialog(sel) {
    var d = $(sel);
    if (!d) return;
    if (typeof d.showModal === "function") { if (!d.open) d.showModal(); }
    else d.setAttribute("open", "");
  }

  function closeDialog(sel) {
    var d = $(sel);
    if (!d) return;
    if (typeof d.close === "function" && d.open) d.close();
    else d.removeAttribute("open");
  }

  /* =========================================================
     settings / data
     ========================================================= */

  function tesc(v) {
    return String(v == null ? "" : v).replace(/[&<>"]/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c];
    });
  }

  /* モデル選択（討論パネル / 設定）を API 側の一覧から生成する */
  function fillModelSelects(provider) {
    var list = BS.api.modelsFor(provider || "gemini");
    var def = provider === "openai" ? "gpt-4.1-mini" : BS.api.DEFAULT_MODEL;
    var nodes = document.querySelectorAll("select[data-model-select]");
    for (var i = 0; i < nodes.length; i++) {
      var sel = nodes[i];
      var keep = sel.value || def;
      sel.innerHTML = list.map(function (m) {
        return '<option value="' + tesc(m.id) + '">' + tesc(m.label) + "（" + tesc(m.note) + "）</option>";
      }).join("");
      sel.value = keep;
      if (!sel.value) sel.value = def;
    }
  }

  function resetTestResult() {
    var box = $("#testApiResult");
    var meta = $("#testApiMeta");
    if (box) { box.hidden = true; box.className = "testresult"; box.innerHTML = ""; }
    if (meta) meta.textContent = "未実行";
  }

  function renderTestResult(res, model) {
    var box = $("#testApiResult");
    var meta = $("#testApiMeta");
    if (!box) return;
    box.hidden = false;
    box.className = "testresult " + (res.ok ? "is-ok" : "is-ng");
    var right = (res.ok ? "OK" : "NG") + (model ? " · " + model : "") +
      (res.status ? " · HTTP " + res.status : "") +
      (typeof res.latencyMs === "number" ? " · " + res.latencyMs + " ms" : "");
    box.innerHTML =
      '<div class="testresult__head"><b>' + tesc(res.title || (res.ok ? "接続OK" : "接続失敗")) + "</b>" +
      '<span class="mono">' + tesc(right) + "</span></div>" +
      '<p class="testresult__msg">' + tesc(res.message || "") + "</p>" +
      (res.hint ? '<p class="testresult__hint">' + tesc(res.hint) + "</p>" : "");
    if (meta) meta.textContent = res.ok ? "接続OK" : (res.title || "失敗");
  }

  function fillSettingsForm() {
    var st = store.settings();
    $("#baseUrl").value = st.apiBase || "https://generativelanguage.googleapis.com/v1beta";
    $("#provider").value = st.provider || "gemini";
    fillModelSelects(st.provider || "gemini");
    $("#settingsModel").value = st.model || BS.api.DEFAULT_MODEL;
    $("#ghRepo").value = st.ghRepo || "";
    $("#ghToken").value = window.BS.publish ? BS.publish.token() : "";
    $("#autoArticle").checked = st.autoArticle !== false;
    $("#apiKey").placeholder = getKey() ? "設定済み（変更する場合のみ入力）" : "AIza...（Gemini 無料キー）";
    $("#schemaInfo").textContent = "v" + (store.state.meta ? store.state.meta.schema : store.SCHEMA);
    var meta = store.state.meta || {};
    $("#migrateInfo").textContent = meta.migratedFrom
      ? meta.migratedFrom + " → 2.0（" + (meta.migrationNotes || []).length + " 項目）"
      : "新規インストール";
    $("#dataInfo").textContent = fmtBytes(store.usage());
  }

  $("#apiKey") && null;

  function download(filename, text) {
    var blob = new Blob([text], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function exportBackup() {
    var data = store.exportAll();
    var d = new Date();
    var name = "bluestamp-council-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".json";
    download(name, JSON.stringify(data, null, 2));
    toast("バックアップを書き出しました");
  }

  function importFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result));
        var res = store.importAll(data);
        renderLibrary();
        renderPersonas();
        renderDashboard();
        renderAllCounts();
        toast("読み込みました（人格 " + res.personas + " / 記事 " + res.articles + "）");
      } catch (e) {
        toast("読み込めませんでした：" + e.message, true);
      }
    };
    reader.readAsText(file);
  }

  /* =========================================================
     events
     ========================================================= */

  function bind() {
    document.addEventListener("click", function (e) {
      var tab = e.target.closest("[data-view], [data-view-link]");
      if (tab && tab.dataset) {
        e.preventDefault();
        showView(tab.dataset.view || tab.dataset.viewLink);
        return;
      }

      var modeBtn = e.target.closest("[data-mode]");
      if (modeBtn) { setInputMode(modeBtn.dataset.mode); return; }

      var discBtn = e.target.closest("#modeChips [data-disc]");
      if (discBtn) { setDiscMode(discBtn.dataset.disc); return; }

      var styleBtn = e.target.closest("[data-style]");
      if (styleBtn) { setDebateStyle(styleBtn.dataset.style); return; }

      var srcBtn = e.target.closest("[data-source]");
      if (srcBtn) { setPersonaSource(srcBtn.dataset.source); return; }

      var pick = e.target.closest(".pick");
      if (pick && pick.dataset.id) {
        togglePick(pick.dataset.id);
        return;
      }

      var tag = e.target.closest("[data-tag]");
      if (tag) {
        S.library.tag = tag.dataset.tag || "";
        store.settings({ lastTag: S.library.tag });
        renderLibrary();
        return;
      }

      var close = e.target.closest("[data-close]");
      if (close) {
        var d = close.closest("dialog");
        if (d) closeDialog("#" + d.id);
        return;
      }

      var act = e.target.closest("[data-act]");
      if (act) { handleAction(act.dataset.act, act.dataset.id, act); return; }

      var card = e.target.closest(".acard");
      if (card) { openArticle(card.dataset.id); return; }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.classList && e.target.classList.contains("acard")) {
        openArticle(e.target.dataset.id);
      }
    });

    $("#runBtn").addEventListener("click", startRun);
    $("#demoBtn").addEventListener("click", function () { startDemo(false); });
    $("#resetBtn").addEventListener("click", function () {
      if (S.abort) S.abort.abort();
      S.sample = false;
      S.article = null;
      S.analysis = null;
      S.rounds = [];
      syncApiState();
      $("#briefInput").value = "";
      $("#log").innerHTML = '<div class="empty"><div class="empty__seal">議</div><p class="empty__title">議題がまだありません</p>' +
        '<p class="empty__text">左のカラムにニュースやテーマを入れて「評議会を招集」を押してください。</p></div>';
      $("#roster").hidden = true;
      $("#result").innerHTML = '<div class="empty empty--slim"><div class="empty__seal">案</div><p class="empty__title">分析はまだありません</p>' +
        '<p class="empty__text">討論が終わると、課題・アプリ案・記事・共有文が生成されます。</p></div>';
      $("#resNote").textContent = "未生成";
      resetSteps();
      setRun("待機中", "idle");
    });

    $("#themeBtn").addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
    });

    $("#settingsBtn").addEventListener("click", function () {
      fillSettingsForm();
      openDialog("#settingsDialog");
    });

    $("#briefInput").addEventListener("input", function () { updateEstimate(); });

    $("#personaCount").addEventListener("change", function () {
      store.settings({ personaCount: Number($("#personaCount").value) });
      updateEstimate();
    });

    $("#customRounds").addEventListener("input", function () {
      store.settings({ customRounds: Number($("#customRounds").value) });
      updateEstimate();
    });

    $("#model").addEventListener("change", function () {
      store.settings({ model: $("#model").value.trim() });
    });

    $("#searchInput").addEventListener("input", function () {
      S.library.q = $("#searchInput").value;
      renderLibrary();
    });

    $("#dateFilter").addEventListener("change", function () {
      S.library.days = Number($("#dateFilter").value) || 0;
      renderLibrary();
    });

    $("#sortFilter").addEventListener("change", function () {
      S.library.sort = $("#sortFilter").value;
      renderLibrary();
    });

    $("#statusFilter").addEventListener("change", function () {
      S.library.status = $("#statusFilter").value;
      renderLibrary();
    });

    $("#provider").addEventListener("change", function () {
      var p = $("#provider").value;
      var gemini = p !== "openai";
      var model = gemini ? BS.api.DEFAULT_MODEL : "gpt-4.1-mini";
      store.settings({
        provider: p,
        model: model,
        apiBase: gemini ? BS.api.GEMINI_BASE : "https://api.openai.com/v1"
      });
      fillModelSelects(p);
      $("#model").value = model;
      $("#settingsModel").value = model;
      $("#baseUrl").value = gemini ? BS.api.GEMINI_BASE : "https://api.openai.com/v1";
      resetTestResult();
      updateEstimate();
      toast(gemini ? "Gemini（無料枠）に切り替えました" : "OpenAI（有料）に切り替えました");
    });

    $("#settingsModel").addEventListener("change", function () {
      var model = $("#settingsModel").value;
      store.settings({ model: model });
      var m = $("#model");
      if (m) m.value = model;
      $("#modelHint").textContent = model === "gemini-3.5-flash-lite"
        ? "無料枠で最も安定して動作する推奨モデルです。"
        : model === "gemini-3.5-flash"
          ? "品質と速度のバランス型。無料枠の回数上限は Flash-Lite より少なめです。"
          : "高品質ですが無料枠の上限が低く、長い討論ではレート制限にかかりやすいモデルです。";
      resetTestResult();
      updateEstimate();
      toast("モデルを " + model + " に変更しました");
    });

    $("#testApiBtn").addEventListener("click", async function () {
      var btn = $("#testApiBtn");
      var key = ($("#apiKey").value || "").trim() || getKey();
      var provider = $("#provider").value;
      var model = $("#settingsModel").value || (provider === "openai" ? "gpt-4.1-mini" : BS.api.DEFAULT_MODEL);
      var base = $("#baseUrl").value.trim();

      if (!key) {
        renderTestResult({ ok: false, kind: "key", title: "APIキーエラー",
          message: "API キーが入力されていません。", hint: "上の API キー欄に入力してから実行してください。" }, model);
        $("#apiKey").focus();
        return;
      }

      btn.disabled = true;
      var label = btn.textContent;
      btn.textContent = "テスト中…";
      $("#testApiMeta").textContent = "接続しています…";

      var res;
      try {
        res = await BS.api.testConnection({ key: key, model: model, base: base, provider: provider });
      } catch (err) {
        res = { ok: false, kind: "network", title: "ネットワークエラー",
          message: (err && err.message) || "接続に失敗しました。",
          hint: "通信環境を確認し、もう一度お試しください。" };
      }
      btn.disabled = false;
      btn.textContent = label;
      renderTestResult(res, res.model || model);
      if (res.ok) toast("接続OK：" + (res.model || model) + "（" + res.latencyMs + " ms）");
      else toast(res.title + "：" + (res.message || ""), true);
    });

    $("#ghRepo").addEventListener("change", function () {
      store.settings({ ghRepo: $("#ghRepo").value.trim() });
    });

    $("#ghToken").addEventListener("input", function () {
      if (window.BS.publish) BS.publish.setToken($("#ghToken").value.trim());
    });

    $("#articlePublishBtn").addEventListener("click", function () {
      var id = $("#articleDialog").dataset.articleId;
      if (!id) return;
      if (window.BS.publish) {
        var res = BS.publish.toggle(id);
        if (res) {
          closeDialog("#articleDialog");
          openArticle(id);
          toast(res.status === "published" ? "公開に変更しました" : "未承認に戻しました");
        }
      }
    });

    $("#articleSyncBtn").addEventListener("click", async function () {
      var id = $("#articleDialog").dataset.articleId;
      var a = id ? store.article(id) : null;
      if (!a) return;
      try {
        await BS.publish.sync(a);
        toast("GitHub の記事データに反映しました");
      } catch (err) {
        toast(err.message || "GitHub へ反映できませんでした", true);
      }
    });

    $("#gotoCouncilBtn").addEventListener("click", function () { showView("council"); });
    $("#exportAllBtn").addEventListener("click", exportBackup);
    $("#settingsExport").addEventListener("click", exportBackup);
    $("#settingsImport").addEventListener("click", function () { $("#importFile").click(); });
    $("#importBtn").addEventListener("click", function () { $("#importFile").click(); });
    $("#importFile").addEventListener("change", function (e) {
      importFile(e.target.files && e.target.files[0]);
      e.target.value = "";
    });

    $("#settingsClear").addEventListener("click", function () {
      if (!confirm("討論ログ（実行履歴）のみ削除します。記事と人格は残ります。よろしいですか？")) return;
      store.clearDiscussions();
      renderDashboard();
      toast("討論ログを削除しました（記事は残っています）");
    });

    $("#autoArticle").addEventListener("change", function () {
      store.settings({ autoArticle: $("#autoArticle").checked });
      toast($("#autoArticle").checked ? "記事を自動生成します" : "記事は手動生成になります");
    });

    $("#baseUrl").addEventListener("change", function () {
      store.settings({ apiBase: $("#baseUrl").value.trim() || "https://api.openai.com/v1" });
    });

    $("#apiKey").addEventListener("input", function () {
      try {
        var v = $("#apiKey").value.trim();
        if (v) sessionStorage.setItem("bs-key", v); else sessionStorage.removeItem("bs-key");
      } catch (e) {}
      syncApiState();
    });

    $("#personaForm").addEventListener("submit", submitPersona);
    $("#personaNewBtn").addEventListener("click", function () { openPersona(null); });
    $("#personaRestoreBtn").addEventListener("click", function () {
      var n = BS.personas.restorePresets(store);
      renderPersonas();
      renderDashboard();
      renderAllCounts();
      toast(n ? "プリセットを " + n + " 件追加しました" : "プリセットはすべて登録済みです");
    });

    $("#templateSaveBtn").addEventListener("click", openTemplateDialog);
    $("#templateForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("#tplName").value.trim();
      if (!name) { toast("テンプレート名を入力してください", true); return; }
      var ids = $$("#tplPicker .pick.is-on").map(function (b) { return b.dataset.id; });
      if (!ids.length) { toast("人格を1名以上選んでください", true); return; }
      store.saveTemplate(name, ids);
      closeDialog("#templateDialog");
      renderPersonas();
      toast("テンプレートを保存しました");
    });

    $("#shareText").addEventListener("input", updateShareCount);
    $("#shareCopyBtn").addEventListener("click", copyShare);
    $("#shareOpenBtn").addEventListener("click", openX);

    $("#shareTabs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-format]");
      if (!b || !S.share.article) return;
      S.share.format = b.dataset.format;
      $$("#shareTabs [data-format]").forEach(function (x) {
        var on = x === b;
        x.classList.toggle("is-on", on);
        x.setAttribute("aria-selected", on ? "true" : "false");
      });
      setShareText(BS.share.compose(S.share.article, S.share.format));
    });

    $("#articleCopyBtn").addEventListener("click", function () {
      copyArticle($("#articleDialog").dataset.articleId);
    });
    $("#articleShareBtn").addEventListener("click", function () {
      var id = $("#articleDialog").dataset.articleId;
      closeDialog("#articleDialog");
      openShare(id);
    });

    window.addEventListener("matchMedia", function () {});
    if (window.matchMedia) {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function (e) {
        if (store.settings().theme === "auto") applyTheme(e.matches ? "dark" : "light");
      });
    }
  }

  function togglePick(id) {
    var ids = selectedIds();
    var i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    store.settings({ selectedPersonaIds: ids });
    renderPicker();
    updateEstimate();
  }

  function handleAction(act, id, el) {
    if (act === "open-article") { openArticle(id); return; }
    if (act === "toggle-status") {
      if (window.BS.publish) {
        var upd = BS.publish.toggle(id);
        if (upd) {
          toast(upd.status === "published" ? "公開に変更しました" : "未承認に戻しました");
          if (S.article && S.article.id === id) { S.article = upd; renderResult(); }
        }
      }
      return;
    }
    if (act === "share-article") { openShare(id); return; }
    if (act === "copy-article") { copyArticle(id); return; }
    if (act === "delete-article") {
      if (confirm("この記事を削除します。よろしいですか？")) {
        store.removeArticle(id);
        renderLibrary();
        renderDashboard();
        renderAllCounts();
        toast("記事を削除しました");
      }
      return;
    }
    if (act === "toggle-persona") {
      var p = store.persona(id);
      store.togglePersona(id, !(p.enabled !== false));
      renderPersonas();
      renderDashboard();
      renderAllCounts();
      return;
    }
    if (act === "edit-persona") { openPersona(id); return; }
    if (act === "delete-persona") {
      if (confirm("この人格を削除します。過去の記事は残ります。")) {
        store.removePersona(id);
        renderPersonas();
        renderDashboard();
        renderAllCounts();
        toast("人格を削除しました");
      }
      return;
    }
    if (act === "apply-template") {
      var t = store.templates().filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      store.settings({ selectedPersonaIds: t.personaIds.slice(), personaSource: "library" });
      setPersonaSource("library");
      renderPicker();
      showView("council");
      toast("テンプレート「" + t.name + "」を適用しました");
      return;
    }
    if (act === "delete-template") {
      store.removeTemplate(id);
      renderPersonas();
      toast("テンプレートを削除しました");
      return;
    }
  }

  function openTemplateDialog() {
    $("#tplName").value = "";
    $("#tplPicker").innerHTML = V.pickerHTML(store.personas(), selectedIds());
    openDialog("#templateDialog");
  }

  /* クリックでテンプレート用ピッカーもトグルできるようにする */
  document.addEventListener("click", function (e) {
    var p = e.target.closest("#tplPicker .pick");
    if (!p) return;
    p.classList.toggle("is-on");
    p.setAttribute("aria-pressed", p.classList.contains("is-on") ? "true" : "false");
  });

  /* 他モジュールから再描画・画面遷移を呼べるようにする */
  window.BS.app = {
    showView: showView,
    refresh: function () {
      renderAllCounts();
      renderLibrary();
      renderDashboard();
      renderPersonas();
    },
    renderResult: renderResult,
    renderLibrary: renderLibrary,
    openArticle: openArticle,
    openShare: openShare,
    toast: toast,
    startRun: startRun
  };


  /* =========================================================
     v2.4.1: データ保護（読み込み状態の可視化・退避・復元）
     ========================================================= */

  function escHtml(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function dpStamp() {
    var d = new Date();
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + "-" + String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0");
  }

  function dpSaveJSON(obj, name) {
    try {
      var blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
      return true;
    } catch (e) { return false; }
  }

  function dpBackupRows() {
    var c = store.counts();
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    set("dpPersonas", c.personas + " 人");
    set("dpArticles", c.articles + " 件");
    set("dpDiscussions", c.discussions + " 件");
    var b = store.listBackups();
    set("dpBackup", b.length ? (new Date(b[0].at).toLocaleString("ja-JP") + "（" + b.length + " 世代）") : "未作成");
    var rep = store.loadReport() || {};
    set("dpStatus", rep.status === "ok" ? "正常" : rep.status === "new" ? "新規" : rep.status === "corrupt" ? "破損を検出" : rep.status === "unavailable" ? "保存領域に接続できません" : rep.status === "anomaly" ? "件数異常を検出" : "—");
  }

  function renderDataAlert(rep) {
    var box = document.getElementById("dataAlert");
    if (!box || !rep) return;
    var title = "", text = "", kind = "";
    var c = rep.counts || {};
    if (rep.status === "corrupt") {
      kind = "error";
      title = "保存データを読み取れませんでした（上書きしていません）";
      text = "破損した項目：" + (rep.corruptKeys || []).join(" / ") + "。データは変更せずに保持しています。設定 → データ保護 から退避・復元してください。";
    } else if (rep.status === "unavailable") {
      kind = "error";
      title = "保存領域に接続できません（上書きしていません）";
      text = "localStorage を利用できない環境の可能性があります。プライベートモードや容量制限を確認してください。";
    } else if (rep.status === "anomaly") {
      kind = "error";
      title = "登録データが 0 件になりました（自動初期化を停止）";
      text = "前回 " + (rep.anomaly && rep.anomaly.previous) + " 件あった「" + (rep.anomaly && rep.anomaly.label) + "」が 0 件です。現在の人格 " + c.personas + " 人 / 記事 " + c.articles + " 件 / 討論 " + c.discussions + " 件。バックアップからの復元を試してください。";
    } else if (rep.legacy && rep.legacy.length) {
      kind = "info";
      title = "旧バージョンのデータを引き継ぎました";
      text = rep.legacy.map(function (l) { return l.from + " → " + l.to; }).join(" / ") + "（旧データは削除していません）";
    } else if (rep.notes && rep.notes.length) {
      kind = "info";
      title = "データ保護の記録";
      text = rep.notes.join(" ／ ");
    }
    if (!title) { box.hidden = true; return; }
    box.hidden = false;
    box.dataset.kind = kind;
    var t = document.getElementById("dataAlertTitle");
    var d = document.getElementById("dataAlertText");
    if (t) t.textContent = title;
    if (d) d.textContent = text;
    var restore = document.getElementById("dataAlertRestore");
    if (restore) restore.hidden = !store.listBackups().length;
  }

  function bootFailed(err) {
    var msg = (err && err.message) || String(err);
    try { console.error("boot failed", err); } catch (e) {}
    var main = document.getElementById("main");
    if (!main) return;
    var rep = window.BS.storeReport || null;
    var c = (rep && rep.counts) || { personas: 0, articles: 0, discussions: 0 };
    main.innerHTML =
      '<div class="bootfail" role="alert">' +
        '<h2>起動処理でエラーが発生しました</h2>' +
        '<p>保存データは変更していません。下のボタンで全データを退避してください。</p>' +
        '<p class="mono">人格 ' + c.personas + ' 人 / 記事 ' + c.articles + ' 件 / 討論 ' + c.discussions + ' 件</p>' +
        '<pre>' + escHtml(msg) + '</pre>' +
        '<div class="btn-row"><button class="btn btn--primary btn--sm" type="button" id="bootExport">全データを書き出す</button>' +
        '<button class="btn btn--ghost btn--sm" type="button" id="bootReload">再読み込み</button></div>' +
      '</div>';
    var ex = document.getElementById("bootExport");
    if (ex) ex.addEventListener("click", function () {
      dpSaveJSON(store.exportAll(), "blue-stamp-backup-" + dpStamp() + ".json");
    });
    var rl = document.getElementById("bootReload");
    if (rl) rl.addEventListener("click", function () { location.reload(); });
  }

  function wireDataProtect() {
    dpBackupRows();
    var alertBox = document.getElementById("dataAlert");
    if (alertBox && alertBox.dataset.wired !== "1") {
      alertBox.dataset.wired = "1";
      var b1 = document.getElementById("dataAlertBackup");
      if (b1) b1.addEventListener("click", function () {
        var id = store.snapshot("manual-alert");
        toast(id ? "バックアップを作成しました" : "バックアップを作成できませんでした（容量不足の可能性）");
        dpBackupRows();
        renderDataAlert(store.loadReport());
      });
      var b2 = document.getElementById("dataAlertRestore");
      if (b2) b2.addEventListener("click", function () { dpRestore(); });
      var b3 = document.getElementById("dataAlertDetail");
      if (b3) b3.addEventListener("click", function () { dpShowDetail(); });
    }

    var panel = document.getElementById("dataProtect");
    if (!panel || panel.dataset.wired === "1") return;
    panel.dataset.wired = "1";
    var mk = document.getElementById("dpBackupNow");
    if (mk) mk.addEventListener("click", function () {
      var id = store.snapshot("manual");
      var msg = document.getElementById("dpMsg");
      if (msg) msg.textContent = id ? "バックアップを作成しました（" + new Date().toLocaleString("ja-JP") + "）" : "バックアップを作成できませんでした。保存容量を確認してください。";
      dpBackupRows();
    });
    var rs = document.getElementById("dpRestore");
    if (rs) rs.addEventListener("click", function () { dpRestore(); });
    var dg = document.getElementById("dpDiagnose");
    if (dg) dg.addEventListener("click", function () {
      dpSaveJSON(store.diagnostics(), "blue-stamp-diagnostics-" + dpStamp() + ".json");
      var msg = document.getElementById("dpMsg");
      if (msg) msg.textContent = "診断情報を書き出しました（API キーは含みません）";
    });
    var dk = document.getElementById("dpDeck");
    if (dk) dk.addEventListener("click", function () {
      var n = 0;
      try { n = BS.personas.seedDeck(store); } catch (e) { n = 0; }
      renderPersonas(); renderPicker(); renderAllCounts(); renderDashboard(); dpBackupRows();
      toast(n ? "討論番組型の人格を " + n + " 人追加しました" : "追加する人格はありません");
    });
  }

  function dpRestore() {
    var list = store.listBackups();
    if (!list.length) { toast("バックアップがありません"); return; }
    var b = list[0];
    var cc = b.counts || {};
    var label = "人格 " + (cc.personas >= 0 ? cc.personas : "?") + " 人 / 記事 " + (cc.articles >= 0 ? cc.articles : "?") + " 件";
    if (!confirm("最新のバックアップ（" + new Date(b.at).toLocaleString("ja-JP") + "、" + label + "）で現在のデータを置き換えます。よろしいですか？")) return;
    var res = store.restoreBackup(b.id);
    if (!res.ok) { alert("復元できませんでした：" + (res.error || "不明なエラー")); return; }
    location.reload();
  }

  function dpShowDetail() {
    var d = store.diagnostics();
    var lines = [
      "読み込み状態: " + d.report.status,
      "人格: " + d.counts.personas + " 人 / 記事: " + d.counts.articles + " 件 / 討論: " + d.counts.discussions + " 件",
      "キー: " + Object.keys(d.report.keys).map(function (k) { return k + "=" + d.report.keys[k]; }).join(", "),
      "破損: " + (d.report.corruptKeys.join(", ") || "なし"),
      "旧キー引継: " + (d.report.legacy.map(function (l) { return l.from; }).join(", ") || "なし"),
      "バックアップ: " + d.backups.length + " 世代",
      "使用量: " + Math.round(d.usage / 1024) + " KB",
      "保存モード: " + (d.memoryMode ? "メモリ（localStorage 不可）" : "localStorage")
    ];
    alert(lines.join("\n"));
  }

  function safeInit() {
    try { init(); }
    catch (err) { bootFailed(err); }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", safeInit);
  } else {
    safeInit();
  }
})();


/* v2.2.0: Google 同期 UI の初期化（設定ダイアログ内） */
document.addEventListener("DOMContentLoaded", function () {
  if (window.BS && BS.cloud && BS.cloud.mount) {
    try { BS.cloud.mount(); } catch (e) { console.warn("cloud mount failed", e); }
  }
});


/* v2.3.0: ?svedemo=1 で字幕校正画面のサンプル状態を開く（画面確認用） */
document.addEventListener("DOMContentLoaded", function () {
  try {
    var q = new URLSearchParams(location.search);
    if (q.get("svedemo") !== "1") return;
    setTimeout(function () {
      var b = document.querySelector('.seg [data-mode="video"]');
      if (b) b.click();
      if (window.BS.sveui) { BS.sveui.mount(); BS.sveui.demo(); }
    }, 150);
  } catch (e) {}
});


/* v2.4.0: 司会AI の選択を保存 */
document.addEventListener("DOMContentLoaded", function () {
  try {
    var sel = document.getElementById("moderatorSelect");
    if (!sel) return;
    var st = BS.store.settings();
    sel.value = st.moderator || "sharp";
    var hint = document.getElementById("moderatorHint");
    function paint() {
      if (hint) hint.textContent = BS.debate.moderatorOf(sel.value).style + "。参加人数には含まれません。";
    }
    paint();
    sel.addEventListener("change", function () {
      BS.store.settings({ moderator: sel.value });
      paint();
    });
  } catch (e) {}
});


/* v2.4.0: ?debatedemo=1 で激論モードのサンプルログを表示（画面確認用） */
document.addEventListener("DOMContentLoaded", function () {
  try {
    if (new URLSearchParams(location.search).get("debatedemo") !== "1") return;
    setTimeout(function () {
      if (window.BS && BS.debate && BS.debate.demo) BS.debate.demo();
    }, 250);
  } catch (e) {}
});

/* v2.4.1: ?focus=dp で設定の「データ保護」カードを開いて表示（画面確認用） */
document.addEventListener("DOMContentLoaded", function () {
  try {
    if (new URLSearchParams(location.search).get("focus") !== "dp") return;
    setTimeout(function () {
      var d = document.getElementById("settingsDialog");
      if (d && !d.open) { try { d.showModal(); } catch (e) { d.setAttribute("open", ""); } }
      var card = document.getElementById("dataProtect");
      if (card && card.scrollIntoView) card.scrollIntoView({ block: "center" });
      var body = d && d.querySelector(".dlg__body");
      if (body && card) body.scrollTop = Math.max(0, card.offsetTop - 60);
    }, 350);
  } catch (e) {}
});
