import { config } from "./config.js";

function providerReady() {
  return config.aiProvider !== "none" && Boolean(config.aiApiKey);
}

export function aiEnabled() {
  return providerReady();
}

async function withTimeout(promise, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await promise(ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function completeAi({ system, user, maxTokens = 120, timeoutMs = 4000 }) {
  if (!providerReady()) return null;
  try {
    if (config.aiProvider === "groq") {
      return await withTimeout(
        (signal) =>
          openaiCompat({
            url: "https://api.groq.com/openai/v1/chat/completions",
            model: config.aiModel || "llama-3.1-8b-instant",
            system,
            user,
            maxTokens,
            signal,
          }),
        timeoutMs
      );
    }
    if (config.aiProvider === "openrouter") {
      return await withTimeout(
        (signal) =>
          openaiCompat({
            url: "https://openrouter.ai/api/v1/chat/completions",
            model: config.aiModel || "openai/gpt-4o-mini",
            system,
            user,
            maxTokens,
            signal,
          }),
        timeoutMs
      );
    }
    if (config.aiProvider === "gemini") {
      return await withTimeout((signal) => gemini({ system, user, maxTokens, signal }), timeoutMs);
    }
  } catch (err) {
    console.warn("AI call failed:", err.message);
    return null;
  }
  return null;
}

async function openaiCompat({ url, model, system, user, maxTokens, signal }) {
  const res = await fetch(url, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${config.aiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || null;
}

async function gemini({ system, user, maxTokens, signal }) {
  const model = config.aiModel || "gemini-2.0-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.aiApiKey}`;
  const res = await fetch(url, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
    }),
  });
  if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

export function numbersIn(text) {
  return [...String(text).matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
}

export function answerUsesOnlyKnownNumbers(answer, facts) {
  const allowed = new Set(numbersIn(JSON.stringify(facts)));
  // Overs like 12.3 appear in facts. Also allow small cricket words that contain no extra stats.
  for (const n of numbersIn(answer)) {
    if (!allowed.has(n)) return false;
  }
  return true;
}
