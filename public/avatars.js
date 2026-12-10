/**
 * Echoes Beneath — 100% Offline-Ready Subterranean Operative Avatar Library
 * Zero external image URLs. Renders crisp inline SVGs and Canvas tokens.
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
    motif: 'triad',
  },
];

const AVATAR_MAP = new Map(AVATARS.map((a) => [a.id, a]));

export function getAvatar(id) {
  return AVATAR_MAP.get(id) || AVATARS[0];
}

function getSvgMotifMarkup(av) {
  switch (av.motif) {
    case 'chevron':
      return `
        <path d="M13 21 L24 16 L35 21 L35 26 L24 22 L13 26 Z" fill="${av.visor}" opacity="0.95"/>
        <path d="M18 11 L24 7 L30 11" stroke="${av.rim}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      `;
    case 'waves':
      return `
        <rect x="12" y="18" width="24" height="8" rx="4" fill="${av.visor}"/>
        <path d="M15 12 Q24 7 33 12" stroke="${av.rim}" stroke-width="2" fill="none" stroke-linecap="round"/>
        <circle cx="24" cy="22" r="2.2" fill="${av.secondary}"/>
      `;
    case 'goggles':
      return `
        <circle cx="18.5" cy="21" r="5" fill="${av.visor}" stroke="${av.secondary}" stroke-width="1.8"/>
        <circle cx="29.5" cy="21" r="5" fill="${av.visor}" stroke="${av.secondary}" stroke-width="1.8"/>
        <rect x="22.5" y="20" width="3" height="2" fill="${av.secondary}"/>
      `;
    case 'split':
      return `
        <rect x="12" y="18" width="10" height="7" rx="2" fill="${av.visor}"/>
        <rect x="25" y="18" width="11" height="7" rx="2" fill="${av.visor}" opacity="0.72"/>
        <line x1="24" y1="9" x2="24" y2="15" stroke="${av.rim}" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="24" cy="8.5" r="2" fill="${av.visor}"/>
      `;
    case 'rivets':
      return `
        <path d="M12 19 H36 V26 H12 Z" rx="3" fill="${av.visor}"/>
        <circle cx="16" cy="14" r="1.6" fill="${av.visor}"/>
        <circle cx="24" cy="13" r="1.6" fill="${av.visor}"/>
        <circle cx="32" cy="14" r="1.6" fill="${av.visor}"/>
        <line x1="15" y1="22.5" x2="33" y2="22.5" stroke="${av.secondary}" stroke-width="1.6"/>
      `;
    case 'cross':
      return `
        <rect x="13" y="18" width="22" height="7" rx="3.5" fill="${av.visor}"/>
        <path d="M24 9 V15 M21 12 H27" stroke="${av.visor}" stroke-width="2.4" stroke-linecap="round"/>
      `;
    case 'monocle':
      return `
        <rect x="13" y="19" width="14" height="6" rx="2" fill="${av.visor}" opacity="0.82"/>
        <circle cx="31" cy="21" r="5.5" fill="${av.visor}" stroke="${av.rim}" stroke-width="2"/>
        <circle cx="31" cy="21" r="2" fill="${av.secondary}"/>
      `;
    case 'slit':
      return `
        <rect x="11" y="20" width="26" height="4.5" rx="1.5" fill="${av.visor}"/>
        <path d="M16 14 L24 11 L32 14" stroke="${av.rim}" stroke-width="2" fill="none"/>
        <line x1="24" y1="15" x2="24" y2="29" stroke="${av.secondary}" stroke-width="1.8"/>
      `;
    case 'twin':
      return `
        <path d="M13 11 L17 16 L12 17 Z" fill="${av.rim}"/>
        <path d="M35 11 L31 16 L36 17 Z" fill="${av.rim}"/>
        <polygon points="13,20 22,22 14,25" fill="${av.visor}"/>
        <polygon points="35,20 26,22 34,25" fill="${av.visor}"/>
      `;
    case 'triad':
    default:
      return `
        <circle cx="24" cy="19" r="4" fill="${av.visor}"/>
        <circle cx="16.5" cy="24" r="2.6" fill="${av.visor}" opacity="0.9"/>
        <circle cx="31.5" cy="24" r="2.6" fill="${av.visor}" opacity="0.9"/>
      `;
  }
}

export function renderAvatarSVG(id, size = 40) {
  const av = getAvatar(id);
  const s = Number(size) || 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 48 48" aria-label="${av.name} avatar" role="img">
    <defs>
      <linearGradient id="bg-${av.id}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${av.secondary}"/>
        <stop offset="100%" stop-color="#0b0e12"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="44" height="44" rx="12" fill="url(#bg-${av.id})" stroke="${av.rim}" stroke-width="2"/>
    <path d="M10 41 C11 33 17 30 24 30 C31 30 37 33 38 41 Z" fill="${av.primary}" opacity="0.92"/>
    <circle cx="24" cy="21" r="12" fill="${av.secondary}" stroke="${av.primary}" stroke-width="2.4"/>
    ${getSvgMotifMarkup(av)}
    <rect x="19" y="33" width="10" height="4" rx="2" fill="${av.visor}" opacity="0.85"/>
  </svg>`;
}

export function drawAvatarToken(ctx, x, y, radius, avatarId, opts = {}) {
  const av = getAvatar(avatarId);
  const status = opts.status || 'alive';
  const facing = opts.facing || 'E';
  const isSelf = Boolean(opts.isSelf);
  const isLeader = Boolean(opts.isLeader);
  const label = opts.username || '';
  const emote = opts.emote || '';

  ctx.save();

  if (status === 'ghost') {
    ctx.globalAlpha = 0.45;
  }

  // Escaped halo
  if (status === 'escaped') {
    ctx.beginPath();
    ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Self highlight ring
  if (isSelf && status !== 'ghost') {
    ctx.beginPath();
    ctx.arc(x, y, radius + 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Directional headlamp beam cone
  if (status !== 'ghost') {
    const angleMap = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 };
    const ang = angleMap[facing] ?? 0;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const beam = ctx.createRadialGradient(radius * 0.4, 0, 2, radius * 1.1, 0, radius * 2.4);
    beam.addColorStop(0, 'rgba(254, 243, 199, 0.28)');
    beam.addColorStop(1, 'rgba(254, 243, 199, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius * 2.4, -0.45, 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Main helmet body
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = status === 'ghost' ? '#1f2937' : av.secondary;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = status === 'ghost' ? '#94a3b8' : av.primary;
  ctx.stroke();

  // Inner ring accent
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.72, 0, Math.PI * 2);
  ctx.fillStyle = status === 'ghost' ? 'rgba(148, 163, 184, 0.2)' : av.primary;
  ctx.globalAlpha = status === 'ghost' ? 0.35 : 0.25;
  ctx.fill();
  ctx.globalAlpha = status === 'ghost' ? 0.48 : 1;

  // Motif / Visor detail on Canvas
  const visorColor = status === 'ghost' ? '#cbd5e1' : av.visor;
  ctx.fillStyle = visorColor;
  ctx.strokeStyle = visorColor;

  if (av.motif === 'goggles') {
    ctx.beginPath();
    ctx.arc(x - radius * 0.28, y - radius * 0.05, radius * 0.24, 0, Math.PI * 2);
    ctx.arc(x + radius * 0.28, y - radius * 0.05, radius * 0.24, 0, Math.PI * 2);
    ctx.fill();
  } else if (av.motif === 'twin') {
    ctx.beginPath();
    ctx.moveTo(x - radius * 0.55, y - radius * 0.25);
    ctx.lineTo(x - radius * 0.1, y - radius * 0.05);
    ctx.lineTo(x - radius * 0.48, y + radius * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + radius * 0.55, y - radius * 0.25);
    ctx.lineTo(x + radius * 0.1, y - radius * 0.05);
    ctx.lineTo(x + radius * 0.48, y + radius * 0.14);
    ctx.closePath();
    ctx.fill();
  } else if (av.motif === 'triad') {
    ctx.beginPath();
    ctx.arc(x, y - radius * 0.22, radius * 0.2, 0, Math.PI * 2);
    ctx.arc(x - radius * 0.3, y + radius * 0.16, radius * 0.15, 0, Math.PI * 2);
    ctx.arc(x + radius * 0.3, y + radius * 0.16, radius * 0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (av.motif === 'monocle') {
    ctx.fillRect(x - radius * 0.52, y - radius * 0.18, radius * 0.5, radius * 0.28);
    ctx.beginPath();
    ctx.arc(x + radius * 0.26, y - radius * 0.04, radius * 0.24, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const w = radius * 1.1;
    const h = av.motif === 'slit' ? radius * 0.26 : radius * 0.36;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 3);
    ctx.fill();
  }

  // Leader Crown icon above token
  if (isLeader) {
    const cy = y - radius - 8;
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - 7, cy + 4);
    ctx.lineTo(x - 8, cy - 3);
    ctx.lineTo(x - 3, cy + 0.5);
    ctx.lineTo(x, cy - 5);
    ctx.lineTo(x + 3, cy + 0.5);
    ctx.lineTo(x + 8, cy - 3);
    ctx.lineTo(x + 7, cy + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Floating reaction emote bubble
  if (emote) {
    const by = y - radius - (isLeader ? 24 : 16);
    ctx.globalAlpha = 0.96;
    ctx.font = '600 12px system-ui, sans-serif';
    const textW = Math.max(22, ctx.measureText(emote).width + 12);
    ctx.fillStyle = '#11161d';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x - textW / 2, by - 12, textW, 20, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emote, x, by - 2);
  }

  // Username plate below token
  if (label) {
    ctx.globalAlpha = status === 'ghost' ? 0.65 : 0.95;
    ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
    const textW = ctx.measureText(label).width;
    const py = y + radius + 10;
    ctx.fillStyle = 'rgba(11, 14, 18, 0.85)';
    ctx.beginPath();
    ctx.roundRect(x - textW / 2 - 5, py - 7, textW + 10, 14, 4);
    ctx.fill();
    ctx.fillStyle = isSelf ? '#fef3c7' : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, py);
  }

  ctx.restore();
}
