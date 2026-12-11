'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const TEST_TMP_DIR = path.join(os.tmpdir(), 'echoes-beneath-test');
const SCRATCH_DB =
  process.env.DB_PATH || path.join(TEST_TMP_DIR, 'verify-test.db');

// Ensure clean test database before requiring db/server
for (const suffix of ['', '-wal', '-shm']) {
  const f = SCRATCH_DB + suffix;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
process.env.DB_PATH = SCRATCH_DB;
process.env.PORT = '3099';

const { driverInfo } = require('../lib/intranet-compat');
const { startServer, checkMoveViolation, _rooms } = require('../server');
const db = require('../db');

// Minimal pure-Node RFC 6455 WebSocket test client speaking the /socket.io compat protocol
function createWsTestClient(baseUrl, token) {
  return new Promise((resolve, reject) => {
    const u = new URL(baseUrl);
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: `/socket.io/?EIO=4&transport=websocket&token=${encodeURIComponent(token)}`,
      method: 'GET',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13',
      },
    });

    req.on('upgrade', (_res, socket, head) => {
      let rxBuf = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
      let ackSeq = 1;
      const pendingAcks = new Map();
      const eventQueues = new Map();
      const waiters = [];

      function pushEvent(name, payload) {
        for (let i = 0; i < waiters.length; i += 1) {
          const w = waiters[i];
          if (w.name === name && (!w.predicate || w.predicate(payload))) {
            waiters.splice(i, 1);
            clearTimeout(w.timer);
            w.resolve(payload);
            return;
          }
        }
        if (!eventQueues.has(name)) eventQueues.set(name, []);
        eventQueues.get(name).push(payload);
      }

      function sendMaskedText(str) {
        const payload = Buffer.from(str, 'utf8');
        const mask = crypto.randomBytes(4);
        let header;
        if (payload.length < 126) {
          header = Buffer.alloc(6);
          header[0] = 0x81;
          header[1] = 0x80 | payload.length;
          mask.copy(header, 2);
        } else {
          header = Buffer.alloc(8);
          header[0] = 0x81;
          header[1] = 0x80 | 126;
          header.writeUInt16BE(payload.length, 2);
          mask.copy(header, 4);
        }
        const masked = Buffer.from(payload);
        for (let i = 0; i < masked.length; i += 1) {
          masked[i] ^= mask[i & 3];
        }
        socket.write(Buffer.concat([header, masked]));
      }

      function drain() {
        while (rxBuf.length >= 2) {
          const b0 = rxBuf[0];
          const b1 = rxBuf[1];
          const opcode = b0 & 0x0f;
          let len = b1 & 0x7f;
          let offset = 2;
          if (len === 126) {
            if (rxBuf.length < 4) return;
            len = rxBuf.readUInt16BE(2);
            offset = 4;
          } else if (len === 127) {
            if (rxBuf.length < 10) return;
            len = Number(rxBuf.readBigUInt64BE(2));
            offset = 10;
          }
          if (rxBuf.length < offset + len) return;
          const payload = rxBuf.subarray(offset, offset + len);
          rxBuf = rxBuf.subarray(offset + len);

          if (opcode === 0x8) {
            socket.destroy();
            return;
          }
          if (opcode === 0x1) {
            const msg = JSON.parse(payload.toString('utf8'));
            if (msg.t === 'welcome') {
              client.sid = msg.sid;
              resolve(client);
            } else if (msg.t === 'ev') {
              const firstArg = Array.isArray(msg.d) ? msg.d[0] : undefined;
              pushEvent(msg.e, firstArg);
            } else if (msg.t === 'ack') {
              const fn = pendingAcks.get(msg.id);
              if (fn) {
                pendingAcks.delete(msg.id);
                fn(Array.isArray(msg.d) ? msg.d[0] : undefined);
              }
            }
          }
        }
      }

      const client = {
        sid: null,
        emit(event, data, withAck = false) {
          if (!withAck) {
            sendMaskedText(JSON.stringify({ t: 'ev', e: event, d: data !== undefined ? [data] : [] }));
            return Promise.resolve();
          }
          return new Promise((resAck) => {
            const id = ackSeq++;
            pendingAcks.set(id, resAck);
            sendMaskedText(
              JSON.stringify({ t: 'ev', e: event, d: data !== undefined ? [data] : [], id })
            );
          });
        },
        waitFor(event, predicate, timeoutMs = 4000) {
          const q = eventQueues.get(event);
          if (q && q.length > 0) {
            for (let i = 0; i < q.length; i += 1) {
              if (!predicate || predicate(q[i])) {
                const match = q.splice(i, 1)[0];
                return Promise.resolve(match);
              }
            }
          }
          return new Promise((resWait, rejWait) => {
            const timer = setTimeout(() => {
              const idx = waiters.findIndex((w) => w.resolve === resWait);
              if (idx >= 0) waiters.splice(idx, 1);
              rejWait(new Error(`Timed out waiting for event "${event}"`));
            }, timeoutMs);
            waiters.push({ name: event, predicate, resolve: resWait, timer });
          });
        },
        clearEvent(event) {
          eventQueues.delete(event);
        },
        close() {
          socket.destroy();
        },
      };

      socket.on('data', (chunk) => {
        rxBuf = rxBuf.length === 0 ? chunk : Buffer.concat([rxBuf, chunk]);
        drain();
      });
      socket.on('error', reject);
      drain();
    });

    req.on('error', reject);
    req.end();
  });
}

function createSocketIoTestClient(ioClient, baseUrl, token) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    const eventQueues = new Map();
    const waiters = [];

    socket.onAny((event, payload) => {
      for (let i = 0; i < waiters.length; i += 1) {
        const w = waiters[i];
        if (w.name === event && (!w.predicate || w.predicate(payload))) {
          waiters.splice(i, 1);
          clearTimeout(w.timer);
          w.resolve(payload);
          return;
        }
      }
      if (!eventQueues.has(event)) eventQueues.set(event, []);
      eventQueues.get(event).push(payload);
    });

    const client = {
      get sid() {
        return socket.id;
      },
      emit(event, data, withAck = false) {
        if (!withAck) {
          if (data !== undefined) socket.emit(event, data);
          else socket.emit(event);
          return Promise.resolve();
        }
        return new Promise((resAck) => {
          if (data !== undefined) socket.emit(event, data, resAck);
          else socket.emit(event, resAck);
        });
      },
      waitFor(event, predicate, timeoutMs = 4000) {
        const q = eventQueues.get(event);
        if (q && q.length > 0) {
          for (let i = 0; i < q.length; i += 1) {
            if (!predicate || predicate(q[i])) {
              const match = q.splice(i, 1)[0];
              return Promise.resolve(match);
            }
          }
        }
        return new Promise((resWait, rejWait) => {
          const timer = setTimeout(() => {
            const idx = waiters.findIndex((w) => w.resolve === resWait);
            if (idx >= 0) waiters.splice(idx, 1);
            rejWait(new Error(`Timed out waiting for event "${event}"`));
          }, timeoutMs);
          waiters.push({ name: event, predicate, resolve: resWait, timer });
        });
      },
      clearEvent(event) {
        eventQueues.delete(event);
      },
      close() {
        socket.disconnect();
      },
    };

    socket.once('connect', () => resolve(client));
    socket.once('connect_error', reject);
  });
}

function connectTestClient(baseUrl, token) {
  if (driverInfo.realtime === 'socket.io') {
    const { io: ioClient } = require('socket.io-client');
    return createSocketIoTestClient(ioClient, baseUrl, token);
  }
  return createWsTestClient(baseUrl, token);
}

async function apiJson(baseUrl, pathName, options = {}) {
  const resp = await fetch(`${baseUrl}${pathName}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await resp.json();
  return { status: resp.status, body };
}

async function run() {
  const { httpServer, port } = await startServer(3099, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 0. Pure unit checks on Never Repeat Yourself rules
    assert.equal(checkMoveViolation(['N'], 'N', 1).violated, true);
    assert.equal(checkMoveViolation(['N'], 'E', 1).violated, false);
    assert.equal(checkMoveViolation(['E', 'N', 'E'], 'N', 2).violated, true);
    assert.equal(checkMoveViolation(['E', 'N', 'E'], 'S', 2).violated, false);

    // 0b. Unauthenticated /api/auth/session returns 200 & /favicon.ico returns 204
    const unauthSession = await apiJson(baseUrl, '/api/auth/session');
    assert.equal(unauthSession.status, 200);
    assert.equal(unauthSession.body.authenticated, false);
    assert.equal(unauthSession.body.user, null);

    const favResp = await fetch(`${baseUrl}/favicon.ico`);
    assert.equal(favResp.status, 204);

    // 1. Register Alice & Bob, verify duplicate rejected, login, avatar change, /api/auth/me
    const regAlice = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'alice', password: 'secret123', avatarId: 'warden' }),
    });
    assert.equal(regAlice.status, 201);
    assert.ok(regAlice.body.token);

    const dupAlice = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'ALICE', password: 'secret123', avatarId: 'warden' }),
    });
    assert.equal(dupAlice.status, 409);

    const regBob = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'bob', password: 'secret123', avatarId: 'ember' }),
    });
    assert.equal(regBob.status, 201);

    const loginAlice = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'alice', password: 'secret123' }),
    });
    assert.equal(loginAlice.status, 200);
    const aliceToken = loginAlice.body.token;
    const bobToken = regBob.body.token;

    const swapRes = await apiJson(baseUrl, '/api/auth/avatar', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({ avatarId: 'sonar' }),
    });
    assert.equal(swapRes.status, 200);
    assert.equal(swapRes.body.user.avatar_id, 'sonar');

    const meRes = await apiJson(baseUrl, '/api/auth/me', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.avatar_id, 'sonar');

    // 2. Connect both WebSocket clients and verify Online presence
    const wsAlice = await connectTestClient(baseUrl, aliceToken);
    const wsBob = await connectTestClient(baseUrl, bobToken);

    const bobPresence = await wsBob.waitFor(
      'presence_snapshot',
      (p) => p.online.some((u) => u.username === 'alice') && p.online.some((u) => u.username === 'bob')
    );
    assert.equal(bobPresence.online.length, 2);

    // 3. Create 2-Step room, Direct Invite Bob, Join, Lobby Move, Emote, Modifier Vote
    const createAck = await wsAlice.emit(
      'create_room',
      { name: 'Test Shaft', isPrivate: false, memoryDepth: 2, startingLives: 1 },
      true
    );
    assert.equal(createAck.ok, true);
    const roomCode = createAck.room.code;
    assert.equal(roomCode.length, 6);

    const invAck = await wsAlice.emit(
      'send_invite',
      { targetUserId: regBob.body.user.id, roomCode },
      true
    );
    assert.equal(invAck.ok, true);

    const inviteToast = await wsBob.waitFor('room_invite', (i) => i.roomCode === roomCode);
    assert.equal(inviteToast.fromUsername, 'alice');

    const joinAck = await wsBob.emit('join_room', { roomCode }, true);
    assert.equal(joinAck.ok, true);
    assert.equal(joinAck.room.members.length, 2);

    wsAlice.emit('lobby_move', { dir: 'E' });
    wsAlice.emit('lobby_emote', { emote: '⚡' });
    const emoteEv = await wsBob.waitFor('player_emote', (e) => e.username === 'alice');
    assert.equal(emoteEv.emote, '⚡');

    const voteAck = await wsAlice.emit('lobby_vote_modifier', { modifierId: 'rich_vein' }, true);
    assert.equal(voteAck.ok, true);
    assert.equal(voteAck.room.modifierVotes.rich_vein, 1);
    const votedRoom = await wsBob.waitFor(
      'room_state',
      (r) => r.modifierVotes && r.modifierVotes.rich_vein === 1
    );
    assert.equal(votedRoom.modifierVotes.rich_vein, 1);

    // 4. @mention chat tagging
    const chatAck = await wsAlice.emit('chat_message', { text: 'Heads up @bob move carefully' }, true);
    assert.equal(chatAck.ok, true);
    const bobChat = await wsBob.waitFor('chat_message', (m) => m.username === 'alice');
    assert.ok(bobChat.mentions.includes(regBob.body.user.id));

    // 5. Launch match: 1-step violation on Bob + ghost decoy/ping + 2-step safe vs violation on Alice
    wsAlice.clearEvent('match_started');
    wsBob.clearEvent('match_started');
    const startAck = await wsAlice.emit('start_match', undefined, true);
    assert.equal(startAck.ok, true);

    await wsAlice.waitFor('match_started');
    await wsBob.waitFor('match_started');
    {
      const r1 = _rooms.get(roomCode);
      r1.match.movers = [];
      r1.match.hazards = [];
      r1.match.map.items = [];
      r1.match.map.powerups = [];
      r1.match.map.grid[5][4] = 0;
      r1.match.hazardGraceUntil = Date.now() + 60000;
    }

    // Bob performs N -> N (immediate repeat -> predator strike!)
    const bobM1 = await wsBob.emit('player_move', { dir: 'N' }, true);
    assert.equal(bobM1.ok, true);
    assert.equal(bobM1.eliminated, false);

    await new Promise((r) => setTimeout(r, 100));
    const bobM2 = await wsBob.emit('player_move', { dir: 'N' }, true);
    assert.equal(bobM2.eliminated, true);

    const strikeBob = await wsAlice.waitFor(
      'predator_strike',
      (ev) => ev.username === 'bob'
    );
    assert.equal(strikeBob.reason, 'immediate_repeat');

    // Ghost Bob drops decoy vibration, preset ping, and sky boulder sabotage
    const decoyAck = await wsBob.emit('spectator_decoy', { x: 4, y: 4 }, true);
    assert.equal(decoyAck.ok, true);
    const decoyEv = await wsAlice.waitFor('decoy_vibration', (d) => d.byUsername === 'bob');
    assert.equal(decoyEv.x, 4);

    const pingAck = await wsBob.emit('spectator_ping', { x: 5, y: 5, presetId: 'portal' }, true);
    assert.equal(pingAck.ok, true);
    const pingEv = await wsAlice.waitFor('spectator_ping_event', (p) => p.byUsername === 'bob');
    assert.equal(pingEv.label, 'Portal This Way!');

    const skyAck = await wsBob.emit('spectator_sky_drop', { x: 4, y: 5 }, true);
    assert.equal(skyAck.ok, true);
    assert.equal(skyAck.hazard.type, 'sky');
    const skySpawn = await wsAlice.waitFor(
      'hazard_spawned',
      (p) => p.hazards && p.hazards.some((h) => h.x === 4 && h.y === 5)
    );
    assert.ok(skySpawn.hazards.length >= 1);

    // Alice performs non-repeating alternating path E -> W -> E -> S inside guaranteed open spawn zone
    for (const dir of ['E', 'W', 'E', 'S']) {
      await new Promise((r) => setTimeout(r, 100));
      const res = await wsAlice.emit('player_move', { dir }, true);
      assert.equal(res.ok, true);
      assert.equal(res.eliminated, false);
    }

    // Return to lobby & run second match to test 2-step sequence violation E -> W -> E -> W on Alice
    const retAck = await wsAlice.emit('return_to_lobby', undefined, true);
    assert.equal(retAck.ok, true);
    await wsBob.waitFor('returned_to_lobby');

    wsAlice.clearEvent('match_started');
    wsBob.clearEvent('match_started');
    await wsAlice.emit('start_match', undefined, true);
    await wsAlice.waitFor('match_started');
    await wsBob.waitFor('match_started');
    {
      const r2 = _rooms.get(roomCode);
      r2.match.movers = [];
      r2.match.hazards = [];
      r2.match.map.items = [];
      r2.match.map.powerups = [];
      r2.match.hazardGraceUntil = Date.now() + 60000;
    }

    for (const dir of ['E', 'W', 'E']) {
      await new Promise((r) => setTimeout(r, 100));
      const r = await wsAlice.emit('player_move', { dir }, true);
      assert.equal(r.eliminated, false);
    }
    await new Promise((r) => setTimeout(r, 100));
    const seqStrikeRes = await wsAlice.emit('player_move', { dir: 'W' }, true);
    assert.equal(seqStrikeRes.eliminated, true);

    const seqStrikeEv = await wsBob.waitFor(
      'predator_strike',
      (ev) => ev.username === 'alice'
    );
    assert.equal(seqStrikeEv.reason, 'sequence_repeat');

    // Bob performs N -> N in round 2 so both players resolve and match_ended triggers SQLite persistence
    await wsBob.emit('player_move', { dir: 'N' }, true);
    await new Promise((r) => setTimeout(r, 100));
    await wsBob.emit('player_move', { dir: 'N' }, true);
    const endedEv = await wsBob.waitFor('match_ended');
    assert.equal(endedEv.reason, 'all_resolved');

    const lbRes = await apiJson(baseUrl, '/api/leaderboard');
    assert.equal(lbRes.status, 200);
    assert.ok(lbRes.body.leaderboard.some((u) => u.username === 'alice' && u.career_score > 0));
    assert.ok(lbRes.body.recentMatches.length >= 1);

    // 6. AI Rival Bot add/remove in Lobby
    await wsAlice.emit('return_to_lobby', undefined, true);
    const botAddRes = await wsAlice.emit('add_bot', {}, true);
    assert.equal(botAddRes.ok, true);
    assert.ok(botAddRes.room.members.some((m) => m.isBot && m.username === '[BOT] Nova'));
    const botRemRes = await wsAlice.emit('remove_bot', {}, true);
    assert.equal(botRemRes.ok, true);
    assert.ok(!botRemRes.room.members.some((m) => m.isBot));

    // 7. Stay-Still Sinkhole Swallow (custom maxDwellMs: 450ms)
    const swallowRoom = await wsAlice.emit(
      'create_room',
      { name: 'Swallow Pit', memoryDepth: 1, maxDwellMs: 450, requireKeys: false, startingLives: 1 },
      true
    );
    assert.equal(swallowRoom.ok, true);
    wsAlice.clearEvent('match_started');
    wsAlice.clearEvent('player_swallowed');
    await wsAlice.emit('start_match', undefined, true);
    await wsAlice.waitFor('match_started');
    {
      const sr = _rooms.get(swallowRoom.room.code);
      sr.match.movers = [];
      sr.match.hazards = [];
      sr.match.hazardGraceUntil = Date.now() + 60000;
    }
    const swallowedEv = await wsAlice.waitFor(
      'player_swallowed',
      (ev) => ev.username === 'alice',
      3000
    );
    assert.equal(swallowedEv.kind, 'sinkhole');

    // 8. Multi-Level Progression & Tiered First-to-Finish Race Scoring
    const raceRoom = await wsAlice.emit(
      'create_room',
      {
        name: 'Race Shaft',
        memoryDepth: 1,
        maxDwellMs: 9000,
        requireKeys: false,
        transitionDelayMs: 250,
      },
      true
    );
    assert.equal(raceRoom.ok, true);
    await wsBob.emit('join_room', { roomCode: raceRoom.room.code }, true);

    wsAlice.clearEvent('match_started');
    wsBob.clearEvent('match_started');
    wsAlice.clearEvent('level_cleared');
    wsAlice.clearEvent('level_started');
    wsBob.clearEvent('collapse_countdown');

    await wsAlice.emit('start_match', undefined, true);
    const raceState = await wsAlice.waitFor('match_started');
    await wsBob.waitFor('match_started');
    {
      const rr = _rooms.get(raceRoom.room.code);
      rr.match.movers = [];
      rr.match.hazards = [];
      rr.match.hazardGraceUntil = Date.now() + 60000;
    }

    function findSafePortalPath(grid, start, memoryDepth) {
      const h = grid.length;
      const w = grid[0].length;
      const deltas = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
      const visited = new Set();
      const q = [{ x: start.x, y: start.y, tail: [], path: [] }];
      let head = 0;
      while (head < q.length && head < 35000) {
        const cur = q[head++];
        if (grid[cur.y][cur.x] === 2) return cur.path;
        for (const [dir, [dx, dy]] of Object.entries(deltas)) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const tile = grid[ny][nx];
          if (tile === 1 || tile === 4 || tile === 5) continue;
          if (checkMoveViolation(cur.tail, dir, memoryDepth).violated) continue;
          const nextTail = cur.tail.concat(dir).slice(-3);
          const key = `${nx},${ny}:${nextTail.join('')}`;
          if (!visited.has(key)) {
            visited.add(key);
            q.push({ x: nx, y: ny, tail: nextTail, path: cur.path.concat(dir) });
          }
        }
      }
      throw new Error('Pathfinder could not reach portal');
    }

    const aliceSpawn = raceState.players.find((p) => p.username === 'alice');
    const bobSpawn = raceState.players.find((p) => p.username === 'bob');
    const alicePath = findSafePortalPath(raceState.grid, aliceSpawn, 1);
    const bobPath = findSafePortalPath(raceState.grid, bobSpawn, 1);

    async function walkPath(client, pathDirs, delayBeforeStartMs = 0) {
      if (delayBeforeStartMs > 0) {
        await new Promise((r) => setTimeout(r, delayBeforeStartMs));
      }
      let lastRes = null;
      for (const dir of pathDirs) {
        await new Promise((r) => setTimeout(r, 95));
        lastRes = await client.emit('player_move', { dir }, true);
        if (lastRes.escaped) break;
      }
      return lastRes;
    }

    // Walk Alice & Bob concurrently with Bob starting 350ms later so Alice finishes 1st
    const [aliceRaceRes, bobRaceRes] = await Promise.all([
      walkPath(wsAlice, alicePath, 0),
      walkPath(wsBob, bobPath, 350),
    ]);
    assert.equal(aliceRaceRes.escaped, true);
    assert.equal(bobRaceRes.escaped, true);
    assert.ok(
      aliceRaceRes.score > bobRaceRes.score,
      `Expected 1st finisher score (${aliceRaceRes.score}) > 2nd finisher (${bobRaceRes.score})`
    );

    const clearedEv = await wsAlice.waitFor('level_cleared');
    assert.equal(clearedEv.level, 1);
    assert.equal(clearedEv.nextLevel, 2);

    const lv2Started = await wsAlice.waitFor('level_started');
    assert.equal(lv2Started.level, 2);
    assert.equal(lv2Started.levelName, 'Fractured Caverns');

    // 8B. Armory Shop, 3-Hit Pulse Blaster, Ghost Revive, Stealth Cloak, Flash Dash, Guard vs Bomb
    const catalogRes = await apiJson(baseUrl, '/api/shop/catalog');
    assert.equal(catalogRes.status, 200);
    assert.equal(catalogRes.body.catalog.length, 9);

    const aliceId = loginAlice.body.user.id;
    const bobId = regBob.body.user.id;
    db.adjustUserCoinsAndInventory(aliceId, ({ coins, inventory }) => ({
      coins: coins + 3000,
      inventory,
    }));
    db.adjustUserCoinsAndInventory(bobId, ({ coins, inventory }) => ({
      coins: coins + 3000,
      inventory,
    }));

    // Test Armory Shop upgrade + charge purchase over Socket.io
    const upgradeFlashAck = await wsAlice.emit(
      'shop_buy',
      { powerupId: 'flash', action: 'upgrade' },
      true
    );
    assert.equal(upgradeFlashAck.ok, true);
    assert.equal(upgradeFlashAck.user.inventory.tiers.flash, 2);
    assert.equal(upgradeFlashAck.purchase.pricePaid, 220);

    const buyBulletsAck = await wsAlice.emit(
      'shop_buy',
      { powerupId: 'bullets', action: 'charge' },
      true
    );
    assert.equal(buyBulletsAck.ok, true);
    assert.ok(buyBulletsAck.user.inventory.charges.bullets >= 12);

    const buyBombAck = await wsAlice.emit(
      'shop_buy',
      { powerupId: 'bomb', action: 'charge' },
      true
    );
    assert.equal(buyBombAck.ok, true);
    assert.ok(buyBombAck.user.inventory.charges.bomb >= 2);

    const buyGuardBobAck = await wsBob.emit(
      'shop_buy',
      { powerupId: 'guard', action: 'charge' },
      true
    );
    assert.equal(buyGuardBobAck.ok, true);
    assert.ok(buyGuardBobAck.user.inventory.charges.guard >= 2);

    // Launch deterministic combat cavern with open floor corridor at y=4
    const combatRoomAck = await wsAlice.emit(
      'create_room',
      {
        name: 'Combat Cavern',
        isPrivate: false,
        memoryDepth: 1,
        startingLives: 1,
        maxDwellMs: 60000,
        requireKeys: false,
      },
      true
    );
    assert.equal(combatRoomAck.ok, true);
    const combatCode = combatRoomAck.room.code;
    await wsBob.emit('join_room', { roomCode: combatCode }, true);

    wsAlice.clearEvent('match_started');
    wsBob.clearEvent('match_started');
    await wsAlice.emit('start_match', undefined, true);
    await wsAlice.waitFor('match_started');
    await wsBob.waitFor('match_started');

    const combatInternal = _rooms.get(combatCode);
    combatInternal.match.movers = [];
    combatInternal.match.hazards = [];
    combatInternal.match.hazardGraceUntil = Date.now() + 60000;
    for (let x = 2; x <= 10; x += 1) {
      combatInternal.match.map.grid[3][x] = 0;
      combatInternal.match.map.grid[4][x] = 0;
      combatInternal.match.map.grid[5][x] = 0;
    }
    combatInternal.match.map.items = combatInternal.match.map.items.filter(
      (it) => it.y < 3 || it.y > 5
    );

    const aliceP = combatInternal.match.players.get(aliceId);
    const bobP = combatInternal.match.players.get(bobId);
    aliceP.x = 3;
    aliceP.y = 4;
    aliceP.invulnUntil = 0;
    aliceP.tileEnteredAt = Date.now() + 60000;
    bobP.x = 5;
    bobP.y = 4;
    bobP.hp = 3;
    bobP.lives = 1;
    bobP.shields = 0;
    bobP.guardUntil = 0;
    bobP.invulnUntil = 0;
    bobP.tileEnteredAt = Date.now() + 60000;

    // 8B.1: 3-hit Pulse Blaster kill (3 -> 2 -> 1 -> Ghost)
    wsBob.clearEvent('player_damaged');
    wsBob.clearEvent('bullet_kill');
    const shot1 = await wsAlice.emit('use_powerup', { powerupId: 'bullets', dir: 'E' }, true);
    assert.equal(shot1.ok, true);
    const dmg1 = await wsBob.waitFor('player_damaged', (e) => e.username === 'bob');
    assert.equal(dmg1.hp, 2);

    const shot2 = await wsAlice.emit('use_powerup', { powerupId: 'bullets', dir: 'E' }, true);
    assert.equal(shot2.ok, true);
    const dmg2 = await wsBob.waitFor('player_damaged', (e) => e.username === 'bob');
    assert.equal(dmg2.hp, 1);

    const shot3 = await wsAlice.emit('use_powerup', { powerupId: 'bullets', dir: 'E' }, true);
    assert.equal(shot3.ok, true);
    const killEv = await wsBob.waitFor('bullet_kill', (e) => e.username === 'bob');
    assert.equal(killEv.byUsername, 'alice');
    assert.equal(bobP.status, 'ghost');

    // 8B.2: Ghost buys Revival Heart in Armory Shop & revives immediately
    wsAlice.clearEvent('player_revived');
    const ghostShopRevive = await wsBob.emit(
      'shop_buy',
      { powerupId: 'life', action: 'charge' },
      true
    );
    assert.equal(ghostShopRevive.ok, true);
    assert.equal(ghostShopRevive.revived, true);
    const revivedEv = await wsAlice.waitFor('player_revived', (e) => e.username === 'bob');
    assert.equal(revivedEv.username, 'bob');
    assert.equal(bobP.status, 'alive');
    assert.equal(bobP.hp, 3);

    // 8B.3: Shadow Cloak hides rival coordinates (x=-1, y=-1, hiddenFromViewer=true)
    bobP.x = 6;
    bobP.y = 4;
    bobP.invulnUntil = 0;
    wsAlice.clearEvent('match_state');
    wsBob.clearEvent('match_state');
    const cloakAck = await wsBob.emit('use_powerup', { powerupId: 'invisible' }, true);
    assert.equal(cloakAck.ok, true);
    const aliceCloakView = await wsAlice.waitFor(
      'match_state',
      (ms) => ms.players.some((p) => p.username === 'bob' && p.hiddenFromViewer)
    );
    const bobHidden = aliceCloakView.players.find((p) => p.username === 'bob');
    assert.equal(bobHidden.x, -1);
    assert.equal(bobHidden.y, -1);

    const bobSelfView = await wsBob.waitFor(
      'match_state',
      (ms) => ms.players.some((p) => p.username === 'bob' && p.isInvisible)
    );
    const bobVisibleSelf = bobSelfView.players.find((p) => p.username === 'bob');
    assert.equal(bobVisibleSelf.x, 6);
    assert.equal(bobVisibleSelf.y, 4);
    assert.equal(bobVisibleSelf.hiddenFromViewer, false);
    bobP.invisibleUntil = 0;

    // 8B.4: Flash Dash + Click-to-Blink teleport
    const flashAct = await wsAlice.emit('use_powerup', { powerupId: 'flash' }, true);
    assert.equal(flashAct.ok, true);
    const blinkAck = await wsAlice.emit('flash_dash_to', { x: 8, y: 4 }, true);
    assert.equal(blinkAck.ok, true);
    assert.equal(blinkAck.toX, 8);
    assert.equal(blinkAck.toY, 4);
    assert.equal(aliceP.x, 8);
    aliceP.x = 3;
    aliceP.y = 4;
    aliceP.flashUntil = 0;

    // 8B.5: Aegis Guard blocks thrown Seismic Bomb, unguarded second bomb blasts Bob to Ghost
    bobP.x = 5;
    bobP.y = 4;
    bobP.invulnUntil = 0;
    bobP.lives = 1;
    bobP.hp = 3;
    const guardAct = await wsBob.emit('use_powerup', { powerupId: 'guard' }, true);
    assert.equal(guardAct.ok, true);
    wsBob.clearEvent('guard_blocked');
    wsBob.clearEvent('bomb_exploded');
    const bombThrown1 = await wsAlice.emit(
      'use_powerup',
      { powerupId: 'bomb', mode: 'throw', tx: 5, ty: 4 },
      true
    );
    assert.equal(bombThrown1.ok, true);
    await wsBob.waitFor('guard_blocked', (g) => g.username === 'bob');
    await wsBob.waitFor('bomb_exploded');
    assert.equal(bobP.status, 'alive');

    bobP.guardUntil = 0;
    bobP.invulnUntil = 0;
    bobP.shields = 0;
    bobP.lives = 1;
    bobP.hp = 3;
    wsBob.clearEvent('bomb_hit');
    wsBob.clearEvent('bomb_exploded');
    const bombThrown2 = await wsAlice.emit(
      'use_powerup',
      { powerupId: 'bomb', mode: 'throw', tx: 5, ty: 4 },
      true
    );
    assert.equal(bombThrown2.ok, true);
    const bombHitEv = await wsBob.waitFor('bomb_hit', (e) => e.username === 'bob');
    assert.equal(bombHitEv.username, 'bob');
    assert.equal(bobP.status, 'ghost');

    // 8B.6: Ghost clicks an unclaimed map Life Heart to revive at its tile
    combatInternal.match.map.items.push({
      id: 'it_test_heart',
      type: 'life',
      x: 4,
      y: 4,
      value: 1,
      collected: false,
    });
    const claimAck = await wsBob.emit('ghost_claim_life', { x: 4, y: 4 }, true);
    assert.equal(claimAck.ok, true);
    assert.equal(bobP.status, 'alive');
    assert.equal(bobP.x, 4);
    assert.equal(bobP.y, 4);

    // 9. Explicit Sign Out marks Alice Offline immediately
    wsBob.clearEvent('presence_snapshot');
    const logoutRes = await apiJson(baseUrl, '/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutPresence = await wsBob.waitFor(
      'presence_snapshot',
      (p) => p.offline.some((u) => u.username === 'alice')
    );
    assert.ok(afterLogoutPresence.offline.some((u) => u.username === 'alice'));

    wsAlice.close();
    wsBob.close();
    console.log('ALL INTRANET INTEGRATION TESTS PASSED');
  } finally {
    await new Promise((r) => setTimeout(r, 60));
    if (typeof httpServer.closeAllConnections === 'function') {
      httpServer.closeAllConnections();
    }
    await new Promise((resolve) => httpServer.close(resolve));
    db.closeDb();
    try {
      fs.rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore locked file cleanup on Windows
    }
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
