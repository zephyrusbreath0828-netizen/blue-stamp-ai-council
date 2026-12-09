/* =========================================================
   feeds.js — RSS フィード管理 / 取得 / 重複チェック
   ・有料APIなし。RSS と公開 CORS プロキシのみ使用
   ========================================================= */
window.BS = window.BS || {};

BS.feeds = (function () {
  var FEEDS_KEY = "feeds";
  var SEEN_KEY = "rssSeen";
  var POOL_KEY = "rssPool";

  var DEFAULTS = [
    { id: "f_nhk", name: "NHK NEWS WEB", url: "https://www.nhk.or.jp/rss/news/cat0.xml", category: "IT・AI", enabled: true, builtin: true },
    { id: "f_itmedia", name: "ITmedia NEWS", url: "https://rss.itmedia.co.jp/rss/2.0/news_bursts.xml", category: "IT・AI", enabled: true, builtin: true },
    { id: "f_ascii", name: "ASCII.jp", url: "https://ascii.jp/rss.xml", category: "IT・AI", enabled: true, builtin: true },
    { id: "f_tc", name: "TechCrunch", url: "https://techcrunch.com/feed/", category: "IT・AI", enabled: true, builtin: true },
    { id: "f_mynavi", name: "マイナビ農業", url: "https://agri.mynavi.jp/feed/", category: "農業", enabled: true, builtin: true },
    { id: "f_agrinews", name: "日本農業新聞", url: "https://www.agrinews.co.jp/feed", category: "農業", enabled: true, builtin: true }
  ];

  var PROXIES = [
    function (u) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(u); },
    function (u) { return "https://api.codetabs.com/v1/proxy/?quest=" + encodeURIComponent(u); },
    function (u) { return "https://corsproxy.io/?url=" + encodeURIComponent(u); }
  ];

  function s() { return BS.store; }

  function loadFeeds() {
    var list = s().readJSON ? s().readJSON(FEEDS_KEY, null) : null;
    if (!Array.isArray(list) || !list.length) {
      list = DEFAULTS.map(function (f) { return Object.assign({}, f); });
      saveFeeds(list);
    }
    return list;
  }

  function saveFeeds(list) {
    if (s().writeJSON) s().writeJSON(FEEDS_KEY, list);
    else try { localStorage.setItem("bs2." + FEEDS_KEY, JSON.stringify(list)); } catch (e) {}
    return list;
  }

  function addFeed(input) {
    var url = String(input.url || "").trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("RSS の URL は http:// または https:// で始めてください。");
    var list = loadFeeds();
    if (list.some(function (f) { return f.url === url; })) throw new Error("同じ URL のフィードが登録済みです。");
    var feed = {
      id: "f_" + Date.now().toString(36),
      name: String(input.name || "").trim() || url.replace(/^https?:\/\//, "").split("/")[0],
      url: url,
      category: input.category || "その他",
      enabled: true,
      createdAt: new Date().toISOString()
    };
    list.push(feed);
    saveFeeds(list);
    return feed;
  }

  function removeFeed(id) {
    saveFeeds(loadFeeds().filter(function (f) { return f.id !== id; }));
  }

  function toggleFeed(id, enabled) {
    var list = loadFeeds();
    list.forEach(function (f) { if (f.id === id) f.enabled = !!enabled; });
    saveFeeds(list);
  }

  /* ---------------- seen / pool ---------------- */

  function seenMap() {
    var m = s().readJSON ? s().readJSON(SEEN_KEY, {}) : {};
    return m && typeof m === "object" ? m : {};
  }

  function saveSeen(map) {
    var keys = Object.keys(map);
    if (keys.length > 900) {
      keys.sort(function (a, b) { return new Date(map[a]) - new Date(map[b]); });
      keys.slice(0, keys.length - 800).forEach(function (k) { delete map[k]; });
    }
    if (s().writeJSON) s().writeJSON(SEEN_KEY, map);
  }

  function pool() {
    var p = s().readJSON ? s().readJSON(POOL_KEY, []) : [];
    return Array.isArray(p) ? p : [];
  }

  function savePool(list) {
    if (s().writeJSON) s().writeJSON(POOL_KEY, list.slice(0, 60));
  }

  function hash(str) {
    var h = 2166136261;
    var v = String(str || "");
    for (var i = 0; i < v.length; i++) { h ^= v.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  /* ---------------- fetching ---------------- */

  async function fetchText(url, signal) {
    var errors = [];
    try {
      var direct = await fetch(url, { signal: signal, headers: { Accept: "application/rss+xml, application/xml, text/xml, */*" } });
      if (direct.ok) {
        var t = await direct.text();
        if (t && /<rss|<feed|<rdf/i.test(t.slice(0, 800))) return t;
        errors.push("直接取得: RSS ではない応答");
      } else {
        errors.push("直接取得: HTTP " + direct.status);
      }
    } catch (e) {
      errors.push("直接取得: CORS/ネットワーク");
    }
    for (var i = 0; i < PROXIES.length; i++) {
      try {
        var res = await fetch(PROXIES[i](url), { signal: signal });
        if (!res.ok) { errors.push("プロキシ" + (i + 1) + ": HTTP " + res.status); continue; }
        var text = await res.text();
        if (text && /<rss|<feed|<rdf/i.test(text.slice(0, 800))) return text;
        errors.push("プロキシ" + (i + 1) + ": RSS ではない応答");
      } catch (e2) {
        if (e2 && e2.name === "AbortError") throw e2;
        errors.push("プロキシ" + (i + 1) + ": 接続失敗");
      }
    }
    throw new Error(errors.join(" / "));
  }

  function textOf(el) {
    if (!el) return "";
    var html = el.textContent || "";
    try {
      var doc = new DOMParser().parseFromString(html, "text/html");
      html = doc.body ? doc.body.textContent : html;
    } catch (e) {}
    return String(html).replace(/\s+/g, " ").trim();
  }

  function parseFeed(xml, feed) {
    var doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("XML を解析できませんでした");
    var nodes = Array.prototype.slice.call(doc.querySelectorAll("item, entry"));
    if (!nodes.length) throw new Error("記事要素が見つかりません（RSS/Atom 以外の可能性）");

    return nodes.map(function (node) {
      var title = textOf(node.querySelector("title"));
      var linkEl = node.querySelector("link");
      var link = linkEl ? (linkEl.getAttribute("href") || textOf(linkEl)) : "";
      if (!link) {
        var guid = node.querySelector("guid, id");
        link = guid ? textOf(guid) : "";
      }
      var descEl = node.querySelector("description, summary, content");
      var dateEl = node.querySelector("pubDate, published, updated, dc\\:date");
      var desc = descEl ? textOf(descEl) : "";
      return {
        hash: hash(link || title),
        title: title,
        link: link,
        summary: desc.slice(0, 600),
        publishedAt: dateEl ? textOf(dateEl) : "",
        feedId: feed.id,
        feedName: feed.name,
        category: feed.category || "",
        fetchedAt: new Date().toISOString()
      };
    }).filter(function (it) { return it.title && it.link; });
  }

  /**
   * 全フィード取得 → 重複除外 → 未処理プールへ
   * @returns {Promise<{items:Array, errors:Array, feeds:number}>}
   */
  async function collect(opts) {
    var o = opts || {};
    var list = loadFeeds().filter(function (f) { return f.enabled !== false; });
    if (!list.length) throw new Error("有効なフィードがありません。RSS を追加してください。");

    var seen = seenMap();
    var poolList = pool();
    var pooled = {};
    poolList.forEach(function (it) { pooled[it.hash] = true; });

    var items = [];
    var errors = [];

    for (var i = 0; i < list.length; i++) {
      var feed = list[i];
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, 15000);
      try {
        var xml = await fetchText(feed.url, controller.signal);
        var parsed = parseFeed(xml, feed);
        parsed.forEach(function (it) {
          if (seen[it.hash] || pooled[it.hash]) return;
          seen[it.hash] = new Date().toISOString();
          pooled[it.hash] = true;
          items.push(it);
        });
      } catch (err) {
        errors.push({ feed: feed.name, message: err && err.name === "AbortError" ? "タイムアウト" : (err.message || String(err)) });
      } finally {
        clearTimeout(timer);
      }
    }

    saveSeen(seen);
    if (items.length) savePool(poolList.concat(items));
    return { items: items, errors: errors, feeds: list.length };
  }

  function demo() {
    var now = new Date().toISOString();
    var list = [
      { title: "生成AIの導入率、中小企業で初めて5割を超える", summary: "民間調査によると、従業員300人以下の企業でも業務での生成AI利用率が5割を超えた。一方で、社内ルールの整備は3割にとどまり、情報漏えい対策が追いついていない。", feedName: "サンプル（ITmedia）", category: "IT・AI", link: "https://example.com/ai-sme", publishedAt: now },
      { title: "スマート農業の導入面積、5年で2倍に", summary: "自動運転トラクターや水管理システムの導入面積が拡大。補助金依存からの脱却と、小規模農家への波及が課題として指摘されている。", feedName: "サンプル（農林水産省）", category: "農業", link: "https://example.com/smart-agri", publishedAt: now },
      { title: "データセンターの電力消費、地域電力網への影響が焦点に", summary: "AI需要の拡大でデータセンターの電力消費が増加。再生可能エネルギーの調達と、地域住民との合意形成が論点になっている。", feedName: "サンプル（Impress Watch）", category: "IT・AI", link: "https://example.com/dc-power", publishedAt: now }
    ].map(function (it) {
      return Object.assign(it, { hash: "demo_" + hash(it.title), feedId: "demo", fetchedAt: now, demo: true });
    });

    var poolList = pool();
    var have = {};
    poolList.forEach(function (p) { have[p.hash] = true; });
    var added = list.filter(function (it) { return !have[it.hash]; });
    savePool(poolList.concat(added));
    return added;
  }

  function removeFromPool(h) {
    savePool(pool().filter(function (it) { return it.hash !== h; }));
  }

  function markUsed(h) {
    var list = pool();
    list.forEach(function (it) { if (it.hash === h) it.usedAt = new Date().toISOString(); });
    savePool(list);
  }

  function clearSeen() {
    if (s().writeJSON) s().writeJSON(SEEN_KEY, {});
  }

  return {
    DEFAULTS: DEFAULTS,
    load: loadFeeds, save: saveFeeds, add: addFeed, remove: removeFeed, toggle: toggleFeed,
    collect: collect, demo: demo, pool: pool,
    removeFromPool: removeFromPool, markUsed: markUsed, clearSeen: clearSeen, parseFeed: parseFeed
  };
})();
