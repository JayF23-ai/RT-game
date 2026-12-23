// Persistent Categorized Lexicon Book storage (localStorage, per-Nickname)
// Dedicated key `vocabhub_lexicon_v1_${playerKey}` — never touches existing dungeon saves
// (`vocabhub_dungeon_v1_${key}`) or Firebase RTDB paths (`leaderboard`, `dungeonLeaderboard`, `lobby/players`).

import { nicknameToKey } from '../firebase-client.js?v=20261228';

export const LEXICON_SCHEMA_VERSION = 1;

export function getLexiconStorageKey(nickname) {
  return `vocabhub_lexicon_v1_${nicknameToKey(nickname || 'player')}`;
}

export function createEmptyLexiconBook() {
  return {
    schemaVersion: LEXICON_SCHEMA_VERSION,
    updatedAt: 0,
    entries: {},
  };
}

export function detectLexiconCategory(chapterMeta, question) {
  if (question?.category === 'idiom' || question?.isIdiom === true) return 'idiom';
  if (question?.category === 'vocab') return 'vocab';
  if (chapterMeta?.category === 'idiom') return 'idiom';
  const idStr = String(chapterMeta?.id || '');
  const titleStr = String(chapterMeta?.title || '');
  if (/idiom|phrasal/i.test(idStr) || /idiom|phrasal/i.test(titleStr)) {
    return 'idiom';
  }
  return 'vocab';
}

export function extractEnglishAndVietnamese(question) {
  const dir = String(question?.direction || 'en-to-vi');
  let english = '';
  let vietnamese = '';

  if (dir === 'vi-to-en') {
    english = String(question?.displayAnswer || '').trim();
    vietnamese = String(question?.prompt || '').trim();
  } else {
    english = String(question?.prompt || '').trim();
    vietnamese = String(question?.displayAnswer || '').trim();
  }

  if ((!english || !vietnamese) && typeof question?.meaning === 'string') {
    const parts = question.meaning.split('=');
    if (parts.length >= 2) {
      if (!english) english = parts[0].trim();
      if (!vietnamese) vietnamese = parts.slice(1).join('=').trim();
    }
  }

  return {
    english: english || String(question?.prompt || 'Term'),
    vietnamese: vietnamese || String(question?.meaning || ''),
  };
}

export function computeMasteryLevel(entry) {
  const correct = Math.max(0, Number(entry?.correctCount) || 0);
  const wrong = Math.max(0, Number(entry?.wrongCount) || 0);
  if (correct >= 2 || (correct >= 1 && wrong === 0 && entry?.isBoss)) {
    return 'mastered';
  }
  if (correct >= 1) {
    return 'familiar';
  }
  return 'learning';
}

function normalizeEntry(rawId, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || rawId || '').trim();
  if (!id) return null;
  const english = String(raw.english || '').trim();
  if (!english) return null;

  return {
    id,
    category: raw.category === 'idiom' ? 'idiom' : 'vocab',
    english,
    vietnamese: String(raw.vietnamese || '').trim(),
    figurative: String(raw.figurative || raw.vietnamese || '').trim(),
    example: String(raw.example || '').trim(),
    chapterId: String(raw.chapterId || raw.chapter || 'general').trim() || 'general',
    chapterTitle: String(raw.chapterTitle || raw.chapter || 'General').trim() || 'General',
    chapterIcon: String(raw.chapterIcon || '📘').trim(),
    floorNum: Math.max(1, Number(raw.floorNum) || 1),
    stageNum: Math.max(1, Math.min(6, Number(raw.stageNum) || 1)),
    isBoss: Boolean(raw.isBoss || Number(raw.stageNum) === 6),
    isBonusUnlock: Boolean(raw.isBonusUnlock),
    bossName: String(raw.bossName || '').trim(),
    seenCount: Math.max(0, Number(raw.seenCount) || 0),
    correctCount: Math.max(0, Number(raw.correctCount) || 0),
    wrongCount: Math.max(0, Number(raw.wrongCount) || 0),
    unlockedAt: Number(raw.unlockedAt) || Date.now(),
    lastSeenAt: Number(raw.lastSeenAt) || Date.now(),
  };
}

export function readLexiconBook(nickname) {
  const key = getLexiconStorageKey(nickname);
  const book = createEmptyLexiconBook();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return book;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return book;

    book.updatedAt = Number(parsed.updatedAt) || 0;
    if (parsed.entries && typeof parsed.entries === 'object') {
      for (const [id, item] of Object.entries(parsed.entries)) {
        const norm = normalizeEntry(id, item);
        if (norm) {
          book.entries[norm.id] = norm;
        } else {
          console.warn('[LexiconBook] Skipped malformed lexicon entry:', id);
        }
      }
    }
    return book;
  } catch (err) {
    console.warn('[LexiconBook] Failed to read localStorage lexicon:', err?.message || err);
    return book;
  }
}

export function writeLexiconBook(nickname, book) {
  const key = getLexiconStorageKey(nickname);
  const payload = {
    schemaVersion: LEXICON_SCHEMA_VERSION,
    updatedAt: Date.now(),
    entries: book?.entries && typeof book.entries === 'object' ? book.entries : {},
  };
  try {
    localStorage.setItem(key, JSON.stringify(payload));
  } catch (err) {
    console.warn('[LexiconStorage] Failed to write localStorage:', err?.message || err);
  }
  return payload;
}

export function recordLexiconEncounter(
  nickname,
  { question, chapterMeta, floorNum = 1, stageNum = 1, isBoss = false, isCorrect = false, isBonus = false }
) {
  if (!question || !question.id) return null;
  const book = readLexiconBook(nickname);
  const now = Date.now();
  const category = detectLexiconCategory(chapterMeta, question);
  const { english, vietnamese } = extractEnglishAndVietnamese(question);
  const existing = book.entries[question.id];

  const exampleText = String(question.example || question.explanation || '').trim();
  const figurativeText = String(question.figurative || vietnamese || '').trim();
  const bonusFlag = Boolean(isBonus || question.isBonus || question.noDamageOnMiss);

  if (existing) {
    book.entries[question.id] = {
      ...existing,
      category,
      english: english || existing.english,
      vietnamese: vietnamese || existing.vietnamese,
      figurative: figurativeText || existing.figurative,
      example: exampleText || existing.example,
      chapterId: chapterMeta?.id || existing.chapterId,
      chapterTitle: chapterMeta?.title || existing.chapterTitle,
      chapterIcon: chapterMeta?.icon || existing.chapterIcon,
      floorNum: Math.max(1, Number(floorNum) || existing.floorNum),
      isBoss: existing.isBoss || Boolean(isBoss || stageNum === 6),
      isBonusUnlock: Boolean(existing.isBonusUnlock || bonusFlag),
      bossName: chapterMeta?.bossName || existing.bossName,
      seenCount: (existing.seenCount || 0) + 1,
      correctCount: (existing.correctCount || 0) + (isCorrect ? 1 : 0),
      wrongCount: (existing.wrongCount || 0) + (isCorrect ? 0 : 1),
      lastSeenAt: now,
    };
  } else {
    book.entries[question.id] = {
      id: question.id,
      category,
      english,
      vietnamese,
      figurative: figurativeText,
      example: exampleText,
      chapterId: chapterMeta?.id || 'unknown',
      chapterTitle: chapterMeta?.title || 'Dungeon Floor',
      chapterIcon: chapterMeta?.icon || '📘',
      floorNum: Math.max(1, Number(floorNum) || 1),
      stageNum: Math.max(1, Math.min(6, Number(stageNum) || 1)),
      isBoss: Boolean(isBoss || stageNum === 6),
      isBonusUnlock: bonusFlag,
      bossName: chapterMeta?.bossName || '',
      seenCount: 1,
      correctCount: isCorrect ? 1 : 0,
      wrongCount: isCorrect ? 0 : 1,
      unlockedAt: now,
      lastSeenAt: now,
    };
  }

  return writeLexiconBook(nickname, book);
}

// Backfill entries from already-cleared stages so existing players immediately see unlocked words/idioms
export function backfillLexiconFromClearedChapter(
  nickname,
  { chapterData, chapterMeta, floorNum = 1, clearedStageNums = [] }
) {
  if (!chapterData || !Array.isArray(chapterData.stages) || clearedStageNums.length === 0) {
    return null;
  }
  const clearedSet = new Set(clearedStageNums.map((n) => Number(n)));
  const bossCleared = clearedSet.has(6);
  const book = readLexiconBook(nickname);
  const now = Date.now();
  let changed = false;

  for (const stage of chapterData.stages) {
    if (!clearedSet.has(Number(stage.stage)) && !bossCleared) continue;
    const questions = Array.isArray(stage.questions) ? stage.questions : [];
    for (const q of questions) {
      if (!q?.id || book.entries[q.id]) continue;
      const category = detectLexiconCategory(chapterMeta, q);
      const { english, vietnamese } = extractEnglishAndVietnamese(q);
      book.entries[q.id] = {
        id: q.id,
        category,
        english,
        vietnamese,
        figurative: String(q.figurative || vietnamese || '').trim(),
        example: String(q.example || q.explanation || '').trim(),
        chapterId: chapterMeta?.id || chapterData.id || 'unknown',
        chapterTitle: chapterMeta?.title || chapterData.title || 'Dungeon Floor',
        chapterIcon: chapterMeta?.icon || '📘',
        floorNum: Math.max(1, Number(floorNum) || 1),
        stageNum: Number(stage.stage) || 1,
        isBoss: bossCleared,
        bossName: chapterMeta?.bossName || chapterData.boss?.name || '',
        seenCount: bossCleared ? 2 : 1,
        correctCount: bossCleared ? 2 : 1,
        wrongCount: 0,
        unlockedAt: now,
        lastSeenAt: now,
      };
      changed = true;
    }
  }

  return changed ? writeLexiconBook(nickname, book) : book;
}
