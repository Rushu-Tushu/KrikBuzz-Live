import { WebSocketServer } from "ws";
import { ballsAfter, getMatch, lastSeq, serializeBall, buildScorecard } from "./score.js";
import { recentChat } from "./chat.js";

let redisPub = null;
let redisSub = null;
const rooms = new Map();

function room(matchId) {
  if (!rooms.has(matchId)) rooms.set(matchId, new Set());
  return rooms.get(matchId);
}

export function attachHub(server) {
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (socket, req) => {
    const url = new URL(req.url, "http://localhost");
    const matchId = url.searchParams.get("matchId");
    const since = Number(url.searchParams.get("since") || 0);

    if (!matchId || !getMatch(matchId)) {
      socket.close(1008, "Unknown match");
      return;
    }

    socket.matchId = matchId;
    socket.since = Number.isFinite(since) ? since : 0;
    socket.replaying = true;
    socket.queue = [];
    socket.isAlive = true;

    socket.on("pong", () => {
      socket.isAlive = true;
    });

    socket.on("close", () => {
      room(matchId).delete(socket);
    });

    socket.on("error", () => {
      room(matchId).delete(socket);
    });

    replayThenJoin(socket, matchId, socket.since);
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!client.isAlive) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      try {
        client.ping();
      } catch {
        client.terminate();
      }
    }
  }, 15000);
  heartbeat.unref();

  wss.on("close", () => clearInterval(heartbeat));
  return wss;
}

function send(socket, payload) {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(payload));
  }
}

function replayThenJoin(socket, matchId, since) {
  const missed = ballsAfter(matchId, since);
  send(socket, {
    type: "hello",
    matchId,
    since,
    lastSeq: lastSeq(matchId),
    missed: missed.length,
    score: buildScorecard(matchId),
  });

  for (const ball of missed) {
    send(socket, serializeBall({ ...ball, match_id: matchId }));
  }

  const chat = recentChat(matchId, 30);
  send(socket, { type: "chat_history", messages: chat });

  socket.replaying = false;
  room(matchId).add(socket);

  const queued = socket.queue.splice(0);
  queued.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  let high = missed.length ? missed[missed.length - 1].seq : since;
  for (const msg of queued) {
    if (msg.type === "ball" && msg.seq <= high) continue;
    send(socket, msg);
    if (msg.type === "ball") high = msg.seq;
  }
}

export function broadcast(matchId, payload) {
  const clients = room(matchId);
  for (const socket of clients) {
    if (socket.replaying) {
      socket.queue.push(payload);
    } else {
      send(socket, payload);
    }
  }

  // Sockets still replaying are not in the room yet. Buffer on those too.
  // They get added after replay. We also need to catch sockets mid-replay.
}

export function broadcastAllSockets(wss, matchId, payload) {
  if (!wss) {
    broadcast(matchId, payload);
    publishRedis(matchId, payload);
    return;
  }
  for (const socket of wss.clients) {
    if (socket.matchId !== matchId) continue;
    if (socket.replaying) socket.queue.push(payload);
    else send(socket, payload);
  }
  publishRedis(matchId, payload);
}

let wssRef = null;
export function setWss(wss) {
  wssRef = wss;
}

export function fanout(matchId, payload) {
  if (wssRef) {
    for (const socket of wssRef.clients) {
      if (socket.matchId !== matchId) continue;
      if (socket.replaying) socket.queue.push(payload);
      else send(socket, payload);
    }
  } else {
    broadcast(matchId, payload);
  }
  publishRedis(matchId, payload);
}

export function fanoutLocalOnly(matchId, payload) {
  if (!wssRef) return;
  for (const socket of wssRef.clients) {
    if (socket.matchId !== matchId) continue;
    if (socket.replaying) socket.queue.push(payload);
    else send(socket, payload);
  }
}

async function publishRedis(matchId, payload) {
  if (!redisPub) return;
  try {
    await redisPub.publish("krikbuzz:fanout", JSON.stringify({ matchId, payload, origin: process.pid }));
  } catch (err) {
    console.warn("Redis publish failed:", err.message);
  }
}

export async function closeRedis() {
  try {
    await redisSub?.quit();
    await redisPub?.quit();
  } catch {
    redisSub?.disconnect();
    redisPub?.disconnect();
  }
  redisSub = null;
  redisPub = null;
}

export async function connectRedis(url) {
  if (!url) return false;
  try {
    const { default: Redis } = await import("ioredis");
    redisPub = new Redis(url);
    redisSub = new Redis(url);
    await redisSub.subscribe("krikbuzz:fanout");
    redisSub.on("message", (_channel, raw) => {
      try {
        const msg = JSON.parse(raw);
        if (msg.origin === process.pid) return;
        fanoutLocalOnly(msg.matchId, msg.payload);
      } catch {
        // ignore bad payloads
      }
    });
    console.log("Redis pub/sub connected");
    return true;
  } catch (err) {
    console.warn("Redis not available, staying single process:", err.message);
    redisPub = null;
    redisSub = null;
    return false;
  }
}
