import { Router } from "express";
import { login, requireAdmin, requireAuth, signup } from "./auth.js";
import { askMatch } from "./ask.js";
import { postChat, recentChat } from "./chat.js";
import { getSummaries } from "./commentary.js";
import { fanout } from "./hub.js";
import { leaderboard, myPredictions, placePrediction } from "./predictions.js";
import { ballsAfter, buildScorecard, getMatch, listMatches, serializeBall } from "./score.js";
import { bowlNext } from "./simulator.js";

export const router = Router();

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

router.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

router.post(
  "/auth/signup",
  wrap((req, res) => {
    res.status(201).json(signup(req.body || {}));
  })
);

router.post(
  "/auth/login",
  wrap((req, res) => {
    res.json(login(req.body || {}));
  })
);

router.get("/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.get("/matches", (_req, res) => {
  const matches = listMatches().map((m) => ({
    id: m.id,
    title: m.title,
    venue: m.venue,
    status: m.status,
    teamHome: m.team_home,
    teamAway: m.team_away,
    score: buildScorecard(m.id),
  }));
  res.json({ matches });
});

router.get("/matches/:id", (req, res) => {
  const card = buildScorecard(req.params.id);
  if (!card) return res.status(404).json({ error: "Match not found." });
  const match = getMatch(req.params.id);
  res.json({ match: card, summaries: getSummaries(req.params.id, match.cycle) });
});

router.get("/matches/:id/balls", (req, res) => {
  const match = getMatch(req.params.id);
  if (!match) return res.status(404).json({ error: "Match not found." });
  const since = Number(req.query.since || 0);
  const balls = ballsAfter(req.params.id, since).map((b) => serializeBall(b));
  res.json({ balls });
});

router.post(
  "/matches/:id/predictions",
  requireAuth,
  wrap((req, res) => {
    const saved = placePrediction(req.user, req.params.id, req.body || {});
    res.status(201).json(saved);
  })
);

router.get("/matches/:id/predictions/me", requireAuth, (req, res) => {
  res.json({ predictions: myPredictions(req.user.id, req.params.id) });
});

router.get("/matches/:id/leaderboard", (req, res) => {
  const board = leaderboard(req.params.id);
  if (!board) return res.status(404).json({ error: "Match not found." });
  res.json(board);
});

router.get("/matches/:id/chat", (req, res) => {
  if (!getMatch(req.params.id)) return res.status(404).json({ error: "Match not found." });
  res.json({ messages: recentChat(req.params.id, 80) });
});

router.post(
  "/matches/:id/chat",
  requireAuth,
  wrap(async (req, res) => {
    if (!getMatch(req.params.id)) return res.status(404).json({ error: "Match not found." });
    const message = await postChat(req.user, req.params.id, req.body?.text);
    fanout(req.params.id, message);
    res.status(201).json(message);
  })
);

router.post(
  "/matches/:id/ask",
  wrap(async (req, res) => {
    if (!getMatch(req.params.id)) return res.status(404).json({ error: "Match not found." });
    const result = await askMatch(req.params.id, req.body?.question);
    res.json({ answer: result.answer });
  })
);

router.post(
  "/matches/:id/simulate",
  requireAuth,
  requireAdmin,
  wrap((req, res) => {
    const ball = bowlNext(req.params.id, req.body?.ball || null);
    res.json({ ball });
  })
);
