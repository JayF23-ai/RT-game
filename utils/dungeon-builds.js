// Quest Dungeon Class/Build System, Hybrid Tags, 3 Local Presets,
// Strict Legacy/Fallback Item Registry, Demo Resume Sanitizer, and Enemy Affixes/Intents.

import { nicknameToKey } from '../firebase-client.js?v=20261229';

export const PRESETS_STORAGE_PREFIX = 'vocabhub_dungeon_presets_v1_';

export const ARCHETYPE_META = {
  striker: {
    id: 'striker',
    name: 'Striker',
    icon: '⚡',
    role: 'Rush / Leaderboard',
    color: '#EA580C',
    summary: 'Fast FLOW heat & OVERDRIVE burst · Higher miss punish',
  },
  guardian: {
    id: 'guardian',
    name: 'Guardian',
    icon: '🛡️',
    role: 'Onboarding / Safe',
    color: '#2563EB',
    summary: 'High HP & Guard · PARRY + RIPOSTE on Charge telegraphs',
  },
  scholar: {
    id: 'scholar',
    name: 'Scholar',
    icon: '📖',
    role: 'Mastery / Crit',
    color: '#7C3AED',
    summary: 'CRIT & Lexicon synergy · Insight on Cloze/traps · Fragile HP',
  },
};

export const HYBRID_TAGS = {
  'striker:striker': { tag: 'Blitz Duelist', icon: '⚡' },
  'guardian:guardian': { tag: 'Iron Bastion', icon: '🏰' },
  'scholar:scholar': { tag: 'Grand Archivist', icon: '📜' },
  'striker:guardian': { tag: 'Vanguard', icon: '⚔️' },
  'guardian:striker': { tag: 'Vanguard', icon: '⚔️' },
  'striker:scholar': { tag: 'Spellblade', icon: '✨' },
  'scholar:striker': { tag: 'Spellblade', icon: '✨' },
  'guardian:scholar': { tag: 'Inquisitor', icon: '⚖️' },
  'scholar:guardian': { tag: 'Inquisitor', icon: '⚖️' },
  balanced: { tag: 'Polymath', icon: '🌟' },
};

// Strict fallback / alias items so Preset 3 or any missing legacy ID NEVER crashes rendering
export const LEGACY_FALLBACK_ITEMS = {
  'idiom-wand': {
    id: 'idiom-wand',
    name: 'Idiom Wand',
    slot: 'weapon',
    rarity: 'epic',
    visual: 'idiom-wand',
    sprite: 'assets/items/weapons/idiom-wand.png',
    archetype: 'scholar',
    vocabTag: 'idiom',
    atk: 20,
    hp: 6,
    crit: 12,
    hintDiscount: 2,
    desc: 'Channels figurative idioms into sharp critical bursts.',
  },
  'scholar-robe': {
    id: 'scholar-robe',
    name: 'Scholar Robe',
    slot: 'armor',
    rarity: 'epic',
    visual: 'scholar-robe',
    sprite: 'assets/items/armors/scholar-robe.png',
    archetype: 'scholar',
    vocabTag: 'stem',
    atk: 5,
    hp: 52,
    crit: 10,
    hintDiscount: 3,
    desc: 'Woven with root-word sigils; trades raw armor for CRIT & insight.',
  },
  'overdrive-ring': {
    id: 'overdrive-ring',
    name: 'Overdrive Ring',
    slot: 'charm',
    rarity: 'epic',
    visual: 'overdrive-ring',
    sprite: 'assets/items/charms/overdrive-ring.png',
    archetype: 'striker',
    vocabTag: 'phrasal',
    atk: 9,
    hp: 8,
    crit: 16,
    hintDiscount: 2,
    desc: 'Accelerates FLOW buildup to unleash OVERDRIVE burst strikes.',
  },
};

export const DEFAULT_LOCAL_PRESETS = [
  {
    id: 1,
    name: 'Preset 1 · Striker',
    weapon: 'wp_fountain_sword',
    shield: 'sh_notebook_cover',
    charm: 'overdrive-ring',
  },
  {
    id: 2,
    name: 'Preset 2 · Guardian',
    weapon: 'wp_pencil_blade',
    shield: 'sh_dictionary_shield',
    charm: 'ch_lucky_eraser',
  },
  {
    id: 3,
    name: 'Preset 3 · Scholar',
    weapon: 'idiom-wand',
    armor: 'scholar-robe',
    shield: 'scholar-robe',
    charm: 'overdrive-ring',
  },
];

export const AFFIX_META = {
  normal: {
    id: 'normal',
    label: 'Standard',
    icon: '👾',
    badgeClass: 'qd-affix--normal',
    desc: 'Balanced encounter',
  },
  cloze: {
    id: 'cloze',
    label: 'Cloze',
    icon: '📝',
    badgeClass: 'qd-affix--cloze',
    desc: 'Masks prompt clues (Scholar insight softens mask)',
  },
  ironclad: {
    id: 'ironclad',
    label: 'Ironclad',
    icon: '🛡️',
    badgeClass: 'qd-affix--ironclad',
    desc: 'Reduces non-CRIT hits by 25%',
  },
  enraged: {
    id: 'enraged',
    label: 'Enraged',
    icon: '🔥',
    badgeClass: 'qd-affix--enraged',
    desc: '+20% ATK & frequent Charge telegraphs',
  },
};

/**
 * Derives safe archetype & vocabTag defaults for any legacy or custom item.
 */
export function enrichItemMetadata(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const slot = raw.slot === 'armor' ? 'shield' : raw.slot || 'weapon';
  const idLower = String(raw.id || '').toLowerCase();

  let archetype = raw.archetype;
  if (!['striker', 'guardian', 'scholar'].includes(archetype)) {
    if (idLower.includes('scholar') || idLower.includes('idiom') || idLower.includes('lens') || idLower.includes('crown')) {
      archetype = 'scholar';
    } else if (idLower.includes('overdrive') || idLower.includes('excalibur') || idLower.includes('fountain') || idLower.includes('blade')) {
      archetype = 'striker';
    } else if (slot === 'shield' || (Number(raw.hp) || 0) >= 40) {
      archetype = 'guardian';
    } else if (slot === 'charm' || (Number(raw.crit) || 0) >= 10 || (Number(raw.hintDiscount) || 0) >= 4) {
      archetype = 'scholar';
    } else {
      archetype = 'striker';
    }
  }

  let vocabTag = raw.vocabTag;
  if (!['stem', 'collocation', 'phrasal', 'idiom'].includes(vocabTag)) {
    if (idLower.includes('idiom')) vocabTag = 'idiom';
    else if (idLower.includes('overdrive') || idLower.includes('compass')) vocabTag = 'phrasal';
    else if (slot === 'shield' || idLower.includes('dict') || idLower.includes('encyclopedia')) vocabTag = 'collocation';
    else vocabTag = 'stem';
  }

  return {
    ...raw,
    slot,
    archetype,
    vocabTag,
  };
}

/**
 * Resolves a safe fallback item whenever an item ID (such as Preset 3 or a legacy ID)
 * is missing from items-data.json so rendering never throws undefined.
 */
export function resolveFallbackItem(itemId, expectedSlot = null) {
  const cleanId = String(itemId || '').trim();
  if (!cleanId) return null;
  if (LEGACY_FALLBACK_ITEMS[cleanId]) {
    return enrichItemMetadata(LEGACY_FALLBACK_ITEMS[cleanId]);
  }
  const slot =
    expectedSlot === 'armor'
      ? 'shield'
      : ['weapon', 'shield', 'charm'].includes(expectedSlot)
        ? expectedSlot
        : cleanId.startsWith('sh_') || cleanId.includes('robe') || cleanId.includes('armor')
          ? 'shield'
          : cleanId.startsWith('ch_') || cleanId.includes('ring') || cleanId.includes('charm')
            ? 'charm'
            : 'weapon';

  const visualBySlot = {
    weapon: 'pencil',
    shield: 'notebook_shield',
    charm: 'eraser_charm',
  };
  const spriteBySlot = {
    weapon: 'assets/items/weapons/pencil.png',
    shield: 'assets/items/armors/notebook_shield.png',
    charm: 'assets/items/charms/eraser_charm.png',
  };
  return enrichItemMetadata({
    id: cleanId,
    name: cleanId
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (m) => m.toUpperCase()),
    slot,
    rarity: 'rare',
    visual: visualBySlot[slot],
    sprite: spriteBySlot[slot],
    atk: slot === 'weapon' ? 12 : 2,
    hp: slot === 'shield' ? 40 : 5,
    crit: slot === 'charm' ? 10 : 2,
    hintDiscount: slot === 'charm' ? 2 : 0,
    desc: 'Legacy relic restored safely with fallback stats.',
  });
}

/**
 * Derives core archetype (striker | guardian | scholar), hybrid tag, and combat modifiers
 * from the 3 equipped items + unlocked Lexicon Book counts.
 */
export function resolveBuildIdentity(equipped = {}, lexiconCounts = { vocab: 0, idioms: 0 }) {
  const items = [equipped.weapon, equipped.shield || equipped.armor, equipped.charm].filter(Boolean);
  const counts = { striker: 0, guardian: 0, scholar: 0 };

  for (const rawItem of items) {
    const item = enrichItemMetadata(rawItem);
    if (item && counts[item.archetype] !== undefined) {
      counts[item.archetype] += 1;
    }
  }

  // Deterministic tie-break: scholar > striker > guardian when counts tie
  const ranked = ['scholar', 'striker', 'guardian']
    .map((id) => ({ id, count: counts[id] }))
    .sort((a, b) => b.count - a.count);

  const primaryId = ranked[0].count > 0 ? ranked[0].id : 'guardian';
  const secondaryId = ranked[1].count > 0 ? ranked[1].id : primaryId;
  const isTriHybrid = counts.striker === 1 && counts.guardian === 1 && counts.scholar === 1;

  const hybridInfo = isTriHybrid
    ? HYBRID_TAGS.balanced
    : HYBRID_TAGS[`${primaryId}:${secondaryId}`] || HYBRID_TAGS[`${primaryId}:${primaryId}`];

  const core = ARCHETYPE_META[primaryId];

  // Lexicon synergy scales strongest for Scholar, modestly for hybrids with Scholar pieces
  const vocabUnlocked = Math.max(0, Number(lexiconCounts?.vocab) || 0);
  const idiomsUnlocked = Math.max(0, Number(lexiconCounts?.idioms) || 0);
  const scholarWeight = primaryId === 'scholar' ? 1 : counts.scholar > 0 ? 0.5 : 0.2;
  const lexiconCritBonus = Math.min(
    18,
    Math.floor((vocabUnlocked / 4 + idiomsUnlocked / 2) * scholarWeight)
  );
  const lexiconAtkBonus = Math.min(14, Math.floor((idiomsUnlocked * 1.2 + vocabUnlocked * 0.25) * scholarWeight));

  // Archetype difficulty-aligned modifiers
  let hpMultiplier = 1;
  let missDamageMultiplier = 1;
  let flowGainPerCorrect = 20;
  let parryBaseChance = 0.25;
  let riposteRatio = 0;
  let scholarInsight = counts.scholar > 0 || primaryId === 'scholar';

  if (primaryId === 'striker') {
    flowGainPerCorrect = 34; // Fast FLOW / OVERDRIVE heat
    missDamageMultiplier = 1.22; // Higher punish on misses
    hpMultiplier = 0.96;
  } else if (primaryId === 'guardian') {
    hpMultiplier = 1.18; // High HP / safe onboarding
    missDamageMultiplier = 0.85;
    flowGainPerCorrect = 18;
    parryBaseChance = 0.55; // Strong PARRY + RIPOSTE on Charge
    riposteRatio = 0.65;
  } else if (primaryId === 'scholar') {
    hpMultiplier = 0.9; // Fragile base HP
    flowGainPerCorrect = secondaryId === 'striker' ? 28 : 22;
    parryBaseChance = secondaryId === 'guardian' ? 0.4 : 0.22;
    riposteRatio = secondaryId === 'guardian' ? 0.45 : 0;
  }

  return {
    coreId: primaryId,
    coreName: core.name,
    coreIcon: core.icon,
    coreRole: core.role,
    coreColor: core.color,
    coreSummary: core.summary,
    secondaryId,
    hybridTag: hybridInfo.tag,
    hybridIcon: hybridInfo.icon,
    displayTitle: `${core.icon} ${core.name} · ${hybridInfo.tag}`,
    counts,
    lexiconCritBonus,
    lexiconAtkBonus,
    hpMultiplier,
    missDamageMultiplier,
    flowGainPerCorrect,
    parryBaseChance,
    riposteRatio,
    scholarInsight,
  };
}

/**
 * Clamps and sanitizes optional demo resume values without resetting saves.
 */
export function sanitizeDemoResume(raw, { maxFloor = 9, maxHp = 100 } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const safeMaxFloor = Math.max(1, Number(maxFloor) || 1);
  const safeMaxHp = Math.max(1, Number(maxHp) || 100);

  const hasAny =
    raw.currentFloor !== undefined || raw.playerHp !== undefined || raw.flow !== undefined;
  if (!hasAny) return null;

  const currentFloor = Math.max(
    1,
    Math.min(safeMaxFloor, Math.round(Number(raw.currentFloor) || 1))
  );
  const playerHp = Math.max(
    1,
    Math.min(safeMaxHp, Math.round(Number(raw.playerHp) || safeMaxHp))
  );
  const flow = Math.max(0, Math.min(100, Math.round(Number(raw.flow) || 0)));

  return { currentFloor, playerHp, flow };
}

export function getPresetsStorageKey(nickname) {
  return `${PRESETS_STORAGE_PREFIX}${nicknameToKey(nickname || 'guest') || 'guest'}`;
}

export function normalizePresetEntry(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : fallback;
  const shieldId = src.shield || src.armor || fallback?.shield || fallback?.armor || null;
  return {
    id: Number(src.id || fallback?.id || 1),
    name: String(src.name || fallback?.name || 'Preset').trim(),
    weapon: src.weapon ? String(src.weapon).trim() : null,
    shield: shieldId ? String(shieldId).trim() : null,
    armor: shieldId ? String(shieldId).trim() : null,
    charm: src.charm ? String(src.charm).trim() : null,
  };
}

export function readLocalPresets(nickname) {
  const key = getPresetsStorageKey(nickname);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return DEFAULT_LOCAL_PRESETS.map((def, idx) =>
          normalizePresetEntry(parsed[idx], def)
        );
      }
    }
  } catch {
    // Fall back safely to defaults
  }
  return DEFAULT_LOCAL_PRESETS.map((def) => normalizePresetEntry(def, def));
}

export function writeLocalPresets(nickname, presets) {
  const key = getPresetsStorageKey(nickname);
  const clean = DEFAULT_LOCAL_PRESETS.map((def, idx) =>
    normalizePresetEntry(Array.isArray(presets) ? presets[idx] : null, def)
  );
  try {
    localStorage.setItem(key, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

/**
 * Deterministically assigns a linguistic/combat affix per floor & stage.
 */
export function getStageAffix(floorNum = 1, stageNum = 1, isBoss = false) {
  if (isBoss) {
    const bossCycle = ['enraged', 'ironclad', 'cloze'];
    return AFFIX_META[bossCycle[(Math.max(1, floorNum) - 1) % bossCycle.length]];
  }
  if (stageNum === 1) return AFFIX_META.normal;
  if (stageNum === 2) return AFFIX_META.cloze;
  if (stageNum === 3) return AFFIX_META.ironclad;
  if (stageNum === 4) return AFFIX_META.enraged;
  // Stage 5 rotates by floor
  const cycle = ['ironclad', 'enraged', 'cloze'];
  return AFFIX_META[cycle[(Math.max(1, floorNum) - 1) % cycle.length]];
}

/**
 * Infers a question's vocabTag (`stem` | `collocation` | `phrasal` | `idiom`)
 * so equipped gear with matching vocabTag can pierce Ironclad resistance in Nightmare.
 */
export function inferQuestionVocabTag(question, chapterId = '') {
  if (!question || typeof question !== 'object') return 'stem';
  if (['stem', 'collocation', 'phrasal', 'idiom'].includes(question.vocabTag)) {
    return question.vocabTag;
  }
  const chLower = String(chapterId || '').toLowerCase();
  const target = String(
    question.direction === 'vi-to-en' ? question.displayAnswer : question.prompt
  ).trim();
  const words = target.split(/\s+/).filter(Boolean);
  if (chLower.includes('idiom')) {
    return words.length >= 3 ? 'idiom' : 'phrasal';
  }
  if (words.length >= 3) return 'idiom';
  if (words.length === 2) {
    const second = words[1].toLowerCase();
    const particles = new Set(['up', 'out', 'off', 'in', 'on', 'down', 'over', 'away', 'back', 'through', 'for', 'into']);
    return particles.has(second) ? 'phrasal' : 'collocation';
  }
  return 'stem';
}

/**
 * Computes max WARD shield granted by Scholar armor (especially Preset 3 `scholar-robe`)
 * in Nightmare mode. Absorbs incoming damage before touching playerHp.
 */
export function computePlayerMaxWard(equipped = {}, isNightmare = false) {
  if (!isNightmare || !equipped || typeof equipped !== 'object') return 0;
  const armor = equipped.shield || equipped.armor || null;
  if (!armor) return 0;
  if (armor.id === 'scholar-robe') return 24;
  if (armor.archetype === 'scholar') return 12;
  return 0;
}

/**
 * Scales Enraged affix attack threat by floor number (late-floor escalation).
 */
export function computeEnragedMultiplier(affixId = 'normal', floorNum = 1, isNightmare = false) {
  if (!isNightmare || affixId !== 'enraged') return 1.0;
  const floorStep = Math.max(0, Math.min(8, (Number(floorNum) || 1) - 1));
  return Number((1.2 + floorStep * 0.05).toFixed(2));
}

/**
 * Determines the enemy's telegraphed intent (`strike` | `charge` | `hex`) with
 * clear upcoming damage numbers for Nightmare combat pressure.
 */
export function getEnemyIntent(
  turnIdx = 0,
  affixId = 'normal',
  isBoss = false,
  bossPhase = 1,
  { baseAtk = 12, floorNum = 1, missMult = 1 } = {}
) {
  const safeTurn = Math.max(0, Math.round(Number(turnIdx) || 0));
  const phaseBonus = isBoss ? Math.max(0, (Number(bossPhase) || 1) - 1) * 3 : 0;
  const enragedMult = computeEnragedMultiplier(affixId, floorNum, true);
  const baseEst = Math.max(6, (Number(baseAtk) || 12) + phaseBonus) * enragedMult * (Number(missMult) || 1);

  const chargePeriod = affixId === 'enraged' || (isBoss && bossPhase >= 2) ? 2 : 3;
  const isHex =
    safeTurn > 0 &&
    ((isBoss && safeTurn % 3 === 1) || (affixId === 'cloze' && safeTurn % 3 === 1) || safeTurn % 4 === 3);
  const isCharge = !isHex && safeTurn > 0 && safeTurn % chargePeriod === chargePeriod - 1;

  if (isCharge) {
    const dmgMult = isBoss ? 1.6 : 1.5;
    const estDmg = Math.max(8, Math.round(baseEst * dmgMult));
    return {
      id: 'charge',
      label: `🔥 Charge! (~${estDmg} DMG)`,
      shortLabel: `🔥 Charge ~${estDmg}`,
      dmgMult,
      estDmg,
      flowDrain: isBoss ? 25 : 10,
    };
  }
  if (isHex) {
    const dmgMult = 1.15;
    const estDmg = Math.max(7, Math.round(baseEst * dmgMult));
    const flowDrain = isBoss ? 35 : 22;
    return {
      id: 'hex',
      label: `🔮 Hex (~${estDmg} DMG · -${flowDrain} FLOW)`,
      shortLabel: `🔮 Hex ~${estDmg}`,
      dmgMult,
      estDmg,
      flowDrain,
    };
  }
  const estDmg = Math.max(6, Math.round(baseEst));
  return {
    id: 'strike',
    label: `⚔️ Strike (~${estDmg} DMG)`,
    shortLabel: `⚔️ Strike ~${estDmg}`,
    dmgMult: 1.0,
    estDmg,
    flowDrain: isBoss ? 20 : 0,
  };
}

/**
 * Applies Guardian PARRY mitigation and WARD absorption (e.g. from `scholar-robe`)
 * BEFORE touching playerHp.
 */
export function computeIncomingEnemyDamage({
  rawDmg = 12,
  isParry = false,
  isNightmare = false,
  currentWard = 0,
  currentHp = 100,
} = {}) {
  const safeRaw = Math.max(1, Math.round(Number(rawDmg) || 12));
  const mitigatedDmg = isParry
    ? Math.max(3, Math.round(safeRaw * (isNightmare ? 0.45 : 0.5)))
    : safeRaw;
  const safeWard = isNightmare ? Math.max(0, Math.round(Number(currentWard) || 0)) : 0;
  const wardAbsorbed = Math.min(safeWard, mitigatedDmg);
  const nextWard = safeWard - wardAbsorbed;
  const hpDamage = Math.max(0, mitigatedDmg - wardAbsorbed);
  const nextHp = Math.max(0, Math.round(Number(currentHp) || 0) - hpDamage);

  return {
    mitigatedDmg,
    wardAbsorbed,
    nextWard,
    hpDamage,
    nextHp,
  };
}

/**
 * Updates enemy BREAK gauge (0..100) in Nightmare mode:
 * correct hits build BREAK; misses decay BREAK instead of freezing enemy HP at 1.
 */
export function updateEnemyBreakGauge({
  currentBreak = 0,
  isCorrect = true,
  isCrit = false,
  isOverdrive = false,
  brokeCharge = false,
  matchedVocabTag = false,
} = {}) {
  const safeCur = Math.max(0, Math.min(100, Math.round(Number(currentBreak) || 0)));
  if (isCorrect) {
    const gain =
      34 + (isCrit ? 12 : 0) + (isOverdrive ? 20 : 0) + (brokeCharge ? 14 : 0) + (matchedVocabTag ? 12 : 0);
    const nextBreak = Math.min(100, safeCur + gain);
    return {
      nextBreak,
      delta: nextBreak - safeCur,
      triggeredBreak: safeCur < 100 && nextBreak >= 100,
      isBroken: nextBreak >= 100,
    };
  }
  // Miss decays BREAK gauge by 30 (never freezing HP at 1)
  const decay = 30;
  const nextBreak = Math.max(0, safeCur - decay);
  return {
    nextBreak,
    delta: nextBreak - safeCur,
    triggeredBreak: false,
    isBroken: false,
  };
}

/**
 * Computes Boss / Hex FLOW siphon on a miss in Nightmare mode (threatening OVERDRIVE at 100).
 */
export function computeFlowSiphon({
  currentFlow = 0,
  isBoss = false,
  intent = null,
} = {}) {
  const safeFlow = Math.max(0, Math.min(100, Math.round(Number(currentFlow) || 0)));
  if (safeFlow <= 0) return { nextFlow: 0, drained: 0 };
  const intentDrain = Number(intent?.flowDrain) || 0;
  const baseDrain = isBoss ? Math.max(25, intentDrain) : Math.max(intentDrain, Math.ceil(safeFlow * 0.5));
  const nextFlow = Math.max(0, safeFlow - baseDrain);
  return {
    nextFlow,
    drained: safeFlow - nextFlow,
  };
}

const VIETNAMESE_CHAR_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

export function hasVietnameseText(str) {
  return VIETNAMESE_CHAR_RE.test(String(str || ''));
}

function maskSingleEnglishWord(word, scholarInsight = false) {
  const clean = String(word || '').replace(/[^A-Za-z'-]/g, '');
  if (!clean) return '';
  const len = clean.length;
  if (len <= 2) return `${clean[0]}_`;
  if (len === 3) return `${clean[0]}_${clean[2]}`;

  const chars = clean.split('');
  const revealed = new Set([0, len - 1]);
  if (scholarInsight) {
    revealed.add(1);
    if (len >= 6) revealed.add(len - 2);
  }
  // Reveal one interior anchor for longer words so the English pattern is readable
  if (len >= 7) {
    revealed.add(Math.floor(len / 2));
  }

  return chars
    .map((ch, idx) => {
      if (ch === '-' || ch === "'") return ch;
      return revealed.has(idx) ? ch : '_';
    })
    .join('');
}

function maskEnglishTarget(englishText, scholarInsight = false) {
  const raw = String(englishText || '').trim();
  if (!raw) return '';

  // Keep only pure ASCII English tokens (reject any token with Vietnamese diacritics BEFORE trimming)
  const englishTokens = raw
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !hasVietnameseText(tok))
    .map((tok) => tok.replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, ''))
    .filter((tok) => tok.length > 0 && /^[A-Za-z][A-Za-z'-]*$/.test(tok));

  if (englishTokens.length === 0) return '';
  if (englishTokens.length === 1) {
    return maskSingleEnglishWord(englishTokens[0], scholarInsight);
  }

  // Multi-word phrase / phrasal verb / idiom: blank the primary content word slot
  let targetIdx = 0;
  let bestScore = -1;
  englishTokens.forEach((tok, idx) => {
    const score = tok.length + (idx === englishTokens.length - 1 ? 0.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      targetIdx = idx;
    }
  });

  return englishTokens
    .map((tok, idx) => {
      if (idx !== targetIdx) return tok;
      const blankLen = Math.max(3, Math.min(6, tok.length));
      if (scholarInsight && tok.length >= 3) {
        return `${tok[0]}${'_'.repeat(Math.max(2, blankLen - 1))}`;
      }
      return '_'.repeat(blankLen);
    })
    .join(' ');
}

function extractEnglishContextCloze(explanation, targetEnglish, scholarInsight = false) {
  const raw = String(explanation || '').trim();
  const target = String(targetEnglish || '').trim();
  if (!raw || !target || !raw.includes('=')) return null;

  // Many chapter explanations follow "<English example sentence> = <Vietnamese translation>"
  const candidate = raw
    .split('=')[0]
    .replace(/^(?:Ví dụ|Example|Ex)\s*:\s*/i, '')
    .trim();
  if (!candidate || candidate.length < target.length + 3 || hasVietnameseText(candidate)) {
    return null;
  }

  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const targetRe = new RegExp(`\\b${escaped}\\b`, 'i');
  if (!targetRe.test(candidate)) return null;

  const replacement = maskEnglishTarget(target, scholarInsight);
  if (!replacement) return null;
  return candidate.replace(targetRe, replacement);
}

/**
 * Formats an English-only Cloze prompt for a Cloze-affix enemy (Nightmare only).
 * Strictly strips/ignores Vietnamese text so masked Vietnamese hints (e.g. "đ__g ng___p")
 * NEVER appear; Vietnamese meanings are revealed only after answering or in the Lexicon.
 */
export function formatClozeQuestionPrompt(question, scholarInsight = false) {
  if (!question || typeof question !== 'object') return '';
  const direction = String(question.direction || 'en-to-vi');

  // Determine the English target word/phrase regardless of question direction
  let englishTarget = '';
  if (direction === 'vi-to-en') {
    englishTarget = String(question.displayAnswer || '').trim();
    if (!englishTarget || hasVietnameseText(englishTarget)) {
      const asciiAccepted = (question.acceptedAnswers || []).find(
        (a) => a && !hasVietnameseText(a) && /[A-Za-z]/.test(a)
      );
      englishTarget = asciiAccepted ? String(asciiAccepted).trim() : '';
    }
  } else {
    englishTarget = String(question.prompt || '').trim();
  }

  // For vi-to-en, prefer a clean English example sentence with the target blanked if available
  if (direction === 'vi-to-en' && englishTarget) {
    const contextCloze = extractEnglishContextCloze(
      question.explanation,
      englishTarget,
      scholarInsight
    );
    if (contextCloze && !hasVietnameseText(contextCloze)) {
      return contextCloze;
    }
  }

  const masked = maskEnglishTarget(englishTarget, scholarInsight);
  if (masked) return masked;

  // Ultimate safe fallback: strip any Vietnamese words from prompt without ever masking Vietnamese
  const fallbackEnglish = maskEnglishTarget(question.prompt || '', scholarInsight);
  return fallbackEnglish || '_____';
}

/**
 * Formats a prompt with English-only Cloze masking when fighting a Cloze-affix enemy.
 * Accepts either a full question object or a raw string (Vietnamese tokens are stripped).
 */
export function formatClozePrompt(promptOrQuestion, scholarInsight = false) {
  if (promptOrQuestion && typeof promptOrQuestion === 'object') {
    return formatClozeQuestionPrompt(promptOrQuestion, scholarInsight);
  }
  const masked = maskEnglishTarget(String(promptOrQuestion || ''), scholarInsight);
  return masked || '_____';
}

export const GACHA_PITY_THRESHOLD = 10;
export const MAX_BONUS_STAGE_PTS = 30;
export const MISS_ACCURACY_PENALTY = 15;
export const FALLBACK_ACCURACY_PENALTY = 10;
export const FLAWLESS_BONUS_RATE = 0.2;

function safeNonNegInt(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n);
}

/**
 * Computes Normal (baseline 1.0x) vs Nightmare (modest +20% XP/coins, extra Gacha pity/shards,
 * strictly capped bonus points) rewards with Flawless accuracy scoring (perfect runs beat runs
 * with misses or fallbacks) and strict NaN/negative-value guards.
 */
export function computeStageRewards({
  mode = 'normal',
  isBoss = false,
  baseStageScore = 0,
  bonusScore = 0,
  missCount = 0,
  fallbackCount = 0,
  currentPity = 0,
  currentShards = 0,
} = {}) {
  const isNightmare = mode === 'nightmare';
  const rewardMultiplier = isNightmare ? 1.2 : 1.0;
  const scoreMultiplier = isNightmare ? 1.15 : 1.0;

  const safeBaseScore = safeNonNegInt(baseStageScore, 0);
  const safeMissCount = safeNonNegInt(missCount, 0);
  const safeFallbackCount = safeNonNegInt(fallbackCount, 0);
  const cappedBonusPts = isNightmare
    ? Math.min(MAX_BONUS_STAGE_PTS, safeNonNegInt(bonusScore, 0))
    : 0;

  const baseClearBonus = isBoss ? 80 : 30;
  const baseCoins = isBoss ? 100 : 40;
  const baseXp = isBoss ? 120 : 50;

  const coinsEarned = safeNonNegInt(Math.round(baseCoins * rewardMultiplier), baseCoins);
  const xpEarned = safeNonNegInt(Math.round(baseXp * rewardMultiplier), baseXp);

  const rawStagePoints = safeNonNegInt(
    Math.round((safeBaseScore + baseClearBonus) * scoreMultiplier),
    baseClearBonus
  );
  const accuracyPenalty =
    safeMissCount * MISS_ACCURACY_PENALTY + safeFallbackCount * FALLBACK_ACCURACY_PENALTY;
  const adjustedStagePoints = Math.max(0, rawStagePoints - accuracyPenalty);
  const isFlawless = safeMissCount === 0 && safeFallbackCount === 0;
  const flawlessBonusPts = isFlawless
    ? Math.max(10, Math.round(adjustedStagePoints * FLAWLESS_BONUS_RATE))
    : 0;

  const baseEarned = safeNonNegInt(adjustedStagePoints + flawlessBonusPts, 0);
  const totalEarned = safeNonNegInt(baseEarned + cappedBonusPts, baseEarned);

  const pityGain = isNightmare ? (isBoss ? 3 : 2) : isBoss ? 2 : 1;
  const shardsGain = isNightmare ? (isBoss ? 4 : 2) : isBoss ? 2 : 1;

  const rawNextPity = safeNonNegInt(currentPity, 0) + pityGain;
  const pityTriggered = rawNextPity >= GACHA_PITY_THRESHOLD;
  const nextPity = pityTriggered ? rawNextPity - GACHA_PITY_THRESHOLD : rawNextPity;
  const nextShards = safeNonNegInt(currentShards, 0) + shardsGain;

  return {
    mode: isNightmare ? 'nightmare' : 'normal',
    rewardMultiplier,
    scoreMultiplier,
    missCount: safeMissCount,
    fallbackCount: safeFallbackCount,
    accuracyPenalty,
    isFlawless,
    flawlessBonusPts,
    baseEarned,
    cappedBonusPts,
    totalEarned,
    coinsEarned,
    xpEarned,
    pityGain,
    nextPity,
    pityTriggered,
    shardsGain,
    nextShards,
  };
}

export const RESUME_STORAGE_PREFIX = 'vocabhub_dungeon_resume_v1_';

export function generateRunId() {
  return `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getResumeStorageKey(nickname) {
  return `${RESUME_STORAGE_PREFIX}${nicknameToKey(nickname || 'guest') || 'guest'}`;
}

export function sanitizeCheckpointLoadout(rawLoadout, itemsById = null) {
  if (!rawLoadout || typeof rawLoadout !== 'object') return null;
  const pickSlot = (val, slot) => {
    const rawId =
      typeof val === 'string'
        ? val.trim()
        : val && typeof val === 'object' && typeof val.id === 'string'
          ? val.id.trim()
          : '';
    if (!rawId) return null;
    if (itemsById instanceof Map ? itemsById.has(rawId) : Boolean(itemsById && typeof itemsById === 'object' && itemsById[rawId])) {
      return rawId;
    }
    const fallback = resolveFallbackItem(rawId, slot);
    return fallback ? fallback.id : rawId;
  };
  const weapon = pickSlot(rawLoadout.weapon, 'weapon');
  const shield = pickSlot(rawLoadout.shield || rawLoadout.armor, 'shield');
  const charm = pickSlot(rawLoadout.charm, 'charm');
  if (!weapon && !shield && !charm) return null;
  return { weapon, shield, charm };
}

export function sanitizeModeResumeBucket(
  raw,
  { validQuestionIds = null, maxFloor = 9, maxHp = 100, maxWard = 100, isNightmare = false, itemsById = null } = {}
) {
  if (!raw || typeof raw !== 'object') return null;
  const chapterId = String(raw.chapterId || '').trim();
  const stageNum = Math.round(Number(raw.stageNum) || 0);
  if (!chapterId || stageNum < 1 || stageNum > 6) return null;

  const validSet = validQuestionIds ? new Set(validQuestionIds) : null;
  const filterId = (id) => {
    const clean = String(id || '').trim();
    if (!clean) return false;
    return validSet ? validSet.has(clean) : true;
  };

  const rawCleared = Array.isArray(raw.clearedQuestionIds)
    ? raw.clearedQuestionIds
    : Array.isArray(raw.answeredCorrectIds)
      ? raw.answeredCorrectIds
      : [];
  const clearedQuestionIds = Array.from(new Set(rawCleared.filter(filterId)));
  const clearedSet = new Set(clearedQuestionIds);

  const retryQueue = Array.from(
    new Set(
      (Array.isArray(raw.retryQueue) ? raw.retryQueue : []).filter(
        (id) => filterId(id) && !clearedSet.has(String(id).trim())
      )
    )
  );

  const retryCounts = {};
  if (raw.retryCounts && typeof raw.retryCounts === 'object') {
    for (const [qId, cnt] of Object.entries(raw.retryCounts)) {
      if (!filterId(qId)) continue;
      const n = Math.max(0, Math.min(20, Math.round(Number(cnt) || 0)));
      if (n > 0) retryCounts[qId] = n;
    }
  }

  const missedQuestionIds = Array.from(
    new Set((Array.isArray(raw.missedQuestionIds) ? raw.missedQuestionIds : []).filter(filterId))
  );
  const fallbackQuestionIds = Array.from(
    new Set((Array.isArray(raw.fallbackQuestionIds) ? raw.fallbackQuestionIds : []).filter(filterId))
  );

  const safeMaxFloor = Math.max(1, Number(maxFloor) || 1);
  const safeMaxHp = Math.max(1, Number(maxHp) || 100);
  const safeMaxWard = Math.max(0, Math.round(Number(maxWard) || 0));
  const currentFloor = Math.max(1, Math.min(safeMaxFloor, Math.round(Number(raw.currentFloor) || 1)));
  const questionIndex = Math.max(0, Math.min(99, Math.round(Number(raw.questionIndex) || 0)));
  const playerHp = Math.max(1, Math.min(safeMaxHp, Math.round(Number(raw.playerHp) || safeMaxHp)));
  const flow = isNightmare ? Math.max(0, Math.min(100, Math.round(Number(raw.flow) || 0))) : 0;
  const ward = isNightmare
    ? Math.max(0, Math.min(safeMaxWard || 100, Math.round(Number(raw.ward) || 0)))
    : 0;
  const missCount = Math.max(0, Math.min(99, Math.round(Number(raw.missCount) || 0)));
  const fallbackCount = Math.max(0, Math.min(99, Math.round(Number(raw.fallbackCount) || 0)));
  const runId = String(raw.runId || '').trim() || generateRunId();
  const rawPreset = Number(raw.activePresetId);
  const activePresetId =
    Number.isFinite(rawPreset) && rawPreset >= 1 && rawPreset <= 3 ? Math.round(rawPreset) : null;
  const loadout = sanitizeCheckpointLoadout(raw.loadout, itemsById);

  return {
    chapterId,
    stageNum,
    currentFloor,
    questionIndex,
    playerHp,
    flow,
    ward,
    clearedQuestionIds,
    answeredCorrectIds: clearedQuestionIds,
    retryQueue,
    retryCounts,
    missedQuestionIds,
    fallbackQuestionIds,
    missCount,
    fallbackCount,
    runId,
    activePresetId,
    loadout,
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function readModeResumeBucket(nickname, mode, bounds = {}) {
  const bucketName = mode === 'normal' ? 'normal' : 'nightmare';
  const key = getResumeStorageKey(nickname);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return sanitizeModeResumeBucket(parsed[bucketName], {
      ...bounds,
      isNightmare: bucketName === 'nightmare',
    });
  } catch {
    return null;
  }
}

export function writeModeResumeBucket(nickname, mode, bucketData, bounds = {}) {
  const bucketName = mode === 'normal' ? 'normal' : 'nightmare';
  const key = getResumeStorageKey(nickname);
  const sanitized = sanitizeModeResumeBucket(bucketData, {
    ...bounds,
    isNightmare: bucketName === 'nightmare',
  });
  if (!sanitized) return null;

  let container = { normal: null, nightmare: null };
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        container = { normal: parsed.normal || null, nightmare: parsed.nightmare || null };
      }
    }
    container[bucketName] = { ...sanitized, updatedAt: Date.now() };
    localStorage.setItem(key, JSON.stringify(container));
  } catch {
    // Ignore storage errors
  }
  return container[bucketName];
}

export function clearModeResumeBucket(nickname, mode) {
  const bucketName = mode === 'normal' ? 'normal' : 'nightmare';
  const key = getResumeStorageKey(nickname);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    parsed[bucketName] = null;
    localStorage.setItem(key, JSON.stringify(parsed));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Computes a smooth enemy HP (and optional Nightmare Boss phase shield) pool
 * sized to `requiredQuestions` and player `atk` so every question produces a
 * visible drop without freezing at 1 HP early.
 */
export function computePacedEnemyPool({
  baseHp = 200,
  powerScale = 1,
  requiredQuestions = 6,
  playerAtk = 22,
  isBoss = false,
  isNightmare = false,
} = {}) {
  const qCount = Math.max(1, Math.round(Number(requiredQuestions) || 6));
  const safeAtk = Math.max(10, Math.round(Number(playerAtk) || 22));
  const scaledBase = Math.max(60, Math.round((Number(baseHp) || 200) * Math.max(0.5, Number(powerScale) || 1)));
  // Ensure the HP pool comfortably accommodates every question at ~1.18x ATK
  const pacedFloor = Math.round(safeAtk * (isBoss ? 1.24 : 1.18) * qCount);
  const enemyMaxHp = Math.max(scaledBase, pacedFloor);
  const enemyShieldMax = isNightmare && isBoss ? Math.max(24, Math.round(enemyMaxHp * 0.22)) : 0;

  return {
    enemyMaxHp,
    enemyHp: enemyMaxHp,
    enemyShieldMax,
    enemyShield: enemyShieldMax,
  };
}

/**
 * Applies remaining-question damage pacing so every non-final correct answer
 * produces a visible HP/shield drop while reserving enough HP for all remaining
 * uncleared questions, and the final cleared question triggers a crisp 0 HP finisher.
 */
export function computePacedEnemyHit({
  currentHp = 100,
  maxHp = 100,
  currentShield = 0,
  rawDamage = 25,
  baseExpectedHit = 25,
  remainingAfter = 0,
  totalQuestions = 6,
} = {}) {
  const safeHp = Math.max(0, Math.round(Number(currentHp) || 0));
  const safeMaxHp = Math.max(1, Math.round(Number(maxHp) || 1));
  const safeShield = Math.max(0, Math.round(Number(currentShield) || 0));
  const safeRaw = Math.max(6, Math.round(Number(rawDamage) || 6));
  const safeRemainingAfter = Math.max(0, Math.round(Number(remainingAfter) || 0));
  const safeTotalQ = Math.max(1, Math.round(Number(totalQuestions) || 1));
  const totalPool = safeHp + safeShield;

  // Final cleared question: clean 0 HP + 0 Shield finisher
  if (safeRemainingAfter === 0) {
    return {
      damage: Math.max(safeRaw, totalPool),
      shieldDamage: safeShield,
      hpDamage: safeHp,
      nextShield: 0,
      nextHp: 0,
      isFinisher: true,
    };
  }

  const remainingBefore = safeRemainingAfter + 1;
  const idealSlice = totalPool / remainingBefore;

  // Preserve combat feel: CRIT / OVERDRIVE / Typing hits chunk harder (~1.35x slice),
  // Ironclad non-crits chunk lighter (~0.75x slice), regular hits stay near 1.0x slice.
  const weightRaw = safeRaw / Math.max(1, Number(baseExpectedHit) || 22);
  const hitWeight = Math.max(0.72, Math.min(1.36, weightRaw));

  // Reserve a visible HP floor per remaining question so the enemy NEVER freezes at 1 HP early
  const minReservePerQ = Math.max(4, Math.floor(safeMaxHp / (safeTotalQ * 2.4)));
  const reserveFloor = Math.min(
    Math.max(safeRemainingAfter, safeHp - 1),
    safeRemainingAfter * minReservePerQ
  );
  const maxAllowedDrop = Math.max(1, totalPool - reserveFloor);
  const minVisibleStep = Math.min(maxAllowedDrop, Math.max(4, Math.round(idealSlice * 0.65)));

  const damage = Math.max(minVisibleStep, Math.min(maxAllowedDrop, Math.round(idealSlice * hitWeight)));

  const shieldDamage = Math.min(safeShield, damage);
  const nextShield = safeShield - shieldDamage;
  const hpDamage = Math.min(Math.max(0, safeHp - Math.max(1, safeRemainingAfter)), damage - shieldDamage);
  const nextHp = Math.max(safeRemainingAfter, safeHp - hpDamage);

  return {
    damage: shieldDamage + (safeHp - nextHp),
    shieldDamage,
    hpDamage: safeHp - nextHp,
    nextShield,
    nextHp,
    isFinisher: false,
  };
}

/**
 * Computes a safe Riposte counter-strike drop that visibly chips enemy HP/shield
 * without ever pinning the enemy at 1 HP before the remaining questions are cleared.
 */
export function computePacedRiposteHit({
  currentHp = 100,
  maxHp = 100,
  currentShield = 0,
  rawRiposte = 16,
  remainingQuestions = 1,
  totalQuestions = 6,
} = {}) {
  const safeHp = Math.max(0, Math.round(Number(currentHp) || 0));
  const safeMaxHp = Math.max(1, Math.round(Number(maxHp) || 1));
  const safeShield = Math.max(0, Math.round(Number(currentShield) || 0));
  const safeRem = Math.max(1, Math.round(Number(remainingQuestions) || 1));
  const safeTotal = Math.max(1, Math.round(Number(totalQuestions) || 1));
  const minReservePerQ = Math.max(4, Math.floor(safeMaxHp / (safeTotal * 2.4)));
  const reserveFloor = Math.min(Math.max(safeRem, safeHp - 1), safeRem * minReservePerQ);
  const maxDrop = Math.max(0, safeHp + safeShield - reserveFloor);
  const applied = Math.min(Math.max(0, Math.round(Number(rawRiposte) || 0)), maxDrop);
  if (applied <= 0) {
    return { damage: 0, nextShield: safeShield, nextHp: safeHp };
  }
  const shieldDamage = Math.min(safeShield, applied);
  const nextShield = safeShield - shieldDamage;
  const nextHp = Math.max(safeRem, safeHp - (applied - shieldDamage));
  return {
    damage: shieldDamage + (safeHp - nextHp),
    nextShield,
    nextHp,
  };
}

export const UI_PREFS_STORAGE_KEY = 'vocabhub_dungeon_ui_prefs_v1';
export const AUTO_NEXT_CORRECT_DELAY_MS = 1000;
export const AUTO_NEXT_WRONG_DELAY_MS = 2400;

/**
 * Reads the per-mode Auto-Next toggle preference from localStorage UI prefs
 * (defaults to false / manual-first so learners can read feedback at their own pace).
 */
export function readAutoNextPref(mode = 'normal') {
  const bucket = mode === 'nightmare' ? 'nightmare' : 'normal';
  try {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return Boolean(parsed[bucket]);
    }
  } catch {
    // Ignore storage access/parse errors
  }
  return false;
}

/**
 * Persists the per-mode Auto-Next toggle preference in localStorage UI prefs
 * without touching retryQueue, clearedQuestionIds, or dungeonLeaderboard.
 */
export function writeAutoNextPref(mode = 'normal', enabled = false) {
  const bucket = mode === 'nightmare' ? 'nightmare' : 'normal';
  let prefs = { normal: false, nightmare: false, lexiconCollapsed: [] };
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          prefs = {
            ...parsed,
            normal: Boolean(parsed.normal),
            nightmare: Boolean(parsed.nightmare),
            lexiconCollapsed: Array.isArray(parsed.lexiconCollapsed) ? parsed.lexiconCollapsed : [],
          };
        }
      }
      prefs[bucket] = Boolean(enabled);
      localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage errors
  }
  return prefs[bucket];
}

/**
 * Computes the post-answer auto-advance delay:
 * - null when Auto-Next is OFF (wait for explicit Next Question click)
 * - 1000ms for correct answers when Auto-Next is ON
 * - >= 2400ms for wrong answers when Auto-Next is ON
 */
export function getPostAnswerAdvanceDelayMs({ isCorrect = false, autoNext = false } = {}) {
  if (!autoNext) return null;
  return isCorrect ? AUTO_NEXT_CORRECT_DELAY_MS : AUTO_NEXT_WRONG_DELAY_MS;
}

/**
 * Reads persisted collapsed Lexicon chapter IDs from localStorage UI prefs.
 */
export function readLexiconCollapsedChapters() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.lexiconCollapsed)) {
      return Array.from(
        new Set(parsed.lexiconCollapsed.map((id) => String(id || '').trim()).filter(Boolean))
      );
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

/**
 * Persists collapsed Lexicon chapter IDs inside localStorage UI prefs without
 * touching Auto-Next prefs, dungeon saves, Lexicon data, or dungeonLeaderboard.
 */
export function writeLexiconCollapsedChapters(chapterIds = []) {
  const clean = Array.from(
    new Set((Array.isArray(chapterIds) ? chapterIds : []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  let prefs = { normal: false, nightmare: false, lexiconCollapsed: clean };
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          prefs = { ...parsed, lexiconCollapsed: clean };
        }
      }
      localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage errors
  }
  return clean;
}

/**
 * Determines whether a Lexicon chapter accordion should render expanded.
 * Auto-expands chapters with matches whenever search or mastery filter is active.
 */
export function isLexiconChapterExpanded({
  chapterId,
  collapsedIds = [],
  hasActiveFilterOrSearch = false,
} = {}) {
  if (hasActiveFilterOrSearch) return true;
  const cleanId = String(chapterId || '').trim();
  if (!cleanId) return true;
  const collapsedSet = new Set(collapsedIds);
  return !collapsedSet.has(cleanId);
}

/**
 * Resolves safe expanded/collapsed states for Lexicon chapter accordions.
 * - Prunes stale/mismatched chapter IDs from persisted collapsedIds.
 * - Auto-expands all matching chapters when search or mastery filter is active.
 * - When idle (allowAllCollapsed = false) and saved state would hide ALL chapters,
 *   falls back to expanding the first matching chapter so the modal never looks blank.
 */
export function resolveLexiconAccordionStates({
  chapterIds = [],
  collapsedIds = [],
  hasActiveFilterOrSearch = false,
  allowAllCollapsed = false,
} = {}) {
  const validIds = Array.from(
    new Set((Array.isArray(chapterIds) ? chapterIds : []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  const validSet = new Set(validIds);
  const sanitizedCollapsed = Array.from(
    new Set(
      (Array.isArray(collapsedIds) ? collapsedIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => id && validSet.has(id))
    )
  );

  if (validIds.length === 0) {
    return { expandedMap: {}, sanitizedCollapsed: [] };
  }

  if (hasActiveFilterOrSearch) {
    const expandedMap = {};
    for (const id of validIds) expandedMap[id] = true;
    return { expandedMap, sanitizedCollapsed };
  }

  const collapsedSet = new Set(sanitizedCollapsed);
  // Safe fallback: if saved collapsed state yields 0 visible chapters on open, auto-expand all chapters
  if (!allowAllCollapsed && validIds.every((id) => collapsedSet.has(id))) {
    collapsedSet.clear();
  }

  const expandedMap = {};
  for (const id of validIds) {
    expandedMap[id] = !collapsedSet.has(id);
  }
  return {
    expandedMap,
    sanitizedCollapsed: Array.from(collapsedSet),
  };
}






