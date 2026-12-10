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
const MATCH_WIDTH = 19;
const MATCH_HEIGHT = 13;
const MATCH_DURATION_SEC = 120;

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

// userId -> { sockets: Set<socket>, status: 'In Lobby'|'In Match'|'Idle', roomCode: string|null, lastActiveAt: number }
const onlineUsers = new Map();
// roomCode -> Room object
const rooms = new Map();
// Global lounge chat ring buffer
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

    // Reflect new avatar immediately inside active room & match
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
// "Never Repeat Yourself" Engine & Procedural Cavern Generator
// ---------------------------------------------------------------------------

function checkMoveViolation(history, dir, memoryDepth, activeModifiers = []) {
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
  if (activeModifiers.includes('deep_echo') && len >= 2) {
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

function isMapSolvable(grid, spawns, memoryDepth, activeModifiers) {
  const height = grid.length;
  const width = grid[0].length;
  const useDeepEcho = activeModifiers.includes('deep_echo');
  const dirKeys = ['N', 'S', 'E', 'W'];

  for (const sp of spawns) {
    const visited = new Set();
    const queue = [{ x: sp.x, y: sp.y, tail: [] }];
    let head = 0;
    let reachedPortal = false;

    while (head < queue.length && head < 45000) {
      const cur = queue[head++];
      if (grid[cur.y][cur.x] === 2) {
        reachedPortal = true;
        break;
      }
      for (const dir of dirKeys) {
        const delta = DIRS[dir];
        const nx = cur.x + delta.dx;
        const ny = cur.y + delta.dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        if (grid[ny][nx] === 1) continue;

        const check = checkMoveViolation(cur.tail, dir, memoryDepth, activeModifiers);
        if (check.violated) continue;

        const nextTail = cur.tail.concat(dir).slice(useDeepEcho ? -5 : -3);
        const key = `${nx},${ny}:${nextTail.join('')}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ x: nx, y: ny, tail: nextTail });
        }
      }
    }

    if (!reachedPortal) return false;
  }
  return true;
}

function generateCavernMap(memoryDepth, activeModifiers) {
  const width = MATCH_WIDTH;
  const height = MATCH_HEIGHT;
  const spawns = [
    { x: 1, y: 3 },
    { x: 1, y: 6 },
    { x: 1, y: 9 },
    { x: 2, y: 4 },
    { x: 2, y: 8 },
  ];
  const portals = [
    { x: width - 2, y: 3 },
    { x: width - 2, y: 9 },
  ];
  const shardTargetCount = activeModifiers.includes('rich_vein') ? 8 : 4;

  const isReserved = (x, y) => {
    for (const s of spawns) {
      if (Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1) return true;
    }
    for (const p of portals) {
      if (Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1) return true;
    }
    return false;
  };

  let grid = null;
  for (let attempt = 0; attempt < 35; attempt += 1) {
    const candidate = Array.from({ length: height }, () => Array(width).fill(0));

    // Outer perimeter subtle stone framing? Keep border walkable or framed cleanly:
    // Let's frame corners lightly and scatter internal pillars (~17%) avoiding spawn/portal zones
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (isReserved(x, y)) continue;
        // Leave top/bottom edges mostly open so players always have maneuvering room
        const edgeBias = y === 0 || y === height - 1 ? 0.08 : 0.19;
        if (Math.random() < edgeBias) {
          candidate[y][x] = 1;
        }
      }
    }

    for (const p of portals) {
      candidate[p.y][p.x] = 2;
    }

    if (isMapSolvable(candidate, spawns.slice(0, 3), memoryDepth, activeModifiers)) {
      grid = candidate;
      break;
    }
  }

  // Deterministic fallback guaranteed solvable under all rules
  if (!grid) {
    grid = Array.from({ length: height }, () => Array(width).fill(0));
    const pillarCoords = [
      [5, 2], [5, 6], [5, 10],
      [9, 4], [9, 8],
      [13, 2], [13, 6], [13, 10],
    ];
    for (const [px, py] of pillarCoords) {
      grid[py][px] = 1;
    }
    for (const p of portals) {
      grid[p.y][p.x] = 2;
    }
  }

  // Place Echo Shards on open floor tiles away from immediate spawn/portal cells
  const floorCandidates = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 4; x < width - 3; x += 1) {
      if (grid[y][x] === 0 && !isReserved(x, y)) {
        floorCandidates.push({ x, y });
      }
    }
  }
  // Fisher-Yates shuffle
  for (let i = floorCandidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [floorCandidates[i], floorCandidates[j]] = [floorCandidates[j], floorCandidates[i]];
  }
  const shards = floorCandidates.slice(0, shardTargetCount).map((pos, idx) => ({
    id: `shard_${idx + 1}`,
    x: pos.x,
    y: pos.y,
    collected: false,
  }));

  return { width, height, grid, spawns, portals, shards };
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
  for (const member of room.members.values()) {
    for (const modId of member.votes) {
      if (counts[modId] !== undefined) counts[modId] += 1;
    }
  }
  const threshold = Math.max(1, Math.ceil(room.members.size / 2));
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
  const elapsed = Math.floor((Date.now() - m.startedAt) / 1000);
  const remainingSec = Math.max(0, m.durationSec - elapsed);
  const players = Array.from(m.players.values())
    .map((p) => ({
      userId: p.userId,
      username: p.username,
      avatarId: p.avatarId,
      x: p.x,
      y: p.y,
      facing: p.facing,
      status: p.status,
      score: p.score,
      streak: p.streak,
      maxStreak: p.maxStreak,
      shards: p.shards,
      actionHistory: p.actionHistory.slice(-8),
      eliminatedReason: p.eliminatedReason,
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.streak - a.streak;
    });

  return {
    roomCode: room.code,
    memoryDepth: m.memoryDepth,
    activeModifiers: m.activeModifiers,
    width: m.map.width,
    height: m.map.height,
    grid: m.map.grid,
    shards: m.map.shards,
    remainingSec,
    ended: m.ended,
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
    const live = onlineUsers.get(member.userId);
    if (live) {
      live.status = nextStatus;
      live.roomCode = room.code;
    }
  }
  broadcastPresence();
}

function endMatch(room, reason = 'completed') {
  if (!room.match || room.match.ended) return;
  room.match.ended = true;
  if (room.match.timer) {
    clearInterval(room.match.timer);
    room.match.timer = null;
  }

  const durationSec = Math.max(
    1,
    Math.floor((Date.now() - room.match.startedAt) / 1000)
  );
  const participants = Array.from(room.match.players.values()).map((p) => ({
    userId: p.userId,
    username: p.username,
    avatarId: p.avatarId,
    score: p.score,
    status: p.status,
    maxStreak: p.maxStreak,
    shards: p.shards,
  }));

  const outcome = db.recordMatchOutcome({
    roomCode: room.code,
    memoryDepth: room.match.memoryDepth,
    modifiers: room.match.activeModifiers,
    durationSec,
    participants,
  });

  broadcastMatchState(room);
  io.to(`room:${room.code}`).emit('match_ended', {
    reason,
    durationSec,
    outcome,
  });
  io.emit('leaderboard_snapshot', {
    leaderboard: db.getOfficeLeaderboard(30),
    recentMatches: db.getRecentMatches(10),
  });
}

function checkMatchCompletion(room) {
  if (!room.match || room.match.ended) return;
  const players = Array.from(room.match.players.values());
  const anyAlive = players.some((p) => p.status === 'alive');
  if (!anyAlive) {
    endMatch(room, 'all_resolved');
  }
}

function launchMatch(room) {
  if (room.match && room.match.timer) {
    clearInterval(room.match.timer);
  }
  const { active } = computeActiveModifiers(room);
  const map = generateCavernMap(room.memoryDepth, active);
  const players = new Map();
  let idx = 0;

  for (const member of room.members.values()) {
    const sp = map.spawns[idx % map.spawns.length];
    idx += 1;
    players.set(member.userId, {
      userId: member.userId,
      username: member.username,
      avatarId: member.avatarId,
      x: sp.x,
      y: sp.y,
      facing: 'E',
      status: 'alive',
      score: 0,
      streak: 0,
      maxStreak: 0,
      shards: 0,
      actionHistory: [],
      lastMoveAt: 0,
      lastDecoyAt: 0,
      lastPingAt: 0,
      eliminatedReason: null,
    });
  }

  room.state = 'match';
  room.match = {
    startedAt: Date.now(),
    durationSec: MATCH_DURATION_SEC,
    memoryDepth: room.memoryDepth,
    activeModifiers: active,
    map,
    players,
    escapeCount: 0,
    ended: false,
    timer: null,
  };

  room.match.timer = setInterval(() => {
    if (!room.match || room.match.ended) return;
    const elapsed = Math.floor((Date.now() - room.match.startedAt) / 1000);
    if (elapsed >= room.match.durationSec) {
      endMatch(room, 'time_expired');
    } else {
      io.to(`room:${room.code}`).emit('match_timer', {
        remainingSec: Math.max(0, room.match.durationSec - elapsed),
      });
    }
  }, 1000);

  syncMemberPresenceStatus(room);
  broadcastRoomsList();
  broadcastRoomState(room);
  io.to(`room:${room.code}`).emit('match_started', serializeMatchState(room));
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

  // Only remove user from room if none of their other sockets remain in this room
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
      checkMatchCompletion(room);
    }

    if (live) {
      live.roomCode = null;
      live.status = 'In Lobby';
    }

    if (room.members.size === 0) {
      if (room.match && room.match.timer) clearInterval(room.match.timer);
      rooms.delete(code);
    } else {
      if (room.hostUserId === userId) {
        const nextHost = room.members.values().next().value;
        if (nextHost) room.hostUserId = nextHost.userId;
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

  // Send initial state snapshots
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
    const isPrivate = Boolean(payload.isPrivate);
    const code = generateRoomCode();

    const room = {
      code,
      name: roomName,
      isPrivate,
      memoryDepth,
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
        x: Math.floor(room.match.map.width / 2),
        y: Math.floor(room.match.map.height / 2),
        facing: 'E',
        status: 'ghost',
        score: 0,
        streak: 0,
        maxStreak: 0,
        shards: 0,
        actionHistory: [],
        lastMoveAt: 0,
        lastDecoyAt: 0,
        lastPingAt: 0,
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
    if (payload.isPrivate !== undefined) {
      room.isPrivate = Boolean(payload.isPrivate);
    }
    broadcastRoomsList();
    broadcastRoomState(room);
    respond({ ok: true, room: serializeRoomState(room) });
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
    if (room.match && room.match.timer) {
      clearInterval(room.match.timer);
      room.match.timer = null;
    }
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
    if (!room || room.state !== 'match' || !room.match || room.match.ended) {
      respond({ ok: false, error: 'No active match.' });
      return;
    }
    const player = room.match.players.get(user.id);
    if (!player || player.status !== 'alive') {
      respond({ ok: false, error: 'Only living operatives can move.' });
      return;
    }

    const dir = String(payload.dir || '').toUpperCase();
    const delta = DIRS[dir];
    if (!delta) {
      respond({ ok: false, error: 'Invalid direction.' });
      return;
    }

    const now = Date.now();
    if (now - player.lastMoveAt < 85) {
      respond({ ok: false, error: 'Move rate limited.' });
      return;
    }
    player.lastMoveAt = now;

    const nx = player.x + delta.dx;
    const ny = player.y + delta.dy;
    const { map, memoryDepth, activeModifiers } = room.match;
    if (nx < 0 || nx >= map.width || ny < 0 || ny >= map.height || map.grid[ny][nx] === 1) {
      player.facing = dir;
      broadcastMatchState(room);
      respond({ ok: false, blocked: true });
      return;
    }

    const violation = checkMoveViolation(
      player.actionHistory,
      dir,
      memoryDepth,
      activeModifiers
    );

    player.x = nx;
    player.y = ny;
    player.facing = dir;

    if (violation.violated) {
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
      checkMatchCompletion(room);
      respond({ ok: true, eliminated: true, patternLabel: violation.patternLabel });
      return;
    }

    player.actionHistory.push(dir);
    player.streak += 1;
    if (player.streak > player.maxStreak) player.maxStreak = player.streak;

    const depthMultiplier = memoryDepth === 2 ? 1.5 : 1;
    const stepPoints = Math.round((10 + Math.min(player.streak * 2, 30)) * depthMultiplier);
    player.score += stepPoints;

    // Echo Shard pickup
    let shardPicked = false;
    for (const shard of map.shards) {
      if (!shard.collected && shard.x === nx && shard.y === ny) {
        shard.collected = true;
        player.shards += 1;
        const shardPts = activeModifiers.includes('rich_vein') ? 100 : 75;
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

    // Exit Portal escape
    let escaped = false;
    if (map.grid[ny][nx] === 2) {
      player.status = 'escaped';
      room.match.escapeCount += 1;
      const elapsed = Math.floor((Date.now() - room.match.startedAt) / 1000);
      const remaining = Math.max(0, room.match.durationSec - elapsed);
      const placementBonus = room.match.escapeCount === 1 ? 250 : 175;
      const escapeTotal = placementBonus + remaining;
      player.score += escapeTotal;
      escaped = true;

      io.to(`room:${room.code}`).emit('player_escaped', {
        userId: player.userId,
        username: player.username,
        avatarId: player.avatarId,
        placement: room.match.escapeCount,
        bonus: escapeTotal,
        x: nx,
        y: ny,
      });
    }

    broadcastMatchState(room);
    if (escaped) checkMatchCompletion(room);
    respond({ ok: true, eliminated: false, shardPicked, escaped, score: player.score });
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

    // Resolve @mentions against registered coworkers (and @here)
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
          mentionIds.add(m.userId);
          mentionNames.add(m.username);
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
};
