import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";

let db;

export function getDb() {
  if (!db) throw new Error("Database is not open");
  return db;
}

export function openDb(dbPath = config.dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  migrate(db);
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

function migrate(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('fan', 'admin')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      venue TEXT NOT NULL,
      team_home TEXT NOT NULL,
      team_away TEXT NOT NULL,
      status TEXT NOT NULL,
      cycle INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL DEFAULT 1,
      batting TEXT NOT NULL,
      bowling TEXT NOT NULL,
      target INTEGER,
      result TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      match_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over_no INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      delivery_in_over INTEGER NOT NULL,
      batter TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      runs_bat INTEGER NOT NULL,
      extras INTEGER NOT NULL,
      extra_type TEXT,
      total_runs INTEGER NOT NULL,
      wicket INTEGER NOT NULL,
      wicket_type TEXT,
      dismissed TEXT,
      legal INTEGER NOT NULL,
      commentary TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (match_id, seq)
    );

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over_no INTEGER NOT NULL,
      bucket TEXT NOT NULL,
      points INTEGER,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, match_id, cycle, innings, over_no),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS innings_summaries (
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      summary TEXT NOT NULL,
      highlights TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (match_id, cycle, innings)
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, id);
    CREATE INDEX IF NOT EXISTS idx_pred_match ON predictions(match_id, cycle, innings, over_no);
  `);
}

export function nowIso() {
  return new Date().toISOString();
}
