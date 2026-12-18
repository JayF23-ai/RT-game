// Quest Dungeon (Solo PvE) + Gacha Chests + Equipment Inventory + Separate Dungeon Leaderboard
// Lazy-loads 5 chapters from chapters/chapters-index.json, persists detailed progress in localStorage
// per Nickname, and syncs milestone summaries to Firebase RTDB `dungeonLeaderboard/{playerKey}`.

import { nicknameToKey } from '../firebase-client.js?v=20261220';
import {
  RARITY_META,
  drawEquippedCharacter,
  renderEquippedPreview,
} from '../utils/character-renderer.js?v=20261220';

const BASE_HP = 100;
const BASE_ATK = 22;
const BASE_CRIT = 10;
const BASE_HINT_COST = 12;
const DUNGEON_LB_CACHE_KEY = 'vocabhub_dungeon_lb_cache_v1';

const SLOT_LABELS = {
  weapon: '⚔️ Vũ khí',
  shield: '🛡️ Khiên / Giáp',
  charm: '✨ Phụ kiện',
};

function normalizeAnswerText(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function scaleItemStat(baseVal, level = 1) {
  const val = Number(baseVal) || 0;
  if (val <= 0) return 0;
  const lv = Math.max(1, Number(level) || 1);
  return Math.round(val * (1 + (lv - 1) * 0.12));
}

export class QuestDungeonGame {
  constructor({ realtimeService, onEquipmentChange, onExit }) {
    this.rt = realtimeService;
    this.onEquipmentChange = onEquipmentChange;
    this.onExit = onExit;

    this.playerProfile = { name: 'Người chơi', color: '#2F855A', outfit: 'hoodie', icon: '🧥' };
    this.itemsCatalog = [];
    this.itemsMap = new Map();
    this.chaptersIndex = [];
    this.chapterCache = new Map();

    // Local per-nickname save state
    this.saveData = this.createEmptySave();

    // Separate Firebase `dungeonLeaderboard` entries
    this.dungeonLeaderboardEntries = [];
    this.lbUnsubscribe = null;
    this.lbSubscribedMode = null;
    this.onDungeonLeaderboardUpdate = null;

    // Navigation sub-view state: 'chapters' | 'stages' | 'battle'
    this.subView = 'chapters';
    this.selectedChapterMeta = null;
    this.selectedChapterData = null;

    // Battle state
    this.battleActive = false;
    this.battleRafId = null;
    this.battleElapsed = 0;
    this.battleLastTs = 0;
    this.currentStageNum = 1; // 1..5 or 6 (Boss)
    this.isBossStage = false;
    this.stageQuestions = [];
    this.questionIdx = 0;
    this.encounteredQuestions = [];
    this.stageScore = 0;
    this.combo = 0;
    this.hintsLeft = 2;
    this.potionsLeft = 2;
    this.hintUsedOnCurrentQ = false;
    this.answeringLocked = false;

    this.heroHp = BASE_HP;
    this.heroMaxHp = BASE_HP;
    this.enemyHp = 80;
    this.enemyMaxHp = 80;
    this.enemyMeta = { name: 'Quái vật', icon: '👾', atk: 12 };

    // Battle Canvas VFX state
    this.heroAnim = 'idle';
    this.heroAnimTimer = 0;
    this.enemyAnim = 'idle';
    this.enemyAnimTimer = 0;
    this.shakeTimer = 0;
    this.redFlashAlpha = 0;
    this.floatingTexts = [];

    // Cache DOM elements
    this.els = {
      backLobbyBtn: document.getElementById('qd-back-lobby-btn'),
      gearBtn: document.getElementById('qd-gear-btn'),
      lbBtn: document.getElementById('qd-lb-btn'),

      hubView: document.getElementById('qd-view-hub'),
      stagesView: document.getElementById('qd-view-stages'),
      battleView: document.getElementById('qd-view-battle'),

      heroStatsBar: document.getElementById('qd-hero-stats-bar'),
      chaptersGrid: document.getElementById('qd-chapters-grid'),

      stagesBackBtn: document.getElementById('qd-stages-back-btn'),
      stagesChapterTitle: document.getElementById('qd-stages-chapter-title'),
      stagesList: document.getElementById('qd-stages-list'),

      battleExitBtn: document.getElementById('qd-battle-exit-btn'),
      battleStageTrack: document.getElementById('qd-stage-track'),
      battleCombo: document.getElementById('qd-combo-badge'),
      battleScore: document.getElementById('qd-battle-score'),
      battleCanvas: document.getElementById('qd-battle-canvas'),

      qDirection: document.getElementById('qd-q-direction'),
      qProgress: document.getElementById('qd-q-progress'),
      qPrompt: document.getElementById('qd-q-prompt'),
      qChoices: document.getElementById('qd-q-choices'),
      qForm: document.getElementById('qd-answer-form'),
      qInput: document.getElementById('qd-answer-input'),
      qFeedback: document.getElementById('qd-q-feedback'),
      hintBtn: document.getElementById('qd-hint-btn'),
      potionBtn: document.getElementById('qd-potion-btn'),

      // Modals
      gearModal: document.getElementById('qd-gear-modal'),
      gearCloseBtn: document.getElementById('qd-gear-close-btn'),
      gearPreviewCanvas: document.getElementById('qd-gear-preview-canvas'),
      gearStatsSummary: document.getElementById('qd-gear-stats-summary'),
      gearSlots: document.getElementById('qd-gear-slots'),
      gearBag: document.getElementById('qd-gear-bag'),

      resultModal: document.getElementById('qd-result-modal'),
      resultEmoji: document.getElementById('qd-result-emoji'),
      resultTitle: document.getElementById('qd-result-title'),
      resultSubtitle: document.getElementById('qd-result-subtitle'),
      chestBox: document.getElementById('qd-chest-box'),
      bossRecap: document.getElementById('qd-boss-recap'),
      resultPrimaryBtn: document.getElementById('qd-result-primary-btn'),
      resultBackBtn: document.getElementById('qd-result-back-btn'),

      dungeonLbModal: document.getElementById('qd-lb-modal'),
      dungeonLbCloseBtn: document.getElementById('qd-lb-close-btn'),
      dungeonLbSummary: document.getElementById('qd-lb-summary'),
      dungeonLbList: document.getElementById('qd-lb-list'),
    };

    this.battleLoop = this.battleLoop.bind(this);
    this.bindEvents();
  }

  createEmptySave() {
    return {
      clearedStages: {}, // { workplace: [1,2,3] } (6 = Boss)
      wrongQuestions: {}, // { workplace: ['wp_1_2'] }
      bestScore: 0,
      inventory: {}, // { itemId: { level: 1, count: 1 } }
      equipped: { weapon: null, shield: null, charm: null },
    };
  }

  async init() {
    this.loadCachedLeaderboard();
    await Promise.all([this.loadItemsData(), this.loadChaptersIndex()]);
  }

  async loadItemsData() {
    try {
      const res = await fetch('./items-data.json?v=20261220');
      if (!res.ok) throw new Error('HTTP error');
      const data = await res.json();
      if (Array.isArray(data)) {
        this.itemsCatalog = data;
        this.itemsMap.clear();
        for (const item of data) {
          this.itemsMap.set(item.id, item);
        }
      }
    } catch (err) {
      console.warn('[QuestDungeon] Không tải được items-data.json:', err);
    }
  }

  async loadChaptersIndex() {
    try {
      const res = await fetch('./chapters/chapters-index.json?v=20261220');
      if (!res.ok) throw new Error('HTTP error');
      const data = await res.json();
      if (Array.isArray(data)) {
        this.chaptersIndex = data;
      }
    } catch (err) {
      console.warn('[QuestDungeon] Không tải được chapters-index.json:', err);
    }
  }

  async loadChapterData(chapterMeta) {
    if (this.chapterCache.has(chapterMeta.id)) {
      return this.chapterCache.get(chapterMeta.id);
    }
    const res = await fetch(`./${chapterMeta.file}?v=20261220`);
    if (!res.ok) throw new Error(`Không tải được ${chapterMeta.file}`);
    const data = await res.json();
    this.chapterCache.set(chapterMeta.id, data);
    return data;
  }

  // ==========================================================================
  // LOCAL STORAGE PERSISTENCE (PER NICKNAME) & STATS
  // ==========================================================================

  getStorageKey(name) {
    const key = nicknameToKey(name || 'guest') || 'guest';
    return `vocabhub_dungeon_v1_${key}`;
  }

  loadProfileProgress(profile) {
    this.playerProfile = { ...profile };
    try {
      const raw = localStorage.getItem(this.getStorageKey(profile.name));
      if (raw) {
        const parsed = JSON.parse(raw);
        this.saveData = {
          clearedStages: parsed.clearedStages && typeof parsed.clearedStages === 'object' ? parsed.clearedStages : {},
          wrongQuestions: parsed.wrongQuestions && typeof parsed.wrongQuestions === 'object' ? parsed.wrongQuestions : {},
          bestScore: Number(parsed.bestScore) || 0,
          inventory: parsed.inventory && typeof parsed.inventory === 'object' ? parsed.inventory : {},
          equipped: {
            weapon: parsed.equipped?.weapon || null,
            shield: parsed.equipped?.shield || null,
            charm: parsed.equipped?.charm || null,
          },
        };
        return;
      }
    } catch {
      // Fall through to empty save
    }
    this.saveData = this.createEmptySave();
  }

  persistSave() {
    try {
      localStorage.setItem(this.getStorageKey(this.playerProfile.name), JSON.stringify(this.saveData));
    } catch {
      // Ignore quota errors
    }
  }

  getResolvedItem(itemId) {
    if (!itemId) return null;
    const base = this.itemsMap.get(itemId);
    if (!base) return null;
    const owned = this.saveData.inventory[itemId];
    const level = owned ? Math.max(1, Number(owned.level) || 1) : 1;
    return {
      ...base,
      level,
      atk: scaleItemStat(base.atk, level),
      hp: scaleItemStat(base.hp, level),
      crit: scaleItemStat(base.crit, level),
      hintDiscount: scaleItemStat(base.hintDiscount, level),
    };
  }

  getResolvedEquipped() {
    return {
      weapon: this.getResolvedItem(this.saveData.equipped.weapon),
      shield: this.getResolvedItem(this.saveData.equipped.shield),
      charm: this.getResolvedItem(this.saveData.equipped.charm),
    };
  }

  // Compact payload suitable for Firebase presence & dungeonLeaderboard
  getCompactEquippedPayload() {
    const eq = this.getResolvedEquipped();
    const pack = (item) =>
      item ? { id: item.id, rarity: item.rarity, visual: item.visual, level: item.level } : null;
    return {
      weapon: pack(eq.weapon),
      shield: pack(eq.shield),
      charm: pack(eq.charm),
    };
  }

  getTotalStats() {
    const eq = this.getResolvedEquipped();
    const list = [eq.weapon, eq.shield, eq.charm].filter(Boolean);

    let atk = BASE_ATK;
    let maxHp = BASE_HP;
    let crit = BASE_CRIT;
    let hintDiscount = 0;

    for (const item of list) {
      atk += item.atk;
      maxHp += item.hp;
      crit += item.crit;
      hintDiscount += item.hintDiscount;
    }

    crit = Math.min(75, crit);
    const hintCost = Math.max(2, BASE_HINT_COST - hintDiscount);
    const powerScore = Math.round(atk * 5 + maxHp * 0.8 + crit * 4);

    return { atk, maxHp, crit, hintDiscount, hintCost, powerScore };
  }

  getProgressCounts() {
    const chapterIds =
      this.chaptersIndex.length > 0
        ? this.chaptersIndex.map((c) => c.id)
        : Object.keys(this.saveData.clearedStages || {});
    const totalChapters = Math.max(5, this.chaptersIndex.length || 5);
    const totalStages = totalChapters * 6;

    let stagesCleared = 0;
    let chaptersCleared = 0;
    for (const chId of chapterIds) {
      const arr = Array.isArray(this.saveData.clearedStages?.[chId])
        ? this.saveData.clearedStages[chId]
        : [];
      const uniqueStages = new Set(arr.map((n) => Number(n)).filter((n) => n >= 1 && n <= 6));
      stagesCleared += uniqueStages.size;
      if (uniqueStages.has(6)) chaptersCleared += 1;
    }

    const completedAll = chaptersCleared >= totalChapters && stagesCleared >= totalStages;
    return { chaptersCleared, stagesCleared, totalChapters, totalStages, completedAll };
  }

  // ==========================================================================
  // SEPARATE FIREBASE DUNGEON LEADERBOARD (`dungeonLeaderboard/{playerKey}`)
  // ==========================================================================

  normalizeLeaderboardEntry(key, val) {
    if (!val || typeof val !== 'object') return null;
    const rawName = String(val.nickname || val.name || '').trim();
    if (!rawName) return null;

    const totalChapters = Math.max(5, this.chaptersIndex.length || 5);
    const totalStages = totalChapters * 6;
    const chaptersCleared = Math.max(0, Number(val.chaptersCleared) || 0);
    const stagesCleared = Math.max(0, Number(val.stagesCleared) || 0);
    const dungeonScore = Math.max(0, Number(val.dungeonScore) || 0);
    const powerScore = Math.max(0, Number(val.powerScore) || 0);
    const equipped = val.equipped && typeof val.equipped === 'object' ? val.equipped : {};
    const completedAll =
      Boolean(val.completedAll) || (chaptersCleared >= totalChapters && stagesCleared >= totalStages);

    return {
      key: String(key || val.key || nicknameToKey(rawName)),
      name: rawName,
      nickname: rawName,
      color: val.color || '#2F855A',
      outfit: val.outfit || 'hoodie',
      icon: val.icon || '🧥',
      chaptersCleared,
      stagesCleared,
      dungeonScore,
      powerScore,
      equipped: {
        weapon: equipped.weapon || null,
        shield: equipped.shield || null,
        charm: equipped.charm || null,
      },
      completedAll,
      updatedAt: Number(val.updatedAt) || 0,
    };
  }

  loadCachedLeaderboard() {
    try {
      const raw = localStorage.getItem(DUNGEON_LB_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.dungeonLeaderboardEntries = parsed
          .map((e) => this.normalizeLeaderboardEntry(e?.key, e))
          .filter(Boolean);
      }
    } catch {
      // Ignore cache read errors
    }
  }

  saveCachedLeaderboard() {
    try {
      localStorage.setItem(DUNGEON_LB_CACHE_KEY, JSON.stringify(this.dungeonLeaderboardEntries));
    } catch {
      // Ignore cache write errors
    }
  }

  upsertLocalEntryInCache(entry) {
    if (!entry || !entry.key) return;
    const idx = this.dungeonLeaderboardEntries.findIndex((e) => e.key === entry.key);
    if (idx >= 0) {
      this.dungeonLeaderboardEntries[idx] = entry;
    } else {
      this.dungeonLeaderboardEntries.push(entry);
    }
    this.saveCachedLeaderboard();
  }

  buildLocalLeaderboardEntry() {
    const rawName = String(this.playerProfile?.name || '').trim();
    if (!rawName) return null;
    const key = nicknameToKey(rawName);
    if (!key) return null;

    const stats = this.getTotalStats();
    const counts = this.getProgressCounts();
    return {
      key,
      name: rawName,
      nickname: rawName,
      color: this.playerProfile.color || '#2F855A',
      outfit: this.playerProfile.outfit || 'hoodie',
      icon: this.playerProfile.icon || '🧥',
      chaptersCleared: counts.chaptersCleared,
      stagesCleared: counts.stagesCleared,
      dungeonScore: Math.max(0, Number(this.saveData?.bestScore) || 0),
      powerScore: stats.powerScore,
      equipped: this.getCompactEquippedPayload(),
      completedAll: counts.completedAll,
      updatedAt: this.rt ? this.rt.getServerNow() : Date.now(),
    };
  }

  notifyLeaderboardUI() {
    if (this.els.dungeonLbModal && !this.els.dungeonLbModal.hidden) {
      this.renderDungeonLeaderboard(this.els.dungeonLbList, this.els.dungeonLbSummary);
    }
    if (this.onDungeonLeaderboardUpdate) {
      this.onDungeonLeaderboardUpdate(this.dungeonLeaderboardEntries);
    }
  }

  startLeaderboardListener() {
    if (!this.rt) return;
    // Re-subscribe if RealtimeService switched from local fallback to live Firebase
    if (this.lbUnsubscribe && this.lbSubscribedMode === this.rt.mode) return;
    if (this.lbUnsubscribe) {
      try {
        this.lbUnsubscribe();
      } catch {
        // Ignore cleanup errors
      }
      this.lbUnsubscribe = null;
    }

    this.lbSubscribedMode = this.rt.mode;
    this.lbUnsubscribe = this.rt.subscribePath(
      'dungeonLeaderboard',
      (data) => {
        if (data && typeof data === 'object') {
          const parsed = Object.entries(data)
            .map(([key, val]) => this.normalizeLeaderboardEntry(key, val))
            .filter(Boolean);
          if (parsed.length > 0) {
            this.dungeonLeaderboardEntries = parsed;
            this.saveCachedLeaderboard();
          }
        }
        this.notifyLeaderboardUI();
      },
      () => {
        // Firebase query failed or missing index: keep cached/local data instead of clearing
        if (this.dungeonLeaderboardEntries.length === 0) {
          this.loadCachedLeaderboard();
        }
        this.notifyLeaderboardUI();
      }
    );
  }

  // Writes ONLY on milestones (new stage clear, boss defeat, new high score, gear change)
  async syncDungeonLeaderboardMilestone() {
    const entry = this.buildLocalLeaderboardEntry();
    if (!entry) return;

    // Always update local cache immediately so BXH is never empty even offline
    this.upsertLocalEntryInCache(entry);

    if (!this.rt) {
      this.notifyLeaderboardUI();
      return;
    }

    try {
      await this.rt.setPath(`dungeonLeaderboard/${entry.key}`, entry);
    } catch (err) {
      console.warn('[QuestDungeon] Lỗi đồng bộ dungeonLeaderboard (đã giữ bản cục bộ):', err);
    }
    this.notifyLeaderboardUI();
  }

  renderDungeonLeaderboard(listEl, summaryEl) {
    const localEntry = this.buildLocalLeaderboardEntry();
    const myKey = localEntry?.key || nicknameToKey(this.playerProfile?.name || '');
    const localCounts = this.getProgressCounts();
    const localStats = this.getTotalStats();

    // Merge remote/cached entries with current player's local entry safely
    const mergedMap = new Map();
    for (const item of this.dungeonLeaderboardEntries || []) {
      const normalized = this.normalizeLeaderboardEntry(item?.key, item);
      if (normalized) {
        mergedMap.set(normalized.key, normalized);
      }
    }

    if (localEntry) {
      const remoteMe = mergedMap.get(localEntry.key);
      if (!remoteMe) {
        mergedMap.set(localEntry.key, localEntry);
      } else {
        const chaptersCleared = Math.max(remoteMe.chaptersCleared, localEntry.chaptersCleared);
        const stagesCleared = Math.max(remoteMe.stagesCleared, localEntry.stagesCleared);
        const dungeonScore = Math.max(remoteMe.dungeonScore, localEntry.dungeonScore);
        const powerScore = Math.max(remoteMe.powerScore, localEntry.powerScore);
        const completedAll =
          remoteMe.completedAll ||
          localEntry.completedAll ||
          (chaptersCleared >= localCounts.totalChapters && stagesCleared >= localCounts.totalStages);

        mergedMap.set(localEntry.key, {
          ...remoteMe,
          ...localEntry,
          chaptersCleared,
          stagesCleared,
          dungeonScore,
          powerScore,
          completedAll,
        });
      }
    }

    // Sort priority: chaptersCleared -> stagesCleared -> dungeonScore -> powerScore
    const sorted = Array.from(mergedMap.values()).sort((a, b) => {
      if (b.chaptersCleared !== a.chaptersCleared) return b.chaptersCleared - a.chaptersCleared;
      if (b.stagesCleared !== a.stagesCleared) return b.stagesCleared - a.stagesCleared;
      if (b.dungeonScore !== a.dungeonScore) return b.dungeonScore - a.dungeonScore;
      return b.powerScore - a.powerScore;
    });

    const myIdx = sorted.findIndex((e) => e.key === myKey);
    const myEntry = myIdx >= 0 ? sorted[myIdx] : localEntry;
    const isMeMax = Boolean(myEntry?.completedAll || localCounts.completedAll);

    if (summaryEl) {
      summaryEl.innerHTML = `
        <div class="lb-stat">
          <div class="lb-stat__value">${myIdx >= 0 ? `#${myIdx + 1}` : '—'}</div>
          <div class="lb-stat__label">Hạng Dungeon</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">${myEntry ? myEntry.stagesCleared : localCounts.stagesCleared}/${localCounts.totalStages}${isMeMax ? ' 👑' : ''}</div>
          <div class="lb-stat__label">${isMeMax ? 'MAX · Hoàn thành' : 'Màn đã vượt'}</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">⚡ ${myEntry ? myEntry.powerScore : localStats.powerScore}</div>
          <div class="lb-stat__label">Lực chiến</div>
        </div>
      `;
    }

    if (!listEl) return;
    listEl.innerHTML = '';

    if (sorted.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'lb-row';
      empty.textContent = 'Chưa có thám hiểm giả nào ghi danh. Hãy vượt ải đầu tiên trong Quest Dungeon!';
      listEl.appendChild(empty);
      return;
    }

    sorted.forEach((member, idx) => {
      const isMe = member.key === myKey;
      const li = document.createElement('li');
      li.className = `lb-row${isMe ? ' lb-row--me' : ''}`;

      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
      const gearCount = ['weapon', 'shield', 'charm'].filter((s) => member.equipped?.[s]).length;
      const isMax =
        Boolean(member.completedAll) ||
        (member.chaptersCleared >= localCounts.totalChapters &&
          member.stagesCleared >= localCounts.totalStages);

      li.innerHTML = `
        <div class="lb-rank">${medal}</div>
        <span class="mini-avatar" style="--avatar-bg: ${member.color};">${member.icon}</span>
        <div class="lb-info">
          <div class="lb-name">
            ${this.escapeHtml(member.nickname || member.name)}
            ${isMe ? '<span class="lb-badge">Bạn</span>' : ''}
            ${isMax ? '<span class="qd-max-badge">👑 MAX · Hoàn thành</span>' : ''}
          </div>
          <div class="lb-sub">
            🏰 ${member.chaptersCleared}/${localCounts.totalChapters} chương · ${member.stagesCleared}/${localCounts.totalStages} màn · ⚡ ${member.powerScore} (${gearCount}/3 đồ)
          </div>
        </div>
        <div class="lb-points">${member.dungeonScore} đ</div>
      `;
      listEl.appendChild(li);
    });
  }

  // ==========================================================================
  // EVENTS & NAVIGATION
  // ==========================================================================

  bindEvents() {
    this.els.backLobbyBtn.addEventListener('click', () => {
      this.stop();
      if (this.onExit) this.onExit();
    });

    this.els.gearBtn.addEventListener('click', () => this.openGearModal());
    this.els.gearCloseBtn.addEventListener('click', () => {
      this.els.gearModal.hidden = true;
    });
    this.els.gearModal.addEventListener('click', (e) => {
      if (e.target === this.els.gearModal) this.els.gearModal.hidden = true;
    });

    this.els.lbBtn.addEventListener('click', () => {
      this.renderDungeonLeaderboard(this.els.dungeonLbList, this.els.dungeonLbSummary);
      this.els.dungeonLbModal.hidden = false;
    });
    this.els.dungeonLbCloseBtn.addEventListener('click', () => {
      this.els.dungeonLbModal.hidden = true;
    });
    this.els.dungeonLbModal.addEventListener('click', (e) => {
      if (e.target === this.els.dungeonLbModal) this.els.dungeonLbModal.hidden = true;
    });

    this.els.stagesBackBtn.addEventListener('click', () => {
      this.showSubView('chapters');
    });

    this.els.battleExitBtn.addEventListener('click', () => {
      this.stopBattleLoop();
      this.showSubView('stages');
    });

    this.els.qForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.answeringLocked || !this.battleActive) return;
      const val = this.els.qInput.value.trim();
      if (!val) return;
      this.evaluateAnswer(val);
    });

    this.els.hintBtn.addEventListener('click', () => this.useHint());
    this.els.potionBtn.addEventListener('click', () => this.usePotion());

    this.els.resultBackBtn.addEventListener('click', () => {
      this.els.resultModal.hidden = true;
      this.stopBattleLoop();
      this.renderStagesList();
      this.showSubView('stages');
    });
  }

  start(profile) {
    this.loadProfileProgress(profile);
    this.els.gearModal.hidden = true;
    this.els.resultModal.hidden = true;
    this.els.dungeonLbModal.hidden = true;
    this.showSubView('chapters');
  }

  stop() {
    this.stopBattleLoop();
    this.els.gearModal.hidden = true;
    this.els.resultModal.hidden = true;
    this.els.dungeonLbModal.hidden = true;
  }

  showSubView(viewName) {
    this.subView = viewName;
    this.els.hubView.hidden = viewName !== 'chapters';
    this.els.stagesView.hidden = viewName !== 'stages';
    this.els.battleView.hidden = viewName !== 'battle';

    if (viewName === 'chapters') {
      this.renderHeroStatsBar();
      this.renderChaptersGrid();
    } else if (viewName === 'stages') {
      this.renderStagesList();
    }
  }

  renderHeroStatsBar() {
    const stats = this.getTotalStats();
    const counts = this.getProgressCounts();
    this.els.heroStatsBar.innerHTML = `
      <span class="qd-stat-pill">⚔️ ATK ${stats.atk}</span>
      <span class="qd-stat-pill">❤️ HP ${stats.maxHp}</span>
      <span class="qd-stat-pill">💥 CRIT ${stats.crit}%</span>
      <span class="qd-stat-pill">⚡ Lực chiến ${stats.powerScore}</span>
      <span class="qd-stat-pill">🏰 ${counts.chaptersCleared}/${counts.totalChapters} Chương</span>
      ${counts.completedAll ? '<span class="qd-stat-pill qd-stat-pill--max">👑 MAX · Hoàn thành 100%</span>' : ''}
    `;
  }

  renderChaptersGrid() {
    this.els.chaptersGrid.innerHTML = '';
    for (const ch of this.chaptersIndex) {
      const cleared = Array.isArray(this.saveData.clearedStages[ch.id])
        ? this.saveData.clearedStages[ch.id]
        : [];
      const bossDone = cleared.includes(6);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `qd-chapter-card${bossDone ? ' qd-chapter-card--cleared' : ''}`;
      card.style.setProperty('--chapter-accent', ch.accent || '#2F855A');
      card.innerHTML = `
        <div class="qd-chapter-card__icon">${ch.icon}</div>
        <div class="qd-chapter-card__body">
          <div class="qd-chapter-card__title">${this.escapeHtml(ch.title)}</div>
          <div class="qd-chapter-card__sub">${this.escapeHtml(ch.subtitle)}</div>
          <div class="qd-chapter-card__meta">
            <span>Boss: ${ch.bossIcon} ${this.escapeHtml(ch.bossName)}</span>
            <span class="qd-chapter-progress">${cleared.length}/6 ${bossDone ? '✅' : ''}</span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => this.openChapter(ch));
      this.els.chaptersGrid.appendChild(card);
    }
  }

  async openChapter(chapterMeta) {
    this.selectedChapterMeta = chapterMeta;
    this.els.stagesChapterTitle.textContent = `${chapterMeta.icon} ${chapterMeta.title}`;
    this.els.stagesList.innerHTML = '<div class="qd-loading">Đang tải dữ liệu chương...</div>';
    this.showSubView('stages');

    try {
      this.selectedChapterData = await this.loadChapterData(chapterMeta);
      this.renderStagesList();
    } catch (err) {
      this.els.stagesList.innerHTML = `<div class="qd-loading">Không tải được chương: ${this.escapeHtml(err.message)}</div>`;
    }
  }

  renderStagesList() {
    if (!this.selectedChapterData) return;
    const ch = this.selectedChapterData;
    const cleared = Array.isArray(this.saveData.clearedStages[ch.id])
      ? this.saveData.clearedStages[ch.id]
      : [];

    this.els.stagesList.innerHTML = '';

    // 5 Normal Stages (Stage 1 always unlocked; Stage N unlocked if N-1 cleared; replayable anytime)
    for (const st of ch.stages) {
      const isCleared = cleared.includes(st.stage);
      const isUnlocked = st.stage === 1 || cleared.includes(st.stage - 1) || isCleared;

      const row = document.createElement('div');
      row.className = `qd-stage-row${isCleared ? ' qd-stage-row--cleared' : ''}${
        !isUnlocked ? ' qd-stage-row--locked' : ''
      }`;
      row.innerHTML = `
        <div class="qd-stage-row__left">
          <span class="qd-stage-icon">${st.monster.icon}</span>
          <div>
            <div class="qd-stage-title">${this.escapeHtml(st.title)}</div>
            <div class="qd-stage-sub">${this.escapeHtml(st.monster.name)} · ❤️ ${st.monster.hp} HP · Rương Bạc 🥈</div>
          </div>
        </div>
        <button type="button" class="btn ${isCleared ? 'btn--surface' : 'btn--primary'} btn--sm" ${
        !isUnlocked ? 'disabled' : ''
      }>
          ${!isUnlocked ? '🔒 Khóa' : isCleared ? 'Chơi lại' : 'Chiến đấu'}
        </button>
      `;
      if (isUnlocked) {
        row.querySelector('button').addEventListener('click', () => this.startStageBattle(st.stage));
      }
      this.els.stagesList.appendChild(row);
    }

    // Stage 6: Chapter Boss (Unlocked only after clearing all 5 normal stages)
    const allNormalsCleared = [1, 2, 3, 4, 5].every((n) => cleared.includes(n));
    const bossCleared = cleared.includes(6);
    const bossRow = document.createElement('div');
    bossRow.className = `qd-stage-row qd-stage-row--boss${bossCleared ? ' qd-stage-row--cleared' : ''}${
      !allNormalsCleared ? ' qd-stage-row--locked' : ''
    }`;
    bossRow.innerHTML = `
      <div class="qd-stage-row__left">
        <span class="qd-stage-icon">${ch.boss.icon}</span>
        <div>
          <div class="qd-stage-title">👑 BOSS: ${this.escapeHtml(ch.boss.name)}</div>
          <div class="qd-stage-sub">Tổng hợp từ/câu cả chương (ưu tiên câu từng sai) · Rương Vàng 🏆</div>
        </div>
      </div>
      <button type="button" class="btn ${bossCleared ? 'btn--surface' : 'btn--primary'} btn--sm" ${
      !allNormalsCleared ? 'disabled' : ''
    }>
        ${!allNormalsCleared ? '🔒 Vượt 5 màn' : bossCleared ? 'Đấu lại Boss' : '⚔️ Hạ Boss'}
      </button>
    `;
    if (allNormalsCleared) {
      bossRow.querySelector('button').addEventListener('click', () => this.startStageBattle(6));
    }
    this.els.stagesList.appendChild(bossRow);
  }

  // ==========================================================================
  // 3-TIER COMBAT ARENA (CANVAS + QUESTION LOOP)
  // ==========================================================================

  startStageBattle(stageNum) {
    const ch = this.selectedChapterData;
    if (!ch) return;

    this.currentStageNum = stageNum;
    this.isBossStage = stageNum === 6;

    const stats = this.getTotalStats();
    this.heroMaxHp = stats.maxHp;
    this.heroHp = stats.maxHp;
    this.stageScore = 0;
    this.combo = 0;
    this.hintsLeft = 2;
    this.potionsLeft = 2;
    this.answeringLocked = false;
    this.encounteredQuestions = [];
    this.floatingTexts = [];
    this.heroAnim = 'idle';
    this.enemyAnim = 'idle';
    this.shakeTimer = 0;
    this.redFlashAlpha = 0;

    if (this.isBossStage) {
      this.enemyMeta = { ...ch.boss };
      this.enemyMaxHp = ch.boss.hp;
      this.enemyHp = ch.boss.hp;
      this.stageQuestions = this.buildBossQuestionDeck(ch);
    } else {
      const stageData = ch.stages.find((s) => s.stage === stageNum);
      if (!stageData) return;
      this.enemyMeta = { ...stageData.monster };
      this.enemyMaxHp = stageData.monster.hp;
      this.enemyHp = stageData.monster.hp;
      this.stageQuestions = [...stageData.questions];
    }

    this.questionIdx = 0;
    this.els.resultModal.hidden = true;
    this.showSubView('battle');
    this.renderBattleTrack();
    this.updateBattleHud();
    this.renderCurrentQuestion();
    this.startBattleLoop();
  }

  buildBossQuestionDeck(chapterData) {
    const allQs = chapterData.stages.flatMap((s) => s.questions);
    const wrongIds = new Set(this.saveData.wrongQuestions[chapterData.id] || []);

    const prioritized = allQs.filter((q) => wrongIds.has(q.id));
    const others = allQs.filter((q) => !wrongIds.has(q.id));

    // Shuffle both pools
    const shuffle = (arr) => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    return [...shuffle(prioritized), ...shuffle(others)].slice(0, 7);
  }

  renderBattleTrack() {
    const steps = [1, 2, 3, 4, 5, 6];
    this.els.battleStageTrack.innerHTML = steps
      .map((n) => {
        const label = n === 6 ? 'BOSS' : `M${n}`;
        const cls =
          n === this.currentStageNum
            ? 'qd-step qd-step--active'
            : n < this.currentStageNum
              ? 'qd-step qd-step--done'
              : 'qd-step';
        return `<span class="${cls}">${label}</span>`;
      })
      .join('');
  }

  updateBattleHud() {
    const stats = this.getTotalStats();
    this.els.battleCombo.textContent = `🔥 x${this.combo}`;
    this.els.battleScore.textContent = `${this.stageScore} đ`;
    this.els.hintBtn.textContent = `💡 Gợi ý (-${stats.hintCost}đ · ${this.hintsLeft})`;
    this.els.hintBtn.disabled = this.hintsLeft <= 0 || this.hintUsedOnCurrentQ || this.answeringLocked;
    this.els.potionBtn.textContent = `🧪 Hồi máu (${this.potionsLeft})`;
    this.els.potionBtn.disabled =
      this.potionsLeft <= 0 || this.heroHp >= this.heroMaxHp || this.answeringLocked;
  }

  renderCurrentQuestion() {
    const q = this.stageQuestions[this.questionIdx % this.stageQuestions.length];
    if (!q) return;

    if (!this.encounteredQuestions.some((item) => item.id === q.id)) {
      this.encounteredQuestions.push(q);
    }

    this.hintUsedOnCurrentQ = false;
    this.els.qDirection.textContent =
      q.direction === 'vi-to-en' ? '🇻🇳 → 🇬🇧 Dịch sang Tiếng Anh' : '🇬🇧 → 🇻🇳 Dịch sang Tiếng Việt';
    this.els.qProgress.textContent = `Câu ${this.questionIdx + 1}/${this.stageQuestions.length}`;
    this.els.qPrompt.textContent = q.prompt;
    this.els.qInput.value = '';
    this.els.qInput.disabled = false;
    this.els.qFeedback.textContent = '';
    this.els.qFeedback.className = 'qd-q-feedback';

    // Shuffled 4 choices for rapid thumb-friendly mobile tapping
    const shuffledChoices = [...q.choices].sort(() => Math.random() - 0.5);
    this.els.qChoices.innerHTML = '';
    for (const choice of shuffledChoices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qd-choice-btn';
      btn.textContent = choice;
      btn.dataset.value = choice;
      btn.addEventListener('click', () => {
        if (this.answeringLocked || !this.battleActive) return;
        this.evaluateAnswer(choice);
      });
      this.els.qChoices.appendChild(btn);
    }

    this.updateBattleHud();
  }

  evaluateAnswer(rawInput) {
    const q = this.stageQuestions[this.questionIdx % this.stageQuestions.length];
    if (!q) return;

    const normalizedUser = normalizeAnswerText(rawInput);
    const accepted = [q.displayAnswer, ...(q.acceptedAnswers || [])].map(normalizeAnswerText);
    const isCorrect = accepted.includes(normalizedUser);

    this.answeringLocked = true;
    this.els.qInput.disabled = true;
    this.els.qChoices.querySelectorAll('button').forEach((b) => {
      b.disabled = true;
      if (normalizeAnswerText(b.dataset.value) === normalizeAnswerText(q.displayAnswer)) {
        b.classList.add('qd-choice-btn--correct');
      } else if (normalizeAnswerText(b.dataset.value) === normalizedUser && !isCorrect) {
        b.classList.add('qd-choice-btn--wrong');
      }
    });

    const stats = this.getTotalStats();
    const chId = this.selectedChapterData.id;

    if (isCorrect) {
      this.combo += 1;
      const isCrit = Math.random() * 100 < stats.crit;
      const comboMult = 1 + Math.min(0.6, (this.combo - 1) * 0.15);
      const damage = Math.round(stats.atk * comboMult * (isCrit ? 1.65 : 1));
      const pts = Math.round(15 + this.combo * 5 + (isCrit ? 10 : 0));

      this.stageScore += pts;
      this.enemyHp = Math.max(0, this.enemyHp - damage);
      this.heroAnim = 'attack';
      this.heroAnimTimer = 0.42;
      this.enemyAnim = 'hurt';
      this.enemyAnimTimer = 0.4;
      this.shakeTimer = isCrit ? 0.28 : 0.14;

      this.spawnFloatingText(
        isCrit ? `CRIT! -${damage}` : `-${damage}`,
        250,
        74,
        isCrit ? '#F59E0B' : '#22C55E',
        isCrit ? 18 : 15
      );

      // Remove from wrongQuestions if mastered
      if (Array.isArray(this.saveData.wrongQuestions[chId])) {
        this.saveData.wrongQuestions[chId] = this.saveData.wrongQuestions[chId].filter(
          (id) => id !== q.id
        );
        this.persistSave();
      }

      this.els.qFeedback.textContent = `✅ Chính xác! ${q.meaning} — ${q.explanation}`;
      this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--ok';
    } else {
      this.combo = 0;
      // Record wrong question for Boss priority
      if (!Array.isArray(this.saveData.wrongQuestions[chId])) {
        this.saveData.wrongQuestions[chId] = [];
      }
      if (!this.saveData.wrongQuestions[chId].includes(q.id)) {
        this.saveData.wrongQuestions[chId].push(q.id);
        this.persistSave();
      }

      // Shield gives a 25% PARRY chance halving incoming damage
      const hasShield = Boolean(this.saveData.equipped.shield);
      const isParry = hasShield && Math.random() < 0.25;
      const rawDmg = Number(this.enemyMeta.atk) || 12;
      const takenDmg = isParry ? Math.max(3, Math.round(rawDmg * 0.5)) : rawDmg;

      this.heroHp = Math.max(0, this.heroHp - takenDmg);
      this.enemyAnim = 'attack';
      this.enemyAnimTimer = 0.42;
      this.heroAnim = 'hurt';
      this.heroAnimTimer = 0.45;
      this.shakeTimer = 0.26;
      this.redFlashAlpha = 0.42;

      this.spawnFloatingText(
        isParry ? `PARRY! -${takenDmg}` : `-${takenDmg}`,
        96,
        74,
        isParry ? '#38BDF8' : '#EF4444',
        16
      );

      this.els.qFeedback.textContent = `❌ Đáp án đúng: "${q.displayAnswer}" — ${q.explanation}`;
      this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--err';
    }

    this.updateBattleHud();

    setTimeout(() => {
      if (!this.battleActive) return;
      if (this.enemyHp <= 0) {
        this.handleStageVictory();
      } else if (this.heroHp <= 0) {
        this.handleStageDefeat();
      } else {
        this.questionIdx += 1;
        // Loop deck cleanly if monster still has HP after all questions
        this.answeringLocked = false;
        this.renderCurrentQuestion();
      }
    }, 1200);
  }

  useHint() {
    if (this.hintsLeft <= 0 || this.hintUsedOnCurrentQ || this.answeringLocked) return;
    const q = this.stageQuestions[this.questionIdx % this.stageQuestions.length];
    if (!q) return;

    const stats = this.getTotalStats();
    this.hintsLeft -= 1;
    this.hintUsedOnCurrentQ = true;
    this.stageScore = Math.max(0, this.stageScore - stats.hintCost);

    // Eliminate 2 wrong choice buttons
    const correctNorm = normalizeAnswerText(q.displayAnswer);
    const wrongBtns = Array.from(this.els.qChoices.querySelectorAll('button')).filter(
      (b) => normalizeAnswerText(b.dataset.value) !== correctNorm && !b.disabled
    );
    for (const btn of wrongBtns.slice(0, 2)) {
      btn.disabled = true;
      btn.classList.add('qd-choice-btn--eliminated');
    }

    const preview = q.displayAnswer.slice(0, Math.min(3, q.displayAnswer.length));
    this.els.qFeedback.textContent = `💡 Gợi ý: Bắt đầu bằng "${preview}..." (${q.explanation})`;
    this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--info';
    this.updateBattleHud();
  }

  usePotion() {
    if (this.potionsLeft <= 0 || this.heroHp >= this.heroMaxHp || this.answeringLocked) return;
    this.potionsLeft -= 1;
    const healAmt = Math.round(this.heroMaxHp * 0.35);
    this.heroHp = Math.min(this.heroMaxHp, this.heroHp + healAmt);
    this.spawnFloatingText(`+${healAmt} HP`, 96, 68, '#22C55E', 16);
    this.updateBattleHud();
  }

  spawnFloatingText(text, x, y, color, size = 15) {
    this.floatingTexts.push({
      text,
      x,
      y,
      color,
      size,
      age: 0,
      maxAge: 0.95,
    });
  }

  // ==========================================================================
  // VICTORY, GACHA CHESTS & BOSS SUMMARY
  // ==========================================================================

  async handleStageVictory() {
    this.battleActive = false;
    this.stopBattleLoop();

    const chId = this.selectedChapterData.id;
    if (!Array.isArray(this.saveData.clearedStages[chId])) {
      this.saveData.clearedStages[chId] = [];
    }

    const isFirstClear = !this.saveData.clearedStages[chId].includes(this.currentStageNum);
    if (isFirstClear) {
      this.saveData.clearedStages[chId].push(this.currentStageNum);
      this.saveData.clearedStages[chId].sort((a, b) => a - b);
    }

    const stageBonus = this.isBossStage ? 80 : 30;
    const totalEarned = this.stageScore + stageBonus;
    const isNewRecord = totalEarned > this.saveData.bestScore;
    if (isNewRecord) {
      this.saveData.bestScore = totalEarned;
    }

    // Roll Gacha Chest (Silver for normal stage, Gold min-Rare for Boss)
    const chestType = this.isBossStage ? 'gold' : 'silver';
    const reward = this.rollGachaReward(chestType);
    this.persistSave();

    // Sync to separate `dungeonLeaderboard/{playerKey}` ONLY on milestone!
    if (isFirstClear || this.isBossStage || isNewRecord) {
      await this.syncDungeonLeaderboardMilestone();
    }

    this.renderVictoryModal({ chestType, reward, totalEarned });
  }

  handleStageDefeat() {
    this.battleActive = false;
    this.stopBattleLoop();

    this.els.resultEmoji.textContent = '💀';
    this.els.resultTitle.textContent = 'Thất bại!';
    this.els.resultSubtitle.textContent = `${this.enemyMeta.name} quá mạnh! Hãy trang bị thêm đồ hoặc thử lại nhé.`;
    this.els.chestBox.hidden = true;
    this.els.bossRecap.hidden = true;
    this.els.resultPrimaryBtn.textContent = 'Thử lại màn này';
    this.els.resultPrimaryBtn.onclick = () => {
      this.els.resultModal.hidden = true;
      this.startStageBattle(this.currentStageNum);
    };
    this.els.resultModal.hidden = false;
  }

  rollGachaReward(chestType) {
    const roll = Math.random();
    let rarity = 'common';
    if (chestType === 'gold') {
      // Rương Vàng: tối thiểu bậc Hiếm (Rare)
      if (roll < 0.1) rarity = 'legendary';
      else if (roll < 0.45) rarity = 'epic';
      else rarity = 'rare';
    } else {
      // Rương Bạc
      if (roll < 0.02) rarity = 'legendary';
      else if (roll < 0.14) rarity = 'epic';
      else if (roll < 0.48) rarity = 'rare';
      else rarity = 'common';
    }

    let pool = this.itemsCatalog.filter((item) => item.rarity === rarity);
    if (pool.length === 0) pool = this.itemsCatalog;
    const item = pool[Math.floor(Math.random() * pool.length)];

    const existing = this.saveData.inventory[item.id];
    let upgraded = false;
    let newLevel = 1;

    if (existing) {
      existing.level = (Number(existing.level) || 1) + 1;
      existing.count = (Number(existing.count) || 1) + 1;
      upgraded = true;
      newLevel = existing.level;
    } else {
      this.saveData.inventory[item.id] = { level: 1, count: 1 };
    }

    // Auto-equip if that slot is currently empty
    let autoEquipped = false;
    if (!this.saveData.equipped[item.slot]) {
      this.saveData.equipped[item.slot] = item.id;
      autoEquipped = true;
      if (this.onEquipmentChange) this.onEquipmentChange(this.getCompactEquippedPayload());
    }

    return { item, upgraded, newLevel, autoEquipped };
  }

  renderVictoryModal({ chestType, reward, totalEarned }) {
    const rMeta = RARITY_META[reward.item.rarity] || RARITY_META.common;
    const resolved = this.getResolvedItem(reward.item.id);

    this.els.resultEmoji.textContent = this.isBossStage ? '👑' : '🎉';
    this.els.resultTitle.textContent = this.isBossStage
      ? `Hạ gục Boss ${this.enemyMeta.name}!`
      : `Vượt qua Màn ${this.currentStageNum}!`;
    this.els.resultSubtitle.textContent = `Điểm màn này: +${totalEarned} đ · Kỷ lục cá nhân: ${this.saveData.bestScore} đ`;

    // Animated rarity chest reveal card
    this.els.chestBox.hidden = false;
    this.els.chestBox.style.setProperty('--rarity-color', rMeta.color);
    this.els.chestBox.style.setProperty('--rarity-bg', rMeta.bg);
    const statLine = [
      resolved.atk > 0 ? `+${resolved.atk} ATK` : '',
      resolved.hp > 0 ? `+${resolved.hp} HP` : '',
      resolved.crit > 0 ? `+${resolved.crit}% CRIT` : '',
      resolved.hintDiscount > 0 ? `-${resolved.hintDiscount}đ Gợi ý` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    this.els.chestBox.innerHTML = `
      <div class="qd-chest-header">
        <span>${chestType === 'gold' ? '🏆 Rương Vàng' : '🥈 Rương Bạc'}</span>
        <span class="qd-rarity-tag" style="background:${rMeta.color};">${rMeta.label}</span>
      </div>
      <div class="qd-chest-item-name">${this.escapeHtml(reward.item.name)} (Lv.${reward.newLevel})</div>
      <div class="qd-chest-item-stats">${SLOT_LABELS[reward.item.slot]} · ${statLine}</div>
      <div class="qd-chest-item-note">
        ${
          reward.upgraded
            ? '⬆️ Trùng trang bị — Tự động nâng cấp +1 tăng chỉ số!'
            : reward.autoEquipped
              ? '✨ Đã tự động trang bị vào ô trống!'
              : '🎒 Đã cất vào kho trang bị.'
        }
      </div>
    `;

    // Boss Vocabulary Recap Table
    if (this.isBossStage && this.encounteredQuestions.length > 0) {
      this.els.bossRecap.hidden = false;
      this.els.bossRecap.innerHTML = `
        <div class="qd-recap-title">📖 Tổng kết từ/câu đã gặp trong trận Boss:</div>
        <ul class="qd-recap-list">
          ${this.encounteredQuestions
            .map(
              (q) =>
                `<li><strong>${this.escapeHtml(q.prompt)}</strong> → ${this.escapeHtml(q.displayAnswer)}</li>`
            )
            .join('')}
        </ul>
      `;
    } else {
      this.els.bossRecap.hidden = true;
    }

    const progressCounts = this.getProgressCounts();
    if (this.currentStageNum < 6) {
      this.els.resultPrimaryBtn.textContent =
        this.currentStageNum === 5 ? '⚔️ Thách đấu BOSS' : `Màn tiếp theo (Màn ${this.currentStageNum + 1})`;
      this.els.resultPrimaryBtn.onclick = () => {
        this.els.resultModal.hidden = true;
        this.startStageBattle(this.currentStageNum + 1);
      };
    } else if (progressCounts.completedAll) {
      this.els.resultSubtitle.textContent = `👑 MAX · Hoàn thành 100% Dungeon! Điểm màn này: +${totalEarned} đ · Kỷ lục: ${this.saveData.bestScore} đ`;
      this.els.resultPrimaryBtn.textContent = '🏆 Xem BXH Dungeon';
      this.els.resultPrimaryBtn.onclick = () => {
        this.els.resultModal.hidden = true;
        this.showSubView('chapters');
        this.renderDungeonLeaderboard(this.els.dungeonLbList, this.els.dungeonLbSummary);
        this.els.dungeonLbModal.hidden = false;
      };
    } else {
      this.els.resultPrimaryBtn.textContent = '🎒 Xem Trang bị';
      this.els.resultPrimaryBtn.onclick = () => {
        this.els.resultModal.hidden = true;
        this.renderStagesList();
        this.showSubView('stages');
        this.openGearModal();
      };
    }

    this.els.resultModal.hidden = false;
  }

  // ==========================================================================
  // EQUIPMENT & INVENTORY MODAL
  // ==========================================================================

  openGearModal() {
    this.renderGearModal();
    this.els.gearModal.hidden = false;
  }

  renderGearModal() {
    const eq = this.getResolvedEquipped();
    const stats = this.getTotalStats();

    renderEquippedPreview(
      this.els.gearPreviewCanvas,
      {
        color: this.playerProfile.color,
        outfit: this.playerProfile.outfit,
        name: this.playerProfile.name,
        equipped: eq,
      },
      108
    );

    this.els.gearStatsSummary.innerHTML = `
      <div class="qd-gear-stat"><span>⚔️ Sát thương (ATK)</span><strong>${stats.atk}</strong></div>
      <div class="qd-gear-stat"><span>❤️ HP tối đa</span><strong>${stats.maxHp}</strong></div>
      <div class="qd-gear-stat"><span>💥 Chí mạng (CRIT)</span><strong>${stats.crit}%</strong></div>
      <div class="qd-gear-stat"><span>💡 Phí Gợi ý</span><strong>${stats.hintCost} đ</strong></div>
      <div class="qd-gear-stat"><span>⚡ Lực chiến</span><strong>${stats.powerScore}</strong></div>
    `;

    // 3 Equipped Slots
    this.els.gearSlots.innerHTML = '';
    for (const slot of ['weapon', 'shield', 'charm']) {
      const item = eq[slot];
      const rMeta = item ? RARITY_META[item.rarity] || RARITY_META.common : null;
      const slotEl = document.createElement('div');
      slotEl.className = 'qd-slot-card';
      if (rMeta) {
        slotEl.style.borderColor = rMeta.color;
        slotEl.style.background = rMeta.bg;
      }
      slotEl.innerHTML = `
        <div class="qd-slot-card__label">${SLOT_LABELS[slot]}</div>
        <div class="qd-slot-card__name">${
          item ? `${this.escapeHtml(item.name)} Lv.${item.level}` : 'Trống'
        }</div>
      `;
      this.els.gearSlots.appendChild(slotEl);
    }

    // Owned Inventory Bag
    this.els.gearBag.innerHTML = '';
    const ownedIds = Object.keys(this.saveData.inventory);
    if (ownedIds.length === 0) {
      this.els.gearBag.innerHTML =
        '<div class="admin-empty">Chưa có trang bị nào. Hãy vượt qua Màn 1 để mở Rương Bạc đầu tiên!</div>';
      return;
    }

    for (const itemId of ownedIds) {
      const resolved = this.getResolvedItem(itemId);
      if (!resolved) continue;
      const rMeta = RARITY_META[resolved.rarity] || RARITY_META.common;
      const isEquipped = this.saveData.equipped[resolved.slot] === itemId;

      const statParts = [
        resolved.atk > 0 ? `+${resolved.atk} ATK` : '',
        resolved.hp > 0 ? `+${resolved.hp} HP` : '',
        resolved.crit > 0 ? `+${resolved.crit}% CRIT` : '',
        resolved.hintDiscount > 0 ? `-${resolved.hintDiscount}đ Gợi ý` : '',
      ].filter(Boolean);

      const row = document.createElement('div');
      row.className = 'qd-bag-row';
      row.style.borderLeftColor = rMeta.color;
      row.innerHTML = `
        <div class="qd-bag-row__info">
          <div class="qd-bag-row__title">
            <span class="qd-rarity-dot" style="background:${rMeta.color};"></span>
            ${this.escapeHtml(resolved.name)} <small>Lv.${resolved.level}</small>
          </div>
          <div class="qd-bag-row__stats">${SLOT_LABELS[resolved.slot]} · ${statParts.join(' · ')}</div>
        </div>
        <button type="button" class="btn ${isEquipped ? 'btn--ghost' : 'btn--primary'} btn--sm">
          ${isEquipped ? 'Đang mặc' : 'Mặc'}
        </button>
      `;

      row.querySelector('button').addEventListener('click', async () => {
        if (isEquipped) {
          this.saveData.equipped[resolved.slot] = null;
        } else {
          this.saveData.equipped[resolved.slot] = itemId;
        }
        this.persistSave();
        this.renderGearModal();
        this.renderHeroStatsBar();
        if (this.onEquipmentChange) {
          this.onEquipmentChange(this.getCompactEquippedPayload());
        }
        await this.syncDungeonLeaderboardMilestone();
      });

      this.els.gearBag.appendChild(row);
    }
  }

  // ==========================================================================
  // 2.5D BATTLE CANVAS ANIMATION LOOP
  // ==========================================================================

  startBattleLoop() {
    this.stopBattleLoop();
    this.battleActive = true;
    this.battleLastTs = performance.now();
    this.battleRafId = requestAnimationFrame(this.battleLoop);
  }

  stopBattleLoop() {
    if (this.battleRafId) {
      cancelAnimationFrame(this.battleRafId);
      this.battleRafId = null;
    }
  }

  battleLoop(ts) {
    const dt = Math.min(0.05, (ts - this.battleLastTs) / 1000);
    this.battleLastTs = ts;
    this.battleElapsed += dt;

    if (this.heroAnimTimer > 0) {
      this.heroAnimTimer = Math.max(0, this.heroAnimTimer - dt);
      if (this.heroAnimTimer === 0) this.heroAnim = 'idle';
    }
    if (this.enemyAnimTimer > 0) {
      this.enemyAnimTimer = Math.max(0, this.enemyAnimTimer - dt);
      if (this.enemyAnimTimer === 0) this.enemyAnim = 'idle';
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }
    if (this.redFlashAlpha > 0) {
      this.redFlashAlpha = Math.max(0, this.redFlashAlpha - dt * 1.4);
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      this.floatingTexts[i].age += dt;
      this.floatingTexts[i].y -= dt * 32;
      if (this.floatingTexts[i].age >= this.floatingTexts[i].maxAge) {
        this.floatingTexts.splice(i, 1);
      }
    }

    this.renderBattleCanvas();

    if (this.subView === 'battle') {
      this.battleRafId = requestAnimationFrame(this.battleLoop);
    }
  }

  renderBattleCanvas() {
    const canvas = this.els.battleCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 360;
    const h = 152;

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Screen shake offset
    if (this.shakeTimer > 0) {
      const mag = this.shakeTimer * 18;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // Dungeon stone arena backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, this.isBossStage ? '#2b193d' : '#1e293b');
    bgGrad.addColorStop(1, this.isBossStage ? '#432356' : '#334155');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Stone floor platform
    ctx.fillStyle = this.isBossStage ? '#5b3a6e' : '#475569';
    ctx.fillRect(0, 108, w, 44);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, 108, w, 2);

    // Hero (left) using drawEquippedCharacter!
    const heroProgress =
      this.heroAnim === 'attack'
        ? 1 - this.heroAnimTimer / 0.42
        : this.heroAnim === 'hurt'
          ? 1 - this.heroAnimTimer / 0.45
          : 0;

    ctx.save();
    ctx.translate(92, 98);
    ctx.scale(1.35, 1.35);
    drawEquippedCharacter(ctx, {
      x: 0,
      y: 0,
      dir: 'right',
      color: this.playerProfile.color,
      outfit: this.playerProfile.outfit,
      name: this.playerProfile.name,
      equipped: this.getResolvedEquipped(),
      anim: this.heroAnim,
      animProgress: heroProgress,
      elapsed: this.battleElapsed,
      idleSeed: 0.3,
    });
    ctx.restore();

    // Monster / Boss (right)
    const enemyBob = Math.sin(this.battleElapsed * 3.2) * 3.5;
    let enemyOffsetX = 0;
    if (this.enemyAnim === 'attack') {
      enemyOffsetX = -Math.sin((1 - this.enemyAnimTimer / 0.42) * Math.PI) * 24;
    } else if (this.enemyAnim === 'hurt') {
      enemyOffsetX = Math.sin((1 - this.enemyAnimTimer / 0.4) * Math.PI) * 10;
    }

    const ex = 266 + enemyOffsetX;
    const ey = 92 + enemyBob;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ex, 118, this.isBossStage ? 32 : 24, 9, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fill();

    // Monster aura
    ctx.beginPath();
    ctx.arc(ex, ey, this.isBossStage ? 30 : 23, 0, Math.PI * 2);
    ctx.fillStyle =
      this.enemyAnim === 'hurt'
        ? 'rgba(239, 68, 68, 0.55)'
        : this.isBossStage
          ? 'rgba(245, 158, 11, 0.25)'
          : 'rgba(148, 163, 184, 0.22)';
    ctx.fill();

    ctx.font = `${this.isBossStage ? 44 : 36}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.enemyMeta.icon || '👾', ex, ey);
    ctx.restore();

    // HP Bars (Hero left, Enemy right)
    this.drawBattleHpBar(ctx, 14, 12, 148, this.playerProfile.name, this.heroHp, this.heroMaxHp, '#22C55E');
    this.drawBattleHpBar(ctx, 198, 12, 148, this.enemyMeta.name, this.enemyHp, this.enemyMaxHp, '#EF4444');

    // Red hurt screen flash
    if (this.redFlashAlpha > 0) {
      ctx.fillStyle = `rgba(220, 38, 38, ${this.redFlashAlpha})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Floating combat numbers (CRIT, PARRY, Heal, DMG)
    for (const ft of this.floatingTexts) {
      const alpha = Math.max(0, 1 - ft.age / ft.maxAge);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${ft.size}px "Be Vietnam Pro", sans-serif`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
  }

  drawBattleHpBar(ctx, x, y, w, label, hp, maxHp, barColor) {
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10.5px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label.slice(0, 18), x, y + 8);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${hp}/${maxHp}`, x + w, y + 8);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(x, y + 14, w, 10);
    ctx.fillStyle = barColor;
    ctx.fillRect(x + 1, y + 15, (w - 2) * ratio, 8);
    ctx.restore();
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
