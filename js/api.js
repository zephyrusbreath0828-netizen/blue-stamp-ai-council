/* =========================================================
   api.js — OpenAI Chat Completions client (browser)
   ========================================================= */
window.BS = window.BS || {};

BS.api = (function () {
  function endpoint(base) {
    return String(base || "https://api.openai.com/v1").replace(/\/+$/, "") + "/chat/completions";
  }

  function friendlyError(status, body) {
    var msg = "";
    try {
      var j = JSON.parse(body);
      msg = (j.error && (j.error.message || j.error.code)) || "";
    } catch (e) { msg = String(body || "").slice(0, 200); }

    if (status === 401) return "API キーが拒否されました。キーの値とご利用枠を確認してください。";
    if (status === 403) return "この API キーではリクエストが許可されていません（モデル権限をご確認ください）。";
    if (status === 404) return "モデルまたはエンドポイントが見つかりません。モデル名を確認してください。";
    if (status === 429) return "レート上限または残高不足です。少し待つか、ご利用枠を確認してください。";
    if (status >= 500) return "OpenAI 側でエラーが発生しました。時間をおいて再実行してください。";
    return "API エラー（" + status + "）" + (msg ? "：" + msg : "");
  }

  /**
   * @param {object} o { key, base, model, messages, json, temperature, onDelta, signal }
   * @returns {Promise<string>}
   */
  async function chat(o) {
    if (!o.key) throw new Error("OpenAI API キーが未設定です。右上の設定から入力してください。");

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
        return chat(Object.assign({}, o, { json: false }));
      }
      throw new Error(friendlyError(res.status, text));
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

  function parseJSON(text) {
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) {}
    var m = String(text).match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }

  return { chat: chat, parseJSON: parseJSON };
})();
