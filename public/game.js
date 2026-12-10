import { AVATARS, getAvatar, renderAvatarSVG, drawAvatarToken } from './avatars.js';
import { soundEngine } from './sound.js';

const TOKEN_STORAGE_KEY = 'echoes_auth_token';

const DIRS = {
  N: { dx: 0, dy: -1 },
  S: { dx: 0, dy: 1 },
  E: { dx: 1, dy: 0 },
  W: { dx: -1, dy: 0 },
};

const MODIFIER_ORDER = ['darkout', 'seismic_flux', 'rich_vein', 'deep_echo'];

const state = {
  token: (() => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  })(),
  user: null,
  socket: null,
  connected: false,
  authMode: 'signin', // 'signin' | 'register'
  selectedAuthAvatar: 'warden',
  pendingRoomCode: new URLSearchParams(window.location.search).get('room')
    ? String(new URLSearchParams(window.location.search).get('room')).trim().toUpperCase()
    : '',

  isManualIdle: false,
  createVisibilityPrivate: false,
  createMemoryDepth: 1,

  presence: { online: [], offline: [] },
  publicRooms: [],
  room: null,
  match: null,

  loungeChat: [],
  roomChat: [],
  leaderboard: [],
  recentMatches: [],
  activeScoreTab: 'room',

  mentionCandidates: [],
  mentionSelectedIndex: 0,
  mentionTokenStart: -1,

  // Visual effects for Canvas
  shakePower: 0,
  eruptions: [], // { x, y, bornAt, username }
  decoyEffects: [], // { x, y, bornAt }
  pingEffects: [], // { x, y, label, byUsername, bornAt }
  dustMotes: [], // { x, y, vx, vy, alpha, color, size }
  ghostTargetTile: { x: 9, y: 6 },
  lastHeartbeatAt: 0,
};

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------

const el = {
  connectionPill: document.getElementById('connection-pill'),
  topbarProfile: document.getElementById('topbar-profile'),
  profileAvatarSlot: document.getElementById('profile-avatar-slot'),
  profileUsername: document.getElementById('profile-username'),
  profileCareerScore: document.getElementById('profile-career-score'),
  btnChangeAvatar: document.getElementById('btn-change-avatar'),
  btnToggleIdle: document.getElementById('btn-toggle-idle'),
  btnToggleAudio: document.getElementById('btn-toggle-audio'),
  btnSignOut: document.getElementById('btn-sign-out'),

  onlineCount: document.getElementById('online-count'),
  offlineCount: document.getElementById('offline-count'),
  onlineUsersList: document.getElementById('online-users-list'),
  offlineUsersList: document.getElementById('offline-users-list'),

  roomBrowserView: document.getElementById('room-browser-view'),
  roomArenaView: document.getElementById('room-arena-view'),
  joinCodeInput: document.getElementById('join-code-input'),
  btnJoinCode: document.getElementById('btn-join-code'),
  createRoomForm: document.getElementById('create-room-form'),
  roomNameInput: document.getElementById('room-name-input'),
  visPublicBtn: document.getElementById('room-visibility-public'),
  visPrivateBtn: document.getElementById('room-visibility-private'),
  depth1Btn: document.getElementById('room-depth-1'),
  depth2Btn: document.getElementById('room-depth-2'),
  depthHint: document.getElementById('depth-hint'),
  publicRoomsList: document.getElementById('public-rooms-list'),
  btnRefreshRooms: document.getElementById('btn-refresh-rooms'),

  arenaRoomName: document.getElementById('arena-room-name'),
  arenaRoomCode: document.getElementById('arena-room-code'),
  arenaDepthBadge: document.getElementById('arena-depth-badge'),
  arenaVisibilityBadge: document.getElementById('arena-visibility-badge'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnStartMatch: document.getElementById('btn-start-match'),
  btnReturnLobby: document.getElementById('btn-return-lobby'),
  btnLeaveRoom: document.getElementById('btn-leave-room'),

  hudPhase: document.getElementById('hud-phase'),
  matchTimer: document.getElementById('match-timer'),
  playerStatusBadge: document.getElementById('player-status-badge'),
  playerStreak: document.getElementById('player-streak'),
  moveHistoryTrail: document.getElementById('move-history-trail'),

  canvas: document.getElementById('game-canvas'),
  dpadOverlay: document.getElementById('dpad-overlay'),
  matchResultsBanner: document.getElementById('match-results-banner'),
  resultsHeadline: document.getElementById('results-headline'),
  resultsSubtext: document.getElementById('results-subtext'),
  resultsPodium: document.getElementById('results-podium'),
  btnResultsLobby: document.getElementById('btn-results-lobby'),

  lobbyControls: document.getElementById('lobby-controls'),
  emoteButtons: document.getElementById('emote-buttons'),
  modifierVotesGrid: document.getElementById('modifier-votes-grid'),
  ghostControls: document.getElementById('ghost-controls'),

  tabRoomScores: document.getElementById('tab-room-scores'),
  tabOfficeLeaderboard: document.getElementById('tab-office-leaderboard'),
  roomScoresPane: document.getElementById('room-scores-pane'),
  officeLeaderboardPane: document.getElementById('office-leaderboard-pane'),
  roomScoresList: document.getElementById('room-scores-list'),
  officeLeaderboardList: document.getElementById('office-leaderboard-list'),

  chatScopeTitle: document.getElementById('chat-scope-title'),
  chatFeed: document.getElementById('chat-feed'),
  chatForm: document.getElementById('chat-form'),
  chatInput: document.getElementById('chat-input'),
  mentionPopup: document.getElementById('mention-popup'),

  authModal: document.getElementById('auth-modal'),
  authInviteBanner: document.getElementById('auth-invite-banner'),
  authInviteCode: document.getElementById('auth-invite-code'),
  tabSignin: document.getElementById('tab-signin'),
  tabRegister: document.getElementById('tab-register'),
  authForm: document.getElementById('auth-form'),
  authUsername: document.getElementById('auth-username'),
  authPassword: document.getElementById('auth-password'),
  authAvatarSection: document.getElementById('auth-avatar-section'),
  authAvatarGrid: document.getElementById('auth-avatar-grid'),
  authError: document.getElementById('auth-error'),
  authSubmitBtn: document.getElementById('auth-submit-btn'),

  avatarModal: document.getElementById('avatar-modal'),
  swapAvatarGrid: document.getElementById('swap-avatar-grid'),
  btnCloseAvatarModal: document.getElementById('btn-close-avatar-modal'),

  toastContainer: document.getElementById('toast-container'),
};

const ctx = el.canvas.getContext('2d');

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRelativeTime(isoStr) {
  if (!isoStr) return 'unknown';
  const ts = Date.parse(isoStr);
  if (Number.isNaN(ts)) return 'recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function formatClock(isoStr) {
  const d = isoStr ? new Date(isoStr) : new Date();
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatTimer(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function setToken(token) {
  state.token = token || '';
  try {
    if (state.token) localStorage.setItem(TOKEN_STORAGE_KEY, state.token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage failures
  }
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const targetUrl = url.startsWith('/api/') ? `.${url}` : url;
  const resp = await fetch(targetUrl, {
    ...options,
    headers,
    credentials: 'same-origin',
  });
  let data = {};
  try {
    data = await resp.json();
  } catch {
    data = {};
  }
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

function showToast({ title, body, variant = 'default', durationMs = 5500, actionLabel, onAction }) {
  const card = document.createElement('div');
  card.className = `toast ${variant === 'invite' ? 'toast--invite' : ''} ${
    variant === 'danger' ? 'toast--danger' : ''
  }`;
  card.innerHTML = `
    <div class="toast-head">
      <div><strong>${escapeHtml(title)}</strong><div style="color:var(--text-secondary);font-size:0.78rem">${escapeHtml(body)}</div></div>
    </div>
  `;

  if (actionLabel && typeof onAction === 'function') {
    const actions = document.createElement('div');
    actions.className = 'toast-actions';
    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'btn btn-secondary btn-xs';
    dismissBtn.textContent = 'Dismiss';
    dismissBtn.addEventListener('click', () => card.remove());

    const actBtn = document.createElement('button');
    actBtn.type = 'button';
    actBtn.className = 'btn btn-primary btn-xs';
    actBtn.textContent = actionLabel;
    actBtn.addEventListener('click', () => {
      onAction();
      card.remove();
    });

    actions.append(dismissBtn, actBtn);
    card.appendChild(actions);
  }

  el.toastContainer.appendChild(card);
  if (durationMs > 0) {
    setTimeout(() => {
      card.remove();
    }, durationMs);
  }
}

function crownSvgMarkup() {
  return `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-label="#1 Leader"><path d="M2 12.5L1 5l4 3 3-5 3 5 4-3-1 7.5H2zm0 1.5h12v1.2H2V14z"/></svg>`;
}

// ---------------------------------------------------------------------------
// Move Risk Check (mirrors authoritative server rule for Canvas hidden clues)
// ---------------------------------------------------------------------------

function checkLocalMoveRisk(history, dir, memoryDepth, activeModifiers = []) {
  const len = history.length;
  if (len >= 1 && history[len - 1] === dir) return true;
  if (memoryDepth >= 2 && len >= 3) {
    if (history[len - 3] === history[len - 1] && history[len - 2] === dir) {
      return true;
    }
  }
  if (activeModifiers.includes('deep_echo') && len >= 2) {
    const prev = history[len - 1];
    const transition = `${prev}>${dir}`;
    const startIdx = Math.max(0, len - 5);
    for (let i = startIdx; i < len - 1; i += 1) {
      if (`${history[i]}>${history[i + 1]}` === transition) {
        return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Auth & Avatar Pickers
// ---------------------------------------------------------------------------

function renderAvatarPicker(container, selectedId, onSelect) {
  container.innerHTML = '';
  for (const av of AVATARS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `avatar-option ${av.id === selectedId ? 'is-selected' : ''}`;
    btn.dataset.avatarId = av.id;
    btn.innerHTML = `${renderAvatarSVG(av.id, 38)}<span>${escapeHtml(av.name)}</span>`;
    btn.addEventListener('click', () => onSelect(av.id));
    container.appendChild(btn);
  }
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isReg = mode === 'register';
  el.tabSignin.classList.toggle('is-active', !isReg);
  el.tabRegister.classList.toggle('is-active', isReg);
  el.tabSignin.setAttribute('aria-selected', String(!isReg));
  el.tabRegister.setAttribute('aria-selected', String(isReg));
  el.authAvatarSection.hidden = !isReg;
  el.authPassword.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
  el.authSubmitBtn.textContent = isReg ? 'Create Operative Account' : 'Sign In to Intranet';
  el.authError.hidden = true;
}

function updateProfileBar() {
  if (!state.user) {
    el.topbarProfile.hidden = true;
    el.authModal.hidden = false;
    return;
  }
  el.authModal.hidden = true;
  el.topbarProfile.hidden = false;
  el.profileAvatarSlot.innerHTML = renderAvatarSVG(state.user.avatar_id, 32);
  el.profileUsername.textContent = state.user.username;
  el.profileCareerScore.textContent = `${state.user.career_score} pts · ${state.user.wins} wins`;
}

function syncAudioButton() {
  const muted = soundEngine.isMuted();
  el.btnToggleAudio.textContent = muted ? 'Audio: Muted' : 'Audio: On';
  el.btnToggleAudio.setAttribute('aria-pressed', String(muted));
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  soundEngine.unlock();
  el.authError.hidden = true;

  const username = el.authUsername.value.trim();
  const password = el.authPassword.value;
  const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';

  try {
    const payload =
      state.authMode === 'register'
        ? { username, password, avatarId: state.selectedAuthAvatar }
        : { username, password };
    const res = await apiFetch(endpoint, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setToken(res.token);
    state.user = res.user;
    el.authPassword.value = '';
    updateProfileBar();
    connectRealtimeSocket();
  } catch (err) {
    el.authError.textContent = err.message;
    el.authError.hidden = false;
  }
}

async function handleSignOut() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore network issues during sign out
  }
  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }
  setToken('');
  state.user = null;
  state.connected = false;
  state.room = null;
  state.match = null;
  state.presence = { online: [], offline: [] };
  renderPresence();
  renderStageVisibility();
  updateConnectionPill(false);
  updateProfileBar();
}

// ---------------------------------------------------------------------------
// Socket.io Real-Time Connection & Handlers
// ---------------------------------------------------------------------------

function updateConnectionPill(isOnline) {
  state.connected = isOnline;
  el.connectionPill.textContent = isOnline ? 'LAN Connected' : 'Offline';
  el.connectionPill.className = `status-pill ${
    isOnline ? 'status-pill--online' : 'status-pill--offline'
  }`;
}

function connectRealtimeSocket() {
  if (!state.user || typeof window.io !== 'function') return;
  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }

  const basePath = window.location.pathname
    .replace(/\/index\.html$/i, '')
    .replace(/\/+$/, '');
  const sock = window.io({
    path: `${basePath}/socket.io`,
    auth: { token: state.token },
    reconnection: true,
  });
  state.socket = sock;

  sock.on('connect', () => {
    updateConnectionPill(true);
    if (state.pendingRoomCode) {
      const code = state.pendingRoomCode;
      state.pendingRoomCode = '';
      joinRoomByCode(code);
    }
  });

  sock.on('disconnect', () => {
    updateConnectionPill(false);
  });

  sock.on('auth_error', () => {
    handleSignOut();
  });

  sock.on('forced_logout', () => {
    setToken('');
    state.user = null;
    state.room = null;
    state.match = null;
    updateConnectionPill(false);
    updateProfileBar();
  });

  sock.on('presence_snapshot', (payload) => {
    state.presence = payload || { online: [], offline: [] };
    renderPresence();
  });

  sock.on('rooms_list', (list) => {
    state.publicRooms = Array.isArray(list) ? list : [];
    renderPublicRooms();
  });

  sock.on('room_state', (room) => {
    state.room = room;
    if (room && Array.isArray(room.chatHistory)) {
      state.roomChat = room.chatHistory;
    }
    renderStageVisibility();
    renderArenaHeader();
    renderLobbyControls();
    renderScoreboard();
    renderChatFeed();
  });

  sock.on('match_started', (matchState) => {
    state.match = matchState;
    state.eruptions = [];
    state.decoyEffects = [];
    state.pingEffects = [];
    el.matchResultsBanner.hidden = true;
    soundEngine.playMatchStart();
    renderStageVisibility();
    renderArenaHeader();
    renderMatchHud();
    renderScoreboard();
  });

  sock.on('match_state', (matchState) => {
    state.match = matchState;
    renderMatchHud();
    renderScoreboard();
    renderStageVisibility();
    checkHeartbeatTension();
  });

  sock.on('match_timer', ({ remainingSec }) => {
    if (state.match) {
      state.match.remainingSec = remainingSec;
      el.matchTimer.textContent = formatTimer(remainingSec);
    }
  });

  sock.on('predator_strike', (ev) => {
    state.shakePower = 18;
    state.eruptions.push({
      x: ev.x,
      y: ev.y,
      username: ev.username,
      bornAt: performance.now(),
    });
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 22);
    soundEngine.playPredatorStrike();

    const isMe = state.user && ev.userId === state.user.id;
    appendSystemChat(
      `PREDATOR ERUPTION: ${ev.username} repeated [${ev.patternLabel}] and became a Ghost!`
    );
    showToast({
      title: isMe ? 'Eliminated by Predator!' : `${ev.username} Triggered Predator`,
      body: `Repeated pattern ${ev.patternLabel}.`,
      variant: 'danger',
      durationMs: 4200,
    });
  });

  sock.on('shard_collected', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#14b8a6', 14);
    if (state.user && ev.userId === state.user.id) {
      soundEngine.playShardPickup();
    }
  });

  sock.on('player_escaped', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#f59e0b', 20);
    if (state.user && ev.userId === state.user.id) {
      soundEngine.playPortalEscape();
    }
    appendSystemChat(
      `PORTAL ESCAPE: ${ev.username} exited (#${ev.placement}, +${ev.bonus} pts)!`
    );
  });

  sock.on('decoy_vibration', (ev) => {
    state.decoyEffects.push({
      x: ev.x,
      y: ev.y,
      bornAt: performance.now(),
    });
    soundEngine.playDecoyTremor();
  });

  sock.on('spectator_ping_event', (ev) => {
    state.pingEffects.push({
      x: ev.x,
      y: ev.y,
      label: ev.label,
      byUsername: ev.byUsername,
      bornAt: performance.now(),
    });
    soundEngine.playDecoyTremor();
  });

  sock.on('player_emote', (ev) => {
    if (state.user && ev.userId === state.user.id) {
      soundEngine.playEmotePop();
    }
  });

  sock.on('match_ended', ({ reason, outcome }) => {
    if (state.match) state.match.ended = true;
    renderMatchResults(reason, outcome);
    renderArenaHeader();
    refreshMyProfile();
  });

  sock.on('returned_to_lobby', (room) => {
    state.match = null;
    state.room = room;
    el.matchResultsBanner.hidden = true;
    renderStageVisibility();
    renderArenaHeader();
    renderLobbyControls();
    renderMatchHud();
    renderScoreboard();
  });

  sock.on('room_invite', (invite) => {
    soundEngine.playInviteAlert();
    showToast({
      title: `Invite from ${invite.fromUsername}`,
      body: `Join "${invite.roomName}" (${invite.roomCode}) · ${invite.memoryDepth}-Step`,
      variant: 'invite',
      durationMs: 12000,
      actionLabel: 'Join Room',
      onAction: () => joinRoomByCode(invite.roomCode),
    });
  });

  sock.on('chat_history', ({ scope, messages }) => {
    if (scope === 'lounge') {
      state.loungeChat = Array.isArray(messages) ? messages : [];
      if (!state.room) renderChatFeed();
    }
  });

  sock.on('chat_message', (msg) => {
    if (msg.scope === 'room') {
      state.roomChat.push(msg);
      if (state.roomChat.length > 80) state.roomChat.shift();
    } else {
      state.loungeChat.push(msg);
      if (state.loungeChat.length > 80) state.loungeChat.shift();
    }
    if (
      state.user &&
      Array.isArray(msg.mentions) &&
      msg.mentions.includes(state.user.id) &&
      msg.userId !== state.user.id
    ) {
      soundEngine.playMentionChime();
    }
    renderChatFeed();
  });

  sock.on('leaderboard_snapshot', (data) => {
    if (data && Array.isArray(data.leaderboard)) {
      state.leaderboard = data.leaderboard;
      state.recentMatches = data.recentMatches || [];
      renderScoreboard();
    }
  });
}

async function refreshMyProfile() {
  try {
    const res = await apiFetch('/api/auth/me');
    if (res.user) {
      state.user = res.user;
      updateProfileBar();
    }
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Presence & Room Actions
// ---------------------------------------------------------------------------

function renderPresence() {
  const online = state.presence.online || [];
  const offline = state.presence.offline || [];

  el.onlineCount.textContent = `${online.length} Online`;
  el.offlineCount.textContent = `${offline.length} Offline`;

  el.onlineUsersList.innerHTML = '';
  if (online.length === 0) {
    el.onlineUsersList.innerHTML = '<li class="empty-state">No coworkers online yet.</li>';
  } else {
    for (const u of online) {
      const li = document.createElement('li');
      li.className = 'presence-item';
      const statusClass =
        u.status === 'In Match'
          ? 'presence-sub--match'
          : u.status === 'Idle'
          ? 'presence-sub--idle'
          : 'presence-sub--lobby';
      const isMe = state.user && u.id === state.user.id;
      const canInvite =
        Boolean(state.room) &&
        !isMe &&
        u.roomCode !== state.room.code;

      li.innerHTML = `
        <div class="presence-user">
          <span class="avatar-slot">${renderAvatarSVG(u.avatar_id, 30)}</span>
          <div class="presence-user-text">
            <span class="presence-username">${escapeHtml(u.username)}${isMe ? ' (You)' : ''}</span>
            <span class="presence-sub ${statusClass}">${escapeHtml(u.status)}</span>
          </div>
        </div>
      `;

      if (canInvite) {
        const invBtn = document.createElement('button');
        invBtn.type = 'button';
        invBtn.className = 'btn btn-secondary btn-xs';
        invBtn.textContent = 'Invite';
        invBtn.addEventListener('click', () => sendDirectInvite(u.id, u.username));
        li.appendChild(invBtn);
      }
      el.onlineUsersList.appendChild(li);
    }
  }

  el.offlineUsersList.innerHTML = '';
  if (offline.length === 0) {
    el.offlineUsersList.innerHTML = '<li class="empty-state">All registered coworkers are online.</li>';
  } else {
    for (const u of offline) {
      const li = document.createElement('li');
      li.className = 'presence-item presence-item--offline';
      li.innerHTML = `
        <div class="presence-user">
          <span class="avatar-slot">${renderAvatarSVG(u.avatar_id, 28)}</span>
          <div class="presence-user-text">
            <span class="presence-username">${escapeHtml(u.username)}</span>
            <span class="presence-sub">Last seen ${escapeHtml(formatRelativeTime(u.last_seen))}</span>
          </div>
        </div>
      `;
      el.offlineUsersList.appendChild(li);
    }
  }
}

function sendDirectInvite(targetUserId, targetUsername) {
  if (!state.socket || !state.room) return;
  state.socket.emit(
    'send_invite',
    { targetUserId, roomCode: state.room.code },
    (res) => {
      if (res && res.ok) {
        showToast({
          title: 'Invite Sent',
          body: `Pinged ${targetUsername} to join ${state.room.code}.`,
          durationMs: 2800,
        });
      } else {
        showToast({
          title: 'Invite Failed',
          body: (res && res.error) || 'Could not reach coworker.',
          variant: 'danger',
        });
      }
    }
  );
}

function renderPublicRooms() {
  const list = state.publicRooms || [];
  el.publicRoomsList.innerHTML = '';
  if (list.length === 0) {
    el.publicRoomsList.innerHTML =
      '<p class="empty-state">No public rooms open yet. Create one to start.</p>';
    return;
  }

  for (const r of list) {
    const row = document.createElement('div');
    row.className = 'public-room-row';
    row.innerHTML = `
      <div class="public-room-info">
        <span class="public-room-title">${escapeHtml(r.name)}</span>
        <span class="public-room-meta">
          <span class="code-pill">${escapeHtml(r.code)}</span>
          <span>${r.memoryDepth}-Step</span>
          <span>${r.playerCount}/${r.maxPlayers} Operatives</span>
          <span>${r.state === 'match' ? 'In Match' : 'Lobby'}</span>
        </span>
      </div>
    `;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-sm';
    btn.textContent = r.state === 'match' ? 'Spectate' : 'Join';
    btn.addEventListener('click', () => joinRoomByCode(r.code));
    row.appendChild(btn);
    el.publicRoomsList.appendChild(row);
  }
}

function joinRoomByCode(code) {
  if (!state.socket || !code) return;
  const clean = String(code).trim().toUpperCase();
  state.socket.emit('join_room', { roomCode: clean }, (res) => {
    if (!res || !res.ok) {
      showToast({
        title: 'Cannot Join Room',
        body: (res && res.error) || `Room ${clean} not found.`,
        variant: 'danger',
      });
      return;
    }
    state.room = res.room;
    state.match = res.match || null;
    state.roomChat = (res.room && res.room.chatHistory) || [];
    el.matchResultsBanner.hidden = true;
    renderStageVisibility();
    renderArenaHeader();
    renderLobbyControls();
    renderMatchHud();
    renderScoreboard();
    renderChatFeed();
    renderPresence();
  });
}

function renderStageVisibility() {
  const inRoom = Boolean(state.room);
  el.roomBrowserView.hidden = inRoom;
  el.roomArenaView.hidden = !inRoom;

  const inMatch = Boolean(inRoom && state.room.state === 'match' && state.match);
  el.lobbyControls.hidden = !inRoom || inMatch;

  const myPlayer =
    inMatch && state.user
      ? state.match.players.find((p) => p.userId === state.user.id)
      : null;
  const isGhost = Boolean(inMatch && !state.match.ended && myPlayer && myPlayer.status === 'ghost');
  el.ghostControls.hidden = !isGhost;

  el.chatScopeTitle.textContent = inRoom
    ? `Room ${state.room.code} Comms`
    : 'Office Lounge Comms';
}

function renderArenaHeader() {
  if (!state.room) return;
  el.arenaRoomName.textContent = state.room.name;
  el.arenaRoomCode.textContent = state.room.code;
  el.arenaDepthBadge.textContent = `${state.room.memoryDepth}-Step Memory`;
  el.arenaVisibilityBadge.textContent = state.room.isPrivate ? 'Private' : 'Public';

  const isHost = Boolean(state.user && state.room.hostUserId === state.user.id);
  const inMatch = state.room.state === 'match' && state.match;

  el.btnStartMatch.hidden = !(isHost && !inMatch);
  el.btnReturnLobby.hidden = !(isHost && inMatch);
  el.btnResultsLobby.hidden = !isHost;
}

function renderLobbyControls() {
  if (!state.room || state.room.state !== 'lobby') return;
  const myMember = state.user
    ? state.room.members.find((m) => m.userId === state.user.id)
    : null;
  const myVotes = new Set(myMember ? myMember.votes : []);

  for (const modId of MODIFIER_ORDER) {
    const mod = state.room.modifiers[modId];
    if (!mod) continue;
    const count = state.room.modifierVotes[modId] || 0;
    const isActive = (state.room.activeModifiers || []).includes(modId);
    const hasVoted = myVotes.has(modId);

    let card = el.modifierVotesGrid.querySelector(`[data-modifier-id="${modId}"]`);
    if (!card) {
      card = document.createElement('button');
      card.type = 'button';
      card.id = `mod-vote-${modId}`;
      card.className = 'mod-card';
      card.dataset.modifierId = modId;
      card.innerHTML = `
        <div class="mod-card-head">
          <span class="mod-title">${escapeHtml(mod.name)}</span>
          <span class="mod-votes"></span>
        </div>
        <span class="mod-desc">${escapeHtml(mod.description)}</span>
      `;
      el.modifierVotesGrid.appendChild(card);
    }

    card.classList.toggle('is-voted', hasVoted);
    card.setAttribute('aria-pressed', String(hasVoted));
    const votesEl = card.querySelector('.mod-votes');
    if (votesEl) {
      votesEl.textContent = `${count}${isActive ? ' ✓' : ''}`;
    }
  }
}

function renderMatchHud() {
  if (!state.room) return;
  if (state.room.state !== 'match' || !state.match) {
    el.hudPhase.textContent = 'Lobby Sandbox';
    el.matchTimer.textContent = '02:00';
    el.playerStatusBadge.textContent = 'Staging';
    el.playerStatusBadge.className = 'hud-value';
    el.playerStreak.textContent = '0';
    el.moveHistoryTrail.textContent = 'Use WASD / Arrows to walk';
    return;
  }

  el.hudPhase.textContent = state.match.ended ? 'Match Complete' : 'Subterranean Run';
  el.matchTimer.textContent = formatTimer(state.match.remainingSec);

  const me = state.user
    ? state.match.players.find((p) => p.userId === state.user.id)
    : null;

  if (!me) {
    el.playerStatusBadge.textContent = 'Spectator';
    el.playerStatusBadge.className = 'hud-value';
    el.playerStreak.textContent = '0';
    el.moveHistoryTrail.textContent = '—';
    return;
  }

  const statusMap = {
    alive: { label: 'Alive', cls: 'hud-value hud-value--alive' },
    ghost: { label: 'Ghost', cls: 'hud-value hud-value--ghost' },
    escaped: { label: 'Escaped', cls: 'hud-value hud-value--escaped' },
  };
  const info = statusMap[me.status] || { label: me.status, cls: 'hud-value' };
  el.playerStatusBadge.textContent = info.label;
  el.playerStatusBadge.className = info.cls;
  el.playerStreak.textContent = String(me.streak || 0);

  const arrowMap = { N: '↑', S: '↓', E: '→', W: '←' };
  const trail = (me.actionHistory || []).map((d) => arrowMap[d] || d).join(' ');
  el.moveHistoryTrail.textContent = trail || 'Awaiting 1st step';
}

function renderMatchResults(reason, outcome) {
  el.matchResultsBanner.hidden = false;
  const reasonMap = {
    all_resolved: 'All operatives resolved!',
    time_expired: 'Cavern oxygen timer expired!',
  };
  el.resultsHeadline.textContent =
    outcome && outcome.winner
      ? `Winner: ${outcome.winner.username}`
      : 'Expedition Ended';
  el.resultsSubtext.textContent = `${reasonMap[reason] || 'Expedition finished.'} Career stats saved to SQLite.`;

  el.resultsPodium.innerHTML = '';
  const summary = (outcome && outcome.summary) || [];
  summary.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'podium-row';
    row.innerHTML = `
      <span>#${idx + 1} ${escapeHtml(p.username)} (${escapeHtml(p.status)})</span>
      <strong class="tabular" style="color:var(--amber)">${p.score} pts</strong>
    `;
    el.resultsPodium.appendChild(row);
  });
}

// ---------------------------------------------------------------------------
// Scoreboard & All-Time Office Leaderboard
// ---------------------------------------------------------------------------

function renderScoreboard() {
  // Room scores
  el.roomScoresList.innerHTML = '';
  if (!state.room) {
    el.roomScoresList.innerHTML =
      '<li class="empty-state">Join or create a room to track live scores.</li>';
  } else if (state.room.state === 'match' && state.match) {
    const sorted = [...state.match.players].sort((a, b) => b.score - a.score);
    sorted.forEach((p, idx) => {
      const li = document.createElement('li');
      li.className = 'score-row';
      const isLeader = idx === 0 && p.score > 0;
      li.innerHTML = `
        <div class="score-left">
          ${isLeader ? `<span class="crown-badge">${crownSvgMarkup()}</span>` : `<span class="rank-num">#${idx + 1}</span>`}
          <span class="avatar-slot">${renderAvatarSVG(p.avatarId, 28)}</span>
          <div class="score-meta">
            <span class="score-name">${escapeHtml(p.username)}</span>
            <span class="score-sub">Streak ${p.streak} · Shards ${p.shards}</span>
          </div>
        </div>
        <div class="score-right">
          <div class="score-pts">${p.score}</div>
          <div class="score-status score-status--${escapeHtml(p.status)}">${escapeHtml(p.status)}</div>
        </div>
      `;
      el.roomScoresList.appendChild(li);
    });
  } else {
    state.room.members.forEach((m, idx) => {
      const li = document.createElement('li');
      li.className = 'score-row';
      const isHost = m.userId === state.room.hostUserId;
      li.innerHTML = `
        <div class="score-left">
          <span class="rank-num">#${idx + 1}</span>
          <span class="avatar-slot">${renderAvatarSVG(m.avatarId, 28)}</span>
          <div class="score-meta">
            <span class="score-name">${escapeHtml(m.username)}</span>
            <span class="score-sub">${isHost ? 'Room Host' : 'In Lobby'}</span>
          </div>
        </div>
        <div class="score-right">
          <div class="score-status score-status--alive">Ready</div>
        </div>
      `;
      el.roomScoresList.appendChild(li);
    });
  }

  // All-Time Office Leaderboard
  el.officeLeaderboardList.innerHTML = '';
  if (!state.leaderboard || state.leaderboard.length === 0) {
    el.officeLeaderboardList.innerHTML =
      '<li class="empty-state">Complete a match to populate the Office Leaderboard.</li>';
  } else {
    state.leaderboard.forEach((u, idx) => {
      const li = document.createElement('li');
      li.className = 'score-row';
      const isLeader = idx === 0 && u.career_score > 0;
      li.innerHTML = `
        <div class="score-left">
          ${isLeader ? `<span class="crown-badge">${crownSvgMarkup()}</span>` : `<span class="rank-num">#${idx + 1}</span>`}
          <span class="avatar-slot">${renderAvatarSVG(u.avatar_id, 28)}</span>
          <div class="score-meta">
            <span class="score-name">${escapeHtml(u.username)}</span>
            <span class="score-sub">${u.wins} wins · Best streak ${u.best_streak}</span>
          </div>
        </div>
        <div class="score-right">
          <div class="score-pts">${u.career_score}</div>
          <div class="score-sub">${u.escapes} escapes</div>
        </div>
      `;
      el.officeLeaderboardList.appendChild(li);
    });
  }
}

// ---------------------------------------------------------------------------
// Chat & @Mention Autocomplete
// ---------------------------------------------------------------------------

function formatChatBodyWithMentions(text) {
  const escaped = escapeHtml(text);
  return escaped.replace(
    /@([A-Za-z0-9_-]{2,20})/g,
    '<span class="mention-token">@$1</span>'
  );
}

function appendSystemChat(text) {
  const sysMsg = {
    id: `sys_${Date.now()}_${Math.random()}`,
    scope: state.room ? 'room' : 'lounge',
    system: true,
    text,
    createdAt: new Date().toISOString(),
  };
  if (state.room) state.roomChat.push(sysMsg);
  else state.loungeChat.push(sysMsg);
  renderChatFeed();
}

function renderChatFeed() {
  const msgs = state.room ? state.roomChat : state.loungeChat;
  el.chatFeed.innerHTML = '';
  if (msgs.length === 0) {
    el.chatFeed.innerHTML =
      '<p class="empty-state">No transmissions yet. Tag coworkers with @username.</p>';
    return;
  }

  for (const m of msgs) {
    const div = document.createElement('div');
    if (m.system) {
      div.className = 'chat-msg chat-msg--system';
      div.textContent = m.text;
    } else {
      const mentionedMe =
        state.user && Array.isArray(m.mentions) && m.mentions.includes(state.user.id);
      div.className = `chat-msg ${mentionedMe ? 'chat-msg--mentioned' : ''}`;
      div.innerHTML = `
        <div class="chat-msg-head">
          <span class="chat-author">
            <span class="avatar-slot">${renderAvatarSVG(m.avatarId || 'warden', 18)}</span>
            <span>${escapeHtml(m.username)}</span>
          </span>
          <span class="chat-time">${escapeHtml(formatClock(m.createdAt))}</span>
        </div>
        <div>${formatChatBodyWithMentions(m.text)}</div>
      `;
    }
    el.chatFeed.appendChild(div);
  }
  el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
}

function getAllKnownCoworkers() {
  const map = new Map();
  for (const u of state.presence.online || []) map.set(u.username.toLowerCase(), u);
  for (const u of state.presence.offline || []) {
    if (!map.has(u.username.toLowerCase())) map.set(u.username.toLowerCase(), u);
  }
  if (state.user && !map.has(state.user.username.toLowerCase())) {
    map.set(state.user.username.toLowerCase(), state.user);
  }
  const list = Array.from(map.values()).map((u) => ({
    username: u.username,
    avatarId: u.avatar_id || 'warden',
    tag: u.status || 'Offline',
  }));
  if (state.room) {
    list.unshift({ username: 'here', avatarId: 'sonar', tag: 'Everyone in room' });
  }
  return list;
}

function updateMentionAutocomplete() {
  const val = el.chatInput.value;
  const cursor = el.chatInput.selectionStart ?? val.length;
  const beforeCursor = val.slice(0, cursor);
  const match = beforeCursor.match(/(?:^|\s)@([A-Za-z0-9_-]*)$/);

  if (!match) {
    closeMentionPopup();
    return;
  }

  const query = match[1].toLowerCase();
  state.mentionTokenStart = cursor - match[1].length - 1;
  const matches = getAllKnownCoworkers()
    .filter((c) => c.username.toLowerCase().startsWith(query))
    .slice(0, 6);

  if (matches.length === 0) {
    closeMentionPopup();
    return;
  }

  state.mentionCandidates = matches;
  state.mentionSelectedIndex = 0;
  renderMentionPopup();
}

function renderMentionPopup() {
  el.mentionPopup.innerHTML = '';
  el.mentionPopup.hidden = false;
  state.mentionCandidates.forEach((cand, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mention-option ${idx === state.mentionSelectedIndex ? 'is-active' : ''}`;
    btn.innerHTML = `
      <span>@${escapeHtml(cand.username)}</span>
      <span style="font-size:0.7rem;color:var(--text-secondary)">${escapeHtml(cand.tag)}</span>
    `;
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      applyMentionCandidate(cand.username);
    });
    el.mentionPopup.appendChild(btn);
  });
}

function closeMentionPopup() {
  state.mentionCandidates = [];
  state.mentionSelectedIndex = 0;
  state.mentionTokenStart = -1;
  el.mentionPopup.hidden = true;
}

function applyMentionCandidate(username) {
  const val = el.chatInput.value;
  const cursor = el.chatInput.selectionStart ?? val.length;
  if (state.mentionTokenStart < 0) return;
  const prefix = val.slice(0, state.mentionTokenStart);
  const suffix = val.slice(cursor);
  const inserted = `@${username} `;
  el.chatInput.value = prefix + inserted + suffix;
  const nextPos = (prefix + inserted).length;
  el.chatInput.setSelectionRange(nextPos, nextPos);
  closeMentionPopup();
  el.chatInput.focus();
}

// ---------------------------------------------------------------------------
// Input Handling (WASD / Arrow Keys / Canvas Click / D-Pad)
// ---------------------------------------------------------------------------

function dispatchDirection(dir) {
  if (!state.room || !state.socket) return;
  soundEngine.unlock();

  if (state.room.state === 'lobby') {
    state.socket.emit('lobby_move', { dir });
    soundEngine.playFootstep(0);
    return;
  }

  if (state.room.state === 'match' && state.match && !state.match.ended) {
    state.socket.emit('player_move', { dir }, (res) => {
      if (!res) return;
      if (res.blocked) {
        soundEngine.playWallBump();
      } else if (!res.eliminated) {
        soundEngine.playFootstep(0.2);
      }
    });
  }
}

function checkHeartbeatTension() {
  if (!state.match || state.match.ended || !state.user) return;
  const me = state.match.players.find((p) => p.userId === state.user.id);
  if (!me || me.status !== 'alive') return;

  let dangerCount = 0;
  for (const dir of ['N', 'S', 'E', 'W']) {
    const nx = me.x + DIRS[dir].dx;
    const ny = me.y + DIRS[dir].dy;
    if (
      nx >= 0 &&
      nx < state.match.width &&
      ny >= 0 &&
      ny < state.match.height &&
      state.match.grid[ny][nx] !== 1
    ) {
      if (
        checkLocalMoveRisk(
          me.actionHistory || [],
          dir,
          state.match.memoryDepth,
          state.match.activeModifiers || []
        )
      ) {
        dangerCount += 1;
      }
    }
  }

  const now = performance.now();
  if (dangerCount >= 2 && now - state.lastHeartbeatAt > 1800) {
    state.lastHeartbeatAt = now;
    soundEngine.playHeartbeatPulse(Math.min(1, dangerCount / 3));
  }
}

function spawnBurstParticles(gridX, gridY, color, count) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.02 + Math.random() * 0.08;
    state.dustMotes.push({
      x: gridX + 0.5,
      y: gridY + 0.5,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.015,
      alpha: 0.95,
      color,
      size: 2 + Math.random() * 2.5,
    });
  }
}

function handleCanvasClick(event) {
  if (!state.room || !state.socket) return;
  soundEngine.unlock();

  const rect = el.canvas.getBoundingClientRect();
  const normX = (event.clientX - rect.left) / rect.width;
  const normY = (event.clientY - rect.top) / rect.height;

  if (state.room.state === 'lobby') {
    const gx = Math.floor(normX * state.room.lobbyWidth);
    const gy = Math.floor(normY * state.room.lobbyHeight);
    state.socket.emit('lobby_move', { x: gx, y: gy });
    soundEngine.playFootstep(0);
    return;
  }

  if (state.room.state === 'match' && state.match && !state.match.ended) {
    const gx = Math.max(0, Math.min(state.match.width - 1, Math.floor(normX * state.match.width)));
    const gy = Math.max(0, Math.min(state.match.height - 1, Math.floor(normY * state.match.height)));
    const me = state.user
      ? state.match.players.find((p) => p.userId === state.user.id)
      : null;

    if (me && me.status === 'ghost') {
      state.ghostTargetTile = { x: gx, y: gy };
      state.socket.emit('spectator_decoy', { x: gx, y: gy }, (res) => {
        if (res && !res.ok && res.error) {
          showToast({ title: 'Decoy Recharging', body: res.error, durationMs: 1800 });
        }
      });
      return;
    }

    if (me && me.status === 'alive') {
      const dx = gx - me.x;
      const dy = gy - me.y;
      if (dx === 0 && dy === 0) return;
      if (Math.abs(dx) >= Math.abs(dy)) {
        dispatchDirection(dx > 0 ? 'E' : 'W');
      } else {
        dispatchDirection(dy > 0 ? 'S' : 'N');
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 60fps Canvas Renderer (Lobby Sandbox + Subterranean Cavern & Hidden Clues)
// ---------------------------------------------------------------------------

function drawSubtleFractureClue(c, px, py, tileSize, intensity, now) {
  const pulse = 0.45 + 0.55 * Math.sin(now * 0.008 + px * 0.13 + py * 0.19);
  const alpha = intensity * pulse;

  c.save();
  // Branching hairline basalt crack
  c.strokeStyle = `rgba(239, 68, 68, ${(alpha * 0.65).toFixed(3)})`;
  c.lineWidth = 1.25;
  c.beginPath();
  c.moveTo(px + tileSize * 0.25, py + tileSize * 0.35);
  c.lineTo(px + tileSize * 0.48, py + tileSize * 0.52);
  c.lineTo(px + tileSize * 0.72, py + tileSize * 0.44);
  c.moveTo(px + tileSize * 0.48, py + tileSize * 0.52);
  c.lineTo(px + tileSize * 0.56, py + tileSize * 0.76);
  c.stroke();

  // Micro-flicker along border seam
  c.strokeStyle = `rgba(245, 158, 11, ${(alpha * 0.42).toFixed(3)})`;
  c.lineWidth = 1.4;
  c.strokeRect(px + 2.5, py + 2.5, tileSize - 5, tileSize - 5);

  // Occasional subtle rising dust spark
  if (Math.sin(now * 0.014 + px + py) > 0.78) {
    const drift = ((now * 0.02 + px) % 10);
    c.fillStyle = `rgba(239, 68, 68, ${(alpha * 0.75).toFixed(3)})`;
    c.beginPath();
    c.arc(px + tileSize * 0.52, py + tileSize * 0.65 - drift, 1.8, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function renderCanvasFrame(now) {
  const w = el.canvas.width;
  const h = el.canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle dark slate backdrop
  ctx.fillStyle = '#090c10';
  ctx.fillRect(0, 0, w, h);

  if (!state.room) {
    requestAnimationFrame(renderCanvasFrame);
    return;
  }

  ctx.save();

  // Camera shake decay
  if (state.shakePower > 0.2) {
    const sx = (Math.random() - 0.5) * state.shakePower;
    const sy = (Math.random() - 0.5) * state.shakePower;
    ctx.translate(sx, sy);
    state.shakePower *= 0.88;
  } else {
    state.shakePower = 0;
  }

  if (state.room.state === 'lobby') {
    renderLobbySandbox(ctx, w, h, now);
  } else if (state.room.state === 'match' && state.match) {
    renderMatchCavern(ctx, w, h, now);
  }

  ctx.restore();
  requestAnimationFrame(renderCanvasFrame);
}

function renderLobbySandbox(c, w, h, now) {
  const cols = state.room.lobbyWidth || 15;
  const rows = state.room.lobbyHeight || 9;
  const tileSize = Math.min(w / cols, h / rows);
  const offsetX = (w - cols * tileSize) / 2;
  const offsetY = (h - rows * tileSize) / 2;

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const px = offsetX + x * tileSize;
      const py = offsetY + y * tileSize;
      const checker = (x + y) % 2 === 0;
      c.fillStyle = checker ? '#11161d' : '#141a22';
      c.fillRect(px, py, tileSize, tileSize);

      c.strokeStyle = 'rgba(255,255,255,0.045)';
      c.lineWidth = 1;
      c.strokeRect(px, py, tileSize, tileSize);

      // Decorative staging ring in center
      if (x === Math.floor(cols / 2) && y === Math.floor(rows / 2)) {
        c.strokeStyle = 'rgba(245, 158, 11, 0.28)';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(px + tileSize / 2, py + tileSize / 2, tileSize * 0.35, 0, Math.PI * 2);
        c.stroke();
      }
    }
  }

  // Subtle floor prompt text
  c.fillStyle = 'rgba(154, 167, 184, 0.36)';
  c.font = '600 12px system-ui, sans-serif';
  c.textAlign = 'center';
  c.fillText(
    'STAGING SANDBOX — Walk with WASD / Arrows or Click · Pop Emotes & Vote Modifiers Below',
    w / 2,
    offsetY + 20
  );

  for (const m of state.room.members || []) {
    const cx = offsetX + (m.x + 0.5) * tileSize;
    const cy = offsetY + (m.y + 0.5) * tileSize;
    drawAvatarToken(c, cx, cy, tileSize * 0.32, m.avatarId, {
      facing: m.facing,
      username: m.username,
      emote: m.emote,
      isSelf: state.user && m.userId === state.user.id,
      isLeader: m.userId === state.room.hostUserId,
    });
  }
}

function renderMatchCavern(c, w, h, now) {
  const m = state.match;
  const cols = m.width;
  const rows = m.height;
  const tileSize = Math.min(w / cols, h / rows);
  const offsetX = (w - cols * tileSize) / 2;
  const offsetY = (h - rows * tileSize) / 2;

  const me = state.user ? m.players.find((p) => p.userId === state.user.id) : null;
  const activeMods = m.activeModifiers || [];
  const isDarkout = activeMods.includes('darkout');
  const isFaintTremors = activeMods.includes('seismic_flux');
  const clueBaseIntensity = isFaintTremors ? 0.34 : 0.72;

  // Compute adjacent prohibited tiles for Hidden Environmental Clues
  const dangerTiles = new Set();
  if (me && me.status === 'alive') {
    for (const dir of ['N', 'S', 'E', 'W']) {
      const nx = me.x + DIRS[dir].dx;
      const ny = me.y + DIRS[dir].dy;
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && m.grid[ny][nx] !== 1) {
        if (checkLocalMoveRisk(me.actionHistory || [], dir, m.memoryDepth, activeMods)) {
          dangerTiles.add(`${nx},${ny}`);
        }
      }
    }
  }

  // Render Grid Tiles
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const px = offsetX + x * tileSize;
      const py = offsetY + y * tileSize;
      const tile = m.grid[y][x];

      if (tile === 1) {
        // Solid Basalt Pillar
        c.fillStyle = '#0a0d11';
        c.fillRect(px, py, tileSize, tileSize);
        c.fillStyle = '#1b2430';
        c.fillRect(px + 3, py + 3, tileSize - 6, tileSize - 6);
        c.strokeStyle = 'rgba(255,255,255,0.08)';
        c.lineWidth = 1;
        c.strokeRect(px + 3, py + 3, tileSize - 6, tileSize - 6);
      } else {
        // Walkable Stone Floor
        c.fillStyle = (x + y) % 2 === 0 ? '#11161e' : '#131922';
        c.fillRect(px, py, tileSize, tileSize);
        c.strokeStyle = 'rgba(255,255,255,0.04)';
        c.lineWidth = 1;
        c.strokeRect(px, py, tileSize, tileSize);

        // Exit Portal (2)
        if (tile === 2) {
          const pulse = 0.65 + 0.35 * Math.sin(now * 0.005);
          const cx = px + tileSize / 2;
          const cy = py + tileSize / 2;
          const grad = c.createRadialGradient(cx, cy, 3, cx, cy, tileSize * 0.48);
          grad.addColorStop(0, `rgba(251, 191, 36, ${0.95 * pulse})`);
          grad.addColorStop(0.6, `rgba(245, 158, 11, ${0.35 * pulse})`);
          grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
          c.fillStyle = grad;
          c.beginPath();
          c.arc(cx, cy, tileSize * 0.48, 0, Math.PI * 2);
          c.fill();

          c.strokeStyle = '#fbbf24';
          c.lineWidth = 2;
          c.beginPath();
          c.arc(cx, cy, tileSize * 0.28, 0, Math.PI * 2);
          c.stroke();
        }

        // Hidden Environmental Clue on lethal adjacent tiles
        if (dangerTiles.has(`${x},${y}`)) {
          drawSubtleFractureClue(c, px, py, tileSize, clueBaseIntensity, now);
        }
      }
    }
  }

  // Render Echo Shards
  for (const shard of m.shards || []) {
    if (shard.collected) continue;
    const cx = offsetX + (shard.x + 0.5) * tileSize;
    const cy = offsetY + (shard.y + 0.5) * tileSize + Math.sin(now * 0.006 + shard.x) * 2.2;
    const r = tileSize * 0.2;
    c.save();
    c.fillStyle = '#14b8a6';
    c.strokeStyle = '#99f6e4';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(cx, cy - r);
    c.lineTo(cx + r * 0.85, cy);
    c.lineTo(cx, cy + r);
    c.lineTo(cx - r * 0.85, cy);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }

  // Ghost Decoy Vibrations (identical subtle floor clue aesthetics!)
  state.decoyEffects = state.decoyEffects.filter((d) => now - d.bornAt < 4200);
  for (const decoy of state.decoyEffects) {
    const px = offsetX + decoy.x * tileSize;
    const py = offsetY + decoy.y * tileSize;
    const fade = 1 - (now - decoy.bornAt) / 4200;
    drawSubtleFractureClue(c, px, py, tileSize, 0.8 * fade, now);
  }

  // Determine #1 leader
  const sortedByScore = [...m.players].sort((a, b) => b.score - a.score);
  const leaderId = sortedByScore[0] && sortedByScore[0].score > 0 ? sortedByScore[0].userId : null;

  // Render Players
  for (const p of m.players) {
    const cx = offsetX + (p.x + 0.5) * tileSize;
    const cy = offsetY + (p.y + 0.5) * tileSize;
    drawAvatarToken(c, cx, cy, tileSize * 0.33, p.avatarId, {
      status: p.status,
      facing: p.facing,
      username: p.username,
      isSelf: state.user && p.userId === state.user.id,
      isLeader: p.userId === leaderId,
    });
  }

  // Predator Strike Eruption Animations
  state.eruptions = state.eruptions.filter((e) => now - e.bornAt < 1300);
  for (const er of state.eruptions) {
    const age = (now - er.bornAt) / 1300;
    const cx = offsetX + (er.x + 0.5) * tileSize;
    const cy = offsetY + (er.y + 0.5) * tileSize;
    const radius = tileSize * (0.3 + age * 1.9);

    c.save();
    c.strokeStyle = `rgba(239, 68, 68, ${(1 - age).toFixed(3)})`;
    c.lineWidth = 3.5 * (1 - age) + 1;
    c.beginPath();
    c.arc(cx, cy, radius, 0, Math.PI * 2);
    c.stroke();

    // Jagged jaws spike silhouette
    if (age < 0.7) {
      const spikeAlpha = 1 - age / 0.7;
      c.fillStyle = `rgba(239, 68, 68, ${(spikeAlpha * 0.55).toFixed(3)})`;
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 + age * 2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * tileSize * 0.15, cy + Math.sin(a) * tileSize * 0.15);
        c.lineTo(cx + Math.cos(a - 0.18) * tileSize * 0.65, cy + Math.sin(a - 0.18) * tileSize * 0.65);
        c.lineTo(cx + Math.cos(a + 0.18) * tileSize * 0.65, cy + Math.sin(a + 0.18) * tileSize * 0.65);
        c.closePath();
        c.fill();
      }
    }
    c.restore();
  }

  // Spectator Ghost Pings
  state.pingEffects = state.pingEffects.filter((pg) => now - pg.bornAt < 3400);
  for (const pg of state.pingEffects) {
    const age = (now - pg.bornAt) / 3400;
    const cx = offsetX + (pg.x + 0.5) * tileSize;
    const cy = offsetY + (pg.y + 0.5) * tileSize;
    c.save();
    c.strokeStyle = `rgba(20, 184, 166, ${(1 - age).toFixed(3)})`;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(cx, cy, tileSize * (0.25 + age * 1.1), 0, Math.PI * 2);
    c.stroke();

    c.globalAlpha = Math.min(1, (1 - age) * 1.4);
    c.font = '600 11px system-ui, sans-serif';
    c.textAlign = 'center';
    const tw = c.measureText(pg.label).width + 12;
    c.fillStyle = 'rgba(11, 14, 18, 0.88)';
    c.beginPath();
    c.roundRect(cx - tw / 2, cy - tileSize * 0.72, tw, 18, 5);
    c.fill();
    c.fillStyle = '#99f6e4';
    c.fillText(pg.label, cx, cy - tileSize * 0.72 + 12);
    c.restore();
  }

  // Burst Dust Motes
  const nextMotes = [];
  for (const pt of state.dustMotes) {
    pt.x += pt.vx;
    pt.y += pt.vy;
    pt.alpha -= 0.025;
    if (pt.alpha > 0.02) {
      nextMotes.push(pt);
      c.save();
      c.globalAlpha = pt.alpha;
      c.fillStyle = pt.color;
      c.beginPath();
      c.arc(offsetX + pt.x * tileSize, offsetY + pt.y * tileSize, pt.size, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }
  state.dustMotes = nextMotes;

  // Dynamic Lantern Darkness Vignette for living operative
  if (me && me.status === 'alive') {
    const px = offsetX + (me.x + 0.5) * tileSize;
    const py = offsetY + (me.y + 0.5) * tileSize;
    const innerR = tileSize * (isDarkout ? 1.6 : 2.9);
    const outerR = tileSize * (isDarkout ? 3.8 : 6.4);
    const fog = c.createRadialGradient(px, py, innerR, px, py, outerR);
    fog.addColorStop(0, 'rgba(9, 12, 16, 0)');
    fog.addColorStop(1, isDarkout ? 'rgba(6, 8, 11, 0.88)' : 'rgba(6, 8, 11, 0.62)');
    c.fillStyle = fog;
    c.fillRect(offsetX, offsetY, cols * tileSize, rows * tileSize);
  }
}

// ---------------------------------------------------------------------------
// Wire Event Listeners & Boot
// ---------------------------------------------------------------------------

function wireEvents() {
  el.tabSignin.addEventListener('click', () => setAuthMode('signin'));
  el.tabRegister.addEventListener('click', () => setAuthMode('register'));
  el.authForm.addEventListener('submit', handleAuthSubmit);

  el.btnSignOut.addEventListener('click', handleSignOut);
  el.btnToggleAudio.addEventListener('click', () => {
    soundEngine.toggleMute();
    syncAudioButton();
  });

  el.btnToggleIdle.addEventListener('click', () => {
    state.isManualIdle = !state.isManualIdle;
    el.btnToggleIdle.textContent = state.isManualIdle ? 'Return Active' : 'Go Idle';
    state.socket?.emit('set_idle_state', { idle: state.isManualIdle });
  });

  el.btnChangeAvatar.addEventListener('click', () => {
    if (!state.user) return;
    renderAvatarPicker(el.swapAvatarGrid, state.user.avatar_id, async (avatarId) => {
      try {
        const res = await apiFetch('/api/auth/avatar', {
          method: 'POST',
          body: JSON.stringify({ avatarId }),
        });
        state.user = res.user;
        updateProfileBar();
        el.avatarModal.hidden = true;
      } catch (err) {
        showToast({ title: 'Avatar Update Failed', body: err.message, variant: 'danger' });
      }
    });
    el.avatarModal.hidden = false;
  });

  el.btnCloseAvatarModal.addEventListener('click', () => {
    el.avatarModal.hidden = true;
  });

  // Room Browser controls
  el.visPublicBtn.addEventListener('click', () => {
    state.createVisibilityPrivate = false;
    el.visPublicBtn.classList.add('is-active');
    el.visPrivateBtn.classList.remove('is-active');
  });
  el.visPrivateBtn.addEventListener('click', () => {
    state.createVisibilityPrivate = true;
    el.visPrivateBtn.classList.add('is-active');
    el.visPublicBtn.classList.remove('is-active');
  });

  el.depth1Btn.addEventListener('click', () => {
    state.createMemoryDepth = 1;
    el.depth1Btn.classList.add('is-active');
    el.depth2Btn.classList.remove('is-active');
    el.depthHint.textContent =
      '1-Step: Predator strikes if you immediately repeat the same direction twice.';
  });
  el.depth2Btn.addEventListener('click', () => {
    state.createMemoryDepth = 2;
    el.depth2Btn.classList.add('is-active');
    el.depth1Btn.classList.remove('is-active');
    el.depthHint.textContent =
      '2-Step: Predator also strikes if you repeat a 2-move rhythm (A, B → A, B).';
  });

  el.createRoomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.socket) return;
    soundEngine.unlock();
    state.socket.emit(
      'create_room',
      {
        name: el.roomNameInput.value.trim(),
        isPrivate: state.createVisibilityPrivate,
        memoryDepth: state.createMemoryDepth,
      },
      (res) => {
        if (!res || !res.ok) {
          showToast({
            title: 'Create Room Failed',
            body: (res && res.error) || 'Could not create room.',
            variant: 'danger',
          });
          return;
        }
        state.room = res.room;
        state.match = null;
        state.roomChat = res.room.chatHistory || [];
        el.roomNameInput.value = '';
        renderStageVisibility();
        renderArenaHeader();
        renderLobbyControls();
        renderMatchHud();
        renderScoreboard();
        renderChatFeed();
        renderPresence();
      }
    );
  });

  el.btnJoinCode.addEventListener('click', () => {
    joinRoomByCode(el.joinCodeInput.value);
  });
  el.joinCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      joinRoomByCode(el.joinCodeInput.value);
    }
  });
  el.btnRefreshRooms.addEventListener('click', () => {
    state.socket?.emit('list_rooms', (res) => {
      if (res && Array.isArray(res.rooms)) {
        state.publicRooms = res.rooms;
        renderPublicRooms();
      }
    });
  });

  // Arena actions
  el.btnCopyLink.addEventListener('click', async () => {
    if (!state.room) return;
    const basePath = window.location.pathname
      .replace(/\/index\.html$/i, '')
      .replace(/\/+$/, '');
    const shareUrl = `${window.location.origin}${basePath}/?room=${state.room.code}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast({
        title: 'Intranet Link Copied',
        body: shareUrl,
        durationMs: 3200,
      });
    } catch {
      showToast({
        title: 'Share This Intranet URL',
        body: shareUrl,
        durationMs: 5500,
      });
    }
  });

  el.btnLeaveRoom.addEventListener('click', () => {
    state.socket?.emit('leave_room', () => {
      state.room = null;
      state.match = null;
      el.matchResultsBanner.hidden = true;
      renderStageVisibility();
      renderScoreboard();
      renderChatFeed();
      renderPresence();
    });
  });

  el.btnStartMatch.addEventListener('click', () => {
    soundEngine.unlock();
    state.socket?.emit('start_match', (res) => {
      if (res && !res.ok) {
        showToast({ title: 'Cannot Start Match', body: res.error, variant: 'danger' });
      }
    });
  });

  const handleReturnLobby = () => {
    state.socket?.emit('return_to_lobby');
  };
  el.btnReturnLobby.addEventListener('click', handleReturnLobby);
  el.btnResultsLobby.addEventListener('click', handleReturnLobby);

  // Lobby Emotes
  el.emoteButtons.addEventListener('click', (e) => {
    const btn = e.target.closest('.emote-btn');
    if (!btn) return;
    soundEngine.unlock();
    state.socket?.emit('lobby_emote', { emote: btn.dataset.emote });
  });

  // Lobby Map Modifier Voting (single delegated listener over stable DOM cards)
  el.modifierVotesGrid.addEventListener('click', (e) => {
    const card = e.target.closest('[data-modifier-id]');
    if (!card || !state.socket) return;
    soundEngine.unlock();
    state.socket.emit(
      'lobby_vote_modifier',
      { modifierId: card.dataset.modifierId },
      (res) => {
        if (res && res.ok && res.room) {
          state.room = res.room;
          renderLobbyControls();
        }
      }
    );
  });

  // Ghost Spectator Preset Pings
  el.ghostControls.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn || !state.socket) return;
    state.socket.emit(
      'spectator_ping',
      {
        presetId: btn.dataset.preset,
        x: state.ghostTargetTile.x,
        y: state.ghostTargetTile.y,
      },
      (res) => {
        if (res && !res.ok && res.error) {
          showToast({ title: 'Ping Cooldown', body: res.error, durationMs: 1800 });
        }
      }
    );
  });

  // Canvas & D-Pad controls
  el.canvas.addEventListener('click', handleCanvasClick);
  el.dpadOverlay.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dir]');
    if (!btn) return;
    dispatchDirection(btn.dataset.dir);
  });

  window.addEventListener('keydown', (e) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
    if (!el.authModal.hidden || !el.avatarModal.hidden) return;

    const keyMap = {
      ArrowUp: 'N',
      w: 'N',
      W: 'N',
      ArrowDown: 'S',
      s: 'S',
      S: 'S',
      ArrowRight: 'E',
      d: 'E',
      D: 'E',
      ArrowLeft: 'W',
      a: 'W',
      A: 'W',
    };
    const dir = keyMap[e.key];
    if (dir && state.room) {
      e.preventDefault();
      dispatchDirection(dir);
    }
  });

  // Scoreboard tabs
  el.tabRoomScores.addEventListener('click', () => {
    state.activeScoreTab = 'room';
    el.tabRoomScores.classList.add('is-active');
    el.tabOfficeLeaderboard.classList.remove('is-active');
    el.tabRoomScores.setAttribute('aria-selected', 'true');
    el.tabOfficeLeaderboard.setAttribute('aria-selected', 'false');
    el.roomScoresPane.hidden = false;
    el.officeLeaderboardPane.hidden = true;
  });
  el.tabOfficeLeaderboard.addEventListener('click', () => {
    state.activeScoreTab = 'office';
    el.tabOfficeLeaderboard.classList.add('is-active');
    el.tabRoomScores.classList.remove('is-active');
    el.tabOfficeLeaderboard.setAttribute('aria-selected', 'true');
    el.tabRoomScores.setAttribute('aria-selected', 'false');
    el.roomScoresPane.hidden = true;
    el.officeLeaderboardPane.hidden = false;
  });

  // Chat & @mention autocomplete
  el.chatInput.addEventListener('input', updateMentionAutocomplete);
  el.chatInput.addEventListener('keydown', (e) => {
    if (el.mentionPopup.hidden || state.mentionCandidates.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.mentionSelectedIndex =
        (state.mentionSelectedIndex + 1) % state.mentionCandidates.length;
      renderMentionPopup();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      state.mentionSelectedIndex =
        (state.mentionSelectedIndex - 1 + state.mentionCandidates.length) %
        state.mentionCandidates.length;
      renderMentionPopup();
    } else if (e.key === 'Tab' || e.key === 'Enter') {
      e.preventDefault();
      const chosen = state.mentionCandidates[state.mentionSelectedIndex];
      if (chosen) applyMentionCandidate(chosen.username);
    } else if (e.key === 'Escape') {
      closeMentionPopup();
    }
  });

  el.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!el.mentionPopup.hidden) return;
    const text = el.chatInput.value.trim();
    if (!text || !state.socket) return;
    state.socket.emit('chat_message', { text }, (res) => {
      if (res && res.ok) {
        el.chatInput.value = '';
      }
    });
  });

  // Auto-idle tracker (90s inactivity while in lobby)
  let idleTimer = null;
  let autoIdleActive = false;
  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (autoIdleActive && state.connected && !state.isManualIdle) {
      autoIdleActive = false;
      state.socket?.emit('set_idle_state', { idle: false });
    }
    if (state.connected && !state.isManualIdle) {
      idleTimer = setTimeout(() => {
        autoIdleActive = true;
        state.socket?.emit('set_idle_state', { idle: true });
      }, 90000);
    }
  };
  ['mousemove', 'keydown', 'click'].forEach((evName) => {
    window.addEventListener(
      evName,
      () => {
        if (state.connected && !state.isManualIdle) {
          resetIdleTimer();
        }
      },
      { passive: true }
    );
  });
}

function selectAuthAvatar(id) {
  state.selectedAuthAvatar = id;
  renderAvatarPicker(el.authAvatarGrid, id, selectAuthAvatar);
}

async function boot() {
  syncAudioButton();
  renderAvatarPicker(el.authAvatarGrid, state.selectedAuthAvatar, selectAuthAvatar);
  renderStageVisibility();

  if (state.pendingRoomCode) {
    el.authInviteCode.textContent = state.pendingRoomCode;
    el.authInviteBanner.hidden = false;
  }

  wireEvents();
  requestAnimationFrame(renderCanvasFrame);

  // Hydrate existing session across page refreshes without noisy 401 on first visit
  try {
    const res = await apiFetch('/api/auth/session');
    if (res && res.authenticated && res.user) {
      state.user = res.user;
      updateProfileBar();
      connectRealtimeSocket();
      return;
    }
    if (state.token) setToken('');
  } catch {
    setToken('');
  }

  // Preload public leaderboard even before login
  try {
    const lb = await apiFetch('/api/leaderboard');
    state.leaderboard = lb.leaderboard || [];
    renderScoreboard();
  } catch {
    // ignore
  }
  updateProfileBar();
}

boot();
