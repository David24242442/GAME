/**
 * Echoes Beneath — Self-Contained Humanoid Subterranean Operative Avatar Library
 * Zero external image URLs. Renders articulated human figures in SVG and HTML5 Canvas.
 */

export const AVATARS = [
  {
    id: 'warden',
    name: 'Warden',
    role: 'Tunnel Lead',
    primary: '#f59e0b',
    secondary: '#78350f',
    visor: '#fef3c7',
    rim: '#fbbf24',
    skin: '#e0b899',
    motif: 'chevron',
  },
  {
    id: 'sonar',
    name: 'Sonar',
    role: 'Acoustic Scout',
    primary: '#14b8a6',
    secondary: '#134e4a',
    visor: '#ccfbf1',
    rim: '#2dd4bf',
    skin: '#d9ad8b',
    motif: 'waves',
  },
  {
    id: 'ember',
    name: 'Ember',
    role: 'Thermal Breacher',
    primary: '#f97316',
    secondary: '#7c2d12',
    visor: '#ffedd5',
    rim: '#fb923c',
    skin: '#cfa07a',
    motif: 'goggles',
  },
  {
    id: 'cipher',
    name: 'Cipher',
    role: 'Signal Decoder',
    primary: '#38bdf8',
    secondary: '#0c4a6e',
    visor: '#e0f2fe',
    rim: '#7dd3fc',
    skin: '#e5c1a3',
    motif: 'split',
  },
  {
    id: 'driller',
    name: 'Driller',
    role: 'Bore Specialist',
    primary: '#eab308',
    secondary: '#713f12',
    visor: '#fef9c3',
    rim: '#facc15',
    skin: '#c48d68',
    motif: 'rivets',
  },
  {
    id: 'medic',
    name: 'Medic',
    role: 'Field Rescue',
    primary: '#22c55e',
    secondary: '#14532d',
    visor: '#dcfce7',
    rim: '#4ade80',
    skin: '#eabfa0',
    motif: 'cross',
  },
  {
    id: 'surveyor',
    name: 'Surveyor',
    role: 'Cartographer',
    primary: '#d97706',
    secondary: '#451a03',
    visor: '#fde68a',
    rim: '#f59e0b',
    skin: '#d29e79',
    motif: 'monocle',
  },
  {
    id: 'sentinel',
    name: 'Sentinel',
    role: 'Vault Guard',
    primary: '#64748b',
    secondary: '#1e293b',
    visor: '#e2e8f0',
    rim: '#94a3b8',
    skin: '#c99776',
    motif: 'slit',
  },
  {
    id: 'lynx',
    name: 'Lynx',
    role: 'Shadow Runner',
    primary: '#ef4444',
    secondary: '#7f1d1d',
    visor: '#fee2e2',
    rim: '#f87171',
    skin: '#e2b695',
    motif: 'twin',
  },
  {
    id: 'oracle',
    name: 'Oracle',
    role: 'Seismic Analyst',
    primary: '#e5e7eb',
    secondary: '#374151',
    visor: '#5eead4',
    rim: '#f9fafb',
    skin: '#d7aa88',
    motif: 'triad',
  },
];

const AVATAR_MAP = new Map(AVATARS.map((a) => [a.id, a]));

export function getAvatar(id) {
  return AVATAR_MAP.get(id) || AVATARS[0];
}

function getSvgHeadMotif(av) {
  switch (av.motif) {
    case 'chevron':
      return `
        <path d="M17 17.5 L24 14.5 L31 17.5 L30.5 21 L24 18.5 L17.5 21 Z" fill="${av.visor}"/>
        <path d="M19 9 L24 6 L29 9" stroke="${av.rim}" stroke-width="2" fill="none" stroke-linecap="round"/>
      `;
    case 'waves':
      return `
        <rect x="16" y="15.5" width="16" height="5.5" rx="2.5" fill="${av.visor}"/>
        <path d="M18 9.5 Q24 5.5 30 9.5" stroke="${av.rim}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
        <circle cx="24" cy="18.2" r="1.5" fill="${av.secondary}"/>
      `;
    case 'goggles':
      return `
        <circle cx="20" cy="18" r="3.8" fill="${av.visor}" stroke="${av.secondary}" stroke-width="1.5"/>
        <circle cx="28" cy="18" r="3.8" fill="${av.visor}" stroke="${av.secondary}" stroke-width="1.5"/>
        <rect x="23" y="17.2" width="2" height="1.6" fill="${av.secondary}"/>
      `;
    case 'split':
      return `
        <rect x="16" y="15.5" width="7" height="5" rx="1.5" fill="${av.visor}"/>
        <rect x="25" y="15.5" width="7" height="5" rx="1.5" fill="${av.visor}" opacity="0.75"/>
        <line x1="24" y1="5" x2="24" y2="10" stroke="${av.rim}" stroke-width="2" stroke-linecap="round"/>
        <circle cx="24" cy="4.5" r="1.7" fill="${av.visor}"/>
      `;
    case 'rivets':
      return `
        <rect x="16" y="15.5" width="16" height="5.2" rx="2" fill="${av.visor}"/>
        <circle cx="19" cy="11.5" r="1.3" fill="${av.rim}"/>
        <circle cx="24" cy="10.8" r="1.3" fill="${av.rim}"/>
        <circle cx="29" cy="11.5" r="1.3" fill="${av.rim}"/>
      `;
    case 'cross':
      return `
        <rect x="16.5" y="16" width="15" height="4.8" rx="2.2" fill="${av.visor}"/>
        <path d="M24 9 V13 M22 11 H26" stroke="${av.visor}" stroke-width="1.9" stroke-linecap="round"/>
      `;
    case 'monocle':
      return `
        <rect x="16" y="16.2" width="8.5" height="4.2" rx="1.5" fill="${av.visor}" opacity="0.75"/>
        <circle cx="28.5" cy="17.8" r="4" fill="${av.visor}" stroke="${av.rim}" stroke-width="1.6"/>
        <circle cx="28.5" cy="17.8" r="1.5" fill="${av.secondary}"/>
      `;
    case 'slit':
      return `
        <rect x="15.5" y="16.5" width="17" height="3.6" rx="1.2" fill="${av.visor}"/>
        <line x1="24" y1="12" x2="24" y2="23" stroke="${av.secondary}" stroke-width="1.5"/>
      `;
    case 'twin':
      return `
        <path d="M16 9 L19 13 L15 14 Z" fill="${av.rim}"/>
        <path d="M32 9 L29 13 L33 14 Z" fill="${av.rim}"/>
        <polygon points="16.5,16.5 23,18 17,20" fill="${av.visor}"/>
        <polygon points="31.5,16.5 25,18 31,20" fill="${av.visor}"/>
      `;
    case 'triad':
    default:
      return `
        <circle cx="24" cy="16" r="2.8" fill="${av.visor}"/>
        <circle cx="19" cy="19.5" r="1.8" fill="${av.visor}" opacity="0.9"/>
        <circle cx="29" cy="19.5" r="1.8" fill="${av.visor}" opacity="0.9"/>
      `;
  }
}

function getSvgChestInsignia(av) {
  switch (av.motif) {
    case 'cross':
      return `<path d="M24 32 V38 M21 35 H27" stroke="${av.visor}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'chevron':
      return `<path d="M20 34 L24 37.5 L28 34" stroke="${av.visor}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    case 'waves':
      return `<circle cx="24" cy="35" r="2.5" fill="${av.visor}"/><circle cx="24" cy="35" r="4.8" stroke="${av.rim}" stroke-width="1" fill="none" opacity="0.7"/>`;
    default:
      return `<rect x="20.5" y="33" width="7" height="3.5" rx="1.6" fill="${av.visor}" opacity="0.9"/>`;
  }
}

export function renderAvatarSVG(id, size = 40) {
  const av = getAvatar(id);
  const s = Number(size) || 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 48 48" aria-label="${av.name} human operative avatar" role="img">
    <defs>
      <linearGradient id="bg-${av.id}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${av.secondary}"/>
        <stop offset="100%" stop-color="#0b0e12"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="44" height="44" rx="11" fill="url(#bg-${av.id})" stroke="${av.rim}" stroke-width="1.8"/>
    <!-- Left & Right Human Arms / Sleeves -->
    <path d="M11 43 L12.5 31 C13 28.5 15 27.5 17 27.5 L17 43 Z" fill="${av.secondary}" stroke="${av.primary}" stroke-width="1.4"/>
    <path d="M37 43 L35.5 31 C35 28.5 33 27.5 31 27.5 L31 43 Z" fill="${av.secondary}" stroke="${av.primary}" stroke-width="1.4"/>
    <!-- Human Torso & Shoulder Pauldrons -->
    <path d="M15 43 L16 28.5 C16.4 26.8 18.8 25.5 24 25.5 C29.2 25.5 31.6 26.8 32 28.5 L33 43 Z" fill="${av.primary}"/>
    <rect x="18.5" y="29" width="11" height="11" rx="2.5" fill="${av.secondary}" opacity="0.88"/>
    ${getSvgChestInsignia(av)}
    <!-- Human Neck -->
    <rect x="21.5" y="23" width="5" height="3.5" rx="1.2" fill="${av.skin}"/>
    <!-- Human Head & Tactical Helmet -->
    <circle cx="24" cy="17.5" r="8.8" fill="${av.skin}" stroke="${av.primary}" stroke-width="1.6"/>
    <path d="M14.8 16.5 C14.8 10.6 18.8 7.8 24 7.8 C29.2 7.8 33.2 10.6 33.2 16.5 L31.8 18.5 H16.2 Z" fill="${av.secondary}" stroke="${av.primary}" stroke-width="1.8"/>
    ${getSvgHeadMotif(av)}
  </svg>`;
}

export function drawAvatarToken(ctx, x, y, radius, avatarId, opts = {}) {
  const av = getAvatar(avatarId);
  const status = opts.status || 'alive';
  const facing = opts.facing || 'E';
  const isSelf = Boolean(opts.isSelf);
  const isLeader = Boolean(opts.isLeader);
  const hasShield = Boolean(opts.hasShield);
  const isGuarded = Boolean(opts.isGuarded);
  const isInvisible = Boolean(opts.isInvisible);
  const isFlashing = Boolean(opts.isFlashing);
  const isFrozen = Boolean(opts.isFrozen);
  const isInvuln = Boolean(opts.isInvuln);
  const hasVitals = status === 'alive' && (typeof opts.hp === 'number' || typeof opts.lives === 'number');
  const maxHp = Math.max(1, Number(opts.maxHp) || 3);
  const hp = Math.max(0, Math.min(maxHp, opts.hp != null ? Number(opts.hp) : maxHp));
  const lives = Math.max(0, opts.lives != null ? Number(opts.lives) : 1);
  const dwellRatio = Math.max(0, Math.min(1, Number(opts.dwellRatio) || 0));
  const walkPhase = Number(opts.walkPhase) || 0;
  const isMoving = Boolean(opts.isMoving);
  const label = opts.username || '';
  const emote = opts.emote || '';
  const now = performance.now();

  // Scale unit calibrated so a full humanoid figure fits cleanly inside a tile
  const s = Math.max(0.75, radius / 12.5);
  const sinkOffset = status === 'alive' && dwellRatio > 0.55 ? (dwellRatio - 0.55) * 9 * s : 0;
  const py = y + sinkOffset;

  ctx.save();

  // 1. Stay-still sinkhole maw emerging beneath human's boots
  if (status === 'alive' && dwellRatio > 0.3) {
    const mawY = y + 9.5 * s;
    const mawRx = (8 + dwellRatio * 7.5) * s;
    const mawRy = (3.4 + dwellRatio * 3.8) * s;

    ctx.save();
    const pitGrad = ctx.createRadialGradient(x, mawY, 1, x, mawY, mawRx);
    pitGrad.addColorStop(0, 'rgba(3, 4, 6, 0.96)');
    pitGrad.addColorStop(0.75, 'rgba(127, 29, 29, 0.78)');
    pitGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = pitGrad;
    ctx.beginPath();
    ctx.ellipse(x, mawY, mawRx, mawRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tightening warning gauge ring around feet
    ctx.strokeStyle = dwellRatio > 0.7 ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(
      x,
      mawY,
      mawRx * 0.92,
      mawRy * 0.92,
      0,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * dwellRatio
    );
    ctx.stroke();

    // Emerging subterranean fangs when danger is high
    if (dwellRatio > 0.64) {
      ctx.fillStyle = '#fca5a5';
      for (let i = -2; i <= 2; i += 1) {
        const fx = x + i * 3.1 * s;
        ctx.beginPath();
        ctx.moveTo(fx - 1.3 * s, mawY + 1.5 * s);
        ctx.lineTo(fx, mawY - (2.4 + (dwellRatio - 0.64) * 8) * s);
        ctx.lineTo(fx + 1.3 * s, mawY + 1.5 * s);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 2. Escaped & Self floor indicators + Revive Pulse + Freeze Aura
  if (status === 'escaped') {
    ctx.beginPath();
    ctx.ellipse(x, y + 9 * s, 11 * s, 4.8 * s, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  } else if (isSelf && status === 'alive') {
    ctx.beginPath();
    ctx.ellipse(x, y + 9.5 * s, 9.5 * s, 4 * s, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isInvisible ? 'rgba(56, 189, 248, 0.5)' : 'rgba(255, 255, 255, 0.62)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  if (status === 'alive' && isInvuln) {
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.016);
    ctx.save();
    ctx.strokeStyle = `rgba(52, 211, 153, ${0.4 + pulse * 0.45})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, py - 2 * s, (12.8 + pulse * 2.4) * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Flash Dash speed streaks behind character
  if (status === 'alive' && isFlashing) {
    const vecMap = { E: [-1, 0], W: [1, 0], N: [0, 1], S: [0, -1] };
    const [bx, by] = vecMap[facing] || [-1, 0];
    ctx.save();
    for (let i = -1; i <= 1; i += 1) {
      const offX = by !== 0 ? i * 4.5 * s : 0;
      const offY = bx !== 0 ? i * 4.5 * s : 0;
      const len = (10 + ((now * 0.06 + i * 3) % 7)) * s;
      ctx.strokeStyle = i === 0 ? 'rgba(34, 211, 238, 0.85)' : 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + offX, py - 2 * s + offY);
      ctx.lineTo(x + offX + bx * len, py - 2 * s + offY + by * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Directional headlamp beam cone (suppressed while cloaked)
  if (status === 'alive' && !isInvisible) {
    const angleMap = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 };
    const ang = angleMap[facing] ?? 0;
    ctx.save();
    ctx.translate(x, y - 5 * s + sinkOffset);
    ctx.rotate(ang);
    const beam = ctx.createRadialGradient(2 * s, 0, 1, 14 * s, 0, radius * 2.5);
    beam.addColorStop(0, 'rgba(254, 243, 199, 0.25)');
    beam.addColorStop(1, 'rgba(254, 243, 199, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius * 2.5, -0.44, 0.44);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  let bodyAlpha = 1;
  if (status === 'ghost') {
    bodyAlpha = 0.56;
  } else if (status === 'alive' && isInvisible) {
    bodyAlpha = 0.32;
  } else if (status === 'alive' && isInvuln) {
    bodyAlpha = 0.65 + 0.32 * Math.abs(Math.sin(now * 0.018));
  }
  ctx.globalAlpha = bodyAlpha;

  const stride = isMoving && status === 'alive' ? Math.sin(walkPhase) * 3.1 * s : 0;
  const dirX = facing === 'E' ? 1 : facing === 'W' ? -1 : 0;

  // 4. Articulated Humanoid Legs & Boots (or spectral tail for Ghosts)
  if (status === 'ghost') {
    const wave = Math.sin(now * 0.008 + x) * 2.2 * s;
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x - 4.8 * s, py + 2.5 * s);
    ctx.quadraticCurveTo(x - 6 * s + wave, py + 8 * s, x + wave, py + 11.5 * s);
    ctx.quadraticCurveTo(x + 6 * s + wave, py + 8 * s, x + 4.8 * s, py + 2.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Left leg
    ctx.strokeStyle = av.secondary;
    ctx.lineWidth = 3.1 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 2.6 * s, py + 2.5 * s);
    ctx.lineTo(x - 2.9 * s + stride * 0.45, py + 8.6 * s - Math.max(0, stride) * 0.35);
    ctx.stroke();
    // Right leg
    ctx.beginPath();
    ctx.moveTo(x + 2.6 * s, py + 2.5 * s);
    ctx.lineTo(x + 2.9 * s - stride * 0.45, py + 8.6 * s - Math.max(0, -stride) * 0.35);
    ctx.stroke();

    // Boots
    ctx.fillStyle = isFlashing ? '#22d3ee' : '#0f172a';
    ctx.beginPath();
    ctx.ellipse(x - 3 * s + stride * 0.45, py + 9.4 * s, 2.3 * s, 1.3 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 3 * s - stride * 0.45, py + 9.4 * s, 2.3 * s, 1.3 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Swinging Human Arms
  const armSwing = isMoving && status === 'alive' ? Math.sin(walkPhase) * 2.4 * s : 0;
  ctx.strokeStyle = status === 'ghost' ? '#94a3b8' : av.primary;
  ctx.lineWidth = 2.6 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 4.8 * s, py - 3.6 * s);
  ctx.lineTo(x - 6.8 * s, py + 1.8 * s - armSwing);
  ctx.moveTo(x + 4.8 * s, py - 3.6 * s);
  ctx.lineTo(x + 6.8 * s, py + 1.8 * s + armSwing);
  ctx.stroke();

  // Gloves / handheld light tip
  ctx.fillStyle = status === 'ghost' ? '#cbd5e1' : av.skin;
  ctx.beginPath();
  ctx.arc(x - 6.8 * s, py + 2 * s - armSwing, 1.45 * s, 0, Math.PI * 2);
  ctx.arc(x + 6.8 * s, py + 2 * s + armSwing, 1.45 * s, 0, Math.PI * 2);
  ctx.fill();

  if (status === 'alive') {
    const handX = dirX < 0 ? x - 6.8 * s : x + 6.8 * s;
    const handY = dirX < 0 ? py + 2 * s - armSwing : py + 2 * s + armSwing;
    ctx.fillStyle = av.visor;
    ctx.beginPath();
    ctx.arc(handX, handY, 1.3 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Armored Human Torso & Chest Rig
  ctx.fillStyle = status === 'ghost' ? '#475569' : av.primary;
  ctx.strokeStyle = status === 'ghost' ? '#cbd5e1' : av.secondary;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x - 4.8 * s, py - 4.8 * s, 9.6 * s, 8.2 * s, 2.5 * s);
  ctx.fill();
  ctx.stroke();

  // Chest armor plate / insignia
  ctx.fillStyle = status === 'ghost' ? '#1e293b' : av.secondary;
  ctx.beginPath();
  ctx.roundRect(x - 3 * s, py - 3.4 * s, 6 * s, 5.2 * s, 1.4 * s);
  ctx.fill();
  ctx.fillStyle = status === 'ghost' ? '#e2e8f0' : av.visor;
  if (av.motif === 'cross') {
    ctx.fillRect(x - 0.6 * s, py - 2.6 * s, 1.2 * s, 3.6 * s);
    ctx.fillRect(x - 1.8 * s, py - 1.4 * s, 3.6 * s, 1.2 * s);
  } else {
    ctx.fillRect(x - 1.8 * s, py - 1.5 * s, 3.6 * s, 1.5 * s);
  }

  // 7. Human Head, Helmet & Facing-Directional Visor
  const headY = py - 8.8 * s;
  ctx.fillStyle = status === 'ghost' ? '#64748b' : av.skin;
  ctx.beginPath();
  ctx.arc(x, headY + 0.5 * s, 4.4 * s, 0, Math.PI * 2);
  ctx.fill();

  // Helmet / Hood shell
  ctx.fillStyle = status === 'ghost' ? '#334155' : av.secondary;
  ctx.strokeStyle = status === 'ghost' ? '#cbd5e1' : av.primary;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.arc(x, headY - 0.2 * s, 4.7 * s, Math.PI * 0.95, Math.PI * 2.05);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Lynx hood ears / Cipher antenna / Warden crest
  if (av.motif === 'twin') {
    ctx.fillStyle = status === 'ghost' ? '#94a3b8' : av.primary;
    ctx.beginPath();
    ctx.moveTo(x - 4.2 * s, headY - 2.6 * s);
    ctx.lineTo(x - 2.5 * s, headY - 6.2 * s);
    ctx.lineTo(x - 1 * s, headY - 3.8 * s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 4.2 * s, headY - 2.6 * s);
    ctx.lineTo(x + 2.5 * s, headY - 6.2 * s);
    ctx.lineTo(x + 1 * s, headY - 3.8 * s);
    ctx.closePath();
    ctx.fill();
  } else if (av.motif === 'split' || av.motif === 'waves') {
    ctx.strokeStyle = av.rim;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 2.2 * s, headY - 4.3 * s);
    ctx.lineTo(x + 2.8 * s, headY - 7.3 * s);
    ctx.stroke();
    ctx.fillStyle = av.visor;
    ctx.beginPath();
    ctx.arc(x + 2.8 * s, headY - 7.6 * s, 1 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Visor / Eyes (hidden slightly when facing North away from camera)
  const visorColor = status === 'ghost' ? '#e2e8f0' : av.visor;
  if (facing !== 'N') {
    const vx = x + dirX * 1.4 * s;
    const vy = headY + (facing === 'S' ? 0.6 * s : 0.1 * s);
    ctx.fillStyle = visorColor;
    if (av.motif === 'goggles') {
      ctx.beginPath();
      ctx.arc(vx - 1.5 * s, vy, 1.4 * s, 0, Math.PI * 2);
      ctx.arc(vx + 1.5 * s, vy, 1.4 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (av.motif === 'triad') {
      ctx.beginPath();
      ctx.arc(vx, vy - 0.8 * s, 1.1 * s, 0, Math.PI * 2);
      ctx.arc(vx - 1.5 * s, vy + 0.6 * s, 0.85 * s, 0, Math.PI * 2);
      ctx.arc(vx + 1.5 * s, vy + 0.6 * s, 0.85 * s, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.roundRect(vx - 2.8 * s, vy - 1.1 * s, 5.6 * s, 2.1 * s, 0.9 * s);
      ctx.fill();
    }
  } else {
    // Rear helmet battery indicator when facing North
    ctx.fillStyle = av.rim;
    ctx.fillRect(x - 1.6 * s, headY - 1.4 * s, 3.2 * s, 1.3 * s);
  }

  // Cloak shimmer outline for self when invisible
  if (status === 'alive' && isInvisible) {
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.25 * Math.sin(now * 0.01);
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([2.5, 2.5]);
    ctx.lineDashOffset = -(now * 0.025);
    ctx.beginPath();
    ctx.ellipse(x, py - 2 * s, 9.2 * s, 12.2 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Cryo Freeze frost crystal ring
  if (status === 'alive' && isFrozen) {
    ctx.save();
    ctx.globalAlpha = 0.88;
    ctx.strokeStyle = '#7dd3fc';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, py - 1 * s, 11.4 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (let i = 0; i < 6; i += 1) {
      const ang = (Math.PI / 3) * i + now * 0.0012;
      const fx = x + Math.cos(ang) * 11.4 * s;
      const fy = py - 1 * s + Math.sin(ang) * 11.4 * s;
      ctx.beginPath();
      ctx.arc(fx, fy, 1.6 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#e0f2fe';
      ctx.fill();
    }
    ctx.restore();
  }

  // 8a. Aegis Shield Barrier Ring (legacy single-hit shield)
  if (hasShield && status === 'alive' && !isGuarded) {
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.lineDashOffset = -(now * 0.03);
    ctx.beginPath();
    ctx.arc(x, py - 2 * s, 12.2 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 8b. Aegis Guard Power-Up: rotating golden-cyan full immunity dome
  if (isGuarded && status === 'alive') {
    ctx.save();
    ctx.globalAlpha = 0.92;
    const domeR = 13.6 * s;
    const domeY = py - 2.2 * s;
    const domeGrad = ctx.createRadialGradient(x, domeY, 2 * s, x, domeY, domeR);
    domeGrad.addColorStop(0, 'rgba(34, 211, 238, 0.04)');
    domeGrad.addColorStop(0.7, 'rgba(251, 191, 36, 0.14)');
    domeGrad.addColorStop(1, 'rgba(34, 211, 238, 0.28)');
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.arc(x, domeY, domeR, 0, Math.PI * 2);
    ctx.fill();

    const rot = now * 0.0045;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.1;
    for (let i = 0; i < 3; i += 1) {
      const a0 = rot + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(x, domeY, domeR, a0, a0 + 1.25);
      ctx.stroke();
    }
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.7;
    for (let i = 0; i < 3; i += 1) {
      const a0 = -rot * 1.3 + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(x, domeY, domeR - 2.2 * s, a0, a0 + 1.05);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 8c. Micro 3-segment HP bar & Lives pips above helmet
  if (hasVitals) {
    ctx.save();
    ctx.globalAlpha = isInvisible ? 0.68 : 0.96;
    const barW = 19 * s;
    const barH = 3.2 * s;
    const barX = x - barW / 2;
    const barY = headY - 9.6 * s;
    const gap = 1.3 * s;
    const segW = (barW - gap * (maxHp - 1)) / maxHp;

    ctx.fillStyle = 'rgba(11, 14, 18, 0.85)';
    ctx.beginPath();
    ctx.roundRect(barX - 1.5, barY - 1.5, barW + 3, barH + 3, 2);
    ctx.fill();

    const hpColor = hp >= maxHp ? '#10b981' : hp >= 2 ? '#f59e0b' : '#ef4444';
    for (let i = 0; i < maxHp; i += 1) {
      ctx.fillStyle = i < hp ? hpColor : '#1f2937';
      ctx.fillRect(barX + i * (segW + gap), barY, segW, barH);
    }

    // Lives pips right above HP bar
    if (lives > 0) {
      const shownLives = Math.min(lives, 5);
      const pipGap = 4.6 * s;
      const startX = x - ((shownLives - 1) * pipGap) / 2;
      const pipY = barY - 3.6 * s;
      for (let i = 0; i < shownLives; i += 1) {
        ctx.fillStyle = '#fb7185';
        ctx.strokeStyle = '#881337';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(startX + i * pipGap, pipY, 1.8 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 9. Leader Crown icon above helmet
  if (isLeader) {
    const cy = headY - (hasVitals ? 18.5 : 8.5) * s;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x - 5.5, cy + 3.2);
    ctx.lineTo(x - 6.5, cy - 2.8);
    ctx.lineTo(x - 2.5, cy + 0.3);
    ctx.lineTo(x, cy - 4.5);
    ctx.lineTo(x + 2.5, cy + 0.3);
    ctx.lineTo(x + 6.5, cy - 2.8);
    ctx.lineTo(x + 5.5, cy + 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 10. Floating reaction emote bubble
  if (emote) {
    const by = headY - ((isLeader ? 18 : 11) + (hasVitals ? 8 : 0)) * s;
    ctx.globalAlpha = 0.96;
    ctx.font = '600 12px system-ui, sans-serif';
    const textW = Math.max(22, ctx.measureText(emote).width + 12);
    ctx.fillStyle = '#11161d';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x - textW / 2, by - 11, textW, 20, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emote, x, by - 1);
  }

  // 11. Username plate below boots
  if (label) {
    ctx.globalAlpha = status === 'ghost' ? 0.7 : 0.96;
    ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
    const textW = ctx.measureText(label).width;
    const plateY = y + 15.5 * s;
    ctx.fillStyle = 'rgba(11, 14, 18, 0.88)';
    ctx.beginPath();
    ctx.roundRect(x - textW / 2 - 5, plateY - 7, textW + 10, 14, 4);
    ctx.fill();
    ctx.fillStyle = isSelf ? '#fef3c7' : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, plateY);
  }

  ctx.restore();
}
