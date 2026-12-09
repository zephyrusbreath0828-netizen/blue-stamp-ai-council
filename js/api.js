/* =========================================================
   api.js — LLM client (browser)
   default: Google Gemini API free tier
   optional: OpenAI Chat Completions (kept for existing users)
   ========================================================= */
window.BS = window.BS || {};

BS.api = (function () {
  var GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

  /* v2.1.1: Gemini 2.x 系は新規ユーザーに提供終了。3.5 系のみを既定にする。 */
  var GEMINI_MODELS = [
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "推奨・無料枠で最も安定" },
    { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", note: "品質と速度のバランス" },
    { id: "gemini-3.5-pro", label: "Gemini 3.5 Pro", note: "高品質・無料枠の上限は低め" }
  ];
  var OPENAI_MODELS = [
    { id: "gpt-4.1-mini", label: "GPT-4.1 mini", note: "任意・有料" },
    { id: "gpt-4.1", label: "GPT-4.1", note: "任意・有料" }
  ];
  var DEFAULT_MODEL = "gemini-3.5-flash-lite";

  function normalizeModel(m) {
    var v = String(m == null ? "" : m).replace(/^models\//, "").trim();
    if (!v) return DEFAULT_MODEL;
    /* 提供終了した 1.x / 2.x、および旧 aliases を現行モデルへ寄せる */
    if (/^gemini-(1|2)(\.|-|$)/i.test(v) || /^gemini-pro$/i.test(v) || /^gemini-(flash|flash-lite)$/i.test(v)) {
      return DEFAULT_MODEL;
    }
    return v;
  }

  function modelsFor(provider) {
    return provider === "openai" ? OPENAI_MODELS : GEMINI_MODELS;
  }

  function providerFor(model, provider) {
    if (provider) return provider;
    var m = String(model || "");
    if (/^gemini/i.test(m)) return "gemini";
    /* 既知の OpenAI 系だけ OpenAI へ。未知の名前は既定（Gemini）に倒す */
    if (/^(gpt|chatgpt|o1|o3|o4)/i.test(m)) return "openai";
    return "gemini";
  }

  function endpoint(base) {
    return String(base || "https://api.openai.com/v1").replace(/\/+$/, "") + "/chat/completions";
  }

  function errorDetail(body) {
    try {
      var j = JSON.parse(body);
      return (j.error && (j.error.message || j.error.status)) || "";
    } catch (e) {
      return String(body || "").slice(0, 200);
    }
  }

  /* 失敗を 4 分類（key / model / rate / network）＋補助に振り分ける */
  function classify(status, body, provider) {
    var name = provider === "gemini" ? "Gemini" : "OpenAI";
    var msg = errorDetail(body);
    var raw = String(body || "");
    var low = raw.toLowerCase();
    var keyish = /api[_\s-]?key|api_key_invalid|api key not valid|unauthenticated|invalid.*credential|invalid.*token/.test(low);
    var modelish = /no longer available|not found|not supported|does not exist|unknown model|invalid model|model.*deprecated|unsupported model/.test(low);

    if (status === 400 && /invalid_argument/.test(low) && /model/.test(low)) modelish = true;

    if ((status === 400 || status === 401 || status === 403) && keyish) {
      return {
        kind: "key", title: "APIキーエラー", status: status,
        message: name + " の API キーが正しくありません（" + (msg || "HTTP " + status) + "）。",
        hint: provider === "gemini"
          ? "Google AI Studio（aistudio.google.com/apikey）でキーを再発行し、余計な空白や改行が入っていないか確認してください。"
          : "OpenAI のダッシュボードでキーを再発行してください。",
        detail: msg
      };
    }
    if (status === 403) {
      return {
        kind: "key", title: "APIキーの権限エラー", status: status,
        message: name + " のキーでこのAPIを利用できません（" + (msg || "403") + "）。",
        hint: "プロジェクトで Generative Language API が有効か、キーの制限（リファラー/IP）を確認してください。",
        detail: msg
      };
    }
    if (status === 404 || modelish) {
      return {
        kind: "model", title: "モデル名エラー", status: status,
        message: "このモデルは利用できません（" + (msg || "model not found") + "）。",
        hint: "設定のモデルを gemini-3.5-flash-lite に変更してください。2.x 系は新規ユーザーに提供終了しています。",
        detail: msg
      };
    }
    if (status === 429 || /resource_exhausted|rate limit|quota/.test(low)) {
      return {
        kind: "rate", title: "レート制限", status: status,
        message: name + " の無料枠またはレート上限に達しました（" + (msg || "429") + "）。",
        hint: "1分ほど待って再実行するか、gemini-3.5-flash-lite に切り替えるか、回数を減らしてください。",
        detail: msg
      };
    }
    if (status >= 500) {
      return {
        kind: "server", title: name + " 側の障害", status: status,
        message: name + " 側でエラーが発生しました（HTTP " + status + "）。",
        hint: "時間をおいて再実行してください。",
        detail: msg
      };
    }
    return {
      kind: "other", title: "接続エラー", status: status,
      message: name + " エラー（" + status + "）" + (msg ? "：" + msg : ""),
      hint: "設定の API キー・モデル・Base URL を確認してください。",
      detail: msg
    };
  }

  function friendlyError(status, body, provider) {
    return classify(status, body, provider).message;
  }

  function apiError(status, body, provider) {
    var info = classify(status, body, provider);
    var err = new Error(info.message);
    err.kind = info.kind;
    err.title = info.title;
    err.hint = info.hint;
    err.detail = info.detail;
    err.status = status;
    return err;
  }

  function networkError(provider) {
    var name = provider === "gemini" ? "Gemini" : "OpenAI";
    var err = new Error(name + " API へ接続できませんでした（ネットワークまたは CORS）。");
    err.kind = "network";
    err.title = "ネットワークエラー";
    err.hint = "オンラインか、社内プロキシ・広告ブロッカーが generativelanguage.googleapis.com を遮断していないか確認してください（このアプリはブラウザから直接呼び出します）。";
    return err;
  }

  /* ---------------- OpenAI ---------------- */

  async function openai(o) {
    if (!o.key) throw new Error("API キーが未設定です。右上の設定から入力してください。");

    var body = {
      model: o.model,
      messages: o.messages,
      temperature: typeof o.temperature === "number" ? o.temperature : 0.8
    };
    if (o.json) body.response_format = { type: "json_object" };
    if (o.maxTokens) body.max_tokens = o.maxTokens;
    if (o.onDelta) body.stream = true;

    var res;
    try {
      res = await fetch(endpoint(o.base), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + o.key },
        body: JSON.stringify(body),
        signal: o.signal
      });
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      throw networkError("openai");
    }

    if (!res.ok) {
      var text = await res.text().catch(function () { return ""; });
      if (o.json && res.status === 400 && /response_format|json/i.test(text)) {
        return openai(Object.assign({}, o, { json: false }));
      }
      throw apiError(res.status, text, "openai");
    }

    if (!o.onDelta) {
      var data = await res.json();
      return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
    }

    var reader = res.body.getReader();
    var decoder = new TextDecoder("utf-8");
    var buffer = "";
    var out = "";

    while (true) {
      var chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      var lines = buffer.split("\n");
      buffer = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf("data:") !== 0) continue;
        var payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          var evt = JSON.parse(payload);
          var delta = evt.choices && evt.choices[0] && evt.choices[0].delta;
          var piece = delta && delta.content;
          if (piece) { out += piece; o.onDelta(piece, out); }
        } catch (e) { /* 不完全なフレームは無視 */ }
      }
    }
    return out;
  }

  /* ---------------- Gemini ---------------- */

  function geminiBody(o) {
    var system = "";
    var contents = [];
    (o.messages || []).forEach(function (m) {
      if (m.role === "system") {
        system += (system ? "\n\n" : "") + m.content;
        return;
      }
      contents.push({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: String(m.content || "") }]
      });
    });
    if (!contents.length) contents.push({ role: "user", parts: [{ text: " " }] });

    var body = {
      contents: contents,
      generationConfig: {
        temperature: typeof o.temperature === "number" ? o.temperature : 0.8
      }
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (o.json) body.generationConfig.responseMimeType = "application/json";
    if (o.maxTokens) body.generationConfig.maxOutputTokens = o.maxTokens;
    return body;
  }

  function geminiText(data) {
    var cand = data && data.candidates && data.candidates[0];
    var parts = (cand && cand.content && cand.content.parts) || [];
    return parts.map(function (p) { return p.text || ""; }).join("");
  }

  async function gemini(o) {
    if (!o.key) throw new Error("Gemini API キーが未設定です。右上の設定から入力してください。");

    var base = String(o.base || GEMINI_BASE).replace(/\/+$/, "");
    var model = normalizeModel(o.model || DEFAULT_MODEL);
    var stream = !!o.onDelta;
    var url = base + "/models/" + encodeURIComponent(model) + ":" +
      (stream ? "streamGenerateContent?alt=sse&" : "generateContent?") +
      "key=" + encodeURIComponent(o.key);

    var res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(geminiBody(o)),
        signal: o.signal
      });
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      throw networkError("gemini");
    }

    if (!res.ok) {
      var text = await res.text().catch(function () { return ""; });
      throw apiError(res.status, text, "gemini");
    }

    if (!stream) {
      var data = await res.json();
      var finish = data && data.candidates && data.candidates[0] && data.candidates[0].finishReason;
      if (finish === "SAFETY" || finish === "PROHIBITED_CONTENT") {
        throw new Error("安全性フィルタにより応答が停止されました。表現を調整してお試しください。");
      }
      return geminiText(data);
    }

    var reader = res.body.getReader();
    var decoder = new TextDecoder("utf-8");
    var buffer = "";
    var out = "";

    while (true) {
      var chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      var lines = buffer.split("\n");
      buffer = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf("data:") !== 0) continue;
        try {
          var evt = JSON.parse(line.slice(5).trim());
          var piece = geminiText(evt);
          if (piece) { out += piece; o.onDelta(piece, out); }
        } catch (e) { /* 不完全なフレームは無視 */ }
      }
    }
    return out;
  }

  /* ---------------- connection test ---------------- */

  async function testConnection(o) {
    o = o || {};
    var provider = providerFor(o.model, o.provider);
    var key = String(o.key || "").trim();
    var fetchedAt = Date.now();

    if (!key) {
      return { ok: false, kind: "key", title: "APIキーエラー", provider: provider,
        message: "API キーが入力されていません。", hint: "設定の API キー欄に入力してから接続テストを実行してください。", latencyMs: 0 };
    }

    if (provider === "gemini") {
      var model = normalizeModel(o.model || DEFAULT_MODEL);
      var base = String(o.base || GEMINI_BASE).replace(/\/+$/, "");
      var url = base + "/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);
      try {
        var res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "ping" }] }],
            generationConfig: { temperature: 0, maxOutputTokens: 128 }
          })
        });
        var latency = Date.now() - fetchedAt;
        if (!res.ok) {
          var body = await res.text().catch(function () { return ""; });
          var info = classify(res.status, body, "gemini");
          return Object.assign({ ok: false, provider: provider, model: model, latencyMs: latency, url: base }, info);
        }
        var data = await res.json().catch(function () { return null; });
        var text = geminiText(data) || "";
        return { ok: true, kind: "ok", title: "接続OK", provider: provider, model: model,
          latencyMs: latency, url: base, sample: text.slice(0, 40),
          message: "Gemini に接続できました。このモデルで討論を実行できます。" };
      } catch (err) {
        if (err && err.name === "AbortError") throw err;
        var ne = networkError("gemini");
        return { ok: false, kind: "network", title: ne.title, provider: provider, model: model,
          message: ne.message, hint: ne.hint, latencyMs: Date.now() - fetchedAt, url: base };
      }
    }

    /* OpenAI（任意） */
    var om = normalizeModel(o.model || "gpt-4.1-mini");
    try {
      var ores = await fetch(endpoint(o.base), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
        body: JSON.stringify({ model: om, messages: [{ role: "user", content: "ping" }], max_tokens: 8 })
      });
      var olat = Date.now() - fetchedAt;
      if (!ores.ok) {
        var obody = await ores.text().catch(function () { return ""; });
        var oinfo = classify(ores.status, obody, "openai");
        return Object.assign({ ok: false, provider: "openai", model: om, latencyMs: olat, url: o.base || "" }, oinfo);
      }
      return { ok: true, kind: "ok", title: "接続OK", provider: "openai", model: om, latencyMs: olat,
        url: o.base || "", message: "OpenAI に接続できました。" };
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      var one = networkError("openai");
      return { ok: false, kind: "network", title: one.title, provider: "openai", model: om,
        message: one.message, hint: one.hint, latencyMs: Date.now() - fetchedAt };
    }
  }

  /* ---------------- entry ---------------- */

  async function chat(o) {
    var provider = providerFor(o.model, o.provider);
    var opts = Object.assign({}, o, { model: normalizeModel(o.model || DEFAULT_MODEL) });
    return provider === "gemini" ? gemini(opts) : openai(opts);
  }

  function parseJSON(text) {
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) {}
    var m = String(text).match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }

  return {
    chat: chat,
    parseJSON: parseJSON,
    providerFor: providerFor,
    testConnection: testConnection,
    classify: classify,
    normalizeModel: normalizeModel,
    modelsFor: modelsFor,
    GEMINI_MODELS: GEMINI_MODELS,
    OPENAI_MODELS: OPENAI_MODELS,
    DEFAULT_MODEL: DEFAULT_MODEL,
    GEMINI_BASE: GEMINI_BASE
  };
})();
