/* =========================================================
   feedui.js — RSS 管理画面
   ========================================================= */
window.BS = window.BS || {};

BS.feedui = (function () {
  var V = null;
  var busy = false;

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  function esc(s) { return (V || BS.views).esc(s); }
  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.getFullYear() + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getDate()).padStart(2, "0");
  }

  function render() {
    V = BS.views;
    if (!$("#feedList")) return;

    var feeds = BS.feeds.load();
    $("#feedCount").textContent = feeds.length + " 件";
    $("#feedList").innerHTML = feeds.map(function (f) {
      var off = f.enabled === false;
      return '<div class="feedrow' + (off ? " is-off" : "") + '" data-id="' + esc(f.id) + '">' +
        '<div class="feedrow__main"><b>' + esc(f.name) + "</b>" +
          '<span class="feedrow__url">' + esc(f.url) + "</span></div>" +
        '<span class="feedrow__cat">' + esc(f.category || "その他") + "</span>" +
        '<button class="switch" role="switch" aria-checked="' + (off ? "false" : "true") + '" data-feed-toggle="' + esc(f.id) + '" aria-label="' + esc(f.name) + ' の有効／無効"></button>' +
        '<button class="iconbtn iconbtn--xs is-danger" data-feed-del="' + esc(f.id) + '" title="削除" aria-label="削除">' +
          '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>' +
      "</div>";
    }).join("") || '<p class="hint">フィードがありません。下のフォームから追加してください。</p>';

    renderPool();
  }

  function renderPool() {
    var list = BS.feeds.pool();
    var el = $("#rssItems");
    if (!el) return;
    $("#rssPoolCount").textContent = list.length + " 件";
    if (!list.length) {
      el.innerHTML = '<div class="empty empty--slim"><div class="empty__seal">報</div>' +
        '<p class="empty__title">未処理の記事はありません</p>' +
        '<p class="empty__text">「新着を取得」で RSS を読み込みます。取得した記事は重複を除いてここに溜まります。</p></div>';
      return;
    }
    el.innerHTML = list.map(function (it) {
      var used = !!it.usedAt;
      return '<article class="rsscard' + (used ? " is-used" : "") + '">' +
        '<div class="rsscard__top"><span class="rsscard__feed">' + esc(it.feedName || "RSS") + "</span>" +
          '<span class="acard__dot"></span><span>' + esc(fmtDate(it.publishedAt) || "日付不明") + "</span>" +
          (it.demo ? '<span class="rsscard__demo">サンプル</span>' : "") +
          (used ? '<span class="rsscard__used">討論済み</span>' : "") + "</div>" +
        '<h3 class="rsscard__title">' + esc(it.title) + "</h3>" +
        '<p class="rsscard__sum">' + esc((it.summary || "").slice(0, 160)) + "</p>" +
        '<div class="rsscard__foot">' +
          '<a class="link" href="' + esc(it.link) + '" target="_blank" rel="noopener noreferrer">元記事</a>' +
          '<span class="sp"></span>' +
          '<button class="btn btn--primary btn--xs" data-rss-discuss="' + esc(it.hash) + '">討論する</button>' +
          '<button class="btn btn--quiet btn--xs" data-rss-remove="' + esc(it.hash) + '">除外</button>' +
        "</div>" +
      "</article>";
    }).join("");
  }

  function status(msg, kind) {
    var el = $("#feedStatus");
    if (!el) return;
    el.hidden = false;
    el.className = "news__status" + (kind ? " is-" + kind : "");
    el.innerHTML = msg;
  }

  async function fetchNow() {
    if (busy) return;
    busy = true;
    var btn = $("#feedFetchBtn");
    if (btn) { btn.disabled = true; btn.textContent = "取得中…"; }
    status("RSS を取得しています。フィード数によっては 1 分ほどかかります。", "");
    try {
      var res = await BS.feeds.collect();
      var errs = res.errors || [];
      var msg = "新着 <b>" + res.items.length + "</b> 件を未処理リストに追加しました（" + res.feeds + " フィード）。";
      if (errs.length) {
        msg += '<div class="feed__errs">取得できなかったフィード ' + errs.length + " 件：" +
          errs.slice(0, 4).map(function (e) { return esc(e.feed) + "（" + esc(e.message) + "）"; }).join(" / ") +
          "。RSS 側の CORS 制限、または URL を確認してください。</div>";
      }
      status(msg, res.items.length ? "ok" : "warn");
      renderPool();
    } catch (err) {
      status("取得できませんでした：" + esc(err.message || String(err)) +
        "。<br>ブラウザから RSS を直接読めない場合があります。GitHub Actions の自動取得は影響を受けません。", "err");
    } finally {
      busy = false;
      if (btn) { btn.disabled = false; btn.textContent = "新着を取得"; }
    }
  }

  function discuss(h) {
    var item = BS.feeds.pool().filter(function (x) { return x.hash === h; })[0];
    if (!item) return;

    var input = $("#briefInput");
    if (!input) return;
    input.value = item.title + "\n\n" + (item.summary || "");

    var modeBtn = document.querySelector('.seg [data-mode="text"]');
    if (modeBtn) modeBtn.click();

    BS.newsCtx = {
      meta: {
        title: item.title,
        publisher: item.feedName || "",
        url: /^https?:\/\//.test(item.link || "") && !item.demo ? item.link : "",
        publishedAt: item.publishedAt || "",
        retrievedAt: new Date().toISOString(),
        via: "RSS"
      },
      summary: { summary: (item.summary || "").slice(0, 400) },
      source: "rss"
    };
    BS.feeds.markUsed(h);
    renderPool();

    if (BS.app && BS.app.showView) BS.app.showView("council");
    if (BS.app && BS.app.toast) BS.app.toast("RSS 記事を議題に読み込みました。人格を選んで招集してください。");
    setTimeout(function () { input.focus(); input.scrollIntoView({ block: "center" }); }, 120);
  }

  function add(e) {
    e.preventDefault();
    try {
      BS.feeds.add({
        name: $("#feedName").value,
        url: $("#feedUrl").value,
        category: $("#feedCategory").value
      });
      $("#feedName").value = "";
      $("#feedUrl").value = "";
      render();
      status("フィードを追加しました。", "ok");
    } catch (err) {
      status(esc(err.message), "err");
    }
  }

  function init() {
    V = BS.views;
    if (!$("#feedList")) return;

    $("#feedForm").addEventListener("submit", add);
    $("#feedFetchBtn").addEventListener("click", fetchNow);
    $("#feedDemoBtn").addEventListener("click", function () {
      var added = BS.feeds.demo();
      renderPool();
      status(added.length ? "サンプル記事を " + added.length + " 件追加しました。" : "サンプルはすでに追加済みです。", "ok");
    });
    $("#feedReseedBtn").addEventListener("click", function () {
      if (!confirm("初期フィード候補を追加します（既存のフィードは残ります）。")) return;
      var have = {};
      BS.feeds.load().forEach(function (f) { have[f.url] = true; });
      var n = 0;
      BS.feeds.DEFAULTS.forEach(function (f) {
        if (have[f.url]) return;
        try { BS.feeds.add(f); n++; } catch (e) {}
      });
      render();
      status(n ? "初期候補を " + n + " 件追加しました。" : "初期候補は登録済みです。", "ok");
    });

    document.addEventListener("click", function (e) {
      var del = e.target.closest("[data-feed-del]");
      if (del) {
        if (!confirm("このフィードを削除します。取得済みの記事は残ります。")) return;
        BS.feeds.remove(del.dataset.feedDel);
        render();
        return;
      }
      var tog = e.target.closest("[data-feed-toggle]");
      if (tog) {
        var row = tog.closest(".feedrow");
        BS.feeds.toggle(tog.dataset.feedToggle, tog.getAttribute("aria-checked") !== "true");
        render();
        return;
      }
      var d = e.target.closest("[data-rss-discuss]");
      if (d) { discuss(d.dataset.rssDiscuss); return; }
      var rm = e.target.closest("[data-rss-remove]");
      if (rm) { BS.feeds.removeFromPool(rm.dataset.rssRemove); renderPool(); return; }
    });

    render();
  }

  return { init: init, render: render, fetchNow: fetchNow, discuss: discuss };
})();
