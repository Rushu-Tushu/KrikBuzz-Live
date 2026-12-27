import { getDb, nowIso } from "./db.js";
import { moderateText } from "./moderation.js";

const WINDOW_MS = 10_000;
const MAX_IN_WINDOW = 5;
const hits = new Map();

export function checkRateLimit(userId) {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= MAX_IN_WINDOW) {
    hits.set(userId, list);
    const err = new Error("Slow down. Five messages in ten seconds is the limit.");
    err.status = 429;
    throw err;
  }
  list.push(now);
  hits.set(userId, list);
}

export function resetRateLimits() {
  hits.clear();
}

export async function postChat(user, matchId, text) {
  const clean = String(text || "").trim();
  if (!clean) {
    const err = new Error("Type a message first.");
    err.status = 400;
    throw err;
  }
  if (clean.length > 280) {
    const err = new Error("Keep it under 280 characters.");
    err.status = 400;
    throw err;
  }

  checkRateLimit(user.id);

  const verdict = await moderateText(clean);
  if (!verdict.allowed) {
    const err = new Error(verdict.reason || "That message was blocked.");
    err.status = 422;
    throw err;
  }

  const db = getDb();
  const result = db
    .prepare(
      "INSERT INTO chat_messages (match_id, user_id, name, text, created_at) VALUES (?, ?, ?, ?, ?)"
    )
    .run(matchId, user.id, user.name, clean, nowIso());

  return {
    type: "chat",
    id: Number(result.lastInsertRowid),
    matchId,
    userId: user.id,
    name: user.name,
    text: clean,
    createdAt: nowIso(),
  };
}

export function recentChat(matchId, limit = 50) {
  return getDb()
    .prepare(
      `SELECT id, match_id AS matchId, user_id AS userId, name, text, created_at AS createdAt
       FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(matchId, limit)
    .reverse()
    .map((row) => ({ type: "chat", ...row }));
}
