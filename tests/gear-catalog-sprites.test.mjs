import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  RARITY_META,
  KNOWN_ITEM_SPRITES,
  resolveItemSpriteUrl,
  resolveItemVisual,
} from '../utils/character-renderer.js';
import {
  DEFAULT_LOCAL_PRESETS,
  LEGACY_FALLBACK_ITEMS,
  enrichItemMetadata,
  resolveFallbackItem,
  sanitizeDemoResume,
  sanitizeModeResumeBucket,
} from '../utils/dungeon-builds.js';
import { mergeLeaderboardMilestone } from '../utils/dungeon-storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

// 1. Validate expanded items-data.json catalog
const itemsRaw = JSON.parse(fs.readFileSync(path.join(repoRoot, 'items-data.json'), 'utf8'));
assert.ok(Array.isArray(itemsRaw), 'items-data.json must be an array');
assert.ok(itemsRaw.length >= 27, `Expected >= 27 items (15 original + 12+ new), got ${itemsRaw.length}`);

const slotCounts = { weapon: 0, armor: 0, charm: 0 };
const archCounts = { striker: 0, guardian: 0, scholar: 0 };
const rarityCounts = { common: 0, rare: 0, epic: 0, legendary: 0, relic: 0 };
const vocabCounts = { stem: 0, collocation: 0, phrasal: 0, idiom: 0 };
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

for (const item of itemsRaw) {
  assert.ok(item.id && item.name, `Item missing id/name: ${JSON.stringify(item)}`);
  assert.ok(['weapon', 'armor', 'shield', 'charm'].includes(item.slot), `Invalid slot: ${item.slot}`);
  assert.ok(['striker', 'guardian', 'scholar'].includes(item.archetype), `Invalid archetype: ${item.archetype}`);
  assert.ok(['common', 'rare', 'epic', 'legendary', 'relic'].includes(item.rarity), `Invalid rarity: ${item.rarity}`);
  assert.ok(['stem', 'collocation', 'phrasal', 'idiom'].includes(item.vocabTag), `Invalid vocabTag: ${item.vocabTag}`);
  assert.ok(
    typeof item.sprite === 'string' && /^assets\/items\/(weapons|armors|charms)\/[a-z0-9_-]+\.png$/.test(item.sprite),
    `Invalid sprite path for ${item.id}: ${item.sprite}`
  );

  // Verify PNG exists on disk and has valid PNG header
  const fullPath = path.join(repoRoot, item.sprite);
  assert.ok(fs.existsSync(fullPath), `Missing sprite file on disk: ${item.sprite}`);
  const buf = fs.readFileSync(fullPath);
  assert.ok(buf.subarray(0, 8).equals(PNG_SIG), `Invalid PNG signature: ${item.sprite}`);

  // Verify character-renderer resolves it cleanly
  const resolvedUrl = resolveItemSpriteUrl(item);
  assert.equal(resolvedUrl, `./${item.sprite}`, `resolveItemSpriteUrl mismatch for ${item.id}`);
  assert.ok(KNOWN_ITEM_SPRITES.has(resolvedUrl), `Sprite not in KNOWN_ITEM_SPRITES: ${resolvedUrl}`);

  const normalizedSlot = item.slot === 'shield' ? 'armor' : item.slot;
  slotCounts[normalizedSlot] += 1;
  archCounts[item.archetype] += 1;
  rarityCounts[item.rarity] += 1;
  vocabCounts[item.vocabTag] += 1;
}

assert.ok(slotCounts.weapon >= 9 && slotCounts.armor >= 9 && slotCounts.charm >= 9, `Unbalanced slots: ${JSON.stringify(slotCounts)}`);
assert.ok(archCounts.striker >= 8 && archCounts.guardian >= 8 && archCounts.scholar >= 8, `Unbalanced archetypes: ${JSON.stringify(archCounts)}`);
assert.ok(rarityCounts.common >= 4 && rarityCounts.rare >= 4 && rarityCounts.epic >= 4 && rarityCounts.relic >= 3, `Unbalanced rarities: ${JSON.stringify(rarityCounts)}`);
assert.ok(vocabCounts.stem >= 4 && vocabCounts.collocation >= 4 && vocabCounts.phrasal >= 4 && vocabCounts.idiom >= 4, `Unbalanced vocabTags: ${JSON.stringify(vocabCounts)}`);

// 2. Verify zero .aseprite files under assets/
function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}
const allAssets = walkFiles(path.join(repoRoot, 'assets'));
assert.equal(allAssets.filter((f) => f.endsWith('.aseprite')).length, 0, 'No .aseprite files allowed');

// 3. Verify RARITY_META includes relic & safe fallback resolver never returns bogus 404 paths
assert.ok(RARITY_META.relic && RARITY_META.relic.label === 'Relic', 'RARITY_META.relic must exist');

const missingVisual = resolveItemVisual({ id: 'unknown_ghost_item', slot: 'weapon', sprite: 'assets/items/weapons/does_not_exist.png' });
assert.equal(missingVisual.spriteUrl, null, 'Unknown/missing sprite path must NOT be returned (prevents 404)');
assert.equal(missingVisual.fallbackIcon, '⚔️', 'Missing weapon sprite must fall back to weapon icon');
assert.equal(missingVisual.isFallback, true);

const nullVisual = resolveItemVisual(null);
assert.equal(nullVisual.spriteUrl, null);
assert.equal(nullVisual.fallbackIcon, '🎒');

const fallbackUnknown = resolveFallbackItem('legacy_mystery_ring', 'charm');
assert.ok(fallbackUnknown && resolveItemSpriteUrl(fallbackUnknown)?.startsWith('./assets/items/charms/'), 'resolveFallbackItem must resolve to a valid bundled sprite');

// 4. Verify Preset 3 (idiom-wand, scholar-robe, overdrive-ring)
const preset3 = DEFAULT_LOCAL_PRESETS.find((p) => p.id === 3);
assert.ok(preset3, 'Preset 3 must exist');
assert.equal(preset3.weapon, 'idiom-wand');
assert.equal(preset3.armor, 'scholar-robe');
assert.equal(preset3.shield, 'scholar-robe');
assert.equal(preset3.charm, 'overdrive-ring');
for (const id of ['idiom-wand', 'scholar-robe', 'overdrive-ring']) {
  const item = enrichItemMetadata(LEGACY_FALLBACK_ITEMS[id]);
  assert.ok(resolveItemSpriteUrl(item)?.startsWith('./assets/items/'), `Preset 3 item ${id} must resolve to assets/items/`);
}

// 5. Verify clamped resume snapshots across isolated normal vs nightmare buckets
const demoSnap = sanitizeDemoResume({ currentFloor: 3, playerHp: 42, flow: 100 }, { maxFloor: 9, maxHp: 120 });
assert.deepEqual(demoSnap, { currentFloor: 3, playerHp: 42, flow: 100 });

const normalBucket = sanitizeModeResumeBucket(
  { chapterId: 'ch3', stageNum: 2, currentFloor: 3, playerHp: 42, flow: 100, answeredCorrectIds: ['q1'] },
  { maxFloor: 9, maxHp: 120, isNightmare: false }
);
const nightmareBucket = sanitizeModeResumeBucket(
  { chapterId: 'ch3', stageNum: 2, currentFloor: 3, playerHp: 42, flow: 100, answeredCorrectIds: ['q1'] },
  { maxFloor: 9, maxHp: 120, isNightmare: true }
);
assert.equal(normalBucket.currentFloor, 3);
assert.equal(normalBucket.playerHp, 42);
assert.equal(normalBucket.flow, 0, 'Normal bucket must clamp flow to 0');
assert.equal(nightmareBucket.currentFloor, 3);
assert.equal(nightmareBucket.playerHp, 42);
assert.equal(nightmareBucket.flow, 100, 'Nightmare bucket must preserve flow: 100');

// 6. Verify dungeonLeaderboard monotonic merge never overwrites higher existing entries
const mergedLb = mergeLeaderboardMilestone(
  { chaptersCleared: 1, stagesCleared: 2, dungeonScore: 50, powerScore: 100, updatedAt: 200 },
  { chaptersCleared: 9, stagesCleared: 54, dungeonScore: 9999, powerScore: 850, completedAll: true, updatedAt: 100 }
);
assert.equal(mergedLb.chaptersCleared, 9);
assert.equal(mergedLb.stagesCleared, 54);
assert.equal(mergedLb.dungeonScore, 9999);
assert.equal(mergedLb.completedAll, true);

console.log('ALL GEAR CATALOG, TINY SWORDS SPRITE, FALLBACK & ISOLATION TESTS PASSED!', {
  totalItems: itemsRaw.length,
  slotCounts,
  archCounts,
  rarityCounts,
  vocabCounts,
});
