import { config } from "./config.js";
import { getDb, nowIso } from "./db.js";
import {
  applyBall,
  emptyInningsState,
  makeDelivery,
} from "./cricket.js";
import { queueCommentary, writeInningsSummary } from "./commentary.js";
import { fanout } from "./hub.js";
import { settleOver } from "./predictions.js";
import {
  buildScorecard,
  getMatch,
  inningsState,
  lastSeq,
  serializeBall,
} from "./score.js";

let timer = null;
let running = false;
let liveState = null;

export function ensureDemoMatch() {
  const db = getDb();
  const existing = getMatch("demo");
  if (existing) return existing;
  db.prepare(
    `INSERT INTO matches (id, title, venue, team_home, team_away, status, cycle, innings, batting, bowling, target, result, updated_at)
     VALUES ('demo', 'India vs Australia, 3rd T20I', 'Wankhede Stadium, Mumbai', 'India', 'Australia', 'live', 1, 1, 'India', 'Australia', NULL, NULL, ?)`
  ).run(nowIso());
  return getMatch("demo");
}

function loadLiveState(match) {
  const { state } = inningsState(match, match.innings);
  liveState = state;
  return state;
}

export function startSimulator() {
  if (running) return;
  running = true;
  const match = ensureDemoMatch();
  loadLiveState(match);
  tick();
}

export function stopSimulator() {
  running = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

function tick() {
  if (!running) return;
  try {
    bowlNext("demo");
  } catch (err) {
    console.error("Simulator error:", err);
  }
  timer = setTimeout(tick, config.ballIntervalMs);
}

export function bowlNext(matchId, forced = null) {
  const db = getDb();
  let match = getMatch(matchId);
  if (!match) {
    const err = new Error("Match not found.");
    err.status = 404;
    throw err;
  }

  if (match.status === "complete") {
    resetDemo(match);
    match = getMatch(matchId);
  }

  if (!liveState || matchId !== "demo") {
    loadLiveState(match);
  }

  const seq = lastSeq(matchId) + 1;
  const ball = forced
    ? { ...makeDelivery(liveState, seq, match.cycle, match.innings), ...forced, seq }
    : makeDelivery(liveState, seq, match.cycle, match.innings);

  ball.match_id = matchId;
  ball.created_at = nowIso();
  ball.commentary = null;

  db.prepare(
    `INSERT INTO balls (
      match_id, seq, cycle, innings, over_no, ball_in_over, delivery_in_over,
      batter, non_striker, bowler, runs_bat, extras, extra_type, total_runs,
      wicket, wicket_type, dismissed, legal, commentary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    matchId,
    ball.seq,
    ball.cycle,
    ball.innings,
    ball.over_no,
    ball.ball_in_over,
    ball.delivery_in_over,
    ball.batter,
    ball.non_striker,
    ball.bowler,
    ball.runs_bat,
    ball.extras,
    ball.extra_type,
    ball.total_runs,
    ball.wicket,
    ball.wicket_type,
    ball.dismissed,
    ball.legal,
    null,
    ball.created_at
  );

  liveState = applyBall(liveState, ball);

  const payload = serializeBall(ball);
  fanout(matchId, payload);
  fanout(matchId, { type: "score", score: buildScorecard(matchId) });
  queueCommentary(matchId, ball);

  if (liveState.overDone || liveState.inningsDone) {
    const overNo = liveState.overDone ? liveState.currentOver - 1 : ball.over_no;
    settleOver(matchId, match.cycle, match.innings, overNo);
    fanout(matchId, { type: "leaderboard" });
  }

  if (liveState.inningsDone) {
    finishInnings(match);
  } else {
    db.prepare("UPDATE matches SET updated_at = ? WHERE id = ?").run(nowIso(), matchId);
  }

  return serializeBall({ ...ball, match_id: matchId });
}

function finishInnings(match) {
  const db = getDb();
  const card = buildScorecard(match.id);
  const inningsCard = card.inningsCards[match.innings];

  writeInningsSummary(match.id, match.cycle, match.innings, inningsCard).catch((err) => {
    console.warn("Innings summary failed:", err.message);
  });

  if (match.innings === 1) {
    const target = liveState.runs + 1;
    db.prepare(
      `UPDATE matches SET innings = 2, batting = ?, bowling = ?, target = ?, updated_at = ? WHERE id = ?`
    ).run(match.bowling, match.batting, target, nowIso(), match.id);
    liveState = emptyInningsState(match.bowling, match.batting);
    fanout(match.id, {
      type: "innings_break",
      target,
      score: buildScorecard(match.id),
    });
    return;
  }

  const first = card.inningsCards[1].runs;
  const second = liveState.runs;
  let result;
  if (second >= first + 1) {
    result = `${match.batting} won by ${10 - liveState.wickets} wickets.`;
  } else if (second === first) {
    result = "Match tied.";
  } else {
    result = `${match.bowling} won by ${first - second} runs.`;
  }

  db.prepare(
    `UPDATE matches SET status = 'complete', result = ?, updated_at = ? WHERE id = ?`
  ).run(result, nowIso(), match.id);

  fanout(match.id, { type: "match_end", result, score: buildScorecard(match.id) });

  setTimeout(() => {
    const fresh = getMatch(match.id);
    if (fresh?.status === "complete") resetDemo(fresh);
  }, 8000);
}

function resetDemo(match) {
  const db = getDb();
  const nextCycle = match.cycle + 1;
  db.prepare(
    `UPDATE matches SET status = 'live', cycle = ?, innings = 1, batting = team_home, bowling = team_away,
     target = NULL, result = NULL, updated_at = ? WHERE id = ?`
  ).run(nextCycle, nowIso(), match.id);
  liveState = emptyInningsState(match.team_home, match.team_away);
  fanout(match.id, { type: "match_reset", cycle: nextCycle, score: buildScorecard(match.id) });
}

export function currentLiveState() {
  return liveState;
}
