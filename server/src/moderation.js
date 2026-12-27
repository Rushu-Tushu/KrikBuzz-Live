import { completeAi } from "./ai.js";

const BLOCK = [
  /\b(kill yourself|kys)\b/i,
  /\b(rape|rapist)\b/i,
  /\b(nigg(?:a|er)|faggot|chink)\b/i,
  /\b(terrorist scum)\b/i,
  /\b(i will kill|gonna kill you)\b/i,
];

export function localModerate(text) {
  for (const re of BLOCK) {
    if (re.test(text)) {
      return { allowed: false, reason: "That message breaks the chat rules." };
    }
  }
  return { allowed: true };
}

export async function moderateText(text) {
  const local = localModerate(text);
  if (!local.allowed) return local;

  const ai = await completeAi({
    system:
      "You moderate cricket fan chat. Reply with JSON only: {\"allowed\":true} or {\"allowed\":false,\"reason\":\"short reason\"}. Block abuse, hate, threats, sexual content, and targeted harassment. Allow banter, team bias, and criticism of play.",
    user: text,
    maxTokens: 60,
    timeoutMs: 2500,
  });

  if (!ai) return local;
  try {
    const parsed = JSON.parse(ai.replace(/```json|```/g, "").trim());
    if (parsed && parsed.allowed === false) {
      return { allowed: false, reason: parsed.reason || "That message was blocked." };
    }
  } catch {
    return local;
  }
  return { allowed: true };
}
