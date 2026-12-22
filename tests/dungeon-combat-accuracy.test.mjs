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

console.log('ALL DUNGEON COMBAT, FLAWLESS ACCURACY & RETRY QUEUE TESTS PASSED!', {
  normalPerfect: normalPerfect.totalEarned,
  normalOneMiss: normalOneMiss.totalEarned,
  nmPerfectBoss: nmPerfectBoss.totalEarned,
  nmFallbackBoss: nmFallbackBoss.totalEarned,
});
