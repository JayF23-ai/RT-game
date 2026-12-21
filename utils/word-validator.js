// Layered English Vocabulary Validator for Word Chain
// Layer 1: Normalization (trim().toLowerCase()), a-z length 2..24, gibberish rejection (/^(.{1,3})\1{2,}$/)
// Layer 2: Optional duplicate / stem-duplicate check (status: 'duplicate')
// Layer 3: Local vocab-data.json + curated common English fallback list + memory/localStorage cache (status: 'valid_local')
// Layer 4: https://api.dictionaryapi.dev/api/v2/entries/en/{word} with AbortController timeout (status: 'valid_remote' | 'not_found' | 'network_fallback')
// Never rejects as "Not in dictionary" on timeout/network errors — only on confirmed negative lookup.

import { COMMON_ENGLISH_WORDS } from './common-english-words.js?v=20261235';

export const CACHE_STORAGE_KEY = 'vocabhub_word_validator_cache_v1';
const VALID_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const INVALID_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const API_TIMEOUT_MS = 2500;
const MAX_VALID_CACHE = 1000;
const MAX_INVALID_CACHE = 500;
const MAX_AUDIT_LOG = 100;

export const WORD_FORMAT_REGEX = /^[a-z]{2,24}$/;
export const GIBBERISH_REGEX = /^(.{1,3})\1{2,}$/;
const HAS_VOWEL_OR_Y_REGEX = /[aeiouy]/;

export const VALIDATION_STATUS = Object.freeze({
  VALID_LOCAL: 'valid_local',
  VALID_REMOTE: 'valid_remote',
  DUPLICATE: 'duplicate',
  NOT_FOUND: 'not_found',
  NETWORK_FALLBACK: 'network_fallback',
});

export function normalizeEnglishWord(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function isGibberishWord(word) {
  return GIBBERISH_REGEX.test(word);
}

export class EnglishWordValidator {
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.timeoutMs = Math.max(200, Number(options.timeoutMs) || API_TIMEOUT_MS);
    this.storage = options.storage !== undefined ? options.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    this.debugEnabled = Boolean(options.debug);

    this.knownWords = new Set();
    this.commonWords = new Set(COMMON_ENGLISH_WORDS);
    this.validCache = {}; // { word: expiresAt }
    this.invalidCache = {}; // { word: expiresAt }
    this.auditLog = []; // ring buffer of rejected & fallback validations

    this.loadCache();
    this.pruneKnownFromInvalidCache();
  }

  registerKnownWords(words) {
    if (!Array.isArray(words)) return;
    let evicted = false;
    for (const w of words) {
      const clean = normalizeEnglishWord(w);
      if (WORD_FORMAT_REGEX.test(clean) && !GIBBERISH_REGEX.test(clean)) {
        this.knownWords.add(clean);
        if (this.invalidCache[clean]) {
          delete this.invalidCache[clean];
          evicted = true;
        }
      }
    }
    if (evicted) {
      this.persistCache();
    }
  }

  pruneKnownFromInvalidCache() {
    let evicted = false;
    for (const word of Object.keys(this.invalidCache)) {
      if (this.knownWords.has(word) || this.commonWords.has(word)) {
        delete this.invalidCache[word];
        evicted = true;
      }
    }
    if (evicted) {
      this.persistCache();
    }
  }

  loadCache() {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(CACHE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const now = Date.now();
      if (parsed && typeof parsed.validWords === 'object') {
        for (const [word, exp] of Object.entries(parsed.validWords)) {
          if (typeof exp === 'number' && exp > now) {
            this.validCache[word] = exp;
          }
        }
      }
      if (parsed && typeof parsed.invalidWords === 'object') {
        for (const [word, exp] of Object.entries(parsed.invalidWords)) {
          if (typeof exp === 'number' && exp > now) {
            this.invalidCache[word] = exp;
          }
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }

  persistCache() {
    if (!this.storage) return;
    try {
      const trimMap = (map, max) => {
        const entries = Object.entries(map);
        if (entries.length <= max) return map;
        entries.sort((a, b) => b[1] - a[1]);
        return Object.fromEntries(entries.slice(0, max));
      };
      this.validCache = trimMap(this.validCache, MAX_VALID_CACHE);
      this.invalidCache = trimMap(this.invalidCache, MAX_INVALID_CACHE);
      this.storage.setItem(
        CACHE_STORAGE_KEY,
        JSON.stringify({
          validWords: this.validCache,
          invalidWords: this.invalidCache,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  cacheValid(word) {
    delete this.invalidCache[word];
    this.validCache[word] = Date.now() + VALID_TTL_MS;
    this.persistCache();
  }

  cacheInvalid(word) {
    if (this.knownWords.has(word) || this.commonWords.has(word)) return;
    delete this.validCache[word];
    this.invalidCache[word] = Date.now() + INVALID_TTL_MS;
    this.persistCache();
  }

  recordAudit({ raw = '', word = '', status, reason = '', source = '' }) {
    const entry = {
      raw: String(raw),
      word,
      status,
      reason,
      source,
      ts: Date.now(),
    };
    this.auditLog.push(entry);
    if (this.auditLog.length > MAX_AUDIT_LOG) {
      this.auditLog.splice(0, this.auditLog.length - MAX_AUDIT_LOG);
    }
    if (this.debugEnabled && typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug('[WordValidator]', entry);
    }
    return entry;
  }

  setDebug(enabled) {
    this.debugEnabled = Boolean(enabled);
  }

  getAuditLog() {
    return this.auditLog.map((e) => ({ ...e }));
  }

  getRejectedWords() {
    return this.auditLog
      .filter((e) => e.status === VALIDATION_STATUS.NOT_FOUND || e.status === VALIDATION_STATUS.DUPLICATE)
      .map((e) => ({ ...e }));
  }

  clearAuditLog() {
    this.auditLog = [];
  }

  /**
   * Validates an English word across:
   * 1. Normalization (trim().toLowerCase()), format & gibberish check
   * 2. Optional duplicate / stem-duplicate check (if usedWords provided)
   * 3. Local vocab-data.json + curated common English fallback list + cache
   * 4. dictionaryapi.dev with AbortController timeout and safe network_fallback
   *
   * @param {string} rawInput
   * @param {{ usedWords?: Set<string>|string[], stemResolver?: (w: string) => string }} [options]
   * @returns {Promise<{ valid: boolean, word: string, status: string, reason?: string, duplicateOf?: string, message?: string, source?: string }>}
   */
  async validateWord(rawInput, options = {}) {
    const word = normalizeEnglishWord(rawInput);

    if (!WORD_FORMAT_REGEX.test(word)) {
      this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.NOT_FOUND, reason: 'format', source: 'local' });
      return {
        valid: false,
        word,
        status: VALIDATION_STATUS.NOT_FOUND,
        reason: 'format',
        source: 'local',
        message: 'Not in dictionary',
      };
    }

    if (GIBBERISH_REGEX.test(word)) {
      this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.NOT_FOUND, reason: 'gibberish', source: 'local' });
      return {
        valid: false,
        word,
        status: VALIDATION_STATUS.NOT_FOUND,
        reason: 'gibberish',
        source: 'local',
        message: 'Not in dictionary',
      };
    }

    // Optional duplicate / stem-duplicate check
    if (options.usedWords) {
      const usedSet = options.usedWords instanceof Set ? options.usedWords : new Set(options.usedWords);
      if (usedSet.has(word)) {
        this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.DUPLICATE, reason: 'exact_duplicate', source: 'match' });
        return {
          valid: false,
          word,
          status: VALIDATION_STATUS.DUPLICATE,
          reason: 'exact_duplicate',
          duplicateOf: word,
          source: 'match',
          message: `"${word.toUpperCase()}" was already used. Please choose another word!`,
        };
      }
      if (typeof options.stemResolver === 'function') {
        const candidateStem = options.stemResolver(word);
        for (const usedWord of usedSet) {
          if (options.stemResolver(usedWord) === candidateStem) {
            this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.DUPLICATE, reason: 'stem_duplicate', source: 'match' });
            return {
              valid: false,
              word,
              status: VALIDATION_STATUS.DUPLICATE,
              reason: 'stem_duplicate',
              duplicateOf: usedWord,
              source: 'match',
              message: `Stem already used ('${usedWord}') — please choose a different word!`,
            };
          }
        }
      }
    }

    // Layer 1: Instant local known vocabulary & curated common English fallback list
    if (this.knownWords.has(word)) {
      return { valid: true, word, status: VALIDATION_STATUS.VALID_LOCAL, source: 'vocab' };
    }
    if (this.commonWords.has(word)) {
      return { valid: true, word, status: VALIDATION_STATUS.VALID_LOCAL, source: 'common_fallback' };
    }

    // Layer 2: Instant memory / localStorage TTL cache check
    const now = Date.now();
    if (this.validCache[word] && this.validCache[word] > now) {
      return { valid: true, word, status: VALIDATION_STATUS.VALID_LOCAL, source: 'cache' };
    }
    if (this.invalidCache[word] && this.invalidCache[word] > now) {
      this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.NOT_FOUND, reason: 'cached_not_found', source: 'cache' });
      return {
        valid: false,
        word,
        status: VALIDATION_STATUS.NOT_FOUND,
        reason: 'cached_not_found',
        source: 'cache',
        message: 'Not in dictionary',
      };
    }

    // Layer 3: External free English dictionary API with AbortController timeout
    if (!this.fetchImpl) {
      return this.handleNetworkFallback(rawInput, word, 'no_fetch');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
        { signal: controller.signal }
      );

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          this.cacheValid(word);
          return {
            valid: true,
            word,
            status: VALIDATION_STATUS.VALID_REMOTE,
            source: 'dictionaryapi',
          };
        }
        // Confirmed empty response from dictionary API
        this.cacheInvalid(word);
        this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.NOT_FOUND, reason: 'api_empty', source: 'dictionaryapi' });
        return {
          valid: false,
          word,
          status: VALIDATION_STATUS.NOT_FOUND,
          reason: 'api_empty',
          source: 'dictionaryapi',
          message: 'Not in dictionary',
        };
      }

      if (res.status === 404) {
        // Confirmed negative lookup: word is not in dictionary
        this.cacheInvalid(word);
        this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.NOT_FOUND, reason: 'api_404', source: 'dictionaryapi' });
        return {
          valid: false,
          word,
          status: VALIDATION_STATUS.NOT_FOUND,
          reason: 'api_404',
          source: 'dictionaryapi',
          message: 'Not in dictionary',
        };
      }

      // Non-404 HTTP error (e.g., 429 rate limit, 5xx outage): do NOT reject as not_found
      return this.handleNetworkFallback(rawInput, word, `http_${res.status}`);
    } catch (err) {
      const reason = err && err.name === 'AbortError' ? 'timeout' : 'network_error';
      return this.handleNetworkFallback(rawInput, word, reason);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  handleNetworkFallback(rawInput, word, reason) {
    // Never poison invalidCache on timeout/network failure.
    // Still reject obvious non-word consonant soup when offline.
    if (!HAS_VOWEL_OR_Y_REGEX.test(word)) {
      this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.NOT_FOUND, reason: `${reason}_no_vowel`, source: 'fallback' });
      return {
        valid: false,
        word,
        status: VALIDATION_STATUS.NOT_FOUND,
        reason: `${reason}_no_vowel`,
        source: 'fallback',
        message: 'Not in dictionary',
      };
    }

    this.recordAudit({ raw: rawInput, word, status: VALIDATION_STATUS.NETWORK_FALLBACK, reason, source: 'fallback' });
    return {
      valid: true,
      word,
      status: VALIDATION_STATUS.NETWORK_FALLBACK,
      reason,
      source: 'fallback',
      message: 'Dictionary offline — accepted via fallback',
    };
  }
}

/**
 * Attaches a lightweight dev/debug inspection & self-test helper on window (off by default in UI).
 */
export function attachWordValidatorDebugHook(validator, stemResolver = null) {
  if (typeof window === 'undefined' || !validator) return;
  window.__wordChainValidatorDebug = {
    getAuditLog: () => validator.getAuditLog(),
    getRejectedWords: () => validator.getRejectedWords(),
    clearAuditLog: () => validator.clearAuditLog(),
    setDebug: (enabled) => validator.setDebug(enabled),
    validate: (word, usedWords = []) =>
      validator.validateWord(word, {
        usedWords: new Set(usedWords),
        stemResolver,
      }),
    async runSelfTest() {
      const results = {};
      results.tightLocal = await validator.validateWord('tight');
      results.casingWhitespace = await validator.validateWord('  TiGhT \n');
      results.duplicate = await validator.validateWord('tight', {
        usedWords: new Set(['tight']),
        stemResolver,
      });
      const timeoutValidator = new EnglishWordValidator({
        storage: null,
        timeoutMs: 250,
        fetchImpl: (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      });
      results.timeoutFallback = await timeoutValidator.validateWord('quizzical');
      return results;
    },
  };
}
