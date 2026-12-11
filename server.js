'use strict';

const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const db = require('./db');
const {
  driverInfo,
  getOrCreateSecret,
  signToken,
  verifyToken,
  parseCookies,
  createApp,
  createRealtimeServer,
  getLanAddresses,
} = require('./lib/intranet-compat');

function resolveHostFromArgs() {
  const args = process.argv.slice(2);
  if (args.includes('--lan')) return '0.0.0.0';
  if (args.includes('--local')) return '127.0.0.1';
  const hostFlagIdx = args.indexOf('--host');
  if (hostFlagIdx >= 0 && args[hostFlagIdx + 1]) {
    return args[hostFlagIdx + 1];
  }
  return process.env.HOST || '127.0.0.1';
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = resolveHostFromArgs();
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.dirname(db.DB_PATH);
const TOKEN_SECRET = getOrCreateSecret(DATA_DIR);

const LOBBY_WIDTH = 15;
const LOBBY_HEIGHT = 9;
const MAX_LEVEL = 5;

const LEVEL_CONFIGS = [
  null,
  {
    level: 1,
    name: 'Upper Shaft',
    width: 19,
    height: 13,
    keyCount: 1,
    crumbleRatio: 0.06,
    forceMemoryDepth: 1,
    forceDeepEcho: false,
    shiftingPortals: false,
    maxDwellMs: 4200,
    skyIntervalMs: 2200,
    skyBatch: 2,
    skyWarnMs: 1350,
    groundIntervalMs: 2600,
    groundBatch: 2,
    groundWarnMs: 1300,
    pillarBias: 0.16,
    scoreMult: 1.0,
    durationSec: 110,
  },
  {
    level: 2,
    name: 'Fractured Caverns',
    width: 21,
    height: 13,
    keyCount: 2,
    crumbleRatio: 0.11,
    forceMemoryDepth: 1,
    forceDeepEcho: false,
    shiftingPortals: false,
    maxDwellMs: 3500,
    skyIntervalMs: 1800,
    skyBatch: 3,
    skyWarnMs: 1200,
    groundIntervalMs: 2150,
    groundBatch: 2,
    groundWarnMs: 1150,
    pillarBias: 0.19,
    scoreMult: 1.35,
    durationSec: 115,
  },
  {
    level: 3,
    name: 'Echoing Labyrinth',
    width: 21,
    height: 15,
    keyCount: 3,
    crumbleRatio: 0.15,
    forceMemoryDepth: 2,
    forceDeepEcho: false,
    shiftingPortals: false,
    maxDwellMs: 2950,
    skyIntervalMs: 1500,
    skyBatch: 3,
    skyWarnMs: 1050,
    groundIntervalMs: 1800,
    groundBatch: 3,
    groundWarnMs: 1050,
    pillarBias: 0.21,
    scoreMult: 1.75,
    durationSec: 120,
  },
  {
    level: 4,
    name: 'Tectonic Maw',
    width: 23,
    height: 15,
    keyCount: 3,
    crumbleRatio: 0.19,
    forceMemoryDepth: 2,
    forceDeepEcho: true,
    shiftingPortals: false,
    maxDwellMs: 2450,
    skyIntervalMs: 1250,
    skyBatch: 4,
    skyWarnMs: 950,
    groundIntervalMs: 1500,
    groundBatch: 4,
    groundWarnMs: 950,
    pillarBias: 0.22,
    scoreMult: 2.2,
    durationSec: 125,
  },
  {
    level: 5,
    name: 'The Abyssal Core',
    width: 25,
    height: 15,
    keyCount: 4,
    crumbleRatio: 0.22,
    forceMemoryDepth: 2,
    forceDeepEcho: true,
    shiftingPortals: true,
    maxDwellMs: 2050,
    skyIntervalMs: 1050,
    skyBatch: 5,
    skyWarnMs: 880,
    groundIntervalMs: 1250,
    groundBatch: 5,
    groundWarnMs: 880,
    pillarBias: 0.23,
    scoreMult: 3.0,
    durationSec: 130,
  },
];

function getLevelConfig(level, baseMemoryDepth = 1, activeModifiers = [], roomOpts = {}) {
  const clamped = Math.max(1, Math.min(MAX_LEVEL, Number(level) || 1));
  const base = LEVEL_CONFIGS[clamped];
  const memoryDepth = Math.max(baseMemoryDepth === 2 ? 2 : 1, base.forceMemoryDepth);
  const deepEcho = base.forceDeepEcho || activeModifiers.includes('deep_echo');
  const maxDwellMs = roomOpts.customMaxDwellMs
    ? Math.max(400, Math.min(10000, Number(roomOpts.customMaxDwellMs)))
    : base.maxDwellMs;
  const keyCount = roomOpts.requireKeys === false ? 0 : base.keyCount;
  return {
    ...base,
    memoryDepth,
    deepEcho,
    maxDwellMs,
    keyCount,
  };
}

const BOT_PROFILES = [
  { userId: -101, username: '[BOT] Nova', avatarId: 'lynx' },
  { userId: -102, username: '[BOT] Rex', avatarId: 'driller' },
  { userId: -103, username: '[BOT] Echo', avatarId: 'cipher' },
];

const MODIFIERS = {
  darkout: {
    id: 'darkout',
    name: 'Blackout Lanterns',
    description: 'Tightens operative lantern radius in the cavern.',
  },
  seismic_flux: {
    id: 'seismic_flux',
    name: 'Faint Tremors',
    description: 'Dims floor fracture clues to subtle micro-flickers.',
  },
  rich_vein: {
    id: 'rich_vein',
    name: 'Crystal Surge',
    description: 'Spawns double Echo Shards worth +100 pts each.',
  },
  deep_echo: {
    id: 'deep_echo',
    name: 'Deep Echo',
    description: 'Predator remembers your last 4 two-step transitions.',
  },
};

const ALLOWED_EMOTES = ['👋', '⚡', '👀', '💎', '💀', '🔥', '🤫', '🏃'];

const SPECTATOR_PING_PRESETS = {
  tremor: 'Tremor Nearby?',
  portal: 'Portal This Way!',
  rhythm: 'Watch Your Rhythm!',
  footsteps: 'Footsteps Below...',
};

const DIRS = {
  N: { dx: 0, dy: -1 },
  S: { dx: 0, dy: 1 },
  E: { dx: 1, dy: 0 },
  W: { dx: -1, dy: 0 },
};

// ---------------------------------------------------------------------------
// Express / HTTP Setup & Auth Endpoints
// ---------------------------------------------------------------------------

const app = createApp(PUBLIC_DIR, TOKEN_SECRET);
const httpServer = http.createServer(app);
const io = createRealtimeServer(httpServer);

function extractAuthToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies.echoes_token) {
    return req.cookies.echoes_token;
  }
  return '';
}

function getAuthenticatedUser(req) {
  const token = extractAuthToken(req);
  if (!token) return null;
  const payload = verifyToken(token, TOKEN_SECRET);
  if (!payload || !payload.userId) return null;
  return db.getUserById(payload.userId);
}

function setAuthCookie(res, token) {
  res.setCookie('echoes_token', token, {
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: 60 * 60 * 24 * 30,
    path: '/',
  });
}

// ---------------------------------------------------------------------------
// Live Presence & Room State Stores
// ---------------------------------------------------------------------------

const onlineUsers = new Map();
const rooms = new Map();
const loungeChatHistory = [];

function getPresencePayload() {
  const allUsers = db.listAllUsers();
  const online = [];
  const offline = [];

  for (const user of allUsers) {
    const live = onlineUsers.get(user.id);
    if (live && live.sockets.size > 0) {
      online.push({
        id: user.id,
        username: user.username,
        avatar_id: user.avatar_id,
        career_score: user.career_score,
        wins: user.wins,
        status: live.status,
        roomCode: live.roomCode,
        last_seen: user.last_seen,
      });
    } else {
      offline.push({
        id: user.id,
        username: user.username,
        avatar_id: user.avatar_id,
        career_score: user.career_score,
        wins: user.wins,
        status: 'Offline',
        roomCode: null,
        last_seen: user.last_seen,
      });
    }
  }

  return { online, offline, serverTime: new Date().toISOString() };
}

function broadcastPresence() {
  io.emit('presence_snapshot', getPresencePayload());
}

function disconnectUserSockets(userId, reason = 'signed_out') {
  const entry = onlineUsers.get(userId);
  if (!entry) return;
  for (const sock of Array.from(entry.sockets)) {
    sock.emit('forced_logout', { reason });
    sock.disconnect(true);
  }
}

app.get('/api/health', (_req, res) => {
  const lanAddresses = getLanAddresses();
  const intranetOrigins = [
    `http://localhost:${PORT}`,
    ...lanAddresses.map((a) => `http://${a.address}:${PORT}`),
  ];
  res.json({
    ok: true,
    port: PORT,
    intranetOrigins,
    driverInfo,
  });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password, avatarId } = req.body || {};
    const user = await db.registerUser({ username, password, avatarId });
    const token = signToken({ userId: user.id, username: user.username }, TOKEN_SECRET);
    setAuthCookie(res, token);
    broadcastPresence();
    res.status(201).json({ token, user });
  } catch (err) {
    const status = err.statusCode || 400;
    res.status(status).json({ error: err.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const user = await db.authenticateUser({ username, password });
    const token = signToken({ userId: user.id, username: user.username }, TOKEN_SECRET);
    setAuthCookie(res, token);
    res.json({ token, user });
  } catch (err) {
    const status = err.statusCode || 401;
    res.status(status).json({ error: err.message || 'Sign in failed.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const user = getAuthenticatedUser(req);
  res.clearCookieCompat('echoes_token');
  if (user) {
    db.touchLastSeen(user.id);
    disconnectUserSockets(user.id, 'user_signed_out');
    broadcastPresence();
  }
  res.json({ ok: true });
});

app.get('/api/auth/session', (req, res) => {
  const user = getAuthenticatedUser(req);
  res.json({ authenticated: Boolean(user), user: user || null });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Not authenticated.' });
    return;
  }
  res.json({ user });
});

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

app.post('/api/auth/avatar', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const { avatarId } = req.body || {};
    const updated = db.updateAvatar(user.id, avatarId);

    const live = onlineUsers.get(user.id);
    if (live && live.roomCode && rooms.has(live.roomCode)) {
      const room = rooms.get(live.roomCode);
      const member = room.members.get(user.id);
      if (member) member.avatarId = updated.avatar_id;
      if (room.match && room.match.players.has(user.id)) {
        room.match.players.get(user.id).avatarId = updated.avatar_id;
      }
      broadcastRoomState(room);
      if (room.state === 'match') broadcastMatchState(room);
    }

    broadcastPresence();
    res.json({ user: updated });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

app.get('/api/leaderboard', (_req, res) => {
  res.json({
    leaderboard: db.getOfficeLeaderboard(30),
    recentMatches: db.getRecentMatches(10),
  });
});

function getChargePrice(item, tier = 1) {
  if (!item || !Array.isArray(item.chargePrices) || item.chargePrices.length === 0) return 0;
  const idx = Math.max(0, Math.min(item.chargePrices.length - 1, Number(tier) - 1));
  return Number(item.chargePrices[idx]) || 0;
}

function getUpgradePrice(item, currentTier = 1) {
  if (!item || currentTier >= item.maxTier || !Array.isArray(item.upgradePrices)) return 0;
  if (
    item.upgradePrices.length >= item.maxTier &&
    (!item.upgradePrices[0] || item.upgradePrices[0] === 0)
  ) {
    return Number(item.upgradePrices[currentTier]) || 0;
  }
  return Number(item.upgradePrices[currentTier - 1]) || 0;
}

function getAmmoPerBuy(item, tier = 1) {
  if (!item) return 1;
  if (Array.isArray(item.ammoPerBuy)) {
    const idx = Math.max(0, Math.min(item.ammoPerBuy.length - 1, Number(tier) - 1));
    return Math.max(1, Number(item.ammoPerBuy[idx]) || 1);
  }
  return Math.max(1, Number(item.ammoPerBuy) || 1);
}

function emitWalletSync(userId, updatedUser) {
  const live = onlineUsers.get(userId);
  if (!live) return;
  for (const sock of live.sockets) {
    sock.emit('user_wallet_sync', { user: updatedUser });
  }
}

function findSafeReviveTile(map, preferX, preferY) {
  if (
    preferX >= 0 &&
    preferX < map.width &&
    preferY >= 0 &&
    preferY < map.height &&
    map.grid[preferY][preferX] === 0
  ) {
    return { x: preferX, y: preferY };
  }
  if (map.spawns && map.spawns.length > 0) {
    return { x: map.spawns[0].x, y: map.spawns[0].y };
  }
  for (let y = 1; y < map.height - 1; y += 1) {
    for (let x = 1; x < map.width - 1; x += 1) {
      if (map.grid[y][x] === 0) return { x, y };
    }
  }
  return { x: 1, y: 1 };
}

function reviveGhostPlayer(room, player, x, y, reason = 'Revival Heart') {
  const m = room.match;
  if (!m || m.ended || m.transitioning || player.status !== 'ghost') return false;
  const now = Date.now();
  const safe = findSafeReviveTile(m.map, x, y);
  player.status = 'alive';
  player.lives = Math.max(1, player.lives || 0);
  player.hp = player.maxHp || 3;
  player.x = safe.x;
  player.y = safe.y;
  player.actionHistory = [];
  player.eliminatedReason = null;
  player.invulnUntil = now + 2600;
  player.tileEnteredAt = now + 1500;
  io.to(`room:${room.code}`).emit('player_revived', {
    userId: player.userId,
    username: player.username,
    avatarId: player.avatarId,
    x: safe.x,
    y: safe.y,
    lives: player.lives,
    reason,
  });
  return true;
}

function handleShopPurchase(userId, payload = {}) {
  const powerupId = String(payload.powerupId || payload.id || '').trim();
  const action = payload.action === 'upgrade' ? 'upgrade' : 'charge';
  const item = db.POWERUP_MAP.get(powerupId);
  if (!item) {
    const err = new Error('Unknown power-up.');
    err.statusCode = 400;
    throw err;
  }

  let purchaseMeta = null;
  const updatedUser = db.adjustUserCoinsAndInventory(userId, ({ coins, inventory }) => {
    const nextInv = {
      tiers: { ...inventory.tiers },
      charges: { ...inventory.charges },
    };
    const currentTier = Math.max(1, Math.min(item.maxTier, Number(nextInv.tiers[powerupId]) || 1));

    if (action === 'upgrade') {
      if (currentTier >= item.maxTier) {
        const err = new Error(`${item.name} is already at max Level ${item.maxTier}.`);
        err.statusCode = 400;
        throw err;
      }
      const price = getUpgradePrice(item, currentTier);
      if (coins < price) {
        const err = new Error(`Need $${price} coins to upgrade ${item.name} (have $${coins}).`);
        err.statusCode = 400;
        throw err;
      }
      const nextTier = currentTier + 1;
      nextInv.tiers[powerupId] = nextTier;
      purchaseMeta = {
        powerupId,
        action: 'upgrade',
        tier: nextTier,
        pricePaid: price,
        charges: Number(nextInv.charges[powerupId]) || 0,
      };
      return { coins: coins - price, inventory: nextInv };
    }

    const price = getChargePrice(item, currentTier);
    if (coins < price) {
      const err = new Error(`Need $${price} coins for ${item.name} (have $${coins}).`);
      err.statusCode = 400;
      throw err;
    }
    const ammoGain = getAmmoPerBuy(item, currentTier);
    nextInv.charges[powerupId] = (Number(nextInv.charges[powerupId]) || 0) + ammoGain;
    purchaseMeta = {
      powerupId,
      action: 'charge',
      tier: currentTier,
      ammoGain,
      pricePaid: price,
      charges: nextInv.charges[powerupId],
    };
    return { coins: coins - price, inventory: nextInv };
  });

  let finalUser = updatedUser;
  let revived = false;

  const live = onlineUsers.get(userId);
  const room = live && live.roomCode ? rooms.get(live.roomCode) : null;
  if (room && room.state === 'match' && room.match && !room.match.ended) {
    const mp = room.match.players.get(userId);
    if (mp) {
      mp.walletCoins = finalUser.coins;
      mp.inventory = finalUser.inventory;

      // Buying a Revival Heart while eliminated immediately consumes 1 charge & revives the Ghost
      if (
        powerupId === 'life' &&
        action === 'charge' &&
        mp.status === 'ghost' &&
        !room.match.transitioning &&
        (finalUser.inventory.charges.life || 0) >= 1
      ) {
        finalUser = db.adjustUserCoinsAndInventory(userId, ({ coins, inventory }) => {
          const nextInv = {
            tiers: { ...inventory.tiers },
            charges: { ...inventory.charges },
          };
          nextInv.charges.life = Math.max(0, (Number(nextInv.charges.life) || 0) - 1);
          return { coins, inventory: nextInv };
        });
        mp.walletCoins = finalUser.coins;
        mp.inventory = finalUser.inventory;
        revived = reviveGhostPlayer(room, mp, mp.x, mp.y, 'Shop Revival Heart');
      }
      broadcastMatchState(room);
    }
  }

  emitWalletSync(userId, finalUser);
  return { user: finalUser, purchase: purchaseMeta, revived };
}

app.get('/api/shop/catalog', (_req, res) => {
  res.json({ catalog: db.POWERUP_CATALOG });
});

app.post('/api/shop/buy', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const result = handleShopPurchase(user.id, req.body || {});
    res.json({ ok: true, user: result.user, purchase: result.purchase, revived: result.revived });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message || 'Purchase failed.' });
  }
});

// ---------------------------------------------------------------------------
// "Never Repeat Yourself" Engine & Multi-Level Procedural Cavern Generator
// ---------------------------------------------------------------------------

function checkMoveViolation(history, dir, memoryDepth, activeModifiers = [], forceDeepEcho = false) {
  const len = history.length;
  if (len >= 1 && history[len - 1] === dir) {
    return {
      violated: true,
      reason: 'immediate_repeat',
      patternLabel: `${dir} → ${dir}`,
    };
  }
  if (memoryDepth >= 2 && len >= 3) {
    if (history[len - 3] === history[len - 1] && history[len - 2] === dir) {
      return {
        violated: true,
        reason: 'sequence_repeat',
        patternLabel: `${history[len - 1]},${dir} × 2`,
      };
    }
  }
  if ((forceDeepEcho || activeModifiers.includes('deep_echo')) && len >= 2) {
    const prev = history[len - 1];
    const transition = `${prev}>${dir}`;
    const startIdx = Math.max(0, len - 5);
    for (let i = startIdx; i < len - 1; i += 1) {
      if (`${history[i]}>${history[i + 1]}` === transition) {
        return {
          violated: true,
          reason: 'deep_echo',
          patternLabel: `Echo ${prev}→${dir}`,
        };
      }
    }
  }
  return { violated: false, reason: null, patternLabel: null };
}

function canReachTargets(grid, start, targets, memoryDepth, activeModifiers, forceDeepEcho, blockCrumble = false) {
  const height = grid.length;
  const width = grid[0].length;
  const useDeepEcho = forceDeepEcho || activeModifiers.includes('deep_echo');
  const dirKeys = ['N', 'S', 'E', 'W'];
  const remaining = new Set(targets.map((t) => `${t.x},${t.y}`));

  const visited = new Set();
  const queue = [{ x: start.x, y: start.y, tail: [] }];
  let head = 0;

  while (head < queue.length && head < 55000 && remaining.size > 0) {
    const cur = queue[head++];
    remaining.delete(`${cur.x},${cur.y}`);
    if (remaining.size === 0) return true;

    for (const dir of dirKeys) {
      const delta = DIRS[dir];
      const nx = cur.x + delta.dx;
      const ny = cur.y + delta.dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const tile = grid[ny][nx];
      if (tile === 1 || tile === 5 || (blockCrumble && tile === 4)) continue;

      const check = checkMoveViolation(cur.tail, dir, memoryDepth, activeModifiers, forceDeepEcho);
      if (check.violated) continue;

      const nextTail = cur.tail.concat(dir).slice(useDeepEcho ? -5 : -3);
      const key = `${nx},${ny}:${nextTail.join('')}`;
      if (!visited.has(key)) {
        visited.add(key);
        queue.push({ x: nx, y: ny, tail: nextTail });
      }
    }
  }

  return remaining.size === 0;
}

function isMapSolvable(grid, spawns, memoryDepth, activeModifiers, extraTargets = [], forceDeepEcho = false, blockCrumble = false) {
  const height = grid.length;
  const width = grid[0].length;
  const portals = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (grid[y][x] === 2) portals.push({ x, y });
    }
  }
  if (portals.length === 0) return false;

  for (const sp of spawns) {
    // Must reach at least one portal
    let reachedAnyPortal = false;
    for (const p of portals) {
      if (canReachTargets(grid, sp, [p], memoryDepth, activeModifiers, forceDeepEcho, blockCrumble)) {
        reachedAnyPortal = true;
        break;
      }
    }
    if (!reachedAnyPortal) return false;
  }

  // Primary spawn must be able to reach every key, and every key must reach a portal
  if (extraTargets.length > 0 && spawns.length > 0) {
    if (!canReachTargets(grid, spawns[0], extraTargets, memoryDepth, activeModifiers, forceDeepEcho, blockCrumble)) {
      return false;
    }
    for (const kt of extraTargets) {
      let keyToPortal = false;
      for (const p of portals) {
        if (canReachTargets(grid, kt, [p], memoryDepth, activeModifiers, forceDeepEcho, blockCrumble)) {
          keyToPortal = true;
          break;
        }
      }
      if (!keyToPortal) return false;
    }
  }

  return true;
}

function generateCavernMap(levelCfgOrDepth, activeModifiers = [], legacyOpts = {}) {
  const levelCfg =
    typeof levelCfgOrDepth === 'object' && levelCfgOrDepth !== null
      ? levelCfgOrDepth
      : getLevelConfig(1, levelCfgOrDepth, activeModifiers, legacyOpts);

  const { width, height, memoryDepth, deepEcho, keyCount, crumbleRatio, pillarBias } = levelCfg;
  const midY = Math.floor(height / 2);

  const spawns = [
    { x: 1, y: Math.max(2, midY - 3) },
    { x: 1, y: midY },
    { x: 1, y: Math.min(height - 3, midY + 3) },
    { x: 2, y: Math.max(2, midY - 2) },
    { x: 2, y: Math.min(height - 3, midY + 2) },
  ];

  const portals =
    levelCfg.level >= 4
      ? [
          { x: width - 2, y: 2 },
          { x: width - 2, y: midY },
          { x: width - 2, y: height - 3 },
        ]
      : [
          { x: width - 2, y: Math.max(2, midY - 3) },
          { x: width - 2, y: Math.min(height - 3, midY + 3) },
        ];

  const keyZoneTemplates = [
    { xMin: Math.floor(width * 0.32), xMax: Math.floor(width * 0.55), yMin: 1, yMax: Math.max(2, midY - 1) },
    { xMin: Math.floor(width * 0.35), xMax: Math.floor(width * 0.62), yMin: Math.min(height - 3, midY + 1), yMax: height - 2 },
    { xMin: Math.floor(width * 0.56), xMax: width - 4, yMin: 2, yMax: height - 3 },
    { xMin: Math.floor(width * 0.25), xMax: Math.floor(width * 0.48), yMin: Math.max(2, midY - 2), yMax: Math.min(height - 3, midY + 2) },
  ];

  const isReserved = (x, y, keysList = []) => {
    for (const s of spawns) {
      if (Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1) return true;
    }
    for (const p of portals) {
      if (Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1) return true;
    }
    for (const k of keysList) {
      if (Math.abs(k.x - x) <= 1 && Math.abs(k.y - y) <= 1) return true;
    }
    return false;
  };

  let grid = null;
  let keys = [];

  for (let attempt = 0; attempt < 35; attempt += 1) {
    const candidateKeys = [];
    for (let ki = 0; ki < keyCount; ki += 1) {
      const z = keyZoneTemplates[ki % keyZoneTemplates.length];
      let kx = z.xMin + Math.floor(Math.random() * Math.max(1, z.xMax - z.xMin + 1));
      let ky = z.yMin + Math.floor(Math.random() * Math.max(1, z.yMax - z.yMin + 1));
      while (candidateKeys.some((other) => other.x === kx && other.y === ky)) {
        kx = Math.min(width - 4, kx + 1);
      }
      candidateKeys.push({ id: `key_${ki + 1}`, x: kx, y: ky, activated: false });
    }

    const candidate = Array.from({ length: height }, () => Array(width).fill(0));
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (isReserved(x, y, candidateKeys)) continue;
        const edgeBias = y === 0 || y === height - 1 ? 0.08 : pillarBias;
        if (Math.random() < edgeBias) {
          candidate[y][x] = 1;
        }
      }
    }

    for (const p of portals) {
      candidate[p.y][p.x] = 2;
    }

    if (
      isMapSolvable(
        candidate,
        spawns.slice(0, 3),
        memoryDepth,
        activeModifiers,
        candidateKeys,
        deepEcho,
        false
      )
    ) {
      grid = candidate;
      keys = candidateKeys;
      break;
    }
  }

  // Deterministic guaranteed-solvable fallback
  if (!grid) {
    grid = Array.from({ length: height }, () => Array(width).fill(0));
    const pillarCols = [Math.floor(width * 0.28), Math.floor(width * 0.52), Math.floor(width * 0.74)];
    for (const px of pillarCols) {
      grid[2][px] = 1;
      grid[midY][px] = 1;
      grid[height - 3][px] = 1;
    }
    for (const p of portals) {
      grid[p.y][p.x] = 2;
    }
    keys = [];
    for (let ki = 0; ki < keyCount; ki += 1) {
      const z = keyZoneTemplates[ki % keyZoneTemplates.length];
      const kx = Math.min(width - 4, z.xMin + ki);
      const ky = Math.min(height - 2, z.yMin + (ki % 2));
      grid[ky][kx] = 0;
      keys.push({ id: `key_${ki + 1}`, x: kx, y: ky, activated: false });
    }
  }

  // Sprinkle crumbling floor slabs (4) without breaking solid-ground solvability
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 4; x < width - 3; x += 1) {
      if (grid[y][x] !== 0 || isReserved(x, y, keys)) continue;
      if (Math.random() < crumbleRatio) {
        grid[y][x] = 4;
      }
    }
  }
  if (!isMapSolvable(grid, spawns.slice(0, 3), memoryDepth, activeModifiers, keys, deepEcho, true)) {
    // Strip crumbling flags if any blocked a core route
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (grid[y][x] === 4) grid[y][x] = 0;
      }
    }
  }

  // Gather open floor candidates for Echo Shards & Power-Ups
  const floorCandidates = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 3; x < width - 3; x += 1) {
      if (grid[y][x] === 0 && !isReserved(x, y, keys)) {
        floorCandidates.push({ x, y });
      }
    }
  }
  for (let i = floorCandidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [floorCandidates[i], floorCandidates[j]] = [floorCandidates[j], floorCandidates[i]];
  }

  const shardTargetCount = activeModifiers.includes('rich_vein') ? 8 : 4;
  const shards = floorCandidates.slice(0, shardTargetCount).map((pos, idx) => ({
    id: `shard_${idx + 1}`,
    x: pos.x,
    y: pos.y,
    collected: false,
  }));

  const powerupTypes = ['shield', 'phase', 'quake'];
  const powerups = floorCandidates
    .slice(shardTargetCount, shardTargetCount + 3)
    .map((pos, idx) => ({
      id: `pwr_${idx + 1}`,
      type: powerupTypes[idx % powerupTypes.length],
      x: pos.x,
      y: pos.y,
      collected: false,
    }));

  // Loot pickups: Coins, Cash Bags, Life Hearts & Mystery Crates
  let cursor = shardTargetCount + 3;
  const takeItems = (count, type, valueFn) => {
    const out = [];
    for (let i = 0; i < count && cursor < floorCandidates.length; i += 1) {
      const pos = floorCandidates[cursor++];
      out.push({
        id: `item_${type}_${i + 1}`,
        type,
        x: pos.x,
        y: pos.y,
        value: valueFn(i),
        collected: false,
      });
    }
    return out;
  };

  const coinCount = 5 + levelCfg.level;
  const cashbagCount = 2 + Math.floor(levelCfg.level / 2);
  const lifeCount = levelCfg.level >= 3 ? 2 : 1;
  const crateCount = 2;

  const coinVal = Math.max(25, Math.round((25 * levelCfg.scoreMult) / 5) * 5);
  const bagVal = Math.max(75, Math.round((70 + levelCfg.level * 20) / 5) * 5);

  const items = [
    ...takeItems(coinCount, 'coin', () => coinVal),
    ...takeItems(cashbagCount, 'cashbag', () => bagVal),
    ...takeItems(lifeCount, 'life', () => 1),
    ...takeItems(crateCount, 'crate', () => 1),
  ];

  return {
    width,
    height,
    grid,
    spawns,
    portals,
    keys,
    portalsUnlocked: keys.length === 0,
    shards,
    powerups,
    items,
  };
}

function spawnMoversForLevel(map, levelCfg) {
  const { width, height, grid, spawns, portals } = map;
  const candidates = [];
  const used = new Set();

  const farFromEndpoints = (x, y, minSpawnDist, minPortalDist) => {
    for (const s of spawns) {
      if (Math.abs(s.x - x) + Math.abs(s.y - y) < minSpawnDist) return false;
    }
    for (const p of portals) {
      if (Math.abs(p.x - x) + Math.abs(p.y - y) < minPortalDist) return false;
    }
    return true;
  };

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 2; x < width - 2; x += 1) {
      if (grid[y][x] === 0 && farFromEndpoints(x, y, 5, 3)) {
        candidates.push({ x, y });
      }
    }
  }
  if (candidates.length === 0) {
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        if (grid[y][x] === 0 && farFromEndpoints(x, y, 3, 2)) {
          candidates.push({ x, y });
        }
      }
    }
  }

  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const pickCandidate = () => {
    for (const c of candidates) {
      const k = `${c.x},${c.y}`;
      if (!used.has(k)) {
        used.add(k);
        return c;
      }
    }
    return null;
  };

  const movers = [];
  const sawCount = 1 + Math.floor(levelCfg.level / 2);
  for (let i = 0; i < sawCount; i += 1) {
    const pos = pickCandidate();
    if (!pos) break;
    const horizClear =
      (pos.x + 1 < width && grid[pos.y][pos.x + 1] === 0) ||
      (pos.x - 1 >= 0 && grid[pos.y][pos.x - 1] === 0);
    const vx = horizClear && i % 2 === 0 ? 1 : 0;
    const vy = vx === 0 ? 1 : 0;
    movers.push({
      id: `mv_saw_${i + 1}`,
      kind: 'saw',
      x: pos.x,
      y: pos.y,
      vx,
      vy,
      hp: 99,
      maxHp: 99,
      stepMs: Math.max(320, 620 - levelCfg.level * 55),
      lastStepAt: 0,
      frozenUntil: 0,
      stunUntil: 0,
    });
  }

  const stalkerCount = levelCfg.level >= 4 ? 2 : 1;
  for (let i = 0; i < stalkerCount; i += 1) {
    const pos = pickCandidate();
    if (!pos) break;
    movers.push({
      id: `mv_stalker_${i + 1}`,
      kind: 'stalker',
      x: pos.x,
      y: pos.y,
      vx: -1,
      vy: 0,
      hp: 2,
      maxHp: 2,
      stepMs: Math.max(540, 960 - levelCfg.level * 75),
      lastStepAt: 0,
      frozenUntil: 0,
      stunUntil: 0,
    });
  }

  if (levelCfg.level >= 2) {
    const sweeperCount = levelCfg.level >= 4 ? 2 : 1;
    for (let i = 0; i < sweeperCount; i += 1) {
      const pos = pickCandidate();
      if (!pos) break;
      const vx = i % 2 === 1 ? 1 : 0;
      const vy = vx === 0 ? 1 : 0;
      movers.push({
        id: `mv_sweeper_${i + 1}`,
        kind: 'sweeper',
        x: pos.x,
        y: pos.y,
        vx,
        vy,
        hp: 99,
        maxHp: 99,
        stepMs: Math.max(260, 440 - levelCfg.level * 30),
        lastStepAt: 0,
        frozenUntil: 0,
        stunUntil: 0,
      });
    }
  }

  return movers;
}

// ---------------------------------------------------------------------------
// Room Helpers & Serialization
// ---------------------------------------------------------------------------

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function serializeRoomSummary(room) {
  return {
    code: room.code,
    name: room.name,
    isPrivate: room.isPrivate,
    memoryDepth: room.memoryDepth,
    startLevel: room.startLevel,
    startingLives: room.startingLives,
    state: room.state,
    hostUserId: room.hostUserId,
    playerCount: room.members.size,
    maxPlayers: 10,
  };
}

function getPublicRoomsList() {
  const list = [];
  for (const room of rooms.values()) {
    if (!room.isPrivate) {
      list.push(serializeRoomSummary(room));
    }
  }
  return list.sort((a, b) => b.playerCount - a.playerCount);
}

function broadcastRoomsList() {
  io.emit('rooms_list', getPublicRoomsList());
}

function computeActiveModifiers(room) {
  const counts = {};
  for (const modId of Object.keys(MODIFIERS)) counts[modId] = 0;
  let humanCount = 0;
  for (const member of room.members.values()) {
    if (member.isBot) continue;
    humanCount += 1;
    for (const modId of member.votes) {
      if (counts[modId] !== undefined) counts[modId] += 1;
    }
  }
  const threshold = Math.max(1, Math.ceil(humanCount / 2));
  const active = [];
  for (const [modId, count] of Object.entries(counts)) {
    if (count >= threshold) active.push(modId);
  }
  return { counts, active };
}

function serializeRoomState(room) {
  const { counts, active } = computeActiveModifiers(room);
  return {
    code: room.code,
    name: room.name,
    isPrivate: room.isPrivate,
    memoryDepth: room.memoryDepth,
    startLevel: room.startLevel,
    startingLives: room.startingLives,
    state: room.state,
    hostUserId: room.hostUserId,
    lobbyWidth: LOBBY_WIDTH,
    lobbyHeight: LOBBY_HEIGHT,
    modifiers: MODIFIERS,
    modifierVotes: counts,
    activeModifiers: active,
    members: Array.from(room.members.values()).map((m) => ({
      userId: m.userId,
      username: m.username,
      avatarId: m.avatarId,
      isBot: Boolean(m.isBot),
      x: m.x,
      y: m.y,
      facing: m.facing,
      emote: m.emote && Date.now() - m.emoteAt < 3000 ? m.emote : null,
      votes: Array.from(m.votes),
    })),
    chatHistory: room.chatHistory.slice(-50),
  };
}

function broadcastRoomState(room) {
  io.to(`room:${room.code}`).emit('room_state', serializeRoomState(room));
}

function serializeMatchState(room, viewerUserId = null) {
  if (!room.match) return null;
  const m = room.match;
  const now = Date.now();
  const remainingSec = Math.max(0, Math.ceil((m.stageDeadlineAt - now) / 1000));
  const viewerPlayer = viewerUserId != null ? m.players.get(viewerUserId) : null;

  const players = Array.from(m.players.values())
    .map((p) => {
      const isInvisible = p.status === 'alive' && p.invisibleUntil > now;
      const hiddenFromViewer = Boolean(
        isInvisible && viewerUserId != null && p.userId !== viewerUserId
      );
      return {
        userId: p.userId,
        username: p.username,
        avatarId: p.avatarId,
        isBot: Boolean(p.isBot),
        x: hiddenFromViewer ? -1 : p.x,
        y: hiddenFromViewer ? -1 : p.y,
        facing: hiddenFromViewer ? 'E' : p.facing,
        status: p.status,
        score: p.score,
        streak: p.streak,
        maxStreak: p.maxStreak,
        shards: p.shards,
        shields: p.shields,
        hp: p.hp,
        maxHp: p.maxHp,
        lives: p.lives,
        coinsCollected: p.coinsCollected,
        eliminations: p.eliminations,
        firstFinishes: p.firstFinishes,
        dwellMs: p.status === 'alive' ? Math.max(0, now - Math.max(now - 60000, p.tileEnteredAt)) : 0,
        actionHistory: hiddenFromViewer ? [] : p.actionHistory.slice(-8),
        eliminatedReason: p.eliminatedReason,
        isGuarded: p.guardUntil > now,
        guardRemainingMs: Math.max(0, p.guardUntil - now),
        isInvisible,
        invisibleRemainingMs: Math.max(0, p.invisibleUntil - now),
        isFlashing: p.flashUntil > now,
        flashRemainingMs: Math.max(0, p.flashUntil - now),
        isFrozen: p.frozenUntil > now,
        frozenRemainingMs: Math.max(0, p.frozenUntil - now),
        isInvuln: p.invulnUntil > now,
        hiddenFromViewer,
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.streak - a.streak;
    });

  return {
    roomCode: room.code,
    level: m.level,
    maxLevel: MAX_LEVEL,
    levelName: m.levelCfg.name,
    memoryDepth: m.memoryDepth,
    deepEcho: m.levelCfg.deepEcho,
    maxDwellMs: m.levelCfg.maxDwellMs,
    shiftingPortals: m.levelCfg.shiftingPortals,
    activePortalIndex: m.activePortalIndex,
    activeModifiers: m.activeModifiers,
    startingLives: m.startingLives,
    width: m.map.width,
    height: m.map.height,
    grid: m.map.grid,
    portals: m.map.portals,
    keys: m.map.keys,
    portalsUnlocked: m.map.portalsUnlocked,
    shards: m.map.shards,
    powerups: m.map.powerups,
    items: m.map.items || [],
    hazards: m.hazards,
    movers: (m.movers || []).map((mv) => ({
      id: mv.id,
      kind: mv.kind,
      x: mv.x,
      y: mv.y,
      vx: mv.vx,
      vy: mv.vy,
      hp: mv.hp,
      maxHp: mv.maxHp,
      isFrozen: mv.frozenUntil > now,
      frozenRemainingMs: Math.max(0, mv.frozenUntil - now),
    })),
    bombs: (m.bombs || []).map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      ownerUsername: b.ownerUsername,
      mode: b.mode,
      tier: b.tier,
      fromX: b.fromX,
      fromY: b.fromY,
      x: b.x,
      y: b.y,
      placedAt: b.placedAt,
      landedAt: b.landedAt,
      detonateAt: b.detonateAt,
    })),
    projectiles: (m.projectiles || []).map((pr) => ({
      id: pr.id,
      ownerId: pr.ownerId,
      x: pr.x,
      y: pr.y,
      dx: pr.dx,
      dy: pr.dy,
      tier: pr.tier,
    })),
    viewerCoins: viewerPlayer && !viewerPlayer.isBot ? viewerPlayer.walletCoins : null,
    viewerInventory: viewerPlayer && !viewerPlayer.isBot ? viewerPlayer.inventory : null,
    hurryUpActive: m.hurryUpActive,
    remainingSec,
    ended: m.ended,
    transitioning: m.transitioning,
    players,
  };
}

function emitToRoomMembersViewerScoped(room, eventName) {
  if (!room || !room.match) return;
  for (const member of room.members.values()) {
    if (member.isBot) continue;
    const live = onlineUsers.get(member.userId);
    if (!live) continue;
    const payload = serializeMatchState(room, member.userId);
    for (const sock of live.sockets) {
      if (sock.data.roomCode === room.code) {
        sock.emit(eventName, payload);
      }
    }
  }
}

function broadcastMatchState(room) {
  emitToRoomMembersViewerScoped(room, 'match_state');
}

function syncMemberPresenceStatus(room) {
  const nextStatus = room.state === 'match' ? 'In Match' : 'In Lobby';
  for (const member of room.members.values()) {
    if (member.isBot) continue;
    const live = onlineUsers.get(member.userId);
    if (live) {
      live.status = nextStatus;
      live.roomCode = room.code;
    }
  }
  broadcastPresence();
}

function clearMatchTimers(match) {
  if (!match) return;
  if (match.tickTimer) {
    clearInterval(match.tickTimer);
    match.tickTimer = null;
  }
  if (match.nextStageTimer) {
    clearTimeout(match.nextStageTimer);
    match.nextStageTimer = null;
  }
}

function endMatch(room, reason = 'completed') {
  if (!room.match || room.match.ended) return;
  room.match.ended = true;
  room.match.transitioning = false;
  clearMatchTimers(room.match);

  const durationSec = Math.max(
    1,
    Math.floor((Date.now() - room.match.matchStartedAt) / 1000)
  );
  const participants = Array.from(room.match.players.values()).map((p) => ({
    userId: p.userId,
    username: p.username,
    avatarId: p.avatarId,
    isBot: Boolean(p.isBot),
    score: p.score,
    status: p.status,
    maxStreak: p.maxStreak,
    shards: p.shards,
    eliminations: p.eliminations || 0,
    firstFinishes: p.firstFinishes,
    coinsCollected: p.coinsCollected || 0,
    highestLevel: room.match.level,
  }));

  const sortedAll = [...participants].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.maxStreak - a.maxStreak;
  });

  // Floor coins were already credited live during the match; pass 0 here so only score->coin rewards add cleanly.
  const dbOutcome = db.recordMatchOutcome({
    roomCode: room.code,
    memoryDepth: room.match.memoryDepth,
    modifiers: room.match.activeModifiers,
    durationSec,
    participants: participants.map((p) => ({ ...p, coinsCollected: 0 })),
  });

  for (const p of room.match.players.values()) {
    if (p.isBot) continue;
    const refreshed = db.getUserById(p.userId);
    if (refreshed) {
      p.walletCoins = refreshed.coins;
      p.inventory = refreshed.inventory;
      emitWalletSync(p.userId, refreshed);
    }
  }

  const outcome = {
    matchId: dbOutcome ? dbOutcome.matchId : null,
    winner: sortedAll.length > 0 && sortedAll[0].score > 0 ? sortedAll[0] : null,
    summary: sortedAll,
    highestLevel: room.match.level,
    playedAt: new Date().toISOString(),
  };

  broadcastMatchState(room);
  io.to(`room:${room.code}`).emit('match_ended', {
    reason,
    durationSec,
    levelReached: room.match.level,
    outcome,
  });
  io.emit('leaderboard_snapshot', {
    leaderboard: db.getOfficeLeaderboard(30),
    recentMatches: db.getRecentMatches(10),
  });
}

function checkStageCompletion(room) {
  if (!room.match || room.match.ended || room.match.transitioning) return;
  const players = Array.from(room.match.players.values());
  const anyAlive = players.some((p) => p.status === 'alive');
  if (anyAlive) return;

  const escapedPlayers = players.filter((p) => p.status === 'escaped');
  if (escapedPlayers.length > 0 && room.match.level < MAX_LEVEL) {
    room.match.transitioning = true;
    clearMatchTimers(room.match);
    const nextLevel = room.match.level + 1;
    const nextCfg = getLevelConfig(nextLevel, room.memoryDepth, room.match.activeModifiers, {
      customMaxDwellMs: room.customMaxDwellMs,
      requireKeys: room.requireKeys,
    });

    broadcastMatchState(room);
    io.to(`room:${room.code}`).emit('level_cleared', {
      level: room.match.level,
      levelName: room.match.levelCfg.name,
      nextLevel,
      nextLevelName: nextCfg.name,
      firstEscapee: room.match.firstEscapeeName,
      escapedCount: escapedPlayers.length,
    });

    const delayMs = room.transitionDelayMs ?? 2000;
    room.match.nextStageTimer = setTimeout(() => {
      if (!rooms.has(room.code) || !room.match || room.match.ended) return;
      startLevelStage(room, nextLevel, false);
    }, delayMs);
  } else {
    endMatch(room, escapedPlayers.length > 0 ? 'expedition_victory' : 'all_resolved');
  }
}

function spawnHazardsForStage(room, type, count, targetAliveBias = true) {
  const m = room.match;
  if (!m || m.ended || m.transitioning) return;
  const { map, levelCfg } = m;
  const now = Date.now();
  const warnMs = type === 'sky' ? levelCfg.skyWarnMs : levelCfg.groundWarnMs;

  const aliveList = Array.from(m.players.values()).filter((p) => p.status === 'alive');
  const existingSet = new Set(m.hazards.map((h) => `${h.x},${h.y}`));
  const spawned = [];

  for (let i = 0; i < count; i += 1) {
    let chosen = null;
    if (targetAliveBias && aliveList.length > 0 && Math.random() < 0.45) {
      const target = aliveList[Math.floor(Math.random() * aliveList.length)];
      for (let t = 0; t < 10; t += 1) {
        const cx = Math.max(0, Math.min(map.width - 1, target.x + Math.floor(Math.random() * 7) - 3));
        const cy = Math.max(0, Math.min(map.height - 1, target.y + Math.floor(Math.random() * 7) - 3));
        const tile = map.grid[cy][cx];
        if (tile !== 1 && tile !== 2 && tile !== 5 && !existingSet.has(`${cx},${cy}`)) {
          chosen = { x: cx, y: cy };
          break;
        }
      }
    }

    if (!chosen) {
      for (let t = 0; t < 20; t += 1) {
        const cx = Math.floor(Math.random() * map.width);
        const cy = Math.floor(Math.random() * map.height);
        const tile = map.grid[cy][cx];
        if (tile !== 1 && tile !== 2 && tile !== 5 && !existingSet.has(`${cx},${cy}`)) {
          chosen = { x: cx, y: cy };
          break;
        }
      }
    }

    if (chosen) {
      existingSet.add(`${chosen.x},${chosen.y}`);
      const h = {
        id: `hz_${crypto.randomBytes(4).toString('hex')}`,
        type,
        x: chosen.x,
        y: chosen.y,
        spawnedAt: now,
        impactAt: now + warnMs,
        warnMs,
      };
      m.hazards.push(h);
      spawned.push(h);
    }
  }

  if (spawned.length > 0) {
    io.to(`room:${room.code}`).emit('hazard_spawned', { hazards: spawned });
  }
}

function creditPlayerCoins(player, amount) {
  const gain = Math.max(0, Math.round(Number(amount) || 0));
  if (!player || gain <= 0) return null;
  player.coinsCollected = (player.coinsCollected || 0) + gain;
  if (player.isBot) return null;
  const updated = db.adjustUserCoinsAndInventory(player.userId, ({ coins, inventory }) => ({
    coins: coins + gain,
    inventory,
  }));
  player.walletCoins = updated.coins;
  player.inventory = updated.inventory;
  emitWalletSync(player.userId, updated);
  return updated;
}

function grantPlayerInventoryCharge(player, powerupId, delta = 1) {
  const gain = Math.max(1, Math.round(Number(delta) || 1));
  if (!player || player.isBot) return null;
  const updated = db.adjustUserCoinsAndInventory(player.userId, ({ coins, inventory }) => {
    const nextInv = {
      tiers: { ...inventory.tiers },
      charges: { ...inventory.charges },
    };
    nextInv.charges[powerupId] = (Number(nextInv.charges[powerupId]) || 0) + gain;
    return { coins, inventory: nextInv };
  });
  player.walletCoins = updated.coins;
  player.inventory = updated.inventory;
  emitWalletSync(player.userId, updated);
  return updated;
}

function damageOrEliminatePlayer(room, player, opts = {}) {
  const m = room.match;
  if (!m || !player || player.status !== 'alive') {
    return { hit: false, eliminated: false };
  }

  const now = Date.now();
  const {
    dmg = 99,
    source = 'hazard',
    reasonText = 'Eliminated!',
    eventName = 'hazard_hit',
    attacker = null,
    extraPayload = {},
  } = opts;

  if (player.guardUntil > now || player.invulnUntil > now) {
    if (source === 'sinkhole' || source === 'chasm') {
      player.tileEnteredAt = now;
    }
    if (source === 'predator') {
      player.actionHistory = extraPayload.dir ? [extraPayload.dir] : [];
    }
    io.to(`room:${room.code}`).emit('guard_blocked', {
      userId: player.userId,
      username: player.username,
      x: player.x,
      y: player.y,
      source,
    });
    return { hit: false, eliminated: false, guarded: true };
  }

  if (player.shields > 0) {
    player.shields -= 1;
    player.tileEnteredAt = now;
    if (source === 'predator') {
      player.actionHistory = extraPayload.dir ? [extraPayload.dir] : [];
    }
    io.to(`room:${room.code}`).emit('shield_broken', {
      userId: player.userId,
      username: player.username,
      x: player.x,
      y: player.y,
      source: extraPayload.kind || source || eventName,
    });
    return { hit: false, eliminated: false, shieldSaved: true };
  }

  if (dmg < 99) {
    player.hp = Math.max(0, (player.hp || 3) - dmg);
    io.to(`room:${room.code}`).emit('player_damaged', {
      userId: player.userId,
      username: player.username,
      x: player.x,
      y: player.y,
      hp: player.hp,
      maxHp: player.maxHp || 3,
      dmg,
      source,
      byUserId: attacker ? attacker.userId : null,
      byUsername: attacker ? attacker.username : null,
    });
    if (player.hp > 0) {
      return { hit: true, eliminated: false, hp: player.hp };
    }
  } else {
    player.hp = 0;
  }

  player.lives = Math.max(0, (player.lives != null ? player.lives : 1) - 1);
  if (player.lives > 0) {
    player.hp = player.maxHp || 3;
    player.invulnUntil = now + 2200;
    player.tileEnteredAt = now + 1200;
    if (source === 'predator') {
      player.actionHistory = extraPayload.dir ? [extraPayload.dir] : [];
    }
    io.to(`room:${room.code}`).emit('life_saved', {
      userId: player.userId,
      username: player.username,
      x: player.x,
      y: player.y,
      remainingLives: player.lives,
      source,
      reasonText,
    });
    return { hit: true, eliminated: false, lifeSaved: true, lives: player.lives };
  }

  player.status = 'ghost';
  player.streak = 0;
  player.eliminatedReason = reasonText;

  if (attacker && attacker.userId !== player.userId) {
    attacker.eliminations = (attacker.eliminations || 0) + 1;
    attacker.score += 150;
    creditPlayerCoins(attacker, 40);
  }

  io.to(`room:${room.code}`).emit(eventName, {
    userId: player.userId,
    username: player.username,
    avatarId: player.avatarId,
    x: player.x,
    y: player.y,
    reasonText,
    byUserId: attacker ? attacker.userId : null,
    byUsername: attacker ? attacker.username : null,
    ...extraPayload,
  });
  return { hit: true, eliminated: true };
}

function eliminateOrShieldPlayer(room, player, reasonText, eventName, extraPayload = {}) {
  const res = damageOrEliminatePlayer(room, player, {
    dmg: 99,
    source: extraPayload.kind || 'hazard',
    reasonText,
    eventName,
    extraPayload,
  });
  return Boolean(res.eliminated);
}

function collectMapItem(room, player, item) {
  if (!item || item.collected) return null;
  item.collected = true;
  const m = room.match;
  const levelCfg = m.levelCfg;
  let rewardSummary = '';

  if (item.type === 'coin' || item.type === 'cashbag') {
    const gain = Math.max(10, Number(item.value) || 25);
    player.score += Math.round(gain * 0.5);
    creditPlayerCoins(player, gain);
    rewardSummary = `+$${gain}`;
  } else if (item.type === 'life') {
    player.lives = Math.min(5, (player.lives || 1) + 1);
    player.hp = player.maxHp || 3;
    player.score += 50;
    rewardSummary = '+1 Life & Full HP';
  } else if (item.type === 'crate') {
    const pool = ['bullets', 'flash', 'invisible', 'guard', 'bomb', 'magnet', 'freeze', 'swap'];
    const pickedId = pool[Math.floor(Math.random() * pool.length)];
    const catItem = db.POWERUP_MAP.get(pickedId);
    const grantCount = pickedId === 'bullets' ? 3 : 1;
    grantPlayerInventoryCharge(player, pickedId, grantCount);
    creditPlayerCoins(player, 45);
    player.score += Math.round(60 * levelCfg.scoreMult);
    rewardSummary = `+${grantCount} ${catItem ? catItem.name : pickedId} & +$45`;
  }

  io.to(`room:${room.code}`).emit('item_collected', {
    itemId: item.id,
    type: item.type,
    x: item.x,
    y: item.y,
    userId: player.userId,
    username: player.username,
    value: item.value,
    rewardSummary,
  });
  return rewardSummary;
}

function resolveTileEnter(room, player) {
  const m = room.match;
  if (!m || player.status !== 'alive') {
    return { eliminated: false, shardPicked: false, escaped: false, portalLockedHint: false };
  }
  const { map, levelCfg, activeModifiers } = m;
  const nx = player.x;
  const ny = player.y;
  const now = Date.now();

  // Stepping into collapsed abyssal chasm
  if (map.grid[ny][nx] === 5) {
    const dmgRes = damageOrEliminatePlayer(room, player, {
      dmg: 99,
      source: 'chasm',
      reasonText: 'Fell into collapsed chasm!',
      eventName: 'player_swallowed',
      extraPayload: { kind: 'chasm' },
    });
    return {
      eliminated: Boolean(dmgRes.eliminated),
      swallowed: Boolean(dmgRes.eliminated),
      shardPicked: false,
      escaped: false,
      portalLockedHint: false,
    };
  }

  // Contact with moving lethal objects after grace period
  if (now >= m.hazardGraceUntil && Array.isArray(m.movers)) {
    for (const mv of m.movers) {
      if (mv.frozenUntil > now || mv.stunUntil > now || mv.hp <= 0) continue;
      if (mv.x === nx && mv.y === ny) {
        const dmgRes = damageOrEliminatePlayer(room, player, {
          dmg: 99,
          source: mv.kind,
          reasonText:
            mv.kind === 'saw'
              ? 'Shredded by Rolling Sawblade!'
              : mv.kind === 'stalker'
              ? 'Devoured by Subterranean Stalker!'
              : 'Incinerated by Magma Sweeper!',
          eventName: 'mover_hit',
          extraPayload: { kind: mv.kind, moverId: mv.id },
        });
        if (dmgRes.eliminated) {
          return {
            eliminated: true,
            shardPicked: false,
            escaped: false,
            portalLockedHint: false,
          };
        }
      }
    }
  }

  // Relay Key Switch activation
  for (const keyObj of map.keys) {
    if (!keyObj.activated && keyObj.x === nx && keyObj.y === ny) {
      keyObj.activated = true;
      const keyPts = Math.round(120 * levelCfg.scoreMult);
      player.score += keyPts;
      io.to(`room:${room.code}`).emit('key_activated', {
        keyId: keyObj.id,
        userId: player.userId,
        username: player.username,
        points: keyPts,
        x: nx,
        y: ny,
      });
      if (map.keys.every((k) => k.activated)) {
        map.portalsUnlocked = true;
        io.to(`room:${room.code}`).emit('portals_unlocked', { level: m.level });
      }
    }
  }

  // Echo Shard pickup (+3 bullets ammo bonus)
  let shardPicked = false;
  for (const shard of map.shards) {
    if (!shard.collected && shard.x === nx && shard.y === ny) {
      shard.collected = true;
      player.shards += 1;
      const shardPts = Math.round((activeModifiers.includes('rich_vein') ? 100 : 75) * levelCfg.scoreMult);
      player.score += shardPts;
      grantPlayerInventoryCharge(player, 'bullets', 3);
      shardPicked = true;
      io.to(`room:${room.code}`).emit('shard_collected', {
        shardId: shard.id,
        userId: player.userId,
        username: player.username,
        points: shardPts,
        bulletsGained: 3,
        x: nx,
        y: ny,
      });
      break;
    }
  }

  // Legacy floor relic powerups
  for (const pwr of map.powerups) {
    if (!pwr.collected && pwr.x === nx && pwr.y === ny) {
      pwr.collected = true;
      if (pwr.type === 'shield') {
        player.shields += 1;
      } else if (pwr.type === 'phase') {
        player.actionHistory = [];
      } else if (pwr.type === 'quake') {
        spawnHazardsForStage(room, 'sky', 3, true);
      }
      creditPlayerCoins(player, 20);
      io.to(`room:${room.code}`).emit('powerup_collected', {
        powerupId: pwr.id,
        type: pwr.type,
        userId: player.userId,
        username: player.username,
        coinsGained: 20,
        x: nx,
        y: ny,
      });
      break;
    }
  }

  // Map Loot Pickups (Coins, Cashbags, Life Hearts, Crates)
  if (Array.isArray(map.items)) {
    for (const item of map.items) {
      if (!item.collected && item.x === nx && item.y === ny) {
        collectMapItem(room, player, item);
      }
    }
  }

  // Exit Portal check
  let escaped = false;
  let portalLockedHint = false;
  if (map.grid[ny][nx] === 2) {
    const portalIdx = map.portals.findIndex((p) => p.x === nx && p.y === ny);
    const portalIsActive =
      !levelCfg.shiftingPortals || portalIdx === -1 || portalIdx === m.activePortalIndex;

    if (!map.portalsUnlocked || !portalIsActive) {
      portalLockedHint = true;
    } else {
      player.status = 'escaped';
      m.escapeCount += 1;
      const remaining = Math.max(0, Math.ceil((m.stageDeadlineAt - now) / 1000));
      let escapeBonus = 0;
      if (m.escapeCount === 1) {
        escapeBonus = Math.round(500 * levelCfg.scoreMult) + remaining * 3;
        player.firstFinishes += 1;
        m.firstEscapeeName = player.username;
      } else if (m.escapeCount === 2) {
        escapeBonus = Math.round(320 * levelCfg.scoreMult) + remaining * 2;
      } else if (m.escapeCount === 3) {
        escapeBonus = Math.round(200 * levelCfg.scoreMult) + remaining;
      } else {
        escapeBonus = Math.round(120 * levelCfg.scoreMult) + remaining;
      }
      player.score += escapeBonus;
      escaped = true;

      io.to(`room:${room.code}`).emit('player_escaped', {
        userId: player.userId,
        username: player.username,
        avatarId: player.avatarId,
        placement: m.escapeCount,
        bonus: escapeBonus,
        level: m.level,
        x: nx,
        y: ny,
      });

      const othersAlive = Array.from(m.players.values()).some((p) => p.status === 'alive');
      if (m.escapeCount === 1 && othersAlive && !m.hurryUpActive && remaining > 15) {
        m.hurryUpActive = true;
        m.stageDeadlineAt = now + 15000;
        io.to(`room:${room.code}`).emit('collapse_countdown', {
          username: player.username,
          seconds: 15,
        });
      }
    }
  }

  return { eliminated: false, shardPicked, escaped, portalLockedHint };
}

function executePlayerMove(room, player, dir) {
  const m = room.match;
  if (!m || m.ended || m.transitioning || player.status !== 'alive') {
    return { ok: false, error: 'Cannot move right now.' };
  }
  const delta = DIRS[dir];
  if (!delta) return { ok: false, error: 'Invalid direction.' };

  const now = Date.now();
  if (player.frozenUntil > now) {
    return { ok: false, error: 'Frozen by Cryo Pulse!' };
  }

  const minCooldown = player.isBot ? 260 : player.flashUntil > now ? 45 : 85;
  if (now - player.lastMoveAt < minCooldown) {
    return { ok: false, error: 'Move rate limited.' };
  }
  player.lastMoveAt = now;

  const oldX = player.x;
  const oldY = player.y;
  const nx = oldX + delta.dx;
  const ny = oldY + delta.dy;
  const { map, memoryDepth, levelCfg, activeModifiers } = m;

  if (nx < 0 || nx >= map.width || ny < 0 || ny >= map.height || map.grid[ny][nx] === 1) {
    player.facing = dir;
    broadcastMatchState(room);
    return { ok: false, blocked: true };
  }

  // Crumble old slab when stepping off it
  if (map.grid[oldY][oldX] === 4) {
    map.grid[oldY][oldX] = 5;
    io.to(`room:${room.code}`).emit('tile_collapsed', { x: oldX, y: oldY });
  }

  player.x = nx;
  player.y = ny;
  player.facing = dir;
  player.tileEnteredAt = now;

  if (map.grid[ny][nx] === 5) {
    const res = resolveTileEnter(room, player);
    broadcastMatchState(room);
    if (res.eliminated) checkStageCompletion(room);
    return { ok: true, eliminated: res.eliminated, swallowed: res.eliminated };
  }

  // Check "Never Repeat Yourself" pattern rule
  const violation = checkMoveViolation(
    player.actionHistory,
    dir,
    memoryDepth,
    activeModifiers,
    levelCfg.deepEcho
  );

  if (violation.violated) {
    const dmgRes = damageOrEliminatePlayer(room, player, {
      dmg: 99,
      source: 'predator',
      reasonText: violation.patternLabel,
      eventName: 'predator_strike',
      extraPayload: {
        dir,
        reason: violation.reason,
        patternLabel: violation.patternLabel,
        historyTail: player.actionHistory.slice(-4),
      },
    });
    broadcastMatchState(room);
    if (dmgRes.eliminated) {
      checkStageCompletion(room);
      return { ok: true, eliminated: true, patternLabel: violation.patternLabel };
    }
    if (dmgRes.shieldSaved || dmgRes.guarded || dmgRes.lifeSaved) {
      return {
        ok: true,
        eliminated: false,
        shieldSaved: Boolean(dmgRes.shieldSaved),
        guarded: Boolean(dmgRes.guarded),
        lifeSaved: Boolean(dmgRes.lifeSaved),
      };
    }
  }

  player.actionHistory.push(dir);
  player.streak += 1;
  if (player.streak > player.maxStreak) player.maxStreak = player.streak;

  const depthMultiplier = memoryDepth === 2 ? 1.5 : 1;
  const stepPoints = Math.round((10 + Math.min(player.streak * 2, 30)) * depthMultiplier * levelCfg.scoreMult);
  player.score += stepPoints;

  const enterRes = resolveTileEnter(room, player);
  broadcastMatchState(room);
  if (enterRes.eliminated || enterRes.escaped) checkStageCompletion(room);
  return {
    ok: true,
    eliminated: enterRes.eliminated,
    shardPicked: enterRes.shardPicked,
    escaped: enterRes.escaped,
    portalLockedHint: enterRes.portalLockedHint,
    score: player.score,
  };
}

function consumeOrAutoBuyPowerup(player, powerupId) {
  const item = db.POWERUP_MAP.get(powerupId);
  if (!item) {
    const err = new Error('Unknown power-up.');
    err.statusCode = 400;
    throw err;
  }
  if (player.isBot) {
    return { tier: 1, autoBought: false, costPaid: 0, remainingCharges: 99 };
  }

  let meta = null;
  const updatedUser = db.adjustUserCoinsAndInventory(player.userId, ({ coins, inventory }) => {
    const nextInv = {
      tiers: { ...inventory.tiers },
      charges: { ...inventory.charges },
    };
    const tier = Math.max(1, Math.min(item.maxTier, Number(nextInv.tiers[powerupId]) || 1));
    const curCharges = Number(nextInv.charges[powerupId]) || 0;

    if (curCharges >= 1) {
      nextInv.charges[powerupId] = curCharges - 1;
      meta = { tier, autoBought: false, costPaid: 0, remainingCharges: nextInv.charges[powerupId] };
      return { coins, inventory: nextInv };
    }

    const price = getChargePrice(item, tier);
    if (coins < price) {
      const err = new Error(`Out of ${item.name} charges (need $${price}, have $${coins}).`);
      err.statusCode = 400;
      throw err;
    }
    const ammoGain = getAmmoPerBuy(item, tier);
    nextInv.charges[powerupId] = Math.max(0, ammoGain - 1);
    meta = {
      tier,
      autoBought: true,
      costPaid: price,
      ammoGain,
      remainingCharges: nextInv.charges[powerupId],
    };
    return { coins: coins - price, inventory: nextInv };
  });

  player.walletCoins = updatedUser.coins;
  player.inventory = updatedUser.inventory;
  emitWalletSync(player.userId, updatedUser);
  return meta;
}

function executeFlashDashTo(room, player, rawTx, rawTy, ignoreFlashWindow = false) {
  const m = room.match;
  if (!m || m.ended || m.transitioning || player.status !== 'alive') {
    return { ok: false, error: 'Cannot Flash Dash right now.' };
  }
  const now = Date.now();
  if (!ignoreFlashWindow && player.flashUntil <= now) {
    return { ok: false, error: 'Flash Dash is not active.' };
  }
  if (player.frozenUntil > now) {
    return { ok: false, error: 'Frozen by Cryo Pulse!' };
  }
  if (now - player.lastFlashAt < 140) {
    return { ok: false, error: 'Dash cooldown.' };
  }

  const tier =
    player.inventory && player.inventory.tiers ? Number(player.inventory.tiers.flash) || 1 : 1;
  const maxDist = tier === 1 ? 7 : tier === 2 ? 12 : 99;
  const tx = Math.max(0, Math.min(m.map.width - 1, Math.round(Number(rawTx))));
  const ty = Math.max(0, Math.min(m.map.height - 1, Math.round(Number(rawTy))));
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
    return { ok: false, error: 'Invalid target coordinates.' };
  }
  const dist = Math.abs(tx - player.x) + Math.abs(ty - player.y);
  if (dist > maxDist) {
    return { ok: false, error: `Target too far (max ${maxDist} tiles).` };
  }
  const tile = m.map.grid[ty][tx];
  if (tile === 1 || tile === 5) {
    return { ok: false, error: 'Cannot dash into a stone pillar or chasm.' };
  }

  const fromX = player.x;
  const fromY = player.y;
  const dx = tx - fromX;
  const dy = ty - fromY;
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx > 0) player.facing = 'E';
    else if (dx < 0) player.facing = 'W';
  } else if (dy > 0) {
    player.facing = 'S';
  } else if (dy < 0) {
    player.facing = 'N';
  }

  player.lastFlashAt = now;
  player.x = tx;
  player.y = ty;
  player.tileEnteredAt = now;
  if (tier >= 2) {
    player.actionHistory = [];
  }

  io.to(`room:${room.code}`).emit('player_flashed', {
    userId: player.userId,
    username: player.username,
    fromX,
    fromY,
    toX: tx,
    toY: ty,
    tier,
    flashUntil: player.flashUntil,
  });

  const enterRes = resolveTileEnter(room, player);
  broadcastMatchState(room);
  if (enterRes.eliminated || enterRes.escaped) checkStageCompletion(room);
  return { ok: true, toX: tx, toY: ty, escaped: enterRes.escaped };
}

function executeUsePowerup(room, player, payload = {}) {
  const m = room.match;
  if (!m || m.ended || m.transitioning) {
    return { ok: false, error: 'Match not active.' };
  }
  const powerupId = String(payload.powerupId || payload.id || '').trim();
  const now = Date.now();

  if (player.status === 'ghost' && powerupId !== 'life') {
    return { ok: false, error: 'Only Revival Heart can be used while eliminated.' };
  }
  if (player.status === 'escaped') {
    return { ok: false, error: 'Already escaped this cavern.' };
  }

  const meta = consumeOrAutoBuyPowerup(player, powerupId);
  const tier = meta.tier;

  if (powerupId === 'bullets') {
    const dir = DIRS[String(payload.dir || '').toUpperCase()]
      ? String(payload.dir).toUpperCase()
      : player.facing || 'E';
    player.facing = dir;
    const d = DIRS[dir];
    const perpX = d.dy !== 0 ? 1 : 0;
    const perpY = d.dx !== 0 ? 1 : 0;

    const addProj = (sx, sy, vx, vy) => {
      m.projectiles.push({
        id: `pr_${crypto.randomBytes(4).toString('hex')}`,
        ownerId: player.userId,
        ownerUsername: player.username,
        x: sx,
        y: sy,
        dx: vx,
        dy: vy,
        dmg: 1,
        tier,
        distLeft: tier === 1 ? 10 : tier === 2 ? 12 : 14,
      });
    };

    addProj(player.x + d.dx * 0.25, player.y + d.dy * 0.25, d.dx, d.dy);
    if (tier === 2) {
      const fx = Math.round(player.x + perpX);
      const fy = Math.round(player.y + perpY);
      if (fx >= 0 && fx < m.map.width && fy >= 0 && fy < m.map.height && m.map.grid[fy][fx] !== 1) {
        addProj(fx + d.dx * 0.25, fy + d.dy * 0.25, d.dx, d.dy);
      }
    } else if (tier >= 3) {
      addProj(player.x + d.dx * 0.2, player.y + d.dy * 0.2, d.dx * 0.92 + perpX * 0.38, d.dy * 0.92 + perpY * 0.38);
      addProj(player.x + d.dx * 0.2, player.y + d.dy * 0.2, d.dx * 0.92 - perpX * 0.38, d.dy * 0.92 - perpY * 0.38);
    }

    io.to(`room:${room.code}`).emit('projectile_fired', {
      ownerId: player.userId,
      username: player.username,
      x: player.x,
      y: player.y,
      dir,
      tier,
    });
  } else if (powerupId === 'flash') {
    const durationMs = tier === 1 ? 2000 : tier === 2 ? 3000 : 4000;
    player.flashUntil = now + durationMs;
    player.tileEnteredAt = now;
    if (tier >= 2) player.actionHistory = [];
    io.to(`room:${room.code}`).emit('flash_activated', {
      userId: player.userId,
      username: player.username,
      durationMs,
      expiresAt: player.flashUntil,
      tier,
    });
    if (payload.tx != null && payload.ty != null) {
      return {
        ...executeFlashDashTo(room, player, payload.tx, payload.ty, true),
        meta,
      };
    }
  } else if (powerupId === 'invisible') {
    const durationMs = tier === 1 ? 5000 : tier === 2 ? 7500 : 10000;
    player.invisibleUntil = now + durationMs;
    io.to(`room:${room.code}`).emit('cloak_activated', {
      userId: player.userId,
      durationMs,
      expiresAt: player.invisibleUntil,
      tier,
    });
  } else if (powerupId === 'guard') {
    const durationMs = tier === 1 ? 5000 : tier === 2 ? 7500 : 10000;
    player.guardUntil = now + durationMs;
    player.tileEnteredAt = now;
    io.to(`room:${room.code}`).emit('guard_activated', {
      userId: player.userId,
      username: player.username,
      durationMs,
      expiresAt: player.guardUntil,
      tier,
    });
  } else if (powerupId === 'bomb') {
    const mode = payload.mode === 'throw' || payload.tx != null ? 'throw' : 'drop';
    const maxThrowDist = tier === 1 ? 4 : tier === 2 ? 6 : 9;
    let bx = player.x;
    let by = player.y;

    if (mode === 'throw') {
      if (payload.tx != null && payload.ty != null && Number.isFinite(Number(payload.tx)) && Number.isFinite(Number(payload.ty))) {
        const rawTx = Math.max(0, Math.min(m.map.width - 1, Math.round(Number(payload.tx))));
        const rawTy = Math.max(0, Math.min(m.map.height - 1, Math.round(Number(payload.ty))));
        const ddx = rawTx - player.x;
        const ddy = rawTy - player.y;
        const manhattan = Math.abs(ddx) + Math.abs(ddy);
        if (manhattan > maxThrowDist && manhattan > 0) {
          bx = Math.max(0, Math.min(m.map.width - 1, Math.round(player.x + (ddx / manhattan) * maxThrowDist)));
          by = Math.max(0, Math.min(m.map.height - 1, Math.round(player.y + (ddy / manhattan) * maxThrowDist)));
        } else {
          bx = rawTx;
          by = rawTy;
        }
        if (m.map.grid[by][bx] === 1) {
          bx = player.x;
          by = player.y;
        }
      } else {
        const dir = DIRS[String(payload.dir || '').toUpperCase()]
          ? String(payload.dir).toUpperCase()
          : player.facing || 'E';
        player.facing = dir;
        const d = DIRS[dir];
        for (let step = 1; step <= maxThrowDist; step += 1) {
          const cx = player.x + d.dx * step;
          const cy = player.y + d.dy * step;
          if (cx < 0 || cx >= m.map.width || cy < 0 || cy >= m.map.height || m.map.grid[cy][cx] === 1) {
            break;
          }
          bx = cx;
          by = cy;
        }
      }
    }

    const fuseMs = mode === 'throw' ? 650 : tier === 1 ? 1500 : tier === 2 ? 1300 : 1150;
    const travelMs = mode === 'throw' ? 240 : 0;
    const bombObj = {
      id: `bmb_${crypto.randomBytes(4).toString('hex')}`,
      ownerId: player.userId,
      ownerUsername: player.username,
      mode,
      tier,
      fromX: player.x,
      fromY: player.y,
      x: bx,
      y: by,
      placedAt: now,
      landedAt: now + travelMs,
      detonateAt: now + fuseMs,
    };
    m.bombs.push(bombObj);
    io.to(`room:${room.code}`).emit('bomb_placed', bombObj);
  } else if (powerupId === 'magnet') {
    const pullRadius = tier === 1 ? 4 : tier === 2 ? 7 : 99;
    const magnetMs = tier === 1 ? 5000 : tier === 2 ? 7500 : 10000;
    player.magnetUntil = now + magnetMs;
    player.magnetRadius = pullRadius;
    const collectedIds = [];

    for (const item of m.map.items || []) {
      if (item.collected) continue;
      if (item.type === 'life' && tier < 2) continue;
      if (item.type === 'crate' && tier < 3) continue;
      const d = Math.abs(item.x - player.x) + Math.abs(item.y - player.y);
      if (d <= pullRadius) {
        collectMapItem(room, player, item);
        collectedIds.push(item.id);
      }
    }
    for (const shard of m.map.shards || []) {
      if (shard.collected) continue;
      const d = Math.abs(shard.x - player.x) + Math.abs(shard.y - player.y);
      if (d <= pullRadius) {
        shard.collected = true;
        player.shards += 1;
        const shardPts = Math.round((m.activeModifiers.includes('rich_vein') ? 100 : 75) * m.levelCfg.scoreMult);
        player.score += shardPts;
        grantPlayerInventoryCharge(player, 'bullets', 3);
        collectedIds.push(shard.id);
        io.to(`room:${room.code}`).emit('shard_collected', {
          shardId: shard.id,
          userId: player.userId,
          username: player.username,
          points: shardPts,
          bulletsGained: 3,
          x: shard.x,
          y: shard.y,
        });
      }
    }

    io.to(`room:${room.code}`).emit('magnet_pulse', {
      userId: player.userId,
      x: player.x,
      y: player.y,
      radius: pullRadius,
      collectedCount: collectedIds.length,
    });
  } else if (powerupId === 'freeze') {
    const moverFreezeMs = 3500 + tier * 1500;
    const playerFreezeMs = 2000 + tier * 500;
    const playerRadius = 4 + tier;
    for (const mv of m.movers || []) {
      mv.frozenUntil = Math.max(mv.frozenUntil || 0, now + moverFreezeMs);
    }
    for (const other of m.players.values()) {
      if (other.userId === player.userId || other.status !== 'alive') continue;
      if (other.guardUntil > now) continue;
      const d = Math.abs(other.x - player.x) + Math.abs(other.y - player.y);
      if (d <= playerRadius) {
        other.frozenUntil = Math.max(other.frozenUntil || 0, now + playerFreezeMs);
        other.tileEnteredAt = now + playerFreezeMs;
      }
    }
    io.to(`room:${room.code}`).emit('freeze_pulse', {
      byUserId: player.userId,
      byUsername: player.username,
      x: player.x,
      y: player.y,
      radius: playerRadius,
      expiresAt: now + moverFreezeMs,
      tier,
    });
  } else if (powerupId === 'swap') {
    const maxSwapRange = tier === 1 ? 8 : tier === 2 ? 14 : 99;
    let bestTarget = null;
    let bestDist = Infinity;
    for (const other of m.players.values()) {
      if (other.userId === player.userId || other.status !== 'alive') continue;
      if (other.invisibleUntil > now || other.guardUntil > now) continue;
      const d = Math.abs(other.x - player.x) + Math.abs(other.y - player.y);
      if (d <= maxSwapRange && d < bestDist) {
        bestDist = d;
        bestTarget = other;
      }
    }

    const fromX = player.x;
    const fromY = player.y;
    if (bestTarget) {
      const toX = bestTarget.x;
      const toY = bestTarget.y;
      bestTarget.x = fromX;
      bestTarget.y = fromY;
      bestTarget.tileEnteredAt = now + 800;
      bestTarget.invulnUntil = Math.max(bestTarget.invulnUntil || 0, now + 900);
      player.x = toX;
      player.y = toY;
      player.tileEnteredAt = now + 1000;
      player.invulnUntil = Math.max(player.invulnUntil || 0, now + 1200);
      player.actionHistory = [];
      io.to(`room:${room.code}`).emit('phase_swap', {
        userId: player.userId,
        targetUserId: bestTarget.userId,
        fromX,
        fromY,
        toX,
        toY,
      });
      const enterRes = resolveTileEnter(room, player);
      if (enterRes.eliminated || enterRes.escaped) checkStageCompletion(room);
    } else {
      // Solo fallback: phase surge ahead along open floor & reset move memory
      const d = DIRS[player.facing || 'E'];
      let destX = player.x;
      let destY = player.y;
      for (let s = 1; s <= 3 + tier; s += 1) {
        const cx = player.x + d.dx * s;
        const cy = player.y + d.dy * s;
        if (cx < 0 || cx >= m.map.width || cy < 0 || cy >= m.map.height) break;
        if (m.map.grid[cy][cx] !== 1 && m.map.grid[cy][cx] !== 5) {
          destX = cx;
          destY = cy;
        }
      }
      player.x = destX;
      player.y = destY;
      player.tileEnteredAt = now + 1000;
      player.actionHistory = [];
      io.to(`room:${room.code}`).emit('phase_swap', {
        userId: player.userId,
        targetUserId: null,
        fromX,
        fromY,
        toX: destX,
        toY: destY,
      });
      const enterRes = resolveTileEnter(room, player);
      if (enterRes.eliminated || enterRes.escaped) checkStageCompletion(room);
    }
  } else if (powerupId === 'life') {
    if (player.status === 'ghost') {
      reviveGhostPlayer(room, player, player.x, player.y, 'Revival Heart');
    } else {
      player.lives = Math.min(5, (player.lives || 1) + 1);
      player.hp = player.maxHp || 3;
      player.tileEnteredAt = Math.max(player.tileEnteredAt, now + 900);
      io.to(`room:${room.code}`).emit('life_gained', {
        userId: player.userId,
        username: player.username,
        lives: player.lives,
        x: player.x,
        y: player.y,
      });
    }
  }

  broadcastMatchState(room);
  return { ok: true, powerupId, meta };
}

function getBombBlastCells(bomb, width, height) {
  const cells = [];
  const range = bomb.tier >= 3 ? 2 : 1;
  for (let dy = -range; dy <= range; dy += 1) {
    for (let dx = -range; dx <= range; dx += 1) {
      if (bomb.tier === 1 && Math.abs(dx) + Math.abs(dy) > 1) continue;
      if (bomb.tier >= 3 && Math.abs(dx) + Math.abs(dy) > 2 && (Math.abs(dx) === 2 && Math.abs(dy) === 2)) continue;
      const cx = bomb.x + dx;
      const cy = bomb.y + dy;
      if (cx >= 0 && cx < width && cy >= 0 && cy < height) {
        cells.push({ x: cx, y: cy });
      }
    }
  }
  return cells;
}

function stepProjectiles(room, tickNow) {
  const m = room.match;
  if (!m || !Array.isArray(m.projectiles) || m.projectiles.length === 0) return false;
  let dirty = false;
  const remaining = [];

  for (const pr of m.projectiles) {
    let alive = true;
    const steps = 2;
    const stepSize = 0.45;
    for (let s = 0; s < steps && alive; s += 1) {
      pr.x += pr.dx * stepSize;
      pr.y += pr.dy * stepSize;
      pr.distLeft -= stepSize;
      dirty = true;

      const gx = Math.round(pr.x);
      const gy = Math.round(pr.y);
      if (
        pr.distLeft <= 0 ||
        gx < 0 ||
        gx >= m.map.width ||
        gy < 0 ||
        gy >= m.map.height ||
        m.map.grid[gy][gx] === 1
      ) {
        alive = false;
        break;
      }

      // Check Stalker monster hit (2 bullet hits kill a Stalker)
      for (const mv of m.movers || []) {
        if (mv.kind === 'stalker' && mv.hp > 0 && mv.x === gx && mv.y === gy) {
          mv.hp -= 1;
          alive = false;
          const shooter = m.players.get(pr.ownerId) || null;
          if (mv.hp <= 0) {
            if (shooter) {
              shooter.score += 100;
              shooter.eliminations = (shooter.eliminations || 0) + 1;
              creditPlayerCoins(shooter, 35);
            }
            io.to(`room:${room.code}`).emit('mover_destroyed', {
              moverId: mv.id,
              kind: mv.kind,
              x: mv.x,
              y: mv.y,
              byUserId: shooter ? shooter.userId : null,
            });
          } else {
            mv.stunUntil = tickNow + 450;
          }
          break;
        }
      }
      if (!alive) break;

      // Check enemy operative hit (3 bullet hits kill)
      for (const target of m.players.values()) {
        if (target.userId === pr.ownerId || target.status !== 'alive') continue;
        if (target.x === gx && target.y === gy) {
          alive = false;
          const shooter = m.players.get(pr.ownerId) || null;
          const res = damageOrEliminatePlayer(room, target, {
            dmg: pr.dmg || 1,
            source: 'bullet',
            reasonText: `Eliminated by ${pr.ownerUsername}'s Pulse Blaster!`,
            eventName: 'bullet_kill',
            attacker: shooter,
            extraPayload: { kind: 'bullet' },
          });
          if (res.eliminated) {
            checkStageCompletion(room);
          }
          break;
        }
      }
    }
    if (alive) remaining.push(pr);
  }

  m.movers = (m.movers || []).filter((mv) => mv.hp > 0);
  m.projectiles = remaining;
  return dirty;
}

function stepBombs(room, tickNow) {
  const m = room.match;
  if (!m || !Array.isArray(m.bombs) || m.bombs.length === 0) return false;
  const remaining = [];
  const detonated = [];
  for (const b of m.bombs) {
    if (tickNow >= b.detonateAt) detonated.push(b);
    else remaining.push(b);
  }
  if (detonated.length === 0) return false;
  m.bombs = remaining;

  for (const b of detonated) {
    const cells = getBombBlastCells(b, m.map.width, m.map.height);
    const cellSet = new Set(cells.map((c) => `${c.x},${c.y}`));
    const owner = m.players.get(b.ownerId) || null;
    io.to(`room:${room.code}`).emit('bomb_exploded', {
      id: b.id,
      ownerId: b.ownerId,
      x: b.x,
      y: b.y,
      tier: b.tier,
      cells,
    });

    // Destroy Stalkers and stun saws in blast radius
    for (const mv of m.movers || []) {
      if (cellSet.has(`${mv.x},${mv.y}`)) {
        if (mv.kind === 'stalker') {
          mv.hp = 0;
          if (owner) {
            owner.score += 100;
            creditPlayerCoins(owner, 35);
          }
          io.to(`room:${room.code}`).emit('mover_destroyed', {
            moverId: mv.id,
            kind: mv.kind,
            x: mv.x,
            y: mv.y,
            byUserId: owner ? owner.userId : null,
          });
        } else {
          mv.stunUntil = tickNow + 1800;
        }
      }
    }

    // Damage any unguarded player in blast radius (instant lethal hit!)
    for (const p of m.players.values()) {
      if (p.status !== 'alive') continue;
      if (cellSet.has(`${p.x},${p.y}`)) {
        damageOrEliminatePlayer(room, p, {
          dmg: 99,
          source: 'bomb',
          reasonText: `Blasted by ${b.ownerUsername}'s Seismic Bomb!`,
          eventName: 'bomb_hit',
          attacker: owner && owner.userId !== p.userId ? owner : null,
          extraPayload: { kind: 'bomb', bombId: b.id },
        });
      }
    }
  }

  m.movers = (m.movers || []).filter((mv) => mv.hp > 0);
  checkStageCompletion(room);
  return true;
}

function stepMovers(room, tickNow) {
  const m = room.match;
  if (!m || !Array.isArray(m.movers) || m.movers.length === 0) return false;
  if (tickNow < m.hazardGraceUntil) return false;

  const { width, height, grid } = m.map;
  let dirty = false;

  for (const mv of m.movers) {
    if (mv.hp <= 0 || mv.frozenUntil > tickNow || mv.stunUntil > tickNow) continue;
    if (tickNow - mv.lastStepAt < mv.stepMs) continue;
    mv.lastStepAt = tickNow;
    dirty = true;

    if (mv.kind === 'stalker') {
      const targets = Array.from(m.players.values()).filter(
        (p) => p.status === 'alive' && p.invisibleUntil <= tickNow
      );
      if (targets.length > 0) {
        const target = targets.reduce((best, cur) =>
          Math.abs(cur.x - mv.x) + Math.abs(cur.y - mv.y) <
          Math.abs(best.x - mv.x) + Math.abs(best.y - mv.y)
            ? cur
            : best
        );
        const options = [];
        for (const d of Object.values(DIRS)) {
          const nx = mv.x + d.dx;
          const ny = mv.y + d.dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const tile = grid[ny][nx];
          if (tile === 1 || tile === 2 || tile === 5) continue;
          const dist = Math.abs(target.x - nx) + Math.abs(target.y - ny);
          options.push({ nx, ny, dx: d.dx, dy: d.dy, dist: dist + Math.random() * 0.4 });
        }
        if (options.length > 0) {
          options.sort((a, b) => a.dist - b.dist);
          mv.x = options[0].nx;
          mv.y = options[0].ny;
          mv.vx = options[0].dx;
          mv.vy = options[0].dy;
        }
      }
    } else {
      let nx = mv.x + mv.vx;
      let ny = mv.y + mv.vy;
      const blocked =
        nx < 0 ||
        nx >= width ||
        ny < 0 ||
        ny >= height ||
        grid[ny][nx] === 1 ||
        grid[ny][nx] === 2 ||
        grid[ny][nx] === 5;
      if (blocked) {
        mv.vx = -mv.vx;
        mv.vy = -mv.vy;
        nx = mv.x + mv.vx;
        ny = mv.y + mv.vy;
        if (
          nx >= 0 &&
          nx < width &&
          ny >= 0 &&
          ny < height &&
          grid[ny][nx] !== 1 &&
          grid[ny][nx] !== 2 &&
          grid[ny][nx] !== 5
        ) {
          mv.x = nx;
          mv.y = ny;
        }
      } else {
        mv.x = nx;
        mv.y = ny;
      }
    }

    for (const p of m.players.values()) {
      if (p.status === 'alive' && p.x === mv.x && p.y === mv.y) {
        damageOrEliminatePlayer(room, p, {
          dmg: 99,
          source: mv.kind,
          reasonText:
            mv.kind === 'saw'
              ? 'Shredded by Rolling Sawblade!'
              : mv.kind === 'stalker'
              ? 'Devoured by Subterranean Stalker!'
              : 'Incinerated by Magma Sweeper!',
          eventName: 'mover_hit',
          extraPayload: { kind: mv.kind, moverId: mv.id },
        });
      }
    }
  }

  checkStageCompletion(room);
  return dirty;
}

function stepAiBots(room) {
  const m = room.match;
  if (!m || m.ended || m.transitioning) return;
  const { map, memoryDepth, levelCfg, activeModifiers, hazards, movers } = m;
  const now = Date.now();
  const dangerCells = new Set(
    hazards.filter((h) => h.impactAt - now < 850).map((h) => `${h.x},${h.y}`)
  );
  if (now >= m.hazardGraceUntil && Array.isArray(movers)) {
    for (const mv of movers) {
      if (mv.hp > 0 && mv.frozenUntil <= now && mv.stunUntil <= now) {
        dangerCells.add(`${mv.x},${mv.y}`);
      }
    }
  }

  for (const bot of m.players.values()) {
    if (!bot.isBot || bot.status !== 'alive') continue;
    if (bot.frozenUntil > now) continue;

    let target = null;
    const pendingKeys = map.keys.filter((k) => !k.activated);
    if (pendingKeys.length > 0) {
      target = pendingKeys.reduce((best, cur) =>
        Math.abs(cur.x - bot.x) + Math.abs(cur.y - bot.y) <
        Math.abs(best.x - bot.x) + Math.abs(best.y - bot.y)
          ? cur
          : best
      );
    } else if (map.portals.length > 0) {
      if (levelCfg.shiftingPortals) {
        target = map.portals[m.activePortalIndex % map.portals.length];
      } else {
        target = map.portals.reduce((best, cur) =>
          Math.abs(cur.x - bot.x) + Math.abs(cur.y - bot.y) <
          Math.abs(best.x - bot.x) + Math.abs(best.y - bot.y)
            ? cur
            : best
        );
      }
    }

    const candidates = [];
    for (const dir of ['N', 'S', 'E', 'W']) {
      const nx = bot.x + DIRS[dir].dx;
      const ny = bot.y + DIRS[dir].dy;
      if (nx < 0 || nx >= map.width || ny < 0 || ny >= map.height) continue;
      const tile = map.grid[ny][nx];
      if (tile === 1 || tile === 5) continue;
      const viol = checkMoveViolation(
        bot.actionHistory,
        dir,
        memoryDepth,
        activeModifiers,
        levelCfg.deepEcho
      );
      if (viol.violated) continue;

      const dist = target ? Math.abs(target.x - nx) + Math.abs(target.y - ny) : 0;
      const hazardPenalty = dangerCells.has(`${nx},${ny}`) ? 40 : 0;
      const crumblePenalty = tile === 4 ? 2 : 0;
      candidates.push({ dir, score: dist + hazardPenalty + crumblePenalty + Math.random() * 1.4 });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => a.score - b.score);
      executePlayerMove(room, bot, candidates[0].dir);
    }
  }
}

function startLevelStage(room, levelNumber, isFirstStage = true) {
  if (room.match) {
    clearMatchTimers(room.match);
  }
  const { active } = computeActiveModifiers(room);
  const levelCfg = getLevelConfig(levelNumber, room.memoryDepth, active, {
    customMaxDwellMs: room.customMaxDwellMs,
    requireKeys: room.requireKeys,
  });
  const map = generateCavernMap(levelCfg, active);
  const movers = spawnMoversForLevel(map, levelCfg);
  const now = Date.now();
  const spawnGraceMs = levelCfg.maxDwellMs < 1200 ? 150 : 1400;
  const baseLives = Math.max(1, Math.min(5, Number(room.startingLives) || 2));

  const existingPlayers = !isFirstStage && room.match ? room.match.players : null;
  const players = new Map();
  let idx = 0;

  for (const member of room.members.values()) {
    const sp = map.spawns[idx % map.spawns.length];
    idx += 1;
    const prev = existingPlayers ? existingPlayers.get(member.userId) : null;
    const freshUser = !member.isBot ? db.getUserById(member.userId) : null;

    players.set(member.userId, {
      userId: member.userId,
      username: member.username,
      avatarId: member.avatarId,
      isBot: Boolean(member.isBot),
      x: sp.x,
      y: sp.y,
      facing: 'E',
      status: 'alive',
      score: prev ? prev.score : 0,
      streak: 0,
      maxStreak: prev ? prev.maxStreak : 0,
      shards: prev ? prev.shards : 0,
      shields: prev ? prev.shields : 0,
      hp: 3,
      maxHp: 3,
      lives: prev && prev.lives > 0 ? prev.lives : baseLives,
      coinsCollected: prev ? prev.coinsCollected : 0,
      eliminations: prev ? prev.eliminations || 0 : 0,
      walletCoins: freshUser ? freshUser.coins : 0,
      inventory: freshUser ? freshUser.inventory : db.getDefaultInventory(),
      guardUntil: 0,
      invisibleUntil: 0,
      flashUntil: 0,
      frozenUntil: 0,
      invulnUntil: 0,
      magnetUntil: 0,
      magnetRadius: 4,
      firstFinishes: prev ? prev.firstFinishes : 0,
      actionHistory: [],
      tileEnteredAt: now + spawnGraceMs,
      lastMoveAt: 0,
      lastFlashAt: 0,
      lastDecoyAt: 0,
      lastPingAt: 0,
      lastSkyDropAt: 0,
      eliminatedReason: null,
    });
  }

  const prevStartedAt = !isFirstStage && room.match ? room.match.matchStartedAt : now;
  const hazardGraceMs = levelCfg.maxDwellMs < 1200 ? 60000 : 2200;

  room.state = 'match';
  room.match = {
    level: levelCfg.level,
    levelCfg,
    startingLives: baseLives,
    matchStartedAt: prevStartedAt,
    stageStartedAt: now,
    stageDeadlineAt: now + levelCfg.durationSec * 1000,
    memoryDepth: levelCfg.memoryDepth,
    activeModifiers: active,
    activePortalIndex: 0,
    lastPortalShiftAt: now,
    lastSkyAt: now,
    lastGroundAt: now,
    lastBotStepAt: now,
    lastTimerSecSent: levelCfg.durationSec,
    hazardGraceUntil: now + hazardGraceMs,
    hurryUpActive: false,
    firstEscapeeName: null,
    map,
    players,
    hazards: [],
    movers,
    bombs: [],
    projectiles: [],
    escapeCount: 0,
    ended: false,
    transitioning: false,
    tickTimer: null,
    nextStageTimer: null,
  };

  room.match.tickTimer = setInterval(() => {
    const m = room.match;
    if (!m || m.ended || m.transitioning) return;
    const tickNow = Date.now();
    let stateDirty = false;

    // 1. Check Stage Timeout
    if (tickNow >= m.stageDeadlineAt) {
      checkStageCompletionOnTimeout(room);
      return;
    }

    // 2a. Advance Projectiles (3-hit Pulse Blaster bolts)
    if (stepProjectiles(room, tickNow)) {
      stateDirty = true;
      if (!room.match || room.match.ended || room.match.transitioning) return;
    }

    // 2b. Detonate Maturing Bombs
    if (stepBombs(room, tickNow)) {
      stateDirty = true;
      if (!room.match || room.match.ended || room.match.transitioning) return;
    }

    // 2c. Advance Moving Lethal Entities (Saws, Stalkers, Sweepers)
    if (stepMovers(room, tickNow)) {
      stateDirty = true;
      if (!room.match || room.match.ended || room.match.transitioning) return;
    }

    // 2d. Active Magnet aura pull
    for (const p of m.players.values()) {
      if (p.status !== 'alive' || p.magnetUntil <= tickNow) continue;
      for (const item of m.map.items || []) {
        if (item.collected || item.type === 'life' || item.type === 'crate') continue;
        if (Math.abs(item.x - p.x) + Math.abs(item.y - p.y) <= (p.magnetRadius || 4)) {
          collectMapItem(room, p, item);
          stateDirty = true;
        }
      }
    }

    // 2e. Resolve maturing Sky & Ground Hazards
    const matured = [];
    const remainingHazards = [];
    for (const h of m.hazards) {
      if (tickNow >= h.impactAt) matured.push(h);
      else remainingHazards.push(h);
    }
    if (matured.length > 0) {
      m.hazards = remainingHazards;
      stateDirty = true;
      for (const h of matured) {
        io.to(`room:${room.code}`).emit('hazard_impact', {
          id: h.id,
          type: h.type,
          x: h.x,
          y: h.y,
        });
        for (const p of m.players.values()) {
          if (p.status === 'alive' && p.x === h.x && p.y === h.y) {
            damageOrEliminatePlayer(room, p, {
              dmg: 99,
              source: h.type,
              reasonText: h.type === 'sky' ? 'Crushed by sky boulder!' : 'Impaled by ground spikes!',
              eventName: 'hazard_hit',
              extraPayload: { kind: h.type },
            });
          }
        }
      }
      checkStageCompletion(room);
      if (!room.match || room.match.ended || room.match.transitioning) return;
    }

    // 3. Spawn new Sky & Ground Hazards after stage grace
    if (tickNow >= m.hazardGraceUntil) {
      const skyCd = m.hurryUpActive
        ? Math.max(550, Math.floor(m.levelCfg.skyIntervalMs * 0.55))
        : m.levelCfg.skyIntervalMs;
      if (tickNow - m.lastSkyAt >= skyCd) {
        m.lastSkyAt = tickNow;
        spawnHazardsForStage(room, 'sky', m.levelCfg.skyBatch, true);
        stateDirty = true;
      }

      const groundCd = m.hurryUpActive
        ? Math.max(650, Math.floor(m.levelCfg.groundIntervalMs * 0.6))
        : m.levelCfg.groundIntervalMs;
      if (tickNow - m.lastGroundAt >= groundCd) {
        m.lastGroundAt = tickNow;
        spawnHazardsForStage(room, 'ground', m.levelCfg.groundBatch, true);
        stateDirty = true;
      }
    }

    // 4. Stay-Still Sinkhole Swallow Check
    for (const p of m.players.values()) {
      if (p.status !== 'alive') continue;
      if (p.frozenUntil > tickNow || p.guardUntil > tickNow) continue;
      if (tickNow - p.tileEnteredAt >= m.levelCfg.maxDwellMs) {
        const res = damageOrEliminatePlayer(room, p, {
          dmg: 99,
          source: 'sinkhole',
          reasonText: 'Swallowed for standing still!',
          eventName: 'player_swallowed',
          extraPayload: { kind: 'sinkhole' },
        });
        stateDirty = true;
        if (res.eliminated) {
          checkStageCompletion(room);
          if (!room.match || room.match.ended || room.match.transitioning) return;
        }
      }
    }

    // 5. Shifting Exit Portals (Level 5)
    if (m.levelCfg.shiftingPortals && m.map.portals.length > 1) {
      if (tickNow - m.lastPortalShiftAt >= 10000) {
        m.lastPortalShiftAt = tickNow;
        m.activePortalIndex = (m.activePortalIndex + 1) % m.map.portals.length;
        stateDirty = true;
        io.to(`room:${room.code}`).emit('portal_shifted', {
          activePortalIndex: m.activePortalIndex,
        });
      }
    }

    // 6. AI Rival Bot Movement
    if (tickNow - m.lastBotStepAt >= 420) {
      m.lastBotStepAt = tickNow;
      stepAiBots(room);
      if (!room.match || room.match.ended || room.match.transitioning) return;
    }

    // 7. Broadcast timer/ticks
    const remSec = Math.max(0, Math.ceil((m.stageDeadlineAt - tickNow) / 1000));
    if (stateDirty) {
      broadcastMatchState(room);
    } else if (remSec !== m.lastTimerSecSent) {
      m.lastTimerSecSent = remSec;
      io.to(`room:${room.code}`).emit('match_timer', { remainingSec: remSec });
    }
  }, 100);

  syncMemberPresenceStatus(room);
  broadcastRoomsList();
  broadcastRoomState(room);
  emitToRoomMembersViewerScoped(room, isFirstStage ? 'match_started' : 'level_started');
}

function checkStageCompletionOnTimeout(room) {
  if (!room.match || room.match.ended || room.match.transitioning) return;
  for (const p of room.match.players.values()) {
    if (p.status === 'alive') {
      p.status = 'ghost';
      p.streak = 0;
      p.eliminatedReason = 'Cavern collapsed (time expired)';
    }
  }
  checkStageCompletion(room);
}

function launchMatch(room) {
  startLevelStage(room, room.startLevel || 1, true);
}

function leaveRoomForUser(socket, userId) {
  const live = onlineUsers.get(userId);
  const code = socket.data.roomCode || (live && live.roomCode);
  if (!code) return;

  socket.leave(`room:${code}`);
  socket.data.roomCode = null;

  const room = rooms.get(code);
  if (!room) {
    if (live) {
      live.roomCode = null;
      live.status = 'In Lobby';
    }
    broadcastPresence();
    return;
  }

  const stillHasSocketInRoom =
    live && Array.from(live.sockets).some((s) => s !== socket && s.data.roomCode === code);

  if (!stillHasSocketInRoom) {
    room.members.delete(userId);
    if (room.match && room.match.players.has(userId)) {
      const mp = room.match.players.get(userId);
      if (mp.status === 'alive') {
        mp.status = 'ghost';
        mp.eliminatedReason = 'disconnected';
      }
      checkStageCompletion(room);
    }

    if (live) {
      live.roomCode = null;
      live.status = 'In Lobby';
    }

    const remainingHumans = Array.from(room.members.values()).filter((m) => !m.isBot);
    if (remainingHumans.length === 0) {
      clearMatchTimers(room.match);
      rooms.delete(code);
    } else {
      if (room.hostUserId === userId) {
        room.hostUserId = remainingHumans[0].userId;
      }
      broadcastRoomState(room);
      if (room.state === 'match') broadcastMatchState(room);
    }
  }

  broadcastRoomsList();
  broadcastPresence();
}

// ---------------------------------------------------------------------------
// Socket.io Real-Time Handlers
// ---------------------------------------------------------------------------

io.on('connection', (socket) => {
  const cookies = parseCookies(socket.handshake.headers?.cookie);
  const rawToken = socket.handshake.auth?.token || cookies.echoes_token || '';
  const decoded = verifyToken(rawToken, TOKEN_SECRET);
  const user = decoded && decoded.userId ? db.getUserById(decoded.userId) : null;

  if (!user) {
    socket.emit('auth_error', { error: 'Invalid or expired session.' });
    socket.disconnect(true);
    return;
  }

  socket.data.userId = user.id;
  socket.data.username = user.username;
  socket.data.roomCode = null;

  db.touchLastSeen(user.id);

  let live = onlineUsers.get(user.id);
  if (!live) {
    live = {
      sockets: new Set(),
      status: 'In Lobby',
      roomCode: null,
      lastActiveAt: Date.now(),
    };
    onlineUsers.set(user.id, live);
  }
  live.sockets.add(socket);
  live.lastActiveAt = Date.now();
  if (live.status === 'Idle') live.status = live.roomCode ? live.status : 'In Lobby';

  socket.join('lounge');

  socket.emit('presence_snapshot', getPresencePayload());
  socket.emit('rooms_list', getPublicRoomsList());
  socket.emit('shop_catalog', { catalog: db.POWERUP_CATALOG });
  socket.emit('user_wallet_sync', { user });
  socket.emit('chat_history', { scope: 'lounge', messages: loungeChatHistory.slice(-40) });
  socket.emit('leaderboard_snapshot', {
    leaderboard: db.getOfficeLeaderboard(30),
    recentMatches: db.getRecentMatches(10),
  });
  broadcastPresence();

  socket.on('set_idle_state', (payload = {}) => {
    const entry = onlineUsers.get(user.id);
    if (!entry) return;
    if (entry.roomCode && rooms.has(entry.roomCode) && rooms.get(entry.roomCode).state === 'match') {
      return;
    }
    entry.status = payload.idle ? 'Idle' : 'In Lobby';
    broadcastPresence();
  });

  socket.on('list_rooms', (ack) => {
    const list = getPublicRoomsList();
    if (typeof ack === 'function') ack({ ok: true, rooms: list });
    else socket.emit('rooms_list', list);
  });

  socket.on('create_room', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    leaveRoomForUser(socket, user.id);

    const freshUser = db.getUserById(user.id) || user;
    const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
    const roomName = (rawName || `${freshUser.username}'s Expedition`).slice(0, 32);
    const memoryDepth = Number(payload.memoryDepth) === 2 ? 2 : 1;
    const startLevel = Math.max(1, Math.min(MAX_LEVEL, Number(payload.startLevel) || 1));
    const startingLives =
      payload.startingLives != null
        ? Math.max(1, Math.min(5, Number(payload.startingLives) || 2))
        : 2;
    const isPrivate = Boolean(payload.isPrivate);
    const code = generateRoomCode();

    const room = {
      code,
      name: roomName,
      isPrivate,
      memoryDepth,
      startLevel,
      startingLives,
      customMaxDwellMs: payload.maxDwellMs ? Number(payload.maxDwellMs) : null,
      requireKeys: payload.requireKeys === false ? false : true,
      transitionDelayMs: payload.transitionDelayMs ? Number(payload.transitionDelayMs) : 2000,
      state: 'lobby',
      hostUserId: freshUser.id,
      members: new Map(),
      chatHistory: [],
      match: null,
    };

    room.members.set(freshUser.id, {
      userId: freshUser.id,
      username: freshUser.username,
      avatarId: freshUser.avatar_id,
      isBot: false,
      x: Math.floor(LOBBY_WIDTH / 2),
      y: Math.floor(LOBBY_HEIGHT / 2),
      facing: 'E',
      emote: null,
      emoteAt: 0,
      votes: new Set(),
    });

    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.join(`room:${code}`);

    const entry = onlineUsers.get(freshUser.id);
    if (entry) {
      entry.roomCode = code;
      entry.status = 'In Lobby';
    }

    const roomState = serializeRoomState(room);
    broadcastRoomsList();
    broadcastPresence();
    broadcastRoomState(room);
    respond({ ok: true, room: roomState });
  });

  socket.on('join_room', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const code = String(payload.roomCode || '')
      .trim()
      .toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      respond({ ok: false, error: `Room "${code}" not found.` });
      return;
    }
    if (room.members.size >= 10 && !room.members.has(user.id)) {
      respond({ ok: false, error: 'Room is full (10/10 operatives).' });
      return;
    }

    if (socket.data.roomCode && socket.data.roomCode !== code) {
      leaveRoomForUser(socket, user.id);
    }

    const freshUser = db.getUserById(user.id) || user;
    if (!room.members.has(freshUser.id)) {
      const slot = room.members.size;
      room.members.set(freshUser.id, {
        userId: freshUser.id,
        username: freshUser.username,
        avatarId: freshUser.avatar_id,
        isBot: false,
        x: Math.max(1, Math.min(LOBBY_WIDTH - 2, 3 + (slot % 9))),
        y: Math.max(1, Math.min(LOBBY_HEIGHT - 2, 2 + Math.floor(slot / 3))),
        facing: 'E',
        emote: null,
        emoteAt: 0,
        votes: new Set(),
      });
    }

    if (room.state === 'match' && room.match && !room.match.players.has(freshUser.id)) {
      room.match.players.set(freshUser.id, {
        userId: freshUser.id,
        username: freshUser.username,
        avatarId: freshUser.avatar_id,
        isBot: false,
        x: Math.floor(room.match.map.width / 2),
        y: Math.floor(room.match.map.height / 2),
        facing: 'E',
        status: 'ghost',
        score: 0,
        streak: 0,
        maxStreak: 0,
        shards: 0,
        shields: 0,
        hp: 0,
        maxHp: 3,
        lives: 0,
        coinsCollected: 0,
        eliminations: 0,
        walletCoins: freshUser.coins,
        inventory: freshUser.inventory,
        guardUntil: 0,
        invisibleUntil: 0,
        flashUntil: 0,
        frozenUntil: 0,
        invulnUntil: 0,
        magnetUntil: 0,
        magnetRadius: 4,
        firstFinishes: 0,
        actionHistory: [],
        tileEnteredAt: Date.now(),
        lastMoveAt: 0,
        lastFlashAt: 0,
        lastDecoyAt: 0,
        lastPingAt: 0,
        lastSkyDropAt: 0,
        eliminatedReason: 'late_spectator',
      });
    }

    socket.data.roomCode = code;
    socket.join(`room:${code}`);

    const entry = onlineUsers.get(freshUser.id);
    if (entry) {
      entry.roomCode = code;
      entry.status = room.state === 'match' ? 'In Match' : 'In Lobby';
    }

    const roomState = serializeRoomState(room);
    const matchState = room.state === 'match' ? serializeMatchState(room, freshUser.id) : null;
    broadcastRoomsList();
    broadcastPresence();
    broadcastRoomState(room);
    if (matchState) broadcastMatchState(room);
    respond({ ok: true, room: roomState, match: matchState });
  });

  socket.on('leave_room', (ack) => {
    leaveRoomForUser(socket, user.id);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('set_room_config', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostUserId !== user.id || room.state !== 'lobby') {
      respond({ ok: false, error: 'Only the host can configure the room in lobby.' });
      return;
    }
    if (payload.memoryDepth !== undefined) {
      room.memoryDepth = Number(payload.memoryDepth) === 2 ? 2 : 1;
    }
    if (payload.startLevel !== undefined) {
      room.startLevel = Math.max(1, Math.min(MAX_LEVEL, Number(payload.startLevel) || 1));
    }
    if (payload.startingLives !== undefined) {
      room.startingLives = Math.max(1, Math.min(5, Number(payload.startingLives) || 2));
    }
    if (payload.isPrivate !== undefined) {
      room.isPrivate = Boolean(payload.isPrivate);
    }
    broadcastRoomsList();
    broadcastRoomState(room);
    respond({ ok: true, room: serializeRoomState(room) });
  });

  socket.on('add_bot', (_payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostUserId !== user.id || room.state !== 'lobby') {
      respond({ ok: false, error: 'Only the host can add rival bots in the lobby.' });
      return;
    }
    const existingBots = Array.from(room.members.values()).filter((m) => m.isBot);
    if (existingBots.length >= BOT_PROFILES.length || room.members.size >= 10) {
      respond({ ok: false, error: 'Maximum rival bots reached.' });
      return;
    }
    const nextBot = BOT_PROFILES.find((bp) => !room.members.has(bp.userId));
    if (!nextBot) {
      respond({ ok: false, error: 'No more bot profiles available.' });
      return;
    }
    const slot = room.members.size;
    room.members.set(nextBot.userId, {
      userId: nextBot.userId,
      username: nextBot.username,
      avatarId: nextBot.avatarId,
      isBot: true,
      x: Math.max(1, Math.min(LOBBY_WIDTH - 2, 2 + (slot % 10))),
      y: Math.max(1, Math.min(LOBBY_HEIGHT - 2, 2 + Math.floor(slot / 3))),
      facing: 'W',
      emote: null,
      emoteAt: 0,
      votes: new Set(),
    });
    const serialized = serializeRoomState(room);
    broadcastRoomsList();
    broadcastRoomState(room);
    respond({ ok: true, room: serialized });
  });

  socket.on('remove_bot', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostUserId !== user.id || room.state !== 'lobby') {
      respond({ ok: false, error: 'Only the host can remove rival bots in the lobby.' });
      return;
    }
    const botId = payload.botId
      ? Number(payload.botId)
      : (() => {
          const bots = Array.from(room.members.values()).filter((m) => m.isBot);
          return bots.length > 0 ? bots[bots.length - 1].userId : null;
        })();
    if (botId === null || !room.members.has(botId)) {
      respond({ ok: false, error: 'No rival bots to remove.' });
      return;
    }
    room.members.delete(botId);
    const serialized = serializeRoomState(room);
    broadcastRoomsList();
    broadcastRoomState(room);
    respond({ ok: true, room: serialized });
  });

  socket.on('send_invite', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const targetUserId = Number(payload.targetUserId);
    const roomCode = String(payload.roomCode || socket.data.roomCode || '')
      .trim()
      .toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) {
      respond({ ok: false, error: 'Join or create a room before inviting coworkers.' });
      return;
    }
    const targetLive = onlineUsers.get(targetUserId);
    if (!targetLive || targetLive.sockets.size === 0) {
      respond({ ok: false, error: 'Coworker is currently offline.' });
      return;
    }
    const sender = db.getUserById(user.id) || user;
    const invitePayload = {
      roomCode: room.code,
      roomName: room.name,
      memoryDepth: room.memoryDepth,
      fromUserId: sender.id,
      fromUsername: sender.username,
      fromAvatarId: sender.avatar_id,
      sentAt: new Date().toISOString(),
    };
    for (const targetSocket of targetLive.sockets) {
      targetSocket.emit('room_invite', invitePayload);
    }
    respond({ ok: true });
  });

  socket.on('lobby_move', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'lobby') return;
    const member = room.members.get(user.id);
    if (!member) return;

    if (payload.dir && DIRS[payload.dir]) {
      const d = DIRS[payload.dir];
      member.x = Math.max(0, Math.min(LOBBY_WIDTH - 1, member.x + d.dx));
      member.y = Math.max(0, Math.min(LOBBY_HEIGHT - 1, member.y + d.dy));
      member.facing = payload.dir;
    } else if (Number.isInteger(payload.x) && Number.isInteger(payload.y)) {
      const nx = Math.max(0, Math.min(LOBBY_WIDTH - 1, payload.x));
      const ny = Math.max(0, Math.min(LOBBY_HEIGHT - 1, payload.y));
      const dx = nx - member.x;
      const dy = ny - member.y;
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > 0) member.facing = 'E';
        else if (dx < 0) member.facing = 'W';
      } else {
        if (dy > 0) member.facing = 'S';
        else if (dy < 0) member.facing = 'N';
      }
      member.x = nx;
      member.y = ny;
    }
    broadcastRoomState(room);
  });

  socket.on('lobby_emote', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'lobby') return;
    const member = room.members.get(user.id);
    if (!member) return;
    const emote = String(payload.emote || '');
    if (!ALLOWED_EMOTES.includes(emote)) return;

    member.emote = emote;
    member.emoteAt = Date.now();
    broadcastRoomState(room);
    io.to(`room:${room.code}`).emit('player_emote', {
      userId: user.id,
      username: member.username,
      emote,
    });
  });

  socket.on('lobby_vote_modifier', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'lobby') {
      respond({ ok: false });
      return;
    }
    const member = room.members.get(user.id);
    if (!member) {
      respond({ ok: false });
      return;
    }
    const modId = String(payload.modifierId || '');
    if (!MODIFIERS[modId]) {
      respond({ ok: false });
      return;
    }

    if (member.votes.has(modId)) member.votes.delete(modId);
    else member.votes.add(modId);
    const serialized = serializeRoomState(room);
    io.to(`room:${room.code}`).emit('room_state', serialized);
    respond({ ok: true, room: serialized });
  });

  socket.on('start_match', (ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room) {
      respond({ ok: false, error: 'Not in a room.' });
      return;
    }
    if (room.hostUserId !== user.id) {
      respond({ ok: false, error: 'Only the room host can launch the expedition.' });
      return;
    }
    if (room.state === 'match' && room.match && !room.match.ended) {
      respond({ ok: false, error: 'Match already in progress.' });
      return;
    }
    launchMatch(room);
    respond({ ok: true });
  });

  socket.on('return_to_lobby', (ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room) {
      respond({ ok: false, error: 'Not in a room.' });
      return;
    }
    if (room.hostUserId !== user.id) {
      respond({ ok: false, error: 'Only the host can return the squad to the lobby.' });
      return;
    }
    clearMatchTimers(room.match);
    room.match = null;
    room.state = 'lobby';
    syncMemberPresenceStatus(room);
    broadcastRoomsList();
    broadcastRoomState(room);
    io.to(`room:${room.code}`).emit('returned_to_lobby', serializeRoomState(room));
    respond({ ok: true });
  });

  socket.on('player_move', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'match' || !room.match || room.match.ended || room.match.transitioning) {
      respond({ ok: false, error: 'No active match.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player || player.status !== 'alive') {
      respond({ ok: false, error: 'Only living operatives can move.' });
      return;
    }

    const dir = String(payload.dir || '').toUpperCase();
    const res = executePlayerMove(room, player, dir);
    if (res.portalLockedHint) {
      socket.emit('portal_locked_hint', {
        message: !room.match.map.portalsUnlocked
          ? 'Activate all Relay Key Switches to unseal Exit Portals!'
          : 'This portal shifted dormant — sprint to the glowing Exit Portal!',
      });
    }
    respond(res);
  });

  socket.on('shop_buy', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    try {
      const result = handleShopPurchase(user.id, payload);
      respond({
        ok: true,
        user: result.user,
        purchase: result.purchase,
        revived: result.revived,
      });
    } catch (err) {
      respond({ ok: false, error: err.message || 'Purchase failed.' });
    }
  });

  socket.on('use_powerup', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'match' || !room.match || room.match.ended || room.match.transitioning) {
      respond({ ok: false, error: 'No active match.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player) {
      respond({ ok: false, error: 'Not in current match.' });
      return;
    }
    try {
      const res = executeUsePowerup(room, player, payload);
      respond(res);
    } catch (err) {
      respond({ ok: false, error: err.message || 'Power-up activation failed.' });
    }
  });

  socket.on('flash_dash_to', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'match' || !room.match || room.match.ended || room.match.transitioning) {
      respond({ ok: false, error: 'No active match.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player || player.status !== 'alive') {
      respond({ ok: false, error: 'Only living operatives can Flash Dash.' });
      return;
    }
    const res = executeFlashDashTo(room, player, payload.x, payload.y, false);
    if (res.portalLockedHint) {
      socket.emit('portal_locked_hint', {
        message: 'Activate all Relay Key Switches to unseal Exit Portals!',
      });
    }
    respond(res);
  });

  socket.on('ghost_claim_life', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'match' || !room.match || room.match.ended || room.match.transitioning) {
      respond({ ok: false, error: 'Match not active.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player || player.status !== 'ghost') {
      respond({ ok: false, error: 'Only eliminated ghosts can claim a map Life Heart.' });
      return;
    }
    const items = room.match.map.items || [];
    const target = items.find((it) => {
      if (it.collected || it.type !== 'life') return false;
      if (payload.itemId && it.id === payload.itemId) return true;
      if (payload.x != null && payload.y != null) {
        return it.x === Number(payload.x) && it.y === Number(payload.y);
      }
      return false;
    });
    if (!target) {
      respond({ ok: false, error: 'No unclaimed Life Heart on that tile.' });
      return;
    }
    target.collected = true;
    const revived = reviveGhostPlayer(room, player, target.x, target.y, 'Collected Map Life Heart!');
    io.to(`room:${room.code}`).emit('item_collected', {
      itemId: target.id,
      type: 'life',
      x: target.x,
      y: target.y,
      userId: player.userId,
      username: player.username,
      value: 1,
      rewardSummary: 'Ghost Revived!',
    });
    broadcastMatchState(room);
    respond({ ok: revived, itemId: target.id, x: target.x, y: target.y });
  });

  socket.on('spectator_decoy', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'match' || !room.match || room.match.ended) {
      respond({ ok: false, error: 'Match not active.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player || player.status !== 'ghost') {
      respond({ ok: false, error: 'Only eliminated ghosts can drop floor vibrations.' });
      return;
    }
    const now = Date.now();
    if (now - player.lastDecoyAt < 2500) {
      respond({ ok: false, error: 'Tremor cooldown active.' });
      return;
    }
    const x = Math.max(0, Math.min(room.match.map.width - 1, Number(payload.x) || 0));
    const y = Math.max(0, Math.min(room.match.map.height - 1, Number(payload.y) || 0));
    player.lastDecoyAt = now;

    io.to(`room:${room.code}`).emit('decoy_vibration', {
      x,
      y,
      byUserId: player.userId,
      byUsername: player.username,
      createdAt: now,
    });
    respond({ ok: true });
  });

  socket.on('spectator_sky_drop', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'match' || !room.match || room.match.ended || room.match.transitioning) {
      respond({ ok: false, error: 'Match not active.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player || player.status !== 'ghost') {
      respond({ ok: false, error: 'Only eliminated ghosts can drop sky boulders.' });
      return;
    }
    const now = Date.now();
    if (now - player.lastSkyDropAt < 5500) {
      respond({ ok: false, error: 'Sky boulder recharging (5.5s cooldown).' });
      return;
    }
    const x = Math.max(0, Math.min(room.match.map.width - 1, Number(payload.x) || 0));
    const y = Math.max(0, Math.min(room.match.map.height - 1, Number(payload.y) || 0));
    const tile = room.match.map.grid[y][x];
    if (tile === 1 || tile === 2) {
      respond({ ok: false, error: 'Cannot drop boulders onto pillars or portals.' });
      return;
    }
    player.lastSkyDropAt = now;

    const hazard = {
      id: `hz_ghost_${crypto.randomBytes(4).toString('hex')}`,
      type: 'sky',
      x,
      y,
      byUsername: player.username,
      spawnedAt: now,
      impactAt: now + 1300,
      warnMs: 1300,
    };
    room.match.hazards.push(hazard);
    io.to(`room:${room.code}`).emit('hazard_spawned', { hazards: [hazard] });
    broadcastMatchState(room);
    respond({ ok: true, hazard });
  });

  socket.on('spectator_ping', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'match' || !room.match || room.match.ended) {
      respond({ ok: false, error: 'Match not active.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player || player.status !== 'ghost') {
      respond({ ok: false, error: 'Only ghosts can send spectator pings.' });
      return;
    }
    const now = Date.now();
    if (now - player.lastPingAt < 3000) {
      respond({ ok: false, error: 'Ping cooldown active.' });
      return;
    }
    const presetId = String(payload.presetId || 'tremor');
    const label = SPECTATOR_PING_PRESETS[presetId];
    if (!label) {
      respond({ ok: false, error: 'Invalid ping preset.' });
      return;
    }
    const x = Math.max(0, Math.min(room.match.map.width - 1, Number(payload.x) || 0));
    const y = Math.max(0, Math.min(room.match.map.height - 1, Number(payload.y) || 0));
    player.lastPingAt = now;

    io.to(`room:${room.code}`).emit('spectator_ping_event', {
      x,
      y,
      presetId,
      label,
      byUserId: player.userId,
      byUsername: player.username,
      createdAt: now,
    });
    respond({ ok: true });
  });

  socket.on('chat_message', (payload = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!text) {
      respond({ ok: false, error: 'Empty message.' });
      return;
    }
    const cleanText = text.slice(0, 280);
    const room = socket.data.roomCode ? rooms.get(socket.data.roomCode) : null;
    const sender = db.getUserById(user.id) || user;

    const allUsers = db.listAllUsers();
    const userByLower = new Map(allUsers.map((u) => [u.username.toLowerCase(), u]));
    const mentionIds = new Set();
    const mentionNames = new Set();

    const regex = /@([A-Za-z0-9_-]{2,20})/g;
    let match;
    while ((match = regex.exec(cleanText)) !== null) {
      const handle = match[1].toLowerCase();
      if (handle === 'here' && room) {
        for (const m of room.members.values()) {
          if (!m.isBot) {
            mentionIds.add(m.userId);
            mentionNames.add(m.username);
          }
        }
      } else if (userByLower.has(handle)) {
        const target = userByLower.get(handle);
        mentionIds.add(target.id);
        mentionNames.add(target.username);
      }
    }

    const messageObj = {
      id: crypto.randomBytes(6).toString('hex'),
      scope: room ? 'room' : 'lounge',
      roomCode: room ? room.code : null,
      userId: sender.id,
      username: sender.username,
      avatarId: sender.avatar_id,
      text: cleanText,
      mentions: Array.from(mentionIds),
      mentionNames: Array.from(mentionNames),
      createdAt: new Date().toISOString(),
    };

    if (room) {
      room.chatHistory.push(messageObj);
      if (room.chatHistory.length > 80) room.chatHistory.shift();
      io.to(`room:${room.code}`).emit('chat_message', messageObj);
    } else {
      loungeChatHistory.push(messageObj);
      if (loungeChatHistory.length > 80) loungeChatHistory.shift();
      io.to('lounge').emit('chat_message', messageObj);
    }

    respond({ ok: true, message: messageObj });
  });

  socket.on('disconnect', () => {
    const entry = onlineUsers.get(user.id);
    if (entry) {
      entry.sockets.delete(socket);
    }

    leaveRoomForUser(socket, user.id);

    if (entry && entry.sockets.size === 0) {
      onlineUsers.delete(user.id);
      db.touchLastSeen(user.id);
      broadcastPresence();
    }
  });
});

// ---------------------------------------------------------------------------
// Startup Banner & Graceful Shutdown
// ---------------------------------------------------------------------------

function startServer(port = PORT, host = HOST) {
  return new Promise((resolve) => {
    httpServer.listen(port, host, () => {
      const addr = httpServer.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      const lanAddresses = host === '0.0.0.0' ? getLanAddresses() : [];
      console.log('');
      console.log('===============================================================');
      console.log('  ECHOES BENEATH — Self-Hosted Intranet Multiplayer Server');
      console.log('===============================================================');
      console.log(`  Bound Interface : ${host}:${boundPort}`);
      console.log(`  Local Access    : http://localhost:${boundPort}`);
      if (host === '0.0.0.0') {
        if (lanAddresses.length > 0) {
          for (const lan of lanAddresses) {
            console.log(`  Intranet (${lan.interface}) : http://${lan.address}:${boundPort}`);
          }
        } else {
          console.log(`  Intranet URL    : http://<YOUR_LAN_IP>:${boundPort}`);
        }
      } else {
        console.log('  Mode            : Local-Only (127.0.0.1) — safe for local testing & XAMPP Apache reverse proxy');
      }
      console.log(`  SQLite Database : ${db.DB_PATH} (${driverInfo.sqlite})`);
      console.log(`  Runtime Drivers : HTTP=${driverInfo.http} | WS=${driverInfo.realtime} | Auth=${driverInfo.passwordHash}`);
      console.log('===============================================================');
      console.log('');
      resolve({ httpServer, port: boundPort, lanAddresses });
    });
  });
}

if (require.main === module) {
  startServer();
}

module.exports = {
  app,
  httpServer,
  io,
  startServer,
  checkMoveViolation,
  generateCavernMap,
  isMapSolvable,
  getLevelConfig,
  _rooms: rooms,
};
