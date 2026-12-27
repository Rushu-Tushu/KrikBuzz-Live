import { completeAi, answerUsesOnlyKnownNumbers } from "./ai.js";
import { matchFacts } from "./score.js";

const REFUSE =
  "I can only answer from this match's stored scorecard. I don't have that.";

function groundedAnswer(question, facts) {
  const q = question.toLowerCase();

  if (!facts.ballCount) {
    return "No ball has been bowled yet, so there is nothing on the card.";
  }

  if (/top scorer|most runs|highest score|who.*(scor|runs)/.test(q)) {
    if (!facts.topScorer) return REFUSE;
    return `${facts.topScorer.name} is the top scorer with ${facts.topScorer.runs} off ${facts.topScorer.balls} balls.`;
  }
  if (/top bowler|most wickets|best bowling/.test(q)) {
    if (!facts.topBowler) return REFUSE;
    return `${facts.topBowler.name} has ${facts.topBowler.wickets} wickets for ${facts.topBowler.runs} runs.`;
  }
  if (/score|how many runs|current score|what's the score|whats the score/.test(q)) {
    return `${facts.batting} are ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs.`;
  }
  if (/run rate|rr\b/.test(q) && !/required/.test(q)) {
    return `The current run rate is ${facts.score.runRate}.`;
  }
  if (/required rate|rrr|need.*rate/.test(q)) {
    if (!facts.chase) return "This innings is not a chase, so there is no required rate.";
    return `${facts.batting} need ${facts.chase.needed} from ${facts.chase.ballsLeft} balls. Required rate is ${facts.chase.requiredRate}.`;
  }
  if (/target/.test(q)) {
    if (!facts.chase) return "The first innings is still on, so there is no target yet.";
    return `The target is ${facts.chase.target}.`;
  }
  if (/how many (fours|4s)|fours/.test(q)) {
    return `There have been ${facts.fours} fours in this match so far.`;
  }
  if (/how many (sixes|6s)|sixes/.test(q)) {
    return `There have been ${facts.sixes} sixes in this match so far.`;
  }
  if (/last ball|previous ball|what happened/.test(q)) {
    if (!facts.lastBall) return REFUSE;
    return facts.lastBall.commentary || `Last ball: ${facts.lastBall.batter} faced ${facts.lastBall.bowler} for ${facts.lastBall.runs}.`;
  }
  if (/who.*(batting|at the crease)|striker/.test(q)) {
    return `${facts.score.striker} is on strike on ${facts.score.strikerRuns} off ${facts.score.strikerBalls}. ${facts.score.nonStriker} is at the other end.`;
  }
  if (/wicket/.test(q) && /who|which|list|fall/.test(q)) {
    if (!facts.wickets.length) return "No wicket has fallen yet.";
    return facts.wickets
      .map((w) => `${w.dismissed} (${w.type}, over ${w.over})`)
      .join(". ") + ".";
  }
  if (/who won|result|winner/.test(q)) {
    if (!facts.result) return "The match is still going. There is no result yet.";
    return facts.result;
  }
  if (/venue|where/.test(q)) {
    return `This match is at ${facts.venue}.`;
  }

  return null;
}

function looksUnanswerable(question) {
  const q = question.toLowerCase();
  return /weather|pitch report|playing xi salary|who will win|predict the winner|odds|yesterday|ipl 2019|world cup 2011|dhoni.*2011|head to head last year/.test(
    q
  );
}

export async function askMatch(matchId, question) {
  const q = String(question || "").trim();
  if (!q) {
    const err = new Error("Ask a question first.");
    err.status = 400;
    throw err;
  }
  const facts = matchFacts(matchId);
  if (!facts) {
    const err = new Error("Match not found.");
    err.status = 404;
    throw err;
  }

  if (looksUnanswerable(q)) {
    return { answer: REFUSE, grounded: true };
  }

  const local = groundedAnswer(q, facts);

  const ai = await completeAi({
    system:
      "You answer cricket questions using ONLY the JSON facts provided. Never invent a number, name, or event. If the facts cannot answer the question, reply exactly: I can only answer from this match's stored scorecard. I don't have that. Keep the answer to two sentences. Do not add stats that are not in the JSON.",
    user: `Facts:\n${JSON.stringify(facts)}\n\nQuestion: ${q}`,
    maxTokens: 140,
    timeoutMs: 5000,
  });

  if (ai && answerUsesOnlyKnownNumbers(ai, facts) && !/as an ai/i.test(ai)) {
    return { answer: ai, grounded: true };
  }

  if (local) return { answer: local, grounded: true };
  return { answer: REFUSE, grounded: true };
}
