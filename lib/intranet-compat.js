'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const driverInfo = {
  sqlite: 'unknown',
  passwordHash: 'unknown',
  http: 'unknown',
  realtime: 'unknown',
};

function tryRequire(name) {
  try {
    return require(name);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 1. SQLite Layer (better-sqlite3 primary if functional, else Node 22+ node:sqlite)
// ---------------------------------------------------------------------------

function normalizeRow(row) {
  if (row === undefined || row === null) return undefined;
  return { ...row };
}

function openDatabase(dbFilePath) {
  fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  const BetterSqlite3 = tryRequire('better-sqlite3');
  if (BetterSqlite3) {
    try {
      const db = new BetterSqlite3(dbFilePath);
      db.pragma('journal_mode = WAL');
      db.pragma('foreign_keys = ON');
      db.pragma('busy_timeout = 5000');
      driverInfo.sqlite = 'better-sqlite3';
      return db;
    } catch {
      // Fall back to built-in node:sqlite if native addon failed ABI/binary load
    }
  }

  const { DatabaseSync } = require('node:sqlite');
  driverInfo.sqlite = 'node:sqlite';
  const rawDb = new DatabaseSync(dbFilePath);
  rawDb.exec('PRAGMA journal_mode = WAL;');
  rawDb.exec('PRAGMA foreign_keys = ON;');
  rawDb.exec('PRAGMA busy_timeout = 5000;');

  let txDepth = 0;

  return {
    exec(sql) {
      return rawDb.exec(sql);
    },
    pragma(statement) {
      rawDb.exec(`PRAGMA ${statement};`);
    },
    prepare(sql) {
      const stmt = rawDb.prepare(sql);
      return {
        run(...params) {
          const res = stmt.run(...params);
          return {
            changes: Number(res.changes || 0),
            lastInsertRowid: Number(res.lastInsertRowid || 0),
          };
        },
        get(...params) {
          return normalizeRow(stmt.get(...params));
        },
        all(...params) {
          const rows = stmt.all(...params);
          return rows.map((r) => ({ ...r }));
        },
      };
    },
    transaction(fn) {
      return (...args) => {
        const isOuter = txDepth === 0;
        const savepoint = `sp_${txDepth}`;
        if (isOuter) {
          rawDb.exec('BEGIN IMMEDIATE;');
        } else {
          rawDb.exec(`SAVEPOINT ${savepoint};`);
        }
        txDepth += 1;
        try {
          const result = fn(...args);
          txDepth -= 1;
          if (isOuter) {
            rawDb.exec('COMMIT;');
          } else {
            rawDb.exec(`RELEASE SAVEPOINT ${savepoint};`);
          }
          return result;
        } catch (err) {
          txDepth -= 1;
          try {
            if (isOuter) {
              rawDb.exec('ROLLBACK;');
            } else {
              rawDb.exec(`ROLLBACK TO SAVEPOINT ${savepoint};`);
            }
          } catch {
            // ignore rollback errors
          }
          throw err;
        }
      };
    },
    close() {
      rawDb.close();
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Password Hashing (bcrypt -> pure-JS bcryptjs -> node:crypto scrypt)
// ---------------------------------------------------------------------------

let bcryptMod = tryRequire('bcrypt');
let hashDriver = 'bcrypt';
if (!bcryptMod) {
  bcryptMod = tryRequire('bcryptjs');
  hashDriver = bcryptMod ? 'bcryptjs' : 'node:crypto(scrypt)';
}
driverInfo.passwordHash = hashDriver;

function scryptHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `$scrypt$${salt}$${derived}`;
}

function scryptVerify(password, storedHash) {
  const parts = String(storedHash).split('$');
  // ['', 'scrypt', salt, hashHex]
  if (parts.length !== 4 || parts[1] !== 'scrypt') return false;
  const [, , salt, expectedHex] = parts;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

async function hashPassword(password) {
  if (bcryptMod) {
    return Promise.resolve(bcryptMod.hash(password, 10));
  }
  return scryptHash(password);
}

async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  if (storedHash.startsWith('$scrypt$')) {
    return scryptVerify(password, storedHash);
  }
  if (bcryptMod) {
    return Promise.resolve(bcryptMod.compare(password, storedHash));
  }
  return false;
}

// ---------------------------------------------------------------------------
// 3. Self-Contained Session Secret & Signed Auth Tokens (Zero External Deps)
// ---------------------------------------------------------------------------

function getOrCreateSecret(dataDir) {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const secretPath = path.join(dataDir, '.server_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch {
    // regenerate below
  }
  const created = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, created, { mode: 0o600 });
  return created;
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function signToken(payload, secret, ttlSeconds = 60 * 60 * 24 * 30) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + ttlSeconds,
    })
  );
  const data = `${header}.${body}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${data}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    if (parsed.exp && Math.floor(Date.now() / 1000) > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function formatCookie(name, value, opts = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path || '/'}`);
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(opts.maxAge)}`);
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${opts.sameSite || 'Lax'}`);
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

function appendSetCookie(res, cookieStr) {
  const current = res.getHeader('Set-Cookie');
  if (!current) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(current)) {
    res.setHeader('Set-Cookie', [...current, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [current, cookieStr]);
  }
}

// ---------------------------------------------------------------------------
// 4. HTTP App + Static File Server (express primary, node:http fallback)
// ---------------------------------------------------------------------------

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function createApp(publicDir, secret) {
  const expressMod = tryRequire('express');
  const expressSessionMod = tryRequire('express-session');

  if (expressMod) {
    driverInfo.http = expressSessionMod ? 'express + express-session' : 'express';
    const app = expressMod();
    app.set('trust proxy', 'loopback');
    app.use(expressMod.json({ limit: '1mb' }));
    if (expressSessionMod) {
      app.use(
        expressSessionMod({
          secret,
          resave: false,
          saveUninitialized: false,
          cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 30 },
        })
      );
    }
    app.use((req, res, next) => {
      req.cookies = parseCookies(req.headers.cookie);
      res.setCookie = (name, value, opts) => appendSetCookie(res, formatCookie(name, value, opts));
      res.clearCookieCompat = (name) =>
        appendSetCookie(res, formatCookie(name, '', { maxAge: 0 }));
      next();
    });
    app.use(
      expressMod.static(publicDir, {
        etag: true,
        setHeaders(res, filePath) {
          if (/\.(html|js|css)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    return app;
  }

  driverInfo.http = 'node:http';
  const resolvedPublic = path.resolve(publicDir);
  const middlewares = [];
  const routes = [];

  function matchRoute(pattern, pathname) {
    if (pattern === pathname) return {};
    if (!pattern.includes(':')) return null;
    const pParts = pattern.split('/').filter(Boolean);
    const uParts = pathname.split('/').filter(Boolean);
    if (pParts.length !== uParts.length) return null;
    const params = {};
    for (let i = 0; i < pParts.length; i += 1) {
      if (pParts[i].startsWith(':')) {
        params[pParts[i].slice(1)] = decodeURIComponent(uParts[i]);
      } else if (pParts[i] !== uParts[i]) {
        return null;
      }
    }
    return params;
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const contentType = req.headers['content-type'] || '';
      if (!contentType.includes('application/json')) {
        resolve({});
        return;
      }
      const chunks = [];
      let total = 0;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > 1024 * 1024) {
          reject(new Error('Request body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (chunks.length === 0) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          resolve({});
        }
      });
      req.on('error', reject);
    });
  }

  function serveStatic(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    let relPath = req.path === '/' ? 'index.html' : req.path.replace(/^\/+/, '');
    try {
      relPath = decodeURIComponent(relPath);
    } catch {
      res.status(400).send('Bad Request');
      return;
    }
    const candidate = path.resolve(resolvedPublic, relPath);
    if (
      candidate !== resolvedPublic &&
      !candidate.startsWith(resolvedPublic + path.sep)
    ) {
      res.status(403).send('Forbidden');
      return;
    }
    fs.stat(candidate, (err, stats) => {
      if (err || !stats.isFile()) {
        // SPA fallback only for non-API non-asset navigation
        if (!req.path.startsWith('/api/') && !path.extname(req.path)) {
          const indexFile = path.join(resolvedPublic, 'index.html');
          fs.readFile(indexFile, (idxErr, html) => {
            if (idxErr) {
              res.status(404).send('Not Found');
              return;
            }
            res.setHeader('Content-Type', MIME_TYPES['.html']);
            res.setHeader('Cache-Control', 'no-cache');
            res.statusCode = 200;
            res.end(req.method === 'HEAD' ? undefined : html);
          });
          return;
        }
        res.status(404).send('Not Found');
        return;
      }
      const ext = path.extname(candidate).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      if (ext === '.html' || ext === '.js' || ext === '.css') {
        res.setHeader('Cache-Control', 'no-cache');
      }
      res.statusCode = 200;
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(candidate).pipe(res);
    });
  }

  async function app(req, res) {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    req.path = parsedUrl.pathname;
    req.query = Object.fromEntries(parsedUrl.searchParams.entries());
    req.params = {};
    req.cookies = parseCookies(req.headers.cookie);

    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (obj) => {
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(obj));
    };
    res.send = (body) => {
      if (typeof body === 'object' && !Buffer.isBuffer(body)) {
        res.json(body);
        return;
      }
      if (!res.headersSent && !res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
      res.end(body);
    };
    res.setCookie = (name, value, opts) => appendSetCookie(res, formatCookie(name, value, opts));
    res.clearCookieCompat = (name) =>
      appendSetCookie(res, formatCookie(name, '', { maxAge: 0 }));

    try {
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        req.body = await readJsonBody(req);
      } else {
        req.body = {};
      }
    } catch {
      res.status(413).json({ error: 'Payload too large' });
      return;
    }

    let mwIndex = 0;
    const runNext = (err) => {
      if (err) {
        if (!res.headersSent) res.status(500).json({ error: 'Internal server error' });
        return;
      }
      if (mwIndex < middlewares.length) {
        const mw = middlewares[mwIndex++];
        try {
          mw(req, res, runNext);
        } catch (mwErr) {
          runNext(mwErr);
        }
        return;
      }

      for (const route of routes) {
        if (route.method !== req.method) continue;
        const params = matchRoute(route.pattern, req.path);
        if (params !== null) {
          req.params = params;
          Promise.resolve(route.handler(req, res)).catch((routeErr) => {
            console.error('[HTTP Error]', routeErr);
            if (!res.headersSent) {
              res.status(500).json({ error: 'Internal server error' });
            }
          });
          return;
        }
      }

      serveStatic(req, res);
    };

    runNext();
  }

  app.use = (fn) => {
    if (typeof fn === 'function') middlewares.push(fn);
  };
  app.get = (pattern, handler) => routes.push({ method: 'GET', pattern, handler });
  app.post = (pattern, handler) => routes.push({ method: 'POST', pattern, handler });
  app.put = (pattern, handler) => routes.push({ method: 'PUT', pattern, handler });
  app.delete = (pattern, handler) => routes.push({ method: 'DELETE', pattern, handler });

  return app;
}

// ---------------------------------------------------------------------------
// 5. Realtime Layer (socket.io primary, RFC 6455 WebSocket + client fallback)
// ---------------------------------------------------------------------------

const CLIENT_COMPAT_JS = `(function (global) {
  'use strict';

  function parseArgs(uri, opts) {
    if (uri && typeof uri === 'object') {
      return { uri: '', opts: uri };
    }
    return { uri: uri || '', opts: opts || {} };
  }

  function createSocket(uri, opts) {
    var parsed = parseArgs(uri, opts);
    var options = parsed.opts;
    var listeners = Object.create(null);
    var pendingAcks = Object.create(null);
    var ackSeq = 1;
    var ws = null;
    var explicitlyClosed = false;
    var reconnectTimer = null;
    var reconnectDelay = 600;
    var sendQueue = [];

    var socket = {
      id: null,
      connected: false,
      auth: options.auth || {},
      on: function (event, fn) {
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(fn);
        return socket;
      },
      once: function (event, fn) {
        function wrapper() {
          socket.off(event, wrapper);
          fn.apply(null, arguments);
        }
        return socket.on(event, wrapper);
      },
      off: function (event, fn) {
        if (!listeners[event]) return socket;
        if (!fn) {
          delete listeners[event];
          return socket;
        }
        listeners[event] = listeners[event].filter(function (f) { return f !== fn; });
        return socket;
      },
      emit: function (event) {
        var args = Array.prototype.slice.call(arguments, 1);
        var ackFn = null;
        if (args.length > 0 && typeof args[args.length - 1] === 'function') {
          ackFn = args.pop();
        }
        var pkt = { t: 'ev', e: event, d: args };
        if (ackFn) {
          var id = ackSeq++;
          pkt.id = id;
          pendingAcks[id] = ackFn;
        }
        var raw = JSON.stringify(pkt);
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(raw);
        } else {
          sendQueue.push(raw);
        }
        return socket;
      },
      connect: function () {
        explicitlyClosed = false;
        openSocket();
        return socket;
      },
      disconnect: function () {
        explicitlyClosed = true;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        if (ws) {
          try { ws.close(1000, 'client_disconnect'); } catch (_) {}
        }
        socket.connected = false;
        return socket;
      }
    };

    function trigger(event, args) {
      var list = listeners[event];
      if (!list || list.length === 0) return;
      var copy = list.slice();
      for (var i = 0; i < copy.length; i++) {
        try {
          copy[i].apply(null, args || []);
        } catch (err) {
          console.error('[socket client listener error]', event, err);
        }
      }
    }

    function buildWsUrl() {
      var base = parsed.uri;
      var loc = global.location;
      var proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
      var host = loc.host;
      if (base && /^https?:\\/\\//i.test(base)) {
        var u = new URL(base);
        proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
        host = u.host;
      }
      var rawPath = options.path || (loc.pathname.replace(/\\/index\\.html$/i, '').replace(/\\/+$/, '') + '/socket.io');
      var cleanPath = rawPath.replace(/\\/+$/, '') + '/?';
      var token = (socket.auth && socket.auth.token) ? String(socket.auth.token) : '';
      var qs = 'EIO=4&transport=websocket' + (token ? '&token=' + encodeURIComponent(token) : '');
      return proto + '//' + host + cleanPath + qs;
    }

    function openSocket() {
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      try {
        ws = new WebSocket(buildWsUrl());
      } catch (err) {
        trigger('connect_error', [err]);
        scheduleReconnect();
        return;
      }

      ws.onopen = function () {
        reconnectDelay = 600;
      };

      ws.onmessage = function (ev) {
        var msg;
        try {
          msg = JSON.parse(ev.data);
        } catch (_) {
          return;
        }
        if (msg.t === 'welcome') {
          socket.id = msg.sid;
          socket.connected = true;
          while (sendQueue.length > 0 && ws && ws.readyState === WebSocket.OPEN) {
            ws.send(sendQueue.shift());
          }
          trigger('connect', []);
        } else if (msg.t === 'ev') {
          var args = Array.isArray(msg.d) ? msg.d.slice() : [];
          if (msg.id) {
            args.push(function () {
              var replyArgs = Array.prototype.slice.call(arguments);
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ t: 'ack', id: msg.id, d: replyArgs }));
              }
            });
          }
          trigger(msg.e, args);
        } else if (msg.t === 'ack') {
          var fn = pendingAcks[msg.id];
          if (fn) {
            delete pendingAcks[msg.id];
            fn.apply(null, Array.isArray(msg.d) ? msg.d : []);
          }
        }
      };

      ws.onerror = function (err) {
        trigger('connect_error', [err]);
      };

      ws.onclose = function (ev) {
        var wasConnected = socket.connected;
        socket.connected = false;
        socket.id = null;
        if (wasConnected) {
          trigger('disconnect', [ev.reason || 'transport close']);
        }
        if (!explicitlyClosed && options.reconnection !== false) {
          scheduleReconnect();
        }
      };
    }

    function scheduleReconnect() {
      if (explicitlyClosed || reconnectTimer) return;
      reconnectTimer = setTimeout(function () {
        reconnectTimer = null;
        reconnectDelay = Math.min(reconnectDelay * 1.5, 3500);
        openSocket();
      }, reconnectDelay);
    }

    if (options.autoConnect !== false) {
      openSocket();
    }

    return socket;
  }

  global.io = createSocket;
})(typeof window !== 'undefined' ? window : globalThis);
`;

function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function createRealtimeServer(httpServer) {
  const socketIoMod = tryRequire('socket.io');
  if (socketIoMod && socketIoMod.Server) {
    driverInfo.realtime = 'socket.io';
    const io = new socketIoMod.Server(httpServer, {
      pingInterval: 25000,
      pingTimeout: 20000,
      cors: {
        origin: true,
        credentials: true,
      },
    });
    return io;
  }

  driverInfo.realtime = 'RFC6455 WebSocket (/socket.io compat)';

  // Intercept GET */socket.io/socket.io.js cleanly before Express/static handlers
  const existingListeners = httpServer.listeners('request').slice();
  httpServer.removeAllListeners('request');
  httpServer.on('request', (req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/socket.io/socket.io.js' || pathname.endsWith('/socket.io/socket.io.js')) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.end(CLIENT_COMPAT_JS);
      return;
    }
    for (const listener of existingListeners) {
      listener.call(httpServer, req, res);
    }
  });

  const ioEmitter = new EventEmitter();
  const socketsById = new Map();
  const roomsMap = new Map(); // roomName -> Set<socket>

  function addToRoom(socket, room) {
    if (!room) return;
    socket.rooms.add(room);
    let members = roomsMap.get(room);
    if (!members) {
      members = new Set();
      roomsMap.set(room, members);
    }
    members.add(socket);
  }

  function removeFromRoom(socket, room) {
    if (!room) return;
    socket.rooms.delete(room);
    const members = roomsMap.get(room);
    if (members) {
      members.delete(socket);
      if (members.size === 0) roomsMap.delete(room);
    }
  }

  function createEmitterTarget(targets) {
    return {
      emit(event, ...args) {
        for (const s of targets) {
          s.emit(event, ...args);
        }
      },
    };
  }

  const io = {
    on(event, fn) {
      ioEmitter.on(event, fn);
      return io;
    },
    off(event, fn) {
      ioEmitter.off(event, fn);
      return io;
    },
    to(room) {
      const members = roomsMap.get(room);
      return createEmitterTarget(members ? Array.from(members) : []);
    },
    in(room) {
      return io.to(room);
    },
    emit(event, ...args) {
      for (const s of socketsById.values()) {
        s.emit(event, ...args);
      }
    },
    sockets: {
      sockets: socketsById,
    },
  };

  httpServer.on('upgrade', (req, tcpSocket, head) => {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (!parsedUrl.pathname.startsWith('/socket.io') && !parsedUrl.pathname.includes('/socket.io')) {
      tcpSocket.destroy();
      return;
    }

    const wsKey = req.headers['sec-websocket-key'];
    if (!wsKey) {
      tcpSocket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      tcpSocket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    tcpSocket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '\r\n',
      ].join('\r\n')
    );
    tcpSocket.setNoDelay(true);

    const sid = crypto.randomBytes(10).toString('hex');
    const query = Object.fromEntries(parsedUrl.searchParams.entries());
    const cookies = parseCookies(req.headers.cookie);
    const token = query.token || cookies.echoes_token || '';

    const localEmitter = new EventEmitter();
    const pendingClientAcks = new Map();
    let ackCounter = 1;
    let closed = false;
    let isAlive = true;

    const sock = {
      id: sid,
      data: {},
      rooms: new Set(),
      handshake: {
        auth: { token },
        headers: req.headers,
        query,
      },
      on(event, fn) {
        localEmitter.on(event, fn);
        return sock;
      },
      once(event, fn) {
        localEmitter.once(event, fn);
        return sock;
      },
      off(event, fn) {
        localEmitter.off(event, fn);
        return sock;
      },
      join(room) {
        addToRoom(sock, room);
      },
      leave(room) {
        if (room !== sid) removeFromRoom(sock, room);
      },
      to(room) {
        const members = roomsMap.get(room);
        const filtered = members ? Array.from(members).filter((m) => m !== sock) : [];
        return createEmitterTarget(filtered);
      },
      emit(event, ...args) {
        if (closed || tcpSocket.destroyed) return false;
        let ackId;
        if (args.length > 0 && typeof args[args.length - 1] === 'function') {
          const cb = args.pop();
          ackId = ackCounter++;
          pendingClientAcks.set(ackId, cb);
        }
        const payload = JSON.stringify(
          ackId ? { t: 'ev', e: event, d: args, id: ackId } : { t: 'ev', e: event, d: args }
        );
        try {
          tcpSocket.write(encodeWsFrame(0x1, payload));
          return true;
        } catch {
          return false;
        }
      },
      disconnect(closeUnderlying = true) {
        cleanup('server namespace disconnect');
        if (closeUnderlying && !tcpSocket.destroyed) {
          try {
            tcpSocket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          } catch {
            // ignore
          }
          tcpSocket.destroy();
        }
      },
    };

    socketsById.set(sid, sock);
    addToRoom(sock, sid);

    function cleanup(reason) {
      if (closed) return;
      closed = true;
      clearInterval(pingTimer);
      socketsById.delete(sid);
      for (const room of Array.from(sock.rooms)) {
        removeFromRoom(sock, room);
      }
      localEmitter.emit('disconnect', reason || 'transport close');
    }

    const pingTimer = setInterval(() => {
      if (closed || tcpSocket.destroyed) return;
      if (!isAlive) {
        cleanup('ping timeout');
        tcpSocket.destroy();
        return;
      }
      isAlive = false;
      try {
        tcpSocket.write(encodeWsFrame(0x9, Buffer.from('hb')));
      } catch {
        cleanup('write failed');
        tcpSocket.destroy();
      }
    }, 25000);
    if (typeof pingTimer.unref === 'function') pingTimer.unref();

    let rxBuf = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
    let fragOpcode = null;
    let fragChunks = [];

    function handleTextMessage(rawStr) {
      let msg;
      try {
        msg = JSON.parse(rawStr);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'ev' && typeof msg.e === 'string') {
        const args = Array.isArray(msg.d) ? msg.d.slice() : [];
        if (msg.id) {
          args.push((...ackArgs) => {
            if (!closed && !tcpSocket.destroyed) {
              try {
                tcpSocket.write(
                  encodeWsFrame(0x1, JSON.stringify({ t: 'ack', id: msg.id, d: ackArgs }))
                );
              } catch {
                // ignore
              }
            }
          });
        }
        localEmitter.emit(msg.e, ...args);
      } else if (msg.t === 'ack' && msg.id) {
        const cb = pendingClientAcks.get(msg.id);
        if (cb) {
          pendingClientAcks.delete(msg.id);
          cb(...(Array.isArray(msg.d) ? msg.d : []));
        }
      }
    }

    function drainFrames() {
      while (rxBuf.length >= 2 && !closed) {
        const b0 = rxBuf[0];
        const b1 = rxBuf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (rxBuf.length < 4) return;
          payloadLen = rxBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (rxBuf.length < 10) return;
          const bigLen = rxBuf.readBigUInt64BE(2);
          if (bigLen > BigInt(1024 * 1024)) {
            cleanup('frame too large');
            tcpSocket.destroy();
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        if (payloadLen > 1024 * 1024) {
          cleanup('frame too large');
          tcpSocket.destroy();
          return;
        }

        const maskLen = masked ? 4 : 0;
        if (rxBuf.length < offset + maskLen + payloadLen) return;

        let maskKey = null;
        if (masked) {
          maskKey = rxBuf.subarray(offset, offset + 4);
          offset += 4;
        }

        const payload = Buffer.from(rxBuf.subarray(offset, offset + payloadLen));
        rxBuf = rxBuf.subarray(offset + payloadLen);

        if (masked && maskKey) {
          for (let i = 0; i < payload.length; i += 1) {
            payload[i] ^= maskKey[i & 3];
          }
        }

        if (opcode === 0x8) {
          try {
            tcpSocket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          } catch {
            // ignore
          }
          cleanup('client close frame');
          tcpSocket.end();
          return;
        }
        if (opcode === 0x9) {
          isAlive = true;
          try {
            tcpSocket.write(encodeWsFrame(0xa, payload));
          } catch {
            // ignore
          }
          continue;
        }
        if (opcode === 0xa) {
          isAlive = true;
          continue;
        }

        if (opcode === 0x0) {
          if (fragOpcode === null) continue;
          fragChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragChunks);
            const op = fragOpcode;
            fragOpcode = null;
            fragChunks = [];
            if (op === 0x1) handleTextMessage(full.toString('utf8'));
          }
        } else if (opcode === 0x1 || opcode === 0x2) {
          if (!fin) {
            fragOpcode = opcode;
            fragChunks = [payload];
          } else if (opcode === 0x1) {
            handleTextMessage(payload.toString('utf8'));
          }
        }
      }
    }

    tcpSocket.on('data', (chunk) => {
      isAlive = true;
      rxBuf = rxBuf.length === 0 ? chunk : Buffer.concat([rxBuf, chunk]);
      drainFrames();
    });
    tcpSocket.on('close', () => cleanup('socket closed'));
    tcpSocket.on('error', () => cleanup('socket error'));

    // Send welcome frame, then notify server connection handlers
    try {
      tcpSocket.write(encodeWsFrame(0x1, JSON.stringify({ t: 'welcome', sid })));
    } catch {
      cleanup('welcome write failed');
      return;
    }

    ioEmitter.emit('connection', sock);
    if (rxBuf.length > 0) drainFrames();
  });

  return io;
}

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push({ interface: ifaceName, address: entry.address });
      }
    }
  }
  return addresses;
}

module.exports = {
  driverInfo,
  openDatabase,
  hashPassword,
  verifyPassword,
  getOrCreateSecret,
  signToken,
  verifyToken,
  parseCookies,
  createApp,
  createRealtimeServer,
  getLanAddresses,
};
