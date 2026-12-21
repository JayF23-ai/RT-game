// Quick verification suite for Word Chain dictionary validation
// Run with: node tests/word-validator.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  EnglishWordValidator,
  VALIDATION_STATUS,
  CACHE_STORAGE_KEY,
  normalizeEnglishWord,
} from '../utils/word-validator.js';
import { COMMON_ENGLISH_WORDS } from '../utils/common-english-words.js';
import { getWordStem } from '../games/word-chain.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

async function runTests() {
  const storage = createMemoryStorage();
  const vocabData = JSON.parse(fs.readFileSync(new URL('../vocab-data.json', import.meta.url), 'utf8'));

  // 1. Common fallback list includes tight and everyday adjectives/verbs/nouns
  assert.ok(COMMON_ENGLISH_WORDS.has('tight'), 'COMMON_ENGLISH_WORDS must include "tight"');
  assert.ok(COMMON_ENGLISH_WORDS.size >= 1000, `Expected >= 1000 common words, got ${COMMON_ENGLISH_WORDS.size}`);

  // 2. Local validation for "tight" + casing/whitespace normalization without network call
  let fetchCalled = 0;
  const localValidator = new EnglishWordValidator({
    storage,
    fetchImpl: async () => {
      fetchCalled += 1;
      throw new Error('Should not call network for local words');
    },
  });
  localValidator.registerKnownWords(vocabData.map((v) => v.word));

  const resTight = await localValidator.validateWord('tight');
  assert.equal(resTight.valid, true);
  assert.equal(resTight.word, 'tight');
  assert.equal(resTight.status, VALIDATION_STATUS.VALID_LOCAL);
  assert.equal(fetchCalled, 0);

  const resCaseSpace = await localValidator.validateWord('  TiGhT \n\t ');
  assert.equal(resCaseSpace.valid, true);
  assert.equal(resCaseSpace.word, 'tight');
  assert.equal(resCaseSpace.status, VALIDATION_STATUS.VALID_LOCAL);
  assert.equal(fetchCalled, 0);

  // Local vocab-data.json word (preserving Vietnamese definitions in vocabData)
  const appleEntry = vocabData.find((v) => v.word === 'apple');
  assert.equal(appleEntry?.meaning, 'quả táo');
  const resApple = await localValidator.validateWord('APPLE');
  assert.equal(resApple.valid, true);
  assert.equal(resApple.status, VALIDATION_STATUS.VALID_LOCAL);
  assert.equal(resApple.source, 'vocab');

  // 3. Exact duplicate and stem duplicate return status: 'duplicate'
  const used = new Set(['tight', 'run']);
  const resDup = await localValidator.validateWord('TIGHT', {
    usedWords: used,
    stemResolver: getWordStem,
  });
  assert.equal(resDup.valid, false);
  assert.equal(resDup.status, VALIDATION_STATUS.DUPLICATE);
  assert.equal(resDup.duplicateOf, 'tight');

  const resStemDup = await localValidator.validateWord('running', {
    usedWords: used,
    stemResolver: getWordStem,
  });
  assert.equal(resStemDup.valid, false);
  assert.equal(resStemDup.status, VALIDATION_STATUS.DUPLICATE);
  assert.equal(resStemDup.duplicateOf, 'run');

  // 4. Remote API 200 -> valid_remote, then cached -> valid_local (source: 'cache')
  let remoteCalls = 0;
  const remoteValidator = new EnglishWordValidator({
    storage,
    fetchImpl: async (url) => {
      remoteCalls += 1;
      if (url.endsWith('/serendipity')) {
        return { ok: true, status: 200, json: async () => [{ word: 'serendipity' }] };
      }
      return { ok: false, status: 404, json: async () => ({ title: 'No Definitions Found' }) };
    },
  });

  const resRemote = await remoteValidator.validateWord('  Serendipity  ');
  assert.equal(resRemote.valid, true);
  assert.equal(resRemote.status, VALIDATION_STATUS.VALID_REMOTE);
  assert.equal(remoteCalls, 1);

  const resCached = await remoteValidator.validateWord('serendipity');
  assert.equal(resCached.valid, true);
  assert.equal(resCached.status, VALIDATION_STATUS.VALID_LOCAL);
  assert.equal(resCached.source, 'cache');
  assert.equal(remoteCalls, 1, 'Second lookup must hit cache instead of network');

  // Confirmed 404 -> not_found (rejected + logged in audit)
  const res404 = await remoteValidator.validateWord('zxqjvfakeword');
  assert.equal(res404.valid, false);
  assert.equal(res404.status, VALIDATION_STATUS.NOT_FOUND);
  assert.equal(res404.message, 'Not in dictionary');
  assert.ok(
    remoteValidator.getRejectedWords().some((e) => e.word === 'zxqjvfakeword' && e.status === VALIDATION_STATUS.NOT_FOUND),
    'Rejected word must appear in dev audit log'
  );

  // 5. API timeout (AbortController) -> network_fallback (NOT rejected as not_found, NOT cached invalid)
  const timeoutStorage = createMemoryStorage();
  const timeoutValidator = new EnglishWordValidator({
    storage: timeoutStorage,
    timeoutMs: 200,
    fetchImpl: (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });

  const resTimeout = await timeoutValidator.validateWord('quizzical');
  assert.equal(resTimeout.valid, true, 'API timeout must NOT reject valid-looking words as not_found');
  assert.equal(resTimeout.status, VALIDATION_STATUS.NETWORK_FALLBACK);
  assert.equal(resTimeout.reason, 'timeout');
  assert.equal(timeoutStorage.getItem(CACHE_STORAGE_KEY), null, 'Timeout must not poison invalidCache');

  // Pure consonant gibberish during timeout still rejected
  const resConsonantSoup = await timeoutValidator.validateWord('bcdfghj');
  assert.equal(resConsonantSoup.valid, false);
  assert.equal(resConsonantSoup.status, VALIDATION_STATUS.NOT_FOUND);

  // 6. Stale invalidCache entry for a known/common word is pruned on load
  const poisonedStorage = createMemoryStorage();
  poisonedStorage.setItem(
    CACHE_STORAGE_KEY,
    JSON.stringify({
      validWords: {},
      invalidWords: { tight: Date.now() + 60_000 },
    })
  );
  const healedValidator = new EnglishWordValidator({ storage: poisonedStorage, fetchImpl: null });
  const resHealed = await healedValidator.validateWord('tight');
  assert.equal(resHealed.valid, true);
  assert.equal(resHealed.status, VALIDATION_STATUS.VALID_LOCAL);

  assert.equal(normalizeEnglishWord('  HeLLo  '), 'hello');

  console.log('ALL WORD VALIDATOR TESTS PASSED');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
