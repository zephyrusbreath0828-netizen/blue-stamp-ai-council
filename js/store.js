/* =========================================================
   store.js — localStorage persistence + schema migration
   v2.0.0: settings / personas / templates / articles / discussions
   ========================================================= */
window.BS = window.BS || {};

BS.store = (function () {
  var PREFIX = "bs2.";
  var SCHEMA = 3;
  var memory = {};
  var useMemory = false;

  /* ---------- low level ---------- */

  var memory = {};
  var useMemory = false;
  var BACKUP_PREFIX = "backup.";
  var MAX_BACKUPS = 2;
  var MAX_BACKUP_BYTES = 1.2e6;

  try {
    localStorage.setItem(PREFIX + "__probe", "1");
    localStorage.removeItem(PREFIX + "__probe");
  } catch (e) {
    useMemory = true;
  }

  function readRaw(key) {
    if (useMemory) return memory[key] === undefined ? null : memory[key];
    try { return localStorage.getItem(PREFIX + key); } catch (e) { return null; }
  }

  /* v2.4.1: 「存在しない」「壊れている」「読めない」を区別する（0件と混同しない） */
  function readEntry(key) {
    if (useMemory) {
      var mv = memory[key];
      if (mv === undefined) return { status: "absent", value: null, raw: null };
      try { return { status: "ok", value: JSON.parse(mv), raw: mv }; }
      catch (e) { return { status: "corrupt", value: null, raw: mv, error: String((e && e.message) || e) }; }
    }
    var raw;
    try { raw = localStorage.getItem(PREFIX + key); }
    catch (e) { return { status: "unavailable", value: null, raw: null, error: String((e && e.message) || e) }; }
    if (raw === null || raw === undefined) return { status: "absent", value: null, raw: null };
    try { return { status: "ok", value: JSON.parse(raw), raw: raw }; }
    catch (e) { return { status: "corrupt", value: null, raw: raw, error: String((e && e.message) || e) }; }
  }

  var subs = [];
  function emit(key) {
    for (var i = 0; i < subs.length; i++) {
      try { subs[i](key); } catch (e) {}
    }
  }

  function writeRaw(key, value) {
    var ok = false;
    if (useMemory) { memory[key] = value; ok = true; }
    else { try { localStorage.setItem(PREFIX + key, value); ok = true; } catch (e) { ok = false; } }
    if (ok) emit(key);
    return ok;
  }

  function dropRaw(key) {
    if (useMemory) { delete memory[key]; return; }
    try { localStorage.removeItem(PREFIX + key); } catch (e) {}
  }

  function readJSON(key, fallback) {
    var e = readEntry(key);
    if (e.status === "ok") return e.value;
    return fallback;
  }

  function writeJSON(key, value) {
    try { return writeRaw(key, JSON.stringify(value)); } catch (e) { return false; }
  }

  /* ---------- ids ---------- */

  function uid(prefix) {
    return (prefix || "x") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ---------- state ---------- */

  var state = {
    meta: null,
    settings: null,
    personas: [],
    templates: [],
    articles: [],
    discussions: []
  };

  var DEFAULT_SETTINGS = {
    theme: "auto",
    inputMode: "theme",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    apiBase: "https://generativelanguage.googleapis.com/v1beta",
    ghRepo: "",
    personaCount: 6,
    discussionMode: "standard",
    customRounds: 4,
    debateStyle: "standard",
    moderator: "sharp",
    maxChars: 240,
    personaSource: "library",
    selectedPersonaIds: [],
    autoArticle: true,
    shareUrl: ""
  };

  /* ---------- v2.4.1: 読み込みレポート / バックアップ / 件数台帳 ---------- */

  var CORE_KEYS = ["meta", "settings", "personas", "templates", "articles", "discussions"];
  var COUNT_KEYS = ["personas", "articles", "discussions"];
  var LABEL = { personas: "登録人格", articles: "記事", discussions: "討論履歴", templates: "テンプレート" };

  function emptyReport() {
    return {
      at: "",
      mode: "local",
      status: "ok",
      keys: {},
      corruptKeys: [],
      legacy: [],
      notes: [],
      counts: { personas: 0, articles: 0, templates: 0, discussions: 0 },
      previous: null,
      anomaly: null,
      backupId: null,
      seeded: false,
      schema: SCHEMA
    };
  }

  var report = emptyReport();

  function snapshot(reason) {
    if (useMemory) return null;
    var dump = {};
    var bytes = 0;
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || "";
        if (k.indexOf(PREFIX) !== 0) continue;
        if (k.indexOf(PREFIX + BACKUP_PREFIX) === 0) continue;
        var v = localStorage.getItem(k) || "";
        dump[k] = v;
        bytes += v.length * 2;
        n++;
      }
    } catch (e) { return null; }
    if (!n) return null;
    if (bytes > MAX_BACKUP_BYTES) {
      report.notes.push("バックアップ容量が上限を超えるため自動作成を省略しました（約 " + Math.round(bytes / 1024) + "KB）");
      return null;
    }
    var list = listBackups();
    if (list.length && list[0].reason === reason && Date.now() - list[0].at < 5 * 60000) return list[0].id;

    var counts = { personas: -1, articles: -1, discussions: -1 };
    COUNT_KEYS.forEach(function (key) {
      try {
        var arr = JSON.parse(dump[PREFIX + key] || "null");
        counts[key] = Array.isArray(arr) ? arr.length : -1;
      } catch (e) { counts[key] = -1; }
    });

    var rec = {
      app: "blue-stamp-ai-council",
      schema: SCHEMA,
      reason: reason,
      at: Date.now(),
      bytes: bytes,
      keys: n,
      counts: counts,
      dump: dump
    };
    var id = BACKUP_PREFIX + new Date().toISOString().replace(/[:.]/g, "-") + "." + reason;
    if (!writeRaw(id, JSON.stringify(rec))) {
      report.notes.push("バックアップの書き込みに失敗しました（保存容量不足の可能性）");
      return null;
    }
    pruneBackups();
    return id;
  }

  function listBackups() {
    var out = [];
    if (useMemory) return out;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || "";
        if (k.indexOf(PREFIX + BACKUP_PREFIX) !== 0) continue;
        var rec = null;
        try { rec = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { rec = null; }
        out.push({
          id: k.slice(PREFIX.length),
          at: (rec && rec.at) || 0,
          reason: (rec && rec.reason) || "",
          keys: (rec && rec.keys) || 0,
          bytes: (rec && rec.bytes) || 0,
          counts: (rec && rec.counts) || null
        });
      }
    } catch (e) {}
    out.sort(function (a, b) { return b.at - a.at; });
    return out;
  }

  function pruneBackups() {
    var list = listBackups();
    for (var i = MAX_BACKUPS; i < list.length; i++) {
      try { dropRaw(list[i].id); } catch (e) {}
    }
  }

  function restoreBackup(id) {
    var raw = readRaw(id);
    if (!raw) return { ok: false, error: "バックアップが見つかりません" };
    var rec = null;
    try { rec = JSON.parse(raw); } catch (e) { return { ok: false, error: "バックアップを読み取れません" }; }
    if (!rec || !rec.dump) return { ok: false, error: "バックアップ形式が不正です" };

    snapshot("pre-restore");
    var written = 0;
    Object.keys(rec.dump).forEach(function (full) {
      if (full.indexOf(PREFIX) !== 0) return;
      try { localStorage.setItem(full, rec.dump[full]); written++; } catch (e) {}
    });
    return { ok: written > 0, written: written, at: rec.at, reason: rec.reason, counts: rec.counts };
  }

  function recordCounts() {
    var data = { personas: state.personas.length, articles: state.articles.length, discussions: state.discussions.length, templates: state.templates.length, at: Date.now() };
    writeJSON("counts", data);
    return data;
  }

  function counts() {
    return { personas: state.personas.length, articles: state.articles.length, discussions: state.discussions.length, templates: state.templates.length };
  }

  function diagnostics() {
    return {
      report: JSON.parse(JSON.stringify(report)),
      counts: counts(),
      usage: usage(),
      backups: listBackups(),
      memoryMode: useMemory,
      schema: SCHEMA
    };
  }

  /* ---------- 旧プレフィックスの引き継ぎ ---------- */

  var LEGACY_PREFIXES = ["bs.", "bsc.", ""];

  function adoptLegacy() {
    CORE_KEYS.forEach(function (k) {
      if (k === "meta") return;
      if (readRaw(k) !== null) return;
      for (var i = 0; i < LEGACY_PREFIXES.length; i++) {
        var full = LEGACY_PREFIXES[i] + k;
        var raw = null;
        try { raw = localStorage.getItem(full); } catch (e) { raw = null; }
        if (raw === null || raw === undefined) continue;
        try { JSON.parse(raw); } catch (e) { continue; }
        if (writeRaw(k, raw)) {
          report.legacy.push({ from: full, to: PREFIX + k, key: k, status: "copied" });
          report.notes.push("旧キー " + full + " から「" + (LABEL[k] || k) + "」を引き継ぎました（旧キーは残しています）");
        } else {
          report.legacy.push({ from: full, to: PREFIX + k, key: k, status: "failed" });
          report.notes.push("旧キー " + full + " を " + PREFIX + k + " へ複製できませんでした");
        }
        break;
      }
    });
  }

  /* ---------- load ---------- */

  function load() {
    report = emptyReport();
    report.at = new Date().toISOString();
    report.mode = useMemory ? "memory" : "local";

    var entries = {};
    CORE_KEYS.forEach(function (k) {
      entries[k] = readEntry(k);
      report.keys[k] = entries[k].status;
      if (entries[k].status === "corrupt") report.corruptKeys.push(k);
    });

    /* 何かを書き込む前に必ず現状を退避する */
    report.backupId = snapshot("pre-load");

    adoptLegacy();
    if (report.legacy.length) {
      CORE_KEYS.forEach(function (k) {
        entries[k] = readEntry(k);
        report.keys[k] = entries[k].status;
      });
      report.corruptKeys = CORE_KEYS.filter(function (k) { return entries[k].status === "corrupt"; });
    }

    var coreAbsent = ["settings", "personas", "articles", "discussions"].every(function (k) {
      return entries[k].status === "absent";
    });
    var unavailable = CORE_KEYS.some(function (k) { return entries[k].status === "unavailable"; });

    state.meta = (entries.meta.status === "ok" && entries.meta.value && typeof entries.meta.value === "object")
      ? entries.meta.value
      : { schema: SCHEMA, createdAt: new Date().toISOString() };

    var settingsValue = (entries.settings.status === "ok" && entries.settings.value && typeof entries.settings.value === "object")
      ? entries.settings.value : {};
    state.settings = Object.assign({}, DEFAULT_SETTINGS, settingsValue);

    if (entries.settings.status === "absent" && coreAbsent) {
      adoptV1Settings().forEach(function (n) { report.notes.push(n); });
      writeJSON("settings", state.settings);
    }

    if (entries.settings.status === "ok") {
      var fixed = String(state.settings.model || "").replace(/^models\//, "").trim();
      if (!fixed || /^gemini-(1|2)(\.|-|$)/i.test(fixed) || /^gemini-(flash|flash-lite|pro)$/i.test(fixed)) {
        state.settings.model = DEFAULT_SETTINGS.model;
        writeJSON("settings", state.settings);
      }
    }

    function arrOf(k) {
      var e = entries[k];
      return (e.status === "ok" && Array.isArray(e.value)) ? e.value : [];
    }
    state.personas = arrOf("personas");
    state.templates = arrOf("templates");
    state.articles = arrOf("articles");
    state.discussions = arrOf("discussions");

    report.counts = counts();

    /* 件数台帳との比較（前回 >0 が今回 0 なら異常。初期化しない） */
    var prevEntry = readEntry("counts");
    var prev = (prevEntry.status === "ok" && prevEntry.value && typeof prevEntry.value === "object") ? prevEntry.value : null;
    report.previous = prev;
    if (prev && !report.corruptKeys.length) {
      COUNT_KEYS.forEach(function (k) {
        if (Number(prev[k]) > 0 && report.counts[k] === 0 && !report.anomaly) {
          report.anomaly = { key: k, label: LABEL[k] || k, previous: Number(prev[k]), now: 0 };
          report.notes.push((LABEL[k] || k) + "が " + prev[k] + " 件から 0 件になりました。自動初期化を停止しました");
        }
      });
    }

    if (entries.meta.status === "ok" && state.meta && state.meta.schema !== SCHEMA) {
      state.meta.schema = SCHEMA;
      writeJSON("meta", state.meta);
    } else if (entries.meta.status === "absent") {
      writeJSON("meta", state.meta);
    }

    if (unavailable) report.status = "unavailable";
    else if (report.corruptKeys.length) report.status = "corrupt";
    else if (report.anomaly) report.status = "anomaly";
    else if (coreAbsent) report.status = "new";
    else report.status = "ok";

    if (report.status === "ok" || report.status === "new") recordCounts();
    return report;
  }

  function adoptV1Settings() {
    var notes = [];
    var v1Theme = safeLocal("bs-theme");
    var v1Mode = safeLocal("bs-mode");
    var v1Model = safeLocal("bs-model");
    var v1Count = safeLocal("bs-count");
    if (v1Theme) { state.settings.theme = v1Theme; notes.push("v1 のテーマ設定を引き継ぎました"); }
    if (v1Mode) { state.settings.inputMode = v1Mode; notes.push("v1 の入力モードを引き継ぎました"); }
    if (v1Model) { state.settings.model = v1Model; notes.push("v1 のモデル設定を引き継ぎました"); }
    if (v1Count) { state.settings.personaCount = Number(v1Count) || 6; }
    return notes;
  }

  function safeLocal(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  /* ---------- settings ---------- */

  function settings(patch) {
    if (patch) {
      state.settings = Object.assign({}, state.settings, patch);
      writeJSON("settings", state.settings);
    }
    return state.settings;
  }

  /* ---------- personas ---------- */

  function personas() { return state.personas; }

  function enabledPersonas() {
    return state.personas.filter(function (p) { return p.enabled !== false; });
  }

  function persona(id) {
    return state.personas.filter(function (p) { return p.id === id; })[0] || null;
  }

  function savePersona(input) {
    var now = new Date().toISOString();
    var p = Object.assign({
      id: "", name: "", role: "", expertise: "", personality: "",
      style: "", values: "", evidence: "", enabled: true,
      builtin: false, useCount: 0, createdAt: now, updatedAt: now
    }, input || {});

    if (!p.name) throw new Error("名前を入力してください。");

    var idx = state.personas.map(function (x) { return x.id; }).indexOf(p.id);
    if (idx >= 0) {
      p.updatedAt = now;
      p.useCount = state.personas[idx].useCount || 0;
      p.createdAt = state.personas[idx].createdAt || now;
      state.personas[idx] = p;
    } else {
      p.id = p.id || uid("p");
      p.createdAt = now;
      p.updatedAt = now;
      if (p.order === undefined) p.order = state.personas.length;
      state.personas.push(p);
    }
    writeJSON("personas", state.personas);
    recordCounts();
    return p;
  }

  function removePersona(id) {
    state.personas = state.personas.filter(function (p) { return p.id !== id; });
    var s = settings();
    settings({ selectedPersonaIds: (s.selectedPersonaIds || []).filter(function (x) { return x !== id; }) });
    writeJSON("personas", state.personas);
    recordCounts();
  }

  function togglePersona(id, enabled) {
    var p = persona(id);
    if (!p) return null;
    p.enabled = !!enabled;
    p.updatedAt = new Date().toISOString();
    writeJSON("personas", state.personas);
    recordCounts();
    return p;
  }

  function bumpPersonaUse(names) {
    var list = names || [];
    state.personas.forEach(function (p) {
      if (list.indexOf(p.name) >= 0) p.useCount = (p.useCount || 0) + 1;
    });
    writeJSON("personas", state.personas);
  }

  function replacePersonas(list) {
    if (!Array.isArray(list)) return false;
    if (!list.length && state.personas.length) {
      report.notes.push("空の人格リストによる上書きを拒否しました（既存 " + state.personas.length + " 人を保持）");
      return false;
    }
    state.personas = list;
    writeJSON("personas", state.personas);
    recordCounts();
    return true;
  }

  /* ---------- templates ---------- */

  function templates() { return state.templates; }

  function saveTemplate(name, personaIds) {
    var t = {
      id: uid("t"),
      name: name,
      personaIds: personaIds.slice(),
      createdAt: new Date().toISOString()
    };
    state.templates.push(t);
    writeJSON("templates", state.templates);
    return t;
  }

  function removeTemplate(id) {
    state.templates = state.templates.filter(function (t) { return t.id !== id; });
    writeJSON("templates", state.templates);
  }

  /* ---------- articles ---------- */

  function articles() { return state.articles; }

  function nextSerial() {
    var max = 0;
    state.articles.forEach(function (a) { max = Math.max(max, a.seq || 0); });
    return max + 1;
  }

  function saveArticle(payload) {
    var now = new Date().toISOString();
    var seq = payload.seq || nextSerial();
    var id = payload.id || uid("a");
    var full = Object.assign({}, payload, {
      id: id,
      seq: seq,
      serial: "BS-" + String(seq).padStart(4, "0"),
      createdAt: payload.createdAt || now,
      updatedAt: now,
      views: payload.views || 0,
      permalink: payload.permalink || ("BS-" + String(seq).padStart(4, "0")),
      source: payload.source || null,
      score: payload.score || null,
      overview: payload.overview || "",
      actions: payload.actions || [],
      status: payload.status || "draft",
      publishedAt: payload.publishedAt || null,
      origin: payload.origin || "local",
      revisions: payload.revisions || [{ at: now, note: "初回生成", model: (payload.meta && payload.meta.model) || "" }]
    });

    var ok = writeJSON("article." + id, full);
    if (!ok) return { ok: false, article: full };

    var index = {
      id: id,
      seq: seq,
      serial: full.serial,
      title: full.title,
      topic: full.topic,
      domain: full.domain,
      summary: full.summary,
      tags: full.tags || [],
      createdAt: full.createdAt,
      personaNames: (full.personaSummaries || []).map(function (p) { return p.name; }),
      rounds: (full.meta && full.meta.rounds) || 0,
      views: full.views,
      score: (full.score && full.score.total) || null,
      sourceTitle: full.source ? (full.source.title || "") : "",
      hasSource: !!full.source,
      status: full.status || "draft",
      origin: full.origin || "local",
      publishedAt: full.publishedAt || null
    };

    var at = state.articles.map(function (a) { return a.id; }).indexOf(id);
    if (at >= 0) state.articles[at] = index; else state.articles.push(index);
    writeJSON("articles", state.articles);
    recordCounts();
    return { ok: true, article: full };
  }

  function patchArticle(id, patch) {
    var full = article(id);
    if (!full) return null;
    var now = new Date().toISOString();
    var next = Object.assign({}, full, patch, { updatedAt: now });
    writeJSON("article." + id, next);
    var idx = state.articles.filter(function (a) { return a.id === id; })[0];
    if (idx) {
      if (patch.title) idx.title = patch.title;
      if (patch.summary) idx.summary = patch.summary;
      if (patch.tags) idx.tags = patch.tags;
      if (patch.score && patch.score.total) idx.score = patch.score.total;
      if (patch.status) { idx.status = patch.status; idx.publishedAt = patch.publishedAt || null; }
      if (patch.overview) idx.overview = patch.overview;
      writeJSON("articles", state.articles);
    }
    return next;
  }

  function addRevision(id, note) {
    var full = article(id);
    if (!full) return null;
    full.revisions = (full.revisions || []).concat([{ at: new Date().toISOString(), note: note || "" }]);
    full.updatedAt = new Date().toISOString();
    writeJSON("article." + id, full);
    return full;
  }

  function article(id) {
    var full = readJSON("article." + id, null);
    if (!full) {
      var idx = state.articles.filter(function (a) { return a.id === id; })[0];
      return idx ? Object.assign({}, idx, { missing: true, personaSummaries: [], keyPoints: [], agreements: [], disagreements: [], conclusion: "", share: {}, transcript: [] }) : null;
    }
    return full;
  }

  function viewArticle(id) {
    var idx = state.articles.filter(function (a) { return a.id === id; })[0];
    if (idx) { idx.views = (idx.views || 0) + 1; writeJSON("articles", state.articles); }
    var full = article(id);
    if (full) { full.views = (full.views || 0) + 1; writeJSON("article." + id, full); }
    return full;
  }

  function removeArticle(id) {
    dropRaw("article." + id);
    state.articles = state.articles.filter(function (a) { return a.id !== id; });
    writeJSON("articles", state.articles);
  }

  function search(opts) {
    var q = String((opts && opts.q) || "").trim().toLowerCase();
    var tag = (opts && opts.tag) || "";
    var theme = (opts && opts.theme) || "";
    var days = Number((opts && opts.days) || 0);
    var status = (opts && opts.status) || "";
    var sort = (opts && opts.sort) || "new";
    var now = Date.now();

    var list = state.articles.slice();

    if (q) {
      list = list.filter(function (a) {
        var hay = [a.title, a.topic, a.domain, a.summary, a.sourceTitle, (a.tags || []).join(" "), (a.personaNames || []).join(" ")]
          .join(" ").toLowerCase();
        if (hay.indexOf(q) >= 0) return true;
        var full = article(a.id);
        if (!full) return false;
        var deep = JSON.stringify(full).toLowerCase();
        return deep.indexOf(q) >= 0;
      });
    }
    if (tag) list = list.filter(function (a) { return (a.tags || []).indexOf(tag) >= 0; });
    if (theme) list = list.filter(function (a) { return (a.domain || "") === theme; });
    if (status) list = list.filter(function (a) { return (a.status || "draft") === status; });
    if (days > 0) {
      list = list.filter(function (a) { return now - new Date(a.createdAt).getTime() <= days * 86400000; });
    }

    if (sort === "popular") list.sort(function (a, b) { return (b.views || 0) - (a.views || 0); });
    else if (sort === "old") list.sort(function (a, b) { return new Date(a.createdAt) - new Date(b.createdAt); });
    else list.sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });

    return list;
  }

  function allTags() {
    var map = {};
    state.articles.forEach(function (a) {
      (a.tags || []).forEach(function (t) { map[t] = (map[t] || 0) + 1; });
    });
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; })
      .map(function (t) { return { tag: t, count: map[t] }; });
  }

  /* ---------- discussions ---------- */

  function addDiscussion(d) {
    var rec = Object.assign({
      id: uid("d"),
      createdAt: new Date().toISOString(),
      topic: "",
      domain: "",
      mode: "standard",
      rounds: 3,
      personaNames: [],
      durationMs: 0,
      articleId: null
    }, d || {});
    state.discussions.push(rec);
    writeJSON("discussions", state.discussions);
    return rec;
  }

  function discussions() { return state.discussions; }

  function clearDiscussions() {
    state.discussions = [];
    writeJSON("discussions", state.discussions);
    recordCounts();
  }

  /* ---------- stats ---------- */

  function stats() {
    var themes = {};
    state.discussions.forEach(function (d) {
      var key = (d.domain || d.topic || "未分類").trim();
      if (!key) return;
      themes[key] = (themes[key] || 0) + 1;
    });

    var personaRank = state.personas.slice()
      .sort(function (a, b) { return (b.useCount || 0) - (a.useCount || 0); })
      .slice(0, 5);

    var recent = state.articles.slice()
      .sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); })
      .slice(0, 6);

    var totalViews = state.articles.reduce(function (n, a) { return n + (a.views || 0); }, 0);
    var tags = allTags();

    var scored = state.articles.filter(function (a) { return a.score; });
    var avgScore = scored.length ? Math.round(scored.reduce(function (n, a) { return n + a.score; }, 0) / scored.length) : 0;

    return {
      discussions: state.discussions.length,
      published: state.articles.filter(function (a) { return a.status === "published"; }).length,
      drafts: state.articles.filter(function (a) { return a.status !== "published"; }).length,
      avgScore: avgScore,
      sources: state.articles.filter(function (a) { return a.hasSource; }).length,
      articles: state.articles.length,
      personas: state.personas.length,
      enabledPersonas: state.personas.filter(function (p) { return p.enabled !== false; }).length,
      views: totalViews,
      tags: tags.length,
      themes: Object.keys(themes).map(function (k) { return { label: k, count: themes[k] }; })
        .sort(function (a, b) { return b.count - a.count; }).slice(0, 6),
      personaRank: personaRank,
      recent: recent
    };
  }

  /* ---------- 外部（GitHub Actions）記事の取り込み ---------- */

  function importArticle(full) {
    if (!full || !full.title) return null;
    var serial = full.serial || ("BS-" + String(full.seq || 0).padStart(4, "0"));
    if (serial === "BS-0000") return null;
    var exists = state.articles.filter(function (a) { return a.serial === serial; })[0];
    if (exists) return null;

    var now = new Date().toISOString();
    var id = full.id || uid("a");
    var seq = Number(full.seq) || nextSerial();
    var rec = Object.assign({}, full, {
      id: id, seq: seq, serial: serial,
      createdAt: full.createdAt || now,
      updatedAt: full.updatedAt || now,
      views: full.views || 0,
      permalink: full.permalink || serial,
      status: full.status || "draft",
      origin: full.origin || "actions",
      revisions: full.revisions || [{ at: now, note: "自動生成（GitHub Actions）" }]
    });
    writeJSON("article." + id, rec);

    state.articles.push({
      id: id, seq: seq, serial: serial, title: rec.title, topic: rec.topic,
      domain: rec.domain, summary: rec.summary, tags: rec.tags || [],
      createdAt: rec.createdAt, personaNames: (rec.personaSummaries || []).map(function (p) { return p.name; }),
      rounds: (rec.meta && rec.meta.rounds) || 0, views: rec.views,
      score: (rec.score && rec.score.total) || null,
      sourceTitle: rec.source ? (rec.source.title || "") : "",
      hasSource: !!rec.source,
      status: rec.status, origin: rec.origin, publishedAt: rec.publishedAt || null
    });
    writeJSON("articles", state.articles);
    return rec;
  }

  /* ---------- backup ---------- */

  function exportAll() {
    var articles = {};
    state.articles.forEach(function (a) {
      var full = article(a.id);
      if (full) articles[a.id] = full;
    });
    return {
      app: "blue-stamp-ai-council",
      schema: SCHEMA,
      exportedAt: new Date().toISOString(),
      meta: state.meta,
      settings: state.settings,
      personas: state.personas,
      templates: state.templates,
      articles: state.articles,
      articleBodies: articles,
      discussions: state.discussions
    };
  }

  function importAll(data) {
    if (!data || !Array.isArray(data.personas)) throw new Error("バックアップ形式が正しくありません。");

    var merged = { personas: 0, articles: 0 };

    var byName = {};
    state.personas.forEach(function (p) { byName[p.name] = p; });
    (data.personas || []).forEach(function (p) {
      if (!p || !p.name) return;
      if (byName[p.name]) return;
      var copy = Object.assign({}, p);
      copy.id = uid("p");
      state.personas.push(copy);
      merged.personas++;
    });
    writeJSON("personas", state.personas);

    var ids = {};
    state.articles.forEach(function (a) { ids[a.id] = true; });
    (data.articleBodies ? Object.keys(data.articleBodies) : []).forEach(function (id) {
      if (ids[id]) return;
      var full = data.articleBodies[id];
      if (!full || !full.title) return;
      writeJSON("article." + id, full);
      var index = (data.articles || []).filter(function (a) { return a.id === id; })[0];
      state.articles.push(index || {
        id: id, seq: full.seq, serial: full.serial, title: full.title, topic: full.topic,
        domain: full.domain, summary: full.summary, tags: full.tags || [],
        createdAt: full.createdAt, personaNames: [], rounds: 0, views: full.views || 0
      });
      merged.articles++;
    });
    writeJSON("articles", state.articles);

    if (Array.isArray(data.templates)) {
      var tnames = {};
      state.templates.forEach(function (t) { tnames[t.name] = true; });
      data.templates.forEach(function (t) {
        if (!t || !t.name || tnames[t.name]) return;
        t.id = uid("t");
        state.templates.push(t);
      });
      writeJSON("templates", state.templates);
    }

    if (Array.isArray(data.discussions)) {
      var existing = {};
      state.discussions.forEach(function (d) { existing[d.id] = true; });
      data.discussions.forEach(function (d) {
        if (!d || existing[d.id]) return;
        state.discussions.push(d);
      });
      writeJSON("discussions", state.discussions);
    }

    return merged;
  }

  function usage() {
    var total = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(PREFIX) === 0) total += (localStorage.getItem(k) || "").length * 2;
      }
    } catch (e) { return total; }
    return total;
  }

  return {
    SCHEMA: SCHEMA,
    load: load,
    state: state,
    settings: settings,
    personas: personas,
    enabledPersonas: enabledPersonas,
    persona: persona,
    savePersona: savePersona,
    removePersona: removePersona,
    togglePersona: togglePersona,
    bumpPersonaUse: bumpPersonaUse,
    replacePersonas: replacePersonas,
    templates: templates,
    saveTemplate: saveTemplate,
    removeTemplate: removeTemplate,
    articles: articles,
    saveArticle: saveArticle, patchArticle: patchArticle, addRevision: addRevision,
    article: article,
    viewArticle: viewArticle,
    removeArticle: removeArticle,
    search: search,
    allTags: allTags,
    addDiscussion: addDiscussion,
    discussions: discussions,
    clearDiscussions: clearDiscussions,
    stats: stats,
    exportAll: exportAll,
    importAll: importAll,
    importArticle: importArticle,
    readJSON: readJSON,
    writeJSON: writeJSON,
    usage: usage,
    loadReport: function () { return report; },
    diagnostics: diagnostics,
    snapshot: snapshot,
    listBackups: listBackups,
    restoreBackup: restoreBackup,
    counts: counts,
    recordCounts: recordCounts,
    LABEL: LABEL,
    onSave: function (fn) { if (typeof fn === "function") subs.push(fn); },
    uid: uid,
    isMemory: function () { return useMemory; }
  };
})();
