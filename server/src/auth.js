import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { config } from "./config.js";
import { getDb, nowIso } from "./db.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
  };
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, name: user.name, email: user.email },
    config.jwtSecret,
    { expiresIn: "7d" }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret);
}

export function signup({ email, password, name }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanName = String(name || "").trim();
  const cleanPassword = String(password || "");

  if (!EMAIL_RE.test(cleanEmail)) {
    const err = new Error("Enter a valid email.");
    err.status = 400;
    throw err;
  }
  if (cleanName.length < 2) {
    const err = new Error("Name needs at least 2 characters.");
    err.status = 400;
    throw err;
  }
  if (cleanPassword.length < 6) {
    const err = new Error("Password needs at least 6 characters.");
    err.status = 400;
    throw err;
  }

  const db = getDb();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
  if (existing) {
    const err = new Error("That email is already registered.");
    err.status = 409;
    throw err;
  }

  const hash = bcrypt.hashSync(cleanPassword, 10);
  const result = db
    .prepare(
      "INSERT INTO users (email, password_hash, name, role, created_at) VALUES (?, ?, ?, 'fan', ?)"
    )
    .run(cleanEmail, hash, cleanName, nowIso());

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(result.lastInsertRowid);
  return { token: signToken(user), user: publicUser(user) };
}

export function login({ email, password }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const db = getDb();
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(cleanEmail);
  if (!user || !bcrypt.compareSync(String(password || ""), user.password_hash)) {
    const err = new Error("Email or password is wrong.");
    err.status = 401;
    throw err;
  }
  return { token: signToken(user), user: publicUser(user) };
}

export function userFromAuthHeader(header) {
  if (!header || !header.startsWith("Bearer ")) return null;
  try {
    const payload = verifyToken(header.slice(7));
    const user = getDb().prepare("SELECT * FROM users WHERE id = ?").get(payload.sub);
    return user ? publicUser(user) : null;
  } catch {
    return null;
  }
}

export function requireAuth(req, res, next) {
  const user = userFromAuthHeader(req.headers.authorization);
  if (!user) {
    return res.status(401).json({ error: "Sign in first." });
  }
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin only." });
  }
  next();
}

export function seedUsers() {
  const db = getDb();
  const insert = db.prepare(
    "INSERT OR IGNORE INTO users (email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?)"
  );
  insert.run("fan@krikbuzz.live", bcrypt.hashSync("fan1234", 10), "Stand Fan", "fan", nowIso());
  insert.run("admin@krikbuzz.live", bcrypt.hashSync("admin1234", 10), "Match Admin", "admin", nowIso());
}
