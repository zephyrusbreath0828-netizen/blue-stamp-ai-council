/* gemini.mjs — Gemini API（無料枠）クライアント。依存なし */

const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.5-pro"];
export const DEFAULT_MODEL = "gemini-3.5-flash-lite";

/* 2.x 系は新規ユーザーに提供終了しているため現行モデルへ寄せる */
export function normalizeModel(m) {
  const v = String(m || "").replace(/^models\//, "").trim();
  if (!v || /^gemini-(1|2)(\.|-|$)/i.test(v) || /^gemini-(flash|flash-lite|pro)$/i.test(v)) return DEFAULT_MODEL;
  return v;
}

export function hasKey() {
  return !!process.env.GEMINI_API_KEY;
}

export async function generate({ system, prompt, json = false, temperature = 0.7, model, maxOutputTokens = 4096 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY が未設定です");
  const m = normalizeModel(model || process.env.GEMINI_MODEL || DEFAULT_MODEL);
  const url = `${BASE}/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(key)}`;
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature, maxOutputTokens }
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (json) body.generationConfig.responseMimeType = "application/json";

  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000)
      });
      if (res.ok) {
        const data = await res.json();
        const cand = data.candidates?.[0];
        if (cand?.finishReason && ["SAFETY", "PROHIBITED_CONTENT"].includes(cand.finishReason)) {
          throw new Error("安全性フィルタで停止しました");
        }
        return (cand?.content?.parts || []).map((p) => p.text || "").join("");
      }
      const text = await res.text().catch(() => "");
      const retryable = res.status === 429 || res.status >= 500;
      const kind = res.status === 429 ? "レート制限" : (res.status === 404 || /no longer available/i.test(text)) ? "モデル名エラー" : "APIエラー";
      lastErr = new Error(`Gemini ${kind}（HTTP ${res.status}）: ${text.slice(0, 300)}`);
      lastErr.kind = kind;
      if (!retryable) throw lastErr;
    } catch (err) {
      lastErr = err;
      if (/安全性/.test(err.message)) throw err;
    }
    await new Promise((r) => setTimeout(r, attempt * 4000));
  }
  throw lastErr;
}

export function parseJSON(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch {}
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}
