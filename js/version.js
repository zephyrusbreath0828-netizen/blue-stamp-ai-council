/* =========================================================
   version.js — バージョン情報の単一管理（v2.3.0）
   このファイルだけがバージョンの正本。
   変更は `node scripts/bump-version.mjs patch|minor|major` で行う。
   ========================================================= */
window.BS = window.BS || {};

BS.version = (function () {
  var INFO = {
    name: "Blue Stamp AI Council",
    version: "2.4.1",
    channel: "FREE",
    released: "2026-12-14",
    build: "b20261214-patch",
    history: [
      {
        version: "2.4.1",
        date: "2026-12-14",
        kind: "patch",
        changes: [
          "既存データが表示されない不具合を修正（人格エクスポート欠落による起動停止）。読み込み状態の区別・起動前バックアップ・件数異常検知・空データ上書き防止を追加"
        ]
      },
      {
        version: "2.4.0",
        date: "2026-12-14",
        kind: "minor",
        changes: [
          "討論番組型12人格・討論スタイル4種・司会AI・指名反論/再反論・停滞防止・立場変更記録・討論品質評価（5項目100点）・討論ログ拡張・記事連携を追加"
        ]
      },
      {
        version: "2.3.0",
        date: "2026-12-13",
        kind: "minor",
        changes: [
          "Subtitle Verification Engine を追加",
          "字幕の誤変換検出（専門用語・数値・単位・否定表現・固有名詞・文脈矛盾）",
          "校正候補の生成と A / B / C の信頼性評価",
          "原文と校正文の比較、手動修正・保留・再生連携",
          "討論前の可否判定（通常 / 条件付き / 確認待ち / 保留）",
          "校正済み資料を討論・記事へ反映",
          "バージョン自動採番（SemVer）と画面表示の一元化"
        ]
      },
      {
        version: "2.2.0",
        date: "2026-12-10",
        kind: "minor",
        changes: [
          "Google アカウント連携（Firebase Authentication）",
          "Firestore への設定保存と複数端末同期",
          "API キーのマスク表示と JSON バックアップ"
        ]
      },
      {
        version: "2.1.2",
        date: "2026-12-09",
        kind: "minor",
        changes: [
          "ファイルアップロード討論モード（PDF / DOCX / PPTX / XLSX / CSV / TXT / MD / JSON）"
        ]
      },
      {
        version: "2.1.1",
        date: "2026-12-09",
        kind: "patch",
        changes: [
          "Gemini 3.5 系へモデルを更新",
          "接続エラーの分類と接続テストを追加"
        ]
      },
      {
        version: "2.1.0",
        date: "2026-12-09",
        kind: "minor",
        changes: [
          "RSS 収集と GitHub Actions による定期討論",
          "記事ライブラリ・承認・X 共有"
        ]
      }
    ]
  };

  function label() { return "v" + INFO.version + " FREE"; }
  function shortLabel() { return "v" + INFO.version; }

  function compare(a, b) {
    var pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
    for (var i = 0; i < 3; i++) {
      var x = pa[i] || 0, y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  }

  /* 画面の表示を version.js の値で塗り替える（手書き不要） */
  function applyToDom() {
    var txt = label();
    Array.prototype.forEach.call(document.querySelectorAll("[data-app-version]"), function (el) {
      el.textContent = txt;
      el.setAttribute("title", INFO.name + " " + txt + " / " + INFO.released);
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-app-version-short]"), function (el) {
      el.textContent = shortLabel();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-app-name]"), function (el) {
      el.textContent = INFO.name;
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-app-released]"), function (el) {
      el.textContent = INFO.released;
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-app-build]"), function (el) {
      el.textContent = INFO.build || "—";
    });
    var title = document.querySelector("title");
    if (title) title.textContent = INFO.name + " " + shortLabel() + " — 自動討論・記事生成プラットフォーム";
    renderHistory();
    var meta = document.querySelector('meta[name="app-version"]');
    if (meta) meta.setAttribute("content", INFO.version);
  }

  function renderHistory() {
    var box = document.querySelector("#appHistory");
    if (!box) return;
    box.innerHTML = INFO.history.map(function (h) {
      return '<details class="verhist"' + (h.version === INFO.version ? " open" : "") + ">" +
        "<summary><b>v" + h.version + '</b><span class="mono">' + h.date + "</span>" +
        '<span class="verhist__kind">' + (h.kind === "major" ? "MAJOR" : h.kind === "minor" ? "MINOR" : "PATCH") + "</span></summary>" +
        "<ul>" + h.changes.map(function (c) { return "<li>" + c + "</li>"; }).join("") + "</ul></details>";
    }).join("");
  }

  /**
   * 古いキャッシュで古い版が動いていないかを確認する。
   * version.js をキャッシュ無効で取得し、実行中の版より新しければ案内を出す。
   */
  async function checkUpdate() {
    var banner = document.querySelector("#updateBanner");
    const dismissKey = "bs2.updateDismiss." + INFO.version;
    try {
      if (localStorage.getItem(dismissKey) === "1") return;
    } catch (e) {}
    try {
      var res = await fetch("js/version.js?cb=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      var text = await res.text();
      var m = text.match(/version:\s*"(\d+\.\d+\.\d+)"/);
      if (!m) return;
      var remote = m[1];
      if (compare(remote, INFO.version) <= 0) return;
      if (!banner) return;
      banner.hidden = false;
      var span = banner.querySelector("[data-remote-version]");
      if (span) span.textContent = "v" + remote;
      var btn = banner.querySelector("button[data-reload]");
      if (btn) btn.addEventListener("click", function () { location.reload(); });
      var close = banner.querySelector("button[data-dismiss]");
      if (close) close.addEventListener("click", function () {
        banner.hidden = true;
        try { localStorage.setItem(dismissKey, "1"); } catch (e) {}
      });
    } catch (e) {}
  }

  function mount() {
    applyToDom();
    setTimeout(checkUpdate, 1200);
  }

  return {
    info: INFO,
    current: INFO.version,
    label: label,
    shortLabel: shortLabel,
    compare: compare,
    mount: mount,
    applyToDom: applyToDom,
    checkUpdate: checkUpdate
  };
})();

if (document.readyState !== "loading") {
  try { BS.version.mount(); } catch (e) {}
} else {
  document.addEventListener("DOMContentLoaded", function () {
    try { BS.version.mount(); } catch (e) {}
  });
}
