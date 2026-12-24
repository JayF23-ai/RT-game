// Durable, schema-versioned localStorage persistence & merge-safe Firebase recovery
// for Quest Dungeon progress, cleared stages, inventory, +N upgrades, and equipped items.

import { nicknameToKey, toArray } from '../firebase-client.js?v=20261226';

export const DUNGEON_SAVE_SCHEMA_VERSION = 2;
const STORAGE_KEY_PREFIX = 'vocabhub_dungeon_v1_';

export function getDungeonStorageKey(nickname) {
  const key = nicknameToKey(nickname || 'guest') || 'guest';
  return `${STORAGE_KEY_PREFIX}${key}`;
}

export function createEmptyDungeonSave() {
  return {
    schemaVersion: DUNGEON_SAVE_SCHEMA_VERSION,
    clearedStages: {},
    modeClearedStages: { normal: {}, nightmare: {} },
    flawlessStages: { normal: {}, nightmare: {} },
    wrongQuestions: {},
    hintedQuestions: {},
    bestScore: 0,
    coins: 0,
    xp: 0,
    gachaPity: 0,
    gachaShards: 0,
    nightmareClears: 0,
    inventory: {},
    equipped: { weapon: null, shield: null, charm: null },
    updatedAt: 0,
  };
}

function normalizeStageArray(val) {
  const arr = toArray(val)
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 6);
  return Array.from(new Set(arr)).sort((a, b) => a - b);
}

function normalizeModeStageMap(rawModeMap) {
  const out = { normal: {}, nightmare: {} };
  if (!rawModeMap || typeof rawModeMap !== 'object') return out;
  for (const modeKey of ['normal', 'nightmare']) {
    const bucket = rawModeMap[modeKey];
    if (!bucket || typeof bucket !== 'object') continue;
    for (const [chId, stages] of Object.entries(bucket)) {
      const clean = normalizeStageArray(stages);
      if (clean.length > 0) out[modeKey][chId] = clean;
    }
  }
  return out;
}

function normalizeStringArray(val) {
  const arr = toArray(val)
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  return Array.from(new Set(arr));
}

function normalizeEquippedSlotValue(val) {
  if (!val) return null;
  if (typeof val === 'string') return val.trim() || null;
  if (typeof val === 'object' && val.id) return String(val.id).trim() || null;
  return null;
}

/**
 * Safely migrates any v0/v1/v2 or Firebase-encoded save snapshot into the current v2 schema
 * without ever wiping valid progress, inventory, or +N upgrade levels.
 */
export function migrateAndNormalizeSave(raw) {
  const base = createEmptyDungeonSave();
  if (!raw || typeof raw !== 'object') return base;

  // 1. Cleared stages per chapter (handles both Array and Firebase object map)
  if (raw.clearedStages && typeof raw.clearedStages === 'object') {
    for (const [chId, stages] of Object.entries(raw.clearedStages)) {
      const clean = normalizeStageArray(stages);
      if (clean.length > 0) {
        base.clearedStages[chId] = clean;
      }
    }
  }

  // 1b. Per-mode isolated cleared stages & Flawless ribbons (seed normal from legacy clearedStages if absent)
  base.modeClearedStages = normalizeModeStageMap(raw.modeClearedStages);
  if (
    Object.keys(base.modeClearedStages.normal).length === 0 &&
    Object.keys(base.clearedStages).length > 0
  ) {
    for (const [chId, stages] of Object.entries(base.clearedStages)) {
      base.modeClearedStages.normal[chId] = [...stages];
    }
  }
  base.flawlessStages = normalizeModeStageMap(raw.flawlessStages);

  // 2. Missed & hinted question tracking
  if (raw.wrongQuestions && typeof raw.wrongQuestions === 'object') {
    for (const [chId, qIds] of Object.entries(raw.wrongQuestions)) {
      const clean = normalizeStringArray(qIds);
      if (clean.length > 0) base.wrongQuestions[chId] = clean;
    }
  }
  if (raw.hintedQuestions && typeof raw.hintedQuestions === 'object') {
    for (const [chId, qIds] of Object.entries(raw.hintedQuestions)) {
      const clean = normalizeStringArray(qIds);
      if (clean.length > 0) base.hintedQuestions[chId] = clean;
    }
  }

  // 3. Best Dungeon score & non-negative reward counters
  base.bestScore = Math.max(0, Number(raw.bestScore ?? raw.dungeonScore) || 0);
  base.coins = Math.max(0, Math.round(Number(raw.coins) || 0));
  base.xp = Math.max(0, Math.round(Number(raw.xp) || 0));
  base.gachaPity = Math.max(0, Math.min(9, Math.round(Number(raw.gachaPity) || 0)));
  base.gachaShards = Math.max(0, Math.round(Number(raw.gachaShards) || 0));
  base.nightmareClears = Math.max(0, Math.round(Number(raw.nightmareClears) || 0));

  // 4. Inventory with +N upgrade levels preserved
  if (raw.inventory && typeof raw.inventory === 'object') {
    for (const [itemId, entry] of Object.entries(raw.inventory)) {
      if (!itemId || !entry) continue;
      if (typeof entry === 'number') {
        base.inventory[itemId] = { level: Math.max(1, entry), count: Math.max(1, entry) };
      } else if (typeof entry === 'object') {
        const level = Math.max(1, Number(entry.level) || 1);
        const count = Math.max(level, Number(entry.count) || level);
        base.inventory[itemId] = { level, count };
      }
    }
  }

  // 5. Equipped slots (supports both string itemId, compact { id, level } objects, and armor->shield alias)
  if (raw.equipped && typeof raw.equipped === 'object') {
    for (const slot of ['weapon', 'shield', 'charm']) {
      const rawSlot = slot === 'shield' ? raw.equipped.shield ?? raw.equipped.armor : raw.equipped[slot];
      const itemId = normalizeEquippedSlotValue(rawSlot);
      base.equipped[slot] = itemId;
      if (itemId) {
        const slotLevel =
          rawSlot && typeof rawSlot === 'object' ? Math.max(1, Number(rawSlot.level) || 1) : 1;
        if (!base.inventory[itemId]) {
          base.inventory[itemId] = { level: slotLevel, count: slotLevel };
        } else if (slotLevel > base.inventory[itemId].level) {
          base.inventory[itemId].level = slotLevel;
          base.inventory[itemId].count = Math.max(base.inventory[itemId].count, slotLevel);
        }
      }
    }
  }

  // 6. Optional demo resume fields (currentFloor, playerHp, flow) safely preserved & clamped
  const rawResume = raw.demoResume && typeof raw.demoResume === 'object' ? raw.demoResume : raw;
  if (
    rawResume.currentFloor !== undefined ||
    rawResume.playerHp !== undefined ||
    rawResume.flow !== undefined
  ) {
    base.demoResume = {
      currentFloor: Math.max(1, Math.round(Number(rawResume.currentFloor) || 1)),
      playerHp: Math.max(1, Math.round(Number(rawResume.playerHp) || 100)),
      flow: Math.max(0, Math.min(100, Math.round(Number(rawResume.flow) || 0))),
    };
  }

  base.updatedAt = Math.max(0, Number(raw.updatedAt) || 0);
  base.schemaVersion = DUNGEON_SAVE_SCHEMA_VERSION;
  return base;
}

export function readDurableDungeonSave(nickname) {
  const key = getDungeonStorageKey(nickname);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { found: true, save: migrateAndNormalizeSave(parsed) };
    }
  } catch {
    // Do not wipe corrupted string silently; fall through safely
  }
  return { found: false, save: createEmptyDungeonSave() };
}

export function writeDurableDungeonSave(nickname, saveData) {
  const key = getDungeonStorageKey(nickname);
  const normalized = migrateAndNormalizeSave(saveData);
  normalized.updatedAt = Date.now();
  try {
    localStorage.setItem(key, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors
  }
  return normalized;
}

/**
 * Monotonically merges local and remote Dungeon saves so progress, inventory,
 * +N upgrades, and equipped items NEVER disappear or regress.
 */
export function mergeDungeonSaves(localRaw, remoteRaw, { preferLocalEquipped = false } = {}) {
  const local = migrateAndNormalizeSave(localRaw);
  if (!remoteRaw || typeof remoteRaw !== 'object') {
    return local;
  }
  const remote = migrateAndNormalizeSave(remoteRaw);

  const merged = createEmptyDungeonSave();

  // Union clearedStages per chapter
  const allChapters = new Set([
    ...Object.keys(local.clearedStages),
    ...Object.keys(remote.clearedStages),
  ]);
  for (const chId of allChapters) {
    const combined = normalizeStageArray([
      ...(local.clearedStages[chId] || []),
      ...(remote.clearedStages[chId] || []),
    ]);
    if (combined.length > 0) merged.clearedStages[chId] = combined;
  }

  // Union per-mode clearedStages and flawlessStages without cross-mode contamination
  for (const modeKey of ['normal', 'nightmare']) {
    const modeChapters = new Set([
      ...Object.keys(local.modeClearedStages?.[modeKey] || {}),
      ...Object.keys(remote.modeClearedStages?.[modeKey] || {}),
    ]);
    for (const chId of modeChapters) {
      const combined = normalizeStageArray([
        ...(local.modeClearedStages?.[modeKey]?.[chId] || []),
        ...(remote.modeClearedStages?.[modeKey]?.[chId] || []),
      ]);
      if (combined.length > 0) merged.modeClearedStages[modeKey][chId] = combined;
    }

    const flawlessChapters = new Set([
      ...Object.keys(local.flawlessStages?.[modeKey] || {}),
      ...Object.keys(remote.flawlessStages?.[modeKey] || {}),
    ]);
    for (const chId of flawlessChapters) {
      const combined = normalizeStageArray([
        ...(local.flawlessStages?.[modeKey]?.[chId] || []),
        ...(remote.flawlessStages?.[modeKey]?.[chId] || []),
      ]);
      if (combined.length > 0) merged.flawlessStages[modeKey][chId] = combined;
    }
  }

  // Union wrongQuestions & hintedQuestions
  const allWrongCh = new Set([
    ...Object.keys(local.wrongQuestions),
    ...Object.keys(remote.wrongQuestions),
  ]);
  for (const chId of allWrongCh) {
    const combined = normalizeStringArray([
      ...(local.wrongQuestions[chId] || []),
      ...(remote.wrongQuestions[chId] || []),
    ]);
    if (combined.length > 0) merged.wrongQuestions[chId] = combined;
  }
  const allHintCh = new Set([
    ...Object.keys(local.hintedQuestions),
    ...Object.keys(remote.hintedQuestions),
  ]);
  for (const chId of allHintCh) {
    const combined = normalizeStringArray([
      ...(local.hintedQuestions[chId] || []),
      ...(remote.hintedQuestions[chId] || []),
    ]);
    if (combined.length > 0) merged.hintedQuestions[chId] = combined;
  }

  // Max bestScore & reward counters
  merged.bestScore = Math.max(local.bestScore, remote.bestScore);
  merged.coins = Math.max(local.coins, remote.coins);
  merged.xp = Math.max(local.xp, remote.xp);
  merged.gachaPity = Math.max(local.gachaPity, remote.gachaPity);
  merged.gachaShards = Math.max(local.gachaShards, remote.gachaShards);
  merged.nightmareClears = Math.max(local.nightmareClears, remote.nightmareClears);

  // Union inventory keeping highest +N level & count
  const allItems = new Set([
    ...Object.keys(local.inventory),
    ...Object.keys(remote.inventory),
  ]);
  for (const itemId of allItems) {
    const l = local.inventory[itemId];
    const r = remote.inventory[itemId];
    const level = Math.max(1, Number(l?.level) || 0, Number(r?.level) || 0);
    const count = Math.max(level, Number(l?.count) || 0, Number(r?.count) || 0);
    merged.inventory[itemId] = { level, count };
  }

  // Equipped slots: never drop equipped items on hydration; respect explicit local equip/unequip
  const remoteIsNewer = remote.updatedAt > local.updatedAt;
  for (const slot of ['weapon', 'shield', 'charm']) {
    if (preferLocalEquipped) {
      merged.equipped[slot] = local.equipped[slot] || null;
    } else if (local.equipped[slot] && remote.equipped[slot]) {
      merged.equipped[slot] = remoteIsNewer ? remote.equipped[slot] : local.equipped[slot];
    } else {
      merged.equipped[slot] = local.equipped[slot] || remote.equipped[slot] || null;
    }
  }

  merged.updatedAt = Math.max(local.updatedAt, remote.updatedAt);
  return merged;
}

/**
 * Fallback recovery from `dungeonLeaderboard/{playerKey}` when `dungeonSaves/{playerKey}`
 * does not exist yet (e.g. player switched device before cloud saves existed).
 */
export function recoverFromLeaderboardSnapshot(localRaw, lbEntry) {
  const local = migrateAndNormalizeSave(localRaw);
  if (!lbEntry || typeof lbEntry !== 'object') return local;

  const syntheticRemote = createEmptyDungeonSave();
  syntheticRemote.bestScore = Math.max(0, Number(lbEntry.dungeonScore) || 0);
  syntheticRemote.updatedAt = Math.max(0, Number(lbEntry.updatedAt) || 0);

  if (lbEntry.equipped && typeof lbEntry.equipped === 'object') {
    for (const slot of ['weapon', 'shield', 'charm']) {
      const packed = lbEntry.equipped[slot];
      const itemId = normalizeEquippedSlotValue(packed);
      if (itemId) {
        const lv = packed && typeof packed === 'object' ? Math.max(1, Number(packed.level) || 1) : 1;
        syntheticRemote.inventory[itemId] = { level: lv, count: lv };
        syntheticRemote.equipped[slot] = itemId;
      }
    }
  }

  return mergeDungeonSaves(local, syntheticRemote, { preferLocalEquipped: false });
}

function safeLbNonNegInt(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n);
}

function safeLbMultiplier(val, fallback = 1) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.round(n * 100) / 100;
}

const MAX_RECENT_RUN_IDS = 25;

/**
 * Atomic monotonic merge for `dungeonLeaderboard/{playerKey}` with `runId` deduplication
 * and strict NaN/negative guards so duplicate submits or stale clients can never double-count
 * or overwrite higher chaptersCleared / stagesCleared / dungeonScore / completedAll.
 */
export function mergeLeaderboardMilestone(localEntry, remoteCur, totalChapters = 9) {
  const safeTotalChapters = Math.max(1, safeLbNonNegInt(totalChapters, 9));
  const totalStages = safeTotalChapters * 6;
  const incomingRunId = String(localEntry?.runId || '').trim();

  const sanitizeEntry = (entry) => {
    const chaptersCleared = safeLbNonNegInt(entry?.chaptersCleared, 0);
    const stagesCleared = safeLbNonNegInt(entry?.stagesCleared, 0);
    const dungeonScore = safeLbNonNegInt(entry?.dungeonScore, 0);
    const powerScore = safeLbNonNegInt(entry?.powerScore, 0);
    const nightmareClears = safeLbNonNegInt(entry?.nightmareClears, 0);
    const rewardMultiplier = safeLbMultiplier(entry?.rewardMultiplier, 1);
    const completedAll =
      Boolean(entry?.completedAll) ||
      (chaptersCleared >= safeTotalChapters && stagesCleared >= totalStages);
    const recentRunIds = Array.isArray(entry?.recentRunIds)
      ? Array.from(new Set(entry.recentRunIds.map((id) => String(id || '').trim()).filter(Boolean))).slice(
          -MAX_RECENT_RUN_IDS
        )
      : [];
    const lastRunId = String(entry?.lastRunId || entry?.runId || '').trim() || null;
    if (lastRunId && !recentRunIds.includes(lastRunId)) {
      recentRunIds.push(lastRunId);
    }
    return {
      ...entry,
      chaptersCleared,
      stagesCleared,
      dungeonScore,
      powerScore,
      nightmareClears,
      rewardMultiplier,
      completedAll,
      mode: entry?.mode === 'nightmare' || nightmareClears > 0 ? 'nightmare' : 'normal',
      equipped: {
        weapon: entry?.equipped?.weapon || null,
        shield: entry?.equipped?.shield || null,
        charm: entry?.equipped?.charm || null,
      },
      lastRunId,
      recentRunIds: recentRunIds.slice(-MAX_RECENT_RUN_IDS),
      updatedAt: safeLbNonNegInt(entry?.updatedAt, Date.now()),
    };
  };

  const cleanLocal = sanitizeEntry(localEntry || {});
  if (!remoteCur || typeof remoteCur !== 'object') {
    return cleanLocal;
  }

  const cleanRemote = sanitizeEntry(remoteCur);

  // Deduplicate by runId: if this runId was already recorded remotely, preserve remote state cleanly
  if (
    incomingRunId &&
    (cleanRemote.lastRunId === incomingRunId || cleanRemote.recentRunIds.includes(incomingRunId))
  ) {
    return cleanRemote;
  }

  const chaptersCleared = Math.max(cleanLocal.chaptersCleared, cleanRemote.chaptersCleared);
  const stagesCleared = Math.max(cleanLocal.stagesCleared, cleanRemote.stagesCleared);
  const dungeonScore = Math.max(cleanLocal.dungeonScore, cleanRemote.dungeonScore);
  const powerScore = Math.max(cleanLocal.powerScore, cleanRemote.powerScore);
  const completedAll =
    cleanLocal.completedAll ||
    cleanRemote.completedAll ||
    (chaptersCleared >= safeTotalChapters && stagesCleared >= totalStages);

  const equipped = {
    weapon: cleanLocal.equipped.weapon || cleanRemote.equipped.weapon || null,
    shield: cleanLocal.equipped.shield || cleanRemote.equipped.shield || null,
    charm: cleanLocal.equipped.charm || cleanRemote.equipped.charm || null,
  };

  const nightmareClears = Math.max(cleanLocal.nightmareClears, cleanRemote.nightmareClears);
  const mode =
    cleanLocal.mode === 'nightmare' || cleanRemote.mode === 'nightmare' || nightmareClears > 0
      ? 'nightmare'
      : 'normal';
  const rewardMultiplier = Math.max(cleanLocal.rewardMultiplier, cleanRemote.rewardMultiplier);

  const mergedRunIds = [...cleanRemote.recentRunIds];
  if (incomingRunId && !mergedRunIds.includes(incomingRunId)) {
    mergedRunIds.push(incomingRunId);
  }

  return {
    ...cleanRemote,
    ...cleanLocal,
    chaptersCleared,
    stagesCleared,
    dungeonScore,
    powerScore,
    equipped,
    completedAll,
    mode,
    rewardMultiplier,
    nightmareClears,
    lastRunId: incomingRunId || cleanRemote.lastRunId || null,
    recentRunIds: mergedRunIds.slice(-MAX_RECENT_RUN_IDS),
    updatedAt: Math.max(cleanLocal.updatedAt, cleanRemote.updatedAt),
  };
}
