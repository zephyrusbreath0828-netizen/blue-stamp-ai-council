/* =========================================================
   share.js — 共有文の生成と配信アダプタ
   ・X は URL 共有方式（API / OAuth / 有料登録なし）
   ・Bluesky / Mastodon / RSS / Updates は将来拡張用の登録簿
   ========================================================= */
window.BS = window.BS || {};

BS.share = (function () {
  var LIMIT = 280;

  /* ---------- 配信アダプタ登録簿 ---------- */
  var adapters = [
    { id: "x", label: "X", status: "live", kind: "intent" },
    { id: "bluesky", label: "Bluesky", status: "planned", kind: "api" },
    { id: "mastodon", label: "Mastodon", status: "planned", kind: "api" },
    { id: "rss", label: "RSS", status: "planned", kind: "feed" },
    { id: "updates", label: "Blue Stamp Updates", status: "planned", kind: "cms" }
  ];

  function live() { return adapters.filter(function (a) { return a.status === "live"; }); }
  function all() { return adapters.slice(); }

  /* ---------- 文面 ---------- */

  function trim(s, n) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    if (s.length <= n) return s;
    return s.slice(0, Math.max(0, n - 1)) + "…";
  }

  function hashtags(article) {
    var tags = (article.tags || []).slice(0, 3).map(function (t) {
      return "#" + String(t).replace(/[\s#]/g, "");
    });
    if (!tags.length) tags = ["#BlueStamp", "#AI討論"];
    return tags.join(" ");
  }

  function short(article) {
    if (article.share && article.share.short) return article.share.short;
    var head = "【" + trim(article.title, 70) + "】";
    var body = trim(article.summary || article.conclusion || article.topic, 110);
    return head + "\n" + body + "\n\n" + hashtags(article);
  }

  function thread(article) {
    if (article.share && Array.isArray(article.share.thread) && article.share.thread.length) {
      return article.share.thread.slice();
    }
    var out = [];
    out.push(trim(article.title, 90) + "\n— AI Council 討論ノート " + (article.serial || ""));

    var points = article.keyPoints || [];
    if (points.length) {
      out.push("論点は " + points.length + " つ。\n" + points.slice(0, 3).map(function (p, i) {
        return (i + 1) + ". " + trim(p, 46);
      }).join("\n"));
    }

    var dis = article.disagreements || [];
    if (dis.length) out.push("意見が分かれた点：\n" + dis.slice(0, 2).map(function (d) { return "・" + trim(d, 52); }).join("\n"));

    if (article.conclusion) out.push("結論：\n" + trim(article.conclusion, 130));

    out.push(hashtags(article) + " " + (article.serial || ""));
    return out.filter(Boolean);
  }

  function promo(article) {
    if (article.share && article.share.promo) return article.share.promo;
    return "【新着】" + trim(article.title, 70) + "\n" +
      "AI 人格 " + (article.personaSummaries || []).length + " 名が討論した記録を公開しました。\n" +
      hashtags(article);
  }

  function compose(article, format) {
    if (format === "thread") return thread(article).join("\n\n");
    if (format === "promo") return promo(article);
    return short(article);
  }

  function threadParts(article) {
    return thread(article);
  }

  /* ---------- X インテント ---------- */

  function xIntent(text) {
    return "https://x.com/intent/post?text=" + encodeURIComponent(String(text || ""));
  }

  function openX(text) {
    var url = xIntent(text);
    window.open(url, "_blank", "noopener,noreferrer");
    return url;
  }

  /* ---------- クリップボード ---------- */

  async function copy(text) {
    var value = String(text || "");
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (e) { /* フォールバックへ */ }

    try {
      var ta = document.createElement("textarea");
      ta.value = value;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function count(text) { return String(text || "").length; }

  return {
    LIMIT: LIMIT,
    adapters: adapters,
    live: live,
    all: all,
    short: short,
    thread: thread,
    threadParts: threadParts,
    promo: promo,
    compose: compose,
    xIntent: xIntent,
    openX: openX,
    copy: copy,
    count: count
  };
})();
