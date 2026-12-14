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

  try {
    localStorage.setItem("bs2.__probe", "1");
    localStorage.removeItem("bs2.__probe");
  } catch (e) {
    useMemory = true;
  }

  function readRaw(key) {
    if (useMemory) return memory[key] === undefined ? null : memory[key];
    try { return localStorage.getItem(PREFIX + key); } catch (e) { return null; }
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
    var raw = readRaw(key);
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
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

  /* ---------- v1 migration ---------- */

  function migrate() {
    if (readRaw("meta")) return;
    var notes = [];
    var settings = Object.assign({}, DEFAULT_SETTINGS);

    // v1.0.0 は bs-* キーに設定のみを保存していた（討論履歴は保存していない）
    var v1Theme = readRaw("bs-theme") || safeLocal("bs-theme");
    var v1Mode = readRaw("bs-mode") || safeLocal("bs-mode");
    var v1Model = readRaw("bs-model") || safeLocal("bs-model");
    var v1Count = readRaw("bs-count") || safeLocal("bs-count");

    if (v1Theme) { settings.theme = v1Theme; notes.push("テーマ設定を引き継ぎ"); }
    if (v1Mode) { settings.inputMode = v1Mode; notes.push("入力モードを引き継ぎ"); }
    if (v1Model) { settings.model = v1Model; notes.push("モデル設定を引き継ぎ"); }
    if (v1Count) { settings.personaCount = Number(v1Count) || 6; }

    // v1 形式の討論キャッシュが存在した場合の取り込み（防御的）
    var legacyArticles = readJSON("legacy.articles", null);
    if (Array.isArray(legacyArticles) && legacyArticles.length) {
      notes.push("旧形式の記事 " + legacyArticles.length + " 件を移行");
    }

    var meta = {
      schema: SCHEMA,
      createdAt: new Date().toISOString(),
      migratedFrom: notes.length ? "1.x" : null,
      migrationNotes: notes
    };

    writeJSON("meta", meta);
    writeJSON("settings", settings);
    if (!readRaw("personas")) writeJSON("personas", []);
    if (!readRaw("templates")) writeJSON("templates", []);
    if (!readRaw("articles")) writeJSON("articles", []);
    if (!readRaw("discussions")) writeJSON("discussions", []);
    state.meta = meta;
  }

  function safeLocal(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  /* ---------- load ---------- */

  function load() {
    migrate();
    state.meta = readJSON("meta", { schema: SCHEMA, createdAt: new Date().toISOString() });
    state.settings = Object.assign({}, DEFAULT_SETTINGS, readJSON("settings", {}));
    /* 2.x 系モデルは提供終了。保存済み設定を現行モデルへ自動で寄せる */
    var rawModel = String(state.settings.model || "");
    var fixed = rawModel.replace(/^models\//, "").trim();
    if (!fixed || /^gemini-(1|2)(\.|-|$)/i.test(fixed) || /^gemini-(flash|flash-lite|pro)$/i.test(fixed)) {
      state.settings.model = DEFAULT_SETTINGS.model;
      writeJSON("settings", state.settings);
    }
    state.personas = readJSON("personas", []);
    state.templates = readJSON("templates", []);
    state.articles = readJSON("articles", []);
    state.discussions = readJSON("discussions", []);
    if (state.meta && state.meta.schema !== SCHEMA) {
      state.meta.schema = SCHEMA;
      writeJSON("meta", state.meta);
    }
    return state;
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
    return p;
  }

  function removePersona(id) {
    state.personas = state.personas.filter(function (p) { return p.id !== id; });
    var s = settings();
    settings({ selectedPersonaIds: (s.selectedPersonaIds || []).filter(function (x) { return x !== id; }) });
    writeJSON("personas", state.personas);
  }

  function togglePersona(id, enabled) {
    var p = persona(id);
    if (!p) return null;
    p.enabled = !!enabled;
    p.updatedAt = new Date().toISOString();
    writeJSON("personas", state.personas);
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
    state.personas = list;
    writeJSON("personas", state.personas);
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
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(PREFIX) === 0) total += (localStorage.getItem(k) || "").length * 2;
    }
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
    onSave: function (fn) { if (typeof fn === "function") subs.push(fn); },
    uid: uid,
    isMemory: function () { return useMemory; }
  };
})();
