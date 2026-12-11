import { AVATARS, renderAvatarSVG, drawAvatarToken } from './avatars.js';
import { soundEngine } from './sound.js';

const TOKEN_STORAGE_KEY = 'echoes_auth_token';

const DIRS = {
  N: { dx: 0, dy: -1 },
  S: { dx: 0, dy: 1 },
  E: { dx: 1, dy: 0 },
  W: { dx: -1, dy: 0 },
};

const MODIFIER_ORDER = ['darkout', 'seismic_flux', 'rich_vein', 'deep_echo'];

const LEVEL_HINTS = {
  1: 'Lv 1 Upper Shaft: 1 relay key, sky boulders, ground spikes & 4.2s sinkhole limit.',
  2: 'Lv 2 Fractured Caverns: 2 relay keys, crumbling slabs & faster hazards (3.5s sinkhole).',
  3: 'Lv 3 Echoing Labyrinth: Auto 2-Step memory, 3 relay keys & denser storms (2.95s sinkhole).',
  4: 'Lv 4 Tectonic Maw: Auto 2-Step + Deep Echo transitions & heavy bombardment (2.45s sinkhole).',
  5: 'Lv 5 Abyssal Core: 4 relay keys, shifting portals, Deep Echo & 3x score multiplier!',
};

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
  authMode: 'signin',
  selectedAuthAvatar: 'warden',
  pendingRoomCode: new URLSearchParams(window.location.search).get('room')
    ? String(new URLSearchParams(window.location.search).get('room')).trim().toUpperCase()
    : '',

  isManualIdle: false,
  createVisibilityPrivate: false,
  createMemoryDepth: 1,
  createStartLevel: 1,

  presence: { online: [], offline: [] },
  publicRooms: [],
  room: null,
  match: null,
  matchSyncedAt: performance.now(),

  loungeChat: [],
  roomChat: [],
  leaderboard: [],
  recentMatches: [],
  activeScoreTab: 'room',

  mentionCandidates: [],
  mentionSelectedIndex: 0,
  mentionTokenStart: -1,

  ghostClickMode: 'decoy', // 'decoy' | 'sky'
  isFullscreen: false,

  // Economy, Armory Shop & Combat Loadout
  shopCatalog: [],
  userCoins: 0,
  userInventory: { tiers: {}, charges: {} },
  selfFacing: 'E',

  // Visual effects & smooth humanoid locomotion
  shakePower: 0,
  eruptions: [], // { x, y, bornAt }
  swallowEffects: [], // { x, y, bornAt }
  impactEffects: [], // { x, y, type, bornAt }
  decoyEffects: [], // { x, y, bornAt }
  pingEffects: [], // { x, y, label, byUsername, bornAt }
  floatingTexts: [], // { x, y, text, color, bornAt }
  bombExplosions: [], // { cells, tier, bornAt }
  beamFlashes: [], // { fromX, fromY, toX, toY, color, bornAt }
  dustMotes: [], // { x, y, vx, vy, alpha, color, size }
  playerAnim: new Map(), // key -> { visX, visY, walkPhase, movingUntil }
  moverAnim: new Map(), // moverId -> { visX, visY }
  ghostTargetTile: { x: 9, y: 6 },
  lastHeartbeatAt: 0,
  lastSinkholeAudioAt: 0,
  transitionTimer: null,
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
  profileCoins: document.getElementById('profile-coins'),
  btnOpenShop: document.getElementById('btn-open-shop'),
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
  roomLevelGroup: document.getElementById('room-level-group'),
  levelHint: document.getElementById('level-hint'),
  publicRoomsList: document.getElementById('public-rooms-list'),
  btnRefreshRooms: document.getElementById('btn-refresh-rooms'),

  arenaRoomName: document.getElementById('arena-room-name'),
  arenaRoomCode: document.getElementById('arena-room-code'),
  arenaLevelBadge: document.getElementById('arena-level-badge'),
  arenaDepthBadge: document.getElementById('arena-depth-badge'),
  arenaVisibilityBadge: document.getElementById('arena-visibility-badge'),
  btnArenaShop: document.getElementById('btn-arena-shop'),
  arenaCoins: document.getElementById('arena-coins'),
  btnAddBot: document.getElementById('btn-add-bot'),
  btnRemoveBot: document.getElementById('btn-remove-bot'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  btnStageFullscreen: document.getElementById('btn-stage-fullscreen'),
  btnStartMatch: document.getElementById('btn-start-match'),
  btnReturnLobby: document.getElementById('btn-return-lobby'),
  btnLeaveRoom: document.getElementById('btn-leave-room'),

  hudPhase: document.getElementById('hud-phase'),
  hudLives: document.getElementById('hud-lives'),
  hudCoins: document.getElementById('hud-coins'),
  hudKeys: document.getElementById('hud-keys'),
  hudDwellBar: document.getElementById('hud-dwell-bar'),
  matchTimer: document.getElementById('match-timer'),
  playerStatusBadge: document.getElementById('player-status-badge'),
  playerStreak: document.getElementById('player-streak'),
  moveHistoryTrail: document.getElementById('move-history-trail'),

  canvasStage: document.getElementById('canvas-stage'),
  canvas: document.getElementById('game-canvas'),
  dpadOverlay: document.getElementById('dpad-overlay'),
  levelTransitionBanner: document.getElementById('level-transition-banner'),
  transitionTitle: document.getElementById('transition-title'),
  transitionSubtext: document.getElementById('transition-subtext'),
  matchResultsBanner: document.getElementById('match-results-banner'),
  resultsHeadline: document.getElementById('results-headline'),
  resultsSubtext: document.getElementById('results-subtext'),
  resultsPodium: document.getElementById('results-podium'),
  btnResultsLobby: document.getElementById('btn-results-lobby'),

  powerupHotbar: document.getElementById('powerup-hotbar'),
  powerupHotbarSlots: document.getElementById('powerup-hotbar-slots'),
  btnThrowBomb: document.getElementById('btn-throw-bomb'),

  lobbyControls: document.getElementById('lobby-controls'),
  emoteButtons: document.getElementById('emote-buttons'),
  modifierVotesGrid: document.getElementById('modifier-votes-grid'),
  ghostControls: document.getElementById('ghost-controls'),
  btnGhostOpenShop: document.getElementById('btn-ghost-open-shop'),
  btnGhostModeDecoy: document.getElementById('btn-ghost-mode-decoy'),
  btnGhostModeSky: document.getElementById('btn-ghost-mode-sky'),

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

  shopModal: document.getElementById('shop-modal'),
  shopCoins: document.getElementById('shop-coins'),
  btnCloseShop: document.getElementById('btn-close-shop'),
  shopGrid: document.getElementById('shop-grid'),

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

function showTransitionBanner(title, subtext, durationMs = 3000) {
  if (state.transitionTimer) {
    clearTimeout(state.transitionTimer);
    state.transitionTimer = null;
  }
  el.transitionTitle.textContent = title;
  el.transitionSubtext.textContent = subtext;
  el.levelTransitionBanner.hidden = false;
  if (durationMs > 0) {
    state.transitionTimer = setTimeout(() => {
      el.levelTransitionBanner.hidden = true;
    }, durationMs);
  }
}

function crownSvgMarkup() {
  return `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-label="#1 Leader"><path d="M2 12.5L1 5l4 3 3-5 3 5 4-3-1 7.5H2zm0 1.5h12v1.2H2V14z"/></svg>`;
}

// ---------------------------------------------------------------------------
// Dynamic High-DPI Canvas & Fullscreen Arena Controller
// ---------------------------------------------------------------------------

function syncCanvasResolution() {
  const cw = el.canvasStage.clientWidth;
  const ch = el.canvasStage.clientHeight;
  if (!cw || !ch) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const nextW = Math.max(320, Math.floor(cw * dpr));
  const nextH = Math.max(220, Math.floor(ch * dpr));
  if (el.canvas.width !== nextW || el.canvas.height !== nextH) {
    el.canvas.width = nextW;
    el.canvas.height = nextH;
  }
}

function applyFullscreenUIState(isFull) {
  state.isFullscreen = Boolean(isFull);
  document.body.classList.toggle('is-game-fullscreen', state.isFullscreen);
  el.btnFullscreen.textContent = state.isFullscreen ? '✕ Exit Full Screen' : '⛶ Full Screen';
  el.btnStageFullscreen.textContent = state.isFullscreen ? '✕ Exit Full Screen' : '⛶ Expand';
  requestAnimationFrame(syncCanvasResolution);
}

async function toggleGameFullscreen(forceState) {
  if (!state.room) return;
  const targetFull = typeof forceState === 'boolean' ? forceState : !state.isFullscreen;

  if (targetFull) {
    applyFullscreenUIState(true);
    if (el.roomArenaView.requestFullscreen && !document.fullscreenElement) {
      try {
        await el.roomArenaView.requestFullscreen();
      } catch {
        // Fallback CSS fullscreen already active
      }
    }
  } else {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore
      }
    }
    applyFullscreenUIState(false);
  }
}

// ---------------------------------------------------------------------------
// Move Risk Check (mirrors authoritative server rule for Canvas hidden clues)
// ---------------------------------------------------------------------------

function checkLocalMoveRisk(history, dir, memoryDepth, activeModifiers = [], forceDeepEcho = false) {
  const len = history.length;
  if (len >= 1 && history[len - 1] === dir) return true;
  if (memoryDepth >= 2 && len >= 3) {
    if (history[len - 3] === history[len - 1] && history[len - 2] === dir) {
      return true;
    }
  }
  if ((forceDeepEcho || activeModifiers.includes('deep_echo')) && len >= 2) {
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

function syncWalletFromUser(userObj) {
  if (!userObj) return;
  if (typeof userObj.coins === 'number') {
    state.userCoins = Math.max(0, Math.floor(userObj.coins));
  }
  if (userObj.inventory && typeof userObj.inventory === 'object') {
    state.userInventory = userObj.inventory;
  }
  if (state.user && userObj.id && state.user.id === userObj.id) {
    state.user = { ...state.user, ...userObj };
  }
  updateWalletDisplay();
}

function updateWalletDisplay() {
  const coinText = `$${state.userCoins}`;
  if (el.profileCoins) el.profileCoins.textContent = coinText;
  if (el.arenaCoins) el.arenaCoins.textContent = coinText;
  if (el.hudCoins) el.hudCoins.textContent = coinText;
  if (el.shopCoins) el.shopCoins.textContent = coinText;
  renderPowerupHotbar();
  if (el.shopModal && !el.shopModal.hidden) {
    renderShopModal();
  }
}

function spawnFloatingText(x, y, text, color = '#fbbf24') {
  if (x == null || y == null || x < 0 || y < 0) return;
  state.floatingTexts.push({
    x,
    y,
    text,
    color,
    bornAt: performance.now(),
  });
}

function getBombBlastCells(bx, by, tier, width, height) {
  const cells = [];
  if (tier === 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) <= 1) {
          const cx = bx + dx;
          const cy = by + dy;
          if (cx >= 0 && cx < width && cy >= 0 && cy < height) cells.push({ x: cx, y: cy });
        }
      }
    }
    return cells;
  }
  const rad = tier >= 3 ? 2 : 1;
  for (let dy = -rad; dy <= rad; dy += 1) {
    for (let dx = -rad; dx <= rad; dx += 1) {
      if (tier >= 3 && Math.abs(dx) === 2 && Math.abs(dy) === 2) continue;
      const cx = bx + dx;
      const cy = by + dy;
      if (cx >= 0 && cx < width && cy >= 0 && cy < height) cells.push({ x: cx, y: cy });
    }
  }
  return cells;
}

function renderPowerupHotbar() {
  if (!el.powerupHotbarSlots) return;
  const catalog = state.shopCatalog || [];
  const tiers = (state.userInventory && state.userInventory.tiers) || {};
  const charges = (state.userInventory && state.userInventory.charges) || {};
  const me =
    state.match && state.user
      ? (state.match.players || []).find((p) => p.userId === state.user.id)
      : null;

  el.powerupHotbarSlots.innerHTML = '';
  for (const item of catalog) {
    const tier = Math.max(1, Number(tiers[item.id]) || 1);
    const qty = Math.max(0, Number(charges[item.id]) || 0);
    const isBuffActive = Boolean(
      me &&
        me.status === 'alive' &&
        ((item.id === 'flash' && me.isFlashing) ||
          (item.id === 'invisible' && me.isInvisible) ||
          (item.id === 'guard' && me.isGuarded))
    );
    const price = item.chargePrices ? item.chargePrices[tier - 1] || 0 : 0;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hotbar-slot ${qty === 0 ? 'is-empty' : ''} ${
      isBuffActive ? 'is-active-buff' : ''
    }`;
    btn.dataset.powerupId = item.id;
    btn.title = `${item.name} (Lv ${tier}) · [${item.hotkey}] · ${
      qty > 0 ? `${qty} charges` : `Auto-buys for $${price}`
    } — ${item.descriptions?.[tier - 1] || ''}`;

    btn.innerHTML = `
      <span class="hotbar-key">${escapeHtml(item.hotkey.split(' / ')[0])}</span>
      <span class="hotbar-icon">${item.icon}</span>
      <span class="hotbar-tier">Lv${tier}</span>
      <span class="hotbar-charges">${qty > 0 ? qty : `$${price}`}</span>
    `;
    btn.addEventListener('click', () => triggerPowerup(item.id));
    el.powerupHotbarSlots.appendChild(btn);
  }
}

function renderShopModal() {
  if (!el.shopGrid) return;
  if (el.shopCoins) el.shopCoins.textContent = `$${state.userCoins}`;

  const catalog = state.shopCatalog || [];
  const tiers = (state.userInventory && state.userInventory.tiers) || {};
  const charges = (state.userInventory && state.userInventory.charges) || {};
  const meInMatch =
    state.match && !state.match.ended && state.user
      ? (state.match.players || []).find((p) => p.userId === state.user.id)
      : null;
  const isGhostInMatch = Boolean(meInMatch && meInMatch.status === 'ghost');

  el.shopGrid.innerHTML = '';
  if (catalog.length === 0) {
    el.shopGrid.innerHTML = '<p class="empty-state">Loading Armory catalog...</p>';
    return;
  }

  for (const item of catalog) {
    const tier = Math.max(1, Math.min(item.maxTier || 3, Number(tiers[item.id]) || 1));
    const qty = Math.max(0, Number(charges[item.id]) || 0);
    const chargePrice = item.chargePrices ? Number(item.chargePrices[tier - 1]) || 0 : 0;
    const ammoGain = Array.isArray(item.ammoPerBuy)
      ? Number(item.ammoPerBuy[tier - 1]) || 1
      : Number(item.ammoPerBuy) || 1;
    const isMaxTier = tier >= (item.maxTier || 3);
    const upgradePrice = !isMaxTier && item.upgradePrices ? Number(item.upgradePrices[tier - 1]) || 0 : 0;

    const pipsHtml = [1, 2, 3]
      .map((n) => `<span class="tier-pip ${tier >= n ? 'is-filled' : ''}"></span>`)
      .join('');

    const descText = (item.descriptions && item.descriptions[tier - 1]) || '';
    const nextHint = !isMaxTier && item.descriptions && item.descriptions[tier]
      ? `Next: ${item.descriptions[tier]}`
      : 'Maximum Upgrade Reached';

    const buyLabel =
      item.id === 'life' && isGhostInMatch
        ? `Revive Now ($${chargePrice})`
        : `+${ammoGain} Charge${ammoGain > 1 ? 's' : ''} ($${chargePrice})`;

    const card = document.createElement('div');
    card.className = 'shop-card';
    card.innerHTML = `
      <div>
        <div class="shop-card-top">
          <div class="shop-card-title-group">
            <span class="shop-card-icon">${item.icon}</span>
            <span class="shop-card-name">${escapeHtml(item.name)}</span>
            <span class="shop-hotkey-pill">${escapeHtml(item.hotkey)}</span>
          </div>
          <span class="shop-charges-badge">${qty} owned</span>
        </div>
        <div class="shop-tier-row">
          <span>Level ${tier}/${item.maxTier || 3}</span>
          <span class="shop-tier-pips">${pipsHtml}</span>
        </div>
        <p class="shop-desc">${escapeHtml(descText)}</p>
        <p class="shop-next-hint">${escapeHtml(nextHint)}</p>
      </div>
      <div class="shop-actions">
        <button
          type="button"
          class="btn btn-amber"
          data-shop-buy="${escapeHtml(item.id)}"
          data-shop-action="charge"
          ${state.userCoins < chargePrice ? 'disabled' : ''}
        >${escapeHtml(buyLabel)}</button>
        <button
          type="button"
          class="btn ${isMaxTier ? 'btn-secondary' : 'btn-primary'}"
          data-shop-buy="${escapeHtml(item.id)}"
          data-shop-action="upgrade"
          ${isMaxTier || state.userCoins < upgradePrice ? 'disabled' : ''}
        >${isMaxTier ? 'MAX LV 3' : `Upgrade Lv${tier + 1} ($${upgradePrice})`}</button>
      </div>
    `;
    el.shopGrid.appendChild(card);
  }
}

async function openShopModal() {
  if (!state.user) return;
  if (!state.shopCatalog || state.shopCatalog.length === 0) {
    try {
      const res = await apiFetch('/api/shop/catalog');
      if (res && Array.isArray(res.catalog)) {
        state.shopCatalog = res.catalog;
      }
    } catch {
      // ignore catalog fetch error
    }
  }
  renderShopModal();
  el.shopModal.hidden = false;
}

function closeShopModal() {
  if (el.shopModal) el.shopModal.hidden = true;
}

async function buyShopItem(powerupId, action) {
  if (!state.user) return;
  soundEngine.unlock();

  const applyPurchaseResult = (res) => {
    if (!res || !res.ok) {
      showToast({
        title: 'Armory Purchase Failed',
        body: (res && res.error) || 'Insufficient coins or invalid item.',
        variant: 'danger',
        durationMs: 2800,
      });
      return;
    }
    if (res.user) syncWalletFromUser(res.user);
    soundEngine.playShopPurchase();
    const item = (state.shopCatalog || []).find((i) => i.id === powerupId);
    const label = item ? item.name : powerupId;
    if (res.revived) {
      closeShopModal();
      showToast({
        title: 'Revived in Cavern!',
        body: `${label} restored you to full health in the active match.`,
        durationMs: 3200,
      });
    } else if (action === 'upgrade') {
      showToast({
        title: `${label} Upgraded!`,
        body: `Upgraded to Level ${res.purchase?.tier || ''}.`,
        durationMs: 2400,
      });
    } else {
      showToast({
        title: `Stocked ${label}`,
        body: `Now carrying ${res.purchase?.charges ?? ''} charges.`,
        durationMs: 2000,
      });
    }
  };

  if (state.socket && state.connected) {
    state.socket.emit('shop_buy', { powerupId, action }, applyPurchaseResult);
  } else {
    try {
      const res = await apiFetch('/api/shop/buy', {
        method: 'POST',
        body: JSON.stringify({ powerupId, action }),
      });
      applyPurchaseResult(res);
    } catch (err) {
      showToast({ title: 'Armory Purchase Failed', body: err.message, variant: 'danger' });
    }
  }
}

function triggerPowerup(powerupId, extra = {}) {
  if (!state.socket || !state.room || state.room.state !== 'match' || !state.match || state.match.ended) {
    return;
  }
  soundEngine.unlock();
  state.socket.emit(
    'use_powerup',
    {
      powerupId,
      dir: state.selfFacing || 'E',
      ...extra,
    },
    (res) => {
      if (res && !res.ok && res.error) {
        showToast({
          title: 'Power-Up Unavailable',
          body: res.error,
          variant: 'danger',
          durationMs: 2200,
        });
      } else if (res && res.meta && res.meta.autoBought) {
        const item = (state.shopCatalog || []).find((i) => i.id === powerupId);
        showToast({
          title: `Auto-Purchased ${item ? item.name : powerupId}`,
          body: `Spent $${res.meta.costPaid} coins for an instant pack!`,
          durationMs: 2000,
        });
      }
    }
  );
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
  if (typeof state.user.coins === 'number') {
    state.userCoins = Math.max(0, Math.floor(state.user.coins));
  }
  if (state.user.inventory) {
    state.userInventory = state.user.inventory;
  }
  updateWalletDisplay();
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
  if (state.isFullscreen) await toggleGameFullscreen(false);
  closeShopModal();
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
  state.userCoins = 0;
  state.userInventory = { tiers: {}, charges: {} };
  state.floatingTexts = [];
  state.bombExplosions = [];
  state.beamFlashes = [];
  state.moverAnim.clear();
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

function syncPlayerAnimTargets(entities, keyPrefix) {
  const now = performance.now();
  for (const ent of entities) {
    const key = `${keyPrefix}:${ent.userId}`;
    if (ent.hiddenFromViewer || ent.x < 0 || ent.y < 0) {
      state.playerAnim.delete(key);
      continue;
    }
    const existing = state.playerAnim.get(key);
    if (!existing) {
      state.playerAnim.set(key, {
        visX: ent.x,
        visY: ent.y,
        walkPhase: 0,
        movingUntil: 0,
      });
    } else if (existing.lastGridX !== ent.x || existing.lastGridY !== ent.y) {
      existing.movingUntil = now + 180;
    }
    const rec = state.playerAnim.get(key);
    rec.lastGridX = ent.x;
    rec.lastGridY = ent.y;
  }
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

  sock.on('shop_catalog', (payload) => {
    const list = Array.isArray(payload) ? payload : payload && payload.catalog;
    if (Array.isArray(list)) {
      state.shopCatalog = list;
      renderPowerupHotbar();
      if (el.shopModal && !el.shopModal.hidden) {
        renderShopModal();
      }
    }
  });

  sock.on('user_wallet_sync', (payload) => {
    if (payload && payload.user) {
      syncWalletFromUser(payload.user);
    } else if (payload && typeof payload.coins === 'number') {
      state.userCoins = Math.max(0, Math.floor(payload.coins));
      if (payload.inventory) state.userInventory = payload.inventory;
      updateWalletDisplay();
    }
  });

  sock.on('room_state', (room) => {
    state.room = room;
    if (room && Array.isArray(room.members)) {
      syncPlayerAnimTargets(room.members, 'lobby');
    }
    if (room && Array.isArray(room.chatHistory)) {
      state.roomChat = room.chatHistory;
    }
    renderStageVisibility();
    renderArenaHeader();
    renderLobbyControls();
    renderScoreboard();
    renderChatFeed();
    requestAnimationFrame(syncCanvasResolution);
  });

  const applyViewerMatchTelemetry = (matchState) => {
    if (!matchState) return;
    let walletChanged = false;
    if (typeof matchState.viewerCoins === 'number') {
      state.userCoins = Math.max(0, Math.floor(matchState.viewerCoins));
      walletChanged = true;
    }
    if (matchState.viewerInventory && typeof matchState.viewerInventory === 'object') {
      state.userInventory = matchState.viewerInventory;
      walletChanged = true;
    }
    const me =
      state.user && Array.isArray(matchState.players)
        ? matchState.players.find((p) => p.userId === state.user.id)
        : null;
    if (me && me.facing) {
      state.selfFacing = me.facing;
    }
    if (walletChanged) updateWalletDisplay();
  };

  const handleStageStart = (matchState, isAdvance) => {
    state.match = matchState;
    state.matchSyncedAt = performance.now();
    state.eruptions = [];
    state.swallowEffects = [];
    state.impactEffects = [];
    state.decoyEffects = [];
    state.pingEffects = [];
    state.floatingTexts = [];
    state.bombExplosions = [];
    state.beamFlashes = [];
    state.moverAnim.clear();
    el.matchResultsBanner.hidden = true;
    el.levelTransitionBanner.hidden = true;
    if (matchState && Array.isArray(matchState.players)) {
      syncPlayerAnimTargets(matchState.players, 'match');
    }
    applyViewerMatchTelemetry(matchState);
    if (isAdvance) soundEngine.playLevelAdvance();
    else soundEngine.playMatchStart();

    renderStageVisibility();
    renderArenaHeader();
    renderMatchHud();
    renderScoreboard();
    requestAnimationFrame(syncCanvasResolution);
  };

  sock.on('match_started', (matchState) => handleStageStart(matchState, false));
  sock.on('level_started', (matchState) => handleStageStart(matchState, true));

  sock.on('match_state', (matchState) => {
    state.match = matchState;
    state.matchSyncedAt = performance.now();
    if (matchState && Array.isArray(matchState.players)) {
      syncPlayerAnimTargets(matchState.players, 'match');
    }
    applyViewerMatchTelemetry(matchState);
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

  sock.on('hazard_spawned', ({ hazards }) => {
    if (Array.isArray(hazards) && hazards.some((h) => h.type === 'sky')) {
      soundEngine.playSkyWhistle();
    }
  });

  sock.on('hazard_impact', (ev) => {
    state.impactEffects.push({
      x: ev.x,
      y: ev.y,
      type: ev.type,
      bornAt: performance.now(),
    });
    if (ev.type === 'sky') {
      spawnBurstParticles(ev.x, ev.y, '#94a3b8', 12);
      soundEngine.playRockCrash();
    } else {
      spawnBurstParticles(ev.x, ev.y, '#f97316', 12);
      soundEngine.playGroundSpike();
    }
  });

  sock.on('hazard_hit', (ev) => {
    state.shakePower = 16;
    state.eruptions.push({ x: ev.x, y: ev.y, bornAt: performance.now() });
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 20);
    const isMe = state.user && ev.userId === state.user.id;
    const msg =
      ev.kind === 'sky'
        ? `${ev.username} was crushed by a falling sky boulder!`
        : `${ev.username} was impaled by subterranean ground spikes!`;
    appendSystemChat(`HAZARD STRIKE: ${msg}`);
    showToast({
      title: isMe ? 'Eliminated by Cavern Hazard!' : `${ev.username} Struck!`,
      body: ev.kind === 'sky' ? 'Crushed from above.' : 'Impaled from below.',
      variant: 'danger',
      durationMs: 3600,
    });
  });

  sock.on('player_swallowed', (ev) => {
    state.shakePower = 18;
    state.swallowEffects.push({ x: ev.x, y: ev.y, bornAt: performance.now() });
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 20);
    soundEngine.playSwallowed();
    const isMe = state.user && ev.userId === state.user.id;
    const reason = ev.kind === 'chasm' ? 'fell into a collapsed chasm!' : 'stood still too long and was swallowed!';
    appendSystemChat(`SWALLOWED: ${ev.username} ${reason}`);
    showToast({
      title: isMe ? 'Swallowed Whole!' : `${ev.username} Swallowed!`,
      body: ev.kind === 'chasm' ? 'Stepped into an open abyss.' : 'Keep moving! Sinkholes open under stationary feet.',
      variant: 'danger',
      durationMs: 4000,
    });
  });

  sock.on('shield_broken', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#38bdf8', 16);
    soundEngine.playShieldBreak();
    if (state.user && ev.userId === state.user.id) {
      showToast({
        title: 'Aegis Shield Absorbed Lethal Hit!',
        body: 'Keep moving — your barrier is now depleted.',
        durationMs: 3000,
      });
    }
  });

  sock.on('tile_collapsed', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#d97706', 8);
  });

  sock.on('key_activated', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#14b8a6', 16);
    soundEngine.playKeyUnlock();
    appendSystemChat(`RELAY KEY: ${ev.username} activated a portal key (+${ev.points} pts)!`);
  });

  sock.on('portals_unlocked', () => {
    soundEngine.playPortalsUnsealed();
    if (state.match && state.match.portals) {
      for (const p of state.match.portals) {
        spawnBurstParticles(p.x, p.y, '#f59e0b', 16);
      }
    }
    showTransitionBanner('PORTALS UNSEALED!', 'First operative to escape claims the 1st-Place Bounty!', 3000);
    appendSystemChat('EXIT PORTALS UNSEALED — Race to the glowing portals!');
  });

  sock.on('portal_shifted', () => {
    showToast({
      title: 'Abyssal Portal Shifted!',
      body: 'Only the pulsing bright portal is currently active.',
      durationMs: 2600,
    });
  });

  sock.on('portal_locked_hint', ({ message }) => {
    showToast({
      title: 'Portal Sealed',
      body: message,
      variant: 'danger',
      durationMs: 2600,
    });
  });

  sock.on('powerup_collected', (ev) => {
    const colorMap = { shield: '#38bdf8', phase: '#fbbf24', quake: '#ef4444' };
    spawnBurstParticles(ev.x, ev.y, colorMap[ev.type] || '#14b8a6', 15);
    soundEngine.playShardPickup();
    const labelMap = {
      shield: 'Aegis Hardhat (+1 Shield)',
      phase: 'Phase Boots (Move Memory Cleared!)',
      quake: 'Seismic Quake (Sky Boulders Dropped on Rivals!)',
    };
    appendSystemChat(`POWER-UP: ${ev.username} grabbed ${labelMap[ev.type] || ev.type}!`);
  });

  sock.on('collapse_countdown', ({ username, seconds }) => {
    showTransitionBanner(
      `HURRY UP! ${username} ESCAPED 1ST!`,
      `${seconds}s remaining before this sector collapses!`,
      4200
    );
  });

  sock.on('level_cleared', ({ level, nextLevel, nextLevelName, firstEscapee }) => {
    soundEngine.playLevelAdvance();
    showTransitionBanner(
      `LEVEL ${level} CLEARED!`,
      `${firstEscapee ? `${firstEscapee} led the escape! ` : ''}Descending to Lv ${nextLevel}: ${nextLevelName}...`,
      3200
    );
  });

  sock.on('predator_strike', (ev) => {
    state.shakePower = 18;
    state.eruptions.push({ x: ev.x, y: ev.y, bornAt: performance.now() });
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
      if (ev.bulletsGained) {
        spawnFloatingText(ev.x, ev.y, `+${ev.bulletsGained} AMMO`, '#38bdf8');
      }
    }
  });

  sock.on('item_collected', (ev) => {
    const colorMap = {
      coin: '#fbbf24',
      cashbag: '#22c55e',
      life: '#ef4444',
      crate: '#38bdf8',
    };
    spawnBurstParticles(ev.x, ev.y, colorMap[ev.type] || '#fbbf24', 15);
    spawnFloatingText(ev.x, ev.y, ev.rewardSummary || 'LOOT!', colorMap[ev.type] || '#fbbf24');
    if (state.user && ev.userId === state.user.id) {
      if (ev.type === 'life') soundEngine.playLifePickup();
      else soundEngine.playCoinPickup();
    }
  });

  sock.on('projectile_fired', (ev) => {
    soundEngine.playBulletFire();
    if (ev && ev.x != null && ev.y != null) {
      spawnBurstParticles(ev.x, ev.y, '#38bdf8', 5);
    }
  });

  sock.on('player_damaged', (ev) => {
    soundEngine.playBulletHit();
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 12);
    spawnFloatingText(ev.x, ev.y, `-${ev.dmg || 1} HP`, '#f87171');
    if (state.user && ev.userId === state.user.id) {
      state.shakePower = Math.max(state.shakePower, 10);
    }
  });

  sock.on('bullet_kill', (ev) => {
    state.shakePower = Math.max(state.shakePower, 16);
    state.eruptions.push({ x: ev.x, y: ev.y, bornAt: performance.now() });
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 20);
    soundEngine.playPredatorStrike();
    appendSystemChat(`ELIMINATED: ${ev.username} was gunned down by ${ev.byUsername || 'Pulse Blaster'}!`);
    const isMe = state.user && ev.userId === state.user.id;
    showToast({
      title: isMe ? 'Eliminated by Pulse Blaster!' : `${ev.username} Eliminated!`,
      body: ev.reasonText || 'Hit 3 times by pulse rounds.',
      variant: 'danger',
      durationMs: 3600,
    });
  });

  sock.on('mover_hit', (ev) => {
    state.shakePower = Math.max(state.shakePower, 16);
    state.eruptions.push({ x: ev.x, y: ev.y, bornAt: performance.now() });
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 20);
    soundEngine.playRockCrash();
    appendSystemChat(`HAZARD: ${ev.username} — ${ev.reasonText || 'eliminated by moving hazard!'}`);
    const isMe = state.user && ev.userId === state.user.id;
    showToast({
      title: isMe ? 'Hit by Moving Hazard!' : `${ev.username} Eliminated!`,
      body: ev.reasonText || 'Watch out for patrolling saws and stalkers.',
      variant: 'danger',
      durationMs: 3600,
    });
  });

  sock.on('mover_destroyed', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#38bdf8', 18);
    spawnFloatingText(ev.x, ev.y, 'STALKER DOWN +$35', '#38bdf8');
    soundEngine.playRockCrash();
  });

  sock.on('guard_activated', (ev) => {
    soundEngine.playGuardActivate();
    const p = state.match?.players?.find((pl) => pl.userId === ev.userId);
    if (p && p.x >= 0) spawnFloatingText(p.x, p.y, 'AEGIS GUARD!', '#38bdf8');
  });

  sock.on('guard_blocked', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#38bdf8', 18);
    spawnFloatingText(ev.x, ev.y, 'GUARDED!', '#fde047');
    soundEngine.playShieldBreak();
  });

  sock.on('life_saved', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#fbbf24', 22);
    spawnFloatingText(ev.x, ev.y, '❤️ LIFE SAVED!', '#fde047');
    soundEngine.playLifePickup();
    const isMe = state.user && ev.userId === state.user.id;
    if (isMe) {
      state.shakePower = Math.max(state.shakePower, 12);
      showToast({
        title: `Extra Life Triggered! (${ev.remainingLives} left)`,
        body: ev.reasonText || 'Brief invulnerability active — keep moving!',
        durationMs: 3000,
      });
    }
    appendSystemChat(`SECOND WIND: ${ev.username} lost a life (${ev.remainingLives} remaining).`);
  });

  sock.on('life_gained', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 16);
    spawnFloatingText(ev.x, ev.y, `+1 LIFE (${ev.lives})`, '#fca5a5');
    soundEngine.playLifePickup();
  });

  sock.on('player_revived', (ev) => {
    state.playerAnim.set(`match:${ev.userId}`, {
      visX: ev.x,
      visY: ev.y,
      walkPhase: 0,
      movingUntil: 0,
      lastGridX: ev.x,
      lastGridY: ev.y,
    });
    spawnBurstParticles(ev.x, ev.y, '#22c55e', 24);
    spawnFloatingText(ev.x, ev.y, '❤️ REVIVED!', '#4ade80');
    soundEngine.playLifePickup();
    appendSystemChat(`REVIVAL: ${ev.username} returned to the cavern (${ev.reason || 'Revival Heart'})!`);
    const isMe = state.user && ev.userId === state.user.id;
    if (isMe) {
      showToast({
        title: 'Revived in Cavern!',
        body: 'Back in action with 3/3 HP and brief invulnerability.',
        durationMs: 3000,
      });
    }
  });

  sock.on('flash_activated', (ev) => {
    soundEngine.playFlashDash();
    if (state.user && ev.userId === state.user.id) {
      const p = state.match?.players?.find((pl) => pl.userId === ev.userId);
      if (p) spawnFloatingText(p.x, p.y, '⚡ CLICK TO BLINK!', '#38bdf8');
      showToast({
        title: 'Flash Dash Active!',
        body: 'Click any glowing tile in range to blink there instantly!',
        durationMs: 2200,
      });
    }
  });

  sock.on('player_flashed', (ev) => {
    state.beamFlashes.push({
      fromX: ev.fromX,
      fromY: ev.fromY,
      toX: ev.toX,
      toY: ev.toY,
      color: '#38bdf8',
      bornAt: performance.now(),
    });
    state.playerAnim.set(`match:${ev.userId}`, {
      visX: ev.toX,
      visY: ev.toY,
      walkPhase: 0,
      movingUntil: performance.now() + 180,
      lastGridX: ev.toX,
      lastGridY: ev.toY,
    });
    spawnBurstParticles(ev.toX, ev.toY, '#38bdf8', 14);
    soundEngine.playFlashDash();
  });

  sock.on('cloak_activated', (ev) => {
    soundEngine.playCloakToggle();
    if (state.user && ev.userId === state.user.id) {
      const p = state.match?.players?.find((pl) => pl.userId === ev.userId);
      if (p) spawnFloatingText(p.x, p.y, '👻 CLOAKED', '#99f6e4');
    }
  });

  sock.on('bomb_placed', (ev) => {
    soundEngine.playBombThrow();
    spawnBurstParticles(ev.fromX, ev.fromY, '#f59e0b', 6);
  });

  sock.on('bomb_exploded', (ev) => {
    state.shakePower = Math.max(state.shakePower, 18);
    state.bombExplosions.push({
      cells: Array.isArray(ev.cells) ? ev.cells : [{ x: ev.x, y: ev.y }],
      tier: ev.tier || 1,
      bornAt: performance.now(),
    });
    spawnBurstParticles(ev.x, ev.y, '#f97316', 24);
    soundEngine.playBombExplode();
  });

  sock.on('bomb_hit', (ev) => {
    state.shakePower = Math.max(state.shakePower, 18);
    state.eruptions.push({ x: ev.x, y: ev.y, bornAt: performance.now() });
    spawnBurstParticles(ev.x, ev.y, '#ef4444', 22);
    appendSystemChat(`BOMB BLAST: ${ev.username} was blasted by ${ev.byUsername || 'Seismic Bomb'}!`);
    const isMe = state.user && ev.userId === state.user.id;
    showToast({
      title: isMe ? 'Eliminated by Seismic Bomb!' : `${ev.username} Blasted!`,
      body: ev.reasonText || 'Caught inside blast radius.',
      variant: 'danger',
      durationMs: 3600,
    });
  });

  sock.on('magnet_pulse', (ev) => {
    soundEngine.playCoinPickup();
    spawnBurstParticles(ev.x, ev.y, '#fbbf24', 16);
    if (ev.collectedCount > 0) {
      spawnFloatingText(ev.x, ev.y, `🧲 PULLED ${ev.collectedCount}`, '#fde68a');
    }
  });

  sock.on('freeze_pulse', (ev) => {
    soundEngine.playFreezePulse();
    spawnBurstParticles(ev.x, ev.y, '#7dd3fc', 22);
    spawnFloatingText(ev.x, ev.y, '❄️ CRYO PULSE!', '#bae6fd');
  });

  sock.on('phase_swap', (ev) => {
    soundEngine.playFlashDash();
    if (ev.userId != null) {
      state.playerAnim.set(`match:${ev.userId}`, {
        visX: ev.toX,
        visY: ev.toY,
        walkPhase: 0,
        movingUntil: 0,
        lastGridX: ev.toX,
        lastGridY: ev.toY,
      });
    }
    if (ev.targetUserId != null) {
      state.playerAnim.set(`match:${ev.targetUserId}`, {
        visX: ev.fromX,
        visY: ev.fromY,
        walkPhase: 0,
        movingUntil: 0,
        lastGridX: ev.fromX,
        lastGridY: ev.fromY,
      });
    }
    state.beamFlashes.push({
      fromX: ev.fromX,
      fromY: ev.fromY,
      toX: ev.toX,
      toY: ev.toY,
      color: '#14b8a6',
      bornAt: performance.now(),
    });
    spawnFloatingText(ev.toX, ev.toY, '🌀 PHASE SWAP!', '#5eead4');
  });

  sock.on('player_escaped', (ev) => {
    spawnBurstParticles(ev.x, ev.y, '#f59e0b', 20);
    if (state.user && ev.userId === state.user.id) {
      soundEngine.playPortalEscape();
    }
    appendSystemChat(
      `PORTAL ESCAPE: ${ev.username} finished #${ev.placement} on Lv ${ev.level} (+${ev.bonus} pts)!`
    );
  });

  sock.on('decoy_vibration', (ev) => {
    state.decoyEffects.push({ x: ev.x, y: ev.y, bornAt: performance.now() });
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

  sock.on('match_ended', ({ reason, levelReached, outcome }) => {
    if (state.match) state.match.ended = true;
    el.levelTransitionBanner.hidden = true;
    renderStageVisibility();
    renderMatchResults(reason, levelReached, outcome);
    renderArenaHeader();
    refreshMyProfile();
  });

  sock.on('returned_to_lobby', (room) => {
    state.match = null;
    state.room = room;
    state.floatingTexts = [];
    state.bombExplosions = [];
    state.beamFlashes = [];
    state.moverAnim.clear();
    el.matchResultsBanner.hidden = true;
    el.levelTransitionBanner.hidden = true;
    if (room && Array.isArray(room.members)) {
      syncPlayerAnimTargets(room.members, 'lobby');
    }
    renderStageVisibility();
    renderArenaHeader();
    renderLobbyControls();
    renderMatchHud();
    renderScoreboard();
    requestAnimationFrame(syncCanvasResolution);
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
          <span>Lv ${r.startLevel || 1}</span>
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
    state.matchSyncedAt = performance.now();
    state.roomChat = (res.room && res.room.chatHistory) || [];
    if (res.match) {
      if (typeof res.match.viewerCoins === 'number') {
        state.userCoins = Math.max(0, Math.floor(res.match.viewerCoins));
      }
      if (res.match.viewerInventory) {
        state.userInventory = res.match.viewerInventory;
      }
      if (Array.isArray(res.match.players)) {
        syncPlayerAnimTargets(res.match.players, 'match');
      }
      updateWalletDisplay();
    }
    el.matchResultsBanner.hidden = true;
    renderStageVisibility();
    renderArenaHeader();
    renderLobbyControls();
    renderMatchHud();
    renderScoreboard();
    renderChatFeed();
    renderPresence();
    requestAnimationFrame(syncCanvasResolution);
  });
}

function renderStageVisibility() {
  const inRoom = Boolean(state.room);
  el.roomBrowserView.hidden = inRoom;
  el.roomArenaView.hidden = !inRoom;

  const inMatch = Boolean(inRoom && state.room.state === 'match' && state.match);
  el.lobbyControls.hidden = !inRoom || inMatch;
  if (el.powerupHotbar) {
    el.powerupHotbar.hidden = !(inMatch && !state.match.ended);
    if (!el.powerupHotbar.hidden) {
      renderPowerupHotbar();
    }
  }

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

  const inMatch = state.room.state === 'match' && state.match;
  const activeLevel = inMatch ? state.match.level : state.room.startLevel || 1;
  const levelLabel = inMatch ? `Lv ${activeLevel}/${state.match.maxLevel} · ${state.match.levelName}` : `Start Lv ${activeLevel}/5`;
  el.arenaLevelBadge.textContent = levelLabel;

  const activeDepth = inMatch ? state.match.memoryDepth : state.room.memoryDepth;
  const deepEchoActive = inMatch && state.match.deepEcho;
  el.arenaDepthBadge.textContent = `${activeDepth}-Step${deepEchoActive ? ' + Deep Echo' : ''}`;
  el.arenaVisibilityBadge.textContent = state.room.isPrivate ? 'Private' : 'Public';

  const isHost = Boolean(state.user && state.room.hostUserId === state.user.id);
  const botCount = (state.room.members || []).filter((m) => m.isBot).length;

  el.btnAddBot.hidden = !(isHost && !inMatch);
  el.btnRemoveBot.hidden = !(isHost && !inMatch && botCount > 0);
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
  if (el.hudCoins) el.hudCoins.textContent = `$${state.userCoins}`;

  if (state.room.state !== 'match' || !state.match) {
    el.hudPhase.textContent = 'Lobby Sandbox';
    if (el.hudLives) el.hudLives.textContent = `❤️ ${state.room.startingLives || 2} · 3/3`;
    el.hudKeys.textContent = 'Staging';
    el.hudDwellBar.style.width = '0%';
    el.matchTimer.textContent = '01:50';
    el.playerStatusBadge.textContent = 'Staging';
    el.playerStatusBadge.className = 'hud-value';
    el.playerStreak.textContent = '0';
    el.moveHistoryTrail.textContent = 'WASD Move · Space/1 Fire · G Throw Bomb · Shop to Upgrade';
    return;
  }

  const m = state.match;
  el.hudPhase.textContent = m.ended
    ? `Ended (Lv ${m.level})`
    : `Lv ${m.level}/${m.maxLevel}`;
  const totalKeys = (m.keys || []).length;
  const doneKeys = (m.keys || []).filter((k) => k.activated).length;
  el.hudKeys.textContent =
    totalKeys === 0 || m.portalsUnlocked
      ? `${doneKeys}/${totalKeys} OPEN`
      : `${doneKeys}/${totalKeys} Sealed`;
  el.hudKeys.style.color = m.portalsUnlocked ? 'var(--emerald)' : 'var(--amber)';

  el.matchTimer.textContent = formatTimer(m.remainingSec);
  el.matchTimer.style.color = m.hurryUpActive ? 'var(--crimson)' : '';

  const me = state.user ? m.players.find((p) => p.userId === state.user.id) : null;

  if (!me) {
    if (el.hudLives) el.hudLives.textContent = 'Spectator';
    el.playerStatusBadge.textContent = 'Spectator';
    el.playerStatusBadge.className = 'hud-value';
    el.playerStreak.textContent = '0';
    el.moveHistoryTrail.textContent = '—';
    return;
  }

  if (el.hudLives) {
    if (me.status === 'ghost') {
      el.hudLives.textContent = '💀 0 · Ghost';
    } else {
      el.hudLives.textContent = `❤️ ${me.lives ?? 1} · ${me.hp ?? 3}/${me.maxHp || 3}`;
    }
  }

  const buffTags = [];
  if (me.shields > 0) buffTags.push(`🛡${me.shields}`);
  if (me.isGuarded) buffTags.push('GUARD');
  if (me.isInvisible) buffTags.push('CLOAK');
  if (me.isFlashing) buffTags.push('FLASH');
  if (me.isFrozen) buffTags.push('FROZEN');

  const statusMap = {
    alive: {
      label: buffTags.length > 0 ? buffTags.join('·') : 'Alive',
      cls: 'hud-value hud-value--alive',
    },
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

function renderMatchResults(reason, levelReached, outcome) {
  el.matchResultsBanner.hidden = false;
  const reasonMap = {
    expedition_victory: `Cleared Depth Level ${levelReached}!`,
    all_resolved: `Squad resolved at Level ${levelReached}.`,
    time_expired: `Sector collapsed at Level ${levelReached}!`,
  };
  el.resultsHeadline.textContent =
    outcome && outcome.winner
      ? `Champion: ${outcome.winner.username}`
      : 'Expedition Ended';
  el.resultsSubtext.textContent = `${reasonMap[reason] || 'Expedition finished.'} Career scores & coins saved to SQLite.`;

  el.resultsPodium.innerHTML = '';
  const summary = (outcome && outcome.summary) || [];
  summary.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'podium-row';
    const firstTag = p.firstFinishes > 0 ? ` · 🏆${p.firstFinishes}` : '';
    const elimTag = p.eliminations > 0 ? ` · ⚔${p.eliminations}` : '';
    row.innerHTML = `
      <span>#${idx + 1} ${escapeHtml(p.username)} (${escapeHtml(p.status)}${firstTag}${elimTag})</span>
      <strong class="tabular" style="color:var(--amber)">${p.score} pts</strong>
    `;
    el.resultsPodium.appendChild(row);
  });
}

// ---------------------------------------------------------------------------
// Scoreboard & All-Time Office Leaderboard
// ---------------------------------------------------------------------------

function renderScoreboard() {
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
      const lifeTxt = `❤️${p.lives ?? 1}`;
      const elimTxt = p.eliminations > 0 ? ` · ⚔${p.eliminations}` : '';
      const shieldTxt = p.shields > 0 ? ` · 🛡${p.shields}` : '';
      li.innerHTML = `
        <div class="score-left">
          ${isLeader ? `<span class="crown-badge">${crownSvgMarkup()}</span>` : `<span class="rank-num">#${idx + 1}</span>`}
          <span class="avatar-slot">${renderAvatarSVG(p.avatarId, 28)}</span>
          <div class="score-meta">
            <span class="score-name">${escapeHtml(p.username)}</span>
            <span class="score-sub">${lifeTxt} · Streak ${p.streak} · Shards ${p.shards}${elimTxt}${shieldTxt}</span>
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
      const roleLabel = m.isBot ? 'AI Rival Bot' : m.userId === state.room.hostUserId ? 'Room Host' : 'In Lobby';
      li.innerHTML = `
        <div class="score-left">
          <span class="rank-num">#${idx + 1}</span>
          <span class="avatar-slot">${renderAvatarSVG(m.avatarId, 28)}</span>
          <div class="score-meta">
            <span class="score-name">${escapeHtml(m.username)}</span>
            <span class="score-sub">${roleLabel}</span>
          </div>
        </div>
        <div class="score-right">
          <div class="score-status score-status--alive">Ready</div>
        </div>
      `;
      el.roomScoresList.appendChild(li);
    });
  }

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
  if (DIRS[dir]) state.selfFacing = dir;

  if (state.room.state === 'lobby') {
    state.socket.emit('lobby_move', { dir });
    soundEngine.playFootstep(0);
    return;
  }

  if (state.room.state === 'match' && state.match && !state.match.ended && !state.match.transitioning) {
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
      state.match.grid[ny][nx] !== 1 &&
      state.match.grid[ny][nx] !== 5
    ) {
      if (
        checkLocalMoveRisk(
          me.actionHistory || [],
          dir,
          state.match.memoryDepth,
          state.match.activeModifiers || [],
          state.match.deepEcho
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
    const gx = Math.max(0, Math.min(state.room.lobbyWidth - 1, Math.floor(normX * state.room.lobbyWidth)));
    const gy = Math.max(0, Math.min(state.room.lobbyHeight - 1, Math.floor(normY * state.room.lobbyHeight)));
    state.socket.emit('lobby_move', { x: gx, y: gy });
    soundEngine.playFootstep(0);
    return;
  }

  if (state.room.state === 'match' && state.match && !state.match.ended && !state.match.transitioning) {
    const cols = state.match.width;
    const rows = state.match.height;
    const w = el.canvas.width;
    const h = el.canvas.height;
    const tileSize = Math.min(w / cols, h / rows);
    const offsetX = (w - cols * tileSize) / 2;
    const offsetY = (h - rows * tileSize) / 2;
    const canvasX = normX * w;
    const canvasY = normY * h;
    const gx = Math.max(0, Math.min(cols - 1, Math.floor((canvasX - offsetX) / tileSize)));
    const gy = Math.max(0, Math.min(rows - 1, Math.floor((canvasY - offsetY) / tileSize)));

    const me = state.user
      ? state.match.players.find((p) => p.userId === state.user.id)
      : null;

    if (me && me.status === 'ghost') {
      const lifeHeart = (state.match.items || []).find(
        (it) => !it.collected && it.type === 'life' && it.x === gx && it.y === gy
      );
      if (lifeHeart) {
        state.socket.emit('ghost_claim_life', { x: gx, y: gy, itemId: lifeHeart.id }, (res) => {
          if (res && !res.ok && res.error) {
            showToast({ title: 'Revive Failed', body: res.error, variant: 'danger', durationMs: 2200 });
          }
        });
        return;
      }

      state.ghostTargetTile = { x: gx, y: gy };
      const evt = state.ghostClickMode === 'sky' ? 'spectator_sky_drop' : 'spectator_decoy';
      state.socket.emit(evt, { x: gx, y: gy }, (res) => {
        if (res && !res.ok && res.error) {
          showToast({ title: 'Ghost Ability Cooldown', body: res.error, durationMs: 1800 });
        }
      });
      return;
    }

    if (me && me.status === 'alive') {
      if (me.isFlashing) {
        state.socket.emit('flash_dash_to', { x: gx, y: gy }, (res) => {
          if (res && !res.ok && res.error) {
            showToast({ title: 'Flash Dash Blocked', body: res.error, variant: 'danger', durationMs: 1800 });
          }
        });
        return;
      }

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
// 60fps Canvas Renderer (Humanoids, Hazards, Keys, Power-Ups, Hidden Clues)
// ---------------------------------------------------------------------------

function drawSubtleFractureClue(c, px, py, tileSize, intensity, now) {
  const pulse = 0.45 + 0.55 * Math.sin(now * 0.008 + px * 0.13 + py * 0.19);
  const alpha = intensity * pulse;

  c.save();
  c.strokeStyle = `rgba(239, 68, 68, ${(alpha * 0.68).toFixed(3)})`;
  c.lineWidth = 1.25;
  c.beginPath();
  c.moveTo(px + tileSize * 0.25, py + tileSize * 0.35);
  c.lineTo(px + tileSize * 0.48, py + tileSize * 0.52);
  c.lineTo(px + tileSize * 0.72, py + tileSize * 0.44);
  c.moveTo(px + tileSize * 0.48, py + tileSize * 0.52);
  c.lineTo(px + tileSize * 0.56, py + tileSize * 0.76);
  c.stroke();

  c.strokeStyle = `rgba(245, 158, 11, ${(alpha * 0.44).toFixed(3)})`;
  c.lineWidth = 1.4;
  c.strokeRect(px + 2.5, py + 2.5, tileSize - 5, tileSize - 5);

  if (Math.sin(now * 0.014 + px + py) > 0.78) {
    const drift = (now * 0.02 + px) % 10;
    c.fillStyle = `rgba(239, 68, 68, ${(alpha * 0.75).toFixed(3)})`;
    c.beginPath();
    c.arc(px + tileSize * 0.52, py + tileSize * 0.65 - drift, 1.8, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function stepAndGetAnimPos(keyPrefix, ent, now) {
  const key = `${keyPrefix}:${ent.userId}`;
  let anim = state.playerAnim.get(key);
  if (!anim) {
    anim = { visX: ent.x, visY: ent.y, walkPhase: 0, movingUntil: 0 };
    state.playerAnim.set(key, anim);
  }
  const dx = ent.x - anim.visX;
  const dy = ent.y - anim.visY;
  const dist = Math.hypot(dx, dy);
  const isMoving = dist > 0.02 || now < anim.movingUntil;
  if (dist > 0.01) {
    anim.visX += dx * 0.32;
    anim.visY += dy * 0.32;
  } else {
    anim.visX = ent.x;
    anim.visY = ent.y;
  }
  if (isMoving) {
    anim.walkPhase += 0.35;
  }
  return { visX: anim.visX, visY: anim.visY, walkPhase: anim.walkPhase, isMoving };
}

function renderCanvasFrame(now) {
  const w = el.canvas.width;
  const h = el.canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, w, h);

  if (!state.room) {
    requestAnimationFrame(renderCanvasFrame);
    return;
  }

  ctx.save();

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

      if (x === Math.floor(cols / 2) && y === Math.floor(rows / 2)) {
        c.strokeStyle = 'rgba(245, 158, 11, 0.28)';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(px + tileSize / 2, py + tileSize / 2, tileSize * 0.35, 0, Math.PI * 2);
        c.stroke();
      }
    }
  }

  c.fillStyle = 'rgba(154, 167, 184, 0.42)';
  c.font = '600 12px system-ui, sans-serif';
  c.textAlign = 'center';
  c.fillText(
    'STAGING SANDBOX — Walk with WASD / Arrows or Click · Press F for Full Screen · Pop Emotes & Add Rival Bots',
    w / 2,
    offsetY + 20
  );

  for (const m of state.room.members || []) {
    const anim = stepAndGetAnimPos('lobby', m, now);
    const cx = offsetX + (anim.visX + 0.5) * tileSize;
    const cy = offsetY + (anim.visY + 0.5) * tileSize;
    drawAvatarToken(c, cx, cy, tileSize * 0.34, m.avatarId, {
      facing: m.facing,
      username: m.username,
      emote: m.emote,
      walkPhase: anim.walkPhase,
      isMoving: anim.isMoving,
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
  const elapsedSinceSync = Math.max(0, now - state.matchSyncedAt);

  // Update local live Sinkhole Dwell HUD meter
  if (me && me.status === 'alive' && !m.ended && !m.transitioning) {
    const ratio = Math.min(1, ((me.dwellMs || 0) + elapsedSinceSync) / (m.maxDwellMs || 4200));
    el.hudDwellBar.style.width = `${Math.round(ratio * 100)}%`;
    el.hudDwellBar.style.backgroundColor =
      ratio > 0.7 ? 'var(--crimson)' : ratio > 0.42 ? 'var(--amber)' : 'var(--teal)';
    if (ratio > 0.66 && now - state.lastSinkholeAudioAt > 950) {
      state.lastSinkholeAudioAt = now;
      soundEngine.playSinkholeWarning(ratio);
    }
  } else {
    el.hudDwellBar.style.width = '0%';
  }

  // Compute adjacent prohibited tiles for Hidden Environmental Clues
  const dangerTiles = new Set();
  if (me && me.status === 'alive') {
    for (const dir of ['N', 'S', 'E', 'W']) {
      const nx = me.x + DIRS[dir].dx;
      const ny = me.y + DIRS[dir].dy;
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && m.grid[ny][nx] !== 1 && m.grid[ny][nx] !== 5) {
        if (checkLocalMoveRisk(me.actionHistory || [], dir, m.memoryDepth, activeMods, m.deepEcho)) {
          dangerTiles.add(`${nx},${ny}`);
        }
      }
    }
  }

  // 1. Render Grid Tiles (0 floor, 1 pillar, 2 portal, 4 crumbling slab, 5 collapsed chasm)
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const px = offsetX + x * tileSize;
      const py = offsetY + y * tileSize;
      const tile = m.grid[y][x];

      if (tile === 1) {
        c.fillStyle = '#090c10';
        c.fillRect(px, py, tileSize, tileSize);
        c.fillStyle = '#1b2430';
        c.fillRect(px + 3, py + 3, tileSize - 6, tileSize - 6);
        c.strokeStyle = 'rgba(255,255,255,0.08)';
        c.lineWidth = 1;
        c.strokeRect(px + 3, py + 3, tileSize - 6, tileSize - 6);
      } else if (tile === 5) {
        // Collapsed Abyssal Chasm
        c.fillStyle = '#030406';
        c.fillRect(px, py, tileSize, tileSize);
        c.strokeStyle = 'rgba(239, 68, 68, 0.28)';
        c.lineWidth = 1.2;
        c.strokeRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
      } else {
        // Stone floor (0), Crumbling Slab (4), or Portal Pad (2)
        c.fillStyle =
          tile === 4
            ? '#1d1914'
            : (x + y) % 2 === 0
            ? '#11161e'
            : '#131922';
        c.fillRect(px, py, tileSize, tileSize);
        c.strokeStyle =
          tile === 4 ? 'rgba(245, 158, 11, 0.22)' : 'rgba(255,255,255,0.04)';
        c.lineWidth = 1;
        c.strokeRect(px, py, tileSize, tileSize);

        // Crumbling slab cracks motif
        if (tile === 4) {
          c.strokeStyle = 'rgba(217, 119, 6, 0.5)';
          c.lineWidth = 1.2;
          c.beginPath();
          c.moveTo(px + tileSize * 0.18, py + tileSize * 0.25);
          c.lineTo(px + tileSize * 0.5, py + tileSize * 0.55);
          c.lineTo(px + tileSize * 0.82, py + tileSize * 0.35);
          c.stroke();
        }

        // Exit Portal (2)
        if (tile === 2) {
          const portalIdx = (m.portals || []).findIndex((p) => p.x === x && p.y === y);
          const isShiftedActive =
            !m.shiftingPortals || portalIdx === -1 || portalIdx === m.activePortalIndex;
          const cx = px + tileSize / 2;
          const cy = py + tileSize / 2;

          if (!m.portalsUnlocked) {
            // Sealed Portal
            c.strokeStyle = 'rgba(148, 163, 184, 0.45)';
            c.lineWidth = 2;
            c.beginPath();
            c.arc(cx, cy, tileSize * 0.3, 0, Math.PI * 2);
            c.stroke();
            c.beginPath();
            c.moveTo(cx - tileSize * 0.2, cy - tileSize * 0.2);
            c.lineTo(cx + tileSize * 0.2, cy + tileSize * 0.2);
            c.moveTo(cx + tileSize * 0.2, cy - tileSize * 0.2);
            c.lineTo(cx - tileSize * 0.2, cy + tileSize * 0.2);
            c.stroke();
          } else if (!isShiftedActive) {
            // Dormant shifted portal
            c.strokeStyle = 'rgba(245, 158, 11, 0.28)';
            c.lineWidth = 1.5;
            c.setLineDash([4, 4]);
            c.beginPath();
            c.arc(cx, cy, tileSize * 0.28, 0, Math.PI * 2);
            c.stroke();
            c.setLineDash([]);
          } else {
            // Blazing Unsealed Exit Portal
            const pulse = 0.65 + 0.35 * Math.sin(now * 0.006);
            const grad = c.createRadialGradient(cx, cy, 3, cx, cy, tileSize * 0.52);
            grad.addColorStop(0, `rgba(251, 191, 36, ${0.98 * pulse})`);
            grad.addColorStop(0.55, `rgba(245, 158, 11, ${0.42 * pulse})`);
            grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
            c.fillStyle = grad;
            c.beginPath();
            c.arc(cx, cy, tileSize * 0.52, 0, Math.PI * 2);
            c.fill();

            c.strokeStyle = '#fbbf24';
            c.lineWidth = 2.4;
            c.beginPath();
            c.arc(cx, cy, tileSize * 0.3, 0, Math.PI * 2);
            c.stroke();
          }
        }

        if (dangerTiles.has(`${x},${y}`)) {
          drawSubtleFractureClue(c, px, py, tileSize, clueBaseIntensity, now);
        }
      }
    }
  }

  // 1B. Clickable Flash Dash Range Highlight
  if (me && me.status === 'alive' && me.isFlashing) {
    const flashTier = Math.max(1, Number(state.userInventory?.tiers?.flash) || 1);
    const maxDist = flashTier === 1 ? 7 : flashTier === 2 ? 12 : 99;
    const pulse = 0.55 + 0.45 * Math.sin(now * 0.012);
    c.save();
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const tile = m.grid[y][x];
        if (tile === 1 || tile === 5) continue;
        const d = Math.abs(x - me.x) + Math.abs(y - me.y);
        if (d > 0 && d <= maxDist) {
          const px = offsetX + x * tileSize;
          const py = offsetY + y * tileSize;
          c.fillStyle = `rgba(56, 189, 248, ${(0.09 + 0.07 * pulse).toFixed(3)})`;
          c.fillRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
          c.strokeStyle = `rgba(56, 189, 248, ${(0.35 + 0.25 * pulse).toFixed(3)})`;
          c.lineWidth = 1.2;
          c.strokeRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
        }
      }
    }
    c.restore();
  }

  // 2. Render Portal Relay Key Switches
  for (const k of m.keys || []) {
    const cx = offsetX + (k.x + 0.5) * tileSize;
    const cy = offsetY + (k.y + 0.5) * tileSize;
    c.save();
    if (k.activated) {
      c.fillStyle = 'rgba(34, 197, 94, 0.22)';
      c.strokeStyle = '#22c55e';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, tileSize * 0.3, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(cx - tileSize * 0.12, cy);
      c.lineTo(cx - tileSize * 0.02, cy + tileSize * 0.11);
      c.lineTo(cx + tileSize * 0.14, cy - tileSize * 0.1);
      c.stroke();
    } else {
      const pulse = 0.65 + 0.35 * Math.sin(now * 0.007 + k.x);
      c.fillStyle = `rgba(245, 158, 11, ${0.22 * pulse})`;
      c.strokeStyle = '#fbbf24';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, tileSize * 0.32, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      // Key icon stem & teeth
      c.fillStyle = '#fef3c7';
      c.beginPath();
      c.arc(cx - tileSize * 0.07, cy, tileSize * 0.08, 0, Math.PI * 2);
      c.fill();
      c.fillRect(cx - tileSize * 0.01, cy - 1.5, tileSize * 0.18, 3);
      c.fillRect(cx + tileSize * 0.1, cy + 1, 2.5, tileSize * 0.08);
    }
    c.restore();
  }

  // 3. Render Echo Shards
  for (const shard of m.shards || []) {
    if (shard.collected) continue;
    const cx = offsetX + (shard.x + 0.5) * tileSize;
    const cy = offsetY + (shard.y + 0.5) * tileSize + Math.sin(now * 0.006 + shard.x) * 2.2;
    const r = tileSize * 0.19;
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

  // 4. Render Power-Ups (Shield, Phase Boots, Quake)
  for (const pwr of m.powerups || []) {
    if (pwr.collected) continue;
    const cx = offsetX + (pwr.x + 0.5) * tileSize;
    const cy = offsetY + (pwr.y + 0.5) * tileSize + Math.cos(now * 0.005 + pwr.y) * 2;
    const r = tileSize * 0.23;
    const color =
      pwr.type === 'shield' ? '#38bdf8' : pwr.type === 'phase' ? '#fbbf24' : '#ef4444';
    const glyph = pwr.type === 'shield' ? '🛡' : pwr.type === 'phase' ? '⚡' : '💥';

    c.save();
    c.fillStyle = 'rgba(11, 14, 18, 0.82)';
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.font = `700 ${Math.max(10, Math.floor(tileSize * 0.34))}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(glyph, cx, cy + 1);
    c.restore();
  }

  // 4B. Render Floor Loot Pickups (Coins, Cashbags, Life Hearts, Crates)
  const wallNow = Date.now();
  const isViewerGhost = Boolean(me && me.status === 'ghost');
  for (const item of m.items || []) {
    if (item.collected) continue;
    const cx = offsetX + (item.x + 0.5) * tileSize;
    const cy = offsetY + (item.y + 0.5) * tileSize + Math.sin(now * 0.0055 + item.x + item.y) * 2.2;
    const r = tileSize * 0.24;
    c.save();

    if (item.type === 'coin') {
      const spinScale = 0.45 + 0.55 * Math.abs(Math.cos(now * 0.0045 + item.x));
      c.fillStyle = '#fbbf24';
      c.strokeStyle = '#fef08a';
      c.lineWidth = 1.6;
      c.beginPath();
      c.ellipse(cx, cy, r * spinScale, r, 0, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = '#78350f';
      c.font = `800 ${Math.max(8, Math.floor(tileSize * 0.26))}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (spinScale > 0.55) c.fillText('$', cx, cy + 0.5);
    } else if (item.type === 'cashbag') {
      c.fillStyle = '#15803d';
      c.strokeStyle = '#fbbf24';
      c.lineWidth = 1.8;
      c.beginPath();
      c.roundRect(cx - r * 0.9, cy - r * 0.72, r * 1.8, r * 1.55, 5);
      c.fill();
      c.stroke();
      c.fillStyle = '#fde047';
      c.font = `800 ${Math.max(9, Math.floor(tileSize * 0.28))}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('$', cx, cy + 1);
    } else if (item.type === 'life') {
      const pulse = 0.75 + 0.25 * Math.sin(now * 0.008);
      if (isViewerGhost) {
        c.strokeStyle = `rgba(34, 197, 94, ${pulse.toFixed(3)})`;
        c.lineWidth = 2.4;
        c.beginPath();
        c.arc(cx, cy, tileSize * 0.42, 0, Math.PI * 2);
        c.stroke();
      }
      c.fillStyle = '#ef4444';
      c.strokeStyle = '#fecaca';
      c.lineWidth = 1.6;
      const hs = r * 1.05 * (0.94 + 0.08 * pulse);
      c.beginPath();
      c.moveTo(cx, cy + hs * 0.85);
      c.bezierCurveTo(cx - hs * 1.4, cy - hs * 0.1, cx - hs * 0.65, cy - hs * 1.15, cx, cy - hs * 0.35);
      c.bezierCurveTo(cx + hs * 0.65, cy - hs * 1.15, cx + hs * 1.4, cy - hs * 0.1, cx, cy + hs * 0.85);
      c.fill();
      c.stroke();
      if (isViewerGhost) {
        c.fillStyle = '#86efac';
        c.font = `700 ${Math.max(8, Math.floor(tileSize * 0.2))}px system-ui, sans-serif`;
        c.textAlign = 'center';
        c.fillText('REVIVE', cx, cy - tileSize * 0.45);
      }
    } else {
      // Mystery Crate
      c.fillStyle = '#1e293b';
      c.strokeStyle = '#14b8a6';
      c.lineWidth = 1.8;
      c.beginPath();
      c.roundRect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8, 4);
      c.fill();
      c.stroke();
      c.fillStyle = '#fbbf24';
      c.font = `800 ${Math.max(10, Math.floor(tileSize * 0.3))}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('?', cx, cy + 1);
    }

    c.restore();
  }

  // 4C. Render Active Seismic Bombs & Blast Zone Previews
  for (const b of m.bombs || []) {
    const cells = getBombBlastCells(b.x, b.y, b.tier || 1, cols, rows);
    const totalFuse = Math.max(200, b.detonateAt - b.placedAt);
    const fuseFrac = Math.max(0, Math.min(1, (wallNow - b.placedAt) / totalFuse));
    const landed = wallNow >= (b.landedAt || b.placedAt);

    c.save();
    for (const cell of cells) {
      const bpx = offsetX + cell.x * tileSize;
      const bpy = offsetY + cell.y * tileSize;
      c.fillStyle = `rgba(239, 68, 68, ${(0.12 + fuseFrac * 0.22).toFixed(3)})`;
      c.fillRect(bpx + 2, bpy + 2, tileSize - 4, tileSize - 4);
      c.strokeStyle = `rgba(245, 158, 11, ${(0.35 + fuseFrac * 0.45).toFixed(3)})`;
      c.lineWidth = 1.2;
      c.strokeRect(bpx + 2, bpy + 2, tileSize - 4, tileSize - 4);
    }

    let drawGx = b.x;
    let drawGy = b.y;
    let arcLift = 0;
    if (!landed && b.mode === 'throw') {
      const flyDur = Math.max(1, b.landedAt - b.placedAt);
      const t = Math.max(0, Math.min(1, (wallNow - b.placedAt) / flyDur));
      drawGx = b.fromX + (b.x - b.fromX) * t;
      drawGy = b.fromY + (b.y - b.fromY) * t;
      arcLift = Math.sin(t * Math.PI) * tileSize * 0.85;
    }

    const bx = offsetX + (drawGx + 0.5) * tileSize;
    const by = offsetY + (drawGy + 0.5) * tileSize - arcLift;
    const br = tileSize * (0.24 + (landed ? Math.sin(fuseFrac * Math.PI * 6) * 0.03 : 0));

    c.fillStyle = '#111827';
    c.strokeStyle = fuseFrac > 0.72 ? '#ef4444' : '#f59e0b';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(bx, by, br, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    c.fillStyle = fuseFrac > 0.65 ? '#fef08a' : '#f97316';
    c.beginPath();
    c.arc(bx + br * 0.45, by - br * 0.55, Math.max(2, br * 0.3), 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  state.bombExplosions = state.bombExplosions.filter((ex) => now - ex.bornAt < 550);
  for (const ex of state.bombExplosions) {
    const age = (now - ex.bornAt) / 550;
    c.save();
    for (const cell of ex.cells || []) {
      const cx = offsetX + (cell.x + 0.5) * tileSize;
      const cy = offsetY + (cell.y + 0.5) * tileSize;
      c.fillStyle = `rgba(249, 115, 22, ${((1 - age) * 0.55).toFixed(3)})`;
      c.beginPath();
      c.arc(cx, cy, tileSize * (0.35 + age * 0.35), 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = `rgba(254, 240, 138, ${(1 - age).toFixed(3)})`;
      c.lineWidth = 2;
      c.stroke();
    }
    c.restore();
  }

  // 4D. Render Moving Lethal Hazards (Saws, Stalkers, Magma Sweepers)
  for (const mv of m.movers || []) {
    let mAnim = state.moverAnim.get(mv.id);
    if (!mAnim || Math.hypot(mv.x - mAnim.visX, mv.y - mAnim.visY) > 3) {
      mAnim = { visX: mv.x, visY: mv.y };
      state.moverAnim.set(mv.id, mAnim);
    } else {
      mAnim.visX += (mv.x - mAnim.visX) * 0.35;
      mAnim.visY += (mv.y - mAnim.visY) * 0.35;
    }

    const cx = offsetX + (mAnim.visX + 0.5) * tileSize;
    const cy = offsetY + (mAnim.visY + 0.5) * tileSize;
    const mr = tileSize * 0.32;
    c.save();

    if (mv.kind === 'saw') {
      const spin = mv.isFrozen ? 0 : now * 0.012;
      c.translate(cx, cy);
      c.rotate(spin);
      c.fillStyle = '#cbd5e1';
      c.strokeStyle = '#64748b';
      c.lineWidth = 1.4;
      const teeth = 8;
      c.beginPath();
      for (let i = 0; i < teeth * 2; i += 1) {
        const a = (i / (teeth * 2)) * Math.PI * 2;
        const rad = i % 2 === 0 ? mr * 1.08 : mr * 0.68;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = '#ef4444';
      c.beginPath();
      c.arc(0, 0, mr * 0.34, 0, Math.PI * 2);
      c.fill();
      c.setTransform(1, 0, 0, 1, 0, 0);
    } else if (mv.kind === 'stalker') {
      // Subterranean Stalker (2 HP beast)
      c.fillStyle = '#1f2937';
      c.strokeStyle = '#ef4444';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, mr * 0.92, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      // Glowing crimson predator eyes
      c.fillStyle = '#f87171';
      c.beginPath();
      c.arc(cx - mr * 0.32, cy - mr * 0.12, Math.max(1.8, mr * 0.18), 0, Math.PI * 2);
      c.arc(cx + mr * 0.32, cy - mr * 0.12, Math.max(1.8, mr * 0.18), 0, Math.PI * 2);
      c.fill();

      // Stalker HP Pips above carapace
      const maxHp = mv.maxHp || 2;
      const hp = Math.max(0, mv.hp ?? maxHp);
      const pipW = Math.max(5, tileSize * 0.16);
      const pipStart = cx - ((maxHp * pipW + (maxHp - 1) * 2) / 2);
      for (let i = 0; i < maxHp; i += 1) {
        c.fillStyle = i < hp ? '#ef4444' : 'rgba(15, 23, 42, 0.85)';
        c.fillRect(pipStart + i * (pipW + 2), cy - mr - 7, pipW, 3.5);
      }
    } else {
      // Magma Sweeper
      const pulse = 0.75 + 0.25 * Math.sin(now * 0.014 + mv.x);
      c.fillStyle = `rgba(249, 115, 22, ${0.35 * pulse})`;
      c.beginPath();
      c.arc(cx, cy, mr * 1.15, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = '#ea580c';
      c.strokeStyle = '#fde047';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, mr * 0.76, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }

    if (mv.isFrozen) {
      c.fillStyle = 'rgba(56, 189, 248, 0.35)';
      c.strokeStyle = '#bae6fd';
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(cx - mr * 1.05, cy - mr * 1.05, mr * 2.1, mr * 2.1, 6);
      c.fill();
      c.stroke();
    }

    c.restore();
  }

  // 4E. Render Pulse Blaster Projectiles & Flash/Swap Beams
  state.beamFlashes = state.beamFlashes.filter((bf) => now - bf.bornAt < 340);
  for (const bf of state.beamFlashes) {
    const age = (now - bf.bornAt) / 340;
    c.save();
    c.globalAlpha = 1 - age;
    c.strokeStyle = bf.color || '#38bdf8';
    c.lineWidth = Math.max(1.5, tileSize * 0.14 * (1 - age));
    c.beginPath();
    c.moveTo(offsetX + (bf.fromX + 0.5) * tileSize, offsetY + (bf.fromY + 0.5) * tileSize);
    c.lineTo(offsetX + (bf.toX + 0.5) * tileSize, offsetY + (bf.toY + 0.5) * tileSize);
    c.stroke();
    c.restore();
  }

  for (const pr of m.projectiles || []) {
    const px = offsetX + (pr.x + 0.5) * tileSize;
    const py = offsetY + (pr.y + 0.5) * tileSize;
    const len = tileSize * 0.32;
    c.save();
    c.strokeStyle = '#38bdf8';
    c.lineWidth = Math.max(2.5, tileSize * 0.12);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(px - pr.dx * len, py - pr.dy * len);
    c.lineTo(px + pr.dx * (len * 0.35), py + pr.dy * (len * 0.35));
    c.stroke();

    c.fillStyle = '#fef08a';
    c.beginPath();
    c.arc(px, py, Math.max(2.5, tileSize * 0.09), 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  // 5. Render Incoming Sky Boulders & Ground Tectonic Spikes
  for (const hz of m.hazards || []) {
    const px = offsetX + hz.x * tileSize;
    const py = offsetY + hz.y * tileSize;
    const cx = px + tileSize / 2;
    const cy = py + tileSize / 2;
    const progress = Math.max(0, Math.min(1, 1 - (hz.impactAt - wallNow) / (hz.warnMs || 1200)));

    c.save();
    if (hz.type === 'sky') {
      // Growing target shadow on ground
      c.fillStyle = `rgba(239, 68, 68, ${(0.18 + progress * 0.35).toFixed(3)})`;
      c.beginPath();
      c.ellipse(cx, cy + tileSize * 0.18, tileSize * (0.18 + progress * 0.22), tileSize * 0.12, 0, 0, Math.PI * 2);
      c.fill();

      c.strokeStyle = `rgba(245, 158, 11, ${(0.55 + progress * 0.45).toFixed(3)})`;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, tileSize * (0.44 - progress * 0.14), 0, Math.PI * 2);
      c.stroke();

      // Falling jagged stalactite boulder from the sky
      const rockY = cy - (1 - progress) * tileSize * 4.5;
      const rockR = tileSize * 0.28;
      c.strokeStyle = 'rgba(245, 158, 11, 0.35)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(cx, rockY);
      c.lineTo(cx, rockY - tileSize * 0.7);
      c.stroke();

      c.fillStyle = '#475569';
      c.strokeStyle = '#f59e0b';
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(cx - rockR, rockY - rockR * 0.3);
      c.lineTo(cx, rockY - rockR);
      c.lineTo(cx + rockR, rockY - rockR * 0.2);
      c.lineTo(cx + rockR * 0.7, rockY + rockR * 0.75);
      c.lineTo(cx - rockR * 0.65, rockY + rockR * 0.8);
      c.closePath();
      c.fill();
      c.stroke();
    } else {
      // Ground Spike Telegraph: boiling magma fissure & emerging spike tips
      c.fillStyle = `rgba(239, 68, 68, ${(0.16 + progress * 0.38).toFixed(3)})`;
      c.fillRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
      c.strokeStyle = '#ef4444';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, tileSize * (0.2 + progress * 0.2), 0, Math.PI * 2);
      c.stroke();

      if (progress > 0.55) {
        const spikeH = (progress - 0.55) * 1.4 * tileSize;
        c.fillStyle = '#fca5a5';
        c.beginPath();
        c.moveTo(cx - tileSize * 0.22, cy + tileSize * 0.2);
        c.lineTo(cx - tileSize * 0.1, cy + tileSize * 0.2 - spikeH);
        c.lineTo(cx, cy + tileSize * 0.2);
        c.lineTo(cx + tileSize * 0.12, cy + tileSize * 0.2 - spikeH * 1.15);
        c.lineTo(cx + tileSize * 0.24, cy + tileSize * 0.2);
        c.closePath();
        c.fill();
      }
    }
    c.restore();
  }

  // 6. Hazard Impact Shockwaves
  state.impactEffects = state.impactEffects.filter((im) => now - im.bornAt < 650);
  for (const im of state.impactEffects) {
    const age = (now - im.bornAt) / 650;
    const cx = offsetX + (im.x + 0.5) * tileSize;
    const cy = offsetY + (im.y + 0.5) * tileSize;
    c.save();
    c.strokeStyle =
      im.type === 'sky'
        ? `rgba(245, 158, 11, ${(1 - age).toFixed(3)})`
        : `rgba(239, 68, 68, ${(1 - age).toFixed(3)})`;
    c.lineWidth = 3 * (1 - age) + 1;
    c.beginPath();
    c.arc(cx, cy, tileSize * (0.22 + age * 0.85), 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  // 7. Ghost Decoy Vibrations
  state.decoyEffects = state.decoyEffects.filter((d) => now - d.bornAt < 4200);
  for (const decoy of state.decoyEffects) {
    const px = offsetX + decoy.x * tileSize;
    const py = offsetY + decoy.y * tileSize;
    const fade = 1 - (now - decoy.bornAt) / 4200;
    drawSubtleFractureClue(c, px, py, tileSize, 0.8 * fade, now);
  }

  // 8. Render Humanoid Operatives & Bots (skip cloaked rivals)
  const sortedByScore = [...m.players].sort((a, b) => b.score - a.score);
  const leaderId = sortedByScore[0] && sortedByScore[0].score > 0 ? sortedByScore[0].userId : null;

  for (const p of m.players) {
    if (p.hiddenFromViewer || p.x < 0 || p.y < 0) continue;
    const anim = stepAndGetAnimPos('match', p, now);
    const cx = offsetX + (anim.visX + 0.5) * tileSize;
    const cy = offsetY + (anim.visY + 0.5) * tileSize;
    const pDwellRatio =
      p.status === 'alive' && !m.ended && !m.transitioning
        ? Math.min(1, ((p.dwellMs || 0) + elapsedSinceSync) / (m.maxDwellMs || 4200))
        : 0;

    drawAvatarToken(c, cx, cy, tileSize * 0.34, p.avatarId, {
      status: p.status,
      facing: p.facing,
      username: p.username,
      hasShield: p.shields > 0,
      hp: p.hp,
      maxHp: p.maxHp,
      lives: p.lives,
      isGuarded: p.isGuarded,
      isInvisible: p.isInvisible,
      isFlashing: p.isFlashing,
      isFrozen: p.isFrozen,
      isInvuln: p.isInvuln,
      dwellRatio: pDwellRatio,
      walkPhase: anim.walkPhase,
      isMoving: anim.isMoving,
      isSelf: state.user && p.userId === state.user.id,
      isLeader: p.userId === leaderId,
    });
  }

  // 9. Predator Eruption & Swallow Animations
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

  state.swallowEffects = state.swallowEffects.filter((sw) => now - sw.bornAt < 1100);
  for (const sw of state.swallowEffects) {
    const age = (now - sw.bornAt) / 1100;
    const cx = offsetX + (sw.x + 0.5) * tileSize;
    const cy = offsetY + (sw.y + 0.5) * tileSize;
    c.save();
    c.fillStyle = `rgba(3, 4, 6, ${(1 - age).toFixed(3)})`;
    c.strokeStyle = `rgba(239, 68, 68, ${(1 - age).toFixed(3)})`;
    c.lineWidth = 3;
    c.beginPath();
    c.arc(cx, cy, tileSize * 0.52 * (1 - age * 0.4), 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.restore();
  }

  // 10. Spectator Ghost Pings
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

  // 11. Burst Dust Motes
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

  // 12. Dynamic Lantern Darkness Vignette
  if (me && me.status === 'alive') {
    const anim = stepAndGetAnimPos('match', me, now);
    const px = offsetX + (anim.visX + 0.5) * tileSize;
    const py = offsetY + (anim.visY + 0.5) * tileSize;
    const innerR = tileSize * (isDarkout ? 1.8 : 3.2);
    const outerR = tileSize * (isDarkout ? 4.2 : 7.0);
    const fog = c.createRadialGradient(px, py, innerR, px, py, outerR);
    fog.addColorStop(0, 'rgba(9, 12, 16, 0)');
    fog.addColorStop(1, isDarkout ? 'rgba(6, 8, 11, 0.88)' : 'rgba(6, 8, 11, 0.56)');
    c.fillStyle = fog;
    c.fillRect(offsetX, offsetY, cols * tileSize, rows * tileSize);
  }

  // 13. Floating Combat & Loot Popups
  state.floatingTexts = state.floatingTexts.filter((ft) => now - ft.bornAt < 950);
  for (const ft of state.floatingTexts) {
    const age = (now - ft.bornAt) / 950;
    const fx = offsetX + (ft.x + 0.5) * tileSize;
    const fy = offsetY + (ft.y + 0.2) * tileSize - age * tileSize * 0.72;
    c.save();
    c.globalAlpha = Math.max(0, 1 - age * age);
    c.font = `800 ${Math.max(11, Math.floor(tileSize * 0.34))}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.strokeStyle = 'rgba(7, 9, 12, 0.92)';
    c.lineWidth = 3.2;
    c.strokeText(ft.text, fx, fy);
    c.fillStyle = ft.color || '#fbbf24';
    c.fillText(ft.text, fx, fy);
    c.restore();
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

  // Armory Shop Modal & Power-Up Bar
  el.btnOpenShop?.addEventListener('click', openShopModal);
  el.btnArenaShop?.addEventListener('click', openShopModal);
  el.btnGhostOpenShop?.addEventListener('click', openShopModal);
  el.btnCloseShop?.addEventListener('click', closeShopModal);
  el.shopModal?.addEventListener('click', (e) => {
    if (e.target === el.shopModal) closeShopModal();
  });
  el.shopGrid?.addEventListener('click', (e) => {
    const buyBtn = e.target.closest('[data-shop-buy]');
    if (!buyBtn || buyBtn.disabled) return;
    buyShopItem(buyBtn.dataset.shopBuy, buyBtn.dataset.shopAction || 'charge');
  });
  el.btnThrowBomb?.addEventListener('click', () => {
    triggerPowerup('bomb', { mode: 'throw' });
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

  el.roomLevelGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-level]');
    if (!btn) return;
    const lv = Number(btn.dataset.level) || 1;
    state.createStartLevel = lv;
    for (const child of el.roomLevelGroup.querySelectorAll('[data-level]')) {
      child.classList.toggle('is-active', Number(child.dataset.level) === lv);
    }
    el.levelHint.textContent = LEVEL_HINTS[lv] || LEVEL_HINTS[1];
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
        startLevel: state.createStartLevel,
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
        requestAnimationFrame(syncCanvasResolution);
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
  el.btnAddBot.addEventListener('click', () => {
    state.socket?.emit('add_bot', {}, (res) => {
      if (res && !res.ok && res.error) {
        showToast({ title: 'Rival Bot', body: res.error, durationMs: 2200 });
      }
    });
  });
  el.btnRemoveBot.addEventListener('click', () => {
    state.socket?.emit('remove_bot', {});
  });

  el.btnFullscreen.addEventListener('click', () => toggleGameFullscreen());
  el.btnStageFullscreen.addEventListener('click', () => toggleGameFullscreen());
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && state.isFullscreen) {
      applyFullscreenUIState(false);
    } else if (document.fullscreenElement) {
      applyFullscreenUIState(true);
    }
  });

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

  el.btnLeaveRoom.addEventListener('click', async () => {
    if (state.isFullscreen) await toggleGameFullscreen(false);
    state.socket?.emit('leave_room', () => {
      state.room = null;
      state.match = null;
      el.matchResultsBanner.hidden = true;
      el.levelTransitionBanner.hidden = true;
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

  // Lobby Map Modifier Voting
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

  // Ghost Spectator Mode & Preset Pings
  el.btnGhostModeDecoy.addEventListener('click', () => {
    state.ghostClickMode = 'decoy';
    el.btnGhostModeDecoy.className = 'btn btn-primary btn-xs';
    el.btnGhostModeSky.className = 'btn btn-secondary btn-xs';
  });
  el.btnGhostModeSky.addEventListener('click', () => {
    state.ghostClickMode = 'sky';
    el.btnGhostModeSky.className = 'btn btn-primary btn-xs';
    el.btnGhostModeDecoy.className = 'btn btn-secondary btn-xs';
  });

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

    if (e.key === 'Escape' && el.shopModal && !el.shopModal.hidden) {
      e.preventDefault();
      closeShopModal();
      return;
    }

    if (!el.authModal.hidden || !el.avatarModal.hidden || (el.shopModal && !el.shopModal.hidden)) return;

    if ((e.key === 'f' || e.key === 'F') && state.room) {
      e.preventDefault();
      toggleGameFullscreen();
      return;
    }
    if (e.key === 'Escape' && state.isFullscreen) {
      e.preventDefault();
      toggleGameFullscreen(false);
      return;
    }

    if (state.room && state.room.state === 'match' && state.match && !state.match.ended) {
      if (e.code === 'Space' || e.key === '1') {
        e.preventDefault();
        triggerPowerup('bullets');
        return;
      }
      const hotbarKeyMap = {
        '2': 'flash',
        '3': 'invisible',
        '4': 'guard',
        '5': 'bomb',
        '6': 'magnet',
        '7': 'freeze',
        '8': 'swap',
        '9': 'life',
      };
      if (hotbarKeyMap[e.key]) {
        e.preventDefault();
        triggerPowerup(hotbarKeyMap[e.key]);
        return;
      }
      if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        triggerPowerup('bomb', { mode: 'throw' });
        return;
      }
    }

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

  // ResizeObserver keeps Canvas crisp during window resize & Fullscreen
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => syncCanvasResolution());
    ro.observe(el.canvasStage);
  } else {
    window.addEventListener('resize', syncCanvasResolution);
  }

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
  syncCanvasResolution();
  requestAnimationFrame(renderCanvasFrame);

  apiFetch('/api/shop/catalog')
    .then((res) => {
      if (res && Array.isArray(res.catalog)) {
        state.shopCatalog = res.catalog;
        renderPowerupHotbar();
      }
    })
    .catch(() => {});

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
