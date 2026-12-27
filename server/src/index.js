import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { seedUsers } from "./auth.js";
import { config } from "./config.js";
import { closeDb, openDb } from "./db.js";
import { attachHub, closeRedis, connectRedis, setWss } from "./hub.js";
import { router } from "./routes.js";
import { ensureDemoMatch, startSimulator, stopSimulator } from "./simulator.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "32kb" }));
  app.use("/api", router);

  const webDist = path.join(__dirname, "../../web/dist");
  app.use(express.static(webDist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api") || req.path.startsWith("/ws")) return next();
    res.sendFile(path.join(webDist, "index.html"), (err) => {
      if (err) next();
    });
  });

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err.message || "Something broke on the server." });
  });

  return app;
}

export async function startServer({ port = config.port, listen = true } = {}) {
  openDb();
  seedUsers();
  ensureDemoMatch();
  await connectRedis(config.redisUrl);

  const app = createApp();
  const server = http.createServer(app);
  const wss = attachHub(server);
  setWss(wss);

  if (!config.isTest) startSimulator();

  if (listen) {
    await new Promise((resolve) => server.listen(port, resolve));
    const actual = server.address()?.port || port;
    console.log(`Krikbuzz API on http://localhost:${actual}`);
  }

  return { app, server, wss };
}

export async function stopServer(server, wss) {
  stopSimulator();
  if (wss) {
    for (const client of wss.clients) client.terminate();
    await new Promise((resolve) => wss.close(resolve));
  }
  await new Promise((resolve) => server.close(resolve));
  await closeRedis();
  closeDb();
}

const isDirect = process.argv[1] && path.normalize(process.argv[1]) === path.normalize(fileURLToPath(import.meta.url));
if (isDirect) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
