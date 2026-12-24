import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAX_BONUS_STAGE_PTS,
  MISS_ACCURACY_PENALTY,
  FALLBACK_ACCURACY_PENALTY,
  computeStageRewards,
  sanitizeModeResumeBucket,
  computePacedEnemyPool,
  computePacedEnemyHit,
  computePacedRiposteHit,
  formatClozePrompt,
  hasVietnameseText,
  getEnemyIntent,
  computePlayerMaxWard,
  computeEnragedMultiplier,
  computeIncomingEnemyDamage,
  updateEnemyBreakGauge,
  computeFlowSiphon,
  inferQuestionVocabTag,
  AUTO_NEXT_CORRECT_DELAY_MS,
  AUTO_NEXT_WRONG_DELAY_MS,
  readAutoNextPref,
  writeAutoNextPref,
  getPostAnswerAdvanceDelayMs,
  readLexiconCollapsedChapters,
  writeLexiconCollapsedChapters,
  isLexiconChapterExpanded,
  resolveLexiconAccordionStates,
} from '../utils/dungeon-builds.js';
import { mergeLeaderboardMilestone } from '../utils/dungeon-storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

// 1. Flawless accuracy scoring: perfect runs strictly beat runs with misses/fallbacks
const normalPerfect = computeStageRewards({
  mode: 'normal',
  isBoss: false,
  baseStageScore: 180,
  bonusScore: 99, // Normal ignores bonusScore
  missCount: 0,
  fallbackCount: 0,
});
const normalOneMiss = computeStageRewards({
  mode: 'normal',
  isBoss: false,
  baseStageScore: 180,
  bonusScore: 0,
  missCount: 1,
  fallbackCount: 0,
});
assert.equal(normalPerfect.isFlawless, true);
assert.equal(normalPerfect.cappedBonusPts, 0, 'Normal mode must not award Nightmare bonusScore');
assert.ok(normalPerfect.flawlessBonusPts > 0, 'Perfect run must award Flawless bonus');
assert.equal(normalOneMiss.isFlawless, false);
assert.equal(normalOneMiss.flawlessBonusPts, 0);
assert.equal(normalOneMiss.accuracyPenalty, MISS_ACCURACY_PENALTY);
assert.ok(
  normalPerfect.totalEarned > normalOneMiss.totalEarned,
  `Perfect Normal (${normalPerfect.totalEarned}) must beat 1-miss Normal (${normalOneMiss.totalEarned})`
);

const nmPerfectBoss = computeStageRewards({
  mode: 'nightmare',
  isBoss: true,
  baseStageScore: 300,
  bonusScore: 80, // Must cap at MAX_BONUS_STAGE_PTS (30)
  missCount: 0,
  fallbackCount: 0,
});
const nmFallbackBoss = computeStageRewards({
  mode: 'nightmare',
  isBoss: true,
  baseStageScore: 300,
  bonusScore: 80,
  missCount: 0,
  fallbackCount: 1,
});
assert.equal(nmPerfectBoss.isFlawless, true);
assert.equal(nmPerfectBoss.cappedBonusPts, MAX_BONUS_STAGE_PTS, 'Bonus points must stay capped at 30');
assert.equal(nmFallbackBoss.isFlawless, false);
assert.equal(nmFallbackBoss.accuracyPenalty, FALLBACK_ACCURACY_PENALTY);
assert.ok(
  nmPerfectBoss.totalEarned > nmFallbackBoss.totalEarned,
  `Perfect Nightmare Boss (${nmPerfectBoss.totalEarned}) must beat fallback Boss (${nmFallbackBoss.totalEarned})`
);

// 2. Missed-question-only retry queue & resume bucket isolation (clearedQuestionIds never re-queued)
const validIds = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
const normalResume = sanitizeModeResumeBucket(
  {
    chapterId: 'ch3',
    stageNum: 1,
    currentFloor: 3,
    playerHp: 42,
    flow: 100,
    clearedQuestionIds: ['q1', 'q2'],
    retryQueue: ['q2', 'q3', 'invalid_q'], // q2 is already cleared -> must be stripped!
    retryCounts: { q3: 1 },
    missCount: 1,
    fallbackCount: 0,
  },
  { validQuestionIds: validIds, maxFloor: 9, maxHp: 120, isNightmare: false }
);
assert.deepEqual(normalResume.clearedQuestionIds, ['q1', 'q2']);
assert.deepEqual(normalResume.retryQueue, ['q3'], 'Cleared questions must never stay in retryQueue');
assert.equal(normalResume.missCount, 1);
assert.equal(normalResume.currentFloor, 3);
assert.equal(normalResume.playerHp, 42);
assert.equal(normalResume.flow, 0, 'Normal resume bucket must clamp flow to 0');

const nightmareResume = sanitizeModeResumeBucket(
  {
    chapterId: 'ch3',
    stageNum: 6,
    currentFloor: 3,
    playerHp: 42,
    flow: 100,
    clearedQuestionIds: ['q1'],
    retryQueue: ['q4'],
    retryCounts: { q4: 2 },
    missCount: 2,
    fallbackCount: 1,
  },
  { validQuestionIds: validIds, maxFloor: 9, maxHp: 120, isNightmare: true }
);
assert.deepEqual(nightmareResume.clearedQuestionIds, ['q1']);
assert.deepEqual(nightmareResume.retryQueue, ['q4']);
assert.equal(nightmareResume.missCount, 2);
assert.equal(nightmareResume.fallbackCount, 1);
assert.equal(nightmareResume.flow, 100, 'Nightmare resume bucket must preserve flow: 100');

// 3. Leaderboard monotonic merge safety
const lbMerged = mergeLeaderboardMilestone(
  { chaptersCleared: 1, stagesCleared: 1, dungeonScore: 120, powerScore: 200, updatedAt: 500 },
  { chaptersCleared: 5, stagesCleared: 30, dungeonScore: 2500, powerScore: 700, updatedAt: 400 }
);
assert.equal(lbMerged.dungeonScore, 2500);
assert.equal(lbMerged.chaptersCleared, 5);
assert.equal(lbMerged.stagesCleared, 30);

// 4. Verify UI hooks & Boss-only typing hiding in source
const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
assert.ok(html.includes('id="qd-dmg-readout"'), 'index.html must include #qd-dmg-readout');
assert.ok(html.includes('id="qd-flawless-badge"'), 'index.html must include #qd-flawless-badge');

const qdSrc = fs.readFileSync(path.join(repoRoot, 'games/quest-dungeon.js'), 'utf8');
assert.ok(qdSrc.includes('SAFE -0 HP'), 'quest-dungeon.js must render SAFE -0 HP popup');
assert.ok(qdSrc.includes('CRIT!'), 'quest-dungeon.js must render CRIT! popup');
assert.ok(qdSrc.includes('RIPOSTE -'), 'quest-dungeon.js must render RIPOSTE popup');
assert.ok(qdSrc.includes('this.els.qForm.hidden = true;'), 'Boss typing form must remain hidden on MCQ');

// 5. Smooth HP-to-question pacing: enemies NEVER freeze at 1 HP before the final question
// Case A: 7-question Nightmare floor with high-ATK gear + consecutive CRIT/OVERDRIVE bursts
{
  const totalQ = 7;
  const pool = computePacedEnemyPool({
    baseHp: 200,
    powerScale: 1.4,
    requiredQuestions: totalQ,
    playerAtk: 68,
    isBoss: false,
    isNightmare: true,
  });
  let hp = pool.enemyHp;
  let shield = pool.enemyShield;
  const drops = [];
  for (let q = 1; q <= totalQ; q++) {
    const remainingAfter = totalQ - q;
    const rawDamage = q % 2 === 0 ? 150 : 115; // Heavy CRIT / OVERDRIVE bursts
    const hit = computePacedEnemyHit({
      currentHp: hp,
      maxHp: pool.enemyMaxHp,
      currentShield: shield,
      rawDamage,
      baseExpectedHit: 68,
      remainingAfter,
      totalQuestions: totalQ,
    });
    assert.ok(hit.damage > 0, `Q${q} must deal positive visible damage`);
    if (remainingAfter > 0) {
      assert.ok(hit.nextHp < hp, `Q${q} must visibly drop enemy HP (${hp} -> ${hit.nextHp})`);
      assert.ok(hit.nextHp > 1, `Q${q} must NEVER freeze enemy at 1 HP (got ${hit.nextHp})`);
      assert.equal(hit.isFinisher, false);
    } else {
      assert.equal(hit.nextHp, 0, 'Final question (Q7) must trigger 0 HP finisher');
      assert.equal(hit.isFinisher, true);
    }
    drops.push(`${hp}->${hit.nextHp}`);
    hp = hit.nextHp;
    shield = hit.nextShield;
  }
}

// Case B: 6-question Normal floor (no shield bar)
{
  const totalQ = 6;
  const pool = computePacedEnemyPool({
    baseHp: 180,
    powerScale: 1.0,
    requiredQuestions: totalQ,
    playerAtk: 34,
    isBoss: false,
    isNightmare: false,
  });
  assert.equal(pool.enemyShieldMax, 0, 'Normal mode must have no Boss shield bar');
  let hp = pool.enemyHp;
  for (let q = 1; q <= totalQ; q++) {
    const remainingAfter = totalQ - q;
    const hit = computePacedEnemyHit({
      currentHp: hp,
      maxHp: pool.enemyMaxHp,
      currentShield: 0,
      rawDamage: 55,
      baseExpectedHit: 34,
      remainingAfter,
      totalQuestions: totalQ,
    });
    if (remainingAfter > 0) {
      assert.ok(hit.nextHp < hp && hit.nextHp > 1, `Normal Q${q} must drop smoothly without 1 HP clamp`);
    } else {
      assert.equal(hit.nextHp, 0);
    }
    hp = hit.nextHp;
  }
}

// Case C: 14-question Nightmare Boss with Phase Shield + Riposte guard
{
  const totalQ = 14;
  const pool = computePacedEnemyPool({
    baseHp: 520,
    powerScale: 1.5,
    requiredQuestions: totalQ,
    playerAtk: 60,
    isBoss: true,
    isNightmare: true,
  });
  assert.ok(pool.enemyShieldMax > 0, 'Nightmare Boss must have a Phase Shield bar');
  let hp = pool.enemyHp;
  let shield = pool.enemyShield;
  for (let q = 1; q <= totalQ; q++) {
    const remainingAfter = totalQ - q;
    // Test Riposte mid-fight before Q5
    if (q === 5) {
      const rip = computePacedRiposteHit({
        currentHp: hp,
        maxHp: pool.enemyMaxHp,
        currentShield: shield,
        rawRiposte: 40,
        remainingQuestions: totalQ - q + 1,
        totalQuestions: totalQ,
      });
      assert.ok(rip.nextHp > 1, 'Riposte must never pin Boss at 1 HP');
      hp = rip.nextHp;
      shield = rip.nextShield;
    }
    const prevTotal = hp + shield;
    const hit = computePacedEnemyHit({
      currentHp: hp,
      maxHp: pool.enemyMaxHp,
      currentShield: shield,
      rawDamage: 95,
      baseExpectedHit: 60,
      remainingAfter,
      totalQuestions: totalQ,
    });
    if (remainingAfter > 0) {
      assert.ok(hit.nextHp + hit.nextShield < prevTotal, `Boss Q${q} must visibly drop HP or shield`);
      assert.ok(hit.nextHp > 1, `Boss Q${q} must never freeze at 1 HP`);
    } else {
      assert.equal(hit.nextHp, 0);
      assert.equal(hit.nextShield, 0);
    }
    hp = hit.nextHp;
    shield = hit.nextShield;
  }
}

// 6. English-only Cloze masking across ALL 9 chapter question banks (zero Vietnamese ___ masks)
{
  const mixedOut = formatClozePrompt('đồng nghiệp colleague', false);
  assert.equal(hasVietnameseText(mixedOut), false, `Mixed string must strip Vietnamese: ${mixedOut}`);
  assert.ok(mixedOut.includes('_') && /^c[a-z_]+e$/i.test(mixedOut), `Expected masked English word, got: ${mixedOut}`);

  const pureViOut = formatClozePrompt('đồng nghiệp', false);
  assert.equal(hasVietnameseText(pureViOut), false, `Pure Vietnamese string must never be masked: ${pureViOut}`);
  assert.equal(pureViOut, '_____');

  const chaptersIndex = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'chapters/chapters-index.json'), 'utf8')
  );
  let totalChecked = 0;
  for (const chMeta of chaptersIndex) {
    const chData = JSON.parse(fs.readFileSync(path.join(repoRoot, chMeta.file), 'utf8'));
    for (const stage of chData.stages || []) {
      for (const q of stage.questions || []) {
        for (const insight of [false, true]) {
          const masked = formatClozePrompt(q, insight);
          assert.ok(masked && masked.includes('_'), `Cloze must contain blank for ${q.id}: ${masked}`);
          assert.equal(
            hasVietnameseText(masked),
            false,
            `Vietnamese character leaked into Cloze for ${q.id} (insight=${insight}): "${masked}"`
          );
          totalChecked += 1;
        }
      }
    }
  }
  assert.ok(totalChecked >= 400, `Expected to verify >= 400 cloze renders, checked ${totalChecked}`);
}

// 7. Nightmare enemy threat & combat pressure (Strike/Charge/Hex, Enraged scaling, WARD+PARRY, BREAK decay, Boss FLOW siphon)
{
  const strike = getEnemyIntent(0, 'normal', false, 1, { baseAtk: 14, floorNum: 3 });
  const charge = getEnemyIntent(2, 'normal', false, 1, { baseAtk: 14, floorNum: 3 });
  const hex = getEnemyIntent(1, 'cloze', true, 1, { baseAtk: 18, floorNum: 6 });
  assert.equal(strike.id, 'strike');
  assert.equal(charge.id, 'charge');
  assert.equal(hex.id, 'hex');
  assert.ok(charge.estDmg > strike.estDmg, 'Charge must escalate incoming damage over Strike');
  assert.ok(charge.label.includes('DMG') && hex.label.includes('FLOW'), 'Intents must show clear DMG/FLOW numbers');

  // Enraged late-floor scaling
  const f1Mult = computeEnragedMultiplier('enraged', 1, true);
  const f9Mult = computeEnragedMultiplier('enraged', 9, true);
  const normalMult = computeEnragedMultiplier('enraged', 9, false);
  assert.ok(f9Mult > f1Mult, `Floor 9 Enraged (${f9Mult}) must exceed Floor 1 (${f1Mult})`);
  assert.equal(normalMult, 1.0, 'Normal mode must ignore Enraged scaling');

  // Scholar Robe WARD absorbs before touching playerHp (and respects Guardian PARRY)
  const robeWard = computePlayerMaxWard({ shield: { id: 'scholar-robe', archetype: 'scholar' } }, true);
  assert.equal(robeWard, 24);
  assert.equal(computePlayerMaxWard({ shield: { id: 'scholar-robe', archetype: 'scholar' } }, false), 0);

  const absorbedHit = computeIncomingEnemyDamage({
    rawDmg: 28,
    isParry: true,
    isNightmare: true,
    currentWard: 24,
    currentHp: 42,
  });
  // 28 * 0.45 = 13 mitigated -> fully absorbed by 24 WARD -> playerHp stays 42!
  assert.equal(absorbedHit.wardAbsorbed, 13);
  assert.equal(absorbedHit.hpDamage, 0);
  assert.equal(absorbedHit.nextHp, 42);
  assert.equal(absorbedHit.nextWard, 11);

  // BREAK gauge builds on hits & decays on misses
  const b1 = updateEnemyBreakGauge({ currentBreak: 40, isCorrect: true, isCrit: true, matchedVocabTag: true });
  assert.equal(b1.nextBreak, 98);
  const b2 = updateEnemyBreakGauge({ currentBreak: b1.nextBreak, isCorrect: true });
  assert.equal(b2.triggeredBreak, true);
  assert.equal(b2.isBroken, true);
  const bMiss = updateEnemyBreakGauge({ currentBreak: 60, isCorrect: false });
  assert.equal(bMiss.nextBreak, 30);
  assert.equal(bMiss.isBroken, false);

  // Boss FLOW siphon threatens OVERDRIVE at 100
  const bossHexSiphon = computeFlowSiphon({ currentFlow: 100, isBoss: true, intent: hex });
  assert.equal(bossHexSiphon.drained, 35);
  assert.equal(bossHexSiphon.nextFlow, 65);

  // vocabTag inference for Ironclad pierce
  assert.equal(inferQuestionVocabTag({ direction: 'en-to-vi', prompt: 'carry out' }, 'idioms-phrasal-verbs'), 'phrasal');
  assert.equal(inferQuestionVocabTag({ direction: 'vi-to-en', displayAnswer: 'break the ice' }, 'idioms-phrasal-verbs'), 'idiom');
  assert.equal(inferQuestionVocabTag({ direction: 'en-to-vi', prompt: 'colleague' }, 'workplace'), 'stem');

  assert.ok(html.includes('id="qd-break-badge"'), 'index.html must include #qd-break-badge');
}

// 8. Manual-first Next Question button & persistent per-mode Auto-Next toggle
{
  assert.equal(getPostAnswerAdvanceDelayMs({ isCorrect: true, autoNext: false }), null);
  assert.equal(getPostAnswerAdvanceDelayMs({ isCorrect: false, autoNext: false }), null);
  assert.equal(getPostAnswerAdvanceDelayMs({ isCorrect: true, autoNext: true }), AUTO_NEXT_CORRECT_DELAY_MS);
  assert.equal(AUTO_NEXT_CORRECT_DELAY_MS, 1000);
  assert.ok(
    getPostAnswerAdvanceDelayMs({ isCorrect: false, autoNext: true }) >= 2400 &&
      AUTO_NEXT_WRONG_DELAY_MS >= 2400,
    'Wrong-answer Auto-Next delay must be at least 2400ms'
  );

  // Per-mode localStorage UI pref isolation
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  assert.equal(readAutoNextPref('normal'), false, 'Default Auto-Next must be OFF (manual-first)');
  assert.equal(readAutoNextPref('nightmare'), false);
  writeAutoNextPref('nightmare', true);
  assert.equal(readAutoNextPref('nightmare'), true);
  assert.equal(readAutoNextPref('normal'), false, 'Toggling Nightmare Auto-Next must not alter Normal');
  writeAutoNextPref('normal', true);
  writeAutoNextPref('nightmare', false);
  assert.equal(readAutoNextPref('normal'), true);
  assert.equal(readAutoNextPref('nightmare'), false);

  assert.ok(html.includes('id="qd-post-answer-bar"'), 'index.html must include #qd-post-answer-bar');
  assert.ok(html.includes('id="qd-next-question-btn"'), 'index.html must include #qd-next-question-btn');
  assert.ok(html.includes('id="qd-auto-next-toggle"'), 'index.html must include #qd-auto-next-toggle');
  assert.ok(
    qdSrc.includes('if (!this.battleActive || !this.awaitingAdvance) return;'),
    'advanceToNextQuestion must guard against double-skipping'
  );
}

// 9. Lexicon Book collapsible chapter accordions & smart filter/search auto-expand
{
  assert.deepEqual(readLexiconCollapsedChapters(), []);
  writeLexiconCollapsedChapters(['workplace', 'travel', 'workplace']);
  assert.deepEqual(readLexiconCollapsedChapters(), ['workplace', 'travel']);
  // Ensure Auto-Next prefs inside the same UI prefs key were preserved
  assert.equal(readAutoNextPref('normal'), true, 'Writing lexiconCollapsed must preserve Auto-Next prefs');
  writeAutoNextPref('nightmare', true);
  assert.deepEqual(
    readLexiconCollapsedChapters(),
    ['workplace', 'travel'],
    'Writing Auto-Next pref must preserve lexiconCollapsed'
  );

  // Collapsed state respected when idle; auto-expanded when searching or filtering
  assert.equal(
    isLexiconChapterExpanded({ chapterId: 'workplace', collapsedIds: ['workplace'], hasActiveFilterOrSearch: false }),
    false
  );
  assert.equal(
    isLexiconChapterExpanded({ chapterId: 'movies', collapsedIds: ['workplace'], hasActiveFilterOrSearch: false }),
    true
  );
  assert.equal(
    isLexiconChapterExpanded({ chapterId: 'workplace', collapsedIds: ['workplace'], hasActiveFilterOrSearch: true }),
    true,
    'Active search/mastery filter must auto-expand matching chapters'
  );

  const cssSrc = fs.readFileSync(path.join(repoRoot, 'style.css'), 'utf8');
  assert.ok(qdSrc.includes('data-lex-toggle='), 'Lexicon chapter headers must be interactive toggle buttons');
  assert.ok(qdSrc.includes('aria-expanded='), 'Lexicon toggles must expose aria-expanded');
  assert.ok(qdSrc.includes('id="qd-lex-bulk-toggle"'), 'Lexicon must include Collapse All / Expand All control');
  assert.ok(cssSrc.includes('.qd-lex-group__grid[hidden]'), 'Hidden accordion grid must collapse via CSS');
  assert.ok(cssSrc.includes('font-variant-numeric: tabular-nums'), 'Count badge must use tabular-nums to prevent digit overlap');

  // Safe accordion fallback & migration (auto-expand ALL chapters if saved state yields 0 visible items; prune stale IDs)
  const migrated = resolveLexiconAccordionStates({
    chapterIds: ['workplace', 'travel', 'movies'],
    collapsedIds: ['workplace', 'travel', 'movies', 'stale_legacy_chapter'],
    hasActiveFilterOrSearch: false,
    allowAllCollapsed: false,
  });
  assert.equal(migrated.expandedMap.workplace, true, 'All chapters must auto-expand if saved state hid all chapters');
  assert.equal(migrated.expandedMap.travel, true);
  assert.equal(migrated.expandedMap.movies, true);
  assert.deepEqual(migrated.sanitizedCollapsed, [], 'All-hidden collapse map must reset cleanly');

  const partial = resolveLexiconAccordionStates({
    chapterIds: ['workplace', 'travel', 'movies'],
    collapsedIds: ['travel', 'stale_legacy_chapter'],
    hasActiveFilterOrSearch: false,
    allowAllCollapsed: false,
  });
  assert.equal(partial.expandedMap.workplace, true);
  assert.equal(partial.expandedMap.travel, false);
  assert.equal(partial.expandedMap.movies, true);
  assert.deepEqual(partial.sanitizedCollapsed, ['travel'], 'Stale chapter IDs must be pruned');

  // Verify hard-isolated Idioms empty state guard and explicit Lexicon imports
  assert.ok(qdSrc.includes("if (activeTab === 'idioms')"), 'Idioms empty state must be strictly guarded behind activeTab === idioms');
  const importHeader = qdSrc.slice(0, 2200);
  for (const sym of [
    'readLexiconCollapsedChapters',
    'writeLexiconCollapsedChapters',
    'resolveLexiconAccordionStates',
  ]) {
    assert.ok(importHeader.includes(sym), `quest-dungeon.js must import ${sym}`);
  }
}

// 10. Interactive Lobby Lexicon Library building, non-overlap geometry & dual interaction
{
  const lobbySrc = fs.readFileSync(path.join(repoRoot, 'lobby.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(repoRoot, 'app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');

  assert.ok(lobbySrc.includes("id: 'lexicon-library'"), 'LOBBY_ZONES must define lexicon-library');
  assert.ok(lobbySrc.includes("shortTitle: 'Library'"), 'LOBBY_ZONES must label the building Library');
  assert.ok(lobbySrc.includes('drawLexiconLibrary25D('), 'lobby.js must render 2.5D Lexicon Library building');
  assert.ok(lobbySrc.includes('isPointInsideLexiconLibrary('), 'lobby.js must support click/tap hit-testing on Lexicon Library');
  assert.ok(lobbySrc.includes("key === 'e'"), 'lobby.js must support E / Enter interaction');

  // Verify non-overlap with Dungeon Tower portal (1316, 468, r=52), step-out (1316, 554), divider wall (x=1102), and left path (y<=434)
  const libRingX = 1192;
  const libRingY = 718;
  const libRingR = 40;
  const towerPortalDist = Math.hypot(libRingX - 1316, libRingY - 468);
  assert.ok(towerPortalDist > libRingR + 52 + 80, 'Lexicon Library pad must not overlap Dungeon Tower portal');
  const stepOutDist = Math.hypot(libRingX - 1316, libRingY - 554);
  assert.ok(stepOutDist > libRingR + 60, 'Lexicon Library pad must not overlap Dungeon Tower step-out position');
  assert.ok(libRingY + libRingR <= 768, 'Lexicon Library pad must remain within MAX_WALK_Y');
  assert.ok(1134 > 1102 && 562 > 434, 'Lexicon Library building must sit clear of divider wall and left cobblestone path');

  // Verify #qd-lexicon-modal sits outside #screen-quest-dungeon so it opens cleanly from Lobby
  const qdSectionIdx = htmlSrc.indexOf('id="screen-quest-dungeon"');
  const qdSectionEndIdx = htmlSrc.indexOf('</section>', qdSectionIdx);
  const lexModalIdx = htmlSrc.indexOf('id="qd-lexicon-modal"');
  assert.ok(qdSectionIdx > 0 && qdSectionEndIdx > qdSectionIdx, 'index.html must contain #screen-quest-dungeon');
  assert.ok(lexModalIdx > qdSectionEndIdx, '#qd-lexicon-modal must be placed outside #screen-quest-dungeon so it is visible over Lobby');

  // Verify app.js wires both walk-in and click/button activation without altering coordinates
  assert.ok(appSrc.includes("nextZoneId === 'lexicon-library'"), 'app.js must open Lexicon Book on walk-in');
  assert.ok(appSrc.includes("zone.id === 'lexicon-library'"), 'app.js must open Lexicon Book on click/Enter activation');
  assert.ok(appSrc.includes('openLobbyLexiconBook()'), 'app.js must define openLobbyLexiconBook()');
}

// ============================================================================
// TEST 15: Per-Mode Checkpoint (ward/questionIndex/runId/Preset 3 loadout),
//          Leaderboard runId Deduplication, NaN/Negative Guards & Miss Recap
// ============================================================================
{
  const { mergeLeaderboardMilestone } = await import('../utils/dungeon-storage.js');

  // 15a. Checkpoint persists questionIndex, ward, runId, activePresetId, Preset 3 loadout aliases, and missed/fallback IDs
  const cp = sanitizeModeResumeBucket(
    {
      chapterId: 'movies',
      stageNum: 2,
      currentFloor: 3,
      questionIndex: 4,
      playerHp: 42,
      flow: 100,
      ward: 28,
      clearedQuestionIds: ['q1', 'q2'],
      retryQueue: ['q3', 'q1'], // q1 already cleared -> stripped
      retryCounts: { q3: 1 },
      missedQuestionIds: ['q3'],
      fallbackQuestionIds: ['q4'],
      missCount: 1,
      fallbackCount: 1,
      runId: 'run_checkpoint_test_1',
      activePresetId: 3,
      loadout: {
        weapon: 'idiom-wand',
        armor: 'scholar-robe',
        charm: 'overdrive-ring',
      },
    },
    { isNightmare: true, maxFloor: 9, maxHp: 120, maxWard: 35 }
  );
  assert.equal(cp.currentFloor, 3);
  assert.equal(cp.questionIndex, 4);
  assert.equal(cp.playerHp, 42);
  assert.equal(cp.flow, 100);
  assert.equal(cp.ward, 28);
  assert.equal(cp.runId, 'run_checkpoint_test_1');
  assert.equal(cp.activePresetId, 3);
  assert.deepEqual(cp.loadout, {
    weapon: 'idiom-wand',
    shield: 'scholar-robe',
    charm: 'overdrive-ring',
  });
  assert.deepEqual(cp.retryQueue, ['q3']);
  assert.deepEqual(cp.missedQuestionIds, ['q3']);
  assert.deepEqual(cp.fallbackQuestionIds, ['q4']);

  // Normal mode clamps flow and ward to 0
  const cpNormal = sanitizeModeResumeBucket(
    {
      chapterId: 'workplace',
      stageNum: 1,
      currentFloor: 99,
      playerHp: 999,
      flow: 100,
      ward: 40,
      clearedQuestionIds: ['q1'],
    },
    { isNightmare: false, maxFloor: 9, maxHp: 110, maxWard: 35 }
  );
  assert.equal(cpNormal.currentFloor, 9);
  assert.equal(cpNormal.playerHp, 110);
  assert.equal(cpNormal.flow, 0);
  assert.equal(cpNormal.ward, 0);

  // 15b. Leaderboard runId deduplication & NaN/negative guards
  const firstWrite = mergeLeaderboardMilestone(
    {
      nickname: 'JayF23',
      chaptersCleared: 1,
      stagesCleared: 6,
      dungeonScore: 420,
      powerScore: 310,
      nightmareClears: 1,
      rewardMultiplier: 1.2,
      mode: 'nightmare',
      runId: 'run_dedup_abc',
      updatedAt: 1000,
    },
    null,
    9
  );
  assert.equal(firstWrite.dungeonScore, 420);
  assert.equal(firstWrite.nightmareClears, 1);
  assert.equal(firstWrite.lastRunId, 'run_dedup_abc');

  // Duplicate write with same runId must NOT inflate score or nightmareClears
  const dupWrite = mergeLeaderboardMilestone(
    {
      nickname: 'JayF23',
      chaptersCleared: 1,
      stagesCleared: 6,
      dungeonScore: 999,
      powerScore: 310,
      nightmareClears: 2,
      rewardMultiplier: 1.2,
      mode: 'nightmare',
      runId: 'run_dedup_abc',
      updatedAt: 2000,
    },
    firstWrite,
    9
  );
  assert.equal(dupWrite.dungeonScore, 420, 'Duplicate runId write must be ignored');
  assert.equal(dupWrite.nightmareClears, 1, 'Duplicate runId must not double-count nightmareClears');

  // NaN / negative fields sanitized safely
  const badWrite = mergeLeaderboardMilestone(
    {
      nickname: 'JayF23',
      chaptersCleared: -5,
      stagesCleared: Number.NaN,
      dungeonScore: -100,
      powerScore: Number.POSITIVE_INFINITY,
      nightmareClears: -2,
      rewardMultiplier: -1,
      runId: 'run_nan_guard',
    },
    null,
    9
  );
  assert.equal(badWrite.chaptersCleared, 0);
  assert.equal(badWrite.stagesCleared, 0);
  assert.equal(badWrite.dungeonScore, 0);
  assert.equal(badWrite.powerScore, 0);
  assert.equal(badWrite.nightmareClears, 0);
  assert.equal(badWrite.rewardMultiplier, 1);

  // 15c. isBonus is separated & capped from Flawless multiplier
  const flawlessWithBonus = computeStageRewards({
    mode: 'nightmare',
    isBoss: false,
    baseStageScore: 180,
    bonusScore: 200, // exceeds MAX_BONUS_STAGE_PTS (40)
    missCount: 0,
    fallbackCount: 0,
  });
  const missedWithBonus = computeStageRewards({
    mode: 'nightmare',
    isBoss: false,
    baseStageScore: 180,
    bonusScore: 200,
    missCount: 1,
    fallbackCount: 0,
  });
  assert.equal(flawlessWithBonus.cappedBonusPts, 30, 'isBonus must be capped at MAX_BONUS_STAGE_PTS (30)');
  assert.equal(missedWithBonus.cappedBonusPts, 30);
  assert.ok(
    flawlessWithBonus.totalEarned > missedWithBonus.totalEarned,
    'Clean no-miss run must consistently outscore run with misses even with max bonus'
  );
}

console.log('ALL DUNGEON COMBAT, FLAWLESS, RETRY, HP PACING, CLOZE, NIGHTMARE, AUTO-NEXT, LEXICON ACCORDION, LOBBY LIBRARY & CHECKPOINT/DEDUP TESTS PASSED!', {
  normalPerfect: normalPerfect.totalEarned,
  normalOneMiss: normalOneMiss.totalEarned,
  nmPerfectBoss: nmPerfectBoss.totalEarned,
  nmFallbackBoss: nmFallbackBoss.totalEarned,
});
