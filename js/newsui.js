/* =========================================================
   newsui.js — 記事URL解析のUI（取得 → 要約 → テーマ → 討論）
   ========================================================= */
window.BS = window.BS || {};

(function () {
  var N = { meta: null, summary: null, busy: false };
  BS.newsCtx = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function msg(html, kind) {
    var box = $("newsStatus");
    if (!box) return;
    box.hidden = !html;
    box.className = "news__status" + (kind ? " is-" + kind : "");
    box.innerHTML = html || "";
  }
  function getKey() {
    try { return sessionStorage.getItem("bs-key") || ""; } catch (e) { return ""; }
  }
  function settings() { return window.BS.store ? window.BS.store.settings() : {}; }

  /* ---------- render ---------- */

  function renderMeta() {
    var m = N.meta, card = $("newsCard");
    if (!m || !card) return;
    card.hidden = false;
    card.innerHTML =
      '<div class="news__src"><div>' +
        '<div class="news__title">' + esc(m.title || m.url) + "</div>" +
        '<div class="news__meta">' + esc([m.publisher, (m.publishedAt || "").slice(0, 16), m.host].filter(Boolean).join(" · ")) + "</div>" +
      "</div></div>" +
      '<p class="news__meta" style="margin:6px 0 0">' + esc(m.via ? "取得経路: " + m.via + " ・ " + (m.chars || 0) + " 文字を解析" : "") + "</p>";
  }

  function renderSummary() {
    var s = N.summary, card = $("newsCard");
    if (!s || !card) return;
    card.hidden = false;
    var html = "";
    if (N.meta) {
      html += '<div class="news__src"><div>' +
        '<div class="news__title">' + esc(N.meta.title) + "</div>" +
        '<div class="news__meta">' + esc([N.meta.publisher, (N.meta.publishedAt || "").slice(0, 16), N.meta.host].filter(Boolean).join(" · ")) + "</div>" +
        "</div></div>";
    }
    html += '<p class="news__sum">' + esc(s.summary || "") + "</p>";
    if ((s.points || []).length) {
      html += '<ul class="news__list">' + s.points.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>";
    }
    if ((s.issues || []).length) {
      html += '<div class="news__label">課題</div><ul class="news__list">' + s.issues.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>";
    }
    if ((s.angles || []).length) {
      html += '<div class="news__label">想定される賛否</div><ul class="news__list">' + s.angles.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>";
    }
    if ((s.themes || []).length) {
      html += '<div class="news__label">討論テーマ（選択できます）</div><div class="news__themes">' +
        s.themes.map(function (t, i) {
          return '<button type="button" class="news__theme" data-news-theme="' + i + '">' + esc(t.question || t.title) + "</button>";
        }).join("") + "</div>";
    }
    html += '<div class="news__actions">' +
      '<button class="btn btn--primary btn--sm" type="button" id="newsRunBtn">この内容で討論</button>' +
      '<button class="btn btn--ghost btn--sm" type="button" id="newsSaveBtn">要約を記事として保存</button>' +
      "</div>" +
      '<p class="news__notice">' + esc(BS.news.NOTICE) + "</p>";
    card.innerHTML = html;
  }

  /* ---------- actions ---------- */

  async function analyze() {
    if (N.busy) return;
    var v = BS.news.normalizeUrl(($("briefInput") || {}).value);
    if (!v.ok) { msg(esc(v.error), "err"); return; }

    N.busy = true;
    var btn = $("newsFetchBtn");
    if (btn) { btn.disabled = true; btn.textContent = "取得中…"; }
    msg("記事を取得しています。サイト側の制限で失敗する場合は、本文タブに貼り付けてください。", "info");

    try {
      var meta = await BS.news.fetchArticle(v.url);
      meta.retrievedAt = new Date().toISOString();
      N.meta = meta;
      renderMeta();

      var st = settings();
      var key = getKey();
      if (!key) {
        N.summary = BS.news.fallbackSummary(meta);
        renderSummary();
        msg("APIキー未設定のため簡易要約を表示しています。設定でキーを入れるとAI要約と討論が使えます。", "warn");
        return;
      }

      msg("本文を要約し、討論テーマを生成しています…", "info");
      var text = await BS.api.chat({
        key: key,
        base: st.apiBase || "https://api.openai.com/v1",
        model: (($("model") || {}).value || st.model || (window.BS.api ? BS.api.DEFAULT_MODEL : "gemini-3.5-flash-lite")).trim(),
        json: true,
        temperature: 0.4,
        messages: BS.news.summaryPrompt(meta)
      });
      var data = BS.api.parseJSON(text);
      N.summary = data ? BS.news.normalizeSummary(data, meta) : BS.news.fallbackSummary(meta);
      renderSummary();
      msg("要約とテーマを生成しました。テーマを選ぶか、そのまま討論を実行できます。", "ok");
    } catch (e) {
      if (N.meta) {
        N.summary = BS.news.fallbackSummary(N.meta);
        renderSummary();
      }
      msg("取得に失敗しました：" + esc(e.message) +
        (e.detail ? '<br><span class="mono">' + esc(e.detail.join(" ／ ")) + "</span>" : "") +
        "<br>「本文」タブに記事本文を貼り付ける方法でも討論できます。", "err");
    } finally {
      N.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = "記事を取得"; }
    }
  }

  function useTheme(i) {
    var s = N.summary;
    if (!s || !s.themes || !s.themes[i]) return;
    var t = s.themes[i];
    var input = $("briefInput");
    if (input) input.value = t.question || t.title;
    var themeTab = document.querySelector('.seg [data-mode="theme"]');
    if (themeTab) themeTab.click();
    BS.newsCtx = { meta: N.meta, summary: s, theme: t };
    msg("テーマ「" + esc(t.question || t.title) + "」を議題に設定しました。参加人格を選んで「評議会を招集」を押してください。", "ok");
  }

  function run() {
    if (!N.summary) { msg("先に記事を取得してください。", "err"); return; }
    if (!BS.newsCtx) {
      var first = N.summary.themes && N.summary.themes[0];
      var input = $("briefInput");
      if (input) input.value = first ? (first.question || first.title) : (N.meta ? N.meta.title : "");
      var themeTab = document.querySelector('.seg [data-mode="theme"]');
      if (themeTab) themeTab.click();
      BS.newsCtx = { meta: N.meta, summary: N.summary, theme: first || null };
    }
    var runBtn = $("runBtn");
    if (runBtn) runBtn.click();
  }

  function saveDigest() {
    if (!N.summary || !N.meta) { msg("先に記事を取得してください。", "err"); return; }
    var m = N.meta, s = N.summary;
    var res = BS.store.saveArticle({
      title: s.themes && s.themes[0] ? s.themes[0].question : m.title,
      topic: m.title,
      domain: m.host,
      tags: ["ニュース要約", m.host],
      summary: s.summary,
      keyPoints: s.points,
      personaSummaries: [],
      agreements: [],
      disagreements: s.angles || [],
      conclusion: (s.opportunities || []).join(" ／ "),
      share: {},
      transcript: [],
      score: BS.article.fallbackScore({ summary: s.summary, keyPoints: s.points, disagreements: s.angles }),
      meta: { model: "news-digest", rounds: 0, personaCount: 0, mode: "digest" },
      source: {
        title: m.title, publisher: m.publisher, url: m.url,
        publishedAt: m.publishedAt, retrievedAt: m.retrievedAt, via: m.via
      }
    });
    if (res && res.ok) {
      msg("要約を記事として保存しました（" + res.article.serial + "）。", "ok");
      var libTab = document.querySelector('[data-view="library"]');
      if (libTab) libTab.click();
    } else {
      msg("保存に失敗しました。ブラウザの空き容量を確認してください。", "err");
    }
  }

  /* ---------- 推定コスト ---------- */

  function updateCost() {
    var box = $("estCost");
    if (!box || !BS.council || !BS.council.cost) return;
    var st = settings();
    var rounds = BS.council.roundsFor(st.discussionMode, Number(($("customRounds") || {}).value));
    var people = st.personaSource === "auto"
      ? Number(($("personaCount") || {}).value || 6)
      : document.querySelectorAll("#personaPicker .pick.is-on").length;
    if (!people) people = 5;
    var c = BS.council.cost(rounds, people);
    box.textContent = "約 $" + (c.usd < 0.01 ? c.usd.toFixed(4) : c.usd.toFixed(3)) + " / " + (Math.round((c.inTok + c.outTok) / 100) / 10) + "k tok";
  }

  /* ---------- wiring ---------- */

  function syncPanel() {
    var panel = $("newsPanel");
    if (!panel) return;
    var urlMode = document.querySelector('.seg [data-mode="url"].is-on');
    panel.hidden = !urlMode;
  }

  /* 開発用ディープリンク: ?mode=url / ?news=sample / ?digest=1 */
  function deepLink() {
    var q = new URLSearchParams(location.search);
    if (q.get("mode")) {
      var tab = document.querySelector('.seg [data-mode="' + q.get("mode") + '"]');
      if (tab) tab.click();
    }
    if (q.get("news") === "sample") {
      N.meta = BS.news.demo("https://example.com/news/agri-ai-robot");
      N.meta.retrievedAt = new Date().toISOString();
      N.summary = BS.news.fallbackSummary(N.meta);
      renderMeta();
      renderSummary();
    }
    if (q.get("digest") === "1" && N.summary) {
      setTimeout(function () { var b = $("newsSaveBtn"); if (b) b.click(); }, 250);
      setTimeout(function () { var c = document.querySelector(".acard"); if (c) c.click(); }, 1100);
    }
  }

  function init() {
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (t.closest("#newsFetchBtn")) { analyze(); return; }
      if (t.closest("#newsRunBtn")) { run(); return; }
      if (t.closest("#newsSaveBtn")) { saveDigest(); return; }
      var th = t.closest("[data-news-theme]");
      if (th) {
        useTheme(Number(th.dataset.newsTheme));
        document.querySelectorAll(".news__theme").forEach(function (b) { b.classList.remove("is-on"); });
        th.classList.add("is-on");
        return;
      }
      if (t.closest("[data-mode]") || t.closest("#modeChips") || t.closest(".pick") || t.closest("#estCard")) {
        setTimeout(function () { syncPanel(); updateCost(); }, 0);
      }
    });
    document.addEventListener("change", function (e) {
      if (e.target.closest("#personaCount, #customRounds, #themeFilter, #sortFilter")) setTimeout(updateCost, 0);
    });
    document.addEventListener("input", function (e) {
      if (e.target.id === "customRounds") updateCost();
    });
    setTimeout(function () { syncPanel(); updateCost(); }, 60);
    setTimeout(deepLink, 150);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
