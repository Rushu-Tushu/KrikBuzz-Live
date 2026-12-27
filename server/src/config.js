import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(root, ".env") });
dotenv.config();

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || "krikbuzz-dev-secret-change-me",
  dbPath: process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.join(root, "data", "krikbuzz.db"),
  redisUrl: process.env.REDIS_URL || "",
  aiProvider: (process.env.AI_PROVIDER || "none").toLowerCase(),
  aiApiKey: process.env.AI_API_KEY || "",
  aiModel: process.env.AI_MODEL || "",
  ballIntervalMs: Number(process.env.BALL_INTERVAL_MS || 2500),
  isTest: process.env.NODE_ENV === "test",
};
