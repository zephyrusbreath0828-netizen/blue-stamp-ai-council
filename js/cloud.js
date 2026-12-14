/* =========================================================
   cloud.js — v2.2.0 Google ログイン + 設定のクラウド同期
   Firebase Authentication (Google) + Firestore
   設定は users/{uid} にのみ保存し、本人以外は読めない（rules 参照）
   ========================================================= */
window.BS = window.BS || {};

BS.cloud = (function () {
  var SDK = "10.12.2";
  var CDN = "https://www.gstatic.com/firebasejs/" + SDK + "/";
  var LS_CFG = "bs2.cloudcfg";
  var LS_META = "bs2.cloudmeta";

  var FIXED_KEYS = ["settings", "personas", "templates"];
  var SKIP = /^(article\.|articles|discussions|meta|legacy\.|cloudcfg|cloudmeta|__probe|backup\.|counts|loadreport)/;

  var st = {
    status: "unconfigured",     /* unconfigured | signed-out | syncing | signed-in | error | off */
    user: null,
    cfg: null,
    auth: null,
    db: null,
    error: "",
    lastSync: 0,
    pending: null,
    writing: false,
    demo: false,
    clientId: "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
  };

  var importer = function (u) { return import(u); };
  var pushTimer = null;
  var applying = false;

  /* ---------- utils ---------- */

  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; } }

  function $(sel) { try { return document.querySelector(sel); } catch (e) { return null; } }

  function readMeta() {
    try { return JSON.parse(localStorage.getItem(LS_META) || "{}") || {}; } catch (e) { return {}; }
  }
  function writeMeta(patch) {
    var m = Object.assign(readMeta(), patch || {});
    try { localStorage.setItem(LS_META, JSON.stringify(m)); } catch (e) {}
    return m;
  }

  function maskKey(k) {
    var v = String(k || "");
    if (!v) return "未設定";
    if (v.length <= 8) return "••••••••";
    return v.slice(0, 4) + "••••••••••" + v.slice(-4);
  }

  function ago(ms) {
    if (!ms) return "未同期";
    var d = Date.now() - ms;
    if (d < 60000) return "たった今";
    if (d < 3600000) return Math.round(d / 60000) + " 分前";
    if (d < 86400000) return Math.round(d / 3600000) + " 時間前";
    return Math.round(d / 86400000) + " 日前";
  }

  /* ---------- 同期対象の localStorage キー ---------- */

  function syncKeys() {
    var keys = FIXED_KEYS.slice();
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var raw = localStorage.key(i) || "";
        if (raw.indexOf("bs2.") !== 0) continue;
        var k = raw.slice(4);
        if (SKIP.test(k)) continue;
        if (keys.indexOf(k) >= 0) continue;
        if (/^(feeds?|rss|subscriptions|dashboard|dash|sources)/i.test(k)) keys.push(k);
      }
    } catch (e) {}
    return keys;
  }

  function readKey(k) {
    if (k === "settings") {
      try { return clone(BS.store.settings()); } catch (e) { return {}; }
    }
    try { return BS.store.readJSON(k, null); } catch (e) { return null; }
  }

  function buildPayload() {
    var data = {};
    syncKeys().forEach(function (k) {
      var v = readKey(k);
      if (v !== null && v !== undefined) datak(data, k, v);
    });
    function datak(d, key, v) { d[key] = v; }
    var settings = data.settings || {};
    var storeKey = settings.storeKey !== false;
    var payload = {
      version: 1,
      clientUpdatedAt: Date.now(),
      writer: st.clientId,
      data: data,
      secretPolicy: storeKey ? "cloud" : "local"
    };
    if (storeKey) {
      var key = getKey();
      payload.secrets = key ? { geminiKey: key } : {};
    }
    return payload;
  }

  function applyPayload(remote, opts) {
    opts = opts || {};
    if (!remote || !remote.data) return false;
    /* 適用前に現状を退避（空データによる消失を防ぐ） */
    try { if (BS.store.snapshot) BS.store.snapshot("pre-cloud-apply"); } catch (e) {}
    applying = true;
    var keys = Object.keys(remote.data);
    var count = 0;
    var blocked = [];
    keys.forEach(function (k) {
      if (SKIP.test(k)) return;
      var v = remote.data[k];
      /* v2.4.1: クラウド側が空配列ならローカルの非空データを守る */
      if (Array.isArray(v) && !v.length) {
        var local = null;
        try { local = BS.store.readJSON(k, null); } catch (e) { local = null; }
        if (Array.isArray(local) && local.length) { blocked.push(k); return; }
      }
      try { BS.store.writeJSON(k, v); count++; } catch (e) {}
    });
    if (blocked.length) {
      try { notify("クラウド側が空のため " + blocked.join(" / ") + " は上書きしませんでした", true); } catch (e) {}
    }
    if (remote.secrets && remote.secrets.geminiKey) {
      try { sessionStorage.setItem("bs-key", remote.secrets.geminiKey); } catch (e) {}
    }
    writeMeta({ syncedAt: remote.clientUpdatedAt || Date.now(), uid: st.user && st.user.uid, restoredAt: Date.now() });
    st.lastSync = Date.now();
    applying = false;
    if (opts.reload !== false && typeof location !== "undefined" && location.reload) {
      try { location.reload(); } catch (e) {}
    }
    return count > 0;
  }

  /* ---------- key ---------- */

  function getKey() {
    try { return sessionStorage.getItem("bs-key") || ""; } catch (e) { return ""; }
  }

  /* ---------- firebase ---------- */

  function parseConfig(text) {
    var t = String(text || "").trim();
    if (!t) return null;
    var m = t.match(/\{[\s\S]*\}/);
    if (!m) return null;
    var obj;
    try { obj = JSON.parse(m[0].replace(/\/\/[^\n]*/g, "")); } catch (e) { return null; }
    var need = ["apiKey", "authDomain", "projectId", "appId"];
    for (var i = 0; i < need.length; i++) if (!obj[need[i]]) return null;
    return obj;
  }

  function loadConfig() {
    var fromLS = null;
    try { fromLS = parseConfig(localStorage.getItem(LS_CFG) || ""); } catch (e) {}
    if (fromLS) return fromLS;
    return null;
  }

  async function loadConfigFile() {
    try {
      var res = await fetch("config/firebase.json", { cache: "no-store" });
      if (!res.ok) return null;
      var txt = await res.text();
      return parseConfig(txt);
    } catch (e) { return null; }
  }

  async function boot() {
    if (st.demo) { render(); return; }
    var cfg = loadConfig();
    if (!cfg) cfg = await loadConfigFile();
    st.cfg = cfg;
    if (!cfg) { st.status = "unconfigured"; render(); return; }

    try {
      var appMod = await importer(CDN + "firebase-app.js");
      var authMod = await importer(CDN + "firebase-auth.js");
      var fsMod = await importer(CDN + "firebase-firestore.js");

      var app = appMod.getApps && appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(cfg);
      st.auth = authMod.getAuth(app);
      st.db = fsMod.getFirestore(app);
      st._authMod = authMod;
      st._fsMod = fsMod;

      try { await authMod.setPersistence(st.auth, authMod.browserLocalPersistence); } catch (e) {}

      authMod.onAuthStateChanged(st.auth, function (user) {
        if (!user) {
          st.user = null;
          st.status = "signed-out";
          render();
          return;
        }
        st.user = { uid: user.uid, name: user.displayName || (user.email || "").split("@")[0], email: user.email || "", photo: user.photoURL || "" };
        st.status = "syncing";
        render();
        afterLogin();
      });
      render();
    } catch (err) {
      st.status = "error";
      st.error = (err && err.message) || String(err);
      render();
    }
  }

  async function afterLogin() {
    var fs = st._fsMod;
    var ref = fs.doc(st.db, "users", st.user.uid);
    var snap;
    try {
      snap = await fs.getDoc(ref);
    } catch (err) {
      st.status = "error";
      st.error = "設定の読み込みに失敗しました：" + ((err && err.message) || err);
      render();
      return;
    }

    if (!snap.exists()) {
      var first = await push({ reason: "first" });
      notify("Google アカウントに設定を保存しました" + (first ? "" : "（保存に失敗しました）"), !first);
      watch();
      return;
    }

    var remote = snap.data() || {};
    var meta = readMeta();
    var remoteAt = Number(remote.clientUpdatedAt) || 0;

    if (remoteAt > (Number(meta.syncedAt) || 0)) {
      applyPayload(remote, { reload: true });
      return;
    }
    await push({ reason: "login" });
    watch();
  }

  function watch() {
    if (st.unsub) { try { st.unsub(); } catch (e) {} }
    var fs = st._fsMod;
    if (!fs || !st.db || !st.user) return;
    try {
      st.unsub = fs.onSnapshot(fs.doc(st.db, "users", st.user.uid), function (snap) {
        if (!snap.exists()) return;
        var d = snap.data() || {};
        if (d.writer === st.clientId) return;
        var at = Number(d.clientUpdatedAt) || 0;
        var meta = readMeta();
        if (at <= (Number(meta.syncedAt) || 0)) return;
        st.pending = d;
        render();
        notify("別の端末の設定が更新されました", false, "反映する");
      }, function () {});
    } catch (e) {}
  }

  async function push(opts) {
    opts = opts || {};
    if (!st.user) return false;
    var fs = st._fsMod;
    if (!fs) return false;
    try {
      st.writing = true;
      var payload = buildPayload();
      payload.updatedAt = fs.serverTimestamp ? fs.serverTimestamp() : new Date().toISOString();
      await fs.setDoc(fs.doc(st.db, "users", st.user.uid), payload, { merge: true });
      st.writing = false;
      st.lastSync = Date.now();
      st.status = "signed-in";
      writeMeta({ syncedAt: payload.clientUpdatedAt, uid: st.user.uid });
      render();
      if (!opts.silent && opts.reason !== "auto") notify("設定を保存しました", false);
      return true;
    } catch (err) {
      st.writing = false;
      st.status = "error";
      st.error = "保存に失敗しました：" + ((err && err.message) || err);
      render();
      return false;
    }
  }

  function schedulePush() {
    if (!st.user || applying) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { push({ silent: true, reason: "auto" }); }, 1400);
  }

  /* ---------- JSON バックアップ ---------- */

  function exportBundle(includeKey) {
    var bundle = {
      app: "blue-stamp-ai-council",
      kind: "settings",
      version: 2,
      exportedAt: new Date().toISOString(),
      data: {}
    };
    syncKeys().forEach(function (k) {
      var v = readKey(k);
      if (v !== null && v !== undefined) bundle.data[k] = v;
    });
    if (includeKey && getKey()) bundle.secrets = { geminiKey: getKey() };
    return bundle;
  }

  function downloadBundle(includeKey) {
    var bundle = exportBundle(includeKey);
    var d = new Date();
    var name = "blue-stamp-settings-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".json";
    try {
      var blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
      notify("設定を書き出しました（" + name + "）", false);
    } catch (e) {
      notify("書き出しに失敗しました", true);
    }
  }

  function importBundle(text) {
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return { ok: false, msg: "JSON を読み取れませんでした" }; }
    if (!parsed || typeof parsed !== "object") return { ok: false, msg: "形式が正しくありません" };
    var data = parsed.data || (parsed.settings ? { settings: parsed.settings, personas: parsed.personas } : null);
    if (!data) return { ok: false, msg: "設定データが見つかりません" };
    var n = 0;
    Object.keys(data).forEach(function (k) {
      if (SKIP.test(k)) return;
      try { BS.store.writeJSON(k, data[k]); n++; } catch (e) {}
    });
    if (parsed.secrets && parsed.secrets.geminiKey) {
      try { sessionStorage.setItem("bs-key", parsed.secrets.geminiKey); } catch (e) {}
    }
    if (st.user) { writeMeta({ syncedAt: 0 }); push({ silent: true }); }
    return { ok: true, msg: n + " 件の設定を読み込みました", count: n };
  }

  /* ---------- 表示 ---------- */

  function notify(msg, isErr, actionLabel) {
    st.msg = msg;
    var box = $("#cloudMsg");
    if (box) {
      box.textContent = msg;
      box.className = "hint" + (isErr ? " hint--err" : " hint--ok");
    }
    if (actionLabel) {
      var bar = $("#cloudBanner");
      if (bar) {
        bar.hidden = false;
        var b = bar.querySelector("button");
        if (b) b.textContent = actionLabel;
      }
    }
    try { if (typeof window.toast === "function") window.toast(msg, !!isErr); } catch (e) {}
  }

  var LABEL = {
    unconfigured: "未設定",
    "signed-out": "未ログイン",
    syncing: "同期中",
    "signed-in": "同期オン",
    error: "エラー",
    off: "オフ"
  };

  function render() {
    var chip = $("#cloudState");
    if (chip) {
      chip.textContent = LABEL[st.status] || st.status;
      chip.dataset.state = st.status;
    }
    var hint = $("#cloudHint");
    if (hint) {
      if (st.status === "unconfigured") hint.textContent = "Firebase の接続設定を入れると Google ログインが使えます。設定は下の「接続設定」から貼り付けられます。";
      else if (st.status === "error") hint.textContent = st.error || "接続でエラーが発生しました。";
      else if (st.user) hint.textContent = "設定（API キー・人格・RSS・討論設定など）はこの Google アカウントに保存され、別の端末のログインで自動復元されます。";
      else hint.textContent = "Google でログインすると、API キー・人格・RSS などの設定が保存され、別の端末でも復元されます。";
    }

    var out = $("#cloudSignedOut"), inn = $("#cloudSignedIn"), row = $("#cloudSyncRow");
    var keyOpt = $("#cloudKeyOpt");
    if (out) out.hidden = !!st.user;
    if (inn) inn.hidden = !st.user;
    if (row) row.hidden = !st.user;
    if (keyOpt) keyOpt.hidden = !st.user;

    if (st.user) {
      var av = $("#cloudAvatar");
      if (av) {
        if (st.user.photo) { av.src = st.user.photo; av.hidden = false; } else { av.hidden = true; }
      }
      var nm = $("#cloudName"); if (nm) nm.textContent = st.user.name || "—";
      var ml = $("#cloudMail"); if (ml) ml.textContent = st.user.email || "—";
      var tx = $("#cloudSyncText");
      if (tx) {
        var cs = BS.store.settings() || {};
        var line = "最終保存：" + ago(st.lastSync || (readMeta().syncedAt || 0));
        line += cs.storeKey === false ? " / キーはクラウドに保存しません" : " / キーはクラウド保存";
        tx.textContent = line;
      }
      var sb = $("#cloudStoreKey");
      if (sb) sb.checked = (BS.store.settings() || {}).storeKey !== false;
    }

    var setup = $("#cloudSetup");
    if (setup && setup.dataset.open === "1") setup.hidden = false;

    var pk = $("#apiKeyMask");
    if (pk) pk.textContent = "保存済み：" + maskKey(getKey());
  }

  /* ---------- demo ---------- */

  function demo() {
    st.demo = true;
    st.cfg = { demo: true };
    st.status = "signed-in";
    st.user = { uid: "demo", name: "佐々木 圭", email: "sasaki@example.com", photo: "" };
    st.lastSync = Date.now() - 1000 * 60 * 7;
    render();
    var msg = $("#cloudMsg");
    if (msg) { msg.textContent = "デモ表示：実際のログインは行われていません"; msg.className = "hint"; }
    if (/[?&]opendlg=1/.test((function () { try { return location.search; } catch (e) { return ""; } })())) {
      setTimeout(function () {
        var b = $("#settingsBtn");
        if (b) b.click();
        var focusKey = /[?&]focus=key/.test((function () { try { return location.search; } catch (e) { return ""; } })());
        var target = focusKey ? $("#apiKey") : $("#cloudCard");
        if (target && target.scrollIntoView) setTimeout(function () { target.scrollIntoView({ block: "center" }); }, 250);
      }, 450);
    }
  }

  /* ---------- mount ---------- */

  function mount() {
    var q = "";
    try { q = location.search || ""; } catch (e) {}
    if (/[?&]clouddemo=1/.test(q)) { demo(); }

    var on = function (sel, ev, fn) {
      var el = $(sel);
      if (el) el.addEventListener(ev, fn);
    };

    on("#cloudSignIn", "click", async function () {
      if (st.demo) { notify("デモ表示です（実際のログインは行いません）", false); return; }
      if (!st.auth) { notify("先に接続設定を保存してください", true); return; }
      try {
        var p = new st._authMod.GoogleAuthProvider();
        p.setCustomParameters({ prompt: "select_account" });
        await st._authMod.signInWithPopup(st.auth, p);
      } catch (err) {
        var code = (err && err.code) || "";
        if (/popup-closed|user-cancelled|cancelled-popup/.test(code)) return;
        if (/popup-blocked/.test(code)) notify("ポップアップがブロックされました。ブラウザの設定を確認してください", true);
        else if (/unauthorized-domain/.test(code)) notify("このドメインが Firebase の承認済みドメインにありません", true);
        else if (/operation-not-allowed/.test(code)) notify("Firebase で Google ログインが有効になっていません", true);
        else notify("ログインできませんでした：" + ((err && err.message) || code), true);
      }
    });

    on("#cloudSignOut", "click", async function () {
      if (st.demo) { notify("デモ表示です", false); return; }
      try { await st._authMod.signOut(st.auth); } catch (e) {}
      st.user = null; st.status = "signed-out"; render();
    });

    on("#cloudPush", "click", function () { push({ reason: "manual" }); });
    on("#cloudPull", "click", async function () {
      if (!st.user) return;
      if (!confirm("クラウドに保存された設定で、この端末の設定を置き換えます。よろしいですか？")) return;
      var fs = st._fsMod;
      try {
        var snap = await fs.getDoc(fs.doc(st.db, "users", st.user.uid));
        if (!snap.exists()) { notify("クラウドに設定がありません", true); return; }
        applyPayload(snap.data() || {}, { reload: true });
      } catch (e) { notify("復元に失敗しました", true); }
    });

    on("#cloudSetupToggle", "click", function () {
      var box = $("#cloudSetup");
      if (!box) return;
      var open = box.dataset.open === "1";
      box.dataset.open = open ? "0" : "1";
      box.hidden = open;
      var cb = $("#cloudConfigBox");
      if (!open && cb) {
        var cur = null;
        try { cur = localStorage.getItem(LS_CFG) || ""; } catch (e) {}
        cb.value = cur;
      }
    });

    on("#cloudConfigSave", "click", async function () {
      var box = $("#cloudConfigBox");
      var cfg = parseConfig(box && box.value);
      if (!cfg) { notify("firebaseConfig を読み取れませんでした（apiKey / authDomain / projectId / appId が必要）", true); return; }
      try { localStorage.setItem(LS_CFG, JSON.stringify(cfg)); } catch (e) {}
      notify("接続設定を保存しました。読み込み直します…", false);
      setTimeout(function () { try { location.reload(); } catch (e) {} }, 700);
    });

    on("#cloudConfigClear", "click", function () {
      try { localStorage.removeItem(LS_CFG); } catch (e) {}
      var box = $("#cloudConfigBox"); if (box) box.value = "";
      notify("接続設定を消しました", false);
    });

    on("#cloudExport", "click", function () {
      var hasKey = !!getKey();
      var inc = hasKey ? confirm("API キーも含めて書き出しますか？\n（OK = 含める / キャンセル = 含めない）") : false;
      downloadBundle(inc);
    });

    on("#cloudImport", "click", function () { var f = $("#cloudImportFile"); if (f) f.click(); });
    on("#cloudImportFile", "change", function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var r = new FileReader();
      r.onload = function () {
        var res = importBundle(String(r.result || ""));
        notify(res.msg, !res.ok);
        if (res.ok) setTimeout(function () { try { location.reload(); } catch (e) {} }, 900);
      };
      r.readAsText(file);
      e.target.value = "";
    });

    on("#cloudStoreKey", "change", function (e) {
      var v = e.target.checked;
      try { BS.store.settings({ storeKey: v }); } catch (err) {}
      if (st.user) {
        if (!v) {
          /* クラウド側のキーを消す */
          var fs = st._fsMod;
          if (fs) { try { fs.setDoc(fs.doc(st.db, "users", st.user.uid), { secrets: { geminiKey: "" } }, { merge: true }); } catch (err2) {} }
        }
        push({ silent: true, reason: "manual" });
      }
      render();
    });

    on("#apiKeyReveal", "click", function () {
      var input = $("#apiKey");
      var btn = $("#apiKeyReveal");
      if (!input) return;
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      if (btn) { btn.textContent = show ? "隠す" : "表示"; btn.setAttribute("aria-pressed", show ? "true" : "false"); }
    });

    /* 設定変更をフックして自動保存 */
    if (BS.store && typeof BS.store.onSave === "function") {
      BS.store.onSave(function (key) {
        if (SKIP.test(key)) return;
        if (key !== "settings" && FIXED_KEYS.indexOf(key) < 0 && !/^(feeds?|rss|subscriptions|dashboard|dash|sources)/i.test(key)) return;
        schedulePush();
      });
    }

    on("#apiKey", "input", function () {
      render();
      schedulePush();
    });

    /* 初回起動 */
    boot().then(function () {
      if (st.status === "unconfigured" && !st.demo) {
        var box = $("#cloudSetup");
        if (box) { /* 未設定なら接続設定を開いておく */ box.hidden = true; }
      }
      render();
    });
  }

  return {
    mount: mount,
    state: st,
    push: push,
    pull: function () { return afterLogin(); },
    signOut: function () { if (st._authMod) st._authMod.signOut(st.auth); },
    maskKey: maskKey,
    exportBundle: exportBundle,
    importBundle: importBundle,
    syncKeys: syncKeys,
    parseConfig: parseConfig,
    buildPayload: buildPayload,
    applyPayload: applyPayload,
    _boot: boot,
    _setImporter: function (fn) { importer = fn; },
    _reset: function () { st.status = "unconfigured"; st.user = null; st.cfg = null; st.error = ""; }
  };
})();
