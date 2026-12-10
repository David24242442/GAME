'use strict';

const path = require('node:path');
const {
  openDatabase,
  hashPassword,
  verifyPassword,
} = require('./lib/intranet-compat');

const AVATAR_IDS = [
  'warden',
  'sonar',
  'ember',
  'cipher',
  'driller',
  'medic',
  'surveyor',
  'sentinel',
  'lynx',
  'oracle',
];

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'game.db');
const db = openDatabase(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    avatar_id TEXT NOT NULL DEFAULT 'warden',
    career_score INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    matches_played INTEGER NOT NULL DEFAULT 0,
    escapes INTEGER NOT NULL DEFAULT 0,
    eliminations INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_seen TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS match_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    memory_depth INTEGER NOT NULL,
    modifiers TEXT NOT NULL,
    winner_user_id INTEGER,
    winner_username TEXT,
    player_count INTEGER NOT NULL,
    duration_sec INTEGER NOT NULL,
    summary_json TEXT NOT NULL,
    played_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_users_leaderboard
    ON users (career_score DESC, wins DESC, best_streak DESC);
  CREATE INDEX IF NOT EXISTS idx_match_history_played
    ON match_history (played_at DESC);
`);

const PUBLIC_USER_COLS = `
  id, username, avatar_id, career_score, wins, matches_played,
  escapes, eliminations, best_streak, created_at, last_seen
`;

const stmtGetById = db.prepare(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = ?`);
const stmtGetAuthByUsername = db.prepare(
  `SELECT ${PUBLIC_USER_COLS}, password_hash FROM users WHERE username = ?`
);
const stmtInsertUser = db.prepare(`
  INSERT INTO users (username, password_hash, avatar_id, created_at, last_seen)
  VALUES (?, ?, ?, ?, ?)
`);
const stmtTouchLastSeen = db.prepare(`UPDATE users SET last_seen = ? WHERE id = ?`);
const stmtUpdateAvatar = db.prepare(`UPDATE users SET avatar_id = ?, last_seen = ? WHERE id = ?`);
const stmtListAllUsers = db.prepare(`
  SELECT ${PUBLIC_USER_COLS} FROM users ORDER BY username COLLATE NOCASE ASC
`);
const stmtLeaderboard = db.prepare(`
  SELECT ${PUBLIC_USER_COLS} FROM users
  ORDER BY career_score DESC, wins DESC, best_streak DESC, username COLLATE NOCASE ASC
  LIMIT ?
`);
const stmtUpdateUserStats = db.prepare(`
  UPDATE users
  SET
    career_score = career_score + ?,
    wins = wins + ?,
    matches_played = matches_played + 1,
    escapes = escapes + ?,
    eliminations = eliminations + ?,
    best_streak = CASE WHEN ? > best_streak THEN ? ELSE best_streak END,
    last_seen = ?
  WHERE id = ?
`);
const stmtInsertMatch = db.prepare(`
  INSERT INTO match_history (
    room_code, memory_depth, modifiers, winner_user_id, winner_username,
    player_count, duration_sec, summary_json, played_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const stmtRecentMatches = db.prepare(`
  SELECT id, room_code, memory_depth, modifiers, winner_user_id, winner_username,
         player_count, duration_sec, summary_json, played_at
  FROM match_history
  ORDER BY id DESC
  LIMIT ?
`);

function normalizeAvatarId(avatarId) {
  return AVATAR_IDS.includes(avatarId) ? avatarId : 'warden';
}

function validateUsername(username) {
  const clean = typeof username === 'string' ? username.trim() : '';
  if (!/^[A-Za-z0-9_-]{2,20}$/.test(clean)) {
    const err = new Error(
      'Username must be 2-20 characters using letters, numbers, underscores, or hyphens.'
    );
    err.statusCode = 400;
    throw err;
  }
  return clean;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 4 || password.length > 128) {
    const err = new Error('Password must be 4-128 characters long.');
    err.statusCode = 400;
    throw err;
  }
  return password;
}

function stripAuthFields(row) {
  if (!row) return null;
  const { password_hash: _ignored, ...safe } = row;
  return safe;
}

async function registerUser({ username, password, avatarId }) {
  const cleanUsername = validateUsername(username);
  validatePassword(password);
  const chosenAvatar = normalizeAvatarId(avatarId);

  const existing = stmtGetAuthByUsername.get(cleanUsername);
  if (existing) {
    const err = new Error('That callsign is already registered on this intranet.');
    err.statusCode = 409;
    throw err;
  }

  const passwordHash = await hashPassword(password);
  const nowIso = new Date().toISOString();

  try {
    const info = stmtInsertUser.run(
      cleanUsername,
      passwordHash,
      chosenAvatar,
      nowIso,
      nowIso
    );
    return stmtGetById.get(info.lastInsertRowid);
  } catch (err) {
    if (String(err.message || '').includes('UNIQUE')) {
      const dupErr = new Error('That callsign is already registered on this intranet.');
      dupErr.statusCode = 409;
      throw dupErr;
    }
    throw err;
  }
}

async function authenticateUser({ username, password }) {
  const cleanUsername = typeof username === 'string' ? username.trim() : '';
  if (!cleanUsername || typeof password !== 'string') {
    const err = new Error('Please enter both username and password.');
    err.statusCode = 400;
    throw err;
  }

  const row = stmtGetAuthByUsername.get(cleanUsername);
  if (!row) {
    const err = new Error('Invalid username or password.');
    err.statusCode = 401;
    throw err;
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) {
    const err = new Error('Invalid username or password.');
    err.statusCode = 401;
    throw err;
  }

  const nowIso = new Date().toISOString();
  stmtTouchLastSeen.run(nowIso, row.id);
  return stripAuthFields({ ...row, last_seen: nowIso });
}

function getUserById(id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) return null;
  return stmtGetById.get(numericId) || null;
}

function updateAvatar(userId, avatarId) {
  if (!AVATAR_IDS.includes(avatarId)) {
    const err = new Error('Invalid avatar selection.');
    err.statusCode = 400;
    throw err;
  }
  const nowIso = new Date().toISOString();
  stmtUpdateAvatar.run(avatarId, nowIso, userId);
  return getUserById(userId);
}

let dbClosed = false;

function touchLastSeen(userId) {
  if (dbClosed) return;
  const numericId = Number(userId);
  if (!Number.isInteger(numericId) || numericId <= 0) return;
  stmtTouchLastSeen.run(new Date().toISOString(), numericId);
}

function listAllUsers() {
  if (dbClosed) return [];
  return stmtListAllUsers.all();
}

const commitMatchTx = db.transaction(
  ({ roomCode, memoryDepth, modifiers, durationSec, participants }) => {
    const nowIso = new Date().toISOString();
    const sorted = [...participants].sort((a, b) => {
      const aEsc = a.status === 'escaped' ? 1 : 0;
      const bEsc = b.status === 'escaped' ? 1 : 0;
      if (aEsc !== bEsc) return bEsc - aEsc;
      if (a.score !== b.score) return b.score - a.score;
      return b.maxStreak - a.maxStreak;
    });

    const winner = sorted.length > 0 && sorted[0].score > 0 ? sorted[0] : null;
    const winnerId = winner ? winner.userId : null;

    for (const p of sorted) {
      const isWinner = winnerId !== null && p.userId === winnerId ? 1 : 0;
      const escaped = p.status === 'escaped' ? 1 : 0;
      const eliminated = p.status === 'ghost' ? 1 : 0;
      const maxStreak = Math.max(0, Math.floor(p.maxStreak || 0));
      const score = Math.max(0, Math.floor(p.score || 0));
      stmtUpdateUserStats.run(
        score,
        isWinner,
        escaped,
        eliminated,
        maxStreak,
        maxStreak,
        nowIso,
        p.userId
      );
    }

    const summary = sorted.map((p) => ({
      userId: p.userId,
      username: p.username,
      avatarId: p.avatarId,
      score: Math.max(0, Math.floor(p.score || 0)),
      status: p.status,
      maxStreak: Math.max(0, Math.floor(p.maxStreak || 0)),
      shards: Math.max(0, Math.floor(p.shards || 0)),
    }));

    const insertRes = stmtInsertMatch.run(
      roomCode,
      memoryDepth,
      JSON.stringify(modifiers || []),
      winner ? winner.userId : null,
      winner ? winner.username : null,
      sorted.length,
      Math.max(1, Math.floor(durationSec || 1)),
      JSON.stringify(summary),
      nowIso
    );

    return {
      matchId: insertRes.lastInsertRowid,
      winner,
      summary,
      playedAt: nowIso,
    };
  }
);

function recordMatchOutcome(payload) {
  if (dbClosed || !payload || !Array.isArray(payload.participants)) {
    return null;
  }
  const humanParticipants = payload.participants.filter((p) => !p.isBot && p.userId > 0);
  if (humanParticipants.length === 0) {
    return null;
  }
  return commitMatchTx({
    ...payload,
    participants: humanParticipants,
  });
}

function getOfficeLeaderboard(limit = 30) {
  if (dbClosed) return [];
  const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
  return stmtLeaderboard.all(safeLimit);
}

function getRecentMatches(limit = 10) {
  if (dbClosed) return [];
  const safeLimit = Math.min(Math.max(1, Number(limit) || 10), 50);
  return stmtRecentMatches.all(safeLimit).map((row) => ({
    ...row,
    modifiers: (() => {
      try {
        return JSON.parse(row.modifiers);
      } catch {
        return [];
      }
    })(),
    summary: (() => {
      try {
        return JSON.parse(row.summary_json);
      } catch {
        return [];
      }
    })(),
  }));
}

function closeDb() {
  if (dbClosed) return;
  dbClosed = true;
  if (typeof db.close === 'function') {
    db.close();
  }
}

module.exports = {
  DB_PATH,
  AVATAR_IDS,
  normalizeAvatarId,
  registerUser,
  authenticateUser,
  getUserById,
  updateAvatar,
  touchLastSeen,
  listAllUsers,
  recordMatchOutcome,
  getOfficeLeaderboard,
  getRecentMatches,
  closeDb,
};
