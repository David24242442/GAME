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

const POWERUP_CATALOG = [
  {
    id: 'bullets',
    name: 'Pulse Blaster',
    hotkey: 'Space / 1',
    icon: '🔫',
    maxTier: 3,
    ammoPerBuy: [6, 9, 12],
    chargePrices: [50, 80, 120],
    upgradePrices: [180, 340],
    descriptions: [
      'Lv 1: Fires 1 pulse round (3 hits kill rivals, 2 hits kill Stalkers).',
      'Lv 2: Fires twin dual-pulse rounds + 9 ammo per pack.',
      'Lv 3: Fires 3-way fan spread + 12 ammo per pack.',
    ],
  },
  {
    id: 'flash',
    name: 'Flash Dash',
    hotkey: '2',
    icon: '⚡',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [80, 130, 195],
    upgradePrices: [220, 420],
    descriptions: [
      'Lv 1: Click any tile within 7 tiles to dash there fast for 2s.',
      'Lv 2: Dash within 12 tiles for 3s & clears move-repeat history.',
      'Lv 3: Unlimited map dash range for 4s + instant pattern reset.',
    ],
  },
  {
    id: 'invisible',
    name: 'Shadow Cloak',
    hotkey: '3',
    icon: '👻',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [110, 170, 250],
    upgradePrices: [260, 480],
    descriptions: [
      'Lv 1: Become invisible to all other players for 5s.',
      'Lv 2: Stay completely hidden from rivals & Stalkers for 7.5s.',
      'Lv 3: Full 10s stealth cloak hidden from rivals & Stalkers.',
    ],
  },
  {
    id: 'guard',
    name: 'Aegis Guard',
    hotkey: '4',
    icon: '🛡️',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [130, 200, 290],
    upgradePrices: [280, 520],
    descriptions: [
      'Lv 1: Total immunity to strikes, bombs, bullets & hazards for 5s.',
      'Lv 2: Total immunity for 7.5s.',
      'Lv 3: Total immunity for 10s.',
    ],
  },
  {
    id: 'bomb',
    name: 'Seismic Bomb',
    hotkey: '5 / G',
    icon: '💣',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [140, 220, 320],
    upgradePrices: [300, 560],
    descriptions: [
      'Lv 1: Drop or throw (4 tiles) an instant-kill 3x3 cross bomb.',
      'Lv 2: Throw 6 tiles; full 3x3 blast kills unguarded targets instantly.',
      'Lv 3: Throw 9 tiles; massive 5x5 blast with fast 0.8s fuse.',
    ],
  },
  {
    id: 'magnet',
    name: 'Loot Magnet',
    hotkey: '6',
    icon: '🧲',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [70, 115, 175],
    upgradePrices: [190, 360],
    descriptions: [
      'Lv 1: Auto-pulls money, shards & hearts within 3 tiles for 8s.',
      'Lv 2: Auto-pulls loot within 5 tiles for 8s.',
      'Lv 3: Auto-pulls loot within 8 tiles for 8s.',
    ],
  },
  {
    id: 'freeze',
    name: 'Cryo Pulse',
    hotkey: '7',
    icon: '❄️',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [95, 150, 225],
    upgradePrices: [220, 400],
    descriptions: [
      'Lv 1: Freezes moving hazards & slows rivals within 4 tiles for 2.5s.',
      'Lv 2: Freezes within 6 tiles for 3.8s.',
      'Lv 3: Freezes within 9 tiles for 5s.',
    ],
  },
  {
    id: 'swap',
    name: 'Phase Swap',
    hotkey: '8',
    icon: '🌀',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [160, 250, 360],
    upgradePrices: [320, 580],
    descriptions: [
      'Lv 1: Swap coordinates with the leading rival operative.',
      'Lv 2: Swap with leader + gain 2s Aegis Guard on arrival.',
      'Lv 3: Swap with leader + 3s Guard + freeze rival for 2s.',
    ],
  },
  {
    id: 'life',
    name: 'Revival Heart',
    hotkey: '9',
    icon: '❤️',
    maxTier: 3,
    ammoPerBuy: [1, 1, 1],
    chargePrices: [180, 280, 400],
    upgradePrices: [340, 620],
    descriptions: [
      'Lv 1: +1 Extra Life (3/3 HP), or revives you as Ghost to keep moving!',
      'Lv 2: +1 Extra Life + 1 Aegis Shield on revive/use.',
      'Lv 3: +2 Extra Lives + full 3/3 HP restoration.',
    ],
  },
];

const POWERUP_MAP = new Map(POWERUP_CATALOG.map((p) => [p.id, p]));

function getDefaultInventory() {
  return {
    tiers: {
      bullets: 1,
      flash: 1,
      invisible: 1,
      guard: 1,
      bomb: 1,
      magnet: 1,
      freeze: 1,
      swap: 1,
      life: 1,
    },
    charges: {
      bullets: 6,
      flash: 1,
      invisible: 1,
      guard: 1,
      bomb: 1,
      magnet: 0,
      freeze: 0,
      swap: 0,
      life: 0,
    },
  };
}

function normalizeInventory(rawJson) {
  const defaults = getDefaultInventory();
  let parsed = {};
  if (rawJson && typeof rawJson === 'string') {
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      parsed = {};
    }
  } else if (rawJson && typeof rawJson === 'object') {
    parsed = rawJson;
  }

  const tiers = { ...defaults.tiers };
  const charges = { ...defaults.charges };
  for (const item of POWERUP_CATALOG) {
    const t = Number(parsed?.tiers?.[item.id]);
    if (Number.isFinite(t) && t >= 1 && t <= item.maxTier) {
      tiers[item.id] = Math.floor(t);
    }
    const c = Number(parsed?.charges?.[item.id]);
    if (Number.isFinite(c) && c >= 0) {
      charges[item.id] = Math.floor(c);
    }
  }
  return { tiers, charges };
}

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
    coins INTEGER NOT NULL DEFAULT 350,
    inventory_json TEXT NOT NULL DEFAULT '{}',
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

// Safe zero-downtime migration for pre-existing local SQLite databases
(() => {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('coins')) {
    db.exec('ALTER TABLE users ADD COLUMN coins INTEGER NOT NULL DEFAULT 350;');
    db.exec('UPDATE users SET coins = 350 + CAST(career_score / 3 AS INTEGER);');
  }
  if (!cols.includes('inventory_json')) {
    db.exec("ALTER TABLE users ADD COLUMN inventory_json TEXT NOT NULL DEFAULT '{}';");
  }
})();

const PUBLIC_USER_COLS = `
  id, username, avatar_id, career_score, wins, matches_played,
  escapes, eliminations, best_streak, coins, inventory_json, created_at, last_seen
`;

const stmtGetById = db.prepare(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = ?`);
const stmtGetAuthByUsername = db.prepare(
  `SELECT ${PUBLIC_USER_COLS}, password_hash FROM users WHERE username = ?`
);
const stmtInsertUser = db.prepare(`
  INSERT INTO users (username, password_hash, avatar_id, coins, inventory_json, created_at, last_seen)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const stmtTouchLastSeen = db.prepare(`UPDATE users SET last_seen = ? WHERE id = ?`);
const stmtUpdateAvatar = db.prepare(`UPDATE users SET avatar_id = ?, last_seen = ? WHERE id = ?`);
const stmtUpdateWallet = db.prepare(`UPDATE users SET coins = ?, inventory_json = ?, last_seen = ? WHERE id = ?`);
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
    coins = coins + ?,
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

function hydratePublicUser(row) {
  if (!row) return null;
  const { password_hash: _ignored, inventory_json: rawInv, ...rest } = row;
  return {
    ...rest,
    coins: Math.max(0, Number(rest.coins) || 0),
    inventory: normalizeInventory(rawInv),
  };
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
  const starterInv = JSON.stringify(getDefaultInventory());

  try {
    const info = stmtInsertUser.run(
      cleanUsername,
      passwordHash,
      chosenAvatar,
      350,
      starterInv,
      nowIso,
      nowIso
    );
    return hydratePublicUser(stmtGetById.get(info.lastInsertRowid));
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
  return hydratePublicUser({ ...row, last_seen: nowIso });
}

function getUserById(id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) return null;
  return hydratePublicUser(stmtGetById.get(numericId));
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
  return stmtListAllUsers.all().map(hydratePublicUser);
}

const adjustWalletTx = db.transaction((userId, updaterFn) => {
  const row = stmtGetById.get(Number(userId));
  if (!row) {
    const err = new Error('User not found.');
    err.statusCode = 404;
    throw err;
  }
  const inv = normalizeInventory(row.inventory_json);
  const stateObj = {
    coins: Math.max(0, Number(row.coins) || 0),
    inventory: {
      tiers: { ...inv.tiers },
      charges: { ...inv.charges },
    },
    tiers: { ...inv.tiers },
    charges: { ...inv.charges },
  };
  const updated = updaterFn(stateObj) || stateObj;
  if (updated.coins < 0) {
    const err = new Error('Not enough coins.');
    err.statusCode = 400;
    throw err;
  }
  const nextCoins = Math.max(0, Math.floor(updated.coins));
  const nextInvObj = updated.inventory
    ? normalizeInventory(updated.inventory)
    : normalizeInventory({
        tiers: updated.tiers || stateObj.tiers,
        charges: updated.charges || stateObj.charges,
      });
  const nextInvJson = JSON.stringify(nextInvObj);
  const nowIso = new Date().toISOString();
  stmtUpdateWallet.run(nextCoins, nextInvJson, nowIso, row.id);
  return hydratePublicUser(stmtGetById.get(row.id));
});

function adjustUserCoinsAndInventory(userId, updaterFn) {
  if (dbClosed) return null;
  return adjustWalletTx(userId, updaterFn);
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
      const earnedCoins = Math.max(0, Math.floor(score / 4)) + Math.max(0, Math.floor(p.coinsCollected || 0));
      stmtUpdateUserStats.run(
        score,
        earnedCoins,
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
  return stmtLeaderboard.all(safeLimit).map(hydratePublicUser);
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
  POWERUP_CATALOG,
  POWERUP_MAP,
  getDefaultInventory,
  normalizeInventory,
  normalizeAvatarId,
  registerUser,
  authenticateUser,
  getUserById,
  updateAvatar,
  adjustUserCoinsAndInventory,
  touchLastSeen,
  listAllUsers,
  recordMatchOutcome,
  getOfficeLeaderboard,
  getRecentMatches,
  closeDb,
};
