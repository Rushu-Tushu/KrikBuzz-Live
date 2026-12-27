# Architecture

Krikbuzz Live is one Node process for the usual run. Express serves the JSON API. The same HTTP server upgrades `/ws`. A timer inside that process bowls the demo match. SQLite holds the log. The React app is a separate Vite build. In production the Node process also serves `web/dist`.

```
  phone / laptop
       |
       |  HTTP  /api/*
       |  WS    /ws?matchId=demo&since=N
       v
  +------------------+        optional
  |  Node process    | -----> Redis pub/sub
  |  Express + ws    | <----- other Node process
  +--------+---------+
           |
           |  writes balls, chat, predictions
           v
        SQLite file
           |
           |  after the ball is already sent
           v
        LLM (Groq, Gemini or OpenRouter)
```

A ball takes this path:

1. The simulator builds the delivery from the current crease.
2. The row is inserted with the next `seq`.
3. Every socket on that match gets `{ type: "ball", seq, ... }` straight away.
4. Score is recomputed from the ball log and pushed as `{ type: "score" }`.
5. Commentary is written later. The feed does not wait.

That order is the whole realtime bet. If commentary sat in front of the socket, a slow model would make 50 phones wait together.

## Data model

`users`  
`id`, `email`, `password_hash`, `name`, `role` (`fan` or `admin`).

`matches`  
`id` (`demo`), teams, venue, `status`, `cycle`, `innings`, who is batting, `target`, `result`.  
`cycle` goes up when the demo match loops. Old balls stay in the table so a reconnect with an old `seq` still makes sense. The scorecard only reads the current cycle.

`balls`  
Primary key is `(match_id, seq)`. Also stored: cycle, innings, over, batter, bowler, runs, extras, wicket, legal flag, commentary.  
`seq` is the replay cursor. `GET /balls?since=12` means every row with `seq > 12`.

`predictions`  
One row per fan, match, cycle, innings and over. `points` stays null until the over is settled.

`chat_messages`  
Match, user, name, text, time.

`innings_summaries`  
One note per cycle and innings, plus three highlights as JSON.

The score is not stored as a running total. Runs, wickets, overs and run rate are rebuilt from the balls of that innings. A wide adds a run and does not add a legal ball, so `16.3` still means 16 overs and 3 legal balls. If a stored total ever drifted, the ball log would still be right.

## Reconnect

The client keeps the last `seq` it has drawn. When the socket opens it calls `/ws?matchId=demo&since=<that seq>`.

The server marks the socket as replaying, reads every ball after `since`, sends them in `seq` order, then joins the live room. Balls that arrive during the replay sit in a queue on that socket. After the replay, the queue is flushed and any `seq` already sent is dropped.

A fan who lost the train for 20 seconds therefore sees the missed balls first, in order, and only then the live ones. The HTTP route `GET /api/matches/:id/balls?since=` is the same query, for a client that wants to catch up without the socket.

## Predictions

A fan may call an over until the first ball of that over is stored. After that the route returns 409. A second call for the same over also returns 409, because of the unique key.

When the sixth legal ball of the over is applied, or the innings ends mid-over, the server sums the runs in that over, maps them to `0-5`, `6-10` or `11+`, and writes 10, 3 or 0. A neighbour bucket is the one next to the result. `0-5` and `11+` are not neighbours of each other.

## Ask the match, and invented numbers

The model never sees an empty prompt and a question. It sees a facts object built from SQLite, then the question. The facts already contain the numbers: 147, 16.3, Kohli 54, and so on.

Two guards sit after that.

The prompt says to refuse if the facts cannot answer. Weather and "who will win" are refused even before the model, because those answers are not on the card.

The reply is scanned for numbers. Each number must already appear in the facts JSON. If the model writes 62 and the card says 54, the reply is dropped. The server then answers from a small local reader that only prints fields from the same facts object.

Commentary is tighter. The model only gets the ball that was just bowled. It is not given the innings total, so it cannot "helpfully" add one.

## Chat

A message needs a login. The rate limit is five stamps per user in ten seconds, kept in memory. Abuse is 422. Allowed lines are stored, then fanned out on the same socket as the balls.

## Trade-offs

SQLite, not Postgres. One file, no extra service, fine for a demo and for the contract tests. Writes are serial. That is the first wall if this ever left a laptop.

In-process sockets, Redis optional. One process can push a ball to every local socket well inside a second. Redis is there so two processes can share the same ball. The process that bowled the ball still writes SQLite. The other process only forwards the payload.

Score rebuilt from balls. Reading 200 rows per ball is cheap at this size. At a real crowd you would keep a cached scorecard and treat the ball log as the source of truth.

AI after the ball. Commentary can arrive a second late. The score cannot.

Demo match loops. `seq` keeps climbing across cycles so a reconnect does not replay a previous life's ball 1 as if it were new. The card and the leaderboard reset with the cycle.

## What breaks first at 100,000 fans

The Node process. 100,000 open sockets on one box is already a memory and file-descriptor problem, before any ball is bowled. Each ball is a JSON write to every socket. That fan-out, not the SQLite insert, is the hot path.

Next is the single writer. Every ball, chat line and prediction hits one SQLite file. Chat at that crowd would queue behind the ball writes.

Then Redis, if you added it without sharding the rooms. One channel that copies every ball to every API box still leaves each box holding its own share of sockets. You would split matches, or split a match across hubs, and keep `seq` as the replay key.

The LLM is not on that path. Commentary and Ask can lag or fall back. The score cannot.

A practical step up from this repo: Postgres for the log, Redis for fan-out, several socket hubs, and a sticky load balancer so a reconnect lands near the same room. The client contract stays the same. `since=<seq>` is still how a fan catches up.
