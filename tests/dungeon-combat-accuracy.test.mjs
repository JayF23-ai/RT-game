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

console.log('ALL DUNGEON COMBAT, FLAWLESS ACCURACY, RETRY QUEUE, HP PACING & ENGLISH CLOZE TESTS PASSED!', {
  normalPerfect: normalPerfect.totalEarned,
  normalOneMiss: normalOneMiss.totalEarned,
  nmPerfectBoss: nmPerfectBoss.totalEarned,
  nmFallbackBoss: nmFallbackBoss.totalEarned,
});
