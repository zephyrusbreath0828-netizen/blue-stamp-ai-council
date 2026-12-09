/* =========================================================
   remote.js — GitHub Actions が生成した data/articles.json を読み込む
   ・ローカルに同じ serial があれば何もしない
   ・取り込んだ記事は origin:"actions" として保存
   ========================================================= */
window.BS = window.BS || {};

BS.remote = (function () {
  var loaded = false;

  async function load() {
    if (loaded) return { imported: 0 };
    loaded = true;
    try {
      var res = await fetch("data/articles.json", { cache: "no-store" });
      if (!res.ok) return { imported: 0 };
      var data = await res.json();
      var list = (data && data.articles) || [];
      var n = 0;
      list.forEach(function (a) {
        if (BS.store.importArticle(a)) n++;
      });
      if (n && BS.app && BS.app.refresh) BS.app.refresh();
      return { imported: n, generatedAt: data.generatedAt || null };
    } catch (e) {
      return { imported: 0, error: e.message };
    }
  }

  return { load: load };
})();
