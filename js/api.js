/* =========================================================
   api.js — LLM client (browser)
   default: Google Gemini API free tier
   optional: OpenAI Chat Completions (kept for existing users)
   ========================================================= */
window.BS = window.BS || {};

BS.api = (function () {
  var GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

  function providerFor(model, provider) {
    if (provider) return provider;
    return /^gemini/i.test(String(model || "")) ? "gemini" : "openai";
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

  function friendlyError(status, body, provider) {
    var name = provider === "gemini" ? "Gemini" : "OpenAI";
    var msg = errorDetail(body);

    if (status === 400 && /API key|API_KEY|key not valid/i.test(msg)) {
      return name + " の API キーが正しくありません。設定を確認してください。";
    }
    if (status === 401) return name + " の API キーが拒否されました。キーの値と有効期限を確認してください。";
    if (status === 403) return name + " の API キーにこのモデルの利用権限がありません。";
    if (status === 404) return "モデルが見つかりません（" + (msg || "model not found") + "）。モデル名を確認してください。";
    if (status === 429) return name + " の無料枠またはレート上限に達しました。少し待つか、別のモデルをお試しください。";
    if (status >= 500) return name + " 側でエラーが発生しました。時間をおいて再実行してください。";
    return name + " エラー（" + status + "）" + (msg ? "：" + msg : "");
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
      throw new Error("OpenAI API へ接続できませんでした（ネットワークまたは CORS）。");
    }

    if (!res.ok) {
      var text = await res.text().catch(function () { return ""; });
      if (o.json && res.status === 400 && /response_format|json/i.test(text)) {
        return openai(Object.assign({}, o, { json: false }));
      }
      throw new Error(friendlyError(res.status, text, "openai"));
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
    var model = String(o.model || "gemini-2.5-flash").replace(/^models\//, "");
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
      throw new Error("Gemini API へ接続できませんでした（ネットワークまたは CORS）。");
    }

    if (!res.ok) {
      var text = await res.text().catch(function () { return ""; });
      throw new Error(friendlyError(res.status, text, "gemini"));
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

  /* ---------------- entry ---------------- */

  async function chat(o) {
    var provider = providerFor(o.model, o.provider);
    return provider === "gemini" ? gemini(o) : openai(o);
  }

  function parseJSON(text) {
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) {}
    var m = String(text).match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }

  return { chat: chat, parseJSON: parseJSON, providerFor: providerFor, GEMINI_BASE: GEMINI_BASE };
})();
