// Quest Dungeon / Dungeon Tower (Solo PvE) + Gacha Chests + Equipment Inventory + Separate Dungeon Leaderboard
// Dynamically lazy-loads any number of floors/chapters from chapters/chapters-index.json,
// persists detailed progress in localStorage per Nickname, and syncs milestone summaries to Firebase RTDB.

import { nicknameToKey } from '../firebase-client.js?v=20261235';
import { t } from '../utils/i18n.js?v=20261235';
import {
  RARITY_META,
  drawEquippedCharacter,
  renderEquippedPreview,
  getArenaEnemySprite,
  resolveItemVisual,
} from '../utils/character-renderer.js?v=20261235';
import {
  getDungeonStorageKey,
  createEmptyDungeonSave,
  readDurableDungeonSave,
  writeDurableDungeonSave,
  mergeDungeonSaves,
  recoverFromLeaderboardSnapshot,
  mergeLeaderboardMilestone,
} from '../utils/dungeon-storage.js?v=20261248';
import {
  readLexiconBook,
  recordLexiconEncounter,
  backfillLexiconFromClearedChapter,
  computeMasteryLevel,
} from '../utils/lexicon-storage.js?v=20261243';
import {
  ARCHETYPE_META,
  AFFIX_META,
  GACHA_PITY_THRESHOLD,
  MAX_BONUS_STAGE_PTS,
  enrichItemMetadata,
  resolveFallbackItem,
  resolveBuildIdentity,
  sanitizeDemoResume,
  readLocalPresets,
  writeLocalPresets,
  getStageAffix,
  getEnemyIntent,
  formatClozePrompt,
  computeStageRewards,
  generateRunId,
  readModeResumeBucket,
  writeModeResumeBucket,
  clearModeResumeBucket,
  computePacedEnemyPool,
  computePacedEnemyHit,
  computePacedRiposteHit,
  inferQuestionVocabTag,
  computePlayerMaxWard,
  computeEnragedMultiplier,
  computeIncomingEnemyDamage,
  updateEnemyBreakGauge,
  computeFlowSiphon,
  readAutoNextPref,
  writeAutoNextPref,
  getPostAnswerAdvanceDelayMs,
  readLexiconCollapsedChapters,
  writeLexiconCollapsedChapters,
  isLexiconChapterExpanded,
  resolveLexiconAccordionStates,
} from '../utils/dungeon-builds.js?v=20261247';
import { getWordStem } from './word-chain.js?v=20261235';

const BASE_HP = 100;
const BASE_ATK = 22;
const BASE_CRIT = 10;
const BASE_HINT_COST = 12;
const DUNGEON_LB_CACHE_KEY = 'vocabhub_dungeon_lb_cache_v1';
const SFX_MUTE_KEY = 'vocabhub_qd_muted_v1';
const DIFFICULTY_MODE_KEY = 'vocabhub_dungeon_mode_v1';

const SLOT_LABELS = {
  weapon: '⚔️ Weapon',
  shield: '🛡️ Shield / Armor',
  charm: '✨ Accessory',
};

// Lightweight zero-asset Web Audio synthesizer for combat & 3-step Gacha chest
class DungeonSfx {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem(SFX_MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem(SFX_MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    if (!this.muted) this.playClick();
    return this.muted;
  }

  ensureCtx() {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration = 0.12, type = 'sine', gainVal = 0.08, delay = 0, slideTo = null) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + duration);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(gainVal, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    } catch {
      // Ignore audio errors
    }
  }

  playClick() {
    this.tone(540, 0.06, 'triangle', 0.05);
  }

  playHit(isCrit = false) {
    if (isCrit) {
      this.tone(520, 0.1, 'sawtooth', 0.07, 0, 880);
      this.tone(880, 0.16, 'triangle', 0.08, 0.07, 1180);
    } else {
      this.tone(360, 0.09, 'triangle', 0.06, 0, 520);
    }
  }

  playHurt(isParry = false) {
    if (isParry) {
      this.tone(680, 0.1, 'triangle', 0.07, 0, 420);
    } else {
      this.tone(180, 0.16, 'sawtooth', 0.07, 0, 95);
    }
  }

  playHeal() {
    this.tone(440, 0.12, 'sine', 0.06, 0);
    this.tone(554, 0.12, 'sine', 0.06, 0.08);
    this.tone(660, 0.16, 'sine', 0.07, 0.16);
  }

  playBossPhase() {
    this.tone(220, 0.18, 'sawtooth', 0.07, 0, 330);
    this.tone(330, 0.22, 'sawtooth', 0.07, 0.14, 165);
  }

  playChestShake() {
    this.tone(240, 0.08, 'triangle', 0.05, 0, 290);
    this.tone(290, 0.08, 'triangle', 0.05, 0.1, 260);
  }

  playChestCharge(rarity) {
    const top =
      rarity === 'relic' || rarity === 'legendary'
        ? 980
        : rarity === 'epic'
          ? 820
          : rarity === 'rare'
            ? 680
            : 540;
    this.tone(280, 0.55, 'sine', 0.07, 0, top);
  }

  playChestReveal(rarity) {
    const notes =
      rarity === 'relic' || rarity === 'legendary'
        ? [523, 659, 784, 1046, 1318]
        : rarity === 'epic'
          ? [494, 622, 740, 988]
          : rarity === 'rare'
            ? [440, 554, 659, 880]
            : [392, 494, 587];
    notes.forEach((f, idx) => {
      this.tone(f, 0.22, 'triangle', 0.08, idx * 0.07);
    });
  }
}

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

function normalizeStemPhrase(str) {
  const norm = normalizeAnswerText(str);
  if (!norm) return '';
  return norm
    .split(' ')
    .filter(Boolean)
    .map((tok) => (/^[a-z]{3,}$/.test(tok) ? getWordStem(tok) : tok))
    .join(' ');
}

export function isTypedAnswerMatch(rawInput, question) {
  if (!question) return false;
  const normUser = normalizeAnswerText(rawInput);
  if (!normUser) return false;

  const candidates = [question.displayAnswer, ...(question.acceptedAnswers || [])].filter(Boolean);
  for (const cand of candidates) {
    if (normalizeAnswerText(cand) === normUser) {
      return true;
    }
  }

  const userStem = normalizeStemPhrase(rawInput);
  if (!userStem) return false;
  for (const cand of candidates) {
    if (normalizeStemPhrase(cand) === userStem) {
      return true;
    }
  }
  return false;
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

    this.playerProfile = { name: 'Player', color: '#2F855A', outfit: 'hoodie', icon: '🧥' };
    this.itemsCatalog = [];
    this.itemsMap = new Map();
    this.chaptersIndex = [];
    this.chapterCache = new Map();

    // Local per-nickname save state
    this.saveData = this.createEmptySave();
    this.hydratedCloudKey = null;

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
    this.sfx = new DungeonSfx();
    this.battleActive = false;
    this.battleRafId = null;
    this.battleElapsed = 0;
    this.battleLastTs = 0;
    this.currentStageNum = 1; // 1..5 or 6 (Boss)
    this.isBossStage = false;
    this.bossPhase = 1; // 1..3 for Boss stages
    this.stageQuestions = [];
    this.questionIdx = 0;
    this.learnedQuestionIds = new Set();
    this.requiredLearnCount = 6;
    this.encounteredQuestions = [];
    this.stageScore = 0;
    this.combo = 0;
    this.hintsLeft = 2;
    this.potionsLeft = 2;
    this.hintUsedOnCurrentQ = false;
    this.answeringLocked = false;
    this.chestTimers = [];
    this.selectedSlot = 'weapon';
    this.lastConcreteSlot = 'weapon';
    this.activePresetId = 1;
    this.difficultyMode = this.readDifficultyMode();
    this.activePerks = [];
    this.flow = 0;
    this.bonusScore = 0;
    this.turnCount = 0;
    this.fallbackUsed = false;
    this.missCount = 0;
    this.fallbackCount = 0;
    this.currentRunId = null;
    this.runMissedIds = new Set();
    this.runFallbackIds = new Set();
    this.completedRunIds = new Set();
    this.activeMapChapterId = null;
    this.selectedMapNode = null;
    this.restCampfireBuff = false;
    this.questionMap = new Map();
    this.clearedQuestionIds = new Set();
    this.answeredCorrectIds = this.clearedQuestionIds;
    this.pendingQueue = [];
    this.retryQueue = [];
    this.retryCounts = {};
    this.activeQuestionId = null;
    this.currentAffix = AFFIX_META.normal;
    this.currentIntent = getEnemyIntent(0);
    this.lexiconTab = 'vocab';
    this.lexiconSearch = '';
    this.lexiconMastery = 'all';
    this.lexiconBackfilledChapters = new Set();

    this.heroHp = BASE_HP;
    this.heroMaxHp = BASE_HP;
    this.playerWard = 0;
    this.playerWardMax = 0;
    this.enemyHp = 180;
    this.enemyMaxHp = 180;
    this.enemyShield = 0;
    this.enemyShieldMax = 0;
    this.enemyBreak = 0;
    this.isEnemyBroken = false;
    this.currentFloorNum = 1;
    this.enemyMeta = { name: 'Monster', icon: '👾', atk: 12 };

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
      soundBtn: document.getElementById('qd-sound-btn'),
      lexiconBtn: document.getElementById('qd-lexicon-btn'),
      gearBtn: document.getElementById('qd-gear-btn'),
      lbBtn: document.getElementById('qd-lb-btn'),

      hubView: document.getElementById('qd-view-hub'),
      stagesView: document.getElementById('qd-view-stages'),
      battleView: document.getElementById('qd-view-battle'),

      chapterTabs: document.getElementById('qd-chapter-tabs'),
      modeToggle: document.getElementById('qd-mode-toggle'),
      modeNormalBtn: document.getElementById('qd-mode-normal-btn'),
      modeNightmareBtn: document.getElementById('qd-mode-nightmare-btn'),
      heroStatsBar: document.getElementById('qd-hero-stats-bar'),
      resumeBanner: document.getElementById('qd-resume-banner'),
      worldMap: document.getElementById('qd-world-map'),
      mapProgressPill: document.getElementById('qd-map-progress-pill'),
      mapTrack: document.getElementById('qd-map-track'),
      mapPathSvg: document.getElementById('qd-map-path-svg'),
      mapNodes: document.getElementById('qd-map-nodes'),
      stageBriefing: document.getElementById('qd-stage-briefing'),
      towerTitle: document.getElementById('qd-tower-title'),
      towerSubtitle: document.getElementById('qd-tower-subtitle'),
      chaptersGrid: document.getElementById('qd-chapters-grid'),

      stagesBackBtn: document.getElementById('qd-stages-back-btn'),
      stagesChapterTitle: document.getElementById('qd-stages-chapter-title'),
      stagesList: document.getElementById('qd-stages-list'),

      battleExitBtn: document.getElementById('qd-battle-exit-btn'),
      battleStageTrack: document.getElementById('qd-stage-track'),
      bossPhaseBadge: document.getElementById('qd-boss-phase-badge'),
      battleCombo: document.getElementById('qd-combo-badge'),
      battleScore: document.getElementById('qd-battle-score'),
      battleTactics: document.getElementById('qd-battle-tactics'),
      affixBadge: document.getElementById('qd-affix-badge'),
      intentBadge: document.getElementById('qd-intent-badge'),
      breakBadge: document.getElementById('qd-break-badge'),
      flowBadge: document.getElementById('qd-flow-badge'),
      battleCanvas: document.getElementById('qd-battle-canvas'),
      dmgReadout: document.getElementById('qd-dmg-readout'),

      qDirection: document.getElementById('qd-q-direction'),
      retryBadge: document.getElementById('qd-retry-badge'),
      learnedBadge: document.getElementById('qd-learned-badge'),
      qProgress: document.getElementById('qd-q-progress'),
      bonusBanner: document.getElementById('qd-bonus-banner'),
      qPrompt: document.getElementById('qd-q-prompt'),
      qChoices: document.getElementById('qd-q-choices'),
      bossTypingBanner: document.getElementById('qd-boss-typing-banner'),
      qForm: document.getElementById('qd-answer-form'),
      qInput: document.getElementById('qd-answer-input'),
      fallbackMcqBtn: document.getElementById('qd-fallback-mcq-btn'),
      qFeedback: document.getElementById('qd-q-feedback'),
      postAnswerBar: document.getElementById('qd-post-answer-bar'),
      nextQuestionBtn: document.getElementById('qd-next-question-btn'),
      autoNextToggle: document.getElementById('qd-auto-next-toggle'),
      hintBtn: document.getElementById('qd-hint-btn'),
      potionBtn: document.getElementById('qd-potion-btn'),

      // Modals
      gearModal: document.getElementById('qd-gear-modal'),
      gearCloseBtn: document.getElementById('qd-gear-close-btn'),
      gearPreviewCanvas: document.getElementById('qd-gear-preview-canvas'),
      buildBanner: document.getElementById('qd-build-banner'),
      gearStatsSummary: document.getElementById('qd-gear-stats-summary'),
      gearUnequipBtn: document.getElementById('qd-gear-unequip-btn'),
      presetsWrap: document.getElementById('qd-presets-wrap'),
      presetsBar: document.getElementById('qd-presets-bar'),
      presetSaveBtn: document.getElementById('qd-preset-save-btn'),
      gearSlots: document.getElementById('qd-gear-slots'),
      gearFilterTitle: document.getElementById('qd-gear-filter-title'),
      gearAllChip: document.getElementById('qd-gear-all-chip'),
      gearBag: document.getElementById('qd-gear-bag'),

      resultModal: document.getElementById('qd-result-modal'),
      resultEmoji: document.getElementById('qd-result-emoji'),
      resultTitle: document.getElementById('qd-result-title'),
      flawlessBadge: document.getElementById('qd-flawless-badge'),
      resultSubtitle: document.getElementById('qd-result-subtitle'),
      chestBox: document.getElementById('qd-chest-box'),
      missRecap: document.getElementById('qd-miss-recap'),
      bossRecap: document.getElementById('qd-boss-recap'),
      resultPrimaryBtn: document.getElementById('qd-result-primary-btn'),
      resultBackBtn: document.getElementById('qd-result-back-btn'),

      dungeonLbModal: document.getElementById('qd-lb-modal'),
      dungeonLbCloseBtn: document.getElementById('qd-lb-close-btn'),
      dungeonLbSummary: document.getElementById('qd-lb-summary'),
      dungeonLbList: document.getElementById('qd-lb-list'),

      lexiconModal: document.getElementById('qd-lexicon-modal'),
      lexiconCloseBtn: document.getElementById('qd-lexicon-close-btn'),
      lexiconStats: document.getElementById('qd-lexicon-stats'),
      lexTabVocab: document.getElementById('qd-lex-tab-vocab'),
      lexTabIdiom: document.getElementById('qd-lex-tab-idiom'),
      lexiconSearch: document.getElementById('qd-lexicon-search'),
      lexiconFilters: document.getElementById('qd-lexicon-filters'),
      lexiconBody: document.getElementById('qd-lexicon-body'),
    };

    this.battleLoop = this.battleLoop.bind(this);
    this.bindEvents();
  }

  createEmptySave() {
    return createEmptyDungeonSave();
  }

  async init() {
    this.loadCachedLeaderboard();
    await Promise.all([this.loadItemsData(), this.loadChaptersIndex()]);
  }

  async loadItemsData() {
    try {
      const res = await fetch('./items-data.json?v=20261235');
      if (!res.ok) throw new Error('HTTP error');
      const data = await res.json();
      if (Array.isArray(data)) {
        const enriched = data.map((item) => enrichItemMetadata(item)).filter(Boolean);
        this.itemsCatalog = enriched;
        this.itemsMap.clear();
        for (const item of enriched) {
          this.itemsMap.set(item.id, item);
        }
      }
    } catch (err) {
      console.warn('[QuestDungeon] Failed to load items-data.json:', err);
    }
  }

  async loadChaptersIndex() {
    try {
      const res = await fetch('./chapters/chapters-index.json?v=20261227');
      if (!res.ok) throw new Error('HTTP error');
      const data = await res.json();
      if (Array.isArray(data)) {
        this.chaptersIndex = data;
        this.refreshVisibleViewsAfterHydration();
      }
    } catch (err) {
      console.warn('[QuestDungeon] Failed to load chapters-index.json:', err);
    }
  }

  getTotalFloors() {
    if (Array.isArray(this.chaptersIndex) && this.chaptersIndex.length > 0) {
      return this.chaptersIndex.length;
    }
    const savedKeys = Object.keys(this.saveData?.clearedStages || {});
    return Math.max(1, savedKeys.length);
  }

  async loadChapterData(chapterMeta) {
    if (this.chapterCache.has(chapterMeta.id)) {
      return this.chapterCache.get(chapterMeta.id);
    }
    const res = await fetch(`./${chapterMeta.file}?v=20261227`);
    if (!res.ok) throw new Error(`Failed to load ${chapterMeta.file}`);
    const data = await res.json();
    this.chapterCache.set(chapterMeta.id, data);
    return data;
  }

  // ==========================================================================
  // LOCAL STORAGE PERSISTENCE (PER NICKNAME) & STATS
  // ==========================================================================

  getStorageKey(name) {
    return getDungeonStorageKey(name);
  }

  loadProfileProgress(profile) {
    this.playerProfile = { ...profile };
    const { save } = readDurableDungeonSave(profile?.name);
    this.saveData = save;

    const key = nicknameToKey(profile?.name || '');
    if (key && this.rt && this.hydratedCloudKey !== key) {
      this.hydrateFromCloud(profile);
    }
  }

  async hydrateFromCloud(profile) {
    const rawName = String(profile?.name || this.playerProfile?.name || '').trim();
    const key = nicknameToKey(rawName);
    if (!key || !this.rt) return;
    this.hydratedCloudKey = key;

    try {
      const remoteSave = await this.rt.readPathOnce(`dungeonSaves/${key}`);
      // Guard: if user switched profile while awaiting, abort cleanly
      if (nicknameToKey(this.playerProfile?.name || '') !== key) return;

      let merged = this.saveData;
      if (remoteSave && typeof remoteSave === 'object') {
        merged = mergeDungeonSaves(this.saveData, remoteSave, { preferLocalEquipped: false });
      } else {
        // Fallback: if no cloud save exists yet, recover bestScore & equipped items from dungeonLeaderboard
        const remoteLb = await this.rt.readPathOnce(`dungeonLeaderboard/${key}`);
        if (nicknameToKey(this.playerProfile?.name || '') !== key) return;
        if (remoteLb && typeof remoteLb === 'object') {
          merged = recoverFromLeaderboardSnapshot(this.saveData, remoteLb);
        }
      }

      const prevSig = JSON.stringify(this.saveData);
      const nextSig = JSON.stringify(merged);
      if (nextSig !== prevSig) {
        this.saveData = writeDurableDungeonSave(rawName, merged);
        if (this.onEquipmentChange) {
          this.onEquipmentChange(this.getCompactEquippedPayload());
        }
        this.refreshVisibleViewsAfterHydration();
      }
    } catch (err) {
      console.warn('[QuestDungeon] Cloud hydration skipped (local save preserved):', err?.message || err);
    }
  }

  refreshVisibleViewsAfterHydration() {
    if (this.subView === 'chapters') {
      this.renderHeroStatsBar();
      this.renderChaptersGrid();
    } else if (this.subView === 'stages' && this.selectedChapterData) {
      this.renderStagesList();
    }
    if (this.els.gearModal && !this.els.gearModal.hidden) {
      this.renderGearModal();
    }
    this.notifyLeaderboardUI();
  }

  persistSave() {
    this.saveData = writeDurableDungeonSave(this.playerProfile?.name, this.saveData);
  }

  getResolvedItem(itemId, expectedSlot = null) {
    if (!itemId) return null;
    const base = this.itemsMap.get(itemId) || resolveFallbackItem(itemId, expectedSlot);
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
      weapon: this.getResolvedItem(this.saveData.equipped.weapon, 'weapon'),
      shield: this.getResolvedItem(this.saveData.equipped.shield || this.saveData.equipped.armor, 'shield'),
      charm: this.getResolvedItem(this.saveData.equipped.charm, 'charm'),
    };
  }

  getLexiconCounts() {
    const book = readLexiconBook(this.playerProfile?.name);
    const entries = Object.values(book.entries || {});
    let vocab = 0;
    let idioms = 0;
    for (const e of entries) {
      if (e.category === 'idiom') idioms += 1;
      else vocab += 1;
    }
    return { vocab, idioms, total: entries.length };
  }

  getActiveBuild() {
    return resolveBuildIdentity(this.getResolvedEquipped(), this.getLexiconCounts());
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

  readDifficultyMode() {
    try {
      const saved = localStorage.getItem(DIFFICULTY_MODE_KEY);
      if (saved === 'normal' || saved === 'nightmare') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'nightmare';
  }

  isNightmareMode() {
    return this.difficultyMode === 'nightmare';
  }

  resetRunScopedNightmareState() {
    this.flow = 0;
    this.bonusScore = 0;
    this.fallbackUsed = false;
    this.activePerks = [];
    this.currentAffix = AFFIX_META.normal;
    this.currentIntent = getEnemyIntent(0);
  }

  setDifficultyMode(mode) {
    const nextMode = mode === 'normal' ? 'normal' : 'nightmare';
    const changed = nextMode !== this.difficultyMode;
    this.difficultyMode = nextMode;
    try {
      localStorage.setItem(DIFFICULTY_MODE_KEY, nextMode);
    } catch {
      // Ignore storage errors
    }

    // Cleanly reset run-scoped Nightmare state on mode switch without mutating dungeonLeaderboard
    this.resetRunScopedNightmareState();
    this.selectedMapNode = null;
    if (changed) this.sfx.playClick();
    this.updateDifficultyModeUI();
    this.renderHeroStatsBar();
    this.renderResumeBanner();
    if (this.subView === 'chapters') {
      this.renderChaptersGrid();
    }
    if (this.els.gearModal && !this.els.gearModal.hidden) {
      this.renderGearModal();
    }
  }

  updateDifficultyModeUI() {
    const isNightmare = this.isNightmareMode();
    if (this.els.modeNormalBtn) {
      this.els.modeNormalBtn.classList.toggle('qd-mode-btn--active', !isNightmare);
      this.els.modeNormalBtn.classList.toggle('qd-mode-pill--active', !isNightmare);
      this.els.modeNormalBtn.setAttribute('aria-pressed', String(!isNightmare));
    }
    if (this.els.modeNightmareBtn) {
      this.els.modeNightmareBtn.classList.toggle('qd-mode-btn--active', isNightmare);
      this.els.modeNightmareBtn.classList.toggle('qd-mode-pill--active', isNightmare);
      this.els.modeNightmareBtn.setAttribute('aria-pressed', String(isNightmare));
    }
    if (this.els.worldMap) {
      this.els.worldMap.classList.toggle('qd-world-map--nightmare', isNightmare);
    }
    if (this.els.towerSubtitle) {
      this.els.towerSubtitle.textContent = isNightmare
        ? 'Nightmare RPG · Classes, Affixes, Elite & Rest Nodes, Boss Typing & Bonus Discovery'
        : 'Normal Classic · Pure MCQ progression, Flawless ribbons & Gacha Chests';
    }
  }

  getActiveModeClearedStages(chapterId) {
    const modeKey = this.difficultyMode === 'normal' ? 'normal' : 'nightmare';
    const modeMap = this.saveData?.modeClearedStages?.[modeKey];
    if (modeMap && Array.isArray(modeMap[chapterId])) {
      return modeMap[chapterId];
    }
    // Backward compatibility: seed normal from legacy clearedStages only when modeClearedStages.normal is empty
    if (
      modeKey === 'normal' &&
      (!modeMap || Object.keys(modeMap).length === 0) &&
      Array.isArray(this.saveData?.clearedStages?.[chapterId])
    ) {
      return this.saveData.clearedStages[chapterId];
    }
    return [];
  }

  getActiveModeFlawlessStages(chapterId) {
    const modeKey = this.difficultyMode === 'normal' ? 'normal' : 'nightmare';
    const arr = this.saveData?.flawlessStages?.[modeKey]?.[chapterId];
    return Array.isArray(arr) ? arr : [];
  }

  isChapterUnlockedInActiveMode(idx, chapterMeta) {
    if (idx <= 0) return true;
    const ownCleared = this.getActiveModeClearedStages(chapterMeta?.id);
    if (ownCleared.length > 0) return true;
    const prevChapter = this.chaptersIndex[idx - 1];
    if (!prevChapter) return true;
    return this.getActiveModeClearedStages(prevChapter.id).includes(6);
  }

  getTotalStats() {
    const eq = this.getResolvedEquipped();
    const isNightmare = this.isNightmareMode();
    const build = resolveBuildIdentity(eq, this.getLexiconCounts());
    const list = [eq.weapon, eq.shield, eq.charm].filter(Boolean);

    let atk = BASE_ATK + (isNightmare ? build.lexiconAtkBonus : 0);
    let maxHp = BASE_HP;
    let crit = BASE_CRIT + (isNightmare ? build.lexiconCritBonus : 0);
    let hintDiscount = 0;

    for (const item of list) {
      atk += item.atk;
      maxHp += item.hp;
      crit += item.crit;
      hintDiscount += item.hintDiscount;
    }

    if (isNightmare) {
      maxHp = Math.max(60, Math.round(maxHp * build.hpMultiplier));
    }
    crit = Math.min(75, crit);
    const hintCost = Math.max(2, BASE_HINT_COST - hintDiscount);
    const powerScore = Math.round(atk * 5 + maxHp * 0.8 + crit * 4);

    return { atk, maxHp, crit, hintDiscount, hintCost, powerScore, build };
  }

  getProgressCounts() {
    const chapterIds =
      this.chaptersIndex.length > 0
        ? this.chaptersIndex.map((c) => c.id)
        : Object.keys(this.saveData.clearedStages || {});
    const totalChapters = this.getTotalFloors();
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

    const completedAll =
      this.chaptersIndex.length > 0 &&
      chaptersCleared >= totalChapters &&
      stagesCleared >= totalStages;
    return { chaptersCleared, stagesCleared, totalChapters, totalStages, completedAll };
  }

  // ==========================================================================
  // SEPARATE FIREBASE DUNGEON LEADERBOARD (`dungeonLeaderboard/{playerKey}`)
  // ==========================================================================

  normalizeLeaderboardEntry(key, val) {
    if (!val || typeof val !== 'object') return null;
    const rawName = String(val.nickname || val.name || '').trim();
    if (!rawName) return null;

    const totalChapters = this.getTotalFloors();
    const totalStages = totalChapters * 6;
    const chaptersCleared = Math.max(0, Number(val.chaptersCleared) || 0);
    const stagesCleared = Math.max(0, Number(val.stagesCleared) || 0);
    const dungeonScore = Math.max(0, Number(val.dungeonScore) || 0);
    const powerScore = Math.max(0, Number(val.powerScore) || 0);
    const equipped = val.equipped && typeof val.equipped === 'object' ? val.equipped : {};
    const completedAll =
      this.chaptersIndex.length > 0
        ? chaptersCleared >= totalChapters && stagesCleared >= totalStages
        : Boolean(val.completedAll);
    const nightmareClears = Math.max(0, Number(val.nightmareClears) || 0);
    const mode = val.mode === 'nightmare' || nightmareClears > 0 ? 'nightmare' : 'normal';
    const rewardMultiplier = Math.max(
      1,
      Number(val.rewardMultiplier) || (mode === 'nightmare' ? 1.2 : 1.0)
    );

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
      mode,
      rewardMultiplier,
      nightmareClears,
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

  buildLocalLeaderboardEntry({ runId = null } = {}) {
    const rawName = String(this.playerProfile?.name || '').trim();
    if (!rawName) return null;
    const key = nicknameToKey(rawName);
    if (!key) return null;

    const stats = this.getTotalStats();
    const counts = this.getProgressCounts();
    const nightmareClears = Math.max(0, Number(this.saveData?.nightmareClears) || 0);
    const hasNightmare = nightmareClears > 0;
    const cleanRunId = String(runId || '').trim() || null;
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
      mode: hasNightmare ? 'nightmare' : 'normal',
      rewardMultiplier: hasNightmare ? 1.2 : 1.0,
      nightmareClears,
      ...(cleanRunId ? { runId: cleanRunId } : {}),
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

  // Writes ONLY on milestones (new stage clear, boss defeat, new high score, gear equip/unequip)
  async syncDungeonLeaderboardMilestone({ preferLocalEquipped = false, runId = null } = {}) {
    const entry = this.buildLocalLeaderboardEntry({ runId });
    if (!entry) return;

    const counts = this.getProgressCounts();
    const localSnapshot = this.saveData;

    // Always update local cache immediately so BXH is never empty even offline
    this.upsertLocalEntryInCache(entry);

    if (!this.rt) {
      this.notifyLeaderboardUI();
      return;
    }

    try {
      // 1. Atomic merge of full progress, inventory, +N upgrades & equipped slots to dungeonSaves/{key}
      const saveTx = await this.rt.transactionPath(`dungeonSaves/${entry.key}`, (cur) =>
        mergeDungeonSaves(localSnapshot, cur, { preferLocalEquipped })
      );
      if (saveTx?.value && typeof saveTx.value === 'object') {
        this.saveData = writeDurableDungeonSave(this.playerProfile?.name, saveTx.value);
      }

      // 2. Atomic monotonic merge with runId deduplication to dungeonLeaderboard/{key}
      const freshEntry = this.buildLocalLeaderboardEntry({ runId }) || entry;
      const lbTx = await this.rt.transactionPath(`dungeonLeaderboard/${entry.key}`, (cur) =>
        mergeLeaderboardMilestone(freshEntry, cur, counts.totalChapters)
      );
      if (lbTx?.value && typeof lbTx.value === 'object') {
        const normalized = this.normalizeLeaderboardEntry(entry.key, lbTx.value);
        if (normalized) this.upsertLocalEntryInCache(normalized);
      }
    } catch (err) {
      console.warn('[QuestDungeon] Failed to sync dungeon milestone (kept local copy):', err);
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
          this.chaptersIndex.length > 0
            ? chaptersCleared >= localCounts.totalChapters && stagesCleared >= localCounts.totalStages
            : Boolean(remoteMe.completedAll) || localEntry.completedAll;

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
    const isMeMax =
      this.chaptersIndex.length > 0
        ? (myEntry ? myEntry.chaptersCleared : localCounts.chaptersCleared) >= localCounts.totalChapters &&
          (myEntry ? myEntry.stagesCleared : localCounts.stagesCleared) >= localCounts.totalStages
        : Boolean(myEntry?.completedAll || localCounts.completedAll);

    if (summaryEl) {
      summaryEl.innerHTML = `
        <div class="lb-stat">
          <div class="lb-stat__value">${myIdx >= 0 ? `#${myIdx + 1}` : '—'}</div>
          <div class="lb-stat__label">${t('qd.lbRank')}</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">${myEntry ? myEntry.stagesCleared : localCounts.stagesCleared}/${localCounts.totalStages}${isMeMax ? ' 👑' : ''}</div>
          <div class="lb-stat__label">${isMeMax ? t('qd.lbMaxLabel') : t('qd.lbStages')}</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">⚡ ${myEntry ? myEntry.powerScore : localStats.powerScore}</div>
          <div class="lb-stat__label">${t('qd.lbPower')}</div>
        </div>
      `;
    }

    if (!listEl) return;
    listEl.innerHTML = '';

    if (sorted.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'lb-row';
      empty.textContent = t('qd.lbEmpty');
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
        this.chaptersIndex.length > 0
          ? member.chaptersCleared >= localCounts.totalChapters &&
            member.stagesCleared >= localCounts.totalStages
          : Boolean(member.completedAll);
      const isNightmareBadge = member.mode === 'nightmare' || (Number(member.nightmareClears) || 0) > 0;

      li.innerHTML = `
        <div class="lb-rank">${medal}</div>
        <span class="mini-avatar" style="--avatar-bg: ${member.color};">${member.icon}</span>
        <div class="lb-info">
          <div class="lb-name">
            ${this.escapeHtml(member.nickname || member.name)}
            ${isMe ? `<span class="lb-badge">${t('common.you')}</span>` : ''}
            ${isNightmareBadge ? `<span class="qd-mode-badge qd-mode-badge--nightmare">🔥 Nightmare</span>` : ''}
            ${isMax ? `<span class="qd-max-badge">${t('qd.maxBadge')}</span>` : ''}
          </div>
          <div class="lb-sub">
            ${t('qd.lbRowSub', { ch: member.chaptersCleared, totalCh: localCounts.totalChapters, st: member.stagesCleared, totalSt: localCounts.totalStages, power: member.powerScore, gear: gearCount })}
          </div>
        </div>
        <div class="lb-points">${member.dungeonScore} pts</div>
      `;
      listEl.appendChild(li);
    });
  }

  // ==========================================================================
  // EVENTS & NAVIGATION
  // ==========================================================================

  bindEvents() {
    this.updateSoundBtnUI();
    if (this.els.soundBtn) {
      this.els.soundBtn.addEventListener('click', () => {
        this.sfx.toggleMute();
        this.updateSoundBtnUI();
      });
    }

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

    if (this.els.gearAllChip) {
      this.els.gearAllChip.addEventListener('click', () => {
        this.sfx.playClick();
        if (this.selectedSlot === 'all') {
          this.selectedSlot = this.lastConcreteSlot || 'weapon';
        } else {
          this.selectedSlot = 'all';
        }
        this.renderGearModal();
      });
    }

    if (this.els.gearUnequipBtn) {
      this.els.gearUnequipBtn.addEventListener('click', async () => {
        const slot = this.selectedSlot;
        if (!['weapon', 'shield', 'charm'].includes(slot)) return;
        if (!this.saveData.equipped[slot]) return;
        this.saveData.equipped[slot] = null;
        this.persistSave();
        this.sfx.playClick();
        this.renderGearModal();
        this.renderHeroStatsBar();
        if (this.onEquipmentChange) {
          this.onEquipmentChange(this.getCompactEquippedPayload());
        }
        await this.syncDungeonLeaderboardMilestone({ preferLocalEquipped: true });
      });
    }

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
      this.showSubView('chapters');
    });

    this.els.qForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.answeringLocked || !this.battleActive || this.els.qForm.hidden) return;
      const val = this.els.qInput.value.trim();
      if (!val) return;
      this.evaluateAnswer(val, { viaTyping: true });
    });

    if (this.els.fallbackMcqBtn) {
      this.els.fallbackMcqBtn.addEventListener('click', () => {
        this.triggerBossMcqFallback();
      });
    }

    if (this.els.nextQuestionBtn) {
      this.els.nextQuestionBtn.addEventListener('click', () => {
        this.advanceToNextQuestion();
      });
    }

    if (this.els.autoNextToggle) {
      this.els.autoNextToggle.addEventListener('click', () => {
        this.toggleAutoNext();
      });
    }

    this.els.hintBtn.addEventListener('click', () => this.useHint());
    this.els.potionBtn.addEventListener('click', () => this.usePotion());

    this.els.resultBackBtn.addEventListener('click', () => {
      this.clearChestTimers();
      this.els.resultModal.hidden = true;
      this.stopBattleLoop();
      this.showSubView('chapters');
    });

    if (this.els.lexiconBtn) {
      this.els.lexiconBtn.addEventListener('click', () => this.openLexiconModal());
    }
    if (this.els.lexiconCloseBtn) {
      this.els.lexiconCloseBtn.addEventListener('click', () => {
        if (this.els.lexiconModal) this.els.lexiconModal.hidden = true;
      });
    }
    if (this.els.lexiconModal) {
      this.els.lexiconModal.addEventListener('click', (e) => {
        if (e.target === this.els.lexiconModal) this.els.lexiconModal.hidden = true;
      });
    }
    if (this.els.lexTabVocab) {
      this.els.lexTabVocab.addEventListener('click', () => {
        this.lexiconTab = 'vocab';
        this.renderLexiconModal();
      });
    }
    if (this.els.lexTabIdiom) {
      this.els.lexTabIdiom.addEventListener('click', () => {
        this.lexiconTab = 'idiom';
        this.renderLexiconModal();
      });
    }
    if (this.els.lexiconSearch) {
      this.els.lexiconSearch.addEventListener('input', (e) => {
        this.lexiconSearch = String(e.target.value || '').trim().toLowerCase();
        this.renderLexiconModal();
      });
    }
    if (this.els.lexiconFilters) {
      this.els.lexiconFilters.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-mastery]');
        if (!chip) return;
        const nextMastery = chip.dataset.mastery || 'all';
        this.lexiconMastery = nextMastery;
        if (nextMastery === 'all') {
          this.lexiconSearch = '';
          if (this.els.lexiconSearch) this.els.lexiconSearch.value = '';
        }
        this.renderLexiconModal();
      });
    }
    if (this.els.presetSaveBtn) {
      this.els.presetSaveBtn.addEventListener('click', () => {
        this.saveCurrentToPreset(this.activePresetId);
      });
    }
    if (this.els.modeNormalBtn) {
      this.els.modeNormalBtn.addEventListener('click', () => this.setDifficultyMode('normal'));
    }
    if (this.els.modeNightmareBtn) {
      this.els.modeNightmareBtn.addEventListener('click', () => this.setDifficultyMode('nightmare'));
    }
  }

  updateSoundBtnUI() {
    if (!this.els.soundBtn) return;
    this.els.soundBtn.textContent = this.sfx.muted ? '🔇' : '🔊';
    this.els.soundBtn.setAttribute('aria-pressed', String(!this.sfx.muted));
    this.els.soundBtn.title = this.sfx.muted ? t('qd.soundOffTitle') : t('qd.soundOnTitle');
  }

  clearChestTimers() {
    for (const id of this.chestTimers) {
      clearTimeout(id);
    }
    this.chestTimers = [];
  }

  start(profile) {
    this.loadProfileProgress(profile);
    this.clearChestTimers();
    this.resetRunScopedNightmareState();
    this.updateSoundBtnUI();
    this.updateDifficultyModeUI();
    this.els.gearModal.hidden = true;
    this.els.resultModal.hidden = true;
    this.els.dungeonLbModal.hidden = true;
    if (this.els.lexiconModal) this.els.lexiconModal.hidden = true;
    this.showSubView('chapters');
  }

  stop() {
    this.clearChestTimers();
    this.stopBattleLoop();
    this.els.gearModal.hidden = true;
    this.els.resultModal.hidden = true;
    this.els.dungeonLbModal.hidden = true;
    if (this.els.lexiconModal) this.els.lexiconModal.hidden = true;
  }

  showSubView(viewName) {
    this.subView = viewName;
    this.els.hubView.hidden = viewName !== 'chapters';
    this.els.stagesView.hidden = viewName !== 'stages';
    this.els.battleView.hidden = viewName !== 'battle';

    if (viewName === 'chapters') {
      this.updateDifficultyModeUI();
      this.renderHeroStatsBar();
      this.renderResumeBanner();
      this.renderChaptersGrid();
    } else if (viewName === 'stages') {
      this.renderStagesList();
    }
  }

  renderResumeBanner() {
    if (!this.els.resumeBanner) return;
    const stats = this.getTotalStats();
    const isNightmare = this.isNightmareMode();
    const bucket = readModeResumeBucket(this.playerProfile?.name, this.difficultyMode, {
      maxFloor: this.getTotalFloors(),
      maxHp: stats.maxHp,
      maxWard: computePlayerMaxWard(this.getResolvedEquipped(), isNightmare),
      itemsById: this.itemsMap,
    });

    const hasProgress =
      bucket &&
      (bucket.clearedQuestionIds.length > 0 ||
        bucket.retryQueue.length > 0 ||
        bucket.missCount > 0 ||
        bucket.fallbackCount > 0);

    if (!hasProgress) {
      this.els.resumeBanner.hidden = true;
      this.els.resumeBanner.innerHTML = '';
      return;
    }

    const chMeta =
      this.chaptersIndex.find((c) => c.id === bucket.chapterId) || null;
    const floorLabel = chMeta
      ? `Floor ${bucket.currentFloor} · ${chMeta.title}`
      : `Floor ${bucket.currentFloor}`;
    const stageLabel = bucket.stageNum === 6 ? 'BOSS' : `Stage ${bucket.stageNum}`;
    const modeTag = isNightmare ? '🔥 Nightmare' : '🌿 Normal';
    const extraMeta = isNightmare
      ? ` · HP ${bucket.playerHp} · FLOW ${bucket.flow}%${bucket.ward > 0 ? ` · WARD ${bucket.ward}` : ''}`
      : ` · HP ${bucket.playerHp}`;

    this.els.resumeBanner.hidden = false;
    this.els.resumeBanner.innerHTML = `
      <div class="qd-resume-banner__info">
        <div class="qd-resume-banner__title">⏸️ Unfinished ${modeTag} Run · ${this.escapeHtml(floorLabel)} (${stageLabel})</div>
        <div class="qd-resume-banner__meta">Cleared: ${bucket.clearedQuestionIds.length} · Retry queue: ${bucket.retryQueue.length}${extraMeta}</div>
      </div>
      <div class="qd-resume-banner__actions">
        <button type="button" id="qd-resume-run-btn" class="btn btn--primary btn--sm">▶ Resume Run</button>
        <button type="button" id="qd-restart-floor-btn" class="btn btn--surface btn--sm">↺ Restart Floor</button>
      </div>
    `;

    const resumeBtn = this.els.resumeBanner.querySelector('#qd-resume-run-btn');
    const restartBtn = this.els.resumeBanner.querySelector('#qd-restart-floor-btn');

    if (resumeBtn) {
      resumeBtn.addEventListener('click', async () => {
        this.sfx.playClick();
        const targetMeta =
          this.chaptersIndex.find((c) => c.id === bucket.chapterId) || this.chaptersIndex[bucket.currentFloor - 1];
        if (!targetMeta) return;
        try {
          const chData = await this.loadChapterData(targetMeta);
          this.selectedChapterMeta = targetMeta;
          this.selectedChapterData = chData;
          this.startStageBattle(bucket.stageNum, { forceRestart: false });
        } catch (err) {
          console.warn('[QuestDungeon] Failed to resume checkpoint floor:', err);
        }
      });
    }

    if (restartBtn) {
      restartBtn.addEventListener('click', async () => {
        this.sfx.playClick();
        // Clear ONLY active mode's checkpoint without mutating dungeonLeaderboard
        clearModeResumeBucket(this.playerProfile?.name, this.difficultyMode);
        this.renderResumeBanner();
        const targetMeta =
          this.chaptersIndex.find((c) => c.id === bucket.chapterId) || this.chaptersIndex[bucket.currentFloor - 1];
        if (!targetMeta) return;
        try {
          const chData = await this.loadChapterData(targetMeta);
          this.selectedChapterMeta = targetMeta;
          this.selectedChapterData = chData;
          this.startStageBattle(bucket.stageNum, { forceRestart: true });
        } catch (err) {
          console.warn('[QuestDungeon] Failed to restart floor:', err);
        }
      });
    }
  }

  renderHeroStatsBar() {
    const stats = this.getTotalStats();
    const counts = this.getProgressCounts();
    const isNightmare = this.isNightmareMode();
    const build = stats.build;
    const modeOrBuildPill = isNightmare
      ? `<span class="qd-stat-pill qd-stat-pill--build" style="--build-accent:${build.coreColor};">${this.escapeHtml(build.displayTitle)}</span>`
      : `<span class="qd-stat-pill">🌿 Normal · Classic</span>`;
    this.els.heroStatsBar.innerHTML = `
      ${modeOrBuildPill}
      <span class="qd-stat-pill">⚔️ ATK ${stats.atk}</span>
      <span class="qd-stat-pill">❤️ HP ${stats.maxHp}</span>
      <span class="qd-stat-pill">💥 CRIT ${stats.crit}%</span>
      <span class="qd-stat-pill">⚡ Power ${stats.powerScore}</span>
      ${`<span class="qd-stat-pill">${t('qd.chaptersCount', { cleared: counts.chaptersCleared, total: counts.totalChapters })}</span>`}
      ${counts.completedAll ? `<span class="qd-stat-pill qd-stat-pill--max">${t('qd.maxBadgeFull')}</span>` : ''}
    `;
  }

  renderChaptersGrid() {
    if (!Array.isArray(this.chaptersIndex) || this.chaptersIndex.length === 0) return;
    const isNightmare = this.isNightmareMode();
    const stats = this.getTotalStats();
    const activeCheckpoint = readModeResumeBucket(this.playerProfile?.name, this.difficultyMode, {
      maxFloor: this.getTotalFloors(),
      maxHp: stats.maxHp,
      maxWard: computePlayerMaxWard(this.getResolvedEquipped(), isNightmare),
      itemsById: this.itemsMap,
    });

    // Pick active chapter: preserve current selection if unlocked, else checkpoint chapter, else first uncleared unlocked chapter
    let activeIdx = this.chaptersIndex.findIndex(
      (c, i) => c.id === this.activeMapChapterId && this.isChapterUnlockedInActiveMode(i, c)
    );
    if (activeIdx === -1 && activeCheckpoint?.chapterId) {
      activeIdx = this.chaptersIndex.findIndex(
        (c, i) => c.id === activeCheckpoint.chapterId && this.isChapterUnlockedInActiveMode(i, c)
      );
    }
    if (activeIdx === -1) {
      activeIdx = this.chaptersIndex.findIndex(
        (c, i) =>
          this.isChapterUnlockedInActiveMode(i, c) &&
          !this.getActiveModeClearedStages(c.id).includes(6)
      );
    }
    if (activeIdx === -1) activeIdx = 0;

    const activeChMeta = this.chaptersIndex[activeIdx];
    this.activeMapChapterId = activeChMeta.id;
    this.selectedChapterMeta = activeChMeta;

    // 1. Render Top Bar RPG Chapter Banner Tabs
    if (this.els.chapterTabs) {
      this.els.chapterTabs.innerHTML = '';
      this.chaptersIndex.forEach((ch, idx) => {
        const floorNum = idx + 1;
        const cleared = this.getActiveModeClearedStages(ch.id);
        const bossDone = cleared.includes(6);
        const unlocked = this.isChapterUnlockedInActiveMode(idx, ch);
        const isActive = ch.id === this.activeMapChapterId;

        const shortName = String(ch.title || `Floor ${floorNum}`)
          .replace(/^Chapter\s+\d+:\s*/i, '')
          .split('&')[0]
          .trim();

        const tab = document.createElement('button');
        tab.type = 'button';
        tab.role = 'tab';
        tab.setAttribute('aria-selected', String(isActive));
        tab.dataset.chapterId = ch.id;
        tab.className = `qd-ch-banner${bossDone ? ' qd-ch-banner--cleared' : ''}${
          isActive ? ' qd-ch-banner--active' : ''
        }${!unlocked ? ' qd-ch-banner--locked' : ''}`;
        tab.disabled = !unlocked;
        tab.title = unlocked
          ? `Floor ${floorNum} · ${ch.title}`
          : `Clear Floor ${floorNum - 1} Boss in ${isNightmare ? 'Nightmare' : 'Normal'} to unlock`;

        const prefix = !unlocked
          ? '<span aria-hidden="true">🔒</span>'
          : bossDone
            ? '<span class="qd-ch-banner__check" aria-hidden="true">✓</span>'
            : `<span aria-hidden="true">${ch.icon || '🏰'}</span>`;

        tab.innerHTML = `${prefix}<span>F${floorNum} · ${this.escapeHtml(shortName)}</span>`;

        if (unlocked) {
          tab.addEventListener('click', () => {
            this.sfx.playClick();
            this.activeMapChapterId = ch.id;
            this.selectedMapNode = null;
            this.renderChaptersGrid();
          });
        }
        this.els.chapterTabs.appendChild(tab);
      });
    }

    // 2. Load active chapter JSON lazily & render Scenic Stage-Node World Map + Briefing Drawer
    const floorNum = activeIdx + 1;
    if (this.els.towerTitle) {
      this.els.towerTitle.textContent = `F${floorNum} · ${activeChMeta.icon || '🏰'} ${activeChMeta.title}`;
    }
    if (this.els.mapNodes && !this.chapterCache.has(activeChMeta.id)) {
      this.els.mapNodes.innerHTML = `<div class="qd-loading" style="color:#fef3c7;padding-top:78px;">${t('qd.loadingChapter')}</div>`;
    }

    this.loadChapterData(activeChMeta)
      .then((chData) => {
        if (this.activeMapChapterId !== activeChMeta.id) return;
        this.selectedChapterMeta = activeChMeta;
        this.selectedChapterData = chData;
        this.renderWorldMapForChapter(activeChMeta, chData, floorNum);
      })
      .catch((err) => {
        if (this.els.mapNodes) {
          this.els.mapNodes.innerHTML = `<div class="qd-loading" style="color:#fecaca;">${t('qd.loadChapterErr', { msg: this.escapeHtml(err.message) })}</div>`;
        }
      });
  }

  renderWorldMapForChapter(chMeta, chData, floorNum) {
    if (!this.els.mapNodes || !this.els.mapPathSvg) return;
    const isNightmare = this.isNightmareMode();
    const cleared = this.getActiveModeClearedStages(chData.id);
    const clearedSet = new Set(cleared);
    const flawlessSet = new Set(this.getActiveModeFlawlessStages(chData.id));
    const allNormalsCleared = [1, 2, 3, 4, 5].every((n) => clearedSet.has(n));

    if (this.els.mapProgressPill) {
      this.els.mapProgressPill.textContent = `${clearedSet.size} / 6 Cleared`;
    }
    if (this.els.worldMap) {
      this.els.worldMap.classList.toggle('qd-world-map--nightmare', isNightmare);
    }

    const stats = this.getTotalStats();
    const checkpoint = readModeResumeBucket(this.playerProfile?.name, this.difficultyMode, {
      maxFloor: this.getTotalFloors(),
      maxHp: stats.maxHp,
      maxWard: computePlayerMaxWard(this.getResolvedEquipped(), isNightmare),
      itemsById: this.itemsMap,
    });
    const hasMatchingCheckpoint =
      checkpoint &&
      checkpoint.chapterId === chData.id &&
      (checkpoint.clearedQuestionIds.length > 0 ||
        checkpoint.retryQueue.length > 0 ||
        checkpoint.missCount > 0 ||
        checkpoint.fallbackCount > 0);

    // Determine the "current" stage node (checkpoint stage, or first uncleared unlocked stage, or Boss)
    let currentStageNum = 1;
    if (hasMatchingCheckpoint) {
      currentStageNum = checkpoint.stageNum;
    } else {
      const nextStage = [1, 2, 3, 4, 5, 6].find((n) => !clearedSet.has(n));
      currentStageNum = nextStage || 6;
    }

    // Build ordered path nodes aligned to assets/dungeon-world-map.png landmarks
    // (Nightmare adds ELITE Stage 4 on the northern trail + REST directly on the glowing campfire ring)
    const nodes = [];
    for (let s = 1; s <= 5; s++) {
      const stData = chData.stages.find((item) => item.stage === s);
      const isCleared = clearedSet.has(s);
      const isUnlocked = s === 1 || clearedSet.has(s - 1) || isCleared;
      const isElite = isNightmare && s === 4;
      nodes.push({
        id: `stage-${s}`,
        type: 'stage',
        stageNum: s,
        label: isElite ? `S${s} · ELITE` : `Stage ${s}`,
        icon: isElite ? '⚔️' : stData?.monster?.icon || '👾',
        unlocked: isUnlocked,
        cleared: isCleared,
        flawless: isCleared && flawlessSet.has(s),
        isElite,
        isCurrent: s === currentStageNum && isUnlocked,
        stageData: stData,
      });

      if (isNightmare && s === 4) {
        const restUnlocked = clearedSet.has(3) || clearedSet.has(4) || currentStageNum >= 4;
        nodes.push({
          id: 'rest',
          type: 'rest',
          label: 'REST',
          icon: '🔥',
          unlocked: restUnlocked,
          cleared: false,
          isCurrent: false,
        });
      }
    }

    // Stage 6: Boss Fortress (purple-flame castle on the right)
    const bossCleared = clearedSet.has(6);
    const bossUnlocked = allNormalsCleared || bossCleared;
    nodes.push({
      id: 'stage-6',
      type: 'stage',
      stageNum: 6,
      label: 'BOSS',
      icon: '🏰',
      unlocked: bossUnlocked,
      cleared: bossCleared,
      flawless: bossCleared && flawlessSet.has(6),
      isBoss: true,
      isCurrent: currentStageNum === 6 && bossUnlocked,
      stageData: chData.boss,
    });

    // Ensure a valid selectedMapNode for the Bottom Briefing Drawer
    const currentSelValid =
      this.selectedMapNode &&
      nodes.some(
        (n) =>
          n.unlocked &&
          n.type === this.selectedMapNode.type &&
          (n.type === 'rest' || n.stageNum === this.selectedMapNode.stageNum)
      );
    if (!currentSelValid) {
      const defNode =
        nodes.find((n) => n.isCurrent) ||
        nodes.find((n) => n.type === 'stage' && n.unlocked) ||
        nodes[0];
      this.selectedMapNode =
        defNode.type === 'rest'
          ? { type: 'rest' }
          : { type: 'stage', stageNum: defNode.stageNum };
    }

    // Clamped percentage coordinates aligned to assets/dungeon-world-map.png:
    // Courtyard (12%->41%) -> Northern Trail (55%) -> Glowing Campfire (68%) -> Bridge (78%) -> Fortress Gate (89%)
    const clampPct = (val, min, max) => Math.max(min, Math.min(max, val));
    const normalAnchors = [
      { xPct: 12, yPct: 48 }, // Stage 1: Stone Gate Courtyard
      { xPct: 27, yPct: 50 }, // Stage 2: Courtyard Center
      { xPct: 42, yPct: 55 }, // Stage 3: Courtyard Edge
      { xPct: 56, yPct: 37 }, // Stage 4: Upper Forest Trail
      { xPct: 70, yPct: 59 }, // Stage 5: Campfire Clearing / Bridge
      { xPct: 89, yPct: 45 }, // Stage 6: Boss Castle
    ];
    const nightmareAnchors = [
      { xPct: 11, yPct: 48 }, // Stage 1: Stone Gate Courtyard
      { xPct: 25, yPct: 50 }, // Stage 2: Courtyard Center
      { xPct: 39, yPct: 55 }, // Stage 3: Courtyard Edge
      { xPct: 54, yPct: 35 }, // Stage 4 (ELITE): Northern Trail
      { xPct: 67, yPct: 61 }, // REST: Glowing Campfire Ring
      { xPct: 77, yPct: 49 }, // Stage 5: Lava Bridge Approach
      { xPct: 89, yPct: 44 }, // Stage 6: Boss Castle
    ];
    const anchorSet = isNightmare ? nightmareAnchors : normalAnchors;

    const positioned = nodes.map((node, idx) => {
      const anchor = anchorSet[idx] || {
        xPct: 10 + (idx / Math.max(1, nodes.length - 1)) * 80,
        yPct: 50,
      };
      return {
        ...node,
        xPct: clampPct(anchor.xPct, 8, 92),
        yPct: clampPct(anchor.yPct, 18, 82),
      };
    });

    // Draw glowing dashed SVG connector path in normalized 1000x562 (16:9) percentage space
    const svgW = 1000;
    const svgH = 562;
    this.els.mapPathSvg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
    let svgLines = '';
    for (let i = 0; i < positioned.length - 1; i++) {
      const a = positioned[i];
      const b = positioned[i + 1];
      const ax = Math.round((a.xPct / 100) * svgW);
      const ay = Math.round((a.yPct / 100) * svgH);
      const bx = Math.round((b.xPct / 100) * svgW);
      const by = Math.round((b.yPct / 100) * svgH);
      const midX = Math.round((ax + bx) / 2);
      const midY = Math.round((ay + by) / 2);
      const pathD = `M ${ax} ${ay} Q ${midX} ${ay} ${bx} ${by}`;
      const lit = a.cleared || (a.type === 'rest' && a.unlocked && b.unlocked);
      const strokeColor = lit
        ? '#fbbf24'
        : isNightmare && b.isBoss
          ? '#c084fc'
          : 'rgba(241, 245, 249, 0.72)';
      svgLines += `<path d="${pathD}" fill="none" stroke="rgba(15, 23, 42, 0.65)" stroke-width="${lit ? 8 : 6}" stroke-dasharray="12 10" stroke-linecap="round" />`;
      svgLines += `<path d="${pathD}" fill="none" stroke="${strokeColor}" stroke-width="${lit ? 4.5 : 3.5}" stroke-dasharray="12 10" stroke-linecap="round" opacity="${lit ? 0.98 : 0.85}" />`;
    }
    this.els.mapPathSvg.innerHTML = svgLines;

    // Render interactive percentage-positioned nodes
    this.els.mapNodes.innerHTML = '';
    const eq = this.getResolvedEquipped();

    for (const node of positioned) {
      const isSelected =
        this.selectedMapNode &&
        this.selectedMapNode.type === node.type &&
        (node.type === 'rest' || this.selectedMapNode.stageNum === node.stageNum);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'listitem';
      btn.dataset.nodeId = node.id;
      btn.style.left = `${node.xPct}%`;
      btn.style.top = `${node.yPct}%`;
      btn.disabled = !node.unlocked;

      const cls = ['qd-map-node'];
      if (node.cleared) cls.push('qd-map-node--cleared');
      if (node.isCurrent) cls.push('qd-map-node--current');
      if (!node.unlocked) cls.push('qd-map-node--locked');
      if (node.isElite) cls.push('qd-map-node--elite');
      if (node.type === 'rest') cls.push('qd-map-node--rest');
      if (node.isBoss) cls.push('qd-map-node--boss');
      if (isSelected) cls.push('qd-map-node--selected');
      btn.className = cls.join(' ');

      let discInner = !node.unlocked ? '🔒' : node.icon;
      if (node.isCurrent) {
        discInner = `<span class="qd-node-hero-tag">${this.escapeHtml(this.playerProfile?.name || 'Hero')}</span><canvas class="qd-node-hero-canvas" width="64" height="64"></canvas>`;
      }

      const starsHtml = node.cleared
        ? '<span class="qd-node-stars" aria-label="3 stars">★★★</span>'
        : '';

      let tagHtml = '';
      if (node.flawless) {
        tagHtml = '<span class="qd-node-tag qd-node-tag--flawless">✨ FLAWLESS</span>';
      } else if (node.cleared) {
        tagHtml = '<span class="qd-node-tag qd-node-tag--cleared">CLEARED</span>';
      } else if (node.isBoss) {
        tagHtml = '<span class="qd-node-tag qd-node-tag--boss">🔥 BOSS</span>';
      } else if (node.isElite) {
        tagHtml = '<span class="qd-node-tag qd-node-tag--elite">⚔️ ELITE</span>';
      } else if (node.type === 'rest') {
        tagHtml = '<span class="qd-node-tag qd-node-tag--rest">CAMPFIRE</span>';
      }

      btn.innerHTML = `
        ${starsHtml}
        <div class="qd-node-disc">${discInner}</div>
        <span class="qd-node-label">${this.escapeHtml(node.label)}</span>
        ${tagHtml}
      `;

      // Render player's equipped 2.5D character directly inside the current glowing node ring
      if (node.isCurrent) {
        const heroCanvas = btn.querySelector('.qd-node-hero-canvas');
        if (heroCanvas) {
          const ctx = heroCanvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, 64, 64);
            drawEquippedCharacter(ctx, {
              x: 32,
              y: 42,
              scale: 0.96,
              facing: 'down',
              color: this.playerProfile?.color || '#2F855A',
              outfit: this.playerProfile?.outfit || 'hoodie',
              equipped: eq,
              anim: 'idle',
              time: 0.25,
            });
          }
        }
      }

      if (node.unlocked) {
        btn.addEventListener('click', () => {
          this.sfx.playClick();
          this.selectedMapNode =
            node.type === 'rest'
              ? { type: 'rest' }
              : { type: 'stage', stageNum: node.stageNum };
          this.renderWorldMapForChapter(chMeta, chData, floorNum);
        });
      }

      this.els.mapNodes.appendChild(btn);
    }

    // 3. Render Bottom Dark-Slate RPG Stage Briefing Drawer
    this.renderStageBriefingDrawer(chMeta, chData, floorNum, checkpoint);
  }

  renderStageBriefingDrawer(chMeta, chData, floorNum, checkpoint = null) {
    if (!this.els.stageBriefing || !this.selectedMapNode) return;
    const isNightmare = this.isNightmareMode();
    const shortChapter = String(chMeta.title || `Floor ${floorNum}`)
      .replace(/^Chapter\s+\d+:\s*/i, '')
      .trim();

    if (this.selectedMapNode.type === 'rest') {
      this.els.stageBriefing.innerHTML = `
        <div class="qd-briefing-main">
          <div class="qd-briefing-top">
            <h4 class="qd-briefing-title">🔥 Campfire Rest</h4>
            <span class="qd-briefing-chip qd-briefing-chip--gold">F${floorNum} · ${this.escapeHtml(shortChapter)}</span>
            <span class="qd-briefing-chip qd-briefing-chip--affix">🔥 Nightmare Only</span>
          </div>
          <div class="qd-briefing-enemy">
            <span>Rest before the Elite &amp; Boss fights to start your next Nightmare stage with <strong>Full HP + 25% FLOW</strong>!</span>
          </div>
        </div>
        <div class="qd-briefing-cta-wrap">
          <button type="button" id="qd-briefing-start-btn" class="qd-briefing-cta">
            <span>${this.restCampfireBuff ? '✅ CAMPFIRE BLESSING READY' : '🔥 REST AT CAMPFIRE'}</span>
            <span class="qd-briefing-cta__sub">+25% Starting FLOW · Full HP</span>
          </button>
        </div>
        <div class="qd-briefing-shortcuts">
          <button type="button" id="qd-briefing-lib-btn" class="qd-briefing-lib-btn" title="Open chapter in Lexicon Book">
            <span style="font-size:1.15rem;">📖</span>
            <span>Library</span>
          </button>
          <div class="qd-briefing-reward">
            <span style="font-size:1.15rem;">🔥</span>
            <span>Campfire Buff</span>
          </div>
        </div>
      `;

      const startBtn = this.els.stageBriefing.querySelector('#qd-briefing-start-btn');
      if (startBtn) {
        startBtn.addEventListener('click', () => {
          this.sfx.playHeal();
          this.restCampfireBuff = true;
          this.renderStageBriefingDrawer(chMeta, chData, floorNum, checkpoint);
        });
      }
      const libBtn = this.els.stageBriefing.querySelector('#qd-briefing-lib-btn');
      if (libBtn) {
        libBtn.addEventListener('click', () => this.openLexiconModal({ targetChapterId: chData.id }));
      }
      return;
    }

    const stageNum = this.selectedMapNode.stageNum;
    const isBoss = stageNum === 6;
    const isElite = isNightmare && stageNum === 4;
    const stData = isBoss ? null : chData.stages.find((s) => s.stage === stageNum);
    const clearedSet = new Set(this.getActiveModeClearedStages(chData.id));
    const isCleared = clearedSet.has(stageNum);

    const baseQCount = isBoss ? 14 : (stData?.questions?.length || 6);
    const displayQCount = !isBoss && isNightmare ? baseQCount + 1 : baseQCount;
    const enemyIcon = isBoss ? chData.boss.icon : stData?.monster?.icon || '👾';
    const enemyName = isBoss ? chData.boss.name : stData?.monster?.name || 'Monster';
    const enemyHp = isBoss ? chData.boss.hp : stData?.monster?.hp || 200;
    const stageTitle = isBoss
      ? `👑 BOSS: ${chData.boss.name}`
      : isElite
        ? `⚔️ ELITE · ${stData?.title || `Stage ${stageNum}`}`
        : stData?.title || `Stage ${stageNum}`;

    const affix = isNightmare ? getStageAffix(floorNum, stageNum, isBoss) : null;
    const affixHtml =
      isNightmare && affix && affix.id !== 'normal'
        ? `<span class="qd-briefing-chip qd-briefing-chip--affix">${affix.icon} ${this.escapeHtml(affix.label.toUpperCase())}</span>`
        : '';

    const matchesCheckpoint =
      checkpoint &&
      checkpoint.chapterId === chData.id &&
      checkpoint.stageNum === stageNum &&
      (checkpoint.clearedQuestionIds.length > 0 ||
        checkpoint.retryQueue.length > 0 ||
        checkpoint.missCount > 0 ||
        checkpoint.fallbackCount > 0);

    let ctaMain = isBoss ? '👑 FIGHT BOSS' : isCleared ? '⚔️ REPLAY STAGE' : '⚔️ START STAGE';
    let ctaSub = '';
    if (matchesCheckpoint) {
      ctaMain = '▶ RESUME RUN';
      const retryPart =
        checkpoint.retryQueue.length > 0 ? ` · ${checkpoint.retryQueue.length} RETRY` : '';
      ctaSub = isNightmare
        ? `${checkpoint.playerHp} HP · ${checkpoint.flow} FLOW${retryPart}`
        : `${checkpoint.playerHp} HP · ${checkpoint.clearedQuestionIds.length}/${displayQCount} CLEARED${retryPart}`;
    }

    const rewardIcon = isBoss ? '🎁' : '🧰';
    const rewardLabel = isBoss ? 'Gold Chest' : isElite ? 'Elite Chest' : 'Silver Chest';

    this.els.stageBriefing.innerHTML = `
      <div class="qd-briefing-main">
        <div class="qd-briefing-top">
          <h4 class="qd-briefing-title">${this.escapeHtml(stageTitle)}</h4>
          <span class="qd-briefing-chip qd-briefing-chip--gold">F${floorNum} · ${this.escapeHtml(shortChapter)}</span>
          <span class="qd-briefing-chip">📝 ${displayQCount} Questions</span>
          <span class="qd-briefing-chip">${isNightmare ? '🔥 Nightmare' : '🌿 Normal'}</span>
          ${affixHtml}
        </div>
        <div class="qd-briefing-enemy">
          <span>${enemyIcon} <strong>${this.escapeHtml(enemyName)}</strong> (${enemyHp} base HP)</span>
          ${isBoss && isNightmare ? '<span>· ⌨️ Boss Recall Typing &amp; 3 Phases</span>' : ''}
        </div>
      </div>
      <div class="qd-briefing-cta-wrap">
        <button type="button" id="qd-briefing-start-btn" class="qd-briefing-cta">
          <span>${ctaMain}</span>
          ${ctaSub ? `<span class="qd-briefing-cta__sub">${ctaSub}</span>` : ''}
        </button>
        ${
          matchesCheckpoint
            ? '<button type="button" id="qd-briefing-restart-btn" class="qd-briefing-restart-link">↺ Restart Floor from 0</button>'
            : ''
        }
      </div>
      <div class="qd-briefing-shortcuts">
        <button type="button" id="qd-briefing-lib-btn" class="qd-briefing-lib-btn" title="Open ${this.escapeHtml(shortChapter)} in Lexicon Book">
          <span style="font-size:1.15rem;">📖</span>
          <span>Library</span>
        </button>
        <div class="qd-briefing-reward" title="Victory Gacha Reward">
          <span style="font-size:1.15rem;">${rewardIcon}</span>
          <span>${rewardLabel}</span>
        </div>
      </div>
    `;

    const startBtn = this.els.stageBriefing.querySelector('#qd-briefing-start-btn');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        this.sfx.playClick();
        this.startStageBattle(stageNum, { forceRestart: false });
      });
    }
    const restartBtn = this.els.stageBriefing.querySelector('#qd-briefing-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        this.sfx.playClick();
        clearModeResumeBucket(this.playerProfile?.name, this.difficultyMode);
        this.renderResumeBanner();
        this.startStageBattle(stageNum, { forceRestart: true });
      });
    }
    const libBtn = this.els.stageBriefing.querySelector('#qd-briefing-lib-btn');
    if (libBtn) {
      libBtn.addEventListener('click', () => {
        this.openLexiconModal({ targetChapterId: chData.id });
      });
    }
  }

  async openChapter(chapterMeta, floorNum = null) {
    this.selectedChapterMeta = chapterMeta;
    const resolvedFloor =
      floorNum || Math.max(1, this.chaptersIndex.findIndex((c) => c.id === chapterMeta.id) + 1);
    this.els.stagesChapterTitle.textContent = `${t('qd.floorBadge', { n: resolvedFloor })} · ${chapterMeta.icon} ${chapterMeta.title}`;
    this.els.stagesList.innerHTML = `<div class="qd-loading">${t('qd.loadingChapter')}</div>`;
    this.showSubView('stages');

    try {
      this.selectedChapterData = await this.loadChapterData(chapterMeta);
      this.renderStagesList();
    } catch (err) {
      this.els.stagesList.innerHTML = `<div class="qd-loading">${t('qd.loadChapterErr', { msg: this.escapeHtml(err.message) })}</div>`;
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
            <div class="qd-stage-sub">${t('qd.stageSub', { monster: this.escapeHtml(st.monster.name), words: st.questions.length, hp: st.monster.hp })}</div>
          </div>
        </div>
        <button type="button" class="btn ${isCleared ? 'btn--surface' : 'btn--primary'} btn--sm" ${
        !isUnlocked ? 'disabled' : ''
      }>
          ${!isUnlocked ? t('qd.locked') : isCleared ? t('qd.replay') : t('qd.fight')}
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
          <div class="qd-stage-sub">${t('qd.bossSub', { hp: ch.boss.hp })}</div>
        </div>
      </div>
      <button type="button" class="btn ${bossCleared ? 'btn--surface' : 'btn--primary'} btn--sm" ${
      !allNormalsCleared ? 'disabled' : ''
    }>
        ${!allNormalsCleared ? t('qd.clear5ToUnlock') : bossCleared ? t('qd.rematchBoss') : t('qd.fightBoss')}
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

  startStageBattle(stageNum, { forceRestart = false } = {}) {
    const ch = this.selectedChapterData;
    if (!ch) return;
    if (forceRestart) {
      clearModeResumeBucket(this.playerProfile?.name, this.difficultyMode);
    }

    this.currentStageNum = stageNum;
    this.isBossStage = stageNum === 6;
    this.bossPhase = 1;

    const stats = this.getTotalStats();
    // Scale enemy HP smoothly with player powerScore so gear feels strong without 2-word clears
    const powerScale = Math.min(1.85, 1 + Math.max(0, (stats.powerScore - 230) / 420) * 0.45);

    const isNightmare = this.isNightmareMode();
    this.resetRunScopedNightmareState();
    this.heroMaxHp = stats.maxHp;
    const floorNum = Math.max(
      1,
      this.chaptersIndex.findIndex((c) => c.id === ch.id) + 1
    );
    this.currentFloorNum = floorNum;
    this.playerWardMax = computePlayerMaxWard(this.getResolvedEquipped(), isNightmare);
    this.playerWard = this.playerWardMax;
    this.enemyBreak = 0;
    this.isEnemyBroken = false;
    const sanitizedResume = isNightmare
      ? sanitizeDemoResume(this.saveData.demoResume, {
          maxFloor: this.getTotalFloors(),
          maxHp: stats.maxHp,
        })
      : null;
    this.heroHp =
      sanitizedResume && sanitizedResume.currentFloor === floorNum
        ? sanitizedResume.playerHp
        : stats.maxHp;
    this.flow =
      isNightmare && sanitizedResume && sanitizedResume.currentFloor === floorNum
        ? sanitizedResume.flow
        : 0;
    if (isNightmare && this.restCampfireBuff) {
      this.flow = Math.min(100, this.flow + 25);
      this.heroHp = stats.maxHp;
      this.restCampfireBuff = false;
    }
    this.bonusScore = 0;
    this.turnCount = 0;
    this.currentAffix = isNightmare
      ? getStageAffix(floorNum, stageNum, this.isBossStage)
      : AFFIX_META.normal;
    this.currentIntent = isNightmare
      ? getEnemyIntent(0, this.currentAffix.id, this.isBossStage, this.bossPhase, {
          baseAtk: Number(this.enemyMeta?.atk) || 12,
          floorNum,
          missMult: stats.build.missDamageMultiplier,
        })
      : { id: 'strike', label: '⚔️ Strike', shortLabel: '⚔️ Strike', dmgMult: 1.0, flowDrain: 0 };
    this.stageScore = 0;
    this.combo = 0;
    this.hintsLeft = this.isBossStage ? 3 : 2;
    this.potionsLeft = this.isBossStage ? 3 : 2;
    this.answeringLocked = false;
    this.encounteredQuestions = [];
    this.learnedQuestionIds = new Set();
    this.floatingTexts = [];
    this.heroAnim = 'idle';
    this.enemyAnim = 'idle';
    this.shakeTimer = 0;
    this.redFlashAlpha = 0;

    let baseEnemyHp = 200;
    if (this.isBossStage) {
      this.enemyMeta = { ...ch.boss };
      baseEnemyHp = Number(ch.boss.hp) || 520;
      this.stageQuestions = this.buildBossQuestionDeck(ch);
    } else {
      const stageData = ch.stages.find((s) => s.stage === stageNum);
      if (!stageData) return;
      this.enemyMeta = { ...stageData.monster };
      baseEnemyHp = Number(stageData.monster.hp) || 200;

      const baseDeck = stageData.questions.map((q) => ({ ...q }));
      if (isNightmare) {
        // Nightmare only: seed 1 Boss-foreshadowing Bonus Discovery question from a later stage
        const laterStage =
          ch.stages.find((s) => s.stage === Math.min(5, stageNum + 2)) ||
          ch.stages[ch.stages.length - 1];
        const seedCandidate =
          laterStage && laterStage.stage !== stageNum && Array.isArray(laterStage.questions)
            ? laterStage.questions[(stageNum - 1) % laterStage.questions.length]
            : null;
        if (seedCandidate && !baseDeck.some((q) => q.id === seedCandidate.id)) {
          baseDeck.push({
            ...seedCandidate,
            isBonus: true,
            noDamageOnMiss: true,
            isForeshadow: true,
          });
        }
      }
      this.stageQuestions = baseDeck;
    }

    this.requiredLearnCount = this.stageQuestions.length;
    const pacedPool = computePacedEnemyPool({
      baseHp: baseEnemyHp,
      powerScale,
      requiredQuestions: this.requiredLearnCount,
      playerAtk: stats.atk,
      isBoss: this.isBossStage,
      isNightmare,
    });
    this.enemyMaxHp = pacedPool.enemyMaxHp;
    this.enemyHp = pacedPool.enemyHp;
    this.enemyShieldMax = pacedPool.enemyShieldMax;
    this.enemyShield = pacedPool.enemyShield;

    this.questionMap = new Map(this.stageQuestions.map((q) => [q.id, q]));
    const validIds = this.stageQuestions.map((q) => q.id);

    // Hydrate mode-scoped resume bucket if it matches this exact (chapterId, stageNum)
    const savedBucket = !forceRestart
      ? readModeResumeBucket(this.playerProfile?.name, this.difficultyMode, {
          validQuestionIds: validIds,
          maxFloor: this.getTotalFloors(),
          maxHp: stats.maxHp,
          maxWard: this.playerWardMax,
          itemsById: this.itemsMap,
        })
      : null;
    const bucketCleared = savedBucket
      ? savedBucket.clearedQuestionIds || savedBucket.answeredCorrectIds || []
      : [];
    const matchesBucket =
      savedBucket &&
      savedBucket.chapterId === ch.id &&
      savedBucket.stageNum === stageNum &&
      bucketCleared.length < this.requiredLearnCount;

    if (matchesBucket) {
      this.clearedQuestionIds = new Set(bucketCleared);
      this.answeredCorrectIds = this.clearedQuestionIds;
      this.learnedQuestionIds = new Set(bucketCleared);
      this.retryQueue = [...savedBucket.retryQueue];
      this.retryCounts = { ...savedBucket.retryCounts };
      this.runMissedIds = new Set(savedBucket.missedQuestionIds || []);
      this.runFallbackIds = new Set(savedBucket.fallbackQuestionIds || []);
      this.missCount = Math.max(0, Number(savedBucket.missCount) || 0);
      this.fallbackCount = Math.max(0, Number(savedBucket.fallbackCount) || 0);
      this.currentRunId = savedBucket.runId || generateRunId();
      this.heroHp = savedBucket.playerHp;
      this.flow = isNightmare ? savedBucket.flow : 0;
      this.playerWard = isNightmare
        ? Math.max(0, Math.min(this.playerWardMax, Number(savedBucket.ward) || 0))
        : 0;
      if (savedBucket.activePresetId) {
        this.activePresetId = savedBucket.activePresetId;
      }
      if (savedBucket.loadout && typeof savedBucket.loadout === 'object') {
        for (const slot of ['weapon', 'shield', 'charm']) {
          const itemId = savedBucket.loadout[slot];
          if (itemId && (this.itemsMap.has(itemId) || resolveFallbackItem(itemId, slot))) {
            this.saveData.equipped[slot] = itemId;
          }
        }
      }
      this.questionIdx = Math.max(0, Number(savedBucket.questionIndex) || 0);
      const inRetry = new Set(this.retryQueue);
      this.pendingQueue = validIds.filter(
        (id) => !this.clearedQuestionIds.has(id) && !inRetry.has(id)
      );
      // Pace resumed enemy HP cleanly to the remaining uncleared questions
      const remainingOnResume = Math.max(1, this.requiredLearnCount - this.clearedQuestionIds.size);
      this.enemyHp = Math.max(
        remainingOnResume * 8,
        Math.round(this.enemyMaxHp * (remainingOnResume / Math.max(1, this.requiredLearnCount)))
      );
      if (this.enemyShieldMax > 0 && this.clearedQuestionIds.size >= 2) {
        this.enemyShield = 0;
      }
    } else {
      this.clearedQuestionIds = new Set();
      this.answeredCorrectIds = this.clearedQuestionIds;
      this.learnedQuestionIds = new Set();
      this.retryQueue = [];
      this.retryCounts = {};
      this.runMissedIds = new Set();
      this.runFallbackIds = new Set();
      this.missCount = 0;
      this.fallbackCount = 0;
      this.currentRunId = generateRunId();
      this.questionIdx = 0;
      this.pendingQueue = [...validIds];
    }

    const gearClassAtk = Math.max(0, stats.atk - BASE_ATK);
    if (isNightmare) {
      this.setDamageReadout(
        `⚔️ ${stats.build.coreName}: Base ${BASE_ATK} + Gear/Class +${gearClassAtk} = ${stats.atk} ATK · ${stats.crit}% CRIT`,
        ''
      );
    } else {
      this.setDamageReadout('🌿 Classic MCQ · Answer correctly to strike!', '');
    }

    this.activeQuestionId = this.popNextQuestionId();
    this.clearChestTimers();
    this.els.resultModal.hidden = true;
    this.showSubView('battle');
    this.renderBattleTrack();
    this.updateBattleHud();
    this.renderCurrentQuestion();
    this.startBattleLoop();
  }

  setDamageReadout(text, tone = '') {
    if (!this.els.dmgReadout) return;
    if (!text) {
      this.els.dmgReadout.hidden = true;
      this.els.dmgReadout.textContent = '';
      this.els.dmgReadout.className = 'qd-dmg-readout';
      return;
    }
    this.els.dmgReadout.textContent = text;
    this.els.dmgReadout.className = tone ? `qd-dmg-readout qd-dmg-readout--${tone}` : 'qd-dmg-readout';
    this.els.dmgReadout.hidden = false;
  }

  getActiveQuestion() {
    if (this.activeQuestionId && this.questionMap.has(this.activeQuestionId)) {
      return this.questionMap.get(this.activeQuestionId);
    }
    return this.stageQuestions[0] || null;
  }

  popNextQuestionId() {
    while (this.pendingQueue.length > 0) {
      const nextId = this.pendingQueue.shift();
      if (this.questionMap.has(nextId) && !this.clearedQuestionIds.has(nextId)) {
        return nextId;
      }
    }
    while (this.retryQueue.length > 0) {
      const nextId = this.retryQueue.shift();
      if (this.questionMap.has(nextId) && !this.clearedQuestionIds.has(nextId)) {
        return nextId;
      }
    }
    return null;
  }

  persistActiveModeResume() {
    if (!this.selectedChapterData || !this.battleActive) return;
    const floorNum = Math.max(
      1,
      this.chaptersIndex.findIndex((c) => c.id === this.selectedChapterData.id) + 1
    );
    const stats = this.getTotalStats();
    const validIds = this.stageQuestions.map((q) => q.id);
    const clearedList = Array.from(this.clearedQuestionIds);
    const activeLoadout = {
      weapon: this.saveData?.equipped?.weapon || null,
      shield: this.saveData?.equipped?.shield || null,
      charm: this.saveData?.equipped?.charm || null,
    };
    writeModeResumeBucket(
      this.playerProfile?.name,
      this.difficultyMode,
      {
        chapterId: this.selectedChapterData.id,
        stageNum: this.currentStageNum,
        currentFloor: floorNum,
        questionIndex: this.questionIdx,
        playerHp: this.heroHp,
        flow: this.isNightmareMode() ? this.flow : 0,
        ward: this.isNightmareMode() ? this.playerWard : 0,
        clearedQuestionIds: clearedList,
        answeredCorrectIds: clearedList,
        retryQueue: this.retryQueue,
        retryCounts: this.retryCounts,
        missedQuestionIds: Array.from(this.runMissedIds),
        fallbackQuestionIds: Array.from(this.runFallbackIds),
        missCount: this.missCount,
        fallbackCount: this.fallbackCount,
        runId: this.currentRunId || generateRunId(),
        activePresetId: this.activePresetId,
        loadout: activeLoadout,
      },
      {
        validQuestionIds: validIds,
        maxFloor: this.getTotalFloors(),
        maxHp: stats.maxHp,
        maxWard: this.playerWardMax,
        itemsById: this.itemsMap,
      }
    );
  }

  buildBossQuestionDeck(chapterData) {
    const isNightmare = this.isNightmareMode();
    const allQs = chapterData.stages.flatMap((s) => s.questions);
    const wrongIds = new Set(this.saveData.wrongQuestions?.[chapterData.id] || []);
    const hintedIds = new Set(this.saveData.hintedQuestions?.[chapterData.id] || []);
    const lexiconBook = isNightmare ? readLexiconBook(this.playerProfile?.name) : { entries: {} };
    const seenLexIds = new Set(Object.keys(lexiconBook.entries || {}));

    const shuffle = (arr) => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const priorityWrong = allQs.filter((q) => wrongIds.has(q.id));
    const priorityHinted = allQs.filter((q) => !wrongIds.has(q.id) && hintedIds.has(q.id));
    const prioritySeen = allQs.filter(
      (q) => !wrongIds.has(q.id) && !hintedIds.has(q.id) && seenLexIds.has(q.id)
    );
    const others = allQs.filter(
      (q) => !wrongIds.has(q.id) && !hintedIds.has(q.id) && !seenLexIds.has(q.id)
    );

    const targetCount = Math.min(allQs.length, 14); // 12-16 questions for 3-phase Boss
    const deck = [
      ...shuffle(priorityWrong),
      ...shuffle(priorityHinted),
      ...shuffle(prioritySeen),
      ...shuffle(others),
    ].slice(0, targetCount);

    if (!isNightmare) {
      // Normal Classic mode: pure multiple-choice Boss deck (no typing, no bonus mechanics)
      return deck.map((q) => ({
        ...q,
        isBonus: false,
        noDamageOnMiss: false,
        isBossTyping: false,
      }));
    }

    // Nightmare RPG mode: alternating Boss Typing Recall challenges + 1 safe mid-Boss Bonus Discovery breather
    return deck.map((q, idx) => ({
      ...q,
      isBonus: Boolean(q.isBonus) || idx === 6,
      noDamageOnMiss: Boolean(q.noDamageOnMiss) || idx === 6,
      isBossTyping: idx !== 6 && idx % 2 === 1,
    }));
  }

  computeBossPhase() {
    if (!this.isBossStage || this.enemyMaxHp <= 0) return 1;
    const ratio = this.enemyHp / this.enemyMaxHp;
    if (ratio <= 0.34) return 3;
    if (ratio <= 0.67) return 2;
    return 1;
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
    this.els.battleCombo.hidden = this.combo < 2;
    this.els.battleCombo.textContent = `🔥 x${this.combo}`;
    this.els.battleScore.textContent = `${this.stageScore} pts`;

    if (this.els.learnedBadge) {
      this.els.learnedBadge.textContent = t('qd.learned', { done: this.learnedQuestionIds.size, total: this.requiredLearnCount });
    }
    if (this.els.bossPhaseBadge) {
      if (this.isBossStage) {
        this.els.bossPhaseBadge.hidden = false;
        const phaseLabels = { 1: t('qd.phase1'), 2: t('qd.phase2'), 3: t('qd.phase3') };
        this.els.bossPhaseBadge.textContent = phaseLabels[this.bossPhase] || t('qd.phase1');
        this.els.bossPhaseBadge.dataset.phase = String(this.bossPhase);
      } else {
        this.els.bossPhaseBadge.hidden = true;
      }
    }

    const isNightmare = this.isNightmareMode();
    if (this.els.battleTactics) {
      this.els.battleTactics.hidden = !isNightmare;
    }
    if (isNightmare) {
      if (this.els.affixBadge && this.currentAffix) {
        this.els.affixBadge.textContent = `${this.currentAffix.icon} ${this.currentAffix.label}`;
        this.els.affixBadge.className = `qd-tactic-pill ${this.currentAffix.badgeClass}`;
        this.els.affixBadge.title = this.currentAffix.desc;
      }
      if (this.els.intentBadge && this.currentIntent) {
        this.els.intentBadge.textContent = this.currentIntent.label;
        const intentCls =
          this.currentIntent.id === 'charge'
            ? 'qd-intent--charge'
            : this.currentIntent.id === 'hex'
              ? 'qd-intent--hex'
              : 'qd-intent--strike';
        this.els.intentBadge.className = `qd-tactic-pill ${intentCls}`;
      }
      if (this.els.breakBadge) {
        const breakPct = Math.max(0, Math.min(100, Math.round(this.enemyBreak || 0)));
        this.els.breakBadge.textContent = this.isEnemyBroken
          ? '💥 BROKEN! (+25%)'
          : `💥 BREAK ${breakPct}%`;
        this.els.breakBadge.classList.toggle('qd-break-pill--broken', this.isEnemyBroken);
      }
      if (this.els.flowBadge) {
        const flowPct = Math.max(0, Math.min(100, Math.round(this.flow || 0)));
        this.els.flowBadge.textContent =
          flowPct >= 80 ? `⚡ FLOW ${flowPct}% 🔥` : `⚡ FLOW ${flowPct}%`;
        this.els.flowBadge.classList.toggle('qd-flow-pill--hot', flowPct >= 70);
      }
    }

    this.els.hintBtn.textContent = t('qd.hintBtn', { cost: stats.hintCost, left: this.hintsLeft });
    this.els.hintBtn.disabled = this.hintsLeft <= 0 || this.hintUsedOnCurrentQ || this.answeringLocked;
    this.els.potionBtn.textContent = t('qd.potionBtn', { left: this.potionsLeft });
    this.els.potionBtn.disabled =
      this.potionsLeft <= 0 || this.heroHp >= this.heroMaxHp || this.answeringLocked;
  }

  renderCurrentQuestion() {
    const q = this.getActiveQuestion();
    if (!q) return;

    if (!this.encounteredQuestions.some((item) => item.id === q.id)) {
      this.encounteredQuestions.push(q);
    }

    const isNightmare = this.isNightmareMode();
    const stats = this.getTotalStats();
    const build = stats.build;
    this.fallbackUsed = false;
    this.currentIntent = isNightmare
      ? getEnemyIntent(
          this.turnCount,
          this.currentAffix?.id || 'normal',
          this.isBossStage,
          this.bossPhase,
          {
            baseAtk: Number(this.enemyMeta?.atk) || 12,
            floorNum: this.currentFloorNum,
            missMult: build.missDamageMultiplier,
          }
        )
      : { id: 'strike', label: '⚔️ Strike', shortLabel: '⚔️ Strike', dmgMult: 1.0, flowDrain: 0 };

    const isTypingChallenge = Boolean(isNightmare && this.isBossStage && q.isBossTyping);
    const isBonusQ = Boolean(isNightmare && (q.isBonus || q.noDamageOnMiss));
    const isClozeActive = Boolean(isNightmare && this.currentAffix?.id === 'cloze' && !isBonusQ);
    const retryCount = Number(this.retryCounts?.[q.id]) || 0;

    this.hintUsedOnCurrentQ = false;
    this.els.qDirection.textContent = isClozeActive
      ? q.direction === 'vi-to-en'
        ? '📝 English Cloze · Fill in the English word'
        : '📝 English Cloze · Pick the matching meaning'
      : q.direction === 'vi-to-en'
        ? t('qd.dirViEn')
        : t('qd.dirEnVi');
    if (this.els.retryBadge) {
      if (retryCount > 0) {
        this.els.retryBadge.textContent = `🔁 Retry #${retryCount}`;
        this.els.retryBadge.hidden = false;
      } else {
        this.els.retryBadge.hidden = true;
      }
    }
    const displayedNum = Math.min(this.requiredLearnCount, this.answeredCorrectIds.size + 1);
    this.els.qProgress.textContent =
      retryCount > 0
        ? `Retry (${this.retryQueue.length + 1} left)`
        : t('qd.questionProgress', {
            cur: displayedNum,
            total: this.requiredLearnCount,
          });
    if (this.els.bonusBanner) {
      if (isBonusQ) {
        this.els.bonusBanner.textContent = q.isForeshadow
          ? '✨ BONUS DISCOVERY · 🔮 Boss Preview · Safe (No HP/Combo Loss)'
          : '✨ BONUS DISCOVERY · Safe (No HP/Combo Loss)';
        this.els.bonusBanner.hidden = false;
      } else {
        this.els.bonusBanner.hidden = true;
      }
    }
    this.els.qPrompt.textContent = isClozeActive
      ? formatClozePrompt(q, build.scholarInsight)
      : q.prompt;
    this.els.qInput.value = '';
    this.els.qInput.disabled = false;
    this.els.qFeedback.textContent = '';
    this.els.qFeedback.className = 'qd-q-feedback';

    // Shuffled 4 choices (prepared cleanly for MCQ or Boss fallback switch)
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
        this.evaluateAnswer(choice, { viaTyping: false });
      });
      this.els.qChoices.appendChild(btn);
    }

    // Strict MCQ hiding: typing input is ONLY shown on explicit Boss typing challenges
    if (isTypingChallenge) {
      this.els.qChoices.hidden = true;
      this.els.qForm.hidden = false;
      if (this.els.fallbackMcqBtn) {
        this.els.fallbackMcqBtn.hidden = false;
        this.els.fallbackMcqBtn.disabled = false;
      }
      if (this.els.bossTypingBanner) {
        const answerStr = String(q.displayAnswer || '').trim();
        const firstWord = answerStr.split(/\s+/)[0] || '';
        const stemCue = /^[a-zA-Z]{3,}$/.test(firstWord) ? getWordStem(firstWord) : firstWord.slice(0, 2);
        const scholarTip = build.scholarInsight
          ? ` · 📖 Scholar Insight: "${stemCue.slice(0, Math.max(2, Math.min(4, stemCue.length)))}..." (${answerStr.length} chars)`
          : '';
        const strikerTip = build.coreId === 'striker' ? ' · ⚡ +25% Typing Burst' : '';
        this.els.bossTypingBanner.textContent = `⌨️ Boss Recall Challenge${strikerTip}${scholarTip}`;
        this.els.bossTypingBanner.hidden = false;
      }
      if (window.innerWidth >= 768) {
        setTimeout(() => {
          if (!this.els.qForm.hidden && !this.els.qInput.disabled) {
            this.els.qInput.focus();
          }
        }, 30);
      }
    } else {
      this.els.qChoices.hidden = false;
      this.els.qForm.hidden = true;
      if (this.els.fallbackMcqBtn) this.els.fallbackMcqBtn.hidden = true;
      if (this.els.bossTypingBanner) this.els.bossTypingBanner.hidden = true;
    }

    this.updateBattleHud();
  }

  triggerBossMcqFallback() {
    if (!this.battleActive || this.answeringLocked || this.fallbackUsed || !this.isBossStage) {
      return;
    }
    const stats = this.getTotalStats();
    const isStriker = stats.build.coreId === 'striker';

    this.fallbackUsed = true;
    this.fallbackCount += 1;
    const activeQ = this.getActiveQuestion();
    if (activeQ?.id) {
      this.runFallbackIds.add(activeQ.id);
    }
    this.els.qForm.hidden = true;
    if (this.els.fallbackMcqBtn) this.els.fallbackMcqBtn.hidden = true;
    this.els.qChoices.hidden = false;

    // Class-aware combo & FLOW penalty (Striker takes steeper fallback punish)
    if (isStriker) {
      this.combo = 0;
      this.flow = Math.max(0, this.flow - 25);
    } else {
      this.combo = Math.max(0, this.combo - 2);
      this.flow = Math.max(0, this.flow - 15);
    }

    this.sfx.playClick();
    this.els.qFeedback.textContent = isStriker
      ? '⚠️ Switched to 4 Choices — Striker penalty: Combo reset, -25% FLOW & accuracy penalty'
      : '⚠️ Switched to 4 Choices — Combo & accuracy penalty applied';
    this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--err';
    this.updateBattleHud();
    this.persistActiveModeResume();
  }

  evaluateAnswer(rawInput, { viaTyping = false } = {}) {
    const q = this.getActiveQuestion();
    if (!q) return;

    const normalizedUser = normalizeAnswerText(rawInput);
    const accepted = [q.displayAnswer, ...(q.acceptedAnswers || [])].map(normalizeAnswerText);
    const isCorrect = viaTyping
      ? isTypedAnswerMatch(rawInput, q)
      : accepted.includes(normalizedUser);
    this.turnCount += 1;

    const encounterFloorNum = Math.max(
      1,
      this.chaptersIndex.findIndex((c) => c.id === this.selectedChapterData?.id) + 1
    );
    recordLexiconEncounter(this.playerProfile?.name, {
      question: q,
      chapterMeta: this.selectedChapterMeta || this.selectedChapterData,
      floorNum: encounterFloorNum,
      stageNum: this.currentStageNum,
      isBoss: this.currentStageNum === 6,
      isCorrect,
      isBonus: Boolean(this.isNightmareMode() && (q.isBonus || q.noDamageOnMiss)),
    });

    this.answeringLocked = true;
    this.els.qInput.disabled = true;
    if (this.els.fallbackMcqBtn) this.els.fallbackMcqBtn.disabled = true;
    this.els.qChoices.querySelectorAll('button').forEach((b) => {
      b.disabled = true;
      if (normalizeAnswerText(b.dataset.value) === normalizeAnswerText(q.displayAnswer)) {
        b.classList.add('qd-choice-btn--correct');
      } else if (normalizeAnswerText(b.dataset.value) === normalizedUser && !isCorrect) {
        b.classList.add('qd-choice-btn--wrong');
      }
    });

    const isNightmare = this.isNightmareMode();
    const stats = this.getTotalStats();
    const build = stats.build;
    const chId = this.selectedChapterData.id;
    const isBonusQ = Boolean(isNightmare && (q.isBonus || q.noDamageOnMiss));

    if (isCorrect) {
      this.combo += 1;
      this.answeredCorrectIds.add(q.id);
      this.learnedQuestionIds.add(q.id);
      this.retryQueue = this.retryQueue.filter((id) => id !== q.id);
      this.pendingQueue = this.pendingQueue.filter((id) => id !== q.id);
      const isCrit = Math.random() * 100 < stats.crit;
      let isOverdrive = false;
      if (isNightmare) {
        const chargeBreakBonus = this.currentIntent?.id === 'charge' ? 14 : 0;
        const typingFlowBonus = viaTyping && !this.fallbackUsed ? 10 : 0;
        const bonusFlowBoost = isBonusQ ? 22 : 0;
        this.flow = Math.min(
          100,
          this.flow + build.flowGainPerCorrect + chargeBreakBonus + typingFlowBonus + bonusFlowBoost
        );
        if (this.flow >= 100) {
          isOverdrive = true;
          this.flow = 0;
        }
      }

      const eq = this.getResolvedEquipped();
      const qVocabTag = inferQuestionVocabTag(q, chId);
      const equippedTags = [eq.weapon, eq.shield, eq.charm]
        .filter(Boolean)
        .map((it) => it.vocabTag);
      const matchedVocabTag = isNightmare && equippedTags.includes(qVocabTag);

      let breakTriggered = false;
      const wasBroken = isNightmare && this.isEnemyBroken;
      if (isNightmare) {
        if (wasBroken) {
          this.isEnemyBroken = false;
          this.enemyBreak = 0;
        } else {
          const brk = updateEnemyBreakGauge({
            currentBreak: this.enemyBreak,
            isCorrect: true,
            isCrit,
            isOverdrive,
            brokeCharge: this.currentIntent?.id === 'charge',
            matchedVocabTag,
          });
          this.enemyBreak = brk.nextBreak;
          this.isEnemyBroken = brk.isBroken;
          breakTriggered = brk.triggeredBreak;
        }
        // Recharge Scholar WARD modestly on crit or Scholar hits
        if (this.playerWardMax > 0 && (isCrit || build.coreId === 'scholar')) {
          this.playerWard = Math.min(this.playerWardMax, this.playerWard + 4);
        }
      }

      const comboMult = 1 + Math.min(0.55, (this.combo - 1) * 0.12);
      const overdriveMult = isOverdrive ? 1.45 : 1;
      const brokenMult = wasBroken || breakTriggered ? 1.25 : 1;
      const typingBurstMult =
        isNightmare && viaTyping && !this.fallbackUsed
          ? build.coreId === 'striker'
            ? 1.25
            : 1.15
          : 1;
      const ironcladActive =
        isNightmare &&
        this.currentAffix?.id === 'ironclad' &&
        !wasBroken &&
        !breakTriggered &&
        !matchedVocabTag &&
        !isCrit &&
        !isOverdrive;
      const ironcladPierced =
        isNightmare &&
        this.currentAffix?.id === 'ironclad' &&
        (wasBroken || breakTriggered || matchedVocabTag);
      const ironcladMult = ironcladActive ? 0.7 : 1;
      const rawDamage = Math.max(
        6,
        Math.round(
          stats.atk *
            comboMult *
            (isCrit ? 1.55 : 1) *
            overdriveMult *
            brokenMult *
            typingBurstMult *
            ironcladMult
        )
      );
      const remainingAfter = Math.max(0, this.requiredLearnCount - this.clearedQuestionIds.size);
      const paced = computePacedEnemyHit({
        currentHp: this.enemyHp,
        maxHp: this.enemyMaxHp,
        currentShield: this.enemyShield,
        rawDamage,
        baseExpectedHit: stats.atk,
        remainingAfter,
        totalQuestions: this.requiredLearnCount,
      });
      const damage = paced.damage;
      const speedBonus = isNightmare && build.coreId === 'striker' ? 6 : 0;
      const typingPtsBonus =
        isNightmare && viaTyping && !this.fallbackUsed
          ? build.coreId === 'striker'
            ? 15
            : 10
          : 0;
      const fallbackPtsMult =
        isNightmare && this.fallbackUsed ? (build.coreId === 'striker' ? 0.5 : 0.65) : 1;
      const pts = Math.round(
        (15 + this.combo * 5 + speedBonus + typingPtsBonus + (isCrit ? 10 : 0) + (isOverdrive ? 20 : 0)) *
          fallbackPtsMult
      );

      // Bonus Discovery points are tracked separately & capped at MAX_BONUS_STAGE_PTS for leaderboard fairness
      let bonusAward = 0;
      if (isBonusQ) {
        const remainingCap = Math.max(0, MAX_BONUS_STAGE_PTS - this.bonusScore);
        bonusAward = Math.min(remainingCap, 15);
        this.bonusScore += bonusAward;
      }

      this.stageScore += pts;
      const prevPhase = this.bossPhase;
      const shieldBroke = paced.shieldDamage > 0 && paced.nextShield === 0;
      this.enemyHp = paced.nextHp;
      this.enemyShield = paced.nextShield;
      this.heroAnim = 'attack';
      this.heroAnimTimer = 0.42;
      this.enemyAnim = 'hurt';
      this.enemyAnimTimer = 0.4;
      this.shakeTimer = isOverdrive || breakTriggered ? 0.34 : isCrit ? 0.28 : 0.14;
      this.sfx.playHit(isCrit || isOverdrive || breakTriggered);

      if (isBonusQ && bonusAward > 0) {
        this.spawnFloatingText(`BONUS! +${bonusAward} pts`, 180, 48, '#A855F7', 16);
      }
      if (breakTriggered) {
        this.spawnFloatingText('💥 BREAK!', 244, 42, '#FB923C', 15);
      } else if (shieldBroke) {
        this.spawnFloatingText('🛡️ SHIELD BREAK!', 244, 44, '#38BDF8', 14);
      }
      if (isOverdrive) {
        this.spawnFloatingText(`OVERDRIVE -${damage} DMG`, 246, 60, '#FB923C', 17);
      } else {
        this.spawnFloatingText(
          isCrit ? `-${damage} CRIT!` : `-${damage} DMG`,
          254,
          72,
          isCrit ? '#FBBF24' : '#4ADE80',
          isCrit ? 18 : 15
        );
      }

      if (isNightmare) {
        const gearClassAtk = Math.max(0, stats.atk - BASE_ATK);
        const modDelta = damage - stats.atk;
        const modPart =
          modDelta > 0
            ? ` + FLOW/Streak +${modDelta}`
            : modDelta < 0
              ? ` - Guard ${Math.abs(modDelta)}`
              : '';
        const tags = [
          isOverdrive ? 'OVERDRIVE' : '',
          isCrit ? 'CRIT!' : '',
          breakTriggered ? 'BREAK!' : '',
          shieldBroke ? 'SHIELD BREAK' : '',
          ironcladPierced ? `PIERCE (${qVocabTag})` : '',
          ironcladActive ? 'Ironclad -30%' : '',
        ].filter(Boolean);
        const tagSuffix = tags.length ? ` · ${tags.join(' ')}` : '';
        this.setDamageReadout(
          `⚔️ Base ${BASE_ATK} + Gear/Class +${gearClassAtk}${modPart} = ${damage} DMG${tagSuffix}`,
          isCrit || isOverdrive || breakTriggered ? 'crit' : 'hit'
        );
      } else {
        this.setDamageReadout(
          `⚔️ Hit! Enemy -${damage} DMG (${this.enemyHp}/${this.enemyMaxHp} HP)`,
          isCrit ? 'crit' : 'hit'
        );
      }

      // 3-Phase Boss transition check (Nightmare Boss refreshes a compact phase shield when >= 2 Qs remain)
      if (this.isBossStage && this.enemyHp > 0) {
        const nextPhase = this.computeBossPhase();
        if (nextPhase > prevPhase) {
          this.bossPhase = nextPhase;
          if (isNightmare && this.enemyShieldMax > 0 && remainingAfter >= 2) {
            this.enemyShield = Math.max(16, Math.round(this.enemyShieldMax * 0.45));
          }
          this.shakeTimer = 0.36;
          this.sfx.playBossPhase();
          const phaseBanner =
            nextPhase === 2 ? t('qd.phase2Banner') : t('qd.phase3Banner');
          this.spawnFloatingText(phaseBanner, 180, 48, '#FBBF24', 15);
        }
      }

      // Remove from wrongQuestions & hintedQuestions if mastered without hint
      let saveDirty = false;
      if (Array.isArray(this.saveData.wrongQuestions?.[chId]) && this.saveData.wrongQuestions[chId].includes(q.id)) {
        this.saveData.wrongQuestions[chId] = this.saveData.wrongQuestions[chId].filter((id) => id !== q.id);
        saveDirty = true;
      }
      if (
        !this.hintUsedOnCurrentQ &&
        Array.isArray(this.saveData.hintedQuestions?.[chId]) &&
        this.saveData.hintedQuestions[chId].includes(q.id)
      ) {
        this.saveData.hintedQuestions[chId] = this.saveData.hintedQuestions[chId].filter((id) => id !== q.id);
        saveDirty = true;
      }
      if (saveDirty) this.persistSave();

      this.els.qFeedback.textContent = `${t('qd.correctFeedback', { meaning: q.meaning })} — ${q.explanation}`;
      this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--ok';
    } else if (isBonusQ) {
      // Zero HP loss & zero combo/FLOW/BREAK/accuracy loss on Bonus / Discovery questions
      this.clearedQuestionIds.add(q.id);
      this.learnedQuestionIds.add(q.id);
      this.retryQueue = this.retryQueue.filter((id) => id !== q.id);
      this.pendingQueue = this.pendingQueue.filter((id) => id !== q.id);
      if (this.clearedQuestionIds.size >= this.requiredLearnCount) {
        this.enemyHp = 0;
        this.enemyShield = 0;
      }
      this.spawnFloatingText('SAFE -0 HP', 96, 70, '#38BDF8', 15);
      this.setDamageReadout('✨ Bonus Discovery: SAFE -0 HP (No Combo or Accuracy Loss)', 'safe');
      this.els.qFeedback.textContent = `✨ Safe Discovery (0 HP / 0 Combo lost): "${q.displayAnswer}" — ${q.explanation}`;
      this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--ok';
    } else {
      this.combo = 0;
      this.missCount += 1;
      this.runMissedIds.add(q.id);
      let flowDrained = 0;
      let breakDecayed = 0;
      if (isNightmare) {
        // Boss / Hex FLOW siphon on miss (threatening OVERDRIVE at 100)
        const siphon = computeFlowSiphon({
          currentFlow: this.flow,
          isBoss: this.isBossStage,
          intent: this.currentIntent,
        });
        this.flow = siphon.nextFlow;
        flowDrained = siphon.drained;

        // Miss decays enemy BREAK gauge instead of freezing enemy HP at 1
        const brk = updateEnemyBreakGauge({
          currentBreak: this.enemyBreak,
          isCorrect: false,
        });
        breakDecayed = Math.abs(brk.delta);
        this.enemyBreak = brk.nextBreak;
        this.isEnemyBroken = brk.isBroken;
      }
      // Requeue ONLY this missed question (never reset prior clearedQuestionIds)
      this.retryCounts[q.id] = (Number(this.retryCounts[q.id]) || 0) + 1;
      if (!this.clearedQuestionIds.has(q.id) && !this.retryQueue.includes(q.id)) {
        this.retryQueue.push(q.id);
      }
      // Record wrong question for Boss priority
      if (!Array.isArray(this.saveData.wrongQuestions[chId])) {
        this.saveData.wrongQuestions[chId] = [];
      }
      if (!this.saveData.wrongQuestions[chId].includes(q.id)) {
        this.saveData.wrongQuestions[chId].push(q.id);
        this.persistSave();
      }

      const hasShield = Boolean(this.saveData.equipped.shield || this.saveData.equipped.armor);
      const isCharge = isNightmare && this.currentIntent?.id === 'charge';
      const parryChance = !hasShield
        ? 0
        : isNightmare
          ? Math.min(0.85, build.parryBaseChance + (isCharge && build.coreId === 'guardian' ? 0.3 : 0))
          : 0.25;
      const isParry = hasShield && Math.random() < parryChance;

      const phaseAtkBonus = this.isBossStage ? (this.bossPhase - 1) * 3 : 0;
      const enragedMult = computeEnragedMultiplier(this.currentAffix?.id, this.currentFloorNum, isNightmare);
      const intentMult = isNightmare ? this.currentIntent?.dmgMult || 1 : 1;
      const missMult = isNightmare ? build.missDamageMultiplier : 1;
      const rawDmg = Math.round(
        ((Number(this.enemyMeta.atk) || 12) + phaseAtkBonus) * enragedMult * intentMult * missMult
      );
      const incoming = computeIncomingEnemyDamage({
        rawDmg,
        isParry,
        isNightmare,
        currentWard: this.playerWard,
        currentHp: this.heroHp,
      });

      this.playerWard = incoming.nextWard;
      this.heroHp = incoming.nextHp;
      const takenDmg = incoming.hpDamage;
      this.enemyAnim = 'attack';
      this.enemyAnimTimer = 0.42;
      this.heroAnim = 'hurt';
      this.heroAnimTimer = 0.45;
      this.shakeTimer = isCharge ? 0.34 : 0.26;
      this.redFlashAlpha = takenDmg > 0 ? 0.42 : 0.14;
      this.sfx.playHurt(isParry || incoming.wardAbsorbed > 0);

      if (incoming.wardAbsorbed > 0 && takenDmg === 0) {
        this.spawnFloatingText(`🛡️ WARD -${incoming.wardAbsorbed}`, 96, 72, '#A78BFA', 15);
      } else if (incoming.wardAbsorbed > 0) {
        this.spawnFloatingText(`WARD -${incoming.wardAbsorbed} · -${takenDmg} HP`, 96, 72, '#C084FC', 14);
      } else {
        this.spawnFloatingText(
          isParry ? `PARRY -${takenDmg} HP` : `-${takenDmg} HP`,
          96,
          72,
          isParry ? '#38BDF8' : '#EF4444',
          16
        );
      }
      if (flowDrained > 0) {
        this.spawnFloatingText(`⚡ -${flowDrained} FLOW`, 96, 52, '#C084FC', 13);
      }

      // Guardian / Inquisitor RIPOSTE counter-strike on Charge telegraph (Nightmare only)
      let riposteDmg = 0;
      const remainingNow = Math.max(1, this.requiredLearnCount - this.clearedQuestionIds.size);
      if (isNightmare && isParry && isCharge && build.riposteRatio > 0 && this.enemyHp > remainingNow) {
        const ripostePaced = computePacedRiposteHit({
          currentHp: this.enemyHp,
          maxHp: this.enemyMaxHp,
          currentShield: this.enemyShield,
          rawRiposte: Math.max(8, Math.round(stats.atk * build.riposteRatio)),
          remainingQuestions: remainingNow,
          totalQuestions: this.requiredLearnCount,
        });
        if (ripostePaced.damage > 0) {
          riposteDmg = ripostePaced.damage;
          this.enemyHp = ripostePaced.nextHp;
          this.enemyShield = ripostePaced.nextShield;
          this.spawnFloatingText(`RIPOSTE -${riposteDmg}`, 248, 56, '#38BDF8', 16);
        }
      }

      if (isNightmare) {
        const wardNote = incoming.wardAbsorbed > 0 ? ` · 🛡️ WARD -${incoming.wardAbsorbed}` : '';
        const riposteNote = riposteDmg > 0 ? ` · RIPOSTE -${riposteDmg}` : '';
        const flowNote = flowDrained > 0 ? ` · ⚡ -${flowDrained} FLOW` : '';
        const breakNote = breakDecayed > 0 ? ` · BREAK -${breakDecayed}%` : '';
        this.setDamageReadout(
          `🛡️ ${this.currentIntent?.shortLabel || 'Enemy Hit'}: -${takenDmg} HP${isParry ? ' (PARRY)' : ''}${wardNote}${riposteNote}${flowNote}${breakNote}`,
          incoming.wardAbsorbed > 0 && takenDmg === 0 ? 'safe' : 'hurt'
        );
      } else {
        this.setDamageReadout(
          `🛡️ Miss! You -${takenDmg} HP (${this.heroHp}/${this.heroMaxHp} HP) · Re-queued for Retry`,
          'hurt'
        );
      }

      this.els.qFeedback.textContent = `${t('qd.wrongFeedback', { answer: q.displayAnswer })} — ${q.explanation}`;
      this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--err';
    }

    this.updateBattleHud();
    this.persistActiveModeResume();
    this.showPostAnswerControls(isCorrect);
  }

  clearAdvanceTimer() {
    if (this.advanceTimerId) {
      clearTimeout(this.advanceTimerId);
      this.advanceTimerId = null;
    }
  }

  syncAutoNextButton() {
    if (!this.els.autoNextToggle) return;
    const enabled = readAutoNextPref(this.difficultyMode);
    this.els.autoNextToggle.textContent = enabled ? 'Auto-Next: ON' : 'Auto-Next: OFF';
    this.els.autoNextToggle.setAttribute('aria-pressed', String(enabled));
    this.els.autoNextToggle.classList.toggle('qd-auto-next-btn--on', enabled);
  }

  toggleAutoNext() {
    const nextEnabled = !readAutoNextPref(this.difficultyMode);
    writeAutoNextPref(this.difficultyMode, nextEnabled);
    this.sfx.playClick();
    this.syncAutoNextButton();

    // Update any active post-answer wait without touching retryQueue or clearedQuestionIds
    if (this.battleActive && this.awaitingAdvance) {
      this.clearAdvanceTimer();
      const delayMs = getPostAnswerAdvanceDelayMs({
        isCorrect: this.lastAnswerWasCorrect,
        autoNext: nextEnabled,
      });
      if (delayMs !== null) {
        this.advanceTimerId = setTimeout(() => {
          this.advanceToNextQuestion();
        }, delayMs);
      }
    }
  }

  showPostAnswerControls(isCorrect) {
    this.clearAdvanceTimer();
    this.awaitingAdvance = true;
    this.lastAnswerWasCorrect = Boolean(isCorrect);

    const willEndStage =
      (this.enemyHp <= 0 && this.clearedQuestionIds.size >= this.requiredLearnCount) ||
      this.heroHp <= 0;

    if (this.els.nextQuestionBtn) {
      this.els.nextQuestionBtn.textContent = willEndStage
        ? this.heroHp <= 0
          ? 'Continue →'
          : 'Finish Stage →'
        : 'Next Question →';
      this.els.nextQuestionBtn.disabled = false;
    }
    this.syncAutoNextButton();
    if (this.els.postAnswerBar) {
      this.els.postAnswerBar.hidden = false;
    }

    const autoNextEnabled = readAutoNextPref(this.difficultyMode);
    const delayMs = getPostAnswerAdvanceDelayMs({
      isCorrect: this.lastAnswerWasCorrect,
      autoNext: autoNextEnabled,
    });
    if (delayMs !== null) {
      this.advanceTimerId = setTimeout(() => {
        this.advanceToNextQuestion();
      }, delayMs);
    }
  }

  advanceToNextQuestion() {
    if (!this.battleActive || !this.awaitingAdvance) return;
    this.awaitingAdvance = false;
    this.clearAdvanceTimer();
    if (this.els.postAnswerBar) {
      this.els.postAnswerBar.hidden = true;
    }

    if (this.enemyHp <= 0 && this.clearedQuestionIds.size >= this.requiredLearnCount) {
      this.handleStageVictory();
    } else if (this.heroHp <= 0) {
      this.handleStageDefeat();
    } else {
      const nextId = this.popNextQuestionId();
      if (!nextId) {
        this.enemyHp = 0;
        this.enemyShield = 0;
        this.handleStageVictory();
        return;
      }
      this.activeQuestionId = nextId;
      this.questionIdx += 1;
      this.answeringLocked = false;
      this.renderCurrentQuestion();
    }
  }

  useHint() {
    if (this.hintsLeft <= 0 || this.hintUsedOnCurrentQ || this.answeringLocked) return;
    const q = this.getActiveQuestion();
    if (!q) return;

    const stats = this.getTotalStats();
    this.hintsLeft -= 1;
    this.hintUsedOnCurrentQ = true;
    this.stageScore = Math.max(0, this.stageScore - stats.hintCost);
    this.sfx.playClick();

    // Record hinted question for Boss priority
    const chId = this.selectedChapterData?.id;
    if (chId) {
      if (!this.saveData.hintedQuestions || typeof this.saveData.hintedQuestions !== 'object') {
        this.saveData.hintedQuestions = {};
      }
      if (!Array.isArray(this.saveData.hintedQuestions[chId])) {
        this.saveData.hintedQuestions[chId] = [];
      }
      if (!this.saveData.hintedQuestions[chId].includes(q.id)) {
        this.saveData.hintedQuestions[chId].push(q.id);
        this.persistSave();
      }
    }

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
    this.els.qFeedback.textContent = `${t('qd.hintFeedback', { preview })} (${q.explanation})`;
    this.els.qFeedback.className = 'qd-q-feedback qd-q-feedback--info';
    this.updateBattleHud();
  }

  usePotion() {
    if (this.potionsLeft <= 0 || this.heroHp >= this.heroMaxHp || this.answeringLocked) return;
    this.potionsLeft -= 1;
    const healAmt = Math.round(this.heroMaxHp * 0.35);
    this.heroHp = Math.min(this.heroMaxHp, this.heroHp + healAmt);
    this.sfx.playHeal();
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
    const runId = this.currentRunId || generateRunId();
    if (this.completedRunIds.has(runId)) return;
    this.completedRunIds.add(runId);

    this.battleActive = false;
    this.stopBattleLoop();
    clearModeResumeBucket(this.playerProfile?.name, this.difficultyMode);

    const chId = this.selectedChapterData.id;
    const modeKey = this.difficultyMode === 'normal' ? 'normal' : 'nightmare';
    if (!Array.isArray(this.saveData.clearedStages[chId])) {
      this.saveData.clearedStages[chId] = [];
    }
    if (!this.saveData.modeClearedStages || typeof this.saveData.modeClearedStages !== 'object') {
      this.saveData.modeClearedStages = { normal: {}, nightmare: {} };
    }
    if (!this.saveData.modeClearedStages[modeKey]) {
      this.saveData.modeClearedStages[modeKey] = {};
    }
    if (!Array.isArray(this.saveData.modeClearedStages[modeKey][chId])) {
      this.saveData.modeClearedStages[modeKey][chId] = [];
    }

    const isFirstClear = !this.saveData.clearedStages[chId].includes(this.currentStageNum);
    if (isFirstClear) {
      this.saveData.clearedStages[chId].push(this.currentStageNum);
      this.saveData.clearedStages[chId].sort((a, b) => a - b);
    }
    if (!this.saveData.modeClearedStages[modeKey][chId].includes(this.currentStageNum)) {
      this.saveData.modeClearedStages[modeKey][chId].push(this.currentStageNum);
      this.saveData.modeClearedStages[modeKey][chId].sort((a, b) => a - b);
    }

    const rewardSummary = computeStageRewards({
      mode: this.difficultyMode,
      isBoss: this.isBossStage,
      baseStageScore: this.stageScore,
      bonusScore: this.bonusScore,
      missCount: this.missCount,
      fallbackCount: this.fallbackCount,
      currentPity: this.saveData.gachaPity || 0,
      currentShards: this.saveData.gachaShards || 0,
    });

    if (rewardSummary.isFlawless) {
      if (!this.saveData.flawlessStages || typeof this.saveData.flawlessStages !== 'object') {
        this.saveData.flawlessStages = { normal: {}, nightmare: {} };
      }
      if (!this.saveData.flawlessStages[modeKey]) {
        this.saveData.flawlessStages[modeKey] = {};
      }
      if (!Array.isArray(this.saveData.flawlessStages[modeKey][chId])) {
        this.saveData.flawlessStages[modeKey][chId] = [];
      }
      if (!this.saveData.flawlessStages[modeKey][chId].includes(this.currentStageNum)) {
        this.saveData.flawlessStages[modeKey][chId].push(this.currentStageNum);
        this.saveData.flawlessStages[modeKey][chId].sort((a, b) => a - b);
      }
    }

    const totalEarned = rewardSummary.totalEarned;
    const isNewRecord = totalEarned > this.saveData.bestScore;
    if (isNewRecord) {
      this.saveData.bestScore = totalEarned;
    }

    // Persist non-negative reward counters safely
    this.saveData.coins = Math.max(0, (Number(this.saveData.coins) || 0) + rewardSummary.coinsEarned);
    this.saveData.xp = Math.max(0, (Number(this.saveData.xp) || 0) + rewardSummary.xpEarned);
    this.saveData.gachaPity = rewardSummary.nextPity;
    this.saveData.gachaShards = rewardSummary.nextShards;
    if (this.isNightmareMode()) {
      this.saveData.nightmareClears = Math.max(0, Number(this.saveData.nightmareClears) || 0) + 1;
    }

    // Roll Gacha Chest (Silver for normal stage, Gold min-Rare for Boss; pity guarantees Epic+ inside existing 3-step flow)
    const chestType = this.isBossStage ? 'gold' : 'silver';
    const reward = this.rollGachaReward(chestType, {
      pityTriggered: rewardSummary.pityTriggered,
    });
    this.persistSave();

    // Sync to separate `dungeonLeaderboard/{playerKey}` ONLY on milestone (deduplicated by runId)
    if (isFirstClear || this.isBossStage || isNewRecord || this.isNightmareMode()) {
      await this.syncDungeonLeaderboardMilestone({ runId });
    }

    this.renderVictoryModal({ chestType, reward, totalEarned, rewardSummary });
  }

  handleStageDefeat() {
    this.battleActive = false;
    this.stopBattleLoop();
    clearModeResumeBucket(this.playerProfile?.name, this.difficultyMode);

    this.els.resultEmoji.textContent = '💀';
    this.els.resultTitle.textContent = t('qd.defeatTitle');
    if (this.els.flawlessBadge) this.els.flawlessBadge.hidden = true;
    this.els.resultSubtitle.textContent = t('qd.defeatSub', { enemy: this.enemyMeta.name });
    this.els.chestBox.hidden = true;
    this.renderPostRunMissSummary();
    this.els.bossRecap.hidden = true;
    this.els.resultPrimaryBtn.textContent = t('qd.retryStage');
    this.els.resultPrimaryBtn.onclick = () => {
      this.els.resultModal.hidden = true;
      this.startStageBattle(this.currentStageNum, { forceRestart: true });
    };
    this.els.resultModal.hidden = false;
  }

  renderPostRunMissSummary() {
    if (!this.els.missRecap) return;
    const reviewIds = Array.from(new Set([...this.runMissedIds, ...this.runFallbackIds]));
    const items = reviewIds
      .map((id) => this.questionMap.get(id))
      .filter(Boolean);

    if (items.length === 0) {
      this.els.missRecap.hidden = true;
      this.els.missRecap.innerHTML = '';
      return;
    }

    const chId = this.selectedChapterData?.id || '';
    const chTitle = this.selectedChapterMeta?.title || this.selectedChapterData?.title || 'Library';

    this.els.missRecap.hidden = false;
    this.els.missRecap.innerHTML = `
      <div class="qd-miss-recap__head">
        <span class="qd-miss-recap__title">📝 Words to Review (${items.length})</span>
        <button type="button" id="qd-miss-jump-library-btn" class="btn btn--surface btn--sm qd-miss-recap__jump">
          📖 Review in Library
        </button>
      </div>
      <ul class="qd-miss-recap__list">
        ${items
          .map((q) => {
            const isMissed = this.runMissedIds.has(q.id);
            const isFb = this.runFallbackIds.has(q.id);
            const tag = isMissed
              ? '<span class="qd-miss-recap__tag qd-miss-recap__tag--miss">❌ Missed</span>'
              : isFb
                ? '<span class="qd-miss-recap__tag qd-miss-recap__tag--fallback">⚠️ 4-Choice</span>'
                : '';
            return `<li class="qd-miss-recap__item"><span><strong>${this.escapeHtml(q.prompt)}</strong> → ${this.escapeHtml(q.displayAnswer)}</span>${tag}</li>`;
          })
          .join('')}
      </ul>
    `;

    const jumpBtn = this.els.missRecap.querySelector('#qd-miss-jump-library-btn');
    if (jumpBtn) {
      jumpBtn.title = `Open ${chTitle} in Lexicon Book`;
      jumpBtn.addEventListener('click', () => {
        this.clearChestTimers();
        this.els.resultModal.hidden = true;
        this.openLexiconModal({ targetChapterId: chId });
      });
    }
  }

  rollGachaReward(chestType, { pityTriggered = false } = {}) {
    const roll = Math.random();
    let rarity = 'common';
    if (chestType === 'gold') {
      // Gold Chest (Boss): Common 0%, Rare 72%, Epic 23%, Relic/Legendary 5%
      if (roll < 0.05) rarity = 'relic';
      else if (roll < 0.28 || pityTriggered) rarity = 'epic';
      else rarity = 'rare';
    } else {
      // Silver Chest (Normal Stage): Common 82%, Rare 15%, Epic 2.5%, Relic/Legendary 0.5%
      if (roll < 0.005) rarity = 'relic';
      else if (roll < 0.03 || pityTriggered) rarity = 'epic';
      else if (roll < 0.18) rarity = 'rare';
      else rarity = 'common';
    }

    let pool =
      rarity === 'relic'
        ? this.itemsCatalog.filter((item) => item.rarity === 'relic' || item.rarity === 'legendary')
        : this.itemsCatalog.filter((item) => item.rarity === rarity);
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

    return { item, upgraded, newLevel, autoEquipped, pityTriggered };
  }

  renderVictoryModal({ chestType, reward, totalEarned, rewardSummary = null }) {
    this.clearChestTimers();

    this.els.resultEmoji.textContent = this.isBossStage ? '👑' : '🎉';
    this.els.resultTitle.textContent = this.isBossStage
      ? t('qd.bossVictoryTitle', { name: this.enemyMeta.name })
      : t('qd.stageVictoryTitle', { n: this.currentStageNum });

    if (this.els.flawlessBadge) {
      if (rewardSummary?.isFlawless) {
        this.els.flawlessBadge.textContent = `✨ FLAWLESS CLEAR · +${rewardSummary.flawlessBonusPts} pts (+20%)`;
        this.els.flawlessBadge.hidden = false;
      } else {
        this.els.flawlessBadge.hidden = true;
      }
    }

    const baseSub = t('qd.victorySub', {
      done: this.learnedQuestionIds.size,
      total: this.requiredLearnCount,
      earned: totalEarned,
      best: this.saveData.bestScore,
    });
    if (rewardSummary) {
      const modeTag = rewardSummary.mode === 'nightmare' ? '🔥 Nightmare (+20%)' : '🌿 Normal';
      const accuracyPart = rewardSummary.isFlawless
        ? ` · ✨ FLAWLESS (+${rewardSummary.flawlessBonusPts})`
        : rewardSummary.accuracyPenalty > 0
          ? ` · ⚠️ -${rewardSummary.accuracyPenalty} accuracy (${rewardSummary.missCount} miss${rewardSummary.missCount === 1 ? '' : 'es'}${rewardSummary.fallbackCount > 0 ? `, ${rewardSummary.fallbackCount} fallback` : ''})`
          : '';
      const bonusPart =
        rewardSummary.cappedBonusPts > 0 ? ` · ✨ +${rewardSummary.cappedBonusPts} Bonus` : '';
      const pityPart = rewardSummary.pityTriggered
        ? ` · 🌟 Pity Epic+!`
        : ` · 🎯 Pity ${rewardSummary.nextPity}/${GACHA_PITY_THRESHOLD}`;
      this.els.resultSubtitle.textContent = `${modeTag}${accuracyPart} · +${rewardSummary.coinsEarned} 🪙 · +${rewardSummary.xpEarned} XP · +${rewardSummary.shardsGain} 💎${pityPart}${bonusPart} · ${baseSub}`;
    } else {
      this.els.resultSubtitle.textContent = baseSub;
    }

    // 3-Step Animated Gacha Chest Reveal
    this.startChestRevealSequence(chestType, reward);

    // Post-run Miss / Fallback Review Summary (with direct Library chapter jump)
    this.renderPostRunMissSummary();

    // Boss Vocabulary Recap Table
    if (this.isBossStage && this.encounteredQuestions.length > 0) {
      this.els.bossRecap.hidden = false;
      this.els.bossRecap.innerHTML = `
        <div class="qd-recap-title">${t('qd.bossRecapTitle', { n: this.encounteredQuestions.length })}</div>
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
        this.currentStageNum === 5 ? t('qd.challengeBossBtn') : t('qd.nextStageBtn', { n: this.currentStageNum + 1 });
      this.els.resultPrimaryBtn.onclick = () => {
        this.clearChestTimers();
        this.els.resultModal.hidden = true;
        this.startStageBattle(this.currentStageNum + 1);
      };
    } else if (progressCounts.completedAll) {
      this.els.resultSubtitle.textContent = t('qd.victoryMaxSub', { earned: totalEarned, best: this.saveData.bestScore });
      this.els.resultPrimaryBtn.textContent = t('qd.viewDungeonLbBtn');
      this.els.resultPrimaryBtn.onclick = () => {
        this.clearChestTimers();
        this.els.resultModal.hidden = true;
        this.showSubView('chapters');
        this.renderDungeonLeaderboard(this.els.dungeonLbList, this.els.dungeonLbSummary);
        this.els.dungeonLbModal.hidden = false;
      };
    } else {
      this.els.resultPrimaryBtn.textContent = t('qd.viewGearBtn');
      this.els.resultPrimaryBtn.onclick = () => {
        this.clearChestTimers();
        this.els.resultModal.hidden = true;
        this.renderStagesList();
        this.showSubView('stages');
        this.openGearModal();
      };
    }

    this.els.resultModal.hidden = false;
  }

  startChestRevealSequence(chestType, reward) {
    const rMeta = RARITY_META[reward.item.rarity] || RARITY_META.common;
    const isGold = chestType === 'gold';
    const chestLabel = isGold ? t('qd.goldChest') : t('qd.silverChest');
    const chestIcon = isGold ? '🎁' : '🧰';

    this.els.chestBox.hidden = false;
    this.els.chestBox.style.setProperty('--rarity-color', rMeta.color);
    this.els.chestBox.style.setProperty('--rarity-bg', rMeta.bg);

    // STEP 1: Chest drops in & shakes gently (click to open or auto-open after 1.2s)
    this.els.chestBox.className = 'qd-chest-box qd-chest-box--step1';
    this.els.chestBox.innerHTML = `
      <div class="qd-chest-stage">
        <div class="qd-chest-header"><span>${chestLabel}</span></div>
        <button type="button" class="qd-chest-trigger" id="qd-chest-open-trigger" aria-label="Tap to open chest">
          <span class="qd-chest-icon qd-chest-icon--shake">${chestIcon}</span>
          <span class="qd-chest-cta">${t('qd.chestTapToOpen')}</span>
        </button>
      </div>
    `;
    this.sfx.playChestShake();

    let triggered = false;
    const goStep2 = () => {
      if (triggered) return;
      triggered = true;
      this.clearChestTimers();

      // STEP 2: Charge-up glow in upcoming rarity color
      this.els.chestBox.className = 'qd-chest-box qd-chest-box--step2';
      this.els.chestBox.innerHTML = `
        <div class="qd-chest-stage">
          <div class="qd-chest-header">
            <span>${chestLabel}</span>
            <span class="qd-rarity-tag" style="background:${rMeta.color};color:#fff;">${t('qd.chestOpening')}</span>
          </div>
          <div class="qd-chest-charge-wrap">
            <div class="qd-chest-aura"></div>
            <span class="qd-chest-icon qd-chest-icon--charge">${chestIcon}</span>
          </div>
          <div class="qd-chest-cta">${t('qd.chestGlow', { rarity: rMeta.label })}</div>
        </div>
      `;
      this.sfx.playChestCharge(reward.item.rarity);

      // STEP 3: Burst open with light rays + sparkles + item stat card + Mặc ngay button
      const tReveal = setTimeout(() => {
        this.renderChestRevealStep3(chestType, reward);
      }, 650);
      this.chestTimers.push(tReveal);
    };

    const triggerBtn = this.els.chestBox.querySelector('#qd-chest-open-trigger');
    if (triggerBtn) {
      triggerBtn.addEventListener('click', goStep2);
    }

    const tAuto = setTimeout(goStep2, 1200);
    this.chestTimers.push(tAuto);
  }

  renderChestRevealStep3(chestType, reward) {
    const rMeta = RARITY_META[reward.item.rarity] || RARITY_META.common;
    const resolved = this.getResolvedItem(reward.item.id);
    const isGold = chestType === 'gold';
    const isEquipped = this.saveData.equipped[reward.item.slot] === reward.item.id;

    const statLine = [
      resolved.atk > 0 ? `+${resolved.atk} ATK` : '',
      resolved.hp > 0 ? `+${resolved.hp} HP` : '',
      resolved.crit > 0 ? `+${resolved.crit}% CRIT` : '',
      resolved.hintDiscount > 0 ? `-${resolved.hintDiscount} hint pts` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    this.els.chestBox.className = 'qd-chest-box qd-chest-box--step3';
    this.els.chestBox.innerHTML = `
      <div class="qd-chest-rays" aria-hidden="true"></div>
      <div class="qd-chest-sparkles" aria-hidden="true">✨ ⭐ ✨</div>
      <div class="qd-chest-header">
        <span>${isGold ? t('qd.goldChest') : t('qd.silverChest')}</span>
        <span class="qd-rarity-tag" style="background:${rMeta.color};color:#fff;">${rMeta.label}</span>
      </div>
      <div class="qd-chest-sprite-wrap" style="border-color:${rMeta.color};background:${rMeta.bg};">
        ${this.renderItemIconHtml(resolved || reward.item, { size: 40, className: 'qd-item-sprite qd-item-sprite--chest' })}
      </div>
      <div class="qd-chest-item-name" style="color:${rMeta.color};">${this.escapeHtml(reward.item.name)} (Lv.${reward.newLevel})</div>
      <div class="qd-chest-item-stats">${SLOT_LABELS[reward.item.slot]} · ${statLine}</div>
      <div class="qd-chest-item-note">
        ${
          reward.upgraded
            ? t('qd.chestDupNote')
            : reward.autoEquipped
              ? t('qd.chestAutoEquipNote')
              : t('qd.chestStoredNote')
        }
      </div>
      <div class="qd-chest-equip-row">
        <button type="button" id="qd-chest-equip-btn" class="btn ${isEquipped ? 'btn--surface' : 'btn--primary'} btn--sm" ${
      isEquipped ? 'disabled' : ''
    }>
          ${isEquipped ? t('qd.equippedDone') : t('qd.equipNow')}
        </button>
      </div>
      <div class="qd-chest-rates-mini">
        ${
          isGold
            ? t('qd.goldRatesMini')
            : t('qd.silverRatesMini')
        }
      </div>
    `;
    this.sfx.playChestReveal(reward.item.rarity);

    const equipBtn = this.els.chestBox.querySelector('#qd-chest-equip-btn');
    if (equipBtn && !isEquipped) {
      equipBtn.addEventListener('click', () => {
        this.saveData.equipped[reward.item.slot] = reward.item.id;
        this.persistSave();
        this.sfx.playClick();
        if (this.onEquipmentChange) {
          this.onEquipmentChange(this.getCompactEquippedPayload());
        }
        this.syncDungeonLeaderboardMilestone({ preferLocalEquipped: true });
        equipBtn.textContent = t('qd.equippedDone');
        equipBtn.disabled = true;
        equipBtn.className = 'btn btn--surface btn--sm';
      });
    }
  }

  // ==========================================================================
  // EQUIPMENT & INVENTORY MODAL
  // ==========================================================================

  getItemIcon(item) {
    return resolveItemVisual(item).fallbackIcon;
  }

  renderItemIconHtml(item, { size = 26, className = 'qd-item-sprite' } = {}) {
    const visual = resolveItemVisual(item);
    if (!visual.spriteUrl) {
      return `<span class="qd-item-sprite-fallback" aria-hidden="true">${visual.fallbackIcon}</span>`;
    }
    const safeUrl = this.escapeHtml(visual.spriteUrl);
    const safeAlt = this.escapeHtml(visual.alt);
    return `<img class="${className}" src="${safeUrl}" alt="${safeAlt}" width="${size}" height="${size}" loading="lazy" decoding="async" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.hidden=false;"><span class="qd-item-sprite-fallback" hidden aria-hidden="true">${visual.fallbackIcon}</span>`;
  }

  formatStatDeltas(candidate, currentEquipped) {
    const base = currentEquipped || { atk: 0, hp: 0, crit: 0, hintDiscount: 0 };
    const diffs = [
      { key: 'atk', label: 'ATK', delta: (candidate.atk || 0) - (base.atk || 0) },
      { key: 'hp', label: 'HP', delta: (candidate.hp || 0) - (base.hp || 0) },
      { key: 'crit', label: '% CRIT', delta: (candidate.crit || 0) - (base.crit || 0) },
      { key: 'hintDiscount', label: 'hint pts', delta: (candidate.hintDiscount || 0) - (base.hintDiscount || 0), invertPrefix: true },
    ].filter((d) => d.delta !== 0);

    return diffs
      .map((d) => {
        const isPositive = d.delta > 0;
        const sign = d.delta > 0 ? '+' : '';
        const text = d.invertPrefix
          ? t(isPositive ? 'qd.deltaHintMore' : 'qd.deltaHintLess', { n: Math.abs(d.delta) })
          : `${sign}${d.delta} ${d.label}`;
        return `<span class="qd-delta ${isPositive ? 'qd-delta--pos' : 'qd-delta--neg'}">${text}</span>`;
      })
      .join('');
  }

  loadPreset(presetId) {
    const presets = readLocalPresets(this.playerProfile?.name);
    const chosen = presets.find((p) => p.id === Number(presetId)) || presets[0];
    if (!chosen) return;

    this.activePresetId = chosen.id;
    const slotMap = {
      weapon: chosen.weapon || null,
      shield: chosen.shield || chosen.armor || null,
      charm: chosen.charm || null,
    };

    for (const [slot, itemId] of Object.entries(slotMap)) {
      if (itemId) {
        // Guarantee safe resolution (even if missing from items-data.json) and add to local inventory if absent
        this.getResolvedItem(itemId, slot);
        if (!this.saveData.inventory[itemId]) {
          this.saveData.inventory[itemId] = { level: 1, count: 1 };
        }
      }
      this.saveData.equipped[slot] = itemId;
    }

    // Persist locally & update avatar visual ONLY — never overwrite or mutate dungeonLeaderboard during preset switching!
    this.persistSave();
    this.sfx.playClick();
    this.renderGearModal();
    this.renderHeroStatsBar();
    if (this.onEquipmentChange) {
      this.onEquipmentChange(this.getCompactEquippedPayload());
    }
  }

  saveCurrentToPreset(presetId) {
    const presets = readLocalPresets(this.playerProfile?.name);
    const idx = presets.findIndex((p) => p.id === Number(presetId));
    const targetIdx = idx >= 0 ? idx : 0;
    const eq = this.saveData.equipped || {};
    const build = this.getActiveBuild();

    presets[targetIdx] = {
      ...presets[targetIdx],
      name: `Preset ${presets[targetIdx].id} · ${build.coreName}`,
      weapon: eq.weapon || null,
      shield: eq.shield || eq.armor || null,
      armor: eq.shield || eq.armor || null,
      charm: eq.charm || null,
    };

    writeLocalPresets(this.playerProfile?.name, presets);
    this.sfx.playClick();
    this.renderGearModal();
  }

  openGearModal(initialSlot = null) {
    if (initialSlot && ['weapon', 'shield', 'charm', 'all'].includes(initialSlot)) {
      this.selectedSlot = initialSlot;
      if (initialSlot !== 'all') this.lastConcreteSlot = initialSlot;
    } else if (!['weapon', 'shield', 'charm', 'all'].includes(this.selectedSlot)) {
      this.selectedSlot = 'weapon';
      this.lastConcreteSlot = 'weapon';
    }
    this.renderGearModal();
    this.els.gearModal.hidden = false;
  }

  renderGearModal() {
    const eq = this.getResolvedEquipped();
    const stats = this.getTotalStats();
    const rarityOrder = { relic: 5, legendary: 4, epic: 3, rare: 2, common: 1 };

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

    const isNightmare = this.isNightmareMode();
    const build = stats.build;
    if (this.els.buildBanner) {
      this.els.buildBanner.hidden = !isNightmare;
      if (isNightmare && build) {
        const lexNote =
          build.lexiconCritBonus > 0 || build.lexiconAtkBonus > 0
            ? ` · 📖 +${build.lexiconCritBonus}% CRIT / +${build.lexiconAtkBonus} ATK`
            : '';
        this.els.buildBanner.innerHTML = `
          <div class="qd-build-banner__title" style="color:${build.coreColor};">
            ${this.escapeHtml(build.displayTitle)}
          </div>
          <div class="qd-build-banner__sub">${this.escapeHtml(build.coreRole)}${lexNote}</div>
        `;
      }
    }

    if (this.els.presetsWrap) {
      this.els.presetsWrap.hidden = !isNightmare;
    }

    if (isNightmare && this.els.presetsBar) {
      const presets = readLocalPresets(this.playerProfile?.name);
      this.els.presetsBar.innerHTML = '';
      for (const preset of presets) {
        const isCurrent = this.activePresetId === preset.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `qd-preset-btn${isCurrent ? ' qd-preset-btn--active' : ''}`;
        btn.dataset.presetId = String(preset.id);

        const pWeapon = this.getResolvedItem(preset.weapon, 'weapon');
        const pArmor = this.getResolvedItem(preset.shield || preset.armor, 'shield');
        const pCharm = this.getResolvedItem(preset.charm, 'charm');
        const slotIconsHtml = [pWeapon, pArmor, pCharm]
          .map(
            (it) =>
              `<span class="qd-preset-slot-icon" aria-hidden="true">${
                it ? this.renderItemIconHtml(it, { size: 16, className: 'qd-item-sprite qd-item-sprite--mini' }) : '·'
              }</span>`
          )
          .join('');

        btn.innerHTML = `
          <span class="qd-preset-btn__name">${this.escapeHtml(preset.name)}</span>
          <span class="qd-preset-btn__icons">${slotIconsHtml}</span>
        `;
        btn.addEventListener('click', () => this.loadPreset(preset.id));
        this.els.presetsBar.appendChild(btn);
      }
    }

    this.els.gearStatsSummary.innerHTML = `
      <div class="qd-gear-stat"><span>⚔️ ATK</span><strong>${stats.atk}</strong></div>
      <div class="qd-gear-stat"><span>❤️ HP</span><strong>${stats.maxHp}</strong></div>
      <div class="qd-gear-stat"><span>💥 CRIT</span><strong>${stats.crit}%</strong></div>
      <div class="qd-gear-stat"><span>⚡ Power</span><strong>${stats.powerScore}</strong></div>
      <div class="qd-gear-stat qd-gear-stat--wide"><span>💡 ${t('qd.statHintCost')}</span><strong>${stats.hintCost} pts</strong></div>
    `;

    // Show/hide Tháo button for currently selected concrete slot
    if (this.els.gearUnequipBtn) {
      const activeConcrete = ['weapon', 'shield', 'charm'].includes(this.selectedSlot)
        ? this.selectedSlot
        : null;
      const equippedInSelected = activeConcrete ? eq[activeConcrete] : null;
      if (equippedInSelected) {
        this.els.gearUnequipBtn.hidden = false;
        this.els.gearUnequipBtn.textContent = t('qd.unequipBtn', { name: equippedInSelected.name });
      } else {
        this.els.gearUnequipBtn.hidden = true;
      }
    }

    // Collect all owned resolved items once
    const ownedItems = Object.keys(this.saveData.inventory || {})
      .map((id) => this.getResolvedItem(id))
      .filter(Boolean);

    // 3 Big Interactive Master Slot Cards (preserve horizontal scrollLeft on mobile!)
    const prevSlotsScrollLeft = this.els.gearSlots.scrollLeft;
    this.els.gearSlots.innerHTML = '';
    for (const slot of ['weapon', 'shield', 'charm']) {
      const item = eq[slot];
      const rMeta = item ? RARITY_META[item.rarity] || RARITY_META.common : null;
      const isSelected = this.selectedSlot === slot;
      const slotCount = ownedItems.filter((it) => it.slot === slot).length;

      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.role = 'tab';
      slotBtn.setAttribute('aria-selected', String(isSelected));
      slotBtn.dataset.slot = slot;
      slotBtn.className = `qd-slot-card${isSelected ? ' qd-slot-card--active' : ''}`;
      if (rMeta) {
        slotBtn.style.setProperty('--slot-rarity-color', rMeta.color);
        slotBtn.style.setProperty('--slot-rarity-bg', rMeta.bg);
      }

      slotBtn.innerHTML = `
        <div class="qd-slot-card__top">
          <span class="qd-slot-card__label">${SLOT_LABELS[slot]}</span>
          <span class="qd-slot-card__count">${slotCount}</span>
        </div>
        <div class="qd-slot-card__body">
          <span class="qd-slot-card__icon" aria-hidden="true">${
            item ? this.renderItemIconHtml(item, { size: 24, className: 'qd-item-sprite qd-item-sprite--slot' }) : '＋'
          }</span>
          <div class="qd-slot-card__meta">
            <div class="qd-slot-card__name">${
              item ? this.escapeHtml(item.name) : t('qd.emptySlot')
            }</div>
            <div class="qd-slot-card__sub">${
              item ? `+${item.level} · ${rMeta.label}` : t('qd.tapToPick')
            }</div>
          </div>
        </div>
      `;

      slotBtn.addEventListener('click', () => {
        this.sfx.playClick();
        this.selectedSlot = slot;
        this.lastConcreteSlot = slot;
        this.renderGearModal();
      });

      this.els.gearSlots.appendChild(slotBtn);
    }
    this.els.gearSlots.scrollLeft = prevSlotsScrollLeft;

    // Update Detail Header & Tất cả chip
    const isAllMode = this.selectedSlot === 'all';
    const filteredItems = (
      isAllMode ? ownedItems : ownedItems.filter((it) => it.slot === this.selectedSlot)
    ).sort((a, b) => {
      const aEq = this.saveData.equipped[a.slot] === a.id ? 1 : 0;
      const bEq = this.saveData.equipped[b.slot] === b.id ? 1 : 0;
      if (bEq !== aEq) return bEq - aEq;
      const rDiff = (rarityOrder[b.rarity] || 0) - (rarityOrder[a.rarity] || 0);
      if (rDiff !== 0) return rDiff;
      return (b.level || 1) - (a.level || 1);
    });

    if (this.els.gearFilterTitle) {
      this.els.gearFilterTitle.textContent = isAllMode
        ? t('qd.allGearTitle', { n: filteredItems.length })
        : `${SLOT_LABELS[this.selectedSlot] || 'Gear'} (${filteredItems.length})`;
    }
    if (this.els.gearAllChip) {
      this.els.gearAllChip.classList.toggle('qd-filter-chip--active', isAllMode);
      this.els.gearAllChip.setAttribute('aria-pressed', String(isAllMode));
    }

    // Render Filtered Inventory List
    this.els.gearBag.innerHTML = '';
    if (filteredItems.length === 0) {
      const slotName = isAllMode ? 'gear' : (SLOT_LABELS[this.selectedSlot] || 'gear');
      this.els.gearBag.innerHTML = `
        <div class="qd-bag-empty">
          <div class="qd-bag-empty__icon" aria-hidden="true">🧰</div>
          <div class="qd-bag-empty__title">${t('qd.emptyBagTitle', { slot: this.escapeHtml(slotName) })}</div>
          <div class="qd-bag-empty__desc">${t('qd.emptyBagDesc')}</div>
        </div>
      `;
      return;
    }

    for (const resolved of filteredItems) {
      const rMeta = RARITY_META[resolved.rarity] || RARITY_META.common;
      const currentInSlot = eq[resolved.slot];
      const isEquipped = this.saveData.equipped[resolved.slot] === resolved.id;

      const statParts = [
        resolved.atk > 0 ? `+${resolved.atk} ATK` : '',
        resolved.hp > 0 ? `+${resolved.hp} HP` : '',
        resolved.crit > 0 ? `+${resolved.crit}% CRIT` : '',
        resolved.hintDiscount > 0 ? `-${resolved.hintDiscount} hint pts` : '',
      ].filter(Boolean);

      const archMeta = ARCHETYPE_META[resolved.archetype];
      const tagPillHtml =
        isNightmare && archMeta
          ? `<span class="qd-tag-pill" style="color:${archMeta.color};border-color:${archMeta.color}33;">${archMeta.icon} ${this.escapeHtml(archMeta.name)}</span>`
          : '';
      const vocabPillHtml =
        isNightmare && resolved.vocabTag
          ? `<span class="qd-tag-pill qd-tag-pill--vocab">${this.escapeHtml(resolved.vocabTag)}</span>`
          : '';

      const deltaHtml = isEquipped ? '' : this.formatStatDeltas(resolved, currentInSlot);

      const row = document.createElement('div');
      row.className = `qd-bag-row${isEquipped ? ' qd-bag-row--equipped' : ''}`;
      row.style.setProperty('--item-rarity-color', rMeta.color);
      row.style.setProperty('--item-rarity-bg', rMeta.bg);

      row.innerHTML = `
        <div class="qd-bag-row__icon" aria-hidden="true">${this.renderItemIconHtml(resolved, { size: 32, className: 'qd-item-sprite qd-item-sprite--bag' })}</div>
        <div class="qd-bag-row__info">
          <div class="qd-bag-row__title">
            <span>${this.escapeHtml(resolved.name)}</span>
            <span class="qd-level-pill">+${resolved.level}</span>
            <span class="qd-rarity-tag" style="background:${rMeta.color};color:#fff;">${rMeta.label}</span>
            ${tagPillHtml}${vocabPillHtml}
            ${isEquipped ? `<span class="qd-equipped-pill">${t('qd.tagEquipped')}</span>` : ''}
          </div>
          <div class="qd-bag-row__stats">${statParts.join(' · ')}</div>
          ${deltaHtml ? `<div class="qd-bag-row__deltas">${deltaHtml}</div>` : ''}
        </div>
        <button
          type="button"
          class="btn ${isEquipped ? 'btn--surface' : 'btn--primary'} qd-equip-action-btn"
          ${isEquipped ? 'disabled' : ''}
        >
          ${isEquipped ? t('qd.btnInUse') : t('qd.btnEquip')}
        </button>
      `;

      const actionBtn = row.querySelector('.qd-equip-action-btn');
      if (actionBtn && !isEquipped) {
        actionBtn.addEventListener('click', async () => {
          this.saveData.equipped[resolved.slot] = resolved.id;
          this.persistSave();
          this.sfx.playClick();
          this.renderGearModal();
          this.renderHeroStatsBar();
          if (this.onEquipmentChange) {
            this.onEquipmentChange(this.getCompactEquippedPayload());
          }
          // Firebase quota optimization: write equipped & powerScore ONLY when equipping
          await this.syncDungeonLeaderboardMilestone({ preferLocalEquipped: true });
        });
      }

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
    this.clearAdvanceTimer();
    this.awaitingAdvance = false;
    if (this.els?.postAnswerBar) {
      this.els.postAnswerBar.hidden = true;
    }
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

    const spriteKind = this.isBossStage
      ? 'boss_dragon'
      : this.currentAffix?.id === 'ironclad'
        ? 'golem_ironclad'
        : 'goblin_normal';
    const enemySprite = getArenaEnemySprite(spriteKind);
    if (enemySprite) {
      const spriteSize = this.isBossStage ? 64 : 50;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(enemySprite, ex - spriteSize / 2, ey - spriteSize / 2, spriteSize, spriteSize);
    } else {
      ctx.font = `${this.isBossStage ? 44 : 36}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.enemyMeta.icon || '👾', ex, ey);
    }
    ctx.restore();

    // HP Bars (Hero left, Enemy right) + optional Nightmare WARD & Boss Phase Shield bars
    this.drawBattleHpBar(ctx, 14, 12, 148, this.playerProfile.name, this.heroHp, this.heroMaxHp, '#22C55E');
    if (this.isNightmareMode() && this.playerWardMax > 0 && this.playerWard > 0) {
      const wRatio = Math.max(0, Math.min(1, this.playerWard / Math.max(1, this.playerWardMax)));
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(14, 38, 148, 6);
      ctx.fillStyle = '#A78BFA';
      ctx.fillRect(15, 39, 146 * wRatio, 4);
      ctx.fillStyle = '#EDE9FE';
      ctx.font = '700 8.5px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`🛡️ WARD ${this.playerWard}`, 14, 52);
      ctx.restore();
    }
    this.drawBattleHpBar(ctx, 198, 12, 148, this.enemyMeta.name, this.enemyHp, this.enemyMaxHp, '#EF4444');
    if (this.isNightmareMode() && this.enemyShieldMax > 0 && this.enemyShield > 0) {
      const sRatio = Math.max(0, Math.min(1, this.enemyShield / Math.max(1, this.enemyShieldMax)));
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(198, 38, 148, 6);
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(199, 39, 146 * sRatio, 4);
      ctx.fillStyle = '#E0F2FE';
      ctx.font = '700 8.5px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`🛡️ ${this.enemyShield}`, 346, 52);
      ctx.restore();
    }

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

  // ==========================================================================
  // CATEGORIZED LEXICON BOOK (VOCABULARY BY TOPIC + DEDICATED IDIOMS SECTION)
  // ==========================================================================

  async openLexiconModal({ targetChapterId = null } = {}) {
    if (!this.els.lexiconModal) return;
    this.sfx.playClick();
    // Reset stale search state on open and default to Vocabulary when Idioms is empty
    this.lexiconSearch = '';
    if (this.els.lexiconSearch) this.els.lexiconSearch.value = '';
    const cleanTargetChapter = String(targetChapterId || '').trim();
    if (cleanTargetChapter) {
      this.lexiconTab = 'vocab';
      this.lexiconMastery = 'all';
      const collapsed = readLexiconCollapsedChapters().filter((id) => id !== cleanTargetChapter);
      writeLexiconCollapsedChapters(collapsed);
    } else {
      const book = readLexiconBook(this.playerProfile?.name);
      const entries = Object.values(book.entries || {}).filter((e) => e && typeof e === 'object');
      const hasVocab = entries.some((e) => e.category !== 'idiom');
      const hasIdioms = entries.some((e) => e.category === 'idiom');
      if ((this.lexiconTab === 'idiom' || this.lexiconTab === 'idioms') && !hasIdioms && hasVocab) {
        this.lexiconTab = 'vocab';
      }
    }
    this.els.lexiconModal.hidden = false;
    this.renderLexiconModal();
    if (!Array.isArray(this.chaptersIndex) || this.chaptersIndex.length === 0) {
      await this.loadChaptersIndex();
    }
    // Lazily backfill any already-cleared floors so returning players see unlocked entries immediately
    await this.backfillClearedChaptersToLexicon();
    if (!this.els.lexiconModal.hidden) {
      this.renderLexiconModal();
      if (cleanTargetChapter && this.els.lexiconBody) {
        const targetSec = this.els.lexiconBody.querySelector(
          `[data-chapter-id="${cleanTargetChapter}"]`
        );
        if (targetSec && typeof targetSec.scrollIntoView === 'function') {
          targetSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    }
  }

  async backfillClearedChaptersToLexicon() {
    const nickname = this.playerProfile?.name;
    if (!nickname || !Array.isArray(this.chaptersIndex) || this.chaptersIndex.length === 0) return;

    const clearedMap = this.saveData?.clearedStages || {};
    for (let idx = 0; idx < this.chaptersIndex.length; idx++) {
      const chMeta = this.chaptersIndex[idx];
      const clearedArr = Array.isArray(clearedMap[chMeta.id]) ? clearedMap[chMeta.id] : [];
      if (clearedArr.length === 0) continue;

      const cacheSig = `${nicknameToKey(nickname)}::${chMeta.id}::${clearedArr.length}`;
      if (this.lexiconBackfilledChapters.has(cacheSig)) continue;

      try {
        const chData = await this.loadChapterData(chMeta);
        backfillLexiconFromClearedChapter(nickname, {
          chapterData: chData,
          chapterMeta: chMeta,
          floorNum: idx + 1,
          clearedStageNums: clearedArr,
        });
        this.lexiconBackfilledChapters.add(cacheSig);
      } catch {
        // Ignore individual lazy-load failures cleanly
      }
    }
  }

  renderLexiconModal() {
    if (!this.els.lexiconBody) return;
    const book = readLexiconBook(this.playerProfile?.name);
    const rawValues = Object.values(book.entries || {});
    const allEntries = [];
    for (const entry of rawValues) {
      if (!entry || typeof entry !== 'object' || !String(entry.english || '').trim()) {
        console.warn('[LexiconBook] Skipped malformed lexicon entry during render:', entry);
        continue;
      }
      allEntries.push(entry);
    }

    const vocabAll = allEntries.filter((e) => e.category !== 'idiom');
    const idiomsAll = allEntries.filter((e) => e.category === 'idiom');
    const masteredTotal = allEntries.filter((e) => computeMasteryLevel(e) === 'mastered').length;

    // 1. Summary stats strip
    if (this.els.lexiconStats) {
      this.els.lexiconStats.innerHTML = `
        <span class="qd-stat-pill">📖 ${allEntries.length} ${t('qd.lexStatUnlocked')}</span>
        <span class="qd-stat-pill">📚 ${vocabAll.length} ${t('qd.lexStatVocab')}</span>
        <span class="qd-stat-pill">💬 ${idiomsAll.length} ${t('qd.lexStatIdioms')}</span>
        <span class="qd-stat-pill qd-stat-pill--mastered">👑 ${masteredTotal} ${t('qd.lexStatMastered')}</span>
      `;
    }

    // 2. Hard-isolated active tab ('vocabulary' | 'idioms')
    const activeTab =
      this.lexiconTab === 'idiom' || this.lexiconTab === 'idioms' ? 'idioms' : 'vocabulary';
    const isIdiomTab = activeTab === 'idioms';
    this.els.lexiconBody.dataset.activeTab = activeTab;

    if (this.els.lexTabVocab) {
      this.els.lexTabVocab.textContent = t('qd.lexTabVocab', { n: vocabAll.length });
      this.els.lexTabVocab.classList.toggle('qd-lex-tab--active', activeTab === 'vocabulary');
      this.els.lexTabVocab.setAttribute('aria-selected', String(activeTab === 'vocabulary'));
    }
    if (this.els.lexTabIdiom) {
      this.els.lexTabIdiom.textContent = t('qd.lexTabIdioms', { n: idiomsAll.length });
      this.els.lexTabIdiom.classList.toggle('qd-lex-tab--active', activeTab === 'idioms');
      this.els.lexTabIdiom.setAttribute('aria-selected', String(activeTab === 'idioms'));
    }

    // 3. Mastery filter chips active state
    if (this.els.lexiconFilters) {
      this.els.lexiconFilters.querySelectorAll('[data-mastery]').forEach((btn) => {
        btn.classList.toggle('qd-filter-chip--active', btn.dataset.mastery === this.lexiconMastery);
      });
    }

    const renderMasteryBadge = (entry) => {
      const level = computeMasteryLevel(entry);
      if (level === 'mastered') {
        return `<span class="qd-mastery-badge qd-mastery-badge--mastered">${t('qd.lexMasteryMastered')}</span>`;
      }
      if (level === 'familiar') {
        return `<span class="qd-mastery-badge qd-mastery-badge--familiar">${t('qd.lexMasteryFamiliar')}</span>`;
      }
      return `<span class="qd-mastery-badge qd-mastery-badge--learning">${t('qd.lexMasteryLearning')}</span>`;
    };

    const query = String(this.lexiconSearch || '').trim().toLowerCase();
    const filterBySearchAndMastery = (list) =>
      list.filter((entry) => {
        const mastery = computeMasteryLevel(entry);
        if (this.lexiconMastery !== 'all' && mastery !== this.lexiconMastery) {
          return false;
        }
        if (!query) return true;
        const hay = `${entry.english || ''} ${entry.vietnamese || ''} ${entry.figurative || ''} ${entry.example || ''} ${entry.chapterTitle || entry.chapter || ''} ${entry.bossName || ''}`.toLowerCase();
        return hay.includes(query);
      });

    // =========================================================================
    // BRANCH A: IDIOMS TAB (strictly guarded behind activeTab === 'idioms')
    // =========================================================================
    if (activeTab === 'idioms') {
      if (idiomsAll.length === 0) {
        this.els.lexiconBody.innerHTML = `
          <div class="qd-lex-empty">
            <div class="qd-lex-empty__icon">💬</div>
            <div class="qd-lex-empty__title">${t('qd.lexEmptyIdiomTitle')}</div>
            <div class="qd-lex-empty__desc">${t('qd.lexEmptyIdiomDesc')}</div>
          </div>
        `;
        return;
      }

      const filteredIdioms = filterBySearchAndMastery(idiomsAll);
      if (filteredIdioms.length === 0) {
        this.els.lexiconBody.innerHTML = `
          <div class="qd-lex-empty">
            <div class="qd-lex-empty__icon">🔍</div>
            <div class="qd-lex-empty__title">${t('qd.lexEmptySearchTitle')}</div>
            <div class="qd-lex-empty__desc">${t('qd.lexEmptySearchDesc')}</div>
          </div>
        `;
        return;
      }

      const sortedIdioms = [...filteredIdioms].sort((a, b) => {
        const floorDiff = (Number(a.floorNum) || 1) - (Number(b.floorNum) || 1);
        if (floorDiff !== 0) return floorDiff;
        const stageDiff = (Number(a.stageNum) || 1) - (Number(b.stageNum) || 1);
        if (stageDiff !== 0) return stageDiff;
        return String(a.english || '').localeCompare(String(b.english || ''));
      });

      this.els.lexiconBody.innerHTML = `
        <div class="qd-lex-idiom-list">
          ${sortedIdioms
            .map((entry) => {
              const floorNum = Math.max(1, Number(entry.floorNum) || 1);
              const stageNum = Math.max(1, Number(entry.stageNum) || 1);
              const correctCount = Math.max(0, Number(entry.correctCount) || 0);
              const seenCount = Math.max(0, Number(entry.seenCount) || 0);
              const originText =
                entry.isBoss && entry.bossName
                  ? t('qd.lexOriginBoss', { floor: floorNum, boss: this.escapeHtml(entry.bossName) })
                  : t('qd.lexOriginStage', { floor: floorNum, stage: stageNum });
              const bonusTag = entry.isBonusUnlock
                ? `<span class="qd-lex-bonus-tag">✨ BONUS</span>`
                : '';
              return `
                <article class="qd-lex-card qd-lex-card--idiom">
                  <div class="qd-lex-card__head">
                    <div class="qd-lex-card__term">✨ ${this.escapeHtml(entry.english)} ${bonusTag}</div>
                    ${renderMasteryBadge(entry)}
                  </div>
                  <div class="qd-lex-idiom-row">
                    <span class="qd-lex-label">${t('qd.lexFigurativeLabel')}:</span>
                    <span class="qd-lex-meaning">${this.escapeHtml(entry.figurative || entry.vietnamese || '')}</span>
                  </div>
                  ${
                    entry.example
                      ? `<div class="qd-lex-idiom-row qd-lex-example">
                           <span class="qd-lex-label">${t('qd.lexExampleLabel')}:</span>
                           <span>${this.escapeHtml(entry.example)}</span>
                         </div>`
                      : ''
                  }
                  <div class="qd-lex-card__foot">
                    <span class="qd-lex-origin">${originText}</span>
                    <span class="qd-lex-hits">✅ ${correctCount} · 👀 ${seenCount}</span>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `;
      return;
    }

    // =========================================================================
    // BRANCH B: VOCABULARY TAB (NEVER falls through to Idioms empty state)
    // =========================================================================
    if (vocabAll.length === 0) {
      this.els.lexiconBody.innerHTML = `
        <div class="qd-lex-empty">
          <div class="qd-lex-empty__icon">📚</div>
          <div class="qd-lex-empty__title">${t('qd.lexEmptyVocabTitle')}</div>
          <div class="qd-lex-empty__desc">${t('qd.lexEmptyVocabDesc')}</div>
        </div>
      `;
      return;
    }

    const filteredVocab = filterBySearchAndMastery(vocabAll);
    if (filteredVocab.length === 0) {
      this.els.lexiconBody.innerHTML = `
        <div class="qd-lex-empty">
          <div class="qd-lex-empty__icon">🔍</div>
          <div class="qd-lex-empty__title">${t('qd.lexEmptySearchTitle')}</div>
          <div class="qd-lex-empty__desc">${t('qd.lexEmptySearchDesc')}</div>
        </div>
      `;
      return;
    }

    // Defensive chapter grouping & sorting (chapter || 'General', missing counts default to 0)
    const groupsMap = new Map();
    const safeChaptersIndex = Array.isArray(this.chaptersIndex) ? this.chaptersIndex : [];
    const indexOrder = new Map(safeChaptersIndex.map((c, idx) => [c.id, idx]));

    for (const entry of filteredVocab) {
      const chId = String(entry.chapterId || entry.chapter || 'general').trim() || 'general';
      if (!groupsMap.has(chId)) {
        const meta = safeChaptersIndex.find((c) => c.id === chId);
        const fallbackTitle = chId === 'general' ? 'General' : chId;
        groupsMap.set(chId, {
          chapterId: chId,
          order: indexOrder.has(chId) ? indexOrder.get(chId) : 999,
          floorNum: indexOrder.has(chId)
            ? indexOrder.get(chId) + 1
            : Math.max(1, Number(entry.floorNum) || 1),
          title: String(meta?.title || entry.chapterTitle || entry.chapter || fallbackTitle).trim() || 'General',
          icon: String(meta?.icon || entry.chapterIcon || '📘').trim() || '📘',
          accent: String(meta?.accent || '#2F855A').trim() || '#2F855A',
          items: [],
        });
      }
      groupsMap.get(chId).items.push(entry);
    }

    const sortedGroups = Array.from(groupsMap.values()).sort(
      (a, b) => a.order - b.order || a.title.localeCompare(b.title)
    );
    const hasActiveFilterOrSearch = Boolean((query && query.length > 0) || this.lexiconMastery !== 'all');
    const rawCollapsedIds = readLexiconCollapsedChapters();
    const chapterIds = sortedGroups.map((g) => g.chapterId);
    const { expandedMap, sanitizedCollapsed } = resolveLexiconAccordionStates({
      chapterIds,
      collapsedIds: rawCollapsedIds,
      hasActiveFilterOrSearch,
      allowAllCollapsed: false,
    });
    if (
      !hasActiveFilterOrSearch &&
      JSON.stringify(sanitizedCollapsed) !== JSON.stringify(rawCollapsedIds)
    ) {
      writeLexiconCollapsedChapters(sanitizedCollapsed);
    }
    const collapsedSet = new Set(sanitizedCollapsed);

    const groupStates = sortedGroups.map((grp) => ({
      grp,
      expanded: Boolean(expandedMap[grp.chapterId]),
    }));

    const anyExpanded = groupStates.some((g) => g.expanded);
    const bulkBtnLabel = anyExpanded ? '▾ Collapse All' : '▸ Expand All';
    const bulkNote = hasActiveFilterOrSearch
      ? `<span class="qd-lex-bulk-note">Auto-expanded matching chapters</span>`
      : '';

    const groupsHtml = groupStates
      .map(({ grp, expanded }) => {
        const safeChId = this.escapeHtml(grp.chapterId);
        const panelId = `qd-lex-panel-${grp.chapterId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const itemsHtml = grp.items
          .sort(
            (a, b) =>
              (Number(a.stageNum) || 0) - (Number(b.stageNum) || 0) ||
              String(a.english || '').localeCompare(String(b.english || ''))
          )
          .map((entry) => {
            const stageNum = Math.max(1, Number(entry.stageNum) || 1);
            const correctCount = Math.max(0, Number(entry.correctCount) || 0);
            const seenCount = Math.max(0, Number(entry.seenCount) || 0);
            const origin = entry.isBoss
              ? `F${grp.floorNum} · 👑 Boss`
              : `F${grp.floorNum} · S${stageNum}`;
            const bonusTag = entry.isBonusUnlock
              ? `<span class="qd-lex-bonus-tag">✨ BONUS</span>`
              : '';
            return `
              <article class="qd-lex-card">
                <div class="qd-lex-card__head">
                  <div class="qd-lex-card__term">${this.escapeHtml(entry.english)} ${bonusTag}</div>
                  ${renderMasteryBadge(entry)}
                </div>
                <div class="qd-lex-meaning">${this.escapeHtml(entry.vietnamese || '')}</div>
                ${entry.example ? `<div class="qd-lex-example">${this.escapeHtml(entry.example)}</div>` : ''}
                <div class="qd-lex-card__foot">
                  <span class="qd-lex-origin">${origin}</span>
                  <span class="qd-lex-hits">✅ ${correctCount} · 👀 ${seenCount}</span>
                </div>
              </article>
            `;
          })
          .join('');

        return `
          <section class="qd-lex-group${expanded ? '' : ' qd-lex-group--collapsed'}" data-chapter-id="${safeChId}" style="--chapter-accent: ${grp.accent};">
            <button
              type="button"
              class="qd-lex-group__head"
              data-lex-toggle="${safeChId}"
              aria-expanded="${String(expanded)}"
              aria-controls="${panelId}"
            >
              <span class="qd-lex-group__chevron" aria-hidden="true">${expanded ? '▾' : '▸'}</span>
              <span class="qd-lex-group__title">F${grp.floorNum} · ${grp.icon} ${this.escapeHtml(grp.title)}</span>
              <span class="qd-lex-group__count">${grp.items.length}</span>
            </button>
            <div id="${panelId}" class="qd-lex-group__grid"${expanded ? '' : ' hidden'}>${itemsHtml}</div>
          </section>
        `;
      })
      .join('');

    this.els.lexiconBody.innerHTML = `
      <div class="qd-lex-bulk-bar">
        ${bulkNote}
        <button type="button" id="qd-lex-bulk-toggle" class="qd-lex-bulk-btn">${bulkBtnLabel}</button>
      </div>
      ${groupsHtml}
    `;

    const syncBulkBtn = () => {
      const bulkBtn = this.els.lexiconBody.querySelector('#qd-lex-bulk-toggle');
      if (!bulkBtn) return;
      const openExists = Array.from(
        this.els.lexiconBody.querySelectorAll('[data-lex-toggle]')
      ).some((btn) => btn.getAttribute('aria-expanded') === 'true');
      bulkBtn.textContent = openExists ? '▾ Collapse All' : '▸ Expand All';
    };

    // Wire per-chapter accordion toggles in-place without re-fetching data
    this.els.lexiconBody.querySelectorAll('[data-lex-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chId = btn.dataset.lexToggle;
        const section = btn.closest('.qd-lex-group');
        const panelId = btn.getAttribute('aria-controls');
        const panel = panelId ? document.getElementById(panelId) : null;
        const nextExpanded = btn.getAttribute('aria-expanded') !== 'true';

        btn.setAttribute('aria-expanded', String(nextExpanded));
        const chev = btn.querySelector('.qd-lex-group__chevron');
        if (chev) chev.textContent = nextExpanded ? '▾' : '▸';
        if (section) section.classList.toggle('qd-lex-group--collapsed', !nextExpanded);
        if (panel) panel.hidden = !nextExpanded;

        if (!hasActiveFilterOrSearch && chId) {
          if (nextExpanded) collapsedSet.delete(chId);
          else collapsedSet.add(chId);
          writeLexiconCollapsedChapters(Array.from(collapsedSet));
        }
        this.sfx.playClick();
        syncBulkBtn();
      });
    });

    const bulkBtn = this.els.lexiconBody.querySelector('#qd-lex-bulk-toggle');
    if (bulkBtn) {
      bulkBtn.addEventListener('click', () => {
        const toggles = Array.from(this.els.lexiconBody.querySelectorAll('[data-lex-toggle]'));
        const anyOpen = toggles.some((b) => b.getAttribute('aria-expanded') === 'true');
        const targetExpanded = !anyOpen;

        for (const btn of toggles) {
          const chId = btn.dataset.lexToggle;
          const section = btn.closest('.qd-lex-group');
          const panelId = btn.getAttribute('aria-controls');
          const panel = panelId ? document.getElementById(panelId) : null;
          btn.setAttribute('aria-expanded', String(targetExpanded));
          const chev = btn.querySelector('.qd-lex-group__chevron');
          if (chev) chev.textContent = targetExpanded ? '▾' : '▸';
          if (section) section.classList.toggle('qd-lex-group--collapsed', !targetExpanded);
          if (panel) panel.hidden = !targetExpanded;
          if (!hasActiveFilterOrSearch && chId) {
            if (targetExpanded) collapsedSet.delete(chId);
            else collapsedSet.add(chId);
          }
        }
        if (!hasActiveFilterOrSearch) {
          writeLexiconCollapsedChapters(Array.from(collapsedSet));
        }
        this.sfx.playClick();
        syncBulkBtn();
      });
    }
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
