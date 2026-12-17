// 2D Gather.town-style Lobby rendered with HTML5 Canvas

const WORLD_WIDTH = 1120;
const WORLD_HEIGHT = 760;
const WALL_PADDING = 54;

export const LOBBY_ZONES = [
  {
    id: 'word-chain',
    title: 'Bàn Nối từ (Word Chain)',
    shortTitle: 'Bàn Nối từ',
    subtitle: 'Word Chain',
    desc: 'Đấu nối từ tiếng Anh với Bot · 12 giây/lượt',
    icon: '🔤',
    buttonText: 'Vào chơi Nối từ',
    status: 'active',
    x: 245,
    y: 205,
    ringX: 245,
    ringY: 298,
    ringR: 50,
    accent: '#2F855A',
    obstacle: { x: 155, y: 155, w: 180, h: 96 },
  },
  {
    id: 'speed-quiz',
    title: 'Sân khấu Speed Quiz',
    shortTitle: 'Sân khấu Speed Quiz',
    subtitle: 'Sắp ra mắt',
    desc: 'Trả lời nhanh nghĩa từ vựng · Đang phát triển',
    icon: '⚡',
    buttonText: 'Speed Quiz (Sắp ra mắt)',
    status: 'soon',
    x: 875,
    y: 205,
    ringX: 875,
    ringY: 302,
    ringR: 50,
    accent: '#D97706',
    obstacle: { x: 775, y: 145, w: 200, h: 108 },
  },
  {
    id: 'word-scramble',
    title: 'Góc Xếp chữ (Word Scramble)',
    shortTitle: 'Góc Xếp chữ',
    subtitle: 'Sắp ra mắt',
    desc: 'Sắp xếp chữ cái thành từ đúng · Đang phát triển',
    icon: '🧩',
    buttonText: 'Xếp chữ (Sắp ra mắt)',
    status: 'soon',
    x: 245,
    y: 575,
    ringX: 245,
    ringY: 482,
    ringR: 50,
    accent: '#7C3AED',
    obstacle: { x: 160, y: 530, w: 170, h: 90 },
  },
  {
    id: 'leaderboard',
    title: 'Bảng Xếp Hạng Tổng',
    shortTitle: 'Bảng Xếp Hạng Tổng',
    subtitle: 'Vinh danh thành viên',
    desc: 'Xem điểm tổng của bạn và cả nhóm',
    icon: '🏆',
    buttonText: 'Xem Bảng Xếp Hạng',
    status: 'active',
    x: 560,
    y: 350,
    ringX: 560,
    ringY: 446,
    ringR: 54,
    accent: '#EA6A47',
    obstacle: { x: 495, y: 306, w: 130, h: 80 },
  },
];

const BOT_WAYPOINTS = [
  { x: 375, y: 315 },
  { x: 455, y: 240 },
  { x: 705, y: 270 },
  { x: 760, y: 420 },
  { x: 675, y: 540 },
  { x: 430, y: 540 },
  { x: 365, y: 435 },
  { x: 560, y: 530 },
  { x: 845, y: 545 },
  { x: 560, y: 205 },
];

const BOT_PHRASES = [
  'Nối từ không?',
  'Hello cả nhóm!',
  'Từ vựng hôm nay hay ghê!',
  'Thử vượt Top 1 xem!',
  'Cùng học nào ✨',
];

export const SIMULATED_BOTS_META = [
  { id: 'bot-minhanh', name: 'Minh Anh', color: '#E05A47', icon: '🐱', x: 410, y: 275 },
  { id: 'bot-baonam', name: 'Bảo Nam', color: '#2563EB', icon: '🐼', x: 730, y: 380 },
  { id: 'bot-thaovy', name: 'Thảo Vy', color: '#D97706', icon: '🦉', x: 450, y: 535 },
];

export class Lobby2D {
  constructor(canvas, { onZoneChange, onZoneActivate }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onZoneChange = onZoneChange;
    this.onZoneActivate = onZoneActivate;

    this.running = false;
    this.rafId = null;
    this.lastTimestamp = 0;
    this.elapsed = 0;

    this.viewWidth = 800;
    this.viewHeight = 600;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.camera = { x: 0, y: 0, zoom: 1 };

    this.player = {
      name: 'Người chơi',
      color: '#2F855A',
      icon: '🦊',
      x: 560,
      y: 545,
      radius: 21,
      speed: 235,
      moving: false,
      walkPhase: 0,
      target: null,
    };

    this.keys = new Set();
    this.ripples = [];
    this.activeZoneId = null;

    this.bots = SIMULATED_BOTS_META.map((meta, idx) => ({
      ...meta,
      radius: 20,
      speed: 78 + idx * 9,
      target: this.pickWaypoint(meta.x, meta.y),
      pauseTimer: 1.2 + idx * 0.9,
      walkPhase: idx * 1.4,
      moving: false,
      bubbleText: '',
      bubbleTimer: 0,
      nextBubbleIn: 4 + idx * 3.5,
    }));

    this.handleResize = this.handleResize.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.handlePointerDown = this.handlePointerDown.bind(this);
    this.loop = this.loop.bind(this);
  }

  setPlayerProfile({ name, color, icon }) {
    this.player.name = name || 'Người chơi';
    this.player.color = color || '#2F855A';
    this.player.icon = icon || '🦊';
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.keys.clear();
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);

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

    this.canvas.width = Math.round(this.viewWidth * this.dpr);
    this.canvas.height = Math.round(this.viewHeight * this.dpr);

    // Choose a pleasant zoom so mobile portrait & desktop landscape both look crisp
    if (this.viewWidth < 600) {
      this.camera.zoom = 0.82;
    } else if (this.viewWidth >= WORLD_WIDTH && this.viewHeight >= WORLD_HEIGHT) {
      this.camera.zoom = Math.min(1.12, Math.min(this.viewWidth / WORLD_WIDTH, this.viewHeight / WORLD_HEIGHT));
    } else {
      this.camera.zoom = 1;
    }
    this.updateCamera(1);
  }

  handleKeyDown(e) {
    const key = e.key.toLowerCase();
    const moveKeys = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'];
    if (moveKeys.includes(key)) {
      e.preventDefault();
      this.keys.add(key);
      this.player.target = null;
      return;
    }

    if ((key === 'enter' || key === ' ') && this.activeZoneId) {
      e.preventDefault();
      const zone = LOBBY_ZONES.find((z) => z.id === this.activeZoneId);
      if (zone && this.onZoneActivate) {
        this.onZoneActivate(zone);
      }
    }
  }

  handleKeyUp(e) {
    this.keys.delete(e.key.toLowerCase());
  }

  handlePointerDown(e) {
    const rect = this.canvas.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;

    const worldX = this.camera.x + screenX / this.camera.zoom;
    const worldY = this.camera.y + screenY / this.camera.zoom;

    const clampedX = Math.max(WALL_PADDING, Math.min(WORLD_WIDTH - WALL_PADDING, worldX));
    const clampedY = Math.max(WALL_PADDING, Math.min(WORLD_HEIGHT - WALL_PADDING, worldY));

    this.player.target = { x: clampedX, y: clampedY };
    this.ripples.push({ x: clampedX, y: clampedY, age: 0, maxAge: 0.55 });
  }

  pickWaypoint(curX, curY) {
    const candidates = BOT_WAYPOINTS.filter((pt) => Math.hypot(pt.x - curX, pt.y - curY) > 120);
    const list = candidates.length > 0 ? candidates : BOT_WAYPOINTS;
    return list[Math.floor(Math.random() * list.length)];
  }

  loop(timestamp) {
    if (!this.running) return;
    const dt = Math.min(0.05, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;
    this.elapsed += dt;

    this.updatePlayer(dt);
    this.updateBots(dt);
    this.updateRipples(dt);
    this.updateCamera(Math.min(1, dt * 8));
    this.checkActiveZone();
    this.render();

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
      const len = Math.hypot(dx, dy);
      dx = (dx / len) * this.player.speed * dt;
      dy = (dy / len) * this.player.speed * dt;
      this.moveEntityWithCollision(this.player, dx, dy);
      this.player.moving = true;
      this.player.walkPhase += dt * 11;
    } else if (this.player.target) {
      const toX = this.player.target.x - this.player.x;
      const toY = this.player.target.y - this.player.y;
      const dist = Math.hypot(toX, toY);

      if (dist <= 6) {
        this.player.target = null;
        this.player.moving = false;
      } else {
        const step = Math.min(dist, this.player.speed * dt);
        const prevX = this.player.x;
        const prevY = this.player.y;
        this.moveEntityWithCollision(this.player, (toX / dist) * step, (toY / dist) * step);
        const moved = Math.hypot(this.player.x - prevX, this.player.y - prevY);
        if (moved < 0.3) {
          // Blocked by furniture
          this.player.target = null;
          this.player.moving = false;
        } else {
          this.player.moving = true;
          this.player.walkPhase += dt * 11;
        }
      }
    } else {
      this.player.moving = false;
    }
  }

  updateBots(dt) {
    for (const bot of this.bots) {
      // Speech bubble cadence
      if (bot.bubbleTimer > 0) {
        bot.bubbleTimer -= dt;
        if (bot.bubbleTimer <= 0) bot.bubbleText = '';
      } else {
        bot.nextBubbleIn -= dt;
        if (bot.nextBubbleIn <= 0) {
          bot.bubbleText = BOT_PHRASES[Math.floor(Math.random() * BOT_PHRASES.length)];
          bot.bubbleTimer = 3.2;
          bot.nextBubbleIn = 9 + Math.random() * 10;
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
        bot.pauseTimer = 1.6 + Math.random() * 2.6;
        bot.moving = false;
      } else {
        const step = Math.min(dist, bot.speed * dt);
        this.moveEntityWithCollision(bot, (toX / dist) * step, (toY / dist) * step);
        bot.moving = true;
        bot.walkPhase += dt * 7.5;
      }
    }
  }

  moveEntityWithCollision(entity, dx, dy) {
    const nextX = Math.max(WALL_PADDING, Math.min(WORLD_WIDTH - WALL_PADDING, entity.x + dx));
    if (!this.collidesAnyObstacle(nextX, entity.y, entity.radius)) {
      entity.x = nextX;
    }

    const nextY = Math.max(WALL_PADDING, Math.min(WORLD_HEIGHT - WALL_PADDING, entity.y + dy));
    if (!this.collidesAnyObstacle(entity.x, nextY, entity.radius)) {
      entity.y = nextY;
    }
  }

  collidesAnyObstacle(x, y, radius) {
    for (const zone of LOBBY_ZONES) {
      const o = zone.obstacle;
      const closestX = Math.max(o.x, Math.min(x, o.x + o.w));
      const closestY = Math.max(o.y, Math.min(y, o.y + o.h));
      const distSq = (x - closestX) ** 2 + (y - closestY) ** 2;
      if (distSq < (radius - 2) ** 2) {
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
      if (this.onZoneChange) {
        this.onZoneChange(foundZone);
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Outer lush lawn backdrop
    ctx.fillStyle = '#c8e3c0';
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    this.drawFloorAndDecor(ctx);
    this.drawZones(ctx);
    this.drawRipples(ctx);
    this.drawTargetMarker(ctx);

    // Depth-sort avatars by Y coordinate
    const actors = [
      ...this.bots.map((b) => ({ ...b, isPlayer: false })),
      { ...this.player, isPlayer: true },
    ].sort((a, b) => a.y - b.y);

    for (const actor of actors) {
      this.drawAvatar(ctx, actor);
    }

    ctx.restore();
  }

  drawFloorAndDecor(ctx) {
    // Main indoor lounge courtyard
    this.roundRect(ctx, 26, 26, WORLD_WIDTH - 52, WORLD_HEIGHT - 52, 28);
    ctx.fillStyle = '#f8f4eb';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#d7ccb8';
    ctx.stroke();

    // Subtle warm wood-tile grid lines
    ctx.save();
    ctx.strokeStyle = 'rgba(180, 165, 140, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 80; x < WORLD_WIDTH - 40; x += 56) {
      ctx.beginPath();
      ctx.moveTo(x, 30);
      ctx.lineTo(x, WORLD_HEIGHT - 30);
      ctx.stroke();
    }
    for (let y = 80; y < WORLD_HEIGHT - 40; y += 56) {
      ctx.beginPath();
      ctx.moveTo(30, y);
      ctx.lineTo(WORLD_WIDTH - 30, y);
      ctx.stroke();
    }
    ctx.restore();

    // Soft stone walkways connecting zones to center plaza
    ctx.save();
    ctx.strokeStyle = '#ece5d6';
    ctx.lineWidth = 54;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(245, 298);
    ctx.lineTo(560, 446);
    ctx.lineTo(875, 302);
    ctx.moveTo(245, 482);
    ctx.lineTo(560, 446);
    ctx.stroke();
    ctx.restore();

    // Center sunlit circular plaza under Leaderboard
    ctx.beginPath();
    ctx.arc(560, 392, 138, 0, Math.PI * 2);
    ctx.fillStyle = '#f2ead9';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e2d7c1';
    ctx.stroke();

    // Decorative cozy reading nook at bottom-right
    this.roundRect(ctx, 795, 520, 225, 150, 22);
    ctx.fillStyle = '#edf5ea';
    ctx.fill();
    ctx.strokeStyle = '#cfe2c9';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Small bookshelf & lounge label
    this.roundRect(ctx, 840, 545, 135, 32, 8);
    ctx.fillStyle = '#b9895b';
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.font = '600 12px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌿 Góc thư giãn', 908, 616);

    // Potted plants in corners
    const plants = [
      { x: 76, y: 76 },
      { x: WORLD_WIDTH - 76, y: 76 },
      { x: 76, y: WORLD_HEIGHT - 76 },
      { x: WORLD_WIDTH - 76, y: WORLD_HEIGHT - 76 },
      { x: 560, y: 82 },
    ];
    for (const p of plants) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
      ctx.fillStyle = '#c89b6d';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y - 2, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#48a868';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x - 4, p.y - 6, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#68c484';
      ctx.fill();
    }
  }

  drawZones(ctx) {
    for (const zone of LOBBY_ZONES) {
      const isInside = this.activeZoneId === zone.id;

      // Zone floor mat
      if (zone.id === 'word-chain') {
        this.roundRect(ctx, 118, 118, 254, 215, 22);
        ctx.fillStyle = '#e5f4ea';
        ctx.fill();
        ctx.strokeStyle = '#b7dfc5';
        ctx.lineWidth = 2;
        ctx.stroke();
        this.drawWordChainFurniture(ctx, zone);
      } else if (zone.id === 'speed-quiz') {
        this.roundRect(ctx, 742, 118, 266, 218, 22);
        ctx.fillStyle = '#fef4e0';
        ctx.fill();
        ctx.strokeStyle = '#f2d399';
        ctx.lineWidth = 2;
        ctx.stroke();
        this.drawSpeedQuizFurniture(ctx, zone);
      } else if (zone.id === 'word-scramble') {
        this.roundRect(ctx, 118, 444, 254, 215, 22);
        ctx.fillStyle = '#f1ebfe';
        ctx.fill();
        ctx.strokeStyle = '#d3c2fa';
        ctx.lineWidth = 2;
        ctx.stroke();
        this.drawScrambleFurniture(ctx, zone);
      } else if (zone.id === 'leaderboard') {
        this.drawLeaderboardFurniture(ctx, zone);
      }

      // Glowing interaction ring
      this.drawInteractionRing(ctx, zone, isInside);

      // Zone header label & optional "Sắp ra mắt" pill
      this.drawZoneLabel(ctx, zone);
    }
  }

  drawWordChainFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Chairs
    const chairs = [
      { x: o.x + 42, y: o.y - 12 },
      { x: o.x + o.w - 42, y: o.y - 12 },
      { x: o.x - 14, y: o.y + o.h / 2 },
      { x: o.x + o.w + 14, y: o.y + o.h / 2 },
    ];
    for (const c of chairs) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#8ec5a2';
      ctx.fill();
      ctx.strokeStyle = '#5fa077';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Wooden study table
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#d9a973';
    ctx.fill();
    ctx.strokeStyle = '#b4804a';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Letter tiles on table
    const letters = ['W', 'O', 'R', 'D'];
    letters.forEach((ch, idx) => {
      const tx = o.x + 28 + idx * 32;
      const ty = o.y + 32;
      this.roundRect(ctx, tx, ty, 26, 28, 6);
      ctx.fillStyle = '#fffdf8';
      ctx.fill();
      ctx.strokeStyle = '#d9c8ae';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#2f855a';
      ctx.font = '800 14px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch, tx + 13, ty + 15);
    });
  }

  drawSpeedQuizFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Stage platform
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#f5b841';
    ctx.fill();
    ctx.strokeStyle = '#c88b1e';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner stage carpet
    this.roundRect(ctx, o.x + 12, o.y + 12, o.w - 24, o.h - 24, 10);
    ctx.fillStyle = '#fff5db';
    ctx.fill();

    // Quiz buzzers / podium
    ctx.fillStyle = '#d97706';
    ctx.font = '800 22px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚡ QUIZ', o.x + o.w / 2, o.y + o.h / 2);
  }

  drawScrambleFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Puzzle lounge table
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 18);
    ctx.fillStyle = '#a78bfa';
    ctx.fill();
    ctx.strokeStyle = '#7c3aed';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Scattered tiles
    const tiles = [
      { ch: 'A', x: o.x + 34, y: o.y + 30 },
      { ch: 'C', x: o.x + 74, y: o.y + 42 },
      { ch: 'T', x: o.x + 114, y: o.y + 26 },
    ];
    for (const t of tiles) {
      this.roundRect(ctx, t.x, t.y, 26, 26, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.fillStyle = '#6d28d9';
      ctx.font = '800 13px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.ch, t.x + 13, t.y + 14);
    }
  }

  drawLeaderboardFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Pedestal board
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#f26a4b';
    ctx.fill();
    ctx.strokeStyle = '#c44b2f';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner trophy plaque
    this.roundRect(ctx, o.x + 10, o.y + 10, o.w - 20, o.h - 20, 10);
    ctx.fillStyle = '#fff7ed';
    ctx.fill();

    ctx.font = '26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏆', o.x + o.w / 2, o.y + o.h / 2 + 2);
  }

  drawInteractionRing(ctx, zone, isInside) {
    const pulse = (Math.sin(this.elapsed * 3.4) + 1) * 0.5;
    const baseR = zone.ringR;
    const outerR = baseR + 4 + pulse * 6;

    ctx.save();
    // Soft glowing fill
    ctx.beginPath();
    ctx.arc(zone.ringX, zone.ringY, baseR, 0, Math.PI * 2);
    ctx.fillStyle = isInside
      ? this.hexWithAlpha(zone.accent, 0.28)
      : this.hexWithAlpha(zone.accent, 0.12 + pulse * 0.06);
    ctx.fill();

    // Dashed or solid glowing ring
    ctx.beginPath();
    ctx.arc(zone.ringX, zone.ringY, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = isInside
      ? zone.accent
      : this.hexWithAlpha(zone.accent, 0.55 + pulse * 0.3);
    ctx.lineWidth = isInside ? 3.5 : 2.2;
    if (!isInside) ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Small floor prompt icon inside ring
    ctx.fillStyle = zone.accent;
    ctx.font = '700 11px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isInside ? 'ĐÃ VÀO VÙNG' : 'BƯỚC VÀO ĐÂY', zone.ringX, zone.ringY);
    ctx.restore();
  }

  drawZoneLabel(ctx, zone) {
    const labelY = zone.id === 'word-scramble' ? zone.obstacle.y + zone.obstacle.h + 24 : zone.obstacle.y - 26;

    ctx.save();
    ctx.font = '800 14px "Be Vietnam Pro", sans-serif';
    const textW = ctx.measureText(zone.shortTitle).width;
    const pillW = textW + 24;
    const pillH = 28;

    this.roundRect(ctx, zone.x - pillW / 2, labelY - pillH / 2, pillW, pillH, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = this.hexWithAlpha(zone.accent, 0.45);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(zone.shortTitle, zone.x, labelY + 1);

    if (zone.status === 'soon') {
      const badgeY = labelY + 23;
      ctx.font = '700 11px "Be Vietnam Pro", sans-serif';
      const bw = 82;
      this.roundRect(ctx, zone.x - bw / 2, badgeY - 10, bw, 20, 10);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#92400e';
      ctx.fillText('Sắp ra mắt', zone.x, badgeY + 0.5);
    }
    ctx.restore();
  }

  drawRipples(ctx) {
    for (const r of this.ripples) {
      const progress = r.age / r.maxAge;
      const radius = 8 + progress * 26;
      ctx.save();
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(47, 133, 90, ${1 - progress})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  drawTargetMarker(ctx) {
    if (!this.player.target) return;
    const { x, y } = this.player.target;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(47, 133, 90, 0.35)';
    ctx.fill();
    ctx.restore();
  }

  drawAvatar(ctx, actor) {
    const bob = actor.moving ? Math.abs(Math.sin(actor.walkPhase)) * 4.5 : 0;
    const drawY = actor.y - bob;

    ctx.save();
    // Ground shadow
    ctx.beginPath();
    ctx.ellipse(actor.x, actor.y + actor.radius - 2, actor.radius * 0.78, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fill();

    // Player highlight aura
    if (actor.isPlayer) {
      ctx.beginPath();
      ctx.arc(actor.x, drawY, actor.radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(47, 133, 90, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Main circular avatar
    ctx.beginPath();
    ctx.arc(actor.x, drawY, actor.radius, 0, Math.PI * 2);
    ctx.fillStyle = actor.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Emoji icon
    ctx.font = '20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(actor.icon, actor.x, drawY + 1);

    // Nickname pill underneath
    const label = actor.isPlayer ? `${actor.name} (Bạn)` : actor.name;
    ctx.font = '700 12px "Be Vietnam Pro", sans-serif';
    const textW = ctx.measureText(label).width;
    const pillW = textW + 16;
    const pillH = 20;
    const pillY = actor.y + actor.radius + 14;

    this.roundRect(ctx, actor.x - pillW / 2, pillY - pillH / 2, pillW, pillH, 10);
    ctx.fillStyle = actor.isPlayer ? 'rgba(30, 41, 59, 0.88)' : 'rgba(255, 255, 255, 0.92)';
    ctx.fill();

    ctx.fillStyle = actor.isPlayer ? '#ffffff' : '#1e293b';
    ctx.fillText(label, actor.x, pillY + 0.5);

    // Optional bot speech bubble
    if (actor.bubbleText) {
      ctx.font = '600 11px "Be Vietnam Pro", sans-serif';
      const bw = ctx.measureText(actor.bubbleText).width + 18;
      const bh = 24;
      const by = drawY - actor.radius - 22;

      this.roundRect(ctx, actor.x - bw / 2, by - bh / 2, bw, bh, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e2dcd0';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#1e293b';
      ctx.fillText(actor.bubbleText, actor.x, by + 0.5);
    }

    ctx.restore();
  }

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  hexWithAlpha(hex, alpha) {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}
