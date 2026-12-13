/* =========================================================
   sveui.js — 字幕校正画面（v2.3.0）
   ========================================================= */
window.BS = window.BS || {};

BS.sveui = (function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var bound = false;
  var filter = "all";
  var tab = "source";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function st() { return BS.sve.state; }

  function status(el, msg, isErr) {
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.textContent = msg;
    el.className = "filestatus" + (isErr ? " is-err" : " is-ok");
  }

  function key() {
    try { return sessionStorage.getItem("bs-key") || ""; } catch (e) { return ""; }
  }

  /* ---------- tabs ---------- */

  function setTab(name) {
    tab = name;
    $$("#sveTabs [data-svetab]").forEach(function (b) {
      var on = b.dataset.svetab === name;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $$(".svepane").forEach(function (p) {
      p.hidden = p.id !== "svePane" + name.charAt(0).toUpperCase() + name.slice(1);
    });
    if (name === "check") renderTable();
    if (name === "material") renderMaterial();
  }

  /* ---------- video ---------- */

  function renderVideo() {
    var box = $("#videoCard"), v = st().video;
    if (!box) return;
    if (!v) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML =
      '<div class="videocard__main">' +
        (v.thumbnail ? '<img class="videocard__thumb" src="' + esc(v.thumbnail) + '" alt="" />' : '<span class="videocard__thumb videocard__thumb--none">動画</span>') +
        '<div class="videocard__txt">' +
          "<b>" + esc(v.title || "タイトル未取得") + "</b>" +
          '<span class="mono">' + esc(v.channel || "チャンネル不明") + (v.publishedAt ? " · " + esc(v.publishedAt) : "") + "</span>" +
          '<span class="videocard__tags">' +
            '<span class="tag">' + esc(v.id) + "</span>" +
            (v.language ? '<span class="tag">' + esc(v.language) + "</span>" : "") +
            '<span class="tag">' + esc(v.sourceType || "字幕未取得") + "</span>" +
            (v.fetched ? '<span class="tag tag--ok">情報取得済み</span>' : '<span class="tag tag--warn">情報未取得</span>') +
          "</span>" +
        "</div>" +
      "</div>" +
      (v.note ? '<p class="hint hint--err">' + esc(v.note) + "</p>" : "");
  }

  async function fetchVideo() {
    var url = ($("#videoUrl") && $("#videoUrl").value || "").trim();
    var el = $("#subStatus");
    if (!url) { status(el, "YouTube の URL を入力してください。", true); return; }
    status(el, "動画情報を取得しています…");
    try {
      var v = await BS.sve.fetchVideo(url);
      st().video = v;
      renderVideo();
      if (!v.fetched) {
        status(el, "動画情報を取得できませんでした（CORS または公開情報の制限）。字幕は下の欄に貼り付けるか、SRT / VTT を読み込んでください。", true);
        return;
      }
      status(el, "動画情報を取得しました。字幕トラックを確認します…");
      var cap = await BS.sve.tryCaptions(v);
      if (cap && cap.cues.length) {
        var n = BS.sve.setOriginal(cap.cues.map(function (c) { return c.text; }).join("\n"), { cues: cap.cues });
        status(el, "字幕を取得しました（" + cap.language + " / " + cap.sourceType + "・" + n.cues + " 区間）。");
        setTab("check");
        renderAll();
      } else {
        status(el, "字幕トラックは取得できませんでした。YouTube の公開 API 制限によるものです。下の欄に字幕を貼り付けるか、SRT / VTT / TXT を読み込んでください。", true);
      }
    } catch (err) {
      status(el, (err && err.message) || "取得に失敗しました。", true);
    }
  }

  /* ---------- subtitle input ---------- */

  function loadSubtitle(text, label) {
    var el = $("#subStatus");
    var body = String(text || "").trim();
    if (!body) { status(el, "字幕テキストが空です。", true); return; }
    var v = st().video;
    if (v && !v.sourceType) v.sourceType = label || "貼り付け";
    if (!v) st().video = { id: "", url: "", title: "", channel: "", sourceType: label || "貼り付け", language: "ja", fetched: false, note: "" };
    var n = BS.sve.setOriginal(body);
    st().topic = st().topic || "";
    status(el, "字幕を読み込みました（" + n.cues + " 区間 / 重複・空白の整理 " + n.fixes + " 件）。原文は保持しています。");
    setTab("check");
    renderAll();
  }

  function readFile(file) {
    if (!file) return;
    var el = $("#subStatus");
    if (file.size > 8 * 1024 * 1024) { status(el, "ファイルが大きすぎます（8MB まで）。", true); return; }
    var r = new FileReader();
    r.onload = function () { loadSubtitle(String(r.result || ""), file.name); };
    r.onerror = function () { status(el, "ファイルを読み取れませんでした。", true); };
    r.readAsText(file, "utf-8");
  }

  /* ---------- table ---------- */

  var FILTERS = [
    { id: "all", label: "すべて" },
    { id: "pending", label: "要確認" },
    { id: "number", label: "数値・単位" },
    { id: "term", label: "専門用語" },
    { id: "negation", label: "否定表現" },
    { id: "checked", label: "確認済み" }
  ];

  function match(c) {
    if (filter === "all") return true;
    if (filter === "pending") return c.status === "pending" || c.status === "hold";
    if (filter === "number") return c.category === "number" || c.category === "unit";
    if (filter === "term") return c.category === "term" || c.category === "proper" || c.category === "mechanical";
    if (filter === "negation") return c.category === "negation" || c.category === "context";
    if (filter === "checked") return c.status === "accepted" || c.status === "manual" || c.status === "rejected" || c.reliability === "A";
    return true;
  }

  function renderFilters() {
    var box = $("#sveFilters");
    if (!box) return;
    var s = BS.sve.stats();
    var counts = {
      all: s.total, pending: s.pending + s.hold, number: st().candidates.filter(function (c) { return c.category === "number" || c.category === "unit"; }).length,
      term: st().candidates.filter(function (c) { return ["term", "proper", "mechanical"].indexOf(c.category) >= 0; }).length,
      negation: st().candidates.filter(function (c) { return ["negation", "context"].indexOf(c.category) >= 0; }).length,
      checked: s.accepted + s.manual + s.rejected
    };
    box.innerHTML = FILTERS.map(function (f) {
      return '<button type="button" class="svefilter' + (filter === f.id ? " is-on" : "") + '" data-filter="' + f.id + '">' +
        esc(f.label) + '<span class="svefilter__n">' + (counts[f.id] || 0) + "</span></button>";
    }).join("");
  }

  var REL = { A: "確認済み", B: "推定", C: "不確実" };
  var ST_LABEL = { pending: "未確認", accepted: "採用", rejected: "原字幕", manual: "手動", hold: "保留" };
  var SEV = { high: "高", medium: "中", low: "低" };

  function cardHTML(c) {
    var v = st().video || {};
    var playable = v.id && /^[A-Za-z0-9_-]{11}$/.test(v.id);
    var final = c.status === "manual" && c.edited ? c.edited : (c.status === "accepted" && c.suggestion ? c.suggestion : "");
    return '<article class="svecard svecard--' + esc(c.status) + '" data-id="' + esc(c.id) + '">' +
      '<div class="svecard__top">' +
        (playable
          ? '<button type="button" class="svetime" data-play="' + esc(c.start) + '">▶ ' + BS.sve.clock(c.start) + "</button>"
          : '<span class="mono svetime svetime--static">' + BS.sve.clock(c.start) + "</span>") +
        '<span class="svetag svetag--' + esc(c.category) + '">' + esc(BS.sve.CATS[c.category] || c.category) + "</span>" +
        '<span class="sev sev--' + esc(c.severity) + '">重要度 ' + esc(SEV[c.severity] || c.severity) + "</span>" +
        '<span class="rel rel--' + esc(c.reliability) + '" title="' + esc(c.basis) + '">' + esc(REL[c.reliability] || c.reliability) + " " + esc(c.reliability) + "</span>" +
        '<span class="svstat svstat--' + esc(c.status) + '">' + esc(ST_LABEL[c.status] || c.status) + "</span>" +
      "</div>" +
      '<div class="svecard__pair"><span>原字幕</span><b>' + esc(c.original) + "</b></div>" +
      '<div class="svecard__pair"><span>校正候補</span>' +
        (final
          ? "<b class=\"sug\">" + esc(final) + "</b>" + (c.status === "manual" ? ' <span class="svebadge svebadge--manual">手動</span>' : "")
          : (c.suggestion ? '<b class="sug">' + esc(c.suggestion) + "</b>" : '<b class="sug sug--none">修正案なし（要確認）</b>')) +
      "</div>" +
      (c.reason ? '<p class="svecard__why">' + esc(c.reason) + "</p>" : "") +
      '<div class="svecard__acts">' +
        '<button type="button" class="mini" data-do="accepted" data-id="' + esc(c.id) + '">採用</button>' +
        '<button type="button" class="mini" data-do="rejected" data-id="' + esc(c.id) + '">原字幕</button>' +
        '<button type="button" class="mini" data-do="manual" data-id="' + esc(c.id) + '">手動修正</button>' +
        '<button type="button" class="mini" data-do="hold" data-id="' + esc(c.id) + '">保留</button>' +
      "</div>" +
    "</article>";
  }

  function renderTable() {
    var box = $("#sveTable");
    if (!box) return;
    if (!st().cues.length) {
      box.innerHTML = '<p class="hint">字幕がまだ読み込まれていません。上の「字幕」タブから読み込んでください。</p>';
      renderFilters();
      renderGate();
      return;
    }
    if (!st().detected) {
      box.innerHTML = '<div class="sveempty"><b>校正はまだ実行していません</b><span>「誤変換を検出」を押すと、Gemini が候補を出します（無料枠）。</span></div>';
      renderFilters();
      renderGate();
      return;
    }
    var list = st().candidates.filter(match);
    if (!list.length) {
      box.innerHTML = '<p class="hint">この条件に該当する候補はありません。</p>';
      renderFilters();
      renderGate();
      return;
    }
    box.innerHTML = '<div class="svecards">' + list.map(cardHTML).join("") + "</div>";
    renderFilters();
    renderGate();
  }

  function renderGate() {
    var box = $("#sveGate");
    if (!box) return;
    var g = st().gate || { state: "empty", reasons: [] };
    var map = {
      empty: { label: "字幕待ち", cls: "empty" },
      ready: { label: "通常実行できます", cls: "ready" },
      conditional: { label: "条件付きで実行します", cls: "warn" },
      "need-review": { label: "確認待ち", cls: "review" },
      blocked: { label: "討論を保留します", cls: "blocked" }
    };
    var m = map[g.state] || map.empty;
    box.hidden = g.state === "empty";
    box.className = "svegate svegate--" + m.cls;
    box.innerHTML = '<div class="svegate__head"><b>' + esc(m.label) + "</b>" +
      '<span class="mono">' + esc(g.state) + "</span></div>" +
      (g.reasons.length ? "<ul>" + g.reasons.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul>" : "");

    var meta = $("#sveMeta");
    if (meta) {
      var s = BS.sve.stats();
      meta.textContent = "候補 " + s.total + " / 採用 " + s.accepted + " / 原字幕 " + s.rejected +
        " / 手動 " + s.manual + " / 保留 " + s.hold + " / 未確認 " + s.pending +
        "  ・ 音声照合: " + (st().audioChecked ? "実施（手動確認）" : "未実施") +
        "  ・ API 呼び出し: " + st().apiCalls + " 回";
    }
  }

  /* ---------- material ---------- */

  function renderMaterial() {
    var pre = $("#sveMaterial");
    if (!pre) return;
    pre.textContent = st().cues.length
      ? BS.sve.materialText()
      : "字幕を読み込むと、討論用の資料（確認済み / 字幕に基づく / 推定 / 不確実）をここに生成します。";
  }

  function renderMode() {
    var m = st().mode;
    var hint = $("#sveModeHint");
    var audioBtn = $("#sveAudioBtn");
    if (hint) {
      if (m === "standard") hint.textContent = "標準モード：意味を変えない修正のみ自動適用し、推定修正は不確実性を保ったまま討論資料に反映します。";
      else if (m === "verify") hint.textContent = "確認モード：数値・単位・否定表現の候補は、確認が終わるまで討論を保留します。";
      else hint.textContent = "高精度モード：音声との自動照合は、無料枠で利用できる音声解析 API がないため実行しません。手動で音声を確認した箇所だけ「確認済み」にできます。有料 API への自動切替は行いません。";
    }
    if (audioBtn) {
      audioBtn.classList.toggle("is-on", st().audioChecked);
      audioBtn.setAttribute("aria-pressed", st().audioChecked ? "true" : "false");
      audioBtn.textContent = st().audioChecked ? "音声確認済み（解除）" : "音声を確認済みにする";
    }
    var sel = $("#sveMode");
    if (sel && sel.value !== m) sel.value = m;
  }

  function renderAll() {
    renderVideo();
    renderMode();
    renderTable();
    renderMaterial();
  }

  /* ---------- demo ---------- */

  function demo() {
    BS.sve.sample();
    if ($("#videoUrl")) $("#videoUrl").value = st().video.url;
    if ($("#subText")) $("#subText").value = BS.sve.SAMPLE_SRT;
    status($("#subStatus"), "サンプル字幕を読み込みました（デモ）。" + st().cues.length + " 区間 / 候補 " + st().candidates.length + " 件。");
    setTab("check");
    renderAll();
  }

  /* ---------- mount ---------- */

  function mount() {
    if (bound) { renderAll(); return; }
    bound = true;

    var on = function (sel, ev, fn) { var el = $(sel); if (el) el.addEventListener(ev, fn); };

    $$("#sveTabs [data-svetab]").forEach(function (b) {
      b.addEventListener("click", function () { setTab(b.dataset.svetab); });
    });

    /* 字幕タブ */
    on("#videoFetchBtn", "click", fetchVideo);
    on("#videoUrl", "keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); fetchVideo(); } });

    var drop = $("#subDrop"), input = $("#subFile");
    if (drop && input) {
      drop.addEventListener("click", function () { input.click(); });
      drop.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
      ["dragenter", "dragover"].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("is-over"); });
      });
      ["dragleave", "drop"].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("is-over"); });
      });
      drop.addEventListener("drop", function (e) {
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) readFile(f);
      });
      input.addEventListener("change", function () { readFile(input.files && input.files[0]); input.value = ""; });
    }

    on("#subLoadBtn", "click", function () { loadSubtitle($("#subText") && $("#subText").value, "貼り付け"); });
    on("#subSampleBtn", "click", demo);

    /* 校正タブ */
    on("#sveMode", "change", function () {
      st().mode = $("#sveMode").value;
      st().gate = BS.sve.gate();
      renderMode(); renderTable();
    });

    on("#sveDetectBtn", "click", async function () {
      var btn = $("#sveDetectBtn"), stEl = $("#subStatus");
      if (!st().cues.length) { setTab("source"); status(stEl, "先に字幕を読み込んでください。", true); return; }
      var stg = BS.store.settings();
      var opts = {
        key: key(),
        model: ($("#model") && $("#model").value) || stg.model,
        base: ($("#baseUrl") && $("#baseUrl").value.trim()) || stg.apiBase
      };
      if (!opts.key) {
        status(stEl, "API キーが未設定です。右上の設定から Gemini のキーを入力してください。", true);
        setTab("source");
        return;
      }
      btn.disabled = true;
      var label = btn.textContent;
      btn.textContent = "検出中…";
      status(stEl, "誤変換の候補を検出しています（無料枠・最大 3 回の呼び出し）…");
      try {
        var n = await BS.sve.detect(opts);
        status(stEl, n ? "候補を " + n + " 件検出しました。" : "誤変換の候補は見つかりませんでした（無理に作らない設定です）。");
        renderAll();
      } catch (err) {
        var msg = (err && err.message) || "検出に失敗しました";
        if (err && err.kind === "rate") msg += "（無料枠の上限に達した可能性があります。時間をおいて再実行してください。有料モデルへの自動切替は行いません。）";
        status(stEl, msg, true);
        renderAll();
      }
      btn.disabled = false;
      btn.textContent = label;
    });

    on("#sveAudioBtn", "click", function () {
      BS.sve.setAudioChecked(!st().audioChecked);
      renderTable(); renderMode();
    });

    var box = $("#sveTable");
    if (box) {
      box.addEventListener("click", function (e) {
        var f = e.target.closest("[data-filter]");
        if (f) { filter = f.dataset.filter; renderTable(); return; }
        var p = e.target.closest("[data-play]");
        if (p) { play(p.dataset.play); return; }
        var b = e.target.closest("[data-do]");
        if (!b) return;
        var id = b.dataset.id, act = b.dataset.do;
        if (act === "manual") {
          var cur = st().candidates.filter(function (c) { return c.id === id; })[0];
          var next = window.prompt("修正後の語句を入力してください。", cur && (cur.edited || cur.suggestion || cur.original) || "");
          if (next === null) return;
          BS.sve.setStatus(id, "manual", next);
        } else {
          BS.sve.setStatus(id, act);
        }
        renderTable();
      });
    }

    on("#sveCopyBtn", "click", function () {
      var text = $("#sveMaterial") ? $("#sveMaterial").textContent : "";
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(function () { status($("#subStatus"), "討論資料をコピーしました。"); },
          function () { status($("#subStatus"), "コピーできませんでした。", true); });
      }
    });

    on("#sveToBriefBtn", "click", function () {
      var brief = $("#briefInput");
      if (brief && st().topic && !brief.value.trim()) brief.value = st().topic;
      if (BS.sve && BS.sve.save) BS.sve.save();
      status($("#subStatus"), "討論テーマに反映しました。「評議会を招集」で討論できます。");
    });

    on("#sveSaveBtn", "click", function () {
      var ok = BS.sve.save();
      status($("#subStatus"), ok ? "校正結果を保存しました（この端末）。" : "保存できませんでした（容量不足の可能性）。", !ok);
    });

    renderAll();
  }

  function play(sec) {
    var v = st().video || {};
    if (!v.id) return;
    var url = BS.sve.stampUrl(v.id, sec);
    var player = $("#svePlayer");
    if (player) {
      player.hidden = false;
      player.innerHTML = '<iframe src="https://www.youtube.com/embed/' + encodeURIComponent(v.id) +
        "?start=" + Math.floor(Number(sec) || 0) + '&autoplay=1&rel=0" title="動画プレーヤー" allow="autoplay; encrypted-media" allowfullscreen loading="lazy"></iframe>';
      player.scrollIntoView({ block: "nearest" });
    }
    window.open(url, "_blank", "noopener");
  }

  return {
    mount: mount,
    demo: demo,
    renderAll: renderAll,
    setTab: setTab,
    loadSubtitle: loadSubtitle,
    play: play
  };
})();
