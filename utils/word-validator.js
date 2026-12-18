// Layered English Vocabulary Validator for Word Chain
// Layer 1: Normalization, a-z length 2..24, gibberish rejection (/^(.{1,3})\1{2,}$/)
// Layer 2: Local vocabulary set (vocab-data.json + built-in pool) & localStorage TTL cache
// Layer 3: https://api.dictionaryapi.dev/api/v2/entries/en/<word> with 1500ms timeout

const CACHE_STORAGE_KEY = 'vocabhub_word_validator_cache_v1';
const VALID_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const INVALID_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const API_TIMEOUT_MS = 1500;
const MAX_VALID_CACHE = 1000;
const MAX_INVALID_CACHE = 500;

export const WORD_FORMAT_REGEX = /^[a-z]{2,24}$/;
export const GIBBERISH_REGEX = /^(.{1,3})\1{2,}$/;

export function normalizeEnglishWord(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function isGibberishWord(word) {
  return GIBBERISH_REGEX.test(word);
}

export class EnglishWordValidator {
  constructor() {
    this.knownWords = new Set();
    this.validCache = {}; // { word: expiresAt }
    this.invalidCache = {}; // { word: expiresAt }
    this.loadCache();
  }

  registerKnownWords(words) {
    if (!Array.isArray(words)) return;
    for (const w of words) {
      const clean = normalizeEnglishWord(w);
      if (WORD_FORMAT_REGEX.test(clean) && !GIBBERISH_REGEX.test(clean)) {
        this.knownWords.add(clean);
      }
    }
  }

  loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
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
    try {
      const trimMap = (map, max) => {
        const entries = Object.entries(map);
        if (entries.length <= max) return map;
        entries.sort((a, b) => b[1] - a[1]);
        return Object.fromEntries(entries.slice(0, max));
      };
      this.validCache = trimMap(this.validCache, MAX_VALID_CACHE);
      this.invalidCache = trimMap(this.invalidCache, MAX_INVALID_CACHE);
      localStorage.setItem(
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
    delete this.validCache[word];
    this.invalidCache[word] = Date.now() + INVALID_TTL_MS;
    this.persistCache();
  }

  /**
   * Validates an English word across:
   * 1. Format & gibberish check
   * 2. Local vocab-data.json + built-in known words
   * 3. localStorage TTL cache
   * 4. dictionaryapi.dev with 1500ms timeout
   *
   * @returns {Promise<{ valid: boolean, word: string, reason?: string, message?: string, source?: string }>}
   */
  async validateWord(rawInput) {
    const word = normalizeEnglishWord(rawInput);

    if (!WORD_FORMAT_REGEX.test(word)) {
      return {
        valid: false,
        word,
        reason: 'format',
        message: 'Not an English word',
      };
    }

    if (GIBBERISH_REGEX.test(word)) {
      return {
        valid: false,
        word,
        reason: 'gibberish',
        message: 'Not an English word',
      };
    }

    // Layer 1: Instant local known vocabulary check
    if (this.knownWords.has(word)) {
      return { valid: true, word, source: 'local' };
    }

    // Layer 2: Instant localStorage TTL cache check
    const now = Date.now();
    if (this.validCache[word] && this.validCache[word] > now) {
      return { valid: true, word, source: 'cache' };
    }
    if (this.invalidCache[word] && this.invalidCache[word] > now) {
      return {
        valid: false,
        word,
        reason: 'not_english',
        message: 'Not an English word',
      };
    }

    // Layer 3: External English dictionary API with strict 1500ms timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
      const res = await fetch(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
        { signal: controller.signal }
      );
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          this.cacheValid(word);
          return { valid: true, word, source: 'api' };
        }
        this.cacheInvalid(word);
        return {
          valid: false,
          word,
          reason: 'not_english',
          message: 'Not an English word',
        };
      }

      if (res.status === 404) {
        this.cacheInvalid(word);
        return {
          valid: false,
          word,
          reason: 'not_english',
          message: 'Not an English word',
        };
      }

      // Non-404 server/rate-limit error: treat as timeout/unavailable without caching invalid
      return {
        valid: false,
        word,
        reason: 'timeout',
        message: 'Dictionary check timed out',
      };
    } catch {
      clearTimeout(timeoutId);
      return {
        valid: false,
        word,
        reason: 'timeout',
        message: 'Dictionary check timed out',
      };
    }
  }
}
