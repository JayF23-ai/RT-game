// 2D Gather.town-style Shared Lobby rendered with HTML5 Canvas
// Supports real-time remote players (150-200ms throttled sync + smooth lerp)

const WORLD_WIDTH = 1120;
const WORLD_HEIGHT = 760;
const WALL_PADDING = 54;
const SYNC_INTERVAL_MS = 175; // Throttled 150–200ms Firebase sync interval

export const LOBBY_ZONES = [
  {
    id: 'word-chain',
    title: 'Bàn Nối từ (Word Chain)',
    shortTitle: 'Bàn Nối từ',
    subtitle: 'Word Chain',
    desc: 'Bước vào cùng bạn để Thách đấu Solo hoặc Chơi với Bot',
    icon: '🔤',
    buttonText: 'Chơi với Bot',
    status: 'active',
    x: 245,
    y: 205,
    ringX: 245,
    ringY: 298,
    ringR: 54,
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
    desc: 'Xem điểm tổng thời gian thực của mọi thành viên',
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

// Waypoints kept outside interaction rings so background NPCs don't clutter rings
const BOT_WAYPOINTS = [
  { x: 420, y: 215 },
  { x: 690, y: 230 },
  { x: 750, y: 425 },
  { x: 685, y: 560 },
  { x: 430, y: 575 },
  { x: 390, y: 395 },
  { x: 845, y: 555 },
  { x: 560, y: 190 },
];

const BOT_PHRASES = [
  'Vào bàn Nối từ thách đấu nào!',
  'Hello cả nhóm!',
  'Từ vựng hôm nay thú vị ghê!',
  'Cùng đua Top Bảng Xếp Hạng nhé ✨',
];

export const SIMULATED_BOTS_META = [
  { id: 'npc-mia', name: '🤖 Bot Mia', color: '#E05A47', icon: '🐱', x: 420, y: 235 },
  { id: 'npc-kien', name: '🤖 Bot Kiên', color: '#0D9488', icon: '🐸', x: 735, y: 420 },
];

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

    const spawnOffsetX = Math.round((Math.random() - 0.5) * 76);
    const spawnOffsetY = Math.round((Math.random() - 0.5) * 32);

    this.player = {
      name: 'Người chơi',
      color: '#2F855A',
      icon: '🦊',
      x: 560 + spawnOffsetX,
      y: 560 + spawnOffsetY,
      radius: 21,
      speed: 235,
      moving: false,
      dirKey: 'idle',
      walkPhase: 0,
      target: null,
    };

    // Throttled Firebase network sync state
    this.syncState = {
      lastX: Math.round(this.player.x),
      lastY: Math.round(this.player.y),
      lastZone: '',
      lastDirKey: 'idle',
      wasMoving: false,
      lastSentAt: 0,
    };

    // Remote real players synced from Firebase `lobby/players`
    this.remotePlayers = new Map();

    this.keys = new Set();
    this.ripples = [];
    this.activeZoneId = null;

    this.bots = SIMULATED_BOTS_META.map((meta, idx) => ({
      ...meta,
      isBot: true,
      radius: 19,
      speed: 74 + idx * 10,
      target: this.pickWaypoint(meta.x, meta.y),
      pauseTimer: 1.4 + idx * 1.1,
      walkPhase: idx * 1.5,
      moving: false,
      bubbleText: '',
      bubbleTimer: 0,
      nextBubbleIn: 5 + idx * 4,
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

  getPlayerSnapshot() {
    return {
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      zone: this.activeZoneId || '',
    };
  }

  setRemotePlayers(playersMap, myPlayerId) {
    const incomingIds = new Set();

    if (playersMap && typeof playersMap === 'object') {
      for (const [id, data] of Object.entries(playersMap)) {
        if (!data || id === myPlayerId) continue;
        const targetX = typeof data.x === 'number' ? data.x : 560;
        const targetY = typeof data.y === 'number' ? data.y : 560;
        incomingIds.add(id);

        const existing = this.remotePlayers.get(id);
        if (existing) {
          existing.name = data.name || 'Người chơi';
          existing.color = data.color || '#2563EB';
          existing.icon = data.icon || '🐼';
          existing.zone = data.zone || '';
          existing.inMatch = data.inMatch || null;
          existing.targetX = targetX;
          existing.targetY = targetY;

          // Snap if teleported across a huge distance
          if (Math.hypot(existing.targetX - existing.x, existing.targetY - existing.y) > 420) {
            existing.x = targetX;
            existing.y = targetY;
          }
        } else {
          this.remotePlayers.set(id, {
            id,
            name: data.name || 'Người chơi',
            color: data.color || '#2563EB',
            icon: data.icon || '🐼',
            zone: data.zone || '',
            inMatch: data.inMatch || null,
            x: targetX,
            y: targetY,
            targetX,
            targetY,
            radius: 21,
            moving: false,
            walkPhase: Math.random() * Math.PI * 2,
            isRemotePlayer: true,
          });
        }
      }
    }

    // Remove players that disconnected (cleaned up via onDisconnect().remove())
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

    this.canvas.width = Math.round(this.viewWidth * this.dpr);
    this.canvas.height = Math.round(this.viewHeight * this.dpr);

    if (this.viewWidth < 600) {
      this.camera.zoom = 0.82;
    } else if (this.viewWidth >= WORLD_WIDTH && this.viewHeight >= WORLD_HEIGHT) {
      this.camera.zoom = Math.min(
        1.12,
        Math.min(this.viewWidth / WORLD_WIDTH, this.viewHeight / WORLD_HEIGHT)
      );
    } else {
      this.camera.zoom = 1;
    }
    this.updateCamera(1);
  }

  handleKeyDown(e) {
    // Ignore movement hotkeys when a modal dialog is open
    const openModal = document.querySelector('#screen-lobby .modal-backdrop:not([hidden])');
    if (openModal) return;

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
    this.updateRemotePlayers(dt);
    this.updateBots(dt);
    this.updateRipples(dt);
    this.updateCamera(Math.min(1, dt * 8));
    this.checkActiveZone();
    this.maybeSyncPlayer(timestamp, false);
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
      const dirKey = `kbd:${dx},${dy}`;
      const len = Math.hypot(dx, dy);
      dx = (dx / len) * this.player.speed * dt;
      dy = (dy / len) * this.player.speed * dt;
      this.moveEntityWithCollision(this.player, dx, dy);
      this.player.moving = true;
      this.player.dirKey = dirKey;
      this.player.walkPhase += dt * 11;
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
        const step = Math.min(dist, this.player.speed * dt);
        const prevX = this.player.x;
        const prevY = this.player.y;
        this.moveEntityWithCollision(this.player, (toX / dist) * step, (toY / dist) * step);
        const moved = Math.hypot(this.player.x - prevX, this.player.y - prevY);
        if (moved < 0.3) {
          this.player.target = null;
          this.player.moving = false;
          this.player.dirKey = 'idle';
        } else {
          this.player.moving = true;
          this.player.dirKey = dirKey;
          this.player.walkPhase += dt * 11;
        }
      }
    } else {
      this.player.moving = false;
      this.player.dirKey = 'idle';
    }
  }

  // Linear interpolation (smooth frame-rate independent lerp) for remote players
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
        actor.moving = true;
        actor.walkPhase += dt * 10;
      } else {
        actor.moving = false;
      }
    }
  }

  // Throttled sync: every 175ms (150-200ms) while moving, or immediately on stop / direction change / zone change
  maybeSyncPlayer(nowMs, force = false) {
    if (!this.onPlayerSync) return;

    const x = Math.round(this.player.x);
    const y = Math.round(this.player.y);
    const zone = this.activeZoneId || '';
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

      this.onPlayerSync({ x, y, zone, zoneChanged });
    }

    this.syncState.wasMoving = this.player.moving;
    if (!this.player.moving) {
      this.syncState.lastDirKey = 'idle';
    }
  }

  updateBots(dt) {
    for (const bot of this.bots) {
      if (bot.bubbleTimer > 0) {
        bot.bubbleTimer -= dt;
        if (bot.bubbleTimer <= 0) bot.bubbleText = '';
      } else {
        bot.nextBubbleIn -= dt;
        if (bot.nextBubbleIn <= 0) {
          bot.bubbleText = BOT_PHRASES[Math.floor(Math.random() * BOT_PHRASES.length)];
          bot.bubbleTimer = 3.2;
          bot.nextBubbleIn = 10 + Math.random() * 11;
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

    ctx.fillStyle = '#c8e3c0';
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    this.drawFloorAndDecor(ctx);
    this.drawZones(ctx);
    this.drawRipples(ctx);
    this.drawTargetMarker(ctx);

    // Depth-sort background bots, remote players, and local player by Y coordinate
    const actors = [
      ...this.bots,
      ...Array.from(this.remotePlayers.values()),
      { ...this.player, isPlayer: true },
    ].sort((a, b) => a.y - b.y);

    for (const actor of actors) {
      this.drawAvatar(ctx, actor);
    }

    ctx.restore();
  }

  drawFloorAndDecor(ctx) {
    this.roundRect(ctx, 26, 26, WORLD_WIDTH - 52, WORLD_HEIGHT - 52, 28);
    ctx.fillStyle = '#f8f4eb';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#d7ccb8';
    ctx.stroke();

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

    ctx.beginPath();
    ctx.arc(560, 392, 138, 0, Math.PI * 2);
    ctx.fillStyle = '#f2ead9';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e2d7c1';
    ctx.stroke();

    this.roundRect(ctx, 795, 520, 225, 150, 22);
    ctx.fillStyle = '#edf5ea';
    ctx.fill();
    ctx.strokeStyle = '#cfe2c9';
    ctx.lineWidth = 2;
    ctx.stroke();

    this.roundRect(ctx, 840, 545, 135, 32, 8);
    ctx.fillStyle = '#b9895b';
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.font = '600 12px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌿 Góc thư giãn', 908, 616);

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

      if (zone.id === 'word-chain') {
        this.roundRect(ctx, 118, 118, 254, 218, 22);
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

      this.drawInteractionRing(ctx, zone, isInside);
      this.drawZoneLabel(ctx, zone);
    }
  }

  drawWordChainFurniture(ctx, zone) {
    const o = zone.obstacle;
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

    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#d9a973';
    ctx.fill();
    ctx.strokeStyle = '#b4804a';
    ctx.lineWidth = 3;
    ctx.stroke();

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
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#f5b841';
    ctx.fill();
    ctx.strokeStyle = '#c88b1e';
    ctx.lineWidth = 3;
    ctx.stroke();

    this.roundRect(ctx, o.x + 12, o.y + 12, o.w - 24, o.h - 24, 10);
    ctx.fillStyle = '#fff5db';
    ctx.fill();

    ctx.fillStyle = '#d97706';
    ctx.font = '800 22px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚡ QUIZ', o.x + o.w / 2, o.y + o.h / 2);
  }

  drawScrambleFurniture(ctx, zone) {
    const o = zone.obstacle;
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 18);
    ctx.fillStyle = '#a78bfa';
    ctx.fill();
    ctx.strokeStyle = '#7c3aed';
    ctx.lineWidth = 3;
    ctx.stroke();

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
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#f26a4b';
    ctx.fill();
    ctx.strokeStyle = '#c44b2f';
    ctx.lineWidth = 3;
    ctx.stroke();

    this.roundRect(ctx, o.x + 10, o.y + 10, o.w - 20, o.h - 20, 10);
    ctx.fillStyle = '#fff7ed';
    ctx.fill();

    ctx.font = '26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏆', o.x + o.w / 2, o.y + o.h / 2 + 2);
  }

  drawInteractionRing(ctx, zone, isInside) {
    let remoteInZoneCount = 0;
    for (const rp of this.remotePlayers.values()) {
      if (rp.zone === zone.id && !rp.inMatch) remoteInZoneCount++;
    }

    const pulse = (Math.sin(this.elapsed * 3.4) + 1) * 0.5;
    const baseR = zone.ringR;
    const outerR = baseR + 4 + pulse * 6;
    const hasSomeone = isInside || remoteInZoneCount > 0;

    ctx.save();
    ctx.beginPath();
    ctx.arc(zone.ringX, zone.ringY, baseR, 0, Math.PI * 2);
    ctx.fillStyle = hasSomeone
      ? this.hexWithAlpha(zone.accent, 0.26)
      : this.hexWithAlpha(zone.accent, 0.12 + pulse * 0.06);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(zone.ringX, zone.ringY, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = hasSomeone
      ? zone.accent
      : this.hexWithAlpha(zone.accent, 0.55 + pulse * 0.3);
    ctx.lineWidth = hasSomeone ? 3.5 : 2.2;
    if (!hasSomeone) ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = zone.accent;
    ctx.font = '700 11px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let ringLabel = isInside ? 'ĐÃ VÀO VÙNG' : 'BƯỚC VÀO ĐÂY';
    if (zone.id === 'word-chain' && remoteInZoneCount > 0 && !isInside) {
      ringLabel = `⚔️ ${remoteInZoneCount}/2 CHỜ ĐẤU`;
    }
    ctx.fillText(ringLabel, zone.ringX, zone.ringY);
    ctx.restore();
  }

  drawZoneLabel(ctx, zone) {
    const labelY =
      zone.id === 'word-scramble' ? zone.obstacle.y + zone.obstacle.h + 24 : zone.obstacle.y - 26;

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
    if (actor.inMatch) {
      ctx.globalAlpha = 0.78;
    }

    // Ground shadow
    ctx.beginPath();
    ctx.ellipse(actor.x, actor.y + actor.radius - 2, actor.radius * 0.78, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fill();

    // Highlight aura for local or online players
    if (actor.isPlayer) {
      ctx.beginPath();
      ctx.arc(actor.x, drawY, actor.radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(47, 133, 90, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (actor.isRemotePlayer) {
      ctx.beginPath();
      ctx.arc(actor.x, drawY, actor.radius + 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.32)';
      ctx.lineWidth = 2;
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
    const dotSpace = actor.isRemotePlayer ? 12 : 0;
    const textW = ctx.measureText(label).width;
    const pillW = textW + 16 + dotSpace;
    const pillH = 20;
    const pillY = actor.y + actor.radius + 14;

    this.roundRect(ctx, actor.x - pillW / 2, pillY - pillH / 2, pillW, pillH, 10);
    ctx.fillStyle = actor.isPlayer
      ? 'rgba(30, 41, 59, 0.9)'
      : actor.isBot
        ? 'rgba(241, 245, 249, 0.9)'
        : 'rgba(255, 255, 255, 0.96)';
    ctx.fill();

    if (actor.isRemotePlayer) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Online green dot
      ctx.beginPath();
      ctx.arc(actor.x - pillW / 2 + 10, pillY, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.fill();
    }

    ctx.fillStyle = actor.isPlayer ? '#ffffff' : actor.isBot ? '#475569' : '#1e293b';
    ctx.fillText(label, actor.x + dotSpace / 2, pillY + 0.5);

    // Status or bot speech bubble
    const bubbleText = actor.inMatch ? '🎮 Đang đấu Nối từ' : actor.bubbleText;
    if (bubbleText) {
      ctx.font = '600 11px "Be Vietnam Pro", sans-serif';
      const bw = ctx.measureText(bubbleText).width + 18;
      const bh = 24;
      const by = drawY - actor.radius - 22;

      this.roundRect(ctx, actor.x - bw / 2, by - bh / 2, bw, bh, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e2dcd0';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#1e293b';
      ctx.fillText(bubbleText, actor.x, by + 0.5);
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
