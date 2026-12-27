export const INDIA = [
  "Rohit Sharma",
  "Shubman Gill",
  "Virat Kohli",
  "Suryakumar Yadav",
  "Rishabh Pant",
  "Hardik Pandya",
  "Ravindra Jadeja",
  "Axar Patel",
  "Kuldeep Yadav",
  "Jasprit Bumrah",
  "Mohammed Siraj",
];

export const AUSTRALIA = [
  "Travis Head",
  "David Warner",
  "Mitchell Marsh",
  "Glenn Maxwell",
  "Marcus Stoinis",
  "Tim David",
  "Matthew Wade",
  "Pat Cummins",
  "Mitchell Starc",
  "Adam Zampa",
  "Josh Hazlewood",
];

export const BOWLERS_INDIA = [
  "Jasprit Bumrah",
  "Mohammed Siraj",
  "Hardik Pandya",
  "Ravindra Jadeja",
  "Axar Patel",
  "Kuldeep Yadav",
];

export const BOWLERS_AUS = [
  "Mitchell Starc",
  "Pat Cummins",
  "Josh Hazlewood",
  "Adam Zampa",
  "Glenn Maxwell",
  "Marcus Stoinis",
];

export function squadFor(team) {
  return team === "India" ? INDIA : AUSTRALIA;
}

export function bowlersFor(team) {
  return team === "India" ? BOWLERS_INDIA : BOWLERS_AUS;
}

export function oversText(legalBalls) {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

export function runRate(runs, legalBalls) {
  if (!legalBalls) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function bucketForRuns(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function adjacentBuckets(bucket) {
  if (bucket === "0-5") return ["6-10"];
  if (bucket === "6-10") return ["0-5", "11+"];
  if (bucket === "11+") return ["6-10"];
  return [];
}

export function scorePrediction(predicted, actualRuns) {
  const actual = bucketForRuns(actualRuns);
  if (predicted === actual) return 10;
  if (adjacentBuckets(predicted).includes(actual)) return 3;
  return 0;
}

export function emptyInningsState(batting, bowling) {
  const batters = squadFor(batting);
  return {
    batting,
    bowling,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    striker: batters[0],
    nonStriker: batters[1],
    nextBatterIndex: 2,
    dismissed: [],
    battingCard: Object.fromEntries(
      batters.map((name) => [name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, how: "" }])
    ),
    bowlingCard: {},
    currentOver: 1,
    legalInOver: 0,
    deliveriesInOver: 0,
    lastBowler: null,
    currentBowler: null,
    thisOverRuns: 0,
    fallOfWickets: [],
  };
}

function ensureBowler(state, bowler) {
  if (!state.bowlingCard[bowler]) {
    state.bowlingCard[bowler] = {
      name: bowler,
      balls: 0,
      runs: 0,
      wickets: 0,
      maidens: 0,
      overRuns: 0,
    };
  }
}

export function applyBall(state, ball) {
  const next = structuredClone(state);
  ensureBowler(next, ball.bowler);

  next.runs += ball.total_runs;
  next.extras += ball.extras;
  next.thisOverRuns += ball.total_runs;
  next.deliveriesInOver += 1;

  const batter = next.battingCard[ball.batter];
  if (batter && ball.legal) {
    batter.balls += 1;
  }
  if (batter && !ball.extra_type) {
    batter.runs += ball.runs_bat;
    if (ball.runs_bat === 4) batter.fours += 1;
    if (ball.runs_bat === 6) batter.sixes += 1;
  } else if (batter && ball.extra_type === "noball") {
    batter.runs += ball.runs_bat;
    if (ball.runs_bat === 4) batter.fours += 1;
    if (ball.runs_bat === 6) batter.sixes += 1;
  }

  const bowl = next.bowlingCard[ball.bowler];
  if (!next.currentBowler) next.currentBowler = ball.bowler;
  bowl.runs += ball.total_runs;
  if (ball.legal) {
    bowl.balls += 1;
    next.legalBalls += 1;
    next.legalInOver += 1;
  }

  if (ball.wicket) {
    next.wickets += 1;
    bowl.wickets += 1;
    const outName = ball.dismissed || ball.batter;
    if (next.battingCard[outName]) {
      next.battingCard[outName].out = true;
      next.battingCard[outName].how = ball.wicket_type || "out";
    }
    next.dismissed.push(outName);
    next.fallOfWickets.push({
      wicket: next.wickets,
      runs: next.runs,
      batter: outName,
      overs: oversText(next.legalBalls),
    });
    const incoming = squadFor(next.batting)[next.nextBatterIndex];
    next.nextBatterIndex += 1;
    if (outName === next.striker) next.striker = incoming || "";
    else if (outName === next.nonStriker) next.nonStriker = incoming || "";
  } else {
    const rotate = ball.runs_bat % 2 === 1 || (ball.extra_type === "bye" || ball.extra_type === "legbye") && ball.extras % 2 === 1;
    if (rotate) {
      const tmp = next.striker;
      next.striker = next.nonStriker;
      next.nonStriker = tmp;
    }
  }

  const overDone = next.legalInOver >= 6;
  const inningsDone = next.wickets >= 10 || next.legalBalls >= 120;

  if (overDone) {
    if (bowl.overRuns === 0 && next.thisOverRuns === 0) {
      // maiden counted at over end below
    }
    if (next.thisOverRuns === 0) bowl.maidens += 1;
    const tmp = next.striker;
    next.striker = next.nonStriker;
    next.nonStriker = tmp;
    next.lastBowler = ball.bowler;
    next.currentBowler = null;
    next.currentOver += 1;
    next.legalInOver = 0;
    next.deliveriesInOver = 0;
    next.thisOverRuns = 0;
  }

  next.inningsDone = inningsDone;
  next.overDone = overDone;
  return next;
}

export function rebuildStateFromBalls(balls, batting, bowling) {
  let state = emptyInningsState(batting, bowling);
  for (const ball of balls) {
    state = applyBall(state, ball);
  }
  return state;
}

export function pickOutcome(rng = Math.random) {
  const r = rng();
  if (r < 0.34) return { kind: "runs", runs: 0 };
  if (r < 0.62) return { kind: "runs", runs: 1 };
  if (r < 0.70) return { kind: "runs", runs: 2 };
  if (r < 0.715) return { kind: "runs", runs: 3 };
  if (r < 0.84) return { kind: "runs", runs: 4 };
  if (r < 0.90) return { kind: "runs", runs: 6 };
  if (r < 0.968) return { kind: "wicket" };
  if (r < 0.988) return { kind: "wide" };
  return { kind: "noball" };
}

const WICKET_TYPES = ["bowled", "caught", "lbw", "run out", "stumped"];

export function makeDelivery(state, seq, cycle, innings, rng = Math.random) {
  const outcome = pickOutcome(rng);
  let bowler = state.currentBowler;
  if (bowler && (state.bowlingCard[bowler]?.balls || 0) >= 24) bowler = null;
  if (!bowler) {
    const oversBowled = (name) => Math.floor((state.bowlingCard[name]?.balls || 0) / 6);
    const pool = bowlersFor(state.bowling).filter(
      (b) => b !== state.lastBowler && oversBowled(b) < 4
    );
    const fallback = bowlersFor(state.bowling).filter((b) => b !== state.lastBowler);
    const pickFrom = pool.length ? pool : fallback;
    bowler = pickFrom[Math.floor(rng() * pickFrom.length)];
  }
  const batter = state.striker;
  const nonStriker = state.nonStriker;

  let runsBat = 0;
  let extras = 0;
  let extraType = null;
  let legal = true;
  let wicket = false;
  let wicketType = null;
  let dismissed = null;

  if (outcome.kind === "wide") {
    extras = 1;
    extraType = "wide";
    legal = false;
  } else if (outcome.kind === "noball") {
    extras = 1;
    extraType = "noball";
    legal = false;
    runsBat = rng() < 0.25 ? 4 : rng() < 0.4 ? 1 : 0;
  } else if (outcome.kind === "wicket") {
    wicket = true;
    wicketType = WICKET_TYPES[Math.floor(rng() * WICKET_TYPES.length)];
    dismissed = wicketType === "run out" && rng() < 0.35 ? nonStriker : batter;
    legal = true;
  } else {
    runsBat = outcome.runs;
  }

  const totalRuns = runsBat + extras;
  const ballInOver = legal ? state.legalInOver + 1 : state.legalInOver;

  return {
    seq,
    cycle,
    innings,
    over_no: state.currentOver,
    ball_in_over: ballInOver,
    delivery_in_over: state.deliveriesInOver + 1,
    batter,
    non_striker: nonStriker,
    bowler,
    runs_bat: runsBat,
    extras,
    extra_type: extraType,
    total_runs: totalRuns,
    wicket: wicket ? 1 : 0,
    wicket_type: wicketType,
    dismissed,
    legal: legal ? 1 : 0,
    commentary: null,
  };
}

export function ballLabel(ball) {
  if (ball.wicket) return "W";
  if (ball.extra_type === "wide") return "wd";
  if (ball.extra_type === "noball") return ball.runs_bat ? `nb+${ball.runs_bat}` : "nb";
  return String(ball.runs_bat);
}

export function fallbackCommentary(ball) {
  const overBall = `${ball.over_no}.${ball.ball_in_over || ball.delivery_in_over}`;
  if (ball.wicket) {
    return `${overBall} ${ball.bowler} to ${ball.batter}, wicket. ${ball.dismissed} is ${ball.wicket_type}.`;
  }
  if (ball.extra_type === "wide") {
    return `${overBall} Wide from ${ball.bowler}. Extra run, ball to be bowled again.`;
  }
  if (ball.extra_type === "noball") {
    return `${overBall} No ball from ${ball.bowler}. ${ball.runs_bat ? `${ball.batter} takes ${ball.runs_bat}.` : "Free hit coming up."}`;
  }
  if (ball.runs_bat === 6) {
    return `${overBall} ${ball.batter} hits ${ball.bowler} for six.`;
  }
  if (ball.runs_bat === 4) {
    return `${overBall} Four. ${ball.batter} finds the gap off ${ball.bowler}.`;
  }
  if (ball.runs_bat === 0) {
    return `${overBall} No run. ${ball.bowler} to ${ball.batter}.`;
  }
  return `${overBall} ${ball.runs_bat} run${ball.runs_bat > 1 ? "s" : ""}. ${ball.batter} works ${ball.bowler} away.`;
}
