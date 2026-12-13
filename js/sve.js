/* =========================================================
   sve.js — Subtitle Verification Engine（字幕校正エンジン）
   v2.3.0
   ・字幕の取得（公開エンドポイントのみ / 回避処理はしない）
   ・前処理（AI不使用・原文は保持）
   ・誤変換候補の検出（Gemini 無料枠）
   ・A/B/C 信頼性分類と確認状態
   ・討論資料の生成と討論可否の判定
   ========================================================= */
window.BS = window.BS || {};

BS.sve = (function () {
  var MAX_CHARS = 24000;      /* 1 回の検出で送る字幕の上限 */
  var MAX_CALLS = 3;          /* 検出に使う API 呼び出しの上限 */
  var STORE_ORIGINAL_MAX = 20000;

  var PROXIES = [
    function (u) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(u); },
    function (u) { return "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u); },
    function (u) { return "https://corsproxy.io/?url=" + encodeURIComponent(u); }
  ];

  var CATS = {
    term: "専門用語",
    number: "数値",
    unit: "単位",
    negation: "否定表現",
    proper: "固有名詞",
    context: "文脈矛盾",
    mechanical: "機械的修正"
  };

  var st = {
    video: null,
    original: "",
    normalized: "",
    cues: [],
    fixes: [],
    candidates: [],
    mode: "standard",
    audioChecked: false,
    gate: { state: "empty", reasons: [] },
    apiCalls: 0,
    topic: "",
    summary: "",
    points: [],
    detected: false,
    note: ""
  };

  /* ---------- helpers ---------- */

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function clock(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ":" + pad(m) : m + ":" + pad(ss));
  }

  function secs(t) {
    var m = String(t).trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/);
    if (!m) return null;
    var h = m[1] ? parseInt(m[1], 10) : 0;
    return h * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + (m[4] ? parseInt((m[4] + "00").slice(0, 3), 10) / 1000 : 0);
  }

  function decodeEntities(s) {
    return String(s || "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(Number(d)); })
      .replace(/&amp;/g, "&");
  }

  function cleanLine(s) {
    return decodeEntities(String(s || ""))
      .replace(/<[^>]+>/g, "")          /* <i> <c.color> <00:00:01.000> 等 */
      .replace(/\{\\[^}]*\}/g, "")      /* ASS のタグ */
      .replace(/[\u3000]/g, " ")
      .replace(/[ \t]+/g, " ")
      .trim();
  }

  /* ---------- URL ---------- */

  function parseVideoId(url) {
    var v = String(url || "").trim();
    if (!v) return "";
    var m = v.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
    m = v.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
    m = v.match(/\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    return "";
  }

  function watchUrl(id) { return "https://www.youtube.com/watch?v=" + id; }
  function stampUrl(id, sec) { return watchUrl(id) + "&t=" + Math.max(0, Math.floor(Number(sec) || 0)) + "s"; }

  async function fetchText(url) {
    var res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  }

  async function getText(url) {
    try { return await fetchText(url); } catch (e) { /* CORS → プロキシ */ }
    for (var i = 0; i < PROXIES.length; i++) {
      try {
        var t = await fetchText(PROXIES[i](url));
        if (t && t.length > 2) return t;
      } catch (e2) {}
    }
    throw new Error("取得できませんでした（通信または CORS の制限）");
  }

  /* ---------- 動画情報 ---------- */

  async function fetchVideo(url) {
    var id = parseVideoId(url);
    if (!id) throw new Error("YouTube の URL を確認してください（例：https://www.youtube.com/watch?v=…）");
    var meta = {
      id: id, url: watchUrl(id), title: "", channel: "", publishedAt: "",
      duration: "", thumbnail: "", language: "", sourceType: "", fetched: false, note: ""
    };
    try {
      var j = JSON.parse(await getText("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(watchUrl(id))));
      meta.title = j.title || "";
      meta.channel = j.author_name || "";
      meta.thumbnail = j.thumbnail_url || "";
      meta.fetched = !!(meta.title || meta.channel);
      if (!meta.fetched) meta.note = "動画情報を取得できませんでした";
    } catch (e) {
      meta.note = "動画情報を取得できませんでした（" + e.message + "）";
    }
    return meta;
  }

  /**
   * 字幕の取得を試みる。公開エンドポイントのみを使い、
   * 認証回避・制限回避は行わない。取得できなければ null を返す。
   */
  async function tryCaptions(meta) {
    if (!meta || !meta.id) return null;
    var kinds = [
      { lang: "ja", kind: "", label: "手動字幕" },
      { lang: "ja", kind: "&kind=asr", label: "自動生成字幕" },
      { lang: "en", kind: "&kind=asr", label: "自動生成字幕" }
    ];
    for (var i = 0; i < kinds.length; i++) {
      var u = "https://www.youtube.com/api/timedtext?v=" + meta.id + "&lang=" + kinds[i].lang + kinds[i].kind;
      try {
        var x = await fetchText(u);
        if (!x || !/<text/i.test(x)) continue;
        var cues = parseTimedTextXML(x);
        if (!cues.length) continue;
        meta.language = kinds[i].lang;
        meta.sourceType = kinds[i].label;
        return { cues: cues, language: kinds[i].lang, sourceType: kinds[i].label };
      } catch (e) { /* 次の候補へ */ }
    }
    return null;
  }

  /* ---------- パーサ ---------- */

  function parseTimedTextXML(xml) {
    var out = [];
    var re = /<text([^>]*)>([\s\S]*?)<\/text>/g, m;
    while ((m = re.exec(xml))) {
      var at = m[1] || "";
      var s = (at.match(/start="([\d.]+)"/) || [])[1];
      var d = (at.match(/dur="([\d.]+)"/) || [])[1];
      var txt = cleanLine(m[2]);
      if (!txt) continue;
      var start = Number(s) || 0;
      out.push({ i: out.length, start: start, end: start + (Number(d) || 0), text: txt });
    }
    return out;
  }

  function parseCaptionBlocks(text, sep) {
    var raw = String(text || "").replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
    var blocks = raw.split(/\n{2,}/);
    var out = [];
    blocks.forEach(function (b) {
      var lines = b.split("\n").filter(function (l) { return l.trim() !== ""; });
      if (!lines.length) return;
      if (/^WEBVTT/i.test(lines[0])) lines.shift();
      if (!lines.length) return;
      var ti = -1, ts = null, te = null;
      for (var i = 0; i < Math.min(lines.length, 3); i++) {
        var m = lines[i].match(/(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}|\d{1,2}:\d{2}(?::\d{2})?)\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}|\d{1,2}:\d{2}(?::\d{2})?)/);
        if (m) { ti = i; ts = secs(m[1]); te = secs(m[2]); break; }
      }
      if (ts === null) return;
      var txt = cleanLine(lines.slice(ti + 1).join(" "));
      if (!txt) return;
      out.push({ i: out.length, start: ts, end: te || ts, text: txt });
    });
    return out;
  }

  function parsePlain(text) {
    var raw = String(text || "").replace(/\r\n?/g, "\n");
    var out = [];
    raw.split("\n").forEach(function (line) {
      var l = line.trim();
      if (!l) return;
      var m = l.match(/^\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s*(.*)$/);
      if (m && m[2]) {
        out.push({ i: out.length, start: secs(m[1]) || 0, end: (secs(m[1]) || 0) + 3, text: cleanLine(m[2]) });
      } else {
        out.push({ i: out.length, start: out.length * 3, end: out.length * 3 + 3, text: cleanLine(l) });
      }
    });
    return out;
  }

  function looksSRT(t) { return /-->/.test(t) && /\d{1,2}:\d{2}/.test(t); }

  function parseAuto(text) {
    var t = String(text || "");
    if (/^\s*<\?xml|<transcript|<text\b/i.test(t)) return parseTimedTextXML(t);
    if (looksSRT(t)) return parseCaptionBlocks(t, true);
    return parsePlain(t);
  }

  /* ---------- 前処理（AI 不使用） ---------- */

  function normalizeCues(cues) {
    var fixes = [];
    var out = [];
    cues.forEach(function (c) {
      var t = cleanLine(c.text);
      if (!t) { fixes.push({ kind: "empty", text: c.text }); return; }
      if (out.length && out[out.length - 1].text === t) {
        out[out.length - 1].end = Math.max(out[out.length - 1].end, c.end);
        fixes.push({ kind: "duplicate", text: t });
        return;
      }
      out.push({ i: out.length, start: c.start, end: c.end || c.start, text: t });
    });
    out.forEach(function (c, i) { c.i = i; });
    return { cues: out, fixes: fixes };
  }

  function setOriginal(text, opts) {
    opts = opts || {};
    var raw = String(text || "");
    st.original = raw;
    var cues = opts.cues || parseAuto(raw);
    var n = normalizeCues(cues);
    st.cues = n.cues;
    st.fixes = n.fixes;
    st.normalized = n.cues.map(function (c) { return c.text; }).join("\n");
    st.candidates = [];
    st.detected = false;
    st.gate = gate();
    return { cues: st.cues.length, fixes: n.fixes.length };
  }

  /* ---------- 検出 ---------- */

  function linesFor(cues, from, to) {
    return cues.slice(from, to).map(function (c) {
      return "[" + c.i + "] (" + clock(c.start) + ") " + c.text;
    }).join("\n");
  }

  function chunkRanges(cues) {
    var ranges = [], start = 0, len = 0;
    for (var i = 0; i < cues.length; i++) {
      len += cues[i].text.length + 20;
      if (len >= MAX_CHARS / MAX_CALLS || i === cues.length - 1) {
        ranges.push([start, i + 1]);
        start = i + 1;
        len = 0;
      }
      if (ranges.length >= MAX_CALLS) break;
    }
    return ranges;
  }

  function detectMessages(chunk, mode) {
    var strict = mode === "strict";
    return [
      {
        role: "system",
        content: "あなたは日本語字幕の校正者です。音声は聴けません。字幕だけを根拠に、明らかな誤変換の候補だけを JSON で返します。文章の推敲や言い換えは行いません。"
      },
      {
        role: "user",
        content:
          "次の字幕は自動生成または手作業の文字起こしです。誤変換（音声認識の取り違え）だけを探してください。\n\n" +
          "【対象】\n" + chunk + "\n\n" +
          "【探すもの】\n" +
          "1. 専門用語（農業・医学・工学・経済・法律・IT）\n" +
          "2. 数値（数量・割合・金額・日付・時間・温度・濃度）\n" +
          "3. 単位（kg, g, ha, a, ppm, ℃, %, EC, pH など）\n" +
          "4. 否定表現（できる/できない、増加/減少、必要/不要、有効/無効、安全/危険）\n" +
          "5. 固有名詞（人名・企業・品種・製品・地名・研究機関）\n" +
          "6. 前後の文脈と矛盾する箇所\n\n" +
          "【厳守】\n" +
          "・quote は字幕の原文をそのまま抜き出す（1〜40字、改変しない）。\n" +
          "・suggestion は修正後の語句だけ。文全体を書き換えない。\n" +
          "・自信が持てない場合は suggestion を空文字にし、severity を low、confidence を low にする。\n" +
          "・話し言葉の補助語（えー、あの）、表記のゆれ、丁寧さの違いは対象外。\n" +
          "・同じ箇所を重複して出さない。最大 25 件。\n" +
          "・誤変換が見つからなければ candidates を空配列にする（無理に作らない）。\n" +
          (strict ? "・数値・単位・否定表現は、明確な根拠がある場合のみ候補にする。\n" : "") +
          "\n【category】term / number / unit / negation / proper / context のいずれか\n" +
          "【severity】high（結論が変わる）/ medium（意味に影響）/ low（表記のみ）\n" +
          "【confidence】high / medium / low（音声未確認のため、これは確信度であって正答率ではない）\n\n" +
          "【出力JSON】\n" +
          '{"candidates":[{"quote":"","suggestion":"","reason":"","category":"","severity":"","confidence":""}]}'
      }
    ];
  }

  function pickList(text) {
    try {
      var j = JSON.parse(text);
      if (Array.isArray(j)) return j;
      if (j && Array.isArray(j.candidates)) return j.candidates;
      if (j && Array.isArray(j.items)) return j.items;
      var k = j && Object.keys(j)[0];
      if (k && Array.isArray(j[k])) return j[k];
    } catch (e) {}
    var m = String(text || "").match(/\{[\s\S]*\}/);
    if (m) {
      try {
        var o = JSON.parse(m[0]);
        if (o && Array.isArray(o.candidates)) return o.candidates;
      } catch (e2) {}
    }
    return [];
  }

  function locate(quote, from, to) {
    var q = String(quote || "").trim();
    if (!q) return -1;
    for (var i = from; i < to; i++) {
      if (i < st.cues.length && st.cues[i].text.indexOf(q) >= 0) return i;
    }
    var head = q.slice(0, Math.min(8, q.length));
    for (var j = from; j < to; j++) {
      if (j < st.cues.length && st.cues[j].text.indexOf(head) >= 0) return j;
    }
    var key = q.replace(/\s/g, "").slice(0, 6);
    if (key.length >= 3) {
      for (var k = 0; k < st.cues.length; k++) {
        if (st.cues[k].text.replace(/\s/g, "").indexOf(key) >= 0) return k;
      }
    }
    return -1;
  }

  function normalizeCandidate(raw, cueIdx) {
    var cat = String(raw.category || "").toLowerCase();
    if (!CATS[cat]) cat = "term";
    var sev = String(raw.severity || "").toLowerCase();
    if (["high", "medium", "low"].indexOf(sev) < 0) sev = "medium";
    var conf = String(raw.confidence || "").toLowerCase();
    var sug = String(raw.suggestion || "").trim();
    var quote = String(raw.quote || "").trim();
    if (!quote) return null;
    if (cueIdx < 0) cueIdx = locate(quote, 0, st.cues.length);
    if (cueIdx < 0) return null;
    var cue = st.cues[cueIdx];

    /* 数値・単位・否定は、確信度が低い場合は「不確実」 */
    var reliability = "B";
    if (!sug) reliability = "C";
    else if (sev === "high" && conf === "low") reliability = "C";
    else if (["number", "unit", "negation"].indexOf(cat) >= 0) reliability = "B";

    return {
      id: "c" + String(st.candidates.length + 1) + "_" + cueIdx,
      cue: cueIdx,
      start: cue.start,
      original: quote,
      suggestion: sug,
      edited: "",
      reason: String(raw.reason || "").trim(),
      category: cat,
      severity: sev,
      confidence: conf || "medium",
      reliability: reliability,
      status: "pending",
      basis: "字幕の文脈からの推定（音声未確認）"
    };
  }

  async function detect(opts) {
    opts = opts || {};
    if (!st.cues.length) throw new Error("先に字幕を読み込んでください。");
    if (!opts.key) throw new Error("API キーが未設定です。設定画面で Gemini のキーを入力してください。");

    st.candidates = [];
    st.detected = false;
    st.apiCalls = 0;
    st.note = "";

    var ranges = chunkRanges(st.cues).slice(0, MAX_CALLS);
    var all = [], errors = [];

    for (var r = 0; r < ranges.length; r++) {
      var chunk = linesFor(st.cues, ranges[r][0], ranges[r][1]);
      try {
        st.apiCalls++;
        var text = await BS.api.chat({
          key: opts.key, base: opts.base, model: opts.model, signal: opts.signal,
          messages: detectMessages(chunk, st.mode),
          json: true,
          temperature: 0.15
        });
        var list = pickList(text);
        list.forEach(function (raw) {
          var c = normalizeCandidate(raw, -1);
          if (c) all.push(c);
        });
      } catch (err) {
        errors.push(err);
        if (err && (err.kind === "rate" || err.kind === "key")) break;
      }
    }

    var seen = {};
    st.candidates = all.filter(function (c) {
      var k = c.cue + "|" + c.original;
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    }).map(function (c, i) { c.id = "c" + (i + 1); return c; });

    st.detected = true;
    st.gate = gate();

    if (!st.candidates.length && errors.length) {
      var e = errors[0];
      var msg = (e && e.title ? e.title + "：" : "") + (e && (e.message || e.hint) || "検出に失敗しました");
      var err = new Error(msg);
      err.kind = e && e.kind;
      err.detail = e && e.detail;
      throw err;
    }
    return st.candidates.length;
  }

  /* ---------- 適用 / 判定 ---------- */

  function setStatus(id, status, manualText) {
    var c = st.candidates.filter(function (x) { return x.id === id; })[0];
    if (!c) return null;
    if (status === "manual") {
      c.status = "manual";
      c.edited = String(manualText || "").trim();
      if (!c.edited) c.status = "pending";
    } else {
      c.status = status;
    }
    if (c.status === "accepted" || c.status === "manual") {
      c.reliability = st.audioChecked ? "A" : (c.suggestion ? "B" : "C");
      c.basis = st.audioChecked
        ? "ユーザーが音声を確認して採用"
        : "字幕の文脈からの推定（音声未確認）";
    }
    st.gate = gate();
    return c;
  }

  function setAudioChecked(v) {
    st.audioChecked = !!v;
    st.candidates.forEach(function (c) {
      if (c.status === "accepted" || c.status === "manual") {
        c.reliability = v ? "A" : (c.suggestion ? "B" : "C");
        c.basis = v ? "ユーザーが音声を確認して採用" : "字幕の文脈からの推定（音声未確認）";
      }
    });
    st.gate = gate();
  }

  function finalText(c) {
    if (c.status === "manual" && c.edited) return c.edited;
    if (c.status === "accepted" && c.suggestion) return c.suggestion;
    return c.original;
  }

  function correctedCueText(cueIdx) {
    var cue = st.cues[cueIdx];
    if (!cue) return "";
    var text = cue.text;
    st.candidates.filter(function (c) { return c.cue === cueIdx && (c.status === "accepted" || c.status === "manual"); })
      .forEach(function (c) {
        var repl = finalText(c);
        if (c.original && text.indexOf(c.original) >= 0) text = text.replace(c.original, repl);
        else if (repl) text = repl;
      });
    return text;
  }

  function correctedTranscript() {
    return st.cues.map(function (c) { return correctedCueText(c.i); }).join("\n");
  }

  function stats() {
    var s = { total: st.candidates.length, pending: 0, accepted: 0, rejected: 0, manual: 0, hold: 0, high: 0, uncertain: 0 };
    st.candidates.forEach(function (c) {
      s[c.status === "pending" ? "pending" : c.status] = (s[c.status === "pending" ? "pending" : c.status] || 0) + 1;
      if (c.severity === "high") s.high++;
      if (c.reliability === "C") s.uncertain++;
    });
    return s;
  }

  function unresolvedImportant() {
    var cats = ["number", "unit", "negation"];
    return st.candidates.filter(function (c) {
      return c.status === "pending" && cats.indexOf(c.category) >= 0 && c.severity !== "low";
    });
  }

  function gate() {
    if (!st.cues.length) return { state: "empty", reasons: ["字幕が読み込まれていません"] };
    var pending = st.candidates.filter(function (c) { return c.status === "pending"; });
    var important = unresolvedImportant();
    var unknown = st.candidates.filter(function (c) {
      return c.status === "hold" || (c.reliability === "C" && c.status !== "rejected");
    });
    var reasons = [];

    if (!st.topic && !(st.video && st.video.title)) {
      return { state: "blocked", reasons: ["動画の主題を判断できません。タイトルか討論テーマを入力してください。"] };
    }

    if (important.length) {
      reasons.push("数値・単位・否定表現に未確認の候補が " + important.length + " 件あります");
      if (st.mode === "standard") {
        reasons.push("標準モードのため、この部分は「不確実」と明示して討論します");
        return { state: "conditional", reasons: reasons };
      }
      reasons.push("確認モード / 高精度モードでは、この候補の確認が終わるまで討論を保留します");
      return { state: "need-review", reasons: reasons };
    }

    if (pending.length || unknown.length) {
      if (pending.length) reasons.push("未確認の候補が " + pending.length + " 件あります");
      if (unknown.length) reasons.push("判断できない箇所が " + unknown.length + " 件あります");
      reasons.push("不確実な情報として明示したうえで討論します");
      return { state: "conditional", reasons: reasons };
    }

    return { state: "ready", reasons: ["重大な不確実性はありません"] };
  }

  /* ---------- 討論資料 ---------- */

  function reliableLines() {
    var out = [];
    st.candidates.forEach(function (c) {
      if (c.reliability !== "A") return;
      out.push("・" + clock(c.start) + " 「" + finalText(c) + "」（" + (c.basis || "確認済み") + "）");
    });
    return out;
  }

  function acceptedLines() {
    var out = [];
    st.candidates.forEach(function (c) {
      if (c.status !== "accepted" && c.status !== "manual") return;
      if (c.reliability === "A") return;
      out.push("・" + clock(c.start) + " 「" + c.original + "」→「" + finalText(c) + "」（" + CATS[c.category] + " / 推定・音声未確認）");
    });
    return out;
  }

  function uncertainLines() {
    var out = [];
    st.candidates.forEach(function (c) {
      if (c.status === "pending" || c.status === "hold" || c.reliability === "C") {
        out.push("・" + clock(c.start) + " 「" + c.original + "」" +
          (c.suggestion ? "（候補：「" + c.suggestion + "」" : "（判断できません") +
          " / " + CATS[c.category] + " / " + (c.status === "hold" ? "保留" : "未確認") + "）");
      }
    });
    return out;
  }

  function materialText() {
    var v = st.video || {};
    var lines = [];
    lines.push("【動画基本情報】");
    lines.push("タイトル: " + (v.title || st.topic || "（不明）"));
    if (v.channel) lines.push("チャンネル: " + v.channel);
    if (v.url) lines.push("URL: " + v.url);
    if (v.publishedAt) lines.push("公開日: " + v.publishedAt);
    lines.push("字幕: " + (v.sourceType || (st.original ? "貼り付け / ファイル" : "未取得")) +
      (st.cues.length ? "（" + st.cues.length + " 区間・" + (v.language || "ja") + "）" : ""));
    lines.push("校正: " + (st.detected ? "Gemini による候補検出 " + st.candidates.length + " 件" : "未実施") +
      " / 音声照合: " + (st.audioChecked ? "実施（ユーザー確認）" : "未実施"));

    var rel = reliableLines(), acc = acceptedLines(), unc = uncertainLines();
    lines.push("\n【確認済み情報】");
    lines.push(rel.length ? rel.join("\n") : "（なし。音声照合・ユーザー確認が行われていません）");
    lines.push("\n【字幕に基づく情報（音声未確認）】");
    lines.push("・" + (st.normalized ? st.normalized.slice(0, 4000) : "（なし）"));
    lines.push("\n【推定情報（文脈からの修正候補）】");
    lines.push(acc.length ? acc.join("\n") : "（なし）");
    lines.push("\n【不確実な情報】");
    lines.push(unc.length ? unc.join("\n") : "（なし）");
    if (st.topic) lines.push("\n【討論テーマ】\n" + st.topic);
    return lines.join("\n");
  }

  function verification() {
    return {
      engine: "SVE",
      version: (window.BS && BS.version && BS.version.current) || "",
      videoId: st.video ? st.video.id : "",
      videoUrl: st.video ? st.video.url : "",
      title: st.video ? st.video.title : "",
      channel: st.video ? st.video.channel : "",
      subtitleSource: st.video ? (st.video.sourceType || "貼り付け / ファイル") : "貼り付け / ファイル",
      language: st.video ? (st.video.language || "ja") : "ja",
      candidateCount: st.candidates.length,
      accepted: st.candidates.filter(function (c) { return c.status === "accepted" || c.status === "manual"; }).length,
      rejected: st.candidates.filter(function (c) { return c.status === "rejected"; }).length,
      held: st.candidates.filter(function (c) { return c.status === "hold"; }).length,
      pending: st.candidates.filter(function (c) { return c.status === "pending"; }).length,
      audioChecked: st.audioChecked,
      userConfirmed: st.candidates.some(function (c) { return c.status === "accepted" || c.status === "manual" || c.status === "rejected"; }),
      mode: st.mode,
      gate: st.gate.state,
      gateReasons: st.gate.reasons,
      apiCalls: st.apiCalls,
      unverified: uncertainLines(),
      acceptedList: acceptedLines(),
      confirmedList: reliableLines(),
      checkedAt: new Date().toISOString()
    };
  }

  /* ---------- 保存 / 復元 ---------- */

  function save() {
    var v = st.video || {};
    var key = "sve." + (v.id || "paste");
    var payload = {
      version: 1,
      video: v,
      originalStored: st.original.slice(0, STORE_ORIGINAL_MAX),
      originalTruncated: st.original.length > STORE_ORIGINAL_MAX,
      normalized: st.normalized,
      cues: st.cues,
      fixes: st.fixes,
      candidates: st.candidates,
      mode: st.mode,
      audioChecked: st.audioChecked,
      topic: st.topic,
      gate: st.gate,
      savedAt: new Date().toISOString()
    };
    try { BS.store.writeJSON(key, payload); } catch (e) { return false; }
    var idx = BS.store.readJSON("sveindex", []) || [];
    var found = false;
    idx.forEach(function (r) { if (r.key === key) { found = true; r.savedAt = payload.savedAt; r.title = v.title || ""; r.candidates = st.candidates.length; } });
    if (!found) idx.unshift({ key: key, videoId: v.id || "", title: v.title || "", savedAt: payload.savedAt, candidates: st.candidates.length });
    BS.store.writeJSON("sveindex", idx.slice(0, 50));
    return true;
  }

  function load(key) {
    var p = BS.store.readJSON(key, null);
    if (!p) return false;
    st.video = p.video || null;
    st.original = p.originalStored || "";
    st.normalized = p.normalized || "";
    st.cues = p.cues || [];
    st.fixes = p.fixes || [];
    st.candidates = p.candidates || [];
    st.mode = p.mode || "standard";
    st.audioChecked = !!p.audioChecked;
    st.topic = p.topic || "";
    st.detected = st.candidates.length > 0;
    st.gate = gate();
    return true;
  }

  function reset() {
    st.video = null; st.original = ""; st.normalized = ""; st.cues = []; st.fixes = [];
    st.candidates = []; st.mode = "standard"; st.audioChecked = false; st.topic = "";
    st.detected = false; st.apiCalls = 0; st.gate = gate(); st.note = "";
  }

  function ready() { return st.cues.length > 0; }
  function hasMaterial() { return st.cues.length > 0 && !!st.topic; }

  /* ---------- sample（デモ / 画面確認用） ---------- */

  var SAMPLE_SRT = [
    "1", "00:00:03,000 --> 00:00:07,400", "今日はトマトの栽培駅の濃度管理についてお話しします。", "",
    "2", "00:00:07,400 --> 00:00:12,200", "培養液のECは1.8、pHは6.0を目安にしてください。", "",
    "3", "00:00:12,200 --> 00:00:16,800", "夜間の温度は18℃を下回らないように管理します。", "",
    "4", "00:00:16,800 --> 00:00:21,500", "この方法は小規模農家では出来ない場合があります。", "",
    "5", "00:00:21,500 --> 00:00:26,000", "収量は慣行栽培より2割ほど増加しました。", "",
    "6", "00:00:26,000 --> 00:00:31,000", "ただし導入には初期投資が必要で、補助金の活用が有効です。", "",
    "7", "00:00:31,000 --> 00:00:36,000", "次に、水管理システムの自動化について説明します。", "",
    "8", "00:00:36,000 --> 00:00:41,000", "これは中山間地のような狭い圃場では導入が難しいです。", "",
    "9", "00:00:41,000 --> 00:00:46,000", "最後に、病害虫の早期発見に画像診断が役立ちます。", ""
  ].join("\n");

  function sample() {
    reset();
    st.video = {
      id: "dQw4w9WgXcQ",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "スマート農業の現場から：施設トマトの環境制御",
      channel: "みどり農研チャンネル",
      publishedAt: "2026-11-18",
      duration: "12:40",
      language: "ja",
      sourceType: "自動生成字幕",
      fetched: true,
      note: ""
    };
    setOriginal(SAMPLE_SRT);
    st.topic = "スマート農業の導入は、小規模・中山間地の農家にも有効なのか";
    st.mode = "standard";
    st.detected = true;
    st.apiCalls = 1;
    st.candidates = [
      { id: "c1", cue: 0, start: 3, original: "栽培駅の濃度", suggestion: "栽培液の濃度", edited: "", reason: "「駅」は「液」の誤変換。文脈は培養液の話。", category: "term", severity: "high", confidence: "medium", reliability: "B", status: "pending", basis: "字幕の文脈からの推定（音声未確認）" },
      { id: "c2", cue: 1, start: 7.4, original: "ECは1.8", suggestion: "", edited: "", reason: "単位（EC）の値。音声での確認が必要。", category: "unit", severity: "high", confidence: "low", reliability: "C", status: "pending", basis: "字幕の文脈からの推定（音声未確認）" },
      { id: "c3", cue: 3, start: 16.8, original: "出来ない", suggestion: "できない", edited: "", reason: "表記のゆれ。意味は変わらない。", category: "mechanical", severity: "low", confidence: "high", reliability: "B", status: "accepted", basis: "字幕の文脈からの推定（音声未確認）" },
      { id: "c4", cue: 4, start: 21.5, original: "2割ほど増加", suggestion: "", edited: "", reason: "数値の裏付けがない。動画内の条件を確認する必要がある。", category: "number", severity: "medium", confidence: "low", reliability: "C", status: "pending", basis: "字幕の文脈からの推定（音声未確認）" },
      { id: "c5", cue: 6, start: 31, original: "水管理システム", suggestion: "水管理システム", edited: "", reason: "専門用語として妥当。修正不要と判断。", category: "term", severity: "low", confidence: "high", reliability: "B", status: "rejected", basis: "字幕の文脈からの推定（音声未確認）" }
    ];
    st.gate = gate();
    return st;
  }

  return {
    state: st,
    CATS: CATS,
    parseVideoId: parseVideoId,
    watchUrl: watchUrl,
    stampUrl: stampUrl,
    clock: clock,
    fetchVideo: fetchVideo,
    tryCaptions: tryCaptions,
    parseAuto: parseAuto,
    setOriginal: setOriginal,
    detect: detect,
    setStatus: setStatus,
    setAudioChecked: setAudioChecked,
    correctedCueText: correctedCueText,
    correctedTranscript: correctedTranscript,
    stats: stats,
    gate: gate,
    unresolvedImportant: unresolvedImportant,
    materialText: materialText,
    verification: verification,
    save: save,
    load: load,
    reset: reset,
    ready: ready,
    hasMaterial: hasMaterial,
    sample: sample,
    SAMPLE_SRT: SAMPLE_SRT
  };
})();
