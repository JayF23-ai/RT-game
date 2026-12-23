// 2.5D Gather.town-style Shared Study & Game Lobby rendered with HTML5 Canvas
// Features:
// 1. Offscreen cached tile patterns (warm horizontal wood planks, pastel/cream lobby tiles, woven zone rugs)
// 2. 2.5D architectural walls, thick-edged wood tables, laptops/books/coffee mugs, cushioned sofas,
//    multi-layered potted plants, colorful bookshelves, and Speed Quiz whiteboard/display screen
// 3. Cute animated 2D Chibi characters (hairstyles, player-colored shirts, directional eyes, leg/arm walk cycle)
// 4. True Y-sorting across all characters and 2.5D furniture/plants
// 5. Game-style floating UI (glowing status-dot nameplates, active ring highlight & bouncing guide arrow)
// Preserves 100% of Firebase RTDB sync, Solo matchmaking, Quick Chat bubbles, and Leaderboard hooks.

import {
  AVATAR_OUTFITS,
  normalizeOutfit,
  drawEquippedCharacter,
  renderEquippedPreview,
} from './utils/character-renderer.js?v=20261235';

export { AVATAR_OUTFITS, normalizeOutfit };

const WORLD_WIDTH = 1520;
const WORLD_HEIGHT = 820;
const MIN_WALK_X = 56;
const MAX_WALK_X = WORLD_WIDTH - 56;
const MIN_WALK_Y = 98; // Keeps character feet below the 2.5D top wall baseboard
const MAX_WALK_Y = WORLD_HEIGHT - 52;

const SYNC_INTERVAL_MS = 175;
const CHAT_BUBBLE_MS = 4000;

const GAME_ZONES = new Set(['word-chain', 'speed-quiz', 'word-scramble']);

const STATUS_COLORS = {
  online: '#22C55E',  // Green: Available in lobby
  waiting: '#FACC15', // Yellow: Waiting for opponent in game zone
  playing: '#EF4444', // Red: Currently in a match
};

const HAIR_PALETTES = [
  { main: '#3B2820', dark: '#241712', light: '#593E32' }, // Espresso
  { main: '#6E3F24', dark: '#4B2915', light: '#8F5534' }, // Chestnut
  { main: '#1F2937', dark: '#0F172A', light: '#374151' }, // Midnight
  { main: '#9A5B25', dark: '#703F16', light: '#B87336' }, // Honey Auburn
  { main: '#4A3228', dark: '#2E1E17', light: '#69493B' }, // Warm Cocoa
  { main: '#7C2D12', dark: '#541C09', light: '#9A3B1B' }, // Copper
];

const ICON_TO_HAIRSTYLE = {
  '🦊': 0, // Spiky parted fringe
  '🐼': 1, // Rounded bob with bangs
  '🐱': 2, // Twin puffs + soft bangs
  '🐶': 3, // Fluffy side-swept hair
  '🦉': 4, // Neat scholarly part
  '🐸': 5, // Cozy beret/cap + bangs
  '🚀': 0, // Spiky adventurer
  '⭐': 2, // Twin star puffs
};

export const LOBBY_ZONES = [
  {
    id: 'word-chain',
    title: 'Word Chain Table',
    shortTitle: 'Word Chain',
    subtitle: 'Word Chain',
    desc: 'Step in with a friend for Solo Duel or Play vs Bot',
    icon: '🔤',
    buttonText: 'Play vs Bot',
    status: 'active',
    x: 245,
    y: 205,
    ringX: 245,
    ringY: 304,
    ringR: 53,
    accent: '#2F855A',
    // Compact collision recessed from top edge so players can walk behind tabletop naturally
    obstacle: { x: 164, y: 184, w: 162, h: 54 },
  },
  {
    id: 'speed-quiz',
    title: 'Speed Quiz Stage',
    shortTitle: 'Speed Quiz',
    subtitle: 'Coming Soon',
    desc: 'Rapid vocabulary trivia · Coming soon',
    icon: '⚡',
    buttonText: 'Speed Quiz (Coming Soon)',
    status: 'soon',
    x: 875,
    y: 205,
    ringX: 875,
    ringY: 306,
    ringR: 50,
    accent: '#D97706',
    obstacle: { x: 788, y: 184, w: 174, h: 62 },
  },
  {
    id: 'word-scramble',
    title: 'Word Scramble Corner',
    shortTitle: 'Word Scramble',
    subtitle: 'Word Scramble',
    desc: 'Step in with a friend for Solo Scramble (5 rounds) or Play vs Bot',
    icon: '🧩',
    buttonText: 'Play vs Bot',
    status: 'active',
    x: 245,
    y: 575,
    ringX: 245,
    ringY: 478,
    ringR: 50,
    accent: '#7C3AED',
    obstacle: { x: 170, y: 552, w: 150, h: 52 },
  },
  {
    id: 'leaderboard',
    title: 'Overall Leaderboard',
    shortTitle: 'Leaderboard',
    subtitle: 'Hall of Fame',
    desc: 'View real-time scores across all players',
    icon: '🏆',
    buttonText: 'View Leaderboard',
    status: 'active',
    x: 560,
    y: 350,
    ringX: 560,
    ringY: 446,
    ringR: 54,
    accent: '#EA6A47',
    obstacle: { x: 506, y: 326, w: 108, h: 52 },
  },
  {
    id: 'quest-dungeon',
    title: 'Dungeon Tower (Solo PvE)',
    shortTitle: 'Dungeon Tower',
    subtitle: 'Climb Floors · Gacha Chests',
    desc: 'Enter the Tower Floor Selector · Clear Bosses & hunt gear',
    icon: '🏰',
    buttonText: 'Enter Dungeon Tower',
    status: 'active',
    x: 1316,
    y: 318,
    ringX: 1316,
    ringY: 468,
    ringR: 52,
    accent: '#B91C1C',
    obstacle: { x: 1230, y: 214, w: 172, h: 174 },
  },
  {
    id: 'lexicon-library',
    title: 'Lexicon Library',
    shortTitle: 'Lexicon Library',
    subtitle: 'Vocabulary & Idioms',
    desc: 'Browse unlocked Vocabulary & Idioms, mastery progress, and meanings',
    icon: '📖',
    buttonText: 'Open Lexicon Book',
    status: 'active',
    x: 1192,
    y: 622,
    ringX: 1192,
    ringY: 718,
    ringR: 40,
    accent: '#6D28D9',
    obstacle: { x: 1138, y: 604, w: 108, h: 66 },
    hitBox: { x: 1126, y: 540, w: 132, h: 140 },
  },
];

// Wide walkable waypoints outside interaction rings for ambient NPCs
const BOT_WAYPOINTS = [
  { x: 432, y: 215 },
  { x: 690, y: 225 },
  { x: 742, y: 425 },
  { x: 685, y: 565 },
  { x: 438, y: 580 },
  { x: 396, y: 392 },
  { x: 842, y: 562 },
  { x: 560, y: 280 },
  { x: 1020, y: 398 },
];

const BOT_PHRASES = [
  'Word Chain 1v1?',
  'Hello everyone!',
  'Cozy sofa lounge ✨',
  'Dungeon Tower is to the right! 🏰',
];

export const SIMULATED_BOTS_META = [
  { id: 'npc-mia', name: 'Bot Mia', color: '#E05A47', icon: '🐱', x: 428, y: 235 },
  { id: 'npc-kien', name: 'Bot Kai', color: '#0D9488', icon: '🐸', x: 735, y: 420 },
];

// Multi-layered potted plant positions (all Y-sorted & walk-around decorative)
const POTTED_PLANTS = [
  { x: 76, y: 122, scale: 1.08 },
  { x: 1068, y: 122, scale: 1.04 },
  { x: 76, y: WORLD_HEIGHT - 68, scale: 1.08 },
  { x: 1068, y: WORLD_HEIGHT - 68, scale: 1.04 },
  { x: 400, y: 132, scale: 0.92 },
  { x: 720, y: 132, scale: 0.92 },
  { x: 468, y: 358, scale: 0.86 },
  { x: 652, y: 358, scale: 0.86 },
  { x: 746, y: 668, scale: 0.94 },
  { x: 1076, y: 308, scale: 0.96 },
  { x: 1076, y: 488, scale: 0.96 },
];

export function computePlayerStatus({ zone = '', inMatch = null } = {}) {
  if (inMatch) return 'playing';
  if (GAME_ZONES.has(zone)) return 'waiting';
  return 'online';
}

function hashString(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function shadeHex(hex, amount) {
  const clean = String(hex || '#2F855A').replace('#', '');
  const num = parseInt(clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean, 16) || 0x2f855a;
  const r = Math.max(0, Math.min(255, ((num >> 16) & 0xff) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0xff) + amount));
  return `rgb(${r}, ${g}, ${b})`;
}

export class Lobby2D {
  constructor(canvas, { onZoneChange, onZoneActivate, onPlayerSync }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onZoneChange = onZoneChange;
    this.onZoneActivate = onZoneActivate;
    this.onPlayerSync = onPlayerSync;

    this.running = false;
    this.rafId = null;
    this.lastTimestamp = 0;
    this.elapsed = 0;

    this.viewWidth = 800;
    this.viewHeight = 600;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.camera = { x: 0, y: 0, zoom: 1 };

    // Cached offscreen tile patterns
    this.patterns = null;

    const spawnOffsetX = Math.round((Math.random() - 0.5) * 80);
    const spawnOffsetY = Math.round((Math.random() - 0.5) * 30);

    this.player = {
      name: 'Player',
      color: '#2F855A',
      icon: '🦊',
      x: 560 + spawnOffsetX,
      y: 575 + spawnOffsetY,
      radius: 20,
      speed: 240,
      moving: false,
      dirKey: 'idle',
      facingX: 0,
      facingY: 1,
      walkPhase: 0,
      idleSeed: 0.4,
      target: null,
      status: 'online',
      inMatch: null,
      equipped: {},
      chatText: '',
      chatExpireAt: 0,
    };

    this.syncState = {
      lastX: Math.round(this.player.x),
      lastY: Math.round(this.player.y),
      lastZone: '',
      lastDirKey: 'idle',
      wasMoving: false,
      lastSentAt: 0,
    };

    this.remotePlayers = new Map();

    this.keys = new Set();
    this.ripples = [];
    this.activeZoneId = null;

    this.bots = SIMULATED_BOTS_META.map((meta, idx) => ({
      ...meta,
      isBot: true,
      status: 'online',
      radius: 19,
      speed: 74 + idx * 10,
      target: this.pickWaypoint(meta.x, meta.y),
      pauseTimer: 1.5 + idx * 1.1,
      walkPhase: idx * 1.5,
      idleSeed: 1.7 + idx * 2.1,
      facingX: 0,
      facingY: 1,
      moving: false,
      chatText: '',
      chatExpireAt: 0,
      nextBubbleIn: 6 + idx * 4.5,
    }));

    this.handleResize = this.handleResize.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.handlePointerDown = this.handlePointerDown.bind(this);
    this.loop = this.loop.bind(this);
  }

  // ==========================================================================
  // OFFSCREEN TILE PATTERNS (WOOD FLOOR, PASTEL TILES, WOVEN RUGS, GARDEN)
  // ==========================================================================

  ensurePatterns() {
    if (this.patterns) return;
    const ctx = this.ctx;

    // 1. Warm horizontal wood plank floor pattern (128x64)
    const woodCanvas = document.createElement('canvas');
    woodCanvas.width = 128;
    woodCanvas.height = 64;
    const wctx = woodCanvas.getContext('2d');

    const plankColors = ['#ead7bc', '#e4ceaf', '#eddcc3', '#e6d2b5'];
    for (let row = 0; row < 2; row++) {
      const py = row * 32;
      wctx.fillStyle = plankColors[row];
      wctx.fillRect(0, py, 128, 32);

      const jointX = row === 0 ? 68 : 124;
      wctx.fillStyle = plankColors[row + 2];
      wctx.fillRect(jointX, py, 128 - jointX, 32);
      if (row === 1) {
        wctx.fillRect(0, py, 24, 32);
      }

      // Top plank highlight bevel
      wctx.fillStyle = 'rgba(255, 250, 240, 0.42)';
      wctx.fillRect(0, py + 1, 128, 1.5);

      // Subtle horizontal wood grain fibers
      wctx.strokeStyle = 'rgba(176, 140, 98, 0.17)';
      wctx.lineWidth = 1;
      wctx.beginPath();
      wctx.moveTo(0, py + 9);
      wctx.bezierCurveTo(36, py + 7, 88, py + 12, 128, py + 9);
      wctx.moveTo(0, py + 21);
      wctx.bezierCurveTo(44, py + 23, 92, py + 18, 128, py + 21);
      wctx.stroke();

      // Horizontal dark plank groove
      wctx.fillStyle = 'rgba(154, 122, 86, 0.38)';
      wctx.fillRect(0, py + 30.5, 128, 1.5);

      // Vertical plank joint + tiny wood pegs
      const jx = row === 0 ? 68 : 24;
      wctx.fillStyle = 'rgba(154, 122, 86, 0.36)';
      wctx.fillRect(jx, py, 1.5, 32);
      wctx.fillStyle = 'rgba(128, 98, 66, 0.45)';
      wctx.fillRect(jx - 4, py + 6, 2, 2);
      wctx.fillRect(jx - 4, py + 23, 2, 2);
      wctx.fillRect(jx + 3, py + 6, 2, 2);
      wctx.fillRect(jx + 3, py + 23, 2, 2);
    }

    // 2. Pastel / Cream ceramic tile pattern for main central atrium & walkways (64x64)
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = 64;
    tileCanvas.height = 64;
    const tctx = tileCanvas.getContext('2d');

    tctx.fillStyle = '#dfd4c1'; // Soft warm grout base
    tctx.fillRect(0, 0, 64, 64);

    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        const x = tx * 32;
        const y = ty * 32;
        const isAlt = (tx + ty) % 2 === 0;
        tctx.fillStyle = isAlt ? '#fbf6ec' : '#f4ece0';
        tctx.fillRect(x + 1, y + 1, 30, 30);

        // Soft top-left porcelain sheen
        tctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        tctx.fillRect(x + 1, y + 1, 30, 2);
        tctx.fillRect(x + 1, y + 1, 2, 30);

        // Subtle bottom-right inner bevel
        tctx.fillStyle = 'rgba(196, 180, 154, 0.22)';
        tctx.fillRect(x + 1, y + 29.5, 30, 1.5);
        tctx.fillRect(x + 29.5, y + 1, 1.5, 30);
      }
    }
    // Delicate pastel terracotta diamond inlay at tile intersections
    const drawDiamond = (cx, cy) => {
      tctx.fillStyle = '#e4bfa6';
      tctx.beginPath();
      tctx.moveTo(cx, cy - 3.5);
      tctx.lineTo(cx + 3.5, cy);
      tctx.lineTo(cx, cy + 3.5);
      tctx.lineTo(cx - 3.5, cy);
      tctx.closePath();
      tctx.fill();
    };
    drawDiamond(32, 32);

    // 3. Exterior lush garden grass tile pattern (64x64)
    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = 64;
    grassCanvas.height = 64;
    const gctx = grassCanvas.getContext('2d');
    gctx.fillStyle = '#a8d09a';
    gctx.fillRect(0, 0, 64, 64);
    gctx.fillStyle = '#9ec790';
    gctx.fillRect(0, 0, 32, 32);
    gctx.fillRect(32, 32, 32, 32);
    // Tiny grass blades & clover dots
    gctx.strokeStyle = '#82b373';
    gctx.lineWidth = 1.4;
    const tufts = [
      [14, 18],
      [46, 24],
      [22, 50],
      [52, 54],
    ];
    for (const [gx, gy] of tufts) {
      gctx.beginPath();
      gctx.moveTo(gx, gy);
      gctx.lineTo(gx - 2, gy - 5);
      gctx.moveTo(gx + 2, gy);
      gctx.lineTo(gx + 4, gy - 4);
      gctx.stroke();
    }
    gctx.fillStyle = '#e9f5db';
    gctx.beginPath();
    gctx.arc(38, 14, 1.6, 0, Math.PI * 2);
    gctx.arc(12, 42, 1.4, 0, Math.PI * 2);
    gctx.fill();

    // 4. Woven textile patterns for each zone rug (16x16 cross-hatch weave)
    const makeWovenPattern = (base, lightThread, darkThread, dotAccent) => {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      const rctx = c.getContext('2d');
      rctx.fillStyle = base;
      rctx.fillRect(0, 0, 16, 16);

      // Horizontal weft threads
      rctx.fillStyle = lightThread;
      rctx.fillRect(0, 2, 6, 2);
      rctx.fillRect(8, 10, 6, 2);

      // Vertical warp threads
      rctx.fillStyle = darkThread;
      rctx.fillRect(10, 0, 2, 6);
      rctx.fillRect(2, 8, 2, 6);

      // Subtle woven knot dot
      rctx.fillStyle = dotAccent;
      rctx.fillRect(6, 6, 2, 2);
      rctx.fillRect(14, 14, 2, 2);
      return ctx.createPattern(c, 'repeat');
    };

    this.patterns = {
      wood: ctx.createPattern(woodCanvas, 'repeat'),
      tile: ctx.createPattern(tileCanvas, 'repeat'),
      grass: ctx.createPattern(grassCanvas, 'repeat'),
      rugWordChain: makeWovenPattern('#d9efe2', 'rgba(255,255,255,0.42)', 'rgba(47,133,90,0.12)', 'rgba(47,133,90,0.18)'),
      rugSpeedQuiz: makeWovenPattern('#fbecc9', 'rgba(255,255,255,0.48)', 'rgba(217,119,6,0.12)', 'rgba(217,119,6,0.2)'),
      rugScramble: makeWovenPattern('#ebe2fd', 'rgba(255,255,255,0.48)', 'rgba(124,58,237,0.11)', 'rgba(124,58,237,0.18)'),
      rugLeaderboard: makeWovenPattern('#fde8de', 'rgba(255,255,255,0.48)', 'rgba(234,106,71,0.13)', 'rgba(234,106,71,0.22)'),
      rugLounge: makeWovenPattern('#d8ece6', 'rgba(255,255,255,0.42)', 'rgba(13,148,136,0.12)', 'rgba(13,148,136,0.18)'),
    };
  }

  // ==========================================================================
  // PUBLIC API (100% COMPATIBLE WITH APP.JS & FIREBASE RTDB)
  // ==========================================================================

  setPlayerProfile({ name, color, icon, outfit }) {
    this.player.name = name || 'Player';
    this.player.color = color || '#2F855A';
    this.player.outfit = normalizeOutfit(outfit);
    const meta = AVATAR_OUTFITS.find((o) => o.id === this.player.outfit);
    this.player.icon = icon || meta?.icon || '🧥';
  }

  setPlayerEquipped(equipped) {
    this.player.equipped = equipped && typeof equipped === 'object' ? equipped : {};
  }

  stepOutOfDungeonZone() {
    this.player.x = 1316;
    this.player.y = 554;
    this.player.target = null;
    this.player.moving = false;
    this.player.facingX = 0;
    this.player.facingY = 1;
    this.activeZoneId = null;
  }

  showLocalChatBubble(text) {
    const clean = String(text || '').trim().slice(0, 30);
    if (!clean) return;
    this.player.chatText = clean;
    this.player.chatExpireAt = performance.now() + CHAT_BUBBLE_MS;
  }

  getPlayerSnapshot() {
    const zone = this.activeZoneId || '';
    const status = computePlayerStatus({ zone, inMatch: this.player.inMatch });
    this.player.status = status;
    return {
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      zone,
      status,
    };
  }

  setRemotePlayers(playersMap, myPlayerId, serverNow = Date.now()) {
    const incomingIds = new Set();
    const localNow = performance.now();

    if (playersMap && typeof playersMap === 'object') {
      for (const [id, data] of Object.entries(playersMap)) {
        if (!data || id === myPlayerId) continue;
        const targetX = typeof data.x === 'number' ? data.x : 560;
        const targetY = typeof data.y === 'number' ? data.y : 575;
        const zone = data.zone || '';
        const inMatch = data.inMatch || null;
        const status = data.status || computePlayerStatus({ zone, inMatch });
        const outfit = normalizeOutfit(data.outfit);
        const outfitMeta = AVATAR_OUTFITS.find((o) => o.id === outfit);
        const equipped = data.equipped && typeof data.equipped === 'object' ? data.equipped : {};
        const chatText = typeof data.chatText === 'string' ? data.chatText.trim().slice(0, 30) : '';
        const chatAt = Number(data.chatAt) || 0;

        incomingIds.add(id);

        const existing = this.remotePlayers.get(id);
        if (existing) {
          existing.name = data.name || 'Player';
          existing.color = data.color || '#2563EB';
          existing.outfit = outfit;
          existing.icon = data.icon || outfitMeta?.icon || '🧥';
          existing.equipped = equipped;
          existing.zone = zone;
          existing.inMatch = inMatch;
          existing.status = status;

          const moveDx = targetX - existing.x;
          const moveDy = targetY - existing.y;
          const moveDist = Math.hypot(moveDx, moveDy);
          if (moveDist > 2) {
            existing.facingX = moveDx / moveDist;
            existing.facingY = moveDy / moveDist;
          }

          existing.targetX = targetX;
          existing.targetY = targetY;

          if (chatText && chatAt > existing.lastSeenChatAt) {
            existing.lastSeenChatAt = chatAt;
            existing.chatText = chatText;
            existing.chatExpireAt = localNow + CHAT_BUBBLE_MS;
          }

          if (moveDist > 420) {
            existing.x = targetX;
            existing.y = targetY;
          }
        } else {
          const isFreshChat = chatText && chatAt > 0 && Math.abs(serverNow - chatAt) <= 6500;
          this.remotePlayers.set(id, {
            id,
            name: data.name || 'Player',
            color: data.color || '#2563EB',
            outfit,
            icon: data.icon || outfitMeta?.icon || '🧥',
            equipped,
            zone,
            inMatch,
            status,
            x: targetX,
            y: targetY,
            targetX,
            targetY,
            facingX: 0,
            facingY: 1,
            radius: 20,
            moving: false,
            walkPhase: Math.random() * Math.PI * 2,
            idleSeed: (hashString(id) % 100) * 0.06,
            isRemotePlayer: true,
            lastSeenChatAt: chatAt,
            chatText: isFreshChat ? chatText : '',
            chatExpireAt: isFreshChat ? localNow + CHAT_BUBBLE_MS : 0,
          });
        }
      }
    }

    for (const existingId of this.remotePlayers.keys()) {
      if (!incomingIds.has(existingId)) {
        this.remotePlayers.delete(existingId);
      }
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.keys.clear();
    this.ensurePatterns();
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);

    this.checkActiveZone();
    this.maybeSyncPlayer(performance.now(), true);

    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.keys.clear();
    this.player.moving = false;
    this.player.target = null;
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
  }

  handleResize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewWidth = Math.max(320, rect.width);
    this.viewHeight = Math.max(320, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const nextW = Math.round(this.viewWidth * this.dpr);
    const nextH = Math.round(this.viewHeight * this.dpr);
    const sizeChanged = this.canvas.width !== nextW || this.canvas.height !== nextH;

    if (sizeChanged) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
    }

    if (this.viewWidth < 600) {
      this.camera.zoom = 0.86;
    } else if (this.viewWidth >= WORLD_WIDTH && this.viewHeight >= WORLD_HEIGHT) {
      this.camera.zoom = Math.min(
        1.12,
        Math.min(this.viewWidth / WORLD_WIDTH, this.viewHeight / WORLD_HEIGHT)
      );
    } else {
      this.camera.zoom = 1;
    }
    this.updateCamera(1);

    if (sizeChanged && this.running) {
      this.render(performance.now());
    }
  }

  handleKeyDown(e) {
    const targetTag = e.target?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || e.target?.isContentEditable) {
      return;
    }
    const openModal = document.querySelector('.modal-backdrop:not([hidden])');
    if (openModal) {
      if (e.key === 'Escape' && openModal.id === 'qd-lexicon-modal') {
        openModal.hidden = true;
      }
      return;
    }

    const key = e.key.toLowerCase();
    const moveKeys = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'];
    if (moveKeys.includes(key)) {
      e.preventDefault();
      this.keys.add(key);
      this.player.target = null;
      return;
    }

    if (key === 'enter' || key === ' ' || key === 'e') {
      let zone = this.activeZoneId
        ? LOBBY_ZONES.find((z) => z.id === this.activeZoneId)
        : null;
      if (!zone && (key === 'e' || key === 'enter')) {
        const libZone = LOBBY_ZONES.find((z) => z.id === 'lexicon-library');
        if (libZone) {
          const dist = Math.hypot(this.player.x - libZone.ringX, this.player.y - libZone.ringY);
          if (dist <= libZone.ringR + 44) {
            zone = libZone;
          }
        }
      }
      if (zone && this.onZoneActivate) {
        e.preventDefault();
        this.keys.clear();
        this.player.target = null;
        this.onZoneActivate(zone);
      }
    }
  }

  handleKeyUp(e) {
    this.keys.delete(e.key.toLowerCase());
  }

  isPointInsideLexiconLibrary(worldX, worldY) {
    const libZone = LOBBY_ZONES.find((z) => z.id === 'lexicon-library');
    if (!libZone) return null;
    const hb = libZone.hitBox;
    const inBuilding =
      hb &&
      worldX >= hb.x &&
      worldX <= hb.x + hb.w &&
      worldY >= hb.y &&
      worldY <= hb.y + hb.h;
    const inPad =
      Math.hypot(worldX - libZone.ringX, worldY - libZone.ringY) <= libZone.ringR + 8;
    return inBuilding || inPad ? libZone : null;
  }

  handlePointerDown(e) {
    if (e.isPrimary === false) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const openModal = document.querySelector('.modal-backdrop:not([hidden])');
    if (openModal) return;

    // Prevent mobile browsers from firing synthetic click/tap-highlight/scroll after touch
    if (e.cancelable) {
      e.preventDefault();
    }

    const rect = this.canvas.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;

    const worldX = this.camera.x + screenX / this.camera.zoom;
    const worldY = this.camera.y + screenY / this.camera.zoom;

    // Direct click/tap on Lexicon Library building or interaction pad opens Lexicon Book
    const clickedLibrary = this.isPointInsideLexiconLibrary(worldX, worldY);
    if (clickedLibrary && this.onZoneActivate) {
      this.keys.clear();
      this.player.target = null;
      this.ripples.push({
        x: clickedLibrary.ringX,
        y: clickedLibrary.ringY,
        age: 0,
        maxAge: 0.55,
      });
      this.onZoneActivate(clickedLibrary);
      return;
    }

    const clampedX = Math.max(MIN_WALK_X, Math.min(MAX_WALK_X, worldX));
    const clampedY = Math.max(MIN_WALK_Y, Math.min(MAX_WALK_Y, worldY));

    this.player.target = { x: clampedX, y: clampedY };
    this.ripples.push({ x: clampedX, y: clampedY, age: 0, maxAge: 0.55 });
  }

  pickWaypoint(curX, curY) {
    const candidates = BOT_WAYPOINTS.filter((pt) => Math.hypot(pt.x - curX, pt.y - curY) > 120);
    const list = candidates.length > 0 ? candidates : BOT_WAYPOINTS;
    return list[Math.floor(Math.random() * list.length)];
  }

  // ==========================================================================
  // UPDATE LOOP & MOVEMENT
  // ==========================================================================

  loop(timestamp) {
    if (!this.running) return;
    const dt = Math.min(0.05, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;
    this.elapsed += dt;

    this.updatePlayer(dt);
    this.updateRemotePlayers(dt);
    this.updateBots(dt, timestamp);
    this.updateRipples(dt);
    this.updateCamera(Math.min(1, dt * 8));
    this.checkActiveZone();
    this.maybeSyncPlayer(timestamp, false);
    this.render(timestamp);

    this.rafId = requestAnimationFrame(this.loop);
  }

  updatePlayer(dt) {
    let dx = 0;
    let dy = 0;

    if (this.keys.has('arrowup') || this.keys.has('w')) dy -= 1;
    if (this.keys.has('arrowdown') || this.keys.has('s')) dy += 1;
    if (this.keys.has('arrowleft') || this.keys.has('a')) dx -= 1;
    if (this.keys.has('arrowright') || this.keys.has('d')) dx += 1;

    if (dx !== 0 || dy !== 0) {
      const dirKey = `kbd:${dx},${dy}`;
      const len = Math.hypot(dx, dy);
      const nx = dx / len;
      const ny = dy / len;
      this.player.facingX = nx;
      this.player.facingY = ny;
      this.moveEntityWithCollision(this.player, nx * this.player.speed * dt, ny * this.player.speed * dt);
      this.player.moving = true;
      this.player.dirKey = dirKey;
      this.player.walkPhase += dt * 11.5;
    } else if (this.player.target) {
      const toX = this.player.target.x - this.player.x;
      const toY = this.player.target.y - this.player.y;
      const dist = Math.hypot(toX, toY);

      if (dist <= 6) {
        this.player.target = null;
        this.player.moving = false;
        this.player.dirKey = 'idle';
      } else {
        const dirKey = `ptr:${Math.round(this.player.target.x)},${Math.round(this.player.target.y)}`;
        const nx = toX / dist;
        const ny = toY / dist;
        this.player.facingX = nx;
        this.player.facingY = ny;

        const step = Math.min(dist, this.player.speed * dt);
        const prevX = this.player.x;
        const prevY = this.player.y;
        this.moveEntityWithCollision(this.player, nx * step, ny * step);
        const moved = Math.hypot(this.player.x - prevX, this.player.y - prevY);
        if (moved < 0.35) {
          this.player.target = null;
          this.player.moving = false;
          this.player.dirKey = 'idle';
        } else {
          this.player.moving = true;
          this.player.dirKey = dirKey;
          this.player.walkPhase += dt * 11.5;
        }
      }
    } else {
      this.player.moving = false;
      this.player.dirKey = 'idle';
    }
  }

  updateRemotePlayers(dt) {
    const lerpAlpha = Math.min(1, 1 - Math.exp(-12 * dt));
    for (const actor of this.remotePlayers.values()) {
      const dx = actor.targetX - actor.x;
      const dy = actor.targetY - actor.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 0.45) {
        actor.x += dx * lerpAlpha;
        actor.y += dy * lerpAlpha;
      } else {
        actor.x = actor.targetX;
        actor.y = actor.targetY;
      }

      if (dist > 1.8) {
        actor.facingX = dx / dist;
        actor.facingY = dy / dist;
        actor.moving = true;
        actor.walkPhase += dt * 10.5;
      } else {
        actor.moving = false;
      }
    }
  }

  maybeSyncPlayer(nowMs, force = false) {
    if (!this.onPlayerSync) return;

    const x = Math.round(this.player.x);
    const y = Math.round(this.player.y);
    const zone = this.activeZoneId || '';
    const status = computePlayerStatus({ zone, inMatch: this.player.inMatch });
    this.player.status = status;
    const dirKey = this.player.dirKey;

    const zoneChanged = zone !== this.syncState.lastZone;
    const posChanged =
      Math.abs(x - this.syncState.lastX) >= 1 || Math.abs(y - this.syncState.lastY) >= 1;
    const justStopped = this.syncState.wasMoving && !this.player.moving;
    const dirChanged =
      this.player.moving &&
      dirKey !== this.syncState.lastDirKey &&
      nowMs - this.syncState.lastSentAt >= 65;
    const intervalElapsed =
      this.player.moving && nowMs - this.syncState.lastSentAt >= SYNC_INTERVAL_MS;

    if (force || zoneChanged || (posChanged && (justStopped || dirChanged || intervalElapsed))) {
      this.syncState.lastX = x;
      this.syncState.lastY = y;
      this.syncState.lastZone = zone;
      this.syncState.lastDirKey = dirKey;
      this.syncState.lastSentAt = nowMs;

      this.onPlayerSync({ x, y, zone, status, zoneChanged });
    }

    this.syncState.wasMoving = this.player.moving;
    if (!this.player.moving) {
      this.syncState.lastDirKey = 'idle';
    }
  }

  updateBots(dt, nowMs) {
    for (const bot of this.bots) {
      if (bot.chatExpireAt > 0 && nowMs >= bot.chatExpireAt) {
        bot.chatText = '';
        bot.chatExpireAt = 0;
      } else if (!bot.chatText) {
        bot.nextBubbleIn -= dt;
        if (bot.nextBubbleIn <= 0) {
          bot.chatText = BOT_PHRASES[Math.floor(Math.random() * BOT_PHRASES.length)];
          bot.chatExpireAt = nowMs + 3400;
          bot.nextBubbleIn = 11 + Math.random() * 11;
        }
      }

      if (bot.pauseTimer > 0) {
        bot.pauseTimer -= dt;
        bot.moving = false;
        continue;
      }

      const toX = bot.target.x - bot.x;
      const toY = bot.target.y - bot.y;
      const dist = Math.hypot(toX, toY);

      if (dist <= 8) {
        bot.target = this.pickWaypoint(bot.x, bot.y);
        bot.pauseTimer = 1.8 + Math.random() * 2.6;
        bot.moving = false;
      } else {
        const nx = toX / dist;
        const ny = toY / dist;
        bot.facingX = nx;
        bot.facingY = ny;
        const step = Math.min(dist, bot.speed * dt);
        this.moveEntityWithCollision(bot, nx * step, ny * step);
        bot.moving = true;
        bot.walkPhase += dt * 7.8;
      }
    }
  }

  moveEntityWithCollision(entity, dx, dy) {
    const nextX = Math.max(MIN_WALK_X, Math.min(MAX_WALK_X, entity.x + dx));
    if (!this.collidesAnyObstacle(nextX, entity.y, entity.radius)) {
      entity.x = nextX;
    }

    const nextY = Math.max(MIN_WALK_Y, Math.min(MAX_WALK_Y, entity.y + dy));
    if (!this.collidesAnyObstacle(entity.x, nextY, entity.radius)) {
      entity.y = nextY;
    }
  }

  collidesAnyObstacle(x, y, radius) {
    const hitRadius = Math.max(10, radius - 6);
    for (const zone of LOBBY_ZONES) {
      const o = zone.obstacle;
      const closestX = Math.max(o.x, Math.min(x, o.x + o.w));
      const closestY = Math.max(o.y, Math.min(y, o.y + o.h));
      const distSq = (x - closestX) ** 2 + (y - closestY) ** 2;
      if (distSq < hitRadius * hitRadius) {
        return true;
      }
    }
    return false;
  }

  updateRipples(dt) {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      this.ripples[i].age += dt;
      if (this.ripples[i].age >= this.ripples[i].maxAge) {
        this.ripples.splice(i, 1);
      }
    }
  }

  updateCamera(lerpFactor) {
    const visibleW = this.viewWidth / this.camera.zoom;
    const visibleH = this.viewHeight / this.camera.zoom;

    let desiredX;
    let desiredY;

    if (visibleW >= WORLD_WIDTH) {
      desiredX = (WORLD_WIDTH - visibleW) / 2;
    } else {
      desiredX = Math.max(0, Math.min(WORLD_WIDTH - visibleW, this.player.x - visibleW / 2));
    }

    if (visibleH >= WORLD_HEIGHT) {
      desiredY = (WORLD_HEIGHT - visibleH) / 2;
    } else {
      desiredY = Math.max(0, Math.min(WORLD_HEIGHT - visibleH, this.player.y - visibleH / 2));
    }

    this.camera.x += (desiredX - this.camera.x) * lerpFactor;
    this.camera.y += (desiredY - this.camera.y) * lerpFactor;
  }

  checkActiveZone() {
    let foundZone = null;
    for (const zone of LOBBY_ZONES) {
      const dist = Math.hypot(this.player.x - zone.ringX, this.player.y - zone.ringY);
      if (dist <= zone.ringR + 10) {
        foundZone = zone;
        break;
      }
    }

    const foundId = foundZone ? foundZone.id : null;
    if (foundId !== this.activeZoneId) {
      this.activeZoneId = foundId;
      this.player.status = computePlayerStatus({ zone: foundId || '', inMatch: this.player.inMatch });
      if (this.onZoneChange) {
        this.onZoneChange(foundZone);
      }
    }
  }

  // ==========================================================================
  // MASTER RENDER PIPELINE (GROUND -> Y-SORTED 2.5D OBJECTS & CHIBIS -> OVERLAYS)
  // ==========================================================================

  render(nowMs) {
    this.ensurePatterns();
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Exterior lush garden tile pattern
    ctx.fillStyle = this.patterns.grass;
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    // 1. Ground Layer: Architecture walls, wood & pastel tile floors, woven rugs, sunbeams, rings
    this.drawBuildingShellAndFloors(ctx);
    this.drawAllWovenRugs(ctx);
    this.drawSunbeams(ctx);
    for (const zone of LOBBY_ZONES) {
      this.drawInteractionRing(ctx, zone, this.activeZoneId === zone.id);
    }
    this.drawRipples(ctx);
    this.drawTargetMarker(ctx);

    // 2. Y-Sorted 2.5D Layer: Furniture, plants, bookshelves, screens, AND Chibi characters
    const ySortedItems = [];
    this.enqueueFurnitureAndProps(ySortedItems);

    const actors = [
      ...this.bots,
      ...Array.from(this.remotePlayers.values()),
      { ...this.player, isPlayer: true },
    ];
    for (const actor of actors) {
      // Foot contact point on ground is actor.y + 14
      ySortedItems.push({
        sortY: actor.y + 14,
        draw: (c) => this.drawChibiCharacter(c, actor),
      });
    }

    ySortedItems.sort((a, b) => a.sortY - b.sortY);
    for (const item of ySortedItems) {
      item.draw(ctx);
    }

    // 3. Foreground Wall Cap (bottom threshold rim) & Floating World UI Overlays
    this.drawBottomWallCap(ctx);
    for (const zone of LOBBY_ZONES) {
      this.drawZoneSignpost(ctx, zone, this.activeZoneId === zone.id);
    }

    // Sort overlays by actor Y so overlapping nameplates layer predictably
    const sortedActors = [...actors].sort((a, b) => a.y - b.y);
    for (const actor of sortedActors) {
      this.drawAvatarOverlay(ctx, actor, nowMs);
    }

    ctx.restore();
  }

  // ==========================================================================
  // ARCHITECTURE, FLOORS & WOVEN RUGS
  // ==========================================================================

  drawBuildingShellAndFloors(ctx) {
    // Building exterior drop shadow on garden lawn
    ctx.save();
    this.roundRect(ctx, 22, 26, WORLD_WIDTH - 44, WORLD_HEIGHT - 40, 26);
    ctx.fillStyle = 'rgba(20, 35, 24, 0.22)';
    ctx.fill();
    ctx.restore();

    // Main interior floor clipped inside walls
    ctx.save();
    this.roundRect(ctx, 24, 20, WORLD_WIDTH - 48, WORLD_HEIGHT - 44, 24);
    ctx.clip();

    // A) Warm horizontal wood plank floor across common lounge areas
    ctx.fillStyle = this.patterns.wood;
    ctx.fillRect(24, 84, 1074, WORLD_HEIGHT - 108);

    // A2) Dedicated Dungeon Tower District — Stone Courtyard (x: 1096..WORLD_WIDTH - 24)
    const courtX = 1096;
    const courtW = WORLD_WIDTH - 24 - courtX;
    ctx.fillStyle = '#313847';
    ctx.fillRect(courtX, 84, courtW, WORLD_HEIGHT - 108);

    // Subtle stone flagstone grid inside the Dungeon Tower courtyard
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.34)';
    ctx.lineWidth = 1.4;
    for (let sy = 96; sy < WORLD_HEIGHT - 24; sy += 36) {
      ctx.beginPath();
      ctx.moveTo(courtX, sy);
      ctx.lineTo(WORLD_WIDTH - 24, sy);
      ctx.stroke();
      const rowOffset = ((sy - 96) / 36) % 2 === 0 ? 0 : 24;
      for (let sx = courtX + rowOffset; sx < WORLD_WIDTH - 24; sx += 48) {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, Math.min(WORLD_HEIGHT - 24, sy + 36));
        ctx.stroke();
      }
    }

    // Atmospheric mystic crimson/amber glow around Dungeon Tower foundation
    const towerAura = ctx.createRadialGradient(1316, 360, 26, 1316, 360, 220);
    towerAura.addColorStop(0, 'rgba(220, 38, 38, 0.22)');
    towerAura.addColorStop(0.55, 'rgba(245, 158, 11, 0.1)');
    towerAura.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = towerAura;
    ctx.fillRect(courtX, 84, courtW, WORLD_HEIGHT - 108);

    // Stone border masonry dividing the cozy lobby from the Dungeon Courtyard
    ctx.fillStyle = '#475569';
    ctx.fillRect(courtX - 6, 84, 12, 268);
    ctx.fillRect(courtX - 6, 444, 12, WORLD_HEIGHT - 468);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(courtX - 4, 84, 3, 268);
    ctx.fillRect(courtX - 4, 444, 3, WORLD_HEIGHT - 468);

    // B) Pastel / cream ceramic tile floor for the Grand Central Lobby Plaza & Main Walkways
    ctx.save();
    ctx.beginPath();
    // Grand central hall rectangle with rounded corners
    this.addSubRoundRect(ctx, 412, 248, 296, 292, 36);
    // Horizontal main promenade connecting left & right wings
    this.addSubRoundRect(ctx, 240, 356, 680, 84, 28);
    // South entrance foyer walkway
    this.addSubRoundRect(ctx, 502, 520, 116, WORLD_HEIGHT - 556, 16);
    ctx.fillStyle = this.patterns.tile;
    ctx.fill();

    // Crisp brass/oak transition inlay around the tiled main hall
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(186, 158, 120, 0.55)';
    ctx.stroke();
    ctx.restore();

    // B2) Cobblestone Adventure Path leading from main promenade to the Dungeon Tower Gate
    ctx.save();
    this.roundRect(ctx, 916, 362, 316, 72, 22);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Vertical cobblestone spur down into the Tower activation ring
    this.roundRect(ctx, 1256, 384, 120, 146, 26);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Glowing amber rune stepping stones guiding the player to the Tower
    const stonePulse = 0.5 + Math.sin(this.elapsed * 3.2) * 0.25;
    for (let sx = 948; sx <= 1228; sx += 46) {
      this.roundRect(ctx, sx, 386, 28, 24, 7);
      ctx.fillStyle = '#64748b';
      ctx.fill();
      ctx.strokeStyle = `rgba(251, 191, 36, ${stonePulse})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();

    // Soft ambient floor shadow along left, right, and top walls
    const topWallShadow = ctx.createLinearGradient(0, 88, 0, 108);
    topWallShadow.addColorStop(0, 'rgba(45, 32, 20, 0.22)');
    topWallShadow.addColorStop(1, 'rgba(45, 32, 20, 0)');
    ctx.fillStyle = topWallShadow;
    ctx.fillRect(36, 88, WORLD_WIDTH - 72, 20);

    // C) 2.5D Top Architectural Wall (Roof Cap + Vertical Elevation Face + Wainscoting)
    // Wall plaster upper face (warm cream in lounge, dark slate stone in Dungeon Courtyard)
    ctx.fillStyle = '#efe5d4';
    ctx.fillRect(24, 34, 1072, 34);
    ctx.fillStyle = '#3b4252';
    ctx.fillRect(courtX, 34, courtW, 50);

    // Warm oak wainscoting lower paneling (lounge only)
    ctx.fillStyle = '#d6be9c';
    ctx.fillRect(24, 68, 1072, 16);

    // Subtle vertical wainscoting grooves
    ctx.strokeStyle = 'rgba(138, 106, 70, 0.28)';
    ctx.lineWidth = 1;
    for (let x = 48; x < courtX - 4; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 69);
      ctx.lineTo(x, 84);
      ctx.stroke();
    }

    // Chair rail & floor baseboard molding
    ctx.fillStyle = '#b99972';
    ctx.fillRect(24, 66, 1072, 3);
    ctx.fillStyle = '#9c7b56';
    ctx.fillRect(24, 84, 1072, 4.5);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(courtX, 84, courtW, 4.5);

    // Sunlit windows with wooden frames & sills on the lounge wall face
    const windowXs = [156, 310, 722, 876];
    for (const wx of windowXs) {
      this.drawWallWindow(ctx, wx, 39, 86, 34);
    }

    // Center wall decorative VocabHub crest plaque
    this.drawCenterWallDecor(ctx, 560, 40);

    // Warm wall sconces casting golden glow
    const sconceXs = [118, 274, 428, 692, 846, 1000, 1146, 1446];
    for (const sx of sconceXs) {
      this.drawWallSconce(ctx, sx, 48);
    }

    // Top & Side 2.5D Wall Caps (dark walnut architectural beams)
    ctx.fillStyle = '#4a3d36';
    ctx.fillRect(24, 20, WORLD_WIDTH - 48, 15); // Top cap
    ctx.fillRect(24, 20, 14, WORLD_HEIGHT - 44); // Left wall cap
    ctx.fillRect(WORLD_WIDTH - 38, 20, 14, WORLD_HEIGHT - 44); // Right wall cap

    // Inner bevel highlight on wall caps
    ctx.fillStyle = '#6b594f';
    ctx.fillRect(36, 33, WORLD_WIDTH - 72, 2);
    ctx.fillRect(36, 33, 2, WORLD_HEIGHT - 60);
    ctx.fillRect(WORLD_WIDTH - 38, 33, 2, WORLD_HEIGHT - 60);

    ctx.restore();

    // Outer building border stroke
    this.roundRect(ctx, 24, 20, WORLD_WIDTH - 48, WORLD_HEIGHT - 44, 24);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#382d27';
    ctx.stroke();
  }

  drawBottomWallCap(ctx) {
    ctx.save();
    // Bottom wall cap with central welcome doorway gap
    ctx.fillStyle = '#4a3d36';
    this.roundRect(ctx, 26, WORLD_HEIGHT - 36, 476, 13, 6);
    ctx.fill();
    this.roundRect(ctx, 618, WORLD_HEIGHT - 36, WORLD_WIDTH - 618 - 26, 13, 6);
    ctx.fill();

    // Coir welcome mat at south doorway
    this.roundRect(ctx, 506, WORLD_HEIGHT - 44, 108, 20, 6);
    ctx.fillStyle = '#c49664';
    ctx.fill();
    ctx.strokeStyle = '#8f683e';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#6b4c2b';
    ctx.font = '800 9px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WELCOME', 560, WORLD_HEIGHT - 34);
    ctx.restore();
  }

  drawWallWindow(ctx, x, y, w, h) {
    ctx.save();
    // Outer wood frame
    this.roundRect(ctx, x - 3, y - 3, w + 6, h + 6, 5);
    ctx.fillStyle = '#8b6846';
    ctx.fill();

    // Sky glass gradient
    const skyGrad = ctx.createLinearGradient(x, y, x, y + h);
    skyGrad.addColorStop(0, '#bae6fd');
    skyGrad.addColorStop(1, '#e0f2fe');
    this.roundRect(ctx, x, y, w, h, 3);
    ctx.fillStyle = skyGrad;
    ctx.fill();

    // Distant greenery silhouette at bottom of window
    ctx.fillStyle = 'rgba(134, 201, 146, 0.55)';
    ctx.beginPath();
    ctx.arc(x + 18, y + h, 14, Math.PI, 0);
    ctx.arc(x + 48, y + h, 18, Math.PI, 0);
    ctx.arc(x + 72, y + h, 12, Math.PI, 0);
    ctx.fill();

    // Diagonal glass reflection
    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.beginPath();
    ctx.moveTo(x + 8, y);
    ctx.lineTo(x + 22, y);
    ctx.lineTo(x + 10, y + h);
    ctx.lineTo(x - 2, y + h);
    ctx.closePath();
    ctx.fill();

    // Window mullions (panes)
    ctx.fillStyle = '#8b6846';
    ctx.fillRect(x + w / 2 - 1.5, y, 3, h);
    ctx.fillRect(x, y + h / 2 - 1, w, 2.2);

    // Protruding 2.5D window sill
    this.roundRect(ctx, x - 6, y + h + 1, w + 12, 5, 2.5);
    ctx.fillStyle = '#6f5134';
    ctx.fill();
    ctx.restore();
  }

  drawCenterWallDecor(ctx, cx, y) {
    ctx.save();
    // Framed welcome board on top center wall
    this.roundRect(ctx, cx - 44, y, 88, 34, 6);
    ctx.fillStyle = '#2d4a3e';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#9c7248';
    ctx.stroke();

    ctx.fillStyle = '#fef3c7';
    ctx.font = '800 10px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VOCAB HUB', cx, y + 13);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = '600 8px "Be Vietnam Pro", sans-serif';
    ctx.fillText('ENGLISH LOUNGE', cx, y + 24);
    ctx.restore();
  }

  drawWallSconce(ctx, x, y) {
    ctx.save();
    const glow = ctx.createRadialGradient(x, y + 6, 2, x, y + 10, 26);
    glow.addColorStop(0, 'rgba(253, 224, 71, 0.38)');
    glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y + 10, 26, 0, Math.PI * 2);
    ctx.fill();

    // Brass mount & warm shade
    ctx.fillStyle = '#785532';
    ctx.fillRect(x - 2, y + 4, 4, 8);
    this.roundRect(ctx, x - 5, y, 10, 7, 3);
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  drawSunbeams(ctx) {
    const windowXs = [156, 310, 722, 876];
    ctx.save();
    for (const wx of windowXs) {
      const grad = ctx.createLinearGradient(wx, 88, wx + 24, 152);
      grad.addColorStop(0, 'rgba(255, 251, 230, 0.24)');
      grad.addColorStop(1, 'rgba(255, 251, 230, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(wx, 88);
      ctx.lineTo(wx + 86, 88);
      ctx.lineTo(wx + 108, 152);
      ctx.lineTo(wx + 22, 152);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawAllWovenRugs(ctx) {
    // 1. Word Chain Rug (Sage Emerald)
    this.drawWovenRug(ctx, 104, 120, 282, 236, this.patterns.rugWordChain, '#5fa37a', '#a7dbb9');
    // 2. Speed Quiz Rug (Warm Amber)
    this.drawWovenRug(ctx, 734, 120, 282, 238, this.patterns.rugSpeedQuiz, '#d99326', '#f3cb7e');
    // 3. Word Scramble Rug (Soft Lavender)
    this.drawWovenRug(ctx, 104, 434, 282, 236, this.patterns.rugScramble, '#8b68e8', '#cab8fa');
    // 4. Leaderboard Center Carpet (Royal Coral/Terracotta)
    this.drawWovenRug(ctx, 454, 286, 212, 218, this.patterns.rugLeaderboard, '#d96b4b', '#f4b59f');
    // 5. Waiting Sofa Lounge Rug (Cozy Teal-Mint)
    this.drawWovenRug(ctx, 758, 492, 284, 198, this.patterns.rugLounge, '#4d9b8a', '#9fd5c8');
  }

  drawWovenRug(ctx, x, y, w, h, pattern, outerBorder, innerBorder) {
    ctx.save();
    // Subtle rug thickness shadow on floor
    this.roundRect(ctx, x + 2, y + 4, w, h, 20);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.09)';
    ctx.fill();

    // Woven rug tassels/fringes along left and right edges
    ctx.strokeStyle = '#e7decb';
    ctx.lineWidth = 2;
    for (let fy = y + 16; fy <= y + h - 16; fy += 7) {
      ctx.beginPath();
      ctx.moveTo(x - 5, fy);
      ctx.lineTo(x + 1, fy);
      ctx.moveTo(x + w - 1, fy);
      ctx.lineTo(x + w + 5, fy);
      ctx.stroke();
    }

    // Main woven pattern fill
    this.roundRect(ctx, x, y, w, h, 20);
    ctx.fillStyle = pattern;
    ctx.fill();

    // Thick woven outer piping
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = outerBorder;
    ctx.stroke();

    // Inner ornamental stitched frame
    this.roundRect(ctx, x + 8, y + 8, w - 16, h - 16, 14);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = innerBorder;
    ctx.stroke();

    this.roundRect(ctx, x + 13, y + 13, w - 26, h - 26, 10);
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = outerBorder;
    ctx.globalAlpha = 0.55;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // ==========================================================================
  // Y-SORTED 2.5D FURNITURE, PROPS & PLANTS
  // ==========================================================================

  enqueueFurnitureAndProps(list) {
    // 1. Tall Bookshelves along upper & lower walls
    list.push({ sortY: 102, draw: (c) => this.drawBookshelf25D(c, 418, 56, 86, 46) });
    list.push({ sortY: 102, draw: (c) => this.drawBookshelf25D(c, 616, 56, 86, 46) });
    list.push({ sortY: 706, draw: (c) => this.drawBookshelf25D(c, 396, 666, 94, 40) });
    list.push({ sortY: 706, draw: (c) => this.drawBookshelf25D(c, 630, 666, 94, 40) });

    // 2. Study Alcove Desk in top-center alcove (restored after moving Dungeon to its own Tower District)
    list.push({ sortY: 174, draw: (c) => this.drawStudyAlcoveDesk(c, 514, 124, 92, 46) });

    // 2b. Dedicated Dungeon Tower District — Directional Sign, Courtyard Braziers & Multi-Story Tower
    list.push({ sortY: 356, draw: (c) => this.drawTowerDirectionSign25D(c, 1022, 326) });
    list.push({ sortY: 350, draw: (c) => this.drawCourtyardBrazier25D(c, 1118, 336) });
    list.push({ sortY: 468, draw: (c) => this.drawCourtyardBrazier25D(c, 1118, 454) });
    list.push({ sortY: 394, draw: (c) => this.drawDungeonTower25D(c, 1222, 134, 188, 260) });
    // 2c. Lexicon Library Pavilion (bottom-left Dungeon Courtyard, near Tower & player exit)
    list.push({ sortY: 674, draw: (c) => this.drawLexiconLibrary25D(c, 1134, 562, 116, 112) });

    // 3. Zone 1 — Word Chain Study Table & Chairs
    list.push({ sortY: 168, draw: (c) => this.drawChairBack25D(c, 198, 154, '#5fa37a') });
    list.push({ sortY: 168, draw: (c) => this.drawChairBack25D(c, 292, 154, '#5fa37a') });
    list.push({ sortY: 214, draw: (c) => this.drawStool25D(c, 138, 202, '#76b890') });
    list.push({ sortY: 214, draw: (c) => this.drawStool25D(c, 352, 202, '#76b890') });
    list.push({ sortY: 244, draw: (c) => this.drawWordChainTable25D(c) });

    // 4. Zone 2 — Speed Quiz Whiteboard/Display Screen + Elevated Stage & Podium
    list.push({ sortY: 154, draw: (c) => this.drawQuizScreenBoard25D(c, 812, 94, 126, 56) });
    list.push({ sortY: 250, draw: (c) => this.drawSpeedQuizStage25D(c) });

    // 5. Zone 3 — Word Scramble Table & Plush Beanbag Cushions
    list.push({ sortY: 586, draw: (c) => this.drawBeanbag25D(c, 140, 574, '#a78bfa', '#7c3aed') });
    list.push({ sortY: 586, draw: (c) => this.drawBeanbag25D(c, 350, 574, '#c4b5fd', '#7c3aed') });
    list.push({ sortY: 610, draw: (c) => this.drawScrambleTable25D(c) });
    list.push({ sortY: 644, draw: (c) => this.drawBeanbag25D(c, 245, 632, '#ddd6fe', '#8b5cf6') });

    // 6. Zone 4 — Center Leaderboard Honor Kiosk
    list.push({ sortY: 382, draw: (c) => this.drawLeaderboardKiosk25D(c) });

    // 7. Bottom-Right Waiting Sofa Lounge (Sofas with pillows + Coffee table with laptop/mug)
    list.push({ sortY: 554, draw: (c) => this.drawSofaHorizontal25D(c, 816, 502, 152, 50) });
    list.push({ sortY: 626, draw: (c) => this.drawLoungeCoffeeTable25D(c, 850, 580, 86, 44) });
    list.push({ sortY: 654, draw: (c) => this.drawSofaVertical25D(c, 984, 558, 46, 94) });

    // 8. Multi-layered Potted Plants with soft shadows
    for (const plant of POTTED_PLANTS) {
      list.push({
        sortY: plant.y + 10,
        draw: (c) => this.drawPottedPlant25D(c, plant.x, plant.y, plant.scale),
      });
    }
  }

  drawChairBack25D(ctx, cx, cy, cushionColor) {
    ctx.save();
    // Floor shadow
    ctx.beginPath();
    ctx.ellipse(cx, cy + 14, 15, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.14)';
    ctx.fill();

    // Chair legs
    ctx.fillStyle = '#6b492b';
    ctx.fillRect(cx - 10, cy + 6, 3.5, 9);
    ctx.fillRect(cx + 6.5, cy + 6, 3.5, 9);

    // Seat cushion
    this.roundRect(ctx, cx - 13, cy + 1, 26, 11, 5);
    ctx.fillStyle = cushionColor;
    ctx.fill();
    ctx.strokeStyle = '#3f6e52';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Raised 2.5D wooden/upholstered backrest
    this.roundRect(ctx, cx - 14, cy - 11, 28, 14, 6);
    ctx.fillStyle = shadeHex(cushionColor, -14);
    ctx.fill();
    ctx.strokeStyle = '#355e45';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Top highlight on backrest
    this.roundRect(ctx, cx - 10, cy - 9, 20, 3, 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fill();
    ctx.restore();
  }

  drawStool25D(ctx, cx, cy, color) {
    ctx.save();
    // Shadow
    ctx.beginPath();
    ctx.ellipse(cx, cy + 11, 14, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.15)';
    ctx.fill();

    // Wooden legs
    ctx.fillStyle = '#754f2b';
    ctx.fillRect(cx - 9, cy + 3, 3, 9);
    ctx.fillRect(cx + 6, cy + 3, 3, 9);

    // 2.5D cushion cylinder side
    this.roundRect(ctx, cx - 13, cy - 3, 26, 11, 6);
    ctx.fillStyle = shadeHex(color, -24);
    ctx.fill();

    // Cushion top
    ctx.beginPath();
    ctx.ellipse(cx, cy - 3, 13, 8.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = shadeHex(color, -40);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  drawBeanbag25D(ctx, cx, cy, topColor, rimColor) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy + 10, 17, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.14)';
    ctx.fill();

    // Plump 2.5D base
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 16, 11, 0, 0, Math.PI * 2);
    ctx.fillStyle = rimColor;
    ctx.fill();

    // Soft top cushion
    ctx.beginPath();
    ctx.ellipse(cx, cy, 14.5, 9.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = topColor;
    ctx.fill();

    // Tufted button center
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.fill();
    ctx.restore();
  }

  drawWordChainTable25D(ctx) {
    const x = 158;
    const y = 166;
    const w = 174;
    const h = 60;
    const edgeH = 14;

    ctx.save();
    // Ambient floor drop shadow
    this.roundRect(ctx, x - 4, y + 18, w + 8, h + edgeH + 8, 18);
    ctx.fillStyle = 'rgba(20, 30, 40, 0.16)';
    ctx.fill();

    // 2.5D Table legs
    ctx.fillStyle = '#6e4726';
    ctx.fillRect(x + 10, y + h + edgeH - 4, 9, 10);
    ctx.fillRect(x + w - 19, y + h + edgeH - 4, 9, 10);

    // Thick front vertical wood apron/edge (gives true 2.5D thickness)
    this.roundRect(ctx, x, y + 12, w, h + edgeH - 12, 14);
    ctx.fillStyle = '#9c6839';
    ctx.fill();
    ctx.strokeStyle = '#6e4726';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Top oak surface
    this.roundRect(ctx, x, y, w, h, 14);
    ctx.fillStyle = '#d9a46c';
    ctx.fill();
    ctx.strokeStyle = '#8f5d32';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Subtle tabletop bevel sheen
    this.roundRect(ctx, x + 4, y + 3, w - 8, h - 6, 10);
    ctx.strokeStyle = 'rgba(255, 245, 228, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Props on table:
    // 1) Open 2.5D Laptop on left
    this.drawMiniLaptop(ctx, x + 15, y + 12);

    // 2) 3D Word tiles in center (`W O R D`)
    const letters = ['W', 'O', 'R', 'D'];
    letters.forEach((ch, idx) => {
      const tx = x + 52 + idx * 21;
      const ty = y + 20;
      // Tile thickness
      this.roundRect(ctx, tx, ty + 2.5, 18, 20, 4);
      ctx.fillStyle = '#cbb393';
      ctx.fill();
      // Tile face
      this.roundRect(ctx, tx, ty, 18, 19, 4);
      ctx.fillStyle = '#fffdf8';
      ctx.fill();
      ctx.strokeStyle = '#bfa684';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#226443';
      ctx.font = '800 10.5px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch, tx + 9, ty + 10);
    });

    // 3) Small open vocabulary book & steaming coffee mug on right
    this.drawMiniOpenBook(ctx, x + 139, y + 11);
    this.drawMiniCoffeeMug(ctx, x + 152, y + 42);

    ctx.restore();
  }

  drawQuizScreenBoard25D(ctx, x, y, w, h) {
    ctx.save();
    // Floor shadow under stand legs
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h + 4, w * 0.46, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fill();

    // Stand legs touching floor
    ctx.fillStyle = '#475569';
    ctx.fillRect(x + 18, y + h - 8, 5, 13);
    ctx.fillRect(x + w - 23, y + h - 8, 5, 13);
    ctx.fillRect(x + 12, y + h + 3, 17, 3.5);
    ctx.fillRect(x + w - 29, y + h + 3, 17, 3.5);

    // Outer 2.5D whiteboard / smart screen frame
    this.roundRect(ctx, x, y, w, h - 6, 8);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Bright whiteboard / screen display
    this.roundRect(ctx, x + 5, y + 5, w - 10, h - 17, 5);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();

    // Screen header banner
    this.roundRect(ctx, x + 8, y + 8, w - 16, 12, 3);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 8px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚡ SPEED QUIZ', x + w / 2, y + 14.5);

    // Quiz multiple-choice graphic bars + sticky note on whiteboard
    const barColors = ['#3b82f6', '#10b981', '#ef4444', '#8b5cf6'];
    for (let i = 0; i < 4; i++) {
      const bx = x + 11 + (i % 2) * 44;
      const by = y + 24 + Math.floor(i / 2) * 9;
      this.roundRect(ctx, bx, by, 38, 6, 2);
      ctx.fillStyle = barColors[i];
      ctx.globalAlpha = 0.85;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Yellow sticky note on right edge of board
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(x + w - 22, y + 23, 11, 11);
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(x + w - 22, y + 23, 11, 2.5);

    // Marker tray ledge with colored markers
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x + 22, y + h - 8, w - 44, 3);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(x + 30, y + h - 10, 10, 2);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(x + 44, y + h - 10, 10, 2);
    ctx.restore();
  }

  drawSpeedQuizStage25D(ctx) {
    const x = 782;
    const y = 170;
    const w = 186;
    const h = 64;
    const riserH = 14;

    ctx.save();
    // Stage floor shadow
    this.roundRect(ctx, x - 4, y + 16, w + 8, h + riserH + 6, 18);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fill();

    // 2.5D Wooden stage front riser
    this.roundRect(ctx, x, y + 12, w, h + riserH - 12, 15);
    ctx.fillStyle = '#b7791f';
    ctx.fill();
    ctx.strokeStyle = '#784c12';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Stage top deck
    this.roundRect(ctx, x, y, w, h, 15);
    ctx.fillStyle = '#f6be4f';
    ctx.fill();
    ctx.strokeStyle = '#b7791f';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Inner cream stage carpet
    this.roundRect(ctx, x + 10, y + 8, w - 20, h - 16, 10);
    ctx.fillStyle = '#fff9eb';
    ctx.fill();
    ctx.strokeStyle = '#f0cb75';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Front center stage step
    this.roundRect(ctx, x + w / 2 - 26, y + h + 4, 52, 12, 4);
    ctx.fillStyle = '#d69e2e';
    ctx.fill();
    ctx.strokeStyle = '#784c12';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 2.5D Quiz Host Podium & Buzzer in center of stage
    const px = x + w / 2 - 20;
    const py = y + 12;
    this.roundRect(ctx, px, py + 8, 40, 28, 6);
    ctx.fillStyle = '#92400e';
    ctx.fill();
    this.roundRect(ctx, px - 2, py, 44, 15, 5);
    ctx.fillStyle = '#d97706';
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Glowing red quiz buzzer button + tiny mic
    ctx.beginPath();
    ctx.arc(x + w / 2, py + 7, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Warm stage floor lamps on left and right
    for (const lx of [x + 24, x + w - 24]) {
      ctx.beginPath();
      ctx.arc(lx, y + 28, 9, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx, y + 28, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
    }
    ctx.restore();
  }

  drawScrambleTable25D(ctx) {
    const x = 164;
    const y = 536;
    const w = 162;
    const h = 58;
    const edgeH = 13;

    ctx.save();
    // Floor shadow
    this.roundRect(ctx, x - 4, y + 16, w + 8, h + edgeH + 8, 18);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fill();

    // Table legs
    ctx.fillStyle = '#5b3e31';
    ctx.fillRect(x + 12, y + h + edgeH - 3, 8, 9);
    ctx.fillRect(x + w - 20, y + h + edgeH - 3, 8, 9);

    // 2.5D Front edge (warm walnut + lavender trim)
    this.roundRect(ctx, x, y + 12, w, h + edgeH - 12, 15);
    ctx.fillStyle = '#7e5bef';
    ctx.fill();
    ctx.strokeStyle = '#5b21b6';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Tabletop
    this.roundRect(ctx, x, y, w, h, 15);
    ctx.fillStyle = '#b39bfa';
    ctx.fill();
    ctx.strokeStyle = '#6d28d9';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Inner craft mat on table
    this.roundRect(ctx, x + 10, y + 8, w - 20, h - 16, 9);
    ctx.fillStyle = '#f5f3ff';
    ctx.fill();

    // Scattered 3D Scrabble tiles
    const tiles = [
      { ch: 'S', tx: x + 22, ty: y + 16 },
      { ch: 'T', tx: x + 46, ty: y + 25 },
      { ch: 'A', tx: x + 70, ty: y + 14 },
      { ch: 'R', tx: x + 94, ty: y + 24 },
    ];
    for (const t of tiles) {
      this.roundRect(ctx, t.tx, t.ty + 2.5, 19, 19, 4);
      ctx.fillStyle = '#d6bcfa';
      ctx.fill();
      this.roundRect(ctx, t.tx, t.ty, 19, 18, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#5b21b6';
      ctx.font = '800 10.5px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.ch, t.tx + 9.5, t.ty + 9.5);
    }

    // Small stack of colorful notebooks & mug on right side
    this.roundRect(ctx, x + 124, y + 14, 20, 15, 3);
    ctx.fillStyle = '#f472b6';
    ctx.fill();
    this.roundRect(ctx, x + 122, y + 11, 20, 15, 3);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    this.drawMiniCoffeeMug(ctx, x + 134, y + 40);
    ctx.restore();
  }

  drawLeaderboardKiosk25D(ctx) {
    const x = 502;
    const y = 304;
    const w = 116;
    const h = 62;
    const baseH = 14;

    ctx.save();
    // Floor shadow
    this.roundRect(ctx, x - 6, y + 18, w + 12, h + baseH + 8, 18);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.18)';
    ctx.fill();

    // 2.5D Stepped Mahogany & Brass Pedestal Base
    this.roundRect(ctx, x, y + 14, w, h + baseH - 14, 14);
    ctx.fillStyle = '#9a3412';
    ctx.fill();
    ctx.strokeStyle = '#6c210a';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Pedestal top deck
    this.roundRect(ctx, x, y + 6, w, h - 6, 14);
    ctx.fillStyle = '#ea6a47';
    ctx.fill();
    ctx.strokeStyle = '#9a3412';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Upright 2.5D Digital Ranking Board mounted on pedestal
    this.roundRect(ctx, x + 10, y - 10, w - 20, 52, 10);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#f59e0b';
    ctx.stroke();

    // Golden podium bars inside screen (2nd, 1st, 3rd)
    ctx.fillStyle = '#94a3b8'; // Silver 2nd
    ctx.fillRect(x + 26, y + 18, 16, 16);
    ctx.fillStyle = '#fbbf24'; // Gold 1st
    ctx.fillRect(x + 48, y + 9, 20, 25);
    ctx.fillStyle = '#d97706'; // Bronze 3rd
    ctx.fillRect(x + 74, y + 22, 16, 12);

    // Trophy emblem at top of 1st bar
    ctx.font = '15px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏆', x + w / 2, y + 2);

    // Brass trim plaque on front face
    this.roundRect(ctx, x + w / 2 - 22, y + h + 2, 44, 7, 3);
    ctx.fillStyle = '#fcd34d';
    ctx.fill();
    ctx.restore();
  }

  drawStudyAlcoveDesk(ctx, x, y, w, h) {
    ctx.save();
    // Shadow
    this.roundRect(ctx, x - 2, y + 10, w + 4, h + 10, 10);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.13)';
    ctx.fill();

    // Legs & 2.5D front panel
    ctx.fillStyle = '#6b4728';
    ctx.fillRect(x + 6, y + h, 6, 8);
    ctx.fillRect(x + w - 12, y + h, 6, 8);

    this.roundRect(ctx, x, y + 8, w, h - 2, 9);
    ctx.fillStyle = '#9a683b';
    ctx.fill();

    // Tabletop
    this.roundRect(ctx, x, y, w, h - 8, 9);
    ctx.fillStyle = '#d5a16c';
    ctx.fill();
    ctx.strokeStyle = '#85562d';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    this.drawMiniLaptop(ctx, x + 12, y + 7);
    this.drawMiniOpenBook(ctx, x + 52, y + 9);
    this.drawMiniCoffeeMug(ctx, x + 78, y + 22);
    ctx.restore();
  }

  drawTowerDirectionSign25D(ctx, x, y) {
    ctx.save();
    // Ground shadow
    ctx.beginPath();
    ctx.ellipse(x, y + 26, 18, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
    ctx.fill();

    // Wooden post
    ctx.fillStyle = '#6b4728';
    ctx.fillRect(x - 3.5, y - 4, 7, 30);
    ctx.strokeStyle = '#432814';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x - 3.5, y - 4, 7, 30);

    // Arrow-shaped signpost board pointing right toward Dungeon Tower
    ctx.beginPath();
    ctx.moveTo(x - 42, y - 16);
    ctx.lineTo(x + 34, y - 16);
    ctx.lineTo(x + 48, y - 4);
    ctx.lineTo(x + 34, y + 8);
    ctx.lineTo(x - 42, y + 8);
    ctx.closePath();
    ctx.fillStyle = '#7c2d12';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#fef3c7';
    ctx.font = '800 9.5px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏰 TOWER →', x + 1, y - 4);
    ctx.restore();
  }

  drawCourtyardBrazier25D(ctx, x, y) {
    ctx.save();
    const flicker = Math.sin(this.elapsed * 8.5 + y * 0.1) * 1.8;

    // Warm ground glow
    const glow = ctx.createRadialGradient(x, y - 4, 4, x, y - 4, 42 + flicker * 2);
    glow.addColorStop(0, 'rgba(251, 146, 60, 0.42)');
    glow.addColorStop(0.55, 'rgba(245, 158, 11, 0.16)');
    glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - 4, 44, 0, Math.PI * 2);
    ctx.fill();

    // Stone pedestal base
    ctx.beginPath();
    ctx.ellipse(x, y + 12, 14, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fill();

    this.roundRect(ctx, x - 9, y - 2, 18, 14, 4);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Iron fire bowl
    ctx.beginPath();
    ctx.ellipse(x, y - 3, 12, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Layered animated flame
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 3);
    ctx.quadraticCurveTo(x - 4, y - 16 - flicker, x, y - 21 - flicker);
    ctx.quadraticCurveTo(x + 4, y - 16 - flicker, x + 7, y - 3);
    ctx.closePath();
    ctx.fillStyle = '#f97316';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x - 3.5, y - 3);
    ctx.quadraticCurveTo(x, y - 13 - flicker * 0.7, x + 3.5, y - 3);
    ctx.closePath();
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.restore();
  }

  drawDungeonTower25D(ctx, x, y, w, h) {
    ctx.save();
    const cx = x + w / 2;
    const baseY = y + h;
    const pulse = 0.72 + Math.sin(this.elapsed * 3.4) * 0.24;
    const flicker = Math.sin(this.elapsed * 9.2) * 1.6;
    const floatY = Math.sin(this.elapsed * 2.8) * 4;

    // 1. Animated arcane ground aura + deep drop shadow
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 6, w * 0.62, 22, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(cx, baseY + 4, w * 0.58 + Math.sin(this.elapsed * 2.5) * 4, 19, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(251, 191, 36, ${0.38 * pulse})`;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 2. Wide Stepped Stone Foundation Dais
    this.roundRect(ctx, x - 12, baseY - 14, w + 24, 24, 9);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 3. Story 1 (Ground Fortified Keep: wide stone walls + gate)
    const s1X = x + 6;
    const s1Y = y + 146;
    const s1W = w - 12;
    const s1H = h - 146;
    this.roundRect(ctx, s1X, s1Y, s1W, s1H, 8);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Side shadow bevel on Story 1 for 2.5D depth
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fillRect(s1X + s1W - 22, s1Y + 2, 20, s1H - 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(s1X + 2, s1Y + 2, 16, s1H - 4);

    // Masonry brick courses on Story 1
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.lineWidth = 1.2;
    for (let by = s1Y + 22; by < baseY - 10; by += 20) {
      ctx.beginPath();
      ctx.moveTo(s1X + 4, by);
      ctx.lineTo(s1X + s1W - 4, by);
      ctx.stroke();
    }

    // Story 1 Battlement Ledge
    this.roundRect(ctx, s1X - 6, s1Y - 8, s1W + 12, 12, 4);
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 4. Story 2 (Middle Keep with Arched Windows & Crimson-Gold Banners)
    const s2X = x + 22;
    const s2Y = y + 72;
    const s2W = w - 44;
    const s2H = 74;
    this.roundRect(ctx, s2X, s2Y, s2W, s2H, 6);
    ctx.fillStyle = '#526074';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Story 2 depth shading
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fillRect(s2X + s2W - 18, s2Y + 2, 16, s2H - 4);

    // Glowing Gothic arched windows on Story 2
    for (const wx of [cx - 32, cx, cx + 32]) {
      ctx.beginPath();
      ctx.moveTo(wx - 7, s2Y + 42);
      ctx.lineTo(wx - 7, s2Y + 24);
      ctx.quadraticCurveTo(wx, s2Y + 14, wx + 7, s2Y + 24);
      ctx.lineTo(wx + 7, s2Y + 42);
      ctx.closePath();
      ctx.fillStyle = `rgba(251, 191, 36, ${0.78 * pulse})`;
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Hanging crimson & gold banners flanking Story 2
    for (const bx of [s2X + 9, s2X + s2W - 21]) {
      ctx.beginPath();
      ctx.moveTo(bx, s2Y + 12);
      ctx.lineTo(bx + 12, s2Y + 12);
      ctx.lineTo(bx + 12, s2Y + 52);
      ctx.lineTo(bx + 6, s2Y + 44);
      ctx.lineTo(bx, s2Y + 52);
      ctx.closePath();
      ctx.fillStyle = '#b91c1c';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Story 2 Battlement Ledge
    this.roundRect(ctx, s2X - 5, s2Y - 8, s2W + 10, 11, 4);
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 5. Story 3 (Upper Spire Crown + Crenellations + Floating Arcane Beacon)
    const s3X = x + 42;
    const s3Y = y + 18;
    const s3W = w - 84;
    const s3H = 54;
    this.roundRect(ctx, s3X, s3Y, s3W, s3H, 5);
    ctx.fillStyle = '#5c6b80';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Crenellated roof battlements (merlons)
    const merlonW = 14;
    for (let mx = s3X - 4; mx <= s3X + s3W - 10; mx += 22) {
      this.roundRect(ctx, mx, s3Y - 10, merlonW, 13, 3);
      ctx.fillStyle = '#64748b';
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Spire center emblem window
    ctx.beginPath();
    ctx.arc(cx, s3Y + 28, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#1e1b4b';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, s3Y + 28, 5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(253, 224, 71, ${pulse})`;
    ctx.fill();

    // Floating Arcane Beacon Crystal above Tower Crown
    const crystalY = s3Y - 22 + floatY;
    const beaconGlow = ctx.createRadialGradient(cx, crystalY, 2, cx, crystalY, 22);
    beaconGlow.addColorStop(0, `rgba(253, 224, 71, ${0.65 * pulse})`);
    beaconGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = beaconGlow;
    ctx.beginPath();
    ctx.arc(cx, crystalY, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx, crystalY - 11);
    ctx.lineTo(cx + 8, crystalY);
    ctx.lineTo(cx, crystalY + 11);
    ctx.lineTo(cx - 8, crystalY);
    ctx.closePath();
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 6. Grand Glowing Portal Gate on Ground Floor
    const gateW = 76;
    const gateH = 74;
    const gx = cx - gateW / 2;
    const gy = baseY - gateH;

    // Stone gate arch frame
    ctx.beginPath();
    ctx.moveTo(gx - 8, baseY);
    ctx.lineTo(gx - 8, gy + 28);
    ctx.quadraticCurveTo(gx - 8, gy - 6, cx, gy - 6);
    ctx.quadraticCurveTo(gx + gateW + 8, gy - 6, gx + gateW + 8, gy + 28);
    ctx.lineTo(gx + gateW + 8, baseY);
    ctx.closePath();
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Inner swirling portal vortex
    ctx.beginPath();
    ctx.moveTo(gx, baseY);
    ctx.lineTo(gx, gy + 30);
    ctx.quadraticCurveTo(gx, gy + 4, cx, gy + 4);
    ctx.quadraticCurveTo(gx + gateW, gy + 4, gx + gateW, gy + 30);
    ctx.lineTo(gx + gateW, baseY);
    ctx.closePath();

    const vortexGrad = ctx.createRadialGradient(cx, gy + 42, 5, cx, gy + 42, 46);
    vortexGrad.addColorStop(0, `rgba(254, 240, 138, ${0.95 * pulse})`);
    vortexGrad.addColorStop(0.42, `rgba(220, 38, 38, ${0.9 * pulse})`);
    vortexGrad.addColorStop(0.8, '#312e81');
    vortexGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = vortexGrad;
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Rotating arcane ring inside portal
    ctx.save();
    ctx.translate(cx, gy + 42);
    ctx.rotate(this.elapsed * 1.4);
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(254, 243, 199, ${0.65 * pulse})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 7. Twin Flickering Wall Torches Flanking the Gate
    for (const tx of [gx - 18, gx + gateW + 18]) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(tx - 3, gy + 26, 6, 13);

      ctx.beginPath();
      ctx.arc(tx, gy + 22, 13 + flicker * 0.7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(251, 146, 60, 0.34)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(tx - 4.5, gy + 26);
      ctx.quadraticCurveTo(tx, gy + 12 - flicker, tx + 4.5, gy + 26);
      ctx.closePath();
      ctx.fillStyle = '#fb923c';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(tx, gy + 23, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
    }

    ctx.restore();
  }

  // 2.5D Lexicon Library Pavilion (bottom-left of Dungeon Tower Courtyard)
  drawLexiconLibrary25D(ctx, x, y, w, h) {
    ctx.save();
    const cx = x + w / 2;
    const baseY = y + h;
    const pulse = 0.78 + Math.sin(this.elapsed * 2.8) * 0.2;

    // 1. Soft ground shadow + subtle violet-gold scholar aura
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 5, w * 0.56, 14, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.fill();

    // 2. Stepped stone dais base
    this.roundRect(ctx, x - 6, baseY - 10, w + 12, 16, 6);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Stone entry step in front of doorway
    this.roundRect(ctx, cx - 22, baseY + 1, 44, 7, 3);
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 3. Main Library Walls (warm stone-cream facade with 2.5D depth bevel)
    const wallX = x + 6;
    const wallY = y + 36;
    const wallW = w - 12;
    const wallH = h - 42;
    this.roundRect(ctx, wallX, wallY, wallW, wallH, 5);
    ctx.fillStyle = '#e7dcc8';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.1;
    ctx.stroke();

    // Side shading & timber corner pilasters
    ctx.fillStyle = 'rgba(30, 41, 59, 0.14)';
    ctx.fillRect(wallX + wallW - 14, wallY + 2, 12, wallH - 4);
    ctx.fillStyle = '#5c3d24';
    ctx.fillRect(wallX + 1, wallY + 1, 6, wallH - 2);
    ctx.fillRect(wallX + wallW - 7, wallY + 1, 6, wallH - 2);

    // Horizontal timber beam under eaves
    ctx.fillStyle = '#6b4728';
    ctx.fillRect(wallX - 2, wallY, wallW + 4, 6);
    ctx.strokeStyle = '#3b2412';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(wallX - 2, wallY, wallW + 4, 6);

    // 4. Arched Oak Double Doors (center)
    const doorW = 30;
    const doorH = 38;
    const dx = cx - doorW / 2;
    const dy = baseY - doorH - 5;

    ctx.beginPath();
    ctx.moveTo(dx - 3, baseY - 5);
    ctx.lineTo(dx - 3, dy + 13);
    ctx.quadraticCurveTo(dx - 3, dy - 2, cx, dy - 2);
    ctx.quadraticCurveTo(dx + doorW + 3, dy - 2, dx + doorW + 3, dy + 13);
    ctx.lineTo(dx + doorW + 3, baseY - 5);
    ctx.closePath();
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(dx, baseY - 5);
    ctx.lineTo(dx, dy + 13);
    ctx.quadraticCurveTo(dx, dy + 2, cx, dy + 2);
    ctx.quadraticCurveTo(dx + doorW, dy + 2, dx + doorW, dy + 13);
    ctx.lineTo(dx + doorW, baseY - 5);
    ctx.closePath();
    ctx.fillStyle = '#7c4a21';
    ctx.fill();
    ctx.strokeStyle = '#3b2412';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Door center seam & brass handles
    ctx.beginPath();
    ctx.moveTo(cx, dy + 3);
    ctx.lineTo(cx, baseY - 5);
    ctx.strokeStyle = '#3b2412';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(cx - 4, dy + 21, 1.8, 0, Math.PI * 2);
    ctx.arc(cx + 4, dy + 21, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // 5. Warm Glowing Arched Library Windows (flanking doors)
    for (const wx of [wallX + 20, wallX + wallW - 20]) {
      const wy = wallY + 20;
      ctx.beginPath();
      ctx.moveTo(wx - 8, wy + 24);
      ctx.lineTo(wx - 8, wy + 9);
      ctx.quadraticCurveTo(wx, wy - 1, wx + 8, wy + 9);
      ctx.lineTo(wx + 8, wy + 24);
      ctx.closePath();
      ctx.fillStyle = `rgba(253, 224, 71, ${0.76 * pulse})`;
      ctx.fill();
      ctx.strokeStyle = '#4c1d95';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Window mullion cross
      ctx.beginPath();
      ctx.moveTo(wx, wy + 2);
      ctx.lineTo(wx, wy + 24);
      ctx.moveTo(wx - 7, wy + 14);
      ctx.lineTo(wx + 7, wy + 14);
      ctx.strokeStyle = 'rgba(76, 29, 149, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Window sill
      ctx.fillStyle = '#64748b';
      ctx.fillRect(wx - 10, wy + 24, 20, 3.5);
    }

    // 6. Pitched Indigo/Violet Shingled Roof with Gold Trim
    const roofTopY = y - 10;
    const roofEaveY = wallY + 4;
    ctx.beginPath();
    ctx.moveTo(x - 6, roofEaveY);
    ctx.lineTo(cx, roofTopY);
    ctx.lineTo(x + w + 6, roofEaveY);
    ctx.closePath();
    const roofGrad = ctx.createLinearGradient(x, roofTopY, x + w, roofEaveY);
    roofGrad.addColorStop(0, '#5b21b6');
    roofGrad.addColorStop(0.55, '#4c1d95');
    roofGrad.addColorStop(1, '#312e81');
    ctx.fillStyle = roofGrad;
    ctx.fill();
    ctx.strokeStyle = '#1e1b4b';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Gold roof ridge & gable trim
    ctx.beginPath();
    ctx.moveTo(x - 4, roofEaveY);
    ctx.lineTo(cx, roofTopY + 1);
    ctx.lineTo(x + w + 4, roofEaveY);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subtle shingle lines on roof
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.1;
    for (let row = 1; row <= 3; row++) {
      const t = row / 4;
      const ry = roofTopY + (roofEaveY - roofTopY) * t;
      const halfSpan = (w / 2 + 3) * t;
      ctx.beginPath();
      ctx.moveTo(cx - halfSpan + 6, ry);
      ctx.lineTo(cx + halfSpan - 6, ry);
      ctx.stroke();
    }

    // 7. Gable Open-Book Crest Emblem
    const emblemY = roofTopY + 28;
    ctx.beginPath();
    ctx.arc(cx, emblemY, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#1e1b4b';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Stylized open book pages inside crest
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.moveTo(cx, emblemY - 3);
    ctx.quadraticCurveTo(cx - 5, emblemY - 6, cx - 8, emblemY - 3);
    ctx.lineTo(cx - 8, emblemY + 5);
    ctx.quadraticCurveTo(cx - 4, emblemY + 3, cx, emblemY + 6);
    ctx.quadraticCurveTo(cx + 4, emblemY + 3, cx + 8, emblemY + 5);
    ctx.lineTo(cx + 8, emblemY - 3);
    ctx.quadraticCurveTo(cx + 5, emblemY - 6, cx, emblemY - 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 8. Hanging warm lantern above doorway
    const lanternY = dy - 1;
    const glow = ctx.createRadialGradient(cx, lanternY, 1, cx, lanternY, 15);
    glow.addColorStop(0, `rgba(253, 224, 71, ${0.55 * pulse})`);
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, lanternY, 15, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, lanternY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  // 2.5D Sofa with Throw Pillows (Horizontal facing down)
  drawSofaHorizontal25D(ctx, x, y, w, h) {
    ctx.save();
    // Floor shadow
    this.roundRect(ctx, x - 4, y + 12, w + 8, h + 8, 14);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fill();

    // Wooden feet
    ctx.fillStyle = '#5c3d24';
    ctx.fillRect(x + 8, y + h - 1, 6, 5);
    ctx.fillRect(x + w - 14, y + h - 1, 6, 5);

    // Seat front vertical thickness
    this.roundRect(ctx, x + 8, y + 18, w - 16, h - 16, 9);
    ctx.fillStyle = '#b8533c';
    ctx.fill();

    // Plush seat cushions (2 segments)
    this.roundRect(ctx, x + 10, y + 13, w - 20, h - 19, 8);
    ctx.fillStyle = '#e07458';
    ctx.fill();
    ctx.strokeStyle = '#a84832';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 14);
    ctx.lineTo(x + w / 2, y + h - 2);
    ctx.stroke();

    // Tall 2.5D backrest
    this.roundRect(ctx, x + 4, y, w - 8, 18, 8);
    ctx.fillStyle = '#c95d43';
    ctx.fill();
    ctx.strokeStyle = '#993f29';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Backrest top highlight
    this.roundRect(ctx, x + 10, y + 2.5, w - 20, 4, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fill();

    // Rolled 2.5D armrests
    this.roundRect(ctx, x, y + 8, 15, h - 9, 7);
    ctx.fillStyle = '#c95d43';
    ctx.fill();
    ctx.strokeStyle = '#993f29';
    ctx.stroke();

    this.roundRect(ctx, x + w - 15, y + 8, 15, h - 9, 7);
    ctx.fillStyle = '#c95d43';
    ctx.fill();
    ctx.strokeStyle = '#993f29';
    ctx.stroke();

    // Cozy angled throw pillows (`gối tựa`)
    this.drawThrowPillow(ctx, x + 28, y + 19, '#fcd34d', '#d97706', -0.18);
    this.drawThrowPillow(ctx, x + 52, y + 20, '#fef3c7', '#b45309', 0.12);
    this.drawThrowPillow(ctx, x + w - 32, y + 19, '#a7f3d0', '#059669', 0.2);
    ctx.restore();
  }

  // 2.5D Loveseat Sofa with Throw Pillows (Vertical facing left)
  drawSofaVertical25D(ctx, x, y, w, h) {
    ctx.save();
    // Shadow
    this.roundRect(ctx, x - 3, y + 8, w + 8, h + 6, 14);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fill();

    // Seat base & front thickness
    this.roundRect(ctx, x, y + 8, w - 10, h - 12, 9);
    ctx.fillStyle = '#c58b3c';
    ctx.fill();

    this.roundRect(ctx, x + 1, y + 6, w - 12, h - 18, 8);
    ctx.fillStyle = '#eab869';
    ctx.fill();
    ctx.strokeStyle = '#b7791f';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Cushion seam
    ctx.beginPath();
    ctx.moveTo(x + 2, y + h / 2 - 2);
    ctx.lineTo(x + w - 12, y + h / 2 - 2);
    ctx.stroke();

    // Right tall backrest
    this.roundRect(ctx, x + w - 15, y + 2, 15, h - 4, 7);
    ctx.fillStyle = '#d69e49';
    ctx.fill();
    ctx.strokeStyle = '#9c6821';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Top & bottom armrests
    this.roundRect(ctx, x, y, w - 4, 13, 6);
    ctx.fillStyle = '#d69e49';
    ctx.fill();
    ctx.strokeStyle = '#9c6821';
    ctx.stroke();

    this.roundRect(ctx, x, y + h - 14, w - 4, 14, 6);
    ctx.fillStyle = '#d69e49';
    ctx.fill();
    ctx.strokeStyle = '#9c6821';
    ctx.stroke();

    // Throw pillows
    this.drawThrowPillow(ctx, x + w - 21, y + 24, '#fffbeb', '#d97706', 0.22);
    this.drawThrowPillow(ctx, x + w - 21, y + h - 26, '#fed7aa', '#ea580c', -0.2);
    ctx.restore();
  }

  drawThrowPillow(ctx, cx, cy, fill, stroke, angle) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    this.roundRect(ctx, -9, -7, 18, 14, 5);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  drawLoungeCoffeeTable25D(ctx, x, y, w, h) {
    ctx.save();
    // Shadow
    this.roundRect(ctx, x - 3, y + 10, w + 6, h + 8, 14);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.15)';
    ctx.fill();

    // Wooden legs
    ctx.fillStyle = '#6b4728';
    ctx.fillRect(x + 8, y + h - 2, 6, 7);
    ctx.fillRect(x + w - 14, y + h - 2, 6, 7);

    // 2.5D Front apron
    this.roundRect(ctx, x, y + 8, w, h - 6, 12);
    ctx.fillStyle = '#9c6b3f';
    ctx.fill();

    // Tabletop
    this.roundRect(ctx, x, y, w, h - 8, 12);
    ctx.fillStyle = '#d29d6a';
    ctx.fill();
    ctx.strokeStyle = '#7c532f';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Magazine/book + steaming coffee cup + small plant coaster
    this.drawMiniOpenBook(ctx, x + 14, y + 8);
    this.drawMiniCoffeeMug(ctx, x + 56, y + 16);
    this.drawMiniCoffeeMug(ctx, x + 70, y + 23);

    // Subtle floor label on lounge rug below coffee table
    ctx.fillStyle = '#2d6a5b';
    ctx.font = '700 11.5px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🛋️ Sofa Lounge', x + w / 2 + 6, y + h + 48);
    ctx.restore();
  }

  // 2.5D Multi-shelf Bookshelf packed with colorful books
  drawBookshelf25D(ctx, x, y, w, h) {
    ctx.save();
    // Floor shadow
    this.roundRect(ctx, x - 3, y + 10, w + 6, h, 8);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.17)';
    ctx.fill();

    // Back & front 2.5D bookcase cabinet
    this.roundRect(ctx, x, y + 8, w, h - 8, 5);
    ctx.fillStyle = '#7c522e';
    ctx.fill();
    ctx.strokeStyle = '#52341b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Top oak crown surface
    this.roundRect(ctx, x - 2, y, w + 4, 12, 4);
    ctx.fillStyle = '#b88352';
    ctx.fill();
    ctx.strokeStyle = '#5c3b1e';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Two dark recessed book shelves on the front elevation
    const shelfYs = [y + 13, y + 27];
    const bookPalette = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#eab308'];

    shelfYs.forEach((sy, sIdx) => {
      ctx.fillStyle = '#3e2714';
      ctx.fillRect(x + 5, sy, w - 10, 11);

      let bx = x + 7;
      let bIdx = sIdx * 3;
      while (bx < x + w - 13) {
        const bw = (bIdx % 3 === 0) ? 6 : 5;
        const bh = 8 + (bIdx % 2) * 2;
        ctx.fillStyle = bookPalette[bIdx % bookPalette.length];
        ctx.fillRect(bx, sy + (11 - bh), bw, bh);
        // Tiny spine stripe
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(bx + 1, sy + (11 - bh) + 2, bw - 2, 1.2);
        bx += bw + 1.5;
        bIdx++;
      }
    });
    ctx.restore();
  }

  // 2.5D Multi-layered Potted Plant with soft shadow
  drawPottedPlant25D(ctx, x, y, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Soft blurred-style dual ground shadow under pot & leaves
    ctx.beginPath();
    ctx.ellipse(2, 11, 22, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20, 35, 25, 0.14)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 10, 14, 6.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20, 35, 25, 0.16)';
    ctx.fill();

    // 2.5D Tapered Terracotta Pot body
    ctx.beginPath();
    ctx.moveTo(-12, -1);
    ctx.lineTo(12, -1);
    ctx.lineTo(9.5, 12);
    ctx.quadraticCurveTo(0, 15, -9.5, 12);
    ctx.closePath();
    ctx.fillStyle = '#c46d45';
    ctx.fill();
    ctx.strokeStyle = '#8c4627';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Pot upper rim collar
    this.roundRect(ctx, -14, -5, 28, 6, 3);
    ctx.fillStyle = '#d98258';
    ctx.fill();
    ctx.strokeStyle = '#8c4627';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Dark soil inside rim
    ctx.beginPath();
    ctx.ellipse(0, -4, 10.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#4a3525';
    ctx.fill();

    // Multi-layered lush foliage canopy (back dark leaves -> mid vibrant -> top sun-kissed leaves)
    const leafClusters = [
      { lx: -13, ly: -10, rx: 9, ry: 6, rot: -0.5, c: '#276e42' },
      { lx: 13, ly: -10, rx: 9, ry: 6, rot: 0.5, c: '#276e42' },
      { lx: -9, ly: -18, rx: 9.5, ry: 6.5, rot: -0.3, c: '#2f8550' },
      { lx: 10, ly: -17, rx: 9.5, ry: 6.5, rot: 0.35, c: '#2f8550' },
      { lx: 0, ly: -22, rx: 8.5, ry: 9.5, rot: 0, c: '#389e5f' },
      { lx: -7, ly: -9, rx: 8.5, ry: 5.5, rot: 0.25, c: '#3da866' },
      { lx: 7, ly: -8, rx: 8.5, ry: 5.5, rot: -0.25, c: '#3da866' },
      { lx: -2, ly: -14, rx: 8, ry: 6, rot: -0.15, c: '#54c47d' },
      { lx: 4, ly: -15, rx: 7, ry: 5.2, rot: 0.2, c: '#6fd694' },
    ];

    for (const lf of leafClusters) {
      ctx.save();
      ctx.translate(lf.lx, lf.ly);
      ctx.rotate(lf.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, lf.rx, lf.ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = lf.c;
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 60, 35, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  // Tabletop micro-props (laptop, open book, steaming coffee mug)
  drawMiniLaptop(ctx, x, y) {
    ctx.save();
    // Keyboard base
    this.roundRect(ctx, x, y + 10, 24, 12, 3);
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillRect(x + 3, y + 12, 18, 6);

    // Angled glowing screen
    this.roundRect(ctx, x + 1, y, 22, 12, 3);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    this.roundRect(ctx, x + 3, y + 2, 18, 8, 1.5);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    // Tiny code/text lines on laptop screen
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(x + 5, y + 4, 10, 1.5);
    ctx.fillRect(x + 5, y + 7, 13, 1.5);
    ctx.restore();
  }

  drawMiniOpenBook(ctx, x, y) {
    ctx.save();
    // Cover
    this.roundRect(ctx, x - 1, y + 1, 24, 16, 2.5);
    ctx.fillStyle = '#1e40af';
    ctx.fill();
    // Left & right pages
    this.roundRect(ctx, x, y, 11, 15, 2);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();
    this.roundRect(ctx, x + 11, y, 11, 15, 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    // Spine & text lines
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x + 10.5, y + 1, 1, 13);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x + 2.5, y + 4, 6, 1.2);
    ctx.fillRect(x + 2.5, y + 7, 6, 1.2);
    ctx.fillRect(x + 13.5, y + 4, 6, 1.2);
    ctx.fillRect(x + 13.5, y + 7, 5, 1.2);
    // Red bookmark ribbon
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(x + 10, y + 12, 2, 6);
    ctx.restore();
  }

  drawMiniCoffeeMug(ctx, cx, cy) {
    ctx.save();
    // Coaster/saucer
    ctx.beginPath();
    ctx.arc(cx, cy + 1, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#f1f5f9';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Mug handle
    ctx.beginPath();
    ctx.arc(cx + 4.5, cy, 2.5, -Math.PI / 2, Math.PI / 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Ceramic cup & dark espresso top
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#6f4e37';
    ctx.fill();

    // Gentle animated steam wisp
    const steamShift = Math.sin(this.elapsed * 3 + cx) * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 1, cy - 4);
    ctx.quadraticCurveTo(cx - 3 + steamShift, cy - 8, cx, cy - 11);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();
  }

  // ==========================================================================
  // CHIBI / PIXEL-INSPIRED 2D CHARACTERS WITH WALK ANIMATION & DIRECTIONAL EYES
  // ==========================================================================

  drawChibiCharacter(ctx, actor) {
    drawEquippedCharacter(ctx, {
      ...actor,
      elapsed: this.elapsed,
    });
  }

  _legacyDrawChibiCharacter(ctx, actor) {
    const stride = actor.moving ? Math.sin(actor.walkPhase) : 0;
    const bob = actor.moving
      ? Math.abs(Math.sin(actor.walkPhase)) * 3.2
      : Math.sin(this.elapsed * 2.3 + (actor.idleSeed || 0)) * 0.7;

    const x = actor.x;
    const feetY = actor.y + 14;
    const fx = typeof actor.facingX === 'number' ? actor.facingX : 0;
    const fy = typeof actor.facingY === 'number' ? actor.facingY : 1;
    const facingBack = fy < -0.62 && Math.abs(fx) < 0.58;

    const outfit = normalizeOutfit(actor.outfit);
    const outfitMeta = AVATAR_OUTFITS.find((o) => o.id === outfit);

    const hairHash = hashString(`${actor.name || ''}_${outfit}`);
    const hairPalette = HAIR_PALETTES[hairHash % HAIR_PALETTES.length];
    const hairStyle =
      outfitMeta?.hairStyle !== undefined
        ? outfitMeta.hairStyle
        : ICON_TO_HAIRSTYLE[actor.icon] !== undefined
          ? ICON_TO_HAIRSTYLE[actor.icon]
          : hairHash % 6;

    const shirtMain = actor.color || '#2F855A';
    const shirtDark = shadeHex(shirtMain, -32);
    const shirtLight = shadeHex(shirtMain, 26);

    ctx.save();
    if (actor.inMatch) {
      ctx.globalAlpha = 0.82;
    }

    // 1. Soft elliptical ground shadow under feet
    const shadowScale = 1 - (actor.moving ? Math.abs(stride) * 0.08 : 0);
    ctx.beginPath();
    ctx.ellipse(x, feetY + 1, 14.5 * shadowScale, 6 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fill();

    // Subtle glowing floor ring under local player so you always spot yourself easily
    if (actor.isPlayer) {
      ctx.beginPath();
      ctx.ellipse(x, feetY + 1, 18, 7.8, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(47, 133, 90, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 2. Animated Chibi Legs & Shoes (alternating swing & lift)
    const leftLift = stride > 0 ? stride * 3.2 : 0;
    const rightLift = stride < 0 ? -stride * 3.2 : 0;
    const leftShiftX = stride * 1.6;
    const rightShiftX = -stride * 1.6;

    const drawLeg = (lx, ly) => {
      // Trousers
      this.roundRect(ctx, lx - 3.6, ly - 9, 7.2, 7.5, 3);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Cute shoe with sole
      this.roundRect(ctx, lx - 4.2, ly - 3.5, 8.4, 4.6, 2.3);
      ctx.fillStyle = '#4a3525';
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    };

    drawLeg(x - 5 + leftShiftX, feetY - leftLift);
    drawLeg(x + 5 + rightShiftX, feetY - rightLift);

    // 3. Back Arm (drawn behind torso when turned sideways)
    const armSwing = stride * 3.6;
    const bodyY = actor.y - 1 - bob;

    const drawArm = (ax, ay, swingY) => {
      ctx.save();
      ctx.translate(ax, ay + swingY * 0.45);
      // Sleeve in player's chosen shirt color
      this.roundRect(ctx, -3.5, -5, 7, 10, 3.5);
      ctx.fillStyle = shirtMain;
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Cute chibi hand
      ctx.beginPath();
      ctx.arc(0, 5.2, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = '#fbd3b6';
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    };

    drawArm(x - 12, bodyY, -armSwing);
    drawArm(x + 12, bodyY, armSwing);

    // 4. Chibi Torso / Colored Shirt (`áo màu theo lựa chọn của người chơi`)
    this.roundRect(ctx, x - 10.5, bodyY - 7.5, 21, 16, 7);
    ctx.fillStyle = shirtMain;
    ctx.fill();

    // Lower shirt shading & top shoulder highlight
    ctx.save();
    ctx.clip();
    ctx.fillStyle = shirtDark;
    ctx.fillRect(x - 12, bodyY + 4, 24, 6);
    ctx.fillStyle = shirtLight;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x - 10, bodyY - 7.5, 20, 4);
    ctx.restore();

    // Torso outline
    this.roundRect(ctx, x - 10.5, bodyY - 7.5, 21, 16, 7);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Outfit-specific torso details
    if (!facingBack) {
      if (outfit === 'hoodie') {
        // Hoodie pocket & white drawstrings
        this.roundRect(ctx, x - 5.5, bodyY + 1, 11, 5.5, 2.5);
        ctx.fillStyle = shirtDark;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x - 2.5, bodyY - 6.5);
        ctx.lineTo(x - 2.5, bodyY - 1);
        ctx.moveTo(x + 2.5, bodyY - 6.5);
        ctx.lineTo(x + 2.5, bodyY - 1);
        ctx.stroke();
      } else if (outfit === 'shirt') {
        // Crisp white collar + dark tie
        ctx.beginPath();
        ctx.moveTo(x - 5.5, bodyY - 7);
        ctx.lineTo(x, bodyY - 2);
        ctx.lineTo(x + 5.5, bodyY - 7);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x - 1.3, bodyY - 3, 2.6, 8);
      } else if (outfit === 'tshirt') {
        // Sporty white chest stripe
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillRect(x - 9.5, bodyY - 1, 19, 3);
      } else if (outfit === 'jacket') {
        // Zip-up track jacket center zip + white shoulder piping
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, bodyY - 7);
        ctx.lineTo(x, bodyY + 7.5);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillRect(x - 9.5, bodyY - 6, 3, 12);
        ctx.fillRect(x + 6.5, bodyY - 6, 3, 12);
      } else if (outfit === 'aodai') {
        // Traditional Áo dài stand collar + long front flap
        this.roundRect(ctx, x - 4, bodyY - 8.5, 8, 3.5, 1.5);
        ctx.fillStyle = '#fef3c7';
        ctx.fill();
        this.roundRect(ctx, x - 6, bodyY + 4, 12, 7.5, 3);
        ctx.fillStyle = shirtMain;
        ctx.fill();
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      } else {
        // Clean collar for glasses / cap / crown
        ctx.beginPath();
        ctx.moveTo(x - 4.5, bodyY - 7);
        ctx.lineTo(x, bodyY - 3);
        ctx.lineTo(x + 4.5, bodyY - 7);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }

    // 5. Chibi Head, Hair & Directional Eyes
    const headX = x;
    const headY = actor.y - 18 - bob;
    const headW = 25;
    const headH = 22;

    // Back hair layer (for longer/puff hairstyles)
    this.drawHairBackLayer(ctx, headX, headY, headW, headH, hairStyle, hairPalette);

    // Side ears
    const lookX = Math.max(-3.4, Math.min(3.4, fx * 3.4));
    const lookY = Math.max(-1.2, Math.min(1.8, fy * 1.6));

    ctx.fillStyle = '#fad0b1';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(headX - headW / 2 + 0.5, headY + 1.5, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(headX + headW / 2 - 0.5, headY + 1.5, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rounded chibi head
    this.roundRect(ctx, headX - headW / 2, headY - headH / 2, headW, headH, 10.5);
    ctx.fillStyle = '#ffe1c6';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.65;
    ctx.stroke();

    if (facingBack) {
      // Full back-of-head hair coverage when walking UP
      this.roundRect(ctx, headX - headW / 2 - 0.5, headY - headH / 2 - 1, headW + 1, headH - 2, 10.5);
      ctx.fillStyle = hairPalette.main;
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Crown sheen highlight
      this.roundRect(ctx, headX - 7, headY - headH / 2 + 3, 14, 3.5, 2);
      ctx.fillStyle = hairPalette.light;
      ctx.fill();
    } else {
      // Rosy cheeks shifted slightly toward gaze direction
      ctx.fillStyle = 'rgba(244, 114, 182, 0.36)';
      ctx.beginPath();
      ctx.ellipse(headX - 6.8 + lookX * 0.65, headY + 4.2 + lookY * 0.3, 2.8, 1.6, 0, 0, Math.PI * 2);
      ctx.ellipse(headX + 6.8 + lookX * 0.65, headY + 4.2 + lookY * 0.3, 2.8, 1.6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Occasional natural blink
      const blinkCycle = (this.elapsed + (actor.idleSeed || 0) * 1.7) % 4.6;
      const isBlinking = blinkCycle > 4.46;

      const leftEyeX = headX - 4.7 + lookX;
      const rightEyeX = headX + 4.7 + lookX;
      const eyeY = headY + 1.2 + lookY;

      if (isBlinking) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(leftEyeX - 2, eyeY + 0.5);
        ctx.lineTo(leftEyeX + 2, eyeY + 0.5);
        ctx.moveTo(rightEyeX - 2, eyeY + 0.5);
        ctx.lineTo(rightEyeX + 2, eyeY + 0.5);
        ctx.stroke();
      } else {
        // 2 expressive chibi eyes directed toward movement vector
        for (const ex of [leftEyeX, rightEyeX]) {
          this.roundRect(ctx, ex - 1.85, eyeY - 2.5, 3.7, 5, 1.8);
          ctx.fillStyle = '#1e293b';
          ctx.fill();

          // Bright pupil catchlight shifted in gaze direction
          ctx.beginPath();
          ctx.arc(ex + Math.sign(fx || 0.4) * 0.55, eyeY - 0.9 + Math.min(0.6, fy * 0.4), 1.15, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }

      // Tiny happy smile
      ctx.beginPath();
      ctx.arc(headX + lookX * 0.75, headY + 5.1 + lookY * 0.35, 1.9, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.strokeStyle = '#7c4a32';
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Front Hair & Bangs (`kiểu tóc`)
      this.drawHairFrontLayer(ctx, headX, headY, headW, headH, hairStyle, hairPalette, shirtMain);

      // Cute Glasses accessory
      if (outfit === 'glasses') {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.6;
        ctx.fillStyle = 'rgba(224, 242, 254, 0.38)';
        for (const gx of [leftEyeX, rightEyeX]) {
          ctx.beginPath();
          ctx.arc(gx, eyeY + 0.3, 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(leftEyeX + 3.6, eyeY + 0.3);
        ctx.lineTo(rightEyeX - 3.6, eyeY + 0.3);
        ctx.stroke();
      }

      // Golden Crown accessory
      if (outfit === 'crown') {
        const cy = headY - headH / 2 - 2;
        ctx.beginPath();
        ctx.moveTo(headX - 7, cy + 1);
        ctx.lineTo(headX - 8, cy - 6);
        ctx.lineTo(headX - 3, cy - 2);
        ctx.lineTo(headX, cy - 8);
        ctx.lineTo(headX + 3, cy - 2);
        ctx.lineTo(headX + 8, cy - 6);
        ctx.lineTo(headX + 7, cy + 1);
        ctx.closePath();
        ctx.fillStyle = '#fbbf24';
        ctx.fill();
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  drawHairBackLayer(ctx, hx, hy, hw, hh, style, palette) {
    ctx.save();
    ctx.fillStyle = palette.dark;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;

    if (style === 1) {
      // Bob cut side/back volume
      this.roundRect(ctx, hx - hw / 2 - 2, hy - hh / 2 + 2, hw + 4, hh + 1, 10);
      ctx.fill();
      ctx.stroke();
    } else if (style === 2) {
      // Cute twin puffs/buns on top corners
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(hx + side * 10.5, hy - hh / 2 + 1, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = palette.main;
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawHairFrontLayer(ctx, hx, hy, hw, hh, style, palette, accentColor) {
    ctx.save();
    const topY = hy - hh / 2;

    // Upper hair cap across forehead
    ctx.beginPath();
    ctx.moveTo(hx - hw / 2 - 1, hy - 2);
    ctx.quadraticCurveTo(hx - hw / 2 - 1, topY - 3, hx, topY - 3);
    ctx.quadraticCurveTo(hx + hw / 2 + 1, topY - 3, hx + hw / 2 + 1, hy - 2);

    if (style === 0) {
      // Spiky parted fringe
      ctx.lineTo(hx + 8, hy - 4);
      ctx.lineTo(hx + 4, hy - 1.5);
      ctx.lineTo(hx, hy - 5);
      ctx.lineTo(hx - 4, hy - 1.5);
      ctx.lineTo(hx - 9, hy - 4.5);
    } else if (style === 1) {
      // Straight cute bangs + bob side locks
      ctx.lineTo(hx + hw / 2 - 1, hy + 4);
      ctx.lineTo(hx + 9, hy - 3.5);
      ctx.lineTo(hx - 9, hy - 3.5);
      ctx.lineTo(hx - hw / 2 + 1, hy + 4);
    } else if (style === 2) {
      // Center-parted soft curved bangs
      ctx.quadraticCurveTo(hx + 6, hy - 2, hx, hy - 5.5);
      ctx.quadraticCurveTo(hx - 6, hy - 2, hx - hw / 2 - 1, hy - 2);
    } else if (style === 3) {
      // Fluffy side-swept wave
      ctx.quadraticCurveTo(hx + 3, hy - 0.5, hx - 6, hy - 4.5);
      ctx.lineTo(hx - hw / 2 - 1, hy - 1);
    } else {
      // Neat side part
      ctx.lineTo(hx + 6, hy - 4.5);
      ctx.lineTo(hx + 3, hy - 6.5);
      ctx.lineTo(hx - 8, hy - 3);
    }
    ctx.closePath();
    ctx.fillStyle = palette.main;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.55;
    ctx.stroke();

    // Top hair sheen highlight
    ctx.beginPath();
    ctx.ellipse(hx - 2, topY + 2.2, 6.5, 1.8, -0.1, 0, Math.PI * 2);
    ctx.fillStyle = palette.light;
    ctx.fill();

    // Style 5 gets a cute matching beret/cap in player's chosen accent color
    if (style === 5) {
      ctx.beginPath();
      ctx.ellipse(hx, topY - 1, 13.5, 5.5, -0.06, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = accentColor;
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore();
  }

  // ==========================================================================
  // GAME-STYLE FLOATING WORLD UI (RINGS, GUIDE ARROWS, NAMEPLATES & BUBBLES)
  // ==========================================================================

  drawInteractionRing(ctx, zone, isInside) {
    let remoteInZoneCount = 0;
    for (const rp of this.remotePlayers.values()) {
      if (rp.zone === zone.id && !rp.inMatch) remoteInZoneCount++;
    }

    const pulse = (Math.sin(this.elapsed * 3.6) + 1) * 0.5;
    const baseR = zone.ringR;
    const outerR = baseR + 4 + pulse * 5;
    const hasSomeone = isInside || remoteInZoneCount > 0;

    ctx.save();
    // Soft radial glow inside activation zone
    const grad = ctx.createRadialGradient(
      zone.ringX,
      zone.ringY,
      baseR * 0.15,
      zone.ringX,
      zone.ringY,
      outerR + 6
    );
    grad.addColorStop(0, this.hexWithAlpha(zone.accent, isInside ? 0.3 : 0.14));
    grad.addColorStop(0.75, this.hexWithAlpha(zone.accent, isInside ? 0.22 : 0.09));
    grad.addColorStop(1, this.hexWithAlpha(zone.accent, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(zone.ringX, zone.ringY, outerR + 6, 0, Math.PI * 2);
    ctx.fill();

    // Crisp outer ring border (glowing double ring when player stands inside!)
    if (isInside) {
      ctx.beginPath();
      ctx.arc(zone.ringX, zone.ringY, outerR + 3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(zone.ringX, zone.ringY, isInside ? outerR + 1 : baseR, 0, Math.PI * 2);
    ctx.strokeStyle = hasSomeone
      ? zone.accent
      : this.hexWithAlpha(zone.accent, 0.52 + pulse * 0.28);
    ctx.lineWidth = isInside ? 3.2 : 2.2;
    if (!hasSomeone) ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Compact floor prompt badge at bottom arc of ring
    let ringLabel = isInside ? '✨ READY' : 'STEP IN';
    if (zone.id === 'lexicon-library') {
      const distToLib = Math.hypot(this.player.x - zone.ringX, this.player.y - zone.ringY);
      const isNearLib = distToLib <= zone.ringR + 44;
      ringLabel = isInside || isNearLib ? 'E / ENTER · OPEN' : 'CLICK / STEP IN';
    } else if (
      (zone.id === 'word-chain' || zone.id === 'word-scramble') &&
      remoteInZoneCount > 0 &&
      !isInside
    ) {
      ringLabel = `⚔️ ${remoteInZoneCount}/2 WAITING`;
    }

    ctx.font = '800 10px "Be Vietnam Pro", sans-serif';
    const tw = ctx.measureText(ringLabel).width + 16;
    const badgeY = zone.ringY + baseR - 2;
    this.roundRect(ctx, zone.ringX - tw / 2, badgeY - 9, tw, 18, 9);
    ctx.fillStyle = isInside ? zone.accent : 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = zone.accent;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = isInside ? '#ffffff' : zone.accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ringLabel, zone.ringX, badgeY + 0.5);
    ctx.restore();
  }

  drawZoneSignpost(ctx, zone, isInside) {
    let labelY = zone.obstacle.y - 32;
    if (zone.id === 'speed-quiz') labelY = 150;
    if (zone.id === 'word-scramble') labelY = zone.obstacle.y + zone.obstacle.h + 30;
    if (zone.id === 'leaderboard') labelY = 278;
    if (zone.id === 'quest-dungeon') labelY = 104;
    if (zone.id === 'lexicon-library') labelY = 532;

    ctx.save();
    const titleText = `${zone.icon} ${zone.shortTitle}`;
    ctx.font = '800 13px "Be Vietnam Pro", sans-serif';
    const textW = ctx.measureText(titleText).width;
    const pillW = textW + 24;
    const pillH = 27;

    // Signpost drop shadow
    this.roundRect(ctx, zone.x - pillW / 2, labelY - pillH / 2 + 2.5, pillW, pillH, 13.5);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.fill();

    // Signpost body (glows subtly when player is inside the zone!)
    this.roundRect(ctx, zone.x - pillW / 2, labelY - pillH / 2, pillW, pillH, 13.5);
    ctx.fillStyle = isInside ? '#ffffff' : 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.strokeStyle = isInside ? zone.accent : this.hexWithAlpha(zone.accent, 0.55);
    ctx.lineWidth = isInside ? 2.4 : 1.6;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(titleText, zone.x, labelY + 0.5);

    if (zone.status === 'soon') {
      const badgeY = labelY + 21;
      ctx.font = '700 10px "Be Vietnam Pro", sans-serif';
      const bw = 78;
      this.roundRect(ctx, zone.x - bw / 2, badgeY - 9, bw, 18, 9);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#92400e';
      ctx.fillText('Coming Soon', zone.x, badgeY + 0.5);
    }

    // Small animated guide arrow (`mũi tên chỉ dẫn nhỏ`) when standing inside activation ring!
    if (isInside) {
      const arrowBounce = Math.sin(this.elapsed * 6.5) * 3.5;
      const arrowX = zone.ringX;
      const arrowY = zone.ringY - zone.ringR - 8 + arrowBounce;

      ctx.beginPath();
      ctx.moveTo(arrowX - 7, arrowY - 6);
      ctx.lineTo(arrowX + 7, arrowY - 6);
      ctx.lineTo(arrowX, arrowY + 3);
      ctx.closePath();
      ctx.fillStyle = zone.accent;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();
  }

  drawRipples(ctx) {
    for (const r of this.ripples) {
      const progress = r.age / r.maxAge;
      const radius = 8 + progress * 24;
      ctx.save();
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(47, 133, 90, ${(1 - progress) * 0.85})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  drawTargetMarker(ctx) {
    if (!this.player.target) return;
    const { x, y } = this.player.target;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y + 10, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(47, 133, 90, 0.32)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(47, 133, 90, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  // Polished game-style nameplate + glowing status dot + 4s Quick Chat bubble
  drawAvatarOverlay(ctx, actor, nowMs) {
    const bob = actor.moving
      ? Math.abs(Math.sin(actor.walkPhase)) * 3.2
      : Math.sin(this.elapsed * 2.3 + (actor.idleSeed || 0)) * 0.7;
    const headTopY = actor.y - 31 - bob;

    const statusKey = actor.isBot
      ? 'online'
      : actor.status || computePlayerStatus({ zone: actor.zone, inMatch: actor.inMatch });
    const statusDotColor = STATUS_COLORS[statusKey] || STATUS_COLORS.online;

    const baseName = actor.isPlayer ? `${actor.name} (You)` : actor.name;
    const displayLabel = `${actor.icon || ''} ${baseName}`.trim();

    ctx.save();
    ctx.font = '700 11px "Be Vietnam Pro", sans-serif';
    const textW = ctx.measureText(displayLabel).width;
    const dotSize = 7;
    const padLeft = 8;
    const gap = 6;
    const padRight = 9;
    const pillW = padLeft + dotSize + gap + textW + padRight;
    const pillH = 22;
    const pillX = actor.x - pillW / 2;
    const pillY = headTopY - 13;

    // Soft drop shadow under nameplate
    this.roundRect(ctx, pillX, pillY - pillH / 2 + 2, pillW, pillH, 11);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fill();

    // Game-style frosted dark slate nameplate pill
    this.roundRect(ctx, pillX, pillY - pillH / 2, pillW, pillH, 11);
    ctx.fillStyle = actor.isBot ? 'rgba(30, 41, 59, 0.76)' : 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.strokeStyle = actor.isPlayer
      ? 'rgba(74, 222, 128, 0.65)'
      : 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = actor.isPlayer ? 1.5 : 1;
    ctx.stroke();

    // Glowing status dot halo + core
    const dotX = pillX + padLeft + dotSize / 2;
    ctx.beginPath();
    ctx.arc(dotX, pillY, dotSize / 2 + 2.2, 0, Math.PI * 2);
    ctx.fillStyle = this.hexWithAlpha(statusDotColor, 0.28);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(dotX, pillY, dotSize / 2, 0, Math.PI * 2);
    ctx.fillStyle = statusDotColor;
    ctx.fill();

    // Crisp name text
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(displayLabel, pillX + padLeft + dotSize + gap, pillY + 0.5);

    // Quick Chat Bubble (4s duration with gentle pop & fade)
    const remainingMs = (actor.chatExpireAt || 0) - nowMs;
    if (actor.chatText && remainingMs > 0) {
      const alpha = remainingMs < 350 ? Math.max(0, remainingMs / 350) : 1;
      ctx.globalAlpha = alpha;

      ctx.font = '600 11.5px "Be Vietnam Pro", sans-serif';
      const msgW = ctx.measureText(actor.chatText).width;
      const bw = Math.max(48, msgW + 22);
      const bh = 27;
      const bx = actor.x - bw / 2;
      const by = pillY - pillH / 2 - bh / 2 - 9;

      // Bubble drop shadow
      this.roundRect(ctx, bx, by - bh / 2 + 2, bw, bh, 12);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.fill();

      // Bubble body
      this.roundRect(ctx, bx, by - bh / 2, bw, bh, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Pointer tail
      ctx.beginPath();
      ctx.moveTo(actor.x - 5, by + bh / 2 - 1);
      ctx.lineTo(actor.x + 5, by + bh / 2 - 1);
      ctx.lineTo(actor.x, by + bh / 2 + 5);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(actor.x - 4.5, by + bh / 2 - 1);
      ctx.lineTo(actor.x + 4.5, by + bh / 2 - 1);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(actor.chatText, actor.x, by + 0.5);
    }

    ctx.restore();
  }

  // ==========================================================================
  // GEOMETRY & COLOR HELPERS
  // ==========================================================================

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    this.addSubRoundRect(ctx, x, y, w, h, r);
  }

  addSubRoundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  hexWithAlpha(hex, alpha) {
    const clean = String(hex || '#2F855A').replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) || 47;
    const g = parseInt(clean.slice(2, 4), 16) || 133;
    const b = parseInt(clean.slice(4, 6), 16) || 90;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}

export function renderChibiPreview(canvas, { color, outfit, name, equipped } = {}) {
  renderEquippedPreview(canvas, { color, outfit, name, equipped }, 96);
}

