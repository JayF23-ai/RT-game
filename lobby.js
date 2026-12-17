// 2D Gather.town-style Office/Playground Shared Lobby rendered with HTML5 Canvas
// Preserves throttled Firebase RTDB sync (150-200ms), smooth remote lerp,
// status-dot nameplates above avatars, and 4-second Quick Chat bubbles.

const WORLD_WIDTH = 1120;
const WORLD_HEIGHT = 760;
const WALL_PADDING = 52;
const SYNC_INTERVAL_MS = 175;
const CHAT_BUBBLE_MS = 4000;

const GAME_ZONES = new Set(['word-chain', 'speed-quiz', 'word-scramble']);

const STATUS_COLORS = {
  online: '#22C55E',  // Xanh lá: Đang rảnh trong sảnh
  waiting: '#FACC15', // Vàng: Đang chờ đối thủ trong khu trò chơi
  playing: '#EF4444', // Đỏ: Đang trong ván đấu
};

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
    ringY: 300,
    ringR: 54,
    accent: '#2F855A',
    obstacle: { x: 162, y: 162, w: 166, h: 84 },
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
    ringY: 304,
    ringR: 50,
    accent: '#D97706',
    obstacle: { x: 786, y: 152, w: 178, h: 94 },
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
    obstacle: { x: 168, y: 538, w: 154, h: 78 },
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
    obstacle: { x: 505, y: 314, w: 110, h: 68 },
  },
];

// Wide walkable waypoints outside interaction rings for ambient NPCs
const BOT_WAYPOINTS = [
  { x: 430, y: 215 },
  { x: 690, y: 225 },
  { x: 745, y: 425 },
  { x: 685, y: 565 },
  { x: 435, y: 575 },
  { x: 390, y: 395 },
  { x: 850, y: 565 },
  { x: 560, y: 195 },
];

const BOT_PHRASES = [
  'Solo Nối từ không?',
  'Chào cả nhà!',
  'Góc sofa êm ghê ✨',
  'Đua Top Bảng Xếp Hạng nào!',
];

export const SIMULATED_BOTS_META = [
  { id: 'npc-mia', name: 'Bot Mia', color: '#E05A47', icon: '🐱', x: 425, y: 235 },
  { id: 'npc-kien', name: 'Bot Kiên', color: '#0D9488', icon: '🐸', x: 735, y: 420 },
];

export function computePlayerStatus({ zone = '', inMatch = null } = {}) {
  if (inMatch) return 'playing';
  if (GAME_ZONES.has(zone)) return 'waiting';
  return 'online';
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

    const spawnOffsetX = Math.round((Math.random() - 0.5) * 80);
    const spawnOffsetY = Math.round((Math.random() - 0.5) * 30);

    this.player = {
      name: 'Người chơi',
      color: '#2F855A',
      icon: '🦊',
      x: 560 + spawnOffsetX,
      y: 565 + spawnOffsetY,
      radius: 20,
      speed: 240,
      moving: false,
      dirKey: 'idle',
      walkPhase: 0,
      target: null,
      status: 'online',
      inMatch: null,
      chatText: '',
      chatExpireAt: 0,
    };

    // Throttled Firebase sync state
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
      status: 'online',
      radius: 19,
      speed: 74 + idx * 10,
      target: this.pickWaypoint(meta.x, meta.y),
      pauseTimer: 1.5 + idx * 1.1,
      walkPhase: idx * 1.5,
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

  setPlayerProfile({ name, color, icon }) {
    this.player.name = name || 'Người chơi';
    this.player.color = color || '#2F855A';
    this.player.icon = icon || '🦊';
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
        const targetY = typeof data.y === 'number' ? data.y : 565;
        const zone = data.zone || '';
        const inMatch = data.inMatch || null;
        const status = data.status || computePlayerStatus({ zone, inMatch });
        const chatText = typeof data.chatText === 'string' ? data.chatText.trim().slice(0, 30) : '';
        const chatAt = Number(data.chatAt) || 0;

        incomingIds.add(id);

        const existing = this.remotePlayers.get(id);
        if (existing) {
          existing.name = data.name || 'Người chơi';
          existing.color = data.color || '#2563EB';
          existing.icon = data.icon || '🐼';
          existing.zone = zone;
          existing.inMatch = inMatch;
          existing.status = status;
          existing.targetX = targetX;
          existing.targetY = targetY;

          if (chatText && chatAt > existing.lastSeenChatAt) {
            existing.lastSeenChatAt = chatAt;
            existing.chatText = chatText;
            existing.chatExpireAt = localNow + CHAT_BUBBLE_MS;
          }

          if (Math.hypot(existing.targetX - existing.x, existing.targetY - existing.y) > 420) {
            existing.x = targetX;
            existing.y = targetY;
          }
        } else {
          const isFreshChat = chatText && chatAt > 0 && Math.abs(serverNow - chatAt) <= 6500;
          this.remotePlayers.set(id, {
            id,
            name: data.name || 'Người chơi',
            color: data.color || '#2563EB',
            icon: data.icon || '🐼',
            zone,
            inMatch,
            status,
            x: targetX,
            y: targetY,
            targetX,
            targetY,
            radius: 20,
            moving: false,
            walkPhase: Math.random() * Math.PI * 2,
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
      this.camera.zoom = 0.85;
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
    // Do not intercept keys when typing in Quick Chat input or when a modal is open
    const targetTag = e.target?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || e.target?.isContentEditable) {
      return;
    }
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
        if (moved < 0.35) {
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
        const step = Math.min(dist, bot.speed * dt);
        this.moveEntityWithCollision(bot, (toX / dist) * step, (toY / dist) * step);
        bot.moving = true;
        bot.walkPhase += dt * 7.5;
      }
    }
  }

  // Only the 4 compact centerpieces block movement; all decorative furniture is walk-through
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
    const hitRadius = Math.max(10, radius - 5);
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
  // RENDERING — GATHER.TOWN 2D OFFICE / PLAYGROUND AESTHETIC
  // ==========================================================================

  render(nowMs) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Lush sunlit garden border outside the building
    ctx.fillStyle = '#c2dfb8';
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    this.drawFloorAndArchitecture(ctx);
    this.drawWaitingLoungeDecor(ctx);
    this.drawZones(ctx);
    this.drawWallPropsAndPlants(ctx);
    this.drawRipples(ctx);
    this.drawTargetMarker(ctx);

    const actors = [
      ...this.bots,
      ...Array.from(this.remotePlayers.values()),
      { ...this.player, isPlayer: true },
    ].sort((a, b) => a.y - b.y);

    // Pass 1: Draw all avatar bodies so characters layer naturally by Y
    for (const actor of actors) {
      this.drawAvatarBody(ctx, actor);
    }

    // Pass 2: Draw nameplates + status dots + Quick Chat bubbles on top so they're always crisp
    for (const actor of actors) {
      this.drawAvatarOverlay(ctx, actor, nowMs);
    }

    ctx.restore();
  }

  drawFloorAndArchitecture(ctx) {
    // Outer wall drop shadow
    ctx.save();
    this.roundRect(ctx, 26, 30, WORLD_WIDTH - 52, WORLD_HEIGHT - 52, 28);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.1)';
    ctx.fill();
    ctx.restore();

    // Main warm wood floor
    ctx.save();
    this.roundRect(ctx, 24, 24, WORLD_WIDTH - 48, WORLD_HEIGHT - 48, 28);
    ctx.fillStyle = '#f6efe2';
    ctx.fill();
    ctx.clip();

    // Alternating light-oak horizontal floorboards
    for (let y = 24, row = 0; y < WORLD_HEIGHT - 24; y += 38, row++) {
      ctx.fillStyle = row % 2 === 0 ? 'rgba(222, 205, 178, 0.22)' : 'rgba(255, 252, 246, 0.24)';
      ctx.fillRect(24, y, WORLD_WIDTH - 48, 38);

      ctx.strokeStyle = 'rgba(186, 166, 136, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(24, y);
      ctx.lineTo(WORLD_WIDTH - 24, y);
      ctx.stroke();

      // Subtle staggered vertical plank seams
      const offset = (row % 2) * 70;
      for (let x = 90 + offset; x < WORLD_WIDTH - 40; x += 140) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 38);
        ctx.stroke();
      }
    }

    // Top interior wall strip (Gather.town 2.5D top-down wall depth)
    ctx.fillStyle = '#e7dcc8';
    ctx.fillRect(24, 24, WORLD_WIDTH - 48, 34);
    ctx.fillStyle = '#d4c4a8';
    ctx.fillRect(24, 56, WORLD_WIDTH - 48, 4);

    // Sunlit windows along the top wall
    const windowXs = [150, 340, 520, 700, 890];
    for (const wx of windowXs) {
      this.roundRect(ctx, wx, 28, 76, 20, 6);
      ctx.fillStyle = '#d8effa';
      ctx.fill();
      ctx.strokeStyle = '#b4c9d4';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Window sheen
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(wx + 8, 32, 22, 6);
    }

    ctx.restore();

    // Clean architectural wall frame
    this.roundRect(ctx, 24, 24, WORLD_WIDTH - 48, WORLD_HEIGHT - 48, 28);
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#c5b498';
    ctx.stroke();

    // Wide stone/cream walkways connecting all 4 zones & lounge (guarantees clear open paths)
    ctx.save();
    ctx.strokeStyle = '#ede6d8';
    ctx.lineWidth = 64;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(245, 300);
    ctx.lineTo(560, 446);
    ctx.lineTo(875, 304);
    ctx.moveTo(245, 482);
    ctx.lineTo(560, 446);
    ctx.lineTo(870, 555);
    ctx.stroke();
    ctx.restore();

    // Central sunlit tile plaza under the Leaderboard
    ctx.save();
    ctx.beginPath();
    ctx.arc(560, 392, 146, 0, Math.PI * 2);
    ctx.fillStyle = '#f9f2e4';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#e5d4b7';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(560, 392, 132, 0, Math.PI * 2);
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = 'rgba(234, 106, 71, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Non-blocking Gather.town Waiting Sofa Lounge + Bookshelves (bottom-right)
  drawWaitingLoungeDecor(ctx) {
    ctx.save();
    // Cozy sage-teal lounge rug
    this.roundRect(ctx, 775, 502, 262, 184, 24);
    ctx.fillStyle = '#e3f1ea';
    ctx.fill();
    ctx.strokeStyle = '#b4d6c4';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Inner stitched rug border
    this.roundRect(ctx, 786, 513, 240, 162, 16);
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = 'rgba(47, 133, 90, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);

    // Top sofa (terracotta cozy couch facing down)
    this.drawSofaHorizontal(ctx, 845, 522, 120, 38, '#e07a5f', '#c76146');

    // Right sofa (cream-amber loveseat facing left)
    this.drawSofaVertical(ctx, 982, 566, 38, 86, '#e9b872', '#cf9c52');

    // Round wooden coffee table in front of sofas (decorative, walk-through)
    ctx.beginPath();
    ctx.arc(905, 608, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#c89666';
    ctx.fill();
    ctx.strokeStyle = '#a47548';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Tiny coffee cups & magazine on coffee table
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(894, 603, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6f4e37';
    ctx.beginPath();
    ctx.arc(894, 603, 3.2, 0, Math.PI * 2);
    ctx.fill();

    this.roundRect(ctx, 908, 602, 12, 15, 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();

    // Lounge label
    ctx.fillStyle = '#2f6f52';
    ctx.font = '700 12px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🛋️ Khu chờ Sofa', 906, 668);
    ctx.restore();
  }

  drawSofaHorizontal(ctx, x, y, w, h, mainColor, darkColor) {
    // Backrest
    this.roundRect(ctx, x, y, w, 13, 6);
    ctx.fillStyle = darkColor;
    ctx.fill();
    // Seat cushions
    this.roundRect(ctx, x + 6, y + 10, w - 12, h - 10, 8);
    ctx.fillStyle = mainColor;
    ctx.fill();
    ctx.strokeStyle = darkColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Cushion divider
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 12);
    ctx.lineTo(x + w / 2, y + h - 2);
    ctx.stroke();
    // Armrests
    this.roundRect(ctx, x, y + 6, 12, h - 6, 5);
    ctx.fillStyle = darkColor;
    ctx.fill();
    this.roundRect(ctx, x + w - 12, y + 6, 12, h - 6, 5);
    ctx.fill();
  }

  drawSofaVertical(ctx, x, y, w, h, mainColor, darkColor) {
    // Backrest on right
    this.roundRect(ctx, x + w - 13, y, 13, h, 6);
    ctx.fillStyle = darkColor;
    ctx.fill();
    // Seat cushions
    this.roundRect(ctx, x, y + 6, w - 10, h - 12, 8);
    ctx.fillStyle = mainColor;
    ctx.fill();
    ctx.strokeStyle = darkColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Divider
    ctx.beginPath();
    ctx.moveTo(x + 2, y + h / 2);
    ctx.lineTo(x + w - 12, y + h / 2);
    ctx.stroke();
    // Armrests
    this.roundRect(ctx, x + 2, y, w - 4, 11, 5);
    ctx.fillStyle = darkColor;
    ctx.fill();
    this.roundRect(ctx, x + 2, y + h - 11, w - 4, 11, 5);
    ctx.fill();
  }

  drawBookshelf(ctx, x, y, w, h) {
    this.roundRect(ctx, x, y, w, h, 7);
    ctx.fillStyle = '#9c6b3f';
    ctx.fill();
    ctx.strokeStyle = '#754e2b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Colorful book spines
    const bookColors = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6'];
    const count = Math.floor((w - 14) / 11);
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = bookColors[i % bookColors.length];
      ctx.fillRect(x + 8 + i * 11, y + 6, 8, h - 12);
    }
  }

  drawPottedPlant(ctx, x, y, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Shadow
    ctx.beginPath();
    ctx.ellipse(0, 6, 20, 12, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.12)';
    ctx.fill();

    // Terracotta pot
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#c97b53';
    ctx.fill();
    ctx.strokeStyle = '#a35d3b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Soil
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#6b4c35';
    ctx.fill();

    // Layered leaves
    const leaves = [
      { lx: -9, ly: -5, r: 9, c: '#38985a' },
      { lx: 9, ly: -4, r: 9, c: '#3fa864' },
      { lx: -6, ly: 7, r: 8, c: '#348e54' },
      { lx: 7, ly: 6, r: 8, c: '#48b870' },
      { lx: 0, ly: -2, r: 10, c: '#5cc982' },
    ];
    for (const lf of leaves) {
      ctx.beginPath();
      ctx.arc(lf.lx, lf.ly, lf.r, 0, Math.PI * 2);
      ctx.fillStyle = lf.c;
      ctx.fill();
    }
    ctx.restore();
  }

  drawWallPropsAndPlants(ctx) {
    // Bookshelves along walls (non-blocking decorative furniture)
    this.drawBookshelf(ctx, 430, 66, 98, 28);
    this.drawBookshelf(ctx, 592, 66, 98, 28);
    this.drawBookshelf(ctx, 455, 684, 110, 26);
    this.drawBookshelf(ctx, 580, 684, 110, 26);

    // Lush corner & accent potted plants (non-blocking)
    const plants = [
      { x: 74, y: 88, s: 1.05 },
      { x: WORLD_WIDTH - 74, y: 88, s: 1.05 },
      { x: 74, y: WORLD_HEIGHT - 74, s: 1.05 },
      { x: WORLD_WIDTH - 74, y: WORLD_HEIGHT - 74, s: 1.05 },
      { x: 560, y: 82, s: 0.92 },
      { x: 752, y: 660, s: 0.85 },
      { x: 394, y: 126, s: 0.82 },
    ];
    for (const p of plants) {
      this.drawPottedPlant(ctx, p.x, p.y, p.s);
    }
  }

  drawZones(ctx) {
    for (const zone of LOBBY_ZONES) {
      const isInside = this.activeZoneId === zone.id;

      if (zone.id === 'word-chain') {
        this.drawZoneRug(ctx, 110, 116, 270, 232, '#e2f4e9', '#a8d8ba');
        this.drawWordChainFurniture(ctx, zone);
      } else if (zone.id === 'speed-quiz') {
        this.drawZoneRug(ctx, 738, 116, 274, 234, '#fef3d9', '#f0cb82');
        this.drawSpeedQuizFurniture(ctx, zone);
      } else if (zone.id === 'word-scramble') {
        this.drawZoneRug(ctx, 110, 434, 270, 232, '#f0e9fe', '#cbb5fa');
        this.drawScrambleFurniture(ctx, zone);
      } else if (zone.id === 'leaderboard') {
        this.drawLeaderboardFurniture(ctx, zone);
      }

      this.drawInteractionRing(ctx, zone, isInside);
      this.drawZoneLabel(ctx, zone);
    }
  }

  drawZoneRug(ctx, x, y, w, h, fillColor, borderColor) {
    ctx.save();
    this.roundRect(ctx, x, y, w, h, 24);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Decorative stitched inner trim
    this.roundRect(ctx, x + 9, y + 9, w - 18, h - 18, 17);
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  drawWordChainFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Decorative chairs around study table (non-blocking)
    const chairs = [
      { x: o.x + 38, y: o.y - 12 },
      { x: o.x + o.w - 38, y: o.y - 12 },
      { x: o.x - 14, y: o.y + o.h / 2 },
      { x: o.x + o.w + 14, y: o.y + o.h / 2 },
    ];
    for (const c of chairs) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = '#8ec5a2';
      ctx.fill();
      ctx.strokeStyle = '#5fa077';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Table shadow
    this.roundRect(ctx, o.x + 3, o.y + 6, o.w, o.h, 15);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.1)';
    ctx.fill();

    // Wooden study table
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 15);
    ctx.fillStyle = '#d9a973';
    ctx.fill();
    ctx.strokeStyle = '#b4804a';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Letter tiles on table
    const letters = ['W', 'O', 'R', 'D'];
    letters.forEach((ch, idx) => {
      const tx = o.x + 22 + idx * 31;
      const ty = o.y + 27;
      this.roundRect(ctx, tx, ty, 25, 27, 6);
      ctx.fillStyle = '#fffdf8';
      ctx.fill();
      ctx.strokeStyle = '#d9c8ae';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#2f855a';
      ctx.font = '800 13px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch, tx + 12.5, ty + 14);
    });
  }

  drawSpeedQuizFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Stage shadow
    this.roundRect(ctx, o.x + 3, o.y + 6, o.w, o.h, 16);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.1)';
    ctx.fill();

    // Stage platform
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#f5b841';
    ctx.fill();
    ctx.strokeStyle = '#c88b1e';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner stage carpet
    this.roundRect(ctx, o.x + 11, o.y + 11, o.w - 22, o.h - 22, 10);
    ctx.fillStyle = '#fff7e0';
    ctx.fill();

    // Decorative spotlights
    ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
    ctx.beginPath();
    ctx.arc(o.x + 26, o.y + 24, 9, 0, Math.PI * 2);
    ctx.arc(o.x + o.w - 26, o.y + 24, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#d97706';
    ctx.font = '800 20px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚡ QUIZ', o.x + o.w / 2, o.y + o.h / 2 + 2);
  }

  drawScrambleFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Floor cushions (non-blocking)
    const cushions = [
      { x: o.x - 16, y: o.y + 26, c: '#c4b5fd' },
      { x: o.x + o.w + 16, y: o.y + 50, c: '#ddd6fe' },
    ];
    for (const cu of cushions) {
      ctx.beginPath();
      ctx.arc(cu.x, cu.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = cu.c;
      ctx.fill();
      ctx.strokeStyle = '#8b5cf6';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Shadow
    this.roundRect(ctx, o.x + 3, o.y + 6, o.w, o.h, 16);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.1)';
    ctx.fill();

    // Puzzle lounge table
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 16);
    ctx.fillStyle = '#a78bfa';
    ctx.fill();
    ctx.strokeStyle = '#7c3aed';
    ctx.lineWidth = 3;
    ctx.stroke();

    const tiles = [
      { ch: 'A', x: o.x + 28, y: o.y + 24 },
      { ch: 'C', x: o.x + 65, y: o.y + 34 },
      { ch: 'T', x: o.x + 102, y: o.y + 22 },
    ];
    for (const t of tiles) {
      this.roundRect(ctx, t.x, t.y, 25, 25, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.fillStyle = '#6d28d9';
      ctx.font = '800 13px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.ch, t.x + 12.5, t.y + 13.5);
    }
  }

  drawLeaderboardFurniture(ctx, zone) {
    const o = zone.obstacle;
    // Shadow
    this.roundRect(ctx, o.x + 3, o.y + 6, o.w, o.h, 15);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.12)';
    ctx.fill();

    // Pedestal board
    this.roundRect(ctx, o.x, o.y, o.w, o.h, 15);
    ctx.fillStyle = '#f26a4b';
    ctx.fill();
    ctx.strokeStyle = '#c44b2f';
    ctx.lineWidth = 3;
    ctx.stroke();

    this.roundRect(ctx, o.x + 9, o.y + 9, o.w - 18, o.h - 18, 9);
    ctx.fillStyle = '#fff7ed';
    ctx.fill();

    ctx.font = '24px sans-serif';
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
      zone.id === 'word-scramble' ? zone.obstacle.y + zone.obstacle.h + 24 : zone.obstacle.y - 25;

    ctx.save();
    ctx.font = '800 13.5px "Be Vietnam Pro", sans-serif';
    const textW = ctx.measureText(zone.shortTitle).width;
    const pillW = textW + 24;
    const pillH = 26;

    this.roundRect(ctx, zone.x - pillW / 2, labelY - pillH / 2, pillW, pillH, 13);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.strokeStyle = this.hexWithAlpha(zone.accent, 0.48);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(zone.shortTitle, zone.x, labelY + 0.5);

    if (zone.status === 'soon') {
      const badgeY = labelY + 22;
      ctx.font = '700 10.5px "Be Vietnam Pro", sans-serif';
      const bw = 80;
      this.roundRect(ctx, zone.x - bw / 2, badgeY - 9.5, bw, 19, 9.5);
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

  drawAvatarBody(ctx, actor) {
    const bob = actor.moving ? Math.abs(Math.sin(actor.walkPhase)) * 4.5 : 0;
    const drawY = actor.y - bob;

    ctx.save();
    if (actor.inMatch) {
      ctx.globalAlpha = 0.82;
    }

    // Ground shadow
    ctx.beginPath();
    ctx.ellipse(actor.x, actor.y + actor.radius - 2, actor.radius * 0.78, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.17)';
    ctx.fill();

    // Subtle highlight ring for local player
    if (actor.isPlayer) {
      ctx.beginPath();
      ctx.arc(actor.x, drawY, actor.radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(47, 133, 90, 0.5)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Circular avatar
    ctx.beginPath();
    ctx.arc(actor.x, drawY, actor.radius, 0, Math.PI * 2);
    ctx.fillStyle = actor.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Avatar emoji/icon
    ctx.font = '19px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(actor.icon, actor.x, drawY + 1);
    ctx.restore();
  }

  // Nameplate with status dot ABOVE avatar head + Quick Chat bubble above nameplate
  drawAvatarOverlay(ctx, actor, nowMs) {
    const bob = actor.moving ? Math.abs(Math.sin(actor.walkPhase)) * 4.5 : 0;
    const drawY = actor.y - bob;

    const statusKey = actor.isBot
      ? 'online'
      : actor.status || computePlayerStatus({ zone: actor.zone, inMatch: actor.inMatch });
    const statusDotColor = STATUS_COLORS[statusKey] || STATUS_COLORS.online;

    const label = actor.isPlayer ? `${actor.name} (Bạn)` : actor.name;

    ctx.save();
    ctx.font = '700 11.5px "Be Vietnam Pro", sans-serif';
    const textW = ctx.measureText(label).width;
    const dotSize = 7;
    const padLeft = 8;
    const gap = 6;
    const padRight = 9;
    const pillW = padLeft + dotSize + gap + textW + padRight;
    const pillH = 21;
    const pillX = actor.x - pillW / 2;
    const pillY = drawY - actor.radius - 16;

    // Compact dark rounded-rectangle nameplate above head
    this.roundRect(ctx, pillX, pillY - pillH / 2, pillW, pillH, 10.5);
    ctx.fillStyle = actor.isBot ? 'rgba(30, 41, 59, 0.72)' : 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Status dot (green = online, yellow = waiting, red = playing)
    ctx.beginPath();
    ctx.arc(pillX + padLeft + dotSize / 2, pillY, dotSize / 2, 0, Math.PI * 2);
    ctx.fillStyle = statusDotColor;
    ctx.fill();

    // Name text
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + padLeft + dotSize + gap, pillY + 0.5);

    // Quick Chat Bubble (4s duration with gentle fade-out in last 350ms)
    const remainingMs = (actor.chatExpireAt || 0) - nowMs;
    if (actor.chatText && remainingMs > 0) {
      const alpha = remainingMs < 350 ? Math.max(0, remainingMs / 350) : 1;
      ctx.globalAlpha = alpha;

      ctx.font = '600 11.5px "Be Vietnam Pro", sans-serif';
      const msgW = ctx.measureText(actor.chatText).width;
      const bw = Math.max(46, msgW + 20);
      const bh = 26;
      const bx = actor.x - bw / 2;
      const by = pillY - pillH / 2 - bh / 2 - 10;

      // Bubble body
      this.roundRect(ctx, bx, by - bh / 2, bw, bh, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Pointer tail toward nameplate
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

      // Cover tail top seam cleanly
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
