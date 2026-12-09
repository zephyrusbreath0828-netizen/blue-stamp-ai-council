/* =========================================================
   publish.js — 承認（未承認 → 公開）と GitHub 反映
   ・ローカル承認は localStorage に保存
   ・GitHub トークンがあれば data/articles.json の status も更新
   ========================================================= */
window.BS = window.BS || {};

BS.publish = (function () {
  function token() {
    try { return sessionStorage.getItem("bs-gh") || ""; } catch (e) { return ""; }
  }

  function setToken(v) {
    try { if (v) sessionStorage.setItem("bs-gh", v); else sessionStorage.removeItem("bs-gh"); } catch (e) {}
  }

  function toggle(id) {
    var a = BS.store.article(id);
    if (!a) return null;
    var next = a.status === "published" ? "draft" : "published";
    var upd = BS.store.patchArticle(id, {
      status: next,
      publishedAt: next === "published" ? new Date().toISOString() : null
    });
    BS.store.addRevision(id, next === "published" ? "公開に変更" : "未承認に戻した");
    if (BS.app && BS.app.refresh) BS.app.refresh();
    return upd;
  }

  function b64encode(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }

  function b64decode(str) {
    return decodeURIComponent(escape(atob(String(str || "").replace(/\s/g, ""))));
  }

  function repoPath() {
    var st = BS.store.settings();
    var repo = String(st.ghRepo || "").trim();
    if (!/^[^\/\s]+\/[^\/\s]+$/.test(repo)) throw new Error("設定で GitHub リポジトリを owner/repo 形式で入力してください。");
    if (!token()) throw new Error("設定で GitHub トークン（Fine-grained / Contents: Read and write）を入力してください。");
    return repo;
  }

  /** data/articles.json の該当記事の status を GitHub にコミットする */
  async function sync(article) {
    var repo = repoPath();
    var api = "https://api.github.com/repos/" + repo + "/contents/data/articles.json";
    var headers = {
      Authorization: "Bearer " + token(),
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    var res = await fetch(api, { headers: headers });
    if (!res.ok) throw new Error("記事データを取得できませんでした（HTTP " + res.status + "）。リポジトリ名と権限を確認してください。");
    var file = await res.json();
    var data;
    try { data = JSON.parse(b64decode(file.content)); } catch (e) { throw new Error("data/articles.json を解析できませんでした。"); }

    var hit = (data.articles || []).filter(function (a) { return a.serial === article.serial; })[0];
    if (!hit) throw new Error(article.serial + " はリポジトリの記事データにありません（自動生成分のみ反映できます）。");
    hit.status = article.status;
    hit.publishedAt = article.publishedAt || null;
    hit.updatedAt = new Date().toISOString();

    var body = {
      message: "chore(council): " + (article.status === "published" ? "publish " : "unpublish ") + article.serial,
      content: b64encode(JSON.stringify(data, null, 2)),
      sha: file.sha
    };
    var put = await fetch(api, { method: "PUT", headers: headers, body: JSON.stringify(body) });
    if (!put.ok) {
      var t = await put.text().catch(function () { return ""; });
      throw new Error("GitHub への反映に失敗しました（HTTP " + put.status + "）" + (t ? "：" + t.slice(0, 120) : ""));
    }
    return true;
  }

  /** 承認状態を保存し、必要なら GitHub にも反映 */
  async function approve(id, opts) {
    var o = opts || {};
    var a = toggle(id);
    if (!a) return null;
    if (o.sync) {
      try { await sync(a); return { article: a, synced: true }; }
      catch (e) { return { article: a, synced: false, error: e.message }; }
    }
    return { article: a, synced: false };
  }

  return { toggle: toggle, sync: sync, approve: approve, token: token, setToken: setToken };
})();
