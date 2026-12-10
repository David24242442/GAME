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
  };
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

function serializeMatchState(room) {
  if (!room.match) return null;
  const m = room.match;
  const now = Date.now();
  const remainingSec = Math.max(0, Math.ceil((m.stageDeadlineAt - now) / 1000));

  const players = Array.from(m.players.values())
    .map((p) => ({
      userId: p.userId,
      username: p.username,
      avatarId: p.avatarId,
      isBot: Boolean(p.isBot),
      x: p.x,
      y: p.y,
      facing: p.facing,
      status: p.status,
      score: p.score,
      streak: p.streak,
      maxStreak: p.maxStreak,
      shards: p.shards,
      shields: p.shields,
      firstFinishes: p.firstFinishes,
      dwellMs: p.status === 'alive' ? Math.max(0, now - p.tileEnteredAt) : 0,
      actionHistory: p.actionHistory.slice(-8),
      eliminatedReason: p.eliminatedReason,
    }))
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
    width: m.map.width,
    height: m.map.height,
    grid: m.map.grid,
    portals: m.map.portals,
    keys: m.map.keys,
    portalsUnlocked: m.map.portalsUnlocked,
    shards: m.map.shards,
    powerups: m.map.powerups,
    hazards: m.hazards,
    hurryUpActive: m.hurryUpActive,
    remainingSec,
    ended: m.ended,
    transitioning: m.transitioning,
    players,
  };
}

function broadcastMatchState(room) {
  if (!room.match) return;
  io.to(`room:${room.code}`).emit('match_state', serializeMatchState(room));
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
    firstFinishes: p.firstFinishes,
    highestLevel: room.match.level,
  }));

  const sortedAll = [...participants].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.maxStreak - a.maxStreak;
  });

  const dbOutcome = db.recordMatchOutcome({
    roomCode: room.code,
    memoryDepth: room.match.memoryDepth,
    modifiers: room.match.activeModifiers,
    durationSec,
    participants,
  });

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

function eliminateOrShieldPlayer(room, player, reasonText, eventName, extraPayload = {}) {
  const m = room.match;
  if (!m || player.status !== 'alive') return false;

  if (player.shields > 0) {
    player.shields -= 1;
    player.tileEnteredAt = Date.now();
    io.to(`room:${room.code}`).emit('shield_broken', {
      userId: player.userId,
      username: player.username,
      x: player.x,
      y: player.y,
      source: extraPayload.kind || eventName,
    });
    return false;
  }

  player.status = 'ghost';
  player.streak = 0;
  player.eliminatedReason = reasonText;
  io.to(`room:${room.code}`).emit(eventName, {
    userId: player.userId,
    username: player.username,
    avatarId: player.avatarId,
    x: player.x,
    y: player.y,
    ...extraPayload,
  });
  return true;
}

function executePlayerMove(room, player, dir) {
  const m = room.match;
  if (!m || m.ended || m.transitioning || player.status !== 'alive') {
    return { ok: false, error: 'Cannot move right now.' };
  }
  const delta = DIRS[dir];
  if (!delta) return { ok: false, error: 'Invalid direction.' };

  const now = Date.now();
  const minCooldown = player.isBot ? 260 : 85;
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

  // Stepping into collapsed abyssal chasm
  if (map.grid[ny][nx] === 5) {
    const eliminated = eliminateOrShieldPlayer(
      room,
      player,
      'Fell into collapsed chasm!',
      'player_swallowed',
      { kind: 'chasm' }
    );
    broadcastMatchState(room);
    if (eliminated) checkStageCompletion(room);
    return { ok: true, eliminated, swallowed: eliminated };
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
    if (player.shields > 0) {
      player.shields -= 1;
      player.actionHistory = [dir];
      io.to(`room:${room.code}`).emit('shield_broken', {
        userId: player.userId,
        username: player.username,
        x: nx,
        y: ny,
        source: 'predator',
      });
      broadcastMatchState(room);
      return { ok: true, eliminated: false, shieldSaved: true };
    }

    player.status = 'ghost';
    player.streak = 0;
    player.eliminatedReason = violation.patternLabel;

    io.to(`room:${room.code}`).emit('predator_strike', {
      userId: player.userId,
      username: player.username,
      avatarId: player.avatarId,
      x: nx,
      y: ny,
      dir,
      reason: violation.reason,
      patternLabel: violation.patternLabel,
      historyTail: player.actionHistory.slice(-4),
    });

    broadcastMatchState(room);
    checkStageCompletion(room);
    return { ok: true, eliminated: true, patternLabel: violation.patternLabel };
  }

  player.actionHistory.push(dir);
  player.streak += 1;
  if (player.streak > player.maxStreak) player.maxStreak = player.streak;

  const depthMultiplier = memoryDepth === 2 ? 1.5 : 1;
  const stepPoints = Math.round((10 + Math.min(player.streak * 2, 30)) * depthMultiplier * levelCfg.scoreMult);
  player.score += stepPoints;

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

  // Echo Shard pickup
  let shardPicked = false;
  for (const shard of map.shards) {
    if (!shard.collected && shard.x === nx && shard.y === ny) {
      shard.collected = true;
      player.shards += 1;
      const shardPts = Math.round((activeModifiers.includes('rich_vein') ? 100 : 75) * levelCfg.scoreMult);
      player.score += shardPts;
      shardPicked = true;
      io.to(`room:${room.code}`).emit('shard_collected', {
        shardId: shard.id,
        userId: player.userId,
        username: player.username,
        points: shardPts,
        x: nx,
        y: ny,
      });
      break;
    }
  }

  // Power-Up pickup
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
      io.to(`room:${room.code}`).emit('powerup_collected', {
        powerupId: pwr.id,
        type: pwr.type,
        userId: player.userId,
        username: player.username,
        x: nx,
        y: ny,
      });
      break;
    }
  }

  // Exit Portal check
  let escaped = false;
  let portalLockedHint = false;
  if (map.grid[ny][nx] === 2) {
    const portalIdx = map.portals.findIndex((p) => p.x === nx && p.y === ny);
    const portalIsActive =
      !levelCfg.shiftingPortals || portalIdx === -1 || portalIdx === m.activePortalIndex;

    if (!map.portalsUnlocked) {
      portalLockedHint = true;
    } else if (!portalIsActive) {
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

      // Trigger 15s Hurry-Up Collapse when 1st operative finishes and rivals remain alive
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

  broadcastMatchState(room);
  if (escaped) checkStageCompletion(room);
  return {
    ok: true,
    eliminated: false,
    shardPicked,
    escaped,
    portalLockedHint,
    score: player.score,
  };
}

function stepAiBots(room) {
  const m = room.match;
  if (!m || m.ended || m.transitioning) return;
  const { map, memoryDepth, levelCfg, activeModifiers, hazards } = m;
  const dangerCells = new Set(
    hazards.filter((h) => h.impactAt - Date.now() < 850).map((h) => `${h.x},${h.y}`)
  );

  for (const bot of m.players.values()) {
    if (!bot.isBot || bot.status !== 'alive') continue;

    // Pick target: nearest unactivated key, else unlocked active portal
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
  const now = Date.now();
  const spawnGraceMs = levelCfg.maxDwellMs < 1200 ? 150 : 1400;

  const existingPlayers = !isFirstStage && room.match ? room.match.players : null;
  const players = new Map();
  let idx = 0;

  for (const member of room.members.values()) {
    const sp = map.spawns[idx % map.spawns.length];
    idx += 1;
    const prev = existingPlayers ? existingPlayers.get(member.userId) : null;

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
      firstFinishes: prev ? prev.firstFinishes : 0,
      actionHistory: [],
      tileEnteredAt: now + spawnGraceMs,
      lastMoveAt: 0,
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

    // 2. Resolve maturing Sky & Ground Hazards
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
            eliminateOrShieldPlayer(
              room,
              p,
              h.type === 'sky' ? 'Crushed by sky boulder!' : 'Impaled by ground spikes!',
              'hazard_hit',
              { kind: h.type }
            );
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
      if (tickNow - p.tileEnteredAt >= m.levelCfg.maxDwellMs) {
        const died = eliminateOrShieldPlayer(
          room,
          p,
          'Swallowed for standing still!',
          'player_swallowed',
          { kind: 'sinkhole' }
        );
        stateDirty = true;
        if (died) {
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
  }, 200);

  syncMemberPresenceStatus(room);
  broadcastRoomsList();
  broadcastRoomState(room);
  io.to(`room:${room.code}`).emit(
    isFirstStage ? 'match_started' : 'level_started',
    serializeMatchState(room)
  );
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
    const isPrivate = Boolean(payload.isPrivate);
    const code = generateRoomCode();

    const room = {
      code,
      name: roomName,
      isPrivate,
      memoryDepth,
      startLevel,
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
        firstFinishes: 0,
        actionHistory: [],
        tileEnteredAt: Date.now(),
        lastMoveAt: 0,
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
    const matchState = room.state === 'match' ? serializeMatchState(room) : null;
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
};
