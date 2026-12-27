import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret";
process.env.AI_PROVIDER = "none";

const dbFile = path.join(os.tmpdir(), `krikbuzz-test-${Date.now()}.db`);
process.env.DB_PATH = dbFile;

const { startServer, stopServer } = await import("../src/index.js");
const { bowlNext } = await import("../src/simulator.js");
const { resetRateLimits } = await import("../src/chat.js");

let server;
let wss;
let port;
let base;

async function json(pathname, options = {}) {
  const res = await fetch(`${base}${pathname}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

before(async () => {
  const started = await startServer({ port: 0, listen: true });
  server = started.server;
  wss = started.wss;
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await stopServer(server, wss);
  for (const extra of ["", "-wal", "-shm"]) {
    try {
      fs.unlinkSync(dbFile + extra);
    } catch {
      // temp file may already be gone
    }
  }
});

describe("required contract", () => {
  it("GET /api/health", async () => {
    const { res, body } = await json("/api/health");
    assert.equal(res.status, 200);
    assert.deepEqual(body, { status: "ok" });
  });

  it("signs up and logs in with a bearer token", async () => {
    const email = `fan${Date.now()}@example.com`;
    const signup = await json("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password: "secret1", name: "Test Fan" }),
    });
    assert.equal(signup.res.status, 201);
    assert.ok(signup.body.token);
    assert.equal(signup.body.user.email, email);
    assert.equal(signup.body.user.role, "fan");

    const login = await json("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password: "secret1" }),
    });
    assert.equal(login.res.status, 200);
    assert.ok(login.body.token);
  });

  it("lists matches and returns balls after a seq", async () => {
    const matches = await json("/api/matches");
    assert.equal(matches.res.status, 200);
    assert.ok(matches.body.matches.some((m) => m.id === "demo"));

    bowlNext("demo");
    bowlNext("demo");
    const all = await json("/api/matches/demo/balls?since=0");
    assert.ok(all.body.balls.length >= 2);
    const firstSeq = all.body.balls[0].seq;
    const later = await json(`/api/matches/demo/balls?since=${firstSeq}`);
    assert.ok(later.body.balls.every((b) => b.seq > firstSeq));
    assert.equal(later.body.balls[0].type, "ball");
  });

  it("rejects a fan on simulate and allows admin", async () => {
    const fan = await json("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "fan@krikbuzz.live", password: "fan1234" }),
    });
    const denied = await json("/api/matches/demo/simulate", {
      method: "POST",
      headers: { Authorization: `Bearer ${fan.body.token}` },
      body: "{}",
    });
    assert.equal(denied.res.status, 403);

    const admin = await json("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "admin@krikbuzz.live", password: "admin1234" }),
    });
    const ok = await json("/api/matches/demo/simulate", {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.body.token}` },
      body: "{}",
    });
    assert.equal(ok.res.status, 200);
    assert.equal(ok.body.ball.type, "ball");
  });

  it("locks a second prediction on the same over", async () => {
    const login = await json("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "fan@krikbuzz.live", password: "fan1234" }),
    });
    const token = login.body.token;
    const match = await json("/api/matches/demo");
    const over = match.body.match.currentOver + 1;
    const innings = match.body.match.innings;

    const first = await json("/api/matches/demo/predictions", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ innings, over, bucket: "6-10" }),
    });
    assert.equal(first.res.status, 201);

    const second = await json("/api/matches/demo/predictions", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ innings, over, bucket: "0-5" }),
    });
    assert.equal(second.res.status, 409);
  });

  it("rate limits chat and blocks abuse", async () => {
    resetRateLimits();
    const login = await json("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "fan@krikbuzz.live", password: "fan1234" }),
    });
    const token = login.body.token;

    const abuse = await json("/api/matches/demo/chat", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: "kys you clown" }),
    });
    assert.equal(abuse.res.status, 422);

    resetRateLimits();
    let last = 201;
    for (let i = 0; i < 6; i += 1) {
      const sent = await json("/api/matches/demo/chat", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: `Come on India ${i}` }),
      });
      last = sent.res.status;
    }
    assert.equal(last, 429);
  });

  it("answers ask from stored data", async () => {
    const asked = await json("/api/matches/demo/ask", {
      method: "POST",
      body: JSON.stringify({ question: "What is the score?" }),
    });
    assert.equal(asked.res.status, 200);
    assert.equal(typeof asked.body.answer, "string");
    assert.ok(asked.body.answer.length > 0);

    const refuse = await json("/api/matches/demo/ask", {
      method: "POST",
      body: JSON.stringify({ question: "What is the weather at the ground?" }),
    });
    assert.match(refuse.body.answer, /stored scorecard|don't have/i);
  });

  it("replays missed balls on websocket reconnect", async () => {
    const beforeBall = await json("/api/matches/demo/balls?since=0");
    const since = beforeBall.body.balls.at(-1)?.seq || 0;
    bowlNext("demo");
    bowlNext("demo");

    const messages = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${since}`);
      const got = [];
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("websocket timeout"));
      }, 3000);
      ws.on("message", (raw) => {
        const msg = JSON.parse(String(raw));
        got.push(msg);
        const balls = got.filter((m) => m.type === "ball");
        if (balls.length >= 2) {
          clearTimeout(timer);
          ws.close();
          resolve(got);
        }
      });
      ws.on("error", reject);
    });

    const balls = messages.filter((m) => m.type === "ball");
    assert.ok(balls.length >= 2);
    assert.ok(balls.every((b) => b.seq > since));
    for (let i = 1; i < balls.length; i += 1) {
      assert.ok(balls[i].seq > balls[i - 1].seq);
    }
  });
});
