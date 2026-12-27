import { getDb, nowIso } from "./db.js";
import { getMatch, inningsState } from "./score.js";
import { scorePrediction } from "./cricket.js";

const BUCKETS = new Set(["0-5", "6-10", "11+"]);

export function overHasStarted(match, innings, overNo) {
  const { balls, state } = inningsState(match, innings);
  if (innings < match.innings) return true;
  if (innings > match.innings) return false;
  if (state.inningsDone) return true;
  if (overNo < state.currentOver) return true;
  if (overNo > state.currentOver) return false;
  return balls.some((b) => b.over_no === overNo);
}

export function placePrediction(user, matchId, { innings, over, bucket }) {
  const match = getMatch(matchId);
  if (!match) {
    const err = new Error("Match not found.");
    err.status = 404;
    throw err;
  }
  const inn = Number(innings);
  const ov = Number(over);
  if (![1, 2].includes(inn) || !Number.isInteger(ov) || ov < 1 || ov > 20) {
    const err = new Error("Pick a real innings and over.");
    err.status = 400;
    throw err;
  }
  if (!BUCKETS.has(bucket)) {
    const err = new Error("Bucket must be 0-5, 6-10 or 11+.");
    err.status = 400;
    throw err;
  }
  if (match.status === "complete") {
    const err = new Error("This match is over.");
    err.status = 409;
    throw err;
  }
  if (overHasStarted(match, inn, ov)) {
    const err = new Error("That over has started. Predictions are locked.");
    err.status = 409;
    throw err;
  }

  const db = getDb();
  try {
    db.prepare(
      `INSERT INTO predictions (user_id, match_id, cycle, innings, over_no, bucket, points, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(user.id, matchId, match.cycle, inn, ov, bucket, nowIso());
  } catch (e) {
    if (String(e.message).includes("UNIQUE")) {
      const err = new Error("You already predicted this over.");
      err.status = 409;
      throw err;
    }
    throw e;
  }

  return {
    matchId,
    innings: inn,
    over: ov,
    bucket,
    locked: false,
  };
}

export function settleOver(matchId, cycle, innings, overNo) {
  const db = getDb();
  const balls = db
    .prepare(
      "SELECT * FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_no = ?"
    )
    .all(matchId, cycle, innings, overNo);
  const runs = balls.reduce((sum, b) => sum + b.total_runs, 0);
  const rows = db
    .prepare(
      "SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_no = ? AND points IS NULL"
    )
    .all(matchId, cycle, innings, overNo);

  const update = db.prepare("UPDATE predictions SET points = ? WHERE id = ?");
  for (const row of rows) {
    update.run(scorePrediction(row.bucket, runs), row.id);
  }
  return { runs, settled: rows.length };
}

export function leaderboard(matchId) {
  const match = getMatch(matchId);
  if (!match) return null;
  const rows = getDb()
    .prepare(
      `SELECT u.id, u.name, COALESCE(SUM(p.points), 0) AS points,
              COUNT(p.id) AS predictions,
              SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END) AS hits
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = ? AND p.cycle = ?
       GROUP BY u.id
       ORDER BY points DESC, hits DESC, u.name ASC`
    )
    .all(matchId, match.cycle);

  return {
    matchId,
    cycle: match.cycle,
    leaders: rows.map((row, i) => ({
      rank: i + 1,
      userId: row.id,
      name: row.name,
      points: row.points,
      predictions: row.predictions,
      hits: row.hits,
    })),
  };
}

export function myPredictions(userId, matchId) {
  const match = getMatch(matchId);
  if (!match) return [];
  return getDb()
    .prepare(
      `SELECT innings, over_no AS over, bucket, points
       FROM predictions
       WHERE user_id = ? AND match_id = ? AND cycle = ?
       ORDER BY innings, over_no`
    )
    .all(userId, matchId, match.cycle);
}
