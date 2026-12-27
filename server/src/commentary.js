import { completeAi } from "./ai.js";
import { fallbackCommentary } from "./cricket.js";
import { getDb } from "./db.js";
import { fanout } from "./hub.js";

export function queueCommentary(matchId, ball) {
  setImmediate(() => {
    writeCommentary(matchId, ball).catch((err) => {
      console.warn("Commentary failed:", err.message);
    });
  });
}

async function writeCommentary(matchId, ball) {
  const facts = {
    over: ball.over_no,
    ball: ball.ball_in_over,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBat: ball.runs_bat,
    extras: ball.extras,
    extraType: ball.extra_type,
    totalRuns: ball.total_runs,
    wicket: Boolean(ball.wicket),
    wicketType: ball.wicket_type,
    dismissed: ball.dismissed,
    legal: Boolean(ball.legal),
  };

  let line = fallbackCommentary(ball);
  const ai = await completeAi({
    system:
      "Write one short cricket commentary line from the ball JSON only. Do not invent fielders, shot names you were not given, or any score. Use only the names and numbers in the JSON. No hashtags.",
    user: JSON.stringify(facts),
    maxTokens: 60,
    timeoutMs: 3500,
  });
  if (ai) {
    const cleaned = ai.replace(/\s+/g, " ").trim();
    if (cleaned.length > 8 && cleaned.length < 220) line = cleaned;
  }

  getDb()
    .prepare("UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?")
    .run(line, matchId, ball.seq);

  fanout(matchId, { type: "commentary", seq: ball.seq, text: line });
}

export async function writeInningsSummary(matchId, cycle, innings, card) {
  const highlights = pickHighlights(card);
  let summary = `${card.battingTeam} finished on ${card.runs}/${card.wickets} in ${card.overs} overs.`;

  const ai = await completeAi({
    system:
      "Write a short innings summary from the JSON only. Then give exactly 3 highlights as a JSON object: {\"summary\":\"...\",\"highlights\":[\"...\",\"...\",\"...\"]}. Do not invent numbers.",
    user: JSON.stringify({ innings, card, highlights }),
    maxTokens: 220,
    timeoutMs: 6000,
  });

  let parsedHighlights = highlights;
  if (ai) {
    try {
      const parsed = JSON.parse(ai.replace(/```json|```/g, "").trim());
      if (parsed.summary) summary = parsed.summary;
      if (Array.isArray(parsed.highlights) && parsed.highlights.length === 3) {
        parsedHighlights = parsed.highlights;
      }
    } catch {
      summary = ai.slice(0, 280);
    }
  }

  getDb()
    .prepare(
      `INSERT OR REPLACE INTO innings_summaries (match_id, cycle, innings, summary, highlights, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(matchId, cycle, innings, summary, JSON.stringify(parsedHighlights), new Date().toISOString());

  fanout(matchId, {
    type: "innings_summary",
    innings,
    summary,
    highlights: parsedHighlights,
  });
}

function pickHighlights(card) {
  const topBat = [...(card.batting || [])].sort((a, b) => b.runs - a.runs)[0];
  const topBowl = [...(card.bowling || [])].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const lastWicket = (card.fallOfWickets || []).at(-1);
  return [
    topBat ? `${topBat.name} made ${topBat.runs} off ${topBat.balls}.` : `${card.battingTeam} batted through.`,
    topBowl ? `${topBowl.name} took ${topBowl.wickets} for ${topBowl.runs}.` : "No bowler stood out on wickets.",
    lastWicket
      ? `${lastWicket.batter} was the last wicket, at ${lastWicket.runs}.`
      : `${card.battingTeam} closed on ${card.runs}.`,
  ];
}

export function getSummaries(matchId, cycle) {
  return getDb()
    .prepare(
      "SELECT innings, summary, highlights FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings"
    )
    .all(matchId, cycle)
    .map((row) => ({
      innings: row.innings,
      summary: row.summary,
      highlights: JSON.parse(row.highlights),
    }));
}
