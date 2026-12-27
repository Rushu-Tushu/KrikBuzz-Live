# Krikbuzz Live

A match centre for a T20 that never really stops. The demo game, id `demo`, is India vs Australia at Wankhede. A ball lands about every 2.5 seconds. When the chase ends, the card resets and the same fixture starts again.

The phone layout is the one that matters. Score sits on a cream board at the top. Balls, predictions, the table, chat and Ask the match sit under it.

## Setup

You need Node 22 or newer. Node 24 is what this was built on. The database is the SQLite that ships with Node, so you do not need Postgres running.

```
copy .env.example .env
npm install
npm run install:all
npm run dev
```

On macOS or Linux, use `cp .env.example .env` instead of `copy`.

The API listens on http://localhost:4000. The web app is on http://localhost:5173 and proxies `/api` and `/ws` to the API.

Open http://localhost:5173/match/demo.

To run one process, the way a host would:

```
npm run build
npm start
```

Then open http://localhost:4000/match/demo.

`JWT_SECRET` in `.env` should be a long random string before you put this anywhere public. The default is only there so a first run does not fail.

## Test logins

| Role | Email | Password |
| --- | --- | --- |
| Fan | fan@krikbuzz.live | fan1234 |
| Admin | admin@krikbuzz.live | admin1234 |

A new signup is always a fan. Admin is only the seeded account. `POST /api/matches/:id/simulate` returns 403 for a fan and 401 if there is no token.

## What the API expects

Health is `GET /api/health` and returns `{ "status": "ok" }`.

Signup and login are `POST /api/auth/signup` and `POST /api/auth/login`. Both return `{ "token", "user" }`. Later calls send `Authorization: Bearer <token>`.

`GET /api/matches` lists the card. `GET /api/matches/:id/balls?since=<seq>` returns every ball with a sequence number higher than `since`.

The socket is `ws://localhost:4000/ws?matchId=demo&since=<seq>`. Each ball is JSON with `"type": "ball"` and an integer `seq` that only goes up.

Predictions are `POST /api/matches/:id/predictions` with `{ innings, over, bucket }`. Bucket is `0-5`, `6-10` or `11+`.

Leaderboard is `GET /api/matches/:id/leaderboard`. Chat is `POST /api/matches/:id/chat` with `{ text }`. Ask is `POST /api/matches/:id/ask` with `{ question }` and returns `{ "answer": "..." }`.

## Feature status

| Item | Status | Notes |
| --- | --- | --- |
| M1 Auth and roles | Working | Passwords hashed with bcrypt. Role is checked on the server. |
| M2 Live feed | Working | Each ball is stored with `seq`. Overs count legal balls only. Wides and no-balls add runs and do not add a ball to the over. |
| M3 Realtime | Working | Socket fan-out is in process. A reconnect sends `since` and gets missed balls in order, then live ones. |
| M4 Predictions | Working | One call per fan per over. Locked once that over has a ball. 10 for the right bucket, 3 for a neighbour. |
| M5 Chat | Working | 5 messages per 10 seconds. Abuse returns 422. |
| M6 AI | Working, with a fallback | See the log below. |
| M7 Product quality | Working | Phone layout, loading, empty and error copy, labels on inputs, skip link. |
| G1 Redis pub/sub | Wired, optional | Set `REDIS_URL` and run two API processes. Without Redis the hub stays in one process. |
| G2 Innings summary | Working | When an innings ends, a note and 3 highlights are stored and pushed. |
| Bonus: wicket alerts | Working | Browser notifications, after you tap Wicket alerts. |
| Bonus: PWA offline card | Working | Service worker caches the last `/api/matches` response. |
| Bonus: voice ask | Working | Uses the browser speech API. Chrome on Android and desktop is the happy path. |

`npm test` runs the score maths and the contract checks, including a websocket replay.

## AI usage log

The model is optional. Set `AI_PROVIDER` to `groq`, `gemini` or `openrouter` and put the key in `AI_API_KEY`. If the key is missing, or the call fails, the match still runs.

Commentary. After a ball is stored and sent, a job writes one line. The model only sees that ball: names, runs, extras, wicket. It does not see the rest of the innings, so it cannot pad the line with a made-up score. If the model is off, the line is built from the same ball fields. The live feed does not wait for this.

Ask the match. The server first builds a facts object from the stored balls: score, overs, run rate, top scorer, top bowler, fours, sixes, wickets, last ball, chase numbers. The model is told to use only that JSON. After the reply comes back, every number in the answer is checked against the facts. If a number is not in the facts, the reply is thrown away and a local answer from the same facts is used. Questions about weather, odds, or old tournaments get a refusal.

Moderation. A short block list runs first. Then the model is asked if the line is abuse. Banter stays. Threats and slurs do not. If the model is off, the block list still runs.

Innings summary. Same rule as Ask. The prompt gets the innings card. Highlights that need a number are taken from that card when the model is off.

I did not use a model to write the score, the sequence numbers, or the prediction points. Those come from the ball log.

## Tests

```
npm test
```

That starts the API on a free port, hits the required routes, opens a socket with `since` set, and checks that missed balls come back in order.
