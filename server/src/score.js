import { getDb } from "./db.js";
import {
  applyBall,
  emptyInningsState,
  oversText,
  runRate,
  squadFor,
} from "./cricket.js";

export function getMatch(matchId) {
  return getDb().prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
}

export function listMatches() {
  return getDb().prepare("SELECT * FROM matches ORDER BY id").all();
}

export function ballsAfter(matchId, since = 0) {
  return getDb()
    .prepare("SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC")
    .all(matchId, Number(since) || 0);
}

export function lastSeq(matchId) {
  const row = getDb()
    .prepare("SELECT MAX(seq) AS seq FROM balls WHERE match_id = ?")
    .get(matchId);
  return row?.seq || 0;
}

export function currentCycleBalls(matchId, cycle, innings = null) {
  if (innings) {
    return getDb()
      .prepare(
        "SELECT * FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? ORDER BY seq ASC"
      )
      .all(matchId, cycle, innings);
  }
  return getDb()
    .prepare("SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC")
    .all(matchId, cycle);
}

export function inningsState(match, inningsNo) {
  const batting = inningsNo === 1 ? match.team_home : match.team_away;
  const bowling = inningsNo === 1 ? match.team_away : match.team_home;
  // After innings 1, home batted first in our demo. Keep it tied to who actually batted.
  const balls = currentCycleBalls(match.id, match.cycle, inningsNo);
  let bat = batting;
  let bowl = bowling;
  if (balls.length) {
    // Infer from first ball of the innings via match fields when this is current innings.
  }
  if (inningsNo === match.innings) {
    bat = match.batting;
    bowl = match.bowling;
  } else if (inningsNo === 1) {
    bat = match.team_home;
    bowl = match.team_away;
  } else {
    bat = match.team_away;
    bowl = match.team_home;
  }
  let state = emptyInningsState(bat, bowl);
  for (const ball of balls) state = applyBall(state, ball);
  return { state, balls, batting: bat, bowling: bowl };
}

export function serializeBall(ball) {
  return {
    type: "ball",
    seq: ball.seq,
    matchId: ball.match_id,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.over_no,
    ballInOver: ball.ball_in_over,
    deliveryInOver: ball.delivery_in_over,
    batter: ball.batter,
    nonStriker: ball.non_striker,
    bowler: ball.bowler,
    runsBat: ball.runs_bat,
    extras: ball.extras,
    extraType: ball.extra_type,
    totalRuns: ball.total_runs,
    wicket: Boolean(ball.wicket),
    wicketType: ball.wicket_type,
    dismissed: ball.dismissed,
    legal: Boolean(ball.legal),
    commentary: ball.commentary,
    createdAt: ball.created_at,
  };
}

function cardFromState(state) {
  const batting = squadFor(state.batting)
    .map((name) => state.battingCard[name])
    .filter((row) => row.balls > 0 || row.out || row.name === state.striker || row.name === state.nonStriker);
  const bowling = Object.values(state.bowlingCard).map((row) => ({
    ...row,
    overs: oversText(row.balls),
    economy: row.balls ? Number(((row.runs * 6) / row.balls).toFixed(2)) : 0,
  }));
  return { batting, bowling, fallOfWickets: state.fallOfWickets };
}

export function buildScorecard(matchId) {
  const match = getMatch(matchId);
  if (!match) return null;

  const first = inningsState(match, 1);
  const second = inningsState(match, 2);
  const live = match.innings === 2 ? second : first;
  const liveState = live.state;

  const currentOverBalls = live.balls.filter((b) => b.over_no === liveState.currentOver);
  const lastOverNo = live.balls.at(-1)?.over_no;
  const overBalls = currentOverBalls.length
    ? currentOverBalls
    : live.balls.filter((b) => b.over_no === lastOverNo);

  const innings1Runs = first.state.runs;
  const chasing = match.innings === 2;
  const target = match.target;
  const needed = chasing && target != null ? Math.max(target - second.state.runs, 0) : null;
  const ballsLeft = chasing ? Math.max(120 - second.state.legalBalls, 0) : null;

  return {
    id: match.id,
    title: match.title,
    venue: match.venue,
    status: match.status,
    cycle: match.cycle,
    innings: match.innings,
    batting: match.batting,
    bowling: match.bowling,
    teamHome: match.team_home,
    teamAway: match.team_away,
    target,
    result: match.result,
    lastSeq: lastSeq(matchId),
    score: {
      runs: liveState.runs,
      wickets: liveState.wickets,
      overs: oversText(liveState.legalBalls),
      legalBalls: liveState.legalBalls,
      runRate: runRate(liveState.runs, liveState.legalBalls),
      extras: liveState.extras,
      striker: liveState.striker,
      nonStriker: liveState.nonStriker,
      strikerRuns: liveState.battingCard[liveState.striker]?.runs ?? 0,
      strikerBalls: liveState.battingCard[liveState.striker]?.balls ?? 0,
      nonStrikerRuns: liveState.battingCard[liveState.nonStriker]?.runs ?? 0,
      nonStrikerBalls: liveState.battingCard[liveState.nonStriker]?.balls ?? 0,
    },
    chase: chasing
      ? {
          target,
          needed,
          ballsLeft,
          requiredRate: ballsLeft ? Number(((needed * 6) / ballsLeft).toFixed(2)) : null,
        }
      : null,
    thisOver: overBalls.map((b) => ({
      seq: b.seq,
      label: b.wicket ? "W" : b.extra_type === "wide" ? "wd" : b.extra_type === "noball" ? "nb" : String(b.runs_bat),
      wicket: Boolean(b.wicket),
      runs: b.total_runs,
    })),
    inningsCards: {
      1: {
        battingTeam: first.batting,
        runs: first.state.runs,
        wickets: first.state.wickets,
        overs: oversText(first.state.legalBalls),
        ...cardFromState(first.state),
      },
      2: {
        battingTeam: second.batting,
        runs: second.state.runs,
        wickets: second.state.wickets,
        overs: oversText(second.state.legalBalls),
        ...cardFromState(second.state),
      },
    },
    firstInningsRuns: innings1Runs,
    currentOver: liveState.currentOver,
    overLocked: liveState.legalInOver > 0 || liveState.deliveriesInOver > 0,
  };
}

export function matchFacts(matchId) {
  const card = buildScorecard(matchId);
  if (!card) return null;
  const match = getMatch(matchId);
  const balls = currentCycleBalls(matchId, match.cycle);
  const batters = [];
  for (const inn of [1, 2]) {
    for (const row of card.inningsCards[inn].batting) {
      if (row.balls || row.runs || row.out) {
        batters.push({ innings: inn, team: card.inningsCards[inn].battingTeam, ...row });
      }
    }
  }
  const top = [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const bowlers = [];
  for (const inn of [1, 2]) {
    for (const row of card.inningsCards[inn].bowling) {
      bowlers.push({ innings: inn, ...row });
    }
  }
  const topBowler = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;
  const lastBall = balls[balls.length - 1] || null;
  const fours = balls.filter((b) => b.runs_bat === 4 && !b.extra_type).length;
  const sixes = balls.filter((b) => b.runs_bat === 6).length;
  const wickets = balls.filter((b) => b.wicket).map((b) => ({
    seq: b.seq,
    innings: b.innings,
    over: `${b.over_no}.${b.ball_in_over}`,
    dismissed: b.dismissed,
    bowler: b.bowler,
    type: b.wicket_type,
  }));

  return {
    match: card.title,
    venue: card.venue,
    status: card.status,
    innings: card.innings,
    batting: card.batting,
    bowling: card.bowling,
    score: card.score,
    chase: card.chase,
    firstInnings: {
      team: card.inningsCards[1].battingTeam,
      runs: card.inningsCards[1].runs,
      wickets: card.inningsCards[1].wickets,
      overs: card.inningsCards[1].overs,
    },
    secondInnings: {
      team: card.inningsCards[2].battingTeam,
      runs: card.inningsCards[2].runs,
      wickets: card.inningsCards[2].wickets,
      overs: card.inningsCards[2].overs,
    },
    topScorer: top
      ? { name: top.name, runs: top.runs, balls: top.balls, team: top.team }
      : null,
    topBowler: topBowler
      ? { name: topBowler.name, wickets: topBowler.wickets, runs: topBowler.runs, overs: topBowler.overs }
      : null,
    fours,
    sixes,
    wickets,
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          over: `${lastBall.over_no}.${lastBall.ball_in_over}`,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          runs: lastBall.total_runs,
          wicket: Boolean(lastBall.wicket),
          commentary: lastBall.commentary,
        }
      : null,
    result: card.result,
    ballCount: balls.length,
  };
}
