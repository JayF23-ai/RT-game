// Mini-game 2: Word Scramble (Xếp chữ đối kháng)
// Supports BOTH:
// 1. Real-time Solo PvP Match (`matches/word-scramble/{matchId}` on Firebase RTDB)
// 2. Practice vs Simulated Bot (`Bot Leo`)
// Rules: 5 rounds per match, 15s countdown per round, speed bonus points,
// tap letter tiles (mobile) + direct keyboard typing (PC), auto-saves to Leaderboard.

import { toArray } from '../firebase-client.js';

export const WS_TOTAL_ROUNDS = 5;
export const WS_ROUND_DURATION_SEC = 15;
const WS_ROUND_DURATION_MS = WS_ROUND_DURATION_SEC * 1000;
const WS_INTERMISSION_MS = 1800;

const FALLBACK_WORDS = [
  { word: 'apple', meaning: 'quả táo', pos: 'n' },
  { word: 'bridge', meaning: 'cây cầu', pos: 'n' },
  { word: 'camera', meaning: 'máy ảnh', pos: 'n' },
  { word: 'coffee', meaning: 'cà phê', pos: 'n' },
  { word: 'garden', meaning: 'khu vườn', pos: 'n' },
  { word: 'planet', meaning: 'hành tinh', pos: 'n' },
  { word: 'rabbit', meaning: 'con thỏ', pos: 'n' },
  { word: 'school', meaning: 'trường học', pos: 'n' },
  { word: 'window', meaning: 'cửa sổ', pos: 'n' },
  { word: 'yellow', meaning: 'màu vàng', pos: 'adj' },
];

// Deterministic seeded PRNG (Mulberry32) so both PvP peers generate identical 5-word rounds if needed
function createSeededRng(seed) {
  let a = (Number(seed) || 123456) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function scrambleLetters(word, rng = Math.random) {
  const chars = String(word || '').toUpperCase().split('');
  if (chars.length <= 1) return chars;

  const original = chars.join('');
  for (let attempt = 0; attempt < 12; attempt++) {
    const copy = [...chars];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    if (copy.join('') !== original) {
      return copy;
    }
  }
  // Guaranteed fallback shift if word has many repeated letters
  return [...chars.slice(1), chars[0]];
}

export function buildScrambleRounds(vocabList, seed = Date.now(), count = WS_TOTAL_ROUNDS) {
  const source =
    Array.isArray(vocabList) && vocabList.length >= count ? vocabList : FALLBACK_WORDS;
  // Filter clean alphabetic words of length 4..9 for fun, readable mobile tiles
  const filtered = source.filter((item) => /^[a-zA-Z]{4,9}$/.test(String(item.word || '').trim()));
  const pool = filtered.length >= count ? [...filtered] : [...FALLBACK_WORDS];
  const rng = createSeededRng(seed);

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return pool.slice(0, count).map((item) => {
    const cleanWord = String(item.word).trim().toLowerCase();
    return {
      word: cleanWord,
      meaning: item.meaning || '',
      pos: item.pos || '',
      scrambled: scrambleLetters(cleanWord, rng),
    };
  });
}

export class WordScrambleGame {
  constructor({ realtimeService, onScoreEarned, onExit }) {
    this.rt = realtimeService;
    this.onScoreEarned = onScoreEarned;
    this.onExit = onExit;

    this.vocabList = [];
    this.mode = 'bot'; // 'bot' | 'pvp'
    this.playerProfile = { name: 'Bạn', color: '#2F855A', icon: '🧥' };
    this.botProfile = { name: 'Bot Leo', color: '#2563EB', icon: '🦉' };

    this.isActive = false;
    this.rounds = [];
    this.roundIndex = 0;
    this.roundDeadline = 0;
    this.timeLeft = WS_ROUND_DURATION_SEC;

    // Tile interaction state for the active round
    this.tiles = []; // [{ id, char, used }]
    this.answerTileIds = []; // ordered tile ids placed into answer slots
    this.hasSolvedRound = false;
    this.opponentSolvedRound = false;
    this.roundResolved = false;

    // Match scores & stats
    this.playerScore = 0;
    this.opponentScore = 0;
    this.solvedCount = 0;
    this.fastestTimeSec = null;

    // Timers
    this.timerInterval = null;
    this.botTimeout = null;
    this.nextRoundTimeout = null;

    // Online PvP state
    this.matchId = null;
    this.opponentId = null;
    this.opponentProfile = null;
    this.matchUnsubscribe = null;
    this.lastSyncedRoundIdx = -1;
    this.txInFlight = false;
    this.scoreCommittedForMatch = new Set();
    this.gameoverShownForMatch = null;

    this.els = {
      backBtn: document.getElementById('ws-back-btn'),
      restartTopBtn: document.getElementById('ws-restart-top-btn'),
      modeBadge: document.getElementById('ws-mode-badge'),
      roundPill: document.getElementById('ws-round-pill'),
      playerCard: document.getElementById('ws-player-card'),
      opponentCard: document.getElementById('ws-opponent-card'),
      playerAvatar: document.getElementById('ws-player-avatar'),
      playerName: document.getElementById('ws-player-name'),
      playerScore: document.getElementById('ws-player-score'),
      playerState: document.getElementById('ws-player-state'),
      opponentAvatar: document.getElementById('ws-opponent-avatar'),
      opponentName: document.getElementById('ws-opponent-name'),
      opponentScore: document.getElementById('ws-opponent-score'),
      opponentState: document.getElementById('ws-opponent-state'),
      timerFill: document.getElementById('ws-timer-fill'),
      timerText: document.getElementById('ws-timer-text'),
      meaningText: document.getElementById('ws-meaning-text'),
      wordMeta: document.getElementById('ws-word-meta'),
      answerSlots: document.getElementById('ws-answer-slots'),
      feedback: document.getElementById('ws-feedback'),
      letterPool: document.getElementById('ws-letter-pool'),
      backspaceBtn: document.getElementById('ws-backspace-btn'),
      shuffleBtn: document.getElementById('ws-shuffle-btn'),
      clearBtn: document.getElementById('ws-clear-btn'),
      gameoverModal: document.getElementById('ws-gameover'),
      gameoverEmoji: document.getElementById('ws-gameover-emoji'),
      gameoverTitle: document.getElementById('ws-gameover-title'),
      gameoverSubtitle: document.getElementById('ws-gameover-subtitle'),
      gameoverStats: document.getElementById('ws-gameover-stats'),
      playAgainBtn: document.getElementById('ws-play-again-btn'),
      gameoverLobbyBtn: document.getElementById('ws-gameover-lobby-btn'),
    };

    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.bindEvents();
  }

  bindEvents() {
    this.els.backspaceBtn.addEventListener('click', () => this.removeLastLetter());
    this.els.clearBtn.addEventListener('click', () => this.clearAnswer());
    this.els.shuffleBtn.addEventListener('click', () => this.shuffleAvailableTiles());

    this.els.restartTopBtn.addEventListener('click', () => {
      if (this.mode === 'bot') this.startNewBotMatch();
    });
    this.els.playAgainBtn.addEventListener('click', () => {
      if (this.mode === 'bot') this.startNewBotMatch();
    });

    const handleBack = async () => {
      if (this.mode === 'pvp' && this.isActive && this.matchId) {
        await this.forfeitOnlineMatch();
      }
      this.stop();
      if (this.onExit) this.onExit();
    };
    this.els.backBtn.addEventListener('click', handleBack);
    this.els.gameoverLobbyBtn.addEventListener('click', handleBack);
  }

  setVocabData(vocabList) {
    this.vocabList = Array.isArray(vocabList) ? vocabList : [];
  }

  buildRoundsForMatch(seed) {
    return buildScrambleRounds(this.vocabList, seed, WS_TOTAL_ROUNDS);
  }

  // ==========================================================================
  // KEYBOARD SUPPORT (PC) + TILE TAPS (MOBILE)
  // ==========================================================================

  handleKeyDown(e) {
    if (!this.isActive || this.hasSolvedRound || this.roundResolved) return;
    if (!this.els.gameoverModal.hidden) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const key = e.key;
    if (key === 'Backspace') {
      e.preventDefault();
      this.removeLastLetter();
      return;
    }
    if (key === 'Escape' || key === 'Delete') {
      e.preventDefault();
      this.clearAnswer();
      return;
    }
    if (key === ' ') {
      e.preventDefault();
      this.shuffleAvailableTiles();
      return;
    }
    if (/^[a-zA-Z]$/.test(key)) {
      e.preventDefault();
      const upper = key.toUpperCase();
      const matchTile = this.tiles.find((t) => !t.used && t.char === upper);
      if (matchTile) {
        this.selectTile(matchTile.id);
      } else {
        this.setFeedback(`Không còn chữ "${upper}" trống trong khay!`, 'error');
      }
    }
  }

  setupRoundBoard(roundObj) {
    const scrambledArr = toArray(roundObj.scrambled);
    const chars =
      scrambledArr.length > 0
        ? scrambledArr.map((c) => String(c).toUpperCase())
        : scrambleLetters(roundObj.word);

    this.tiles = chars.map((ch, idx) => ({
      id: idx,
      char: ch,
      used: false,
    }));
    this.answerTileIds = [];
    this.hasSolvedRound = false;
    this.opponentSolvedRound = false;
    this.roundResolved = false;

    const posLabel = roundObj.pos ? ` (${roundObj.pos})` : '';
    this.els.meaningText.textContent = `${roundObj.meaning}${posLabel}`;
    this.els.wordMeta.textContent = `Gồm ${roundObj.word.length} chữ cái · Bấm ô chữ hoặc gõ bàn phím`;
    this.els.roundPill.textContent = `Câu ${this.roundIndex + 1}/${this.rounds.length}`;

    this.setPlayerState('Đang xếp...');
    this.setOpponentState(this.mode === 'bot' ? 'Bot đang nghĩ...' : 'Đang xếp...');
    this.setFeedback('');
    this.setControlsDisabled(false);
    this.renderBoard();
  }

  renderBoard() {
    const roundObj = this.rounds[this.roundIndex];
    if (!roundObj) return;
    const wordLen = roundObj.word.length;

    // Render answer slots
    this.els.answerSlots.innerHTML = '';
    for (let i = 0; i < wordLen; i++) {
      const tileId = this.answerTileIds[i];
      const tile = tileId !== undefined ? this.tiles.find((t) => t.id === tileId) : null;

      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = `ws-slot${tile ? ' ws-slot--filled' : ''}${
        this.hasSolvedRound ? ' ws-slot--correct' : ''
      }`;
      slotBtn.textContent = tile ? tile.char : '';
      slotBtn.disabled = !tile || this.hasSolvedRound || this.roundResolved;
      slotBtn.setAttribute('aria-label', tile ? `Bỏ chữ ${tile.char}` : `Ô trống ${i + 1}`);
      if (tile) {
        slotBtn.addEventListener('click', () => this.unselectSlot(i));
      }
      this.els.answerSlots.appendChild(slotBtn);
    }

    // Render scrambled letter pool
    this.els.letterPool.innerHTML = '';
    for (const tile of this.tiles) {
      const tileBtn = document.createElement('button');
      tileBtn.type = 'button';
      tileBtn.className = `ws-tile${tile.used ? ' ws-tile--used' : ''}`;
      tileBtn.textContent = tile.char;
      tileBtn.disabled = tile.used || this.hasSolvedRound || this.roundResolved;
      tileBtn.setAttribute('aria-label', `Chọn chữ ${tile.char}`);
      tileBtn.addEventListener('click', () => this.selectTile(tile.id));
      this.els.letterPool.appendChild(tileBtn);
    }
  }

  selectTile(tileId) {
    if (!this.isActive || this.hasSolvedRound || this.roundResolved) return;
    const tile = this.tiles.find((t) => t.id === tileId);
    if (!tile || tile.used) return;

    const roundObj = this.rounds[this.roundIndex];
    if (!roundObj || this.answerTileIds.length >= roundObj.word.length) return;

    tile.used = true;
    this.answerTileIds.push(tile.id);
    this.setFeedback('');
    this.renderBoard();

    if (this.answerTileIds.length === roundObj.word.length) {
      this.checkCompletedAnswer();
    }
  }

  unselectSlot(slotIndex) {
    if (!this.isActive || this.hasSolvedRound || this.roundResolved) return;
    const tileId = this.answerTileIds[slotIndex];
    if (tileId === undefined) return;
    const tile = this.tiles.find((t) => t.id === tileId);
    if (tile) tile.used = false;
    this.answerTileIds.splice(slotIndex, 1);
    this.setFeedback('');
    this.renderBoard();
  }

  removeLastLetter() {
    if (!this.isActive || this.hasSolvedRound || this.roundResolved) return;
    if (this.answerTileIds.length === 0) return;
    const tileId = this.answerTileIds.pop();
    const tile = this.tiles.find((t) => t.id === tileId);
    if (tile) tile.used = false;
    this.setFeedback('');
    this.renderBoard();
  }

  clearAnswer() {
    if (!this.isActive || this.hasSolvedRound || this.roundResolved) return;
    for (const tile of this.tiles) {
      tile.used = false;
    }
    this.answerTileIds = [];
    this.setFeedback('');
    this.renderBoard();
  }

  shuffleAvailableTiles() {
    if (!this.isActive || this.hasSolvedRound || this.roundResolved) return;
    const unused = this.tiles.filter((t) => !t.used);
    if (unused.length <= 1) return;

    // Shuffle positions of unused tiles inside this.tiles
    for (let i = unused.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const idxA = this.tiles.indexOf(unused[i]);
      const idxB = this.tiles.indexOf(unused[j]);
      [this.tiles[idxA], this.tiles[idxB]] = [this.tiles[idxB], this.tiles[idxA]];
      [unused[i], unused[j]] = [unused[j], unused[i]];
    }
    this.renderBoard();
  }

  checkCompletedAnswer() {
    const roundObj = this.rounds[this.roundIndex];
    if (!roundObj) return;

    const guess = this.answerTileIds
      .map((id) => this.tiles.find((t) => t.id === id)?.char || '')
      .join('')
      .toLowerCase();

    if (guess === roundObj.word.toLowerCase()) {
      const remainingSec = Math.max(0, this.timeLeft);
      const timeBonus = Math.ceil(remainingSec);
      const earnedPoints = 10 + timeBonus;
      const solveDuration = Math.max(0.2, WS_ROUND_DURATION_SEC - remainingSec);

      this.hasSolvedRound = true;
      this.solvedCount += 1;
      if (this.fastestTimeSec === null || solveDuration < this.fastestTimeSec) {
        this.fastestTimeSec = solveDuration;
      }

      this.setControlsDisabled(true);
      this.setPlayerState(`✓ +${earnedPoints} đ`, true);
      this.setFeedback(
        `🎉 Chính xác! "${roundObj.word.toUpperCase()}" (+10đ cơ bản + ${timeBonus}đ tốc độ = +${earnedPoints}đ)`,
        'success'
      );
      this.renderBoard();

      if (this.mode === 'bot') {
        this.playerScore += earnedPoints;
        this.updateScoreDisplay();
        if (this.opponentSolvedRound) {
          this.finishBotRound();
        }
      } else {
        this.submitOnlineRoundSolve(earnedPoints, solveDuration);
      }
    } else {
      // Wrong order -> visual shake & prompt to rearrange
      this.els.answerSlots.classList.remove('ws-slots--shake');
      void this.els.answerSlots.offsetWidth;
      this.els.answerSlots.classList.add('ws-slots--shake');
      this.setFeedback('Chưa đúng thứ tự! Bấm vào chữ để gỡ hoặc bấm Xóa / Đổi chỗ.', 'error');
    }
  }

  // ==========================================================================
  // MODE 1: PRACTICE VS BOT
  // ==========================================================================

  startBotMatch(playerProfile) {
    this.stop();
    this.mode = 'bot';
    this.playerProfile = { ...playerProfile };

    this.els.modeBadge.textContent = 'Đấu với Bot';
    this.els.modeBadge.classList.remove('wc-mode-badge--pvp');
    this.els.restartTopBtn.hidden = false;
    this.els.playAgainBtn.hidden = false;

    this.els.playerAvatar.textContent = this.playerProfile.icon;
    this.els.playerAvatar.style.setProperty('--avatar-bg', this.playerProfile.color);
    this.els.playerName.textContent = this.playerProfile.name;

    this.els.opponentAvatar.textContent = this.botProfile.icon;
    this.els.opponentAvatar.style.setProperty('--avatar-bg', this.botProfile.color);
    this.els.opponentName.textContent = this.botProfile.name;

    window.addEventListener('keydown', this.handleKeyDown);
    this.startNewBotMatch();
  }

  startNewBotMatch() {
    this.clearTimers();
    this.rounds = this.buildRoundsForMatch(Date.now());
    this.roundIndex = 0;
    this.playerScore = 0;
    this.opponentScore = 0;
    this.solvedCount = 0;
    this.fastestTimeSec = null;
    this.isActive = true;

    this.els.gameoverModal.hidden = true;
    this.updateScoreDisplay();
    this.beginBotRound();
  }

  beginBotRound() {
    if (!this.isActive || this.mode !== 'bot') return;
    this.clearTimers();

    const roundObj = this.rounds[this.roundIndex];
    if (!roundObj) {
      this.finishBotMatch();
      return;
    }

    this.setupRoundBoard(roundObj);
    this.timeLeft = WS_ROUND_DURATION_SEC;
    this.updateTimerUI();

    const roundStart = performance.now();
    this.timerInterval = setInterval(() => {
      if (!this.isActive || this.roundResolved) return;
      const elapsedSec = (performance.now() - roundStart) / 1000;
      this.timeLeft = Math.max(0, WS_ROUND_DURATION_SEC - elapsedSec);
      this.updateTimerUI();

      if (this.timeLeft <= 0) {
        this.finishBotRound();
      }
    }, 80);

    // Bot Leo attempts to solve after 5.5s - 12.5s (85% solve chance)
    const botWillSolve = Math.random() < 0.85;
    if (botWillSolve) {
      const botDelayMs = 5500 + Math.random() * 6800;
      this.botTimeout = setTimeout(() => {
        if (!this.isActive || this.roundResolved) return;
        const botRemaining = Math.max(1, Math.ceil(this.timeLeft));
        const botPoints = 10 + botRemaining;
        this.opponentSolvedRound = true;
        this.opponentScore += botPoints;
        this.updateScoreDisplay();
        this.setOpponentState(`✓ +${botPoints} đ`, true);

        if (this.hasSolvedRound) {
          this.finishBotRound();
        }
      }, botDelayMs);
    }
  }

  finishBotRound() {
    if (this.roundResolved) return;
    this.roundResolved = true;
    this.clearTimers();
    this.setControlsDisabled(true);

    const roundObj = this.rounds[this.roundIndex];
    if (!this.hasSolvedRound && roundObj) {
      this.setPlayerState('Hết giờ', false);
      this.setFeedback(`⏱️ Hết giờ! Đáp án đúng là: ${roundObj.word.toUpperCase()} (${roundObj.meaning})`, 'info');
    }
    if (!this.opponentSolvedRound) {
      this.setOpponentState('Hết giờ', false);
    }

    this.nextRoundTimeout = setTimeout(() => {
      if (!this.isActive) return;
      if (this.roundIndex + 1 < this.rounds.length) {
        this.roundIndex += 1;
        this.beginBotRound();
      } else {
        this.finishBotMatch();
      }
    }, WS_INTERMISSION_MS);
  }

  finishBotMatch() {
    this.isActive = false;
    this.clearTimers();

    if (this.playerScore > 0 && this.onScoreEarned) {
      this.onScoreEarned(this.playerScore, this.solvedCount);
    }

    let emoji = '🤝';
    let title = 'Hòa điểm với Bot Leo!';
    if (this.playerScore > this.opponentScore) {
      emoji = '🏆';
      title = 'Bạn đã chiến thắng!';
    } else if (this.playerScore < this.opponentScore) {
      emoji = '💪';
      title = 'Bot Leo nhanh hơn một chút!';
    }

    this.renderGameoverModal({
      emoji,
      title,
      subtitle: `Kết quả sau ${WS_TOTAL_ROUNDS} câu: Bạn ${this.playerScore} đ — ${this.botProfile.name} ${this.opponentScore} đ.`,
      score: this.playerScore,
      solvedCount: this.solvedCount,
      fastestTimeSec: this.fastestTimeSec,
    });
  }

  // ==========================================================================
  // MODE 2: REAL-TIME SOLO PVP (`matches/word-scramble/{matchId}`)
  // ==========================================================================

  async startOnlineMatch({ matchId, playerProfile, opponentProfile }) {
    this.stop();
    this.mode = 'pvp';
    this.matchId = matchId;
    this.playerProfile = { ...playerProfile };
    this.opponentProfile = { ...opponentProfile };
    this.opponentId = opponentProfile.id;
    this.lastSyncedRoundIdx = -1;
    this.txInFlight = false;
    this.gameoverShownForMatch = null;
    this.solvedCount = 0;
    this.fastestTimeSec = null;
    this.isActive = true;

    this.els.modeBadge.textContent = '⚔️ Solo Trực Tuyến';
    this.els.modeBadge.classList.add('wc-mode-badge--pvp');
    this.els.restartTopBtn.hidden = true;
    this.els.playAgainBtn.hidden = true;
    this.els.gameoverModal.hidden = true;
    this.setFeedback('');

    this.els.playerAvatar.textContent = this.playerProfile.icon;
    this.els.playerAvatar.style.setProperty('--avatar-bg', this.playerProfile.color);
    this.els.playerName.textContent = this.playerProfile.name;

    this.els.opponentAvatar.textContent = this.opponentProfile.icon;
    this.els.opponentAvatar.style.setProperty('--avatar-bg', this.opponentProfile.color);
    this.els.opponentName.textContent = this.opponentProfile.name;

    window.addEventListener('keydown', this.handleKeyDown);

    this.matchUnsubscribe = this.rt.subscribePath(`matches/word-scramble/${matchId}`, (match) => {
      this.handleOnlineMatchSnapshot(match);
    });

    this.timerInterval = setInterval(() => {
      this.tickOnlineTimer();
    }, 80);
  }

  handleOnlineMatchSnapshot(match) {
    if (!match || this.mode !== 'pvp') return;

    const myId = this.rt.playerId;
    const players = match.players || {};
    const me = players[myId] || { score: 0, solvedCount: 0 };
    const oppId = Object.keys(players).find((id) => id !== myId) || this.opponentId;
    this.opponentId = oppId;
    const opp = players[oppId] || this.opponentProfile || { name: 'Đối thủ', score: 0 };

    if (opp.name) this.els.opponentName.textContent = opp.name;
    if (opp.icon) this.els.opponentAvatar.textContent = opp.icon;
    if (opp.color) this.els.opponentAvatar.style.setProperty('--avatar-bg', opp.color);

    this.playerScore = Number(me.score) || 0;
    this.opponentScore = Number(opp.score) || 0;
    this.solvedCount = Number(me.solvedCount) || 0;
    this.updateScoreDisplay();

    this.rounds = toArray(match.rounds);
    const serverRoundIdx = Number(match.currentRound) || 0;

    if (match.status === 'playing') {
      this.isActive = true;
      this.roundDeadline = Number(match.roundDeadline) || this.rt.getServerNow() + WS_ROUND_DURATION_MS;

      if (serverRoundIdx !== this.lastSyncedRoundIdx) {
        this.lastSyncedRoundIdx = serverRoundIdx;
        this.roundIndex = serverRoundIdx;
        const roundObj = this.rounds[this.roundIndex];
        if (roundObj) {
          this.setupRoundBoard(roundObj);
        }
      }

      const submissions = match.roundSubmissions?.[this.roundIndex] || {};
      const mySub = submissions[myId];
      const oppSub = oppId ? submissions[oppId] : null;

      if (mySub && !this.hasSolvedRound) {
        this.hasSolvedRound = true;
        this.setControlsDisabled(true);
        this.setPlayerState(`✓ +${mySub.points} đ`, true);
        this.renderBoard();
      }

      if (oppSub) {
        this.opponentSolvedRound = true;
        this.setOpponentState(`✓ +${oppSub.points} đ`, true);
      } else {
        this.setOpponentState('Đang xếp...', false);
      }

      if (mySub && oppSub && !this.roundResolved) {
        this.roundResolved = true;
        const roundObj = this.rounds[this.roundIndex];
        if (roundObj) {
          this.setFeedback(
            `⚡ Cả 2 đều xếp xong "${roundObj.word.toUpperCase()}"! Chuyển câu tiếp theo...`,
            'success'
          );
        }
        this.scheduleOnlineAdvance(this.roundIndex);
      }

      this.tickOnlineTimer();
    } else if (match.status === 'finished') {
      this.isActive = false;
      this.roundResolved = true;
      this.setControlsDisabled(true);

      if (this.gameoverShownForMatch === this.matchId) return;
      this.gameoverShownForMatch = this.matchId;

      if (!this.scoreCommittedForMatch.has(this.matchId)) {
        this.scoreCommittedForMatch.add(this.matchId);
        if (this.playerScore > 0 && this.onScoreEarned) {
          this.onScoreEarned(this.playerScore, this.solvedCount);
        }
      }

      let emoji = '🤝';
      let title = 'Hòa điểm Solo!';
      let subtitle = `Sau ${WS_TOTAL_ROUNDS} câu: Bạn ${this.playerScore} đ — ${opp.name} ${this.opponentScore} đ.`;

      if (match.endReason === 'forfeit') {
        if (match.winnerId === myId) {
          emoji = '🏆';
          title = 'Chiến thắng Solo!';
          subtitle = `${opp.name} đã rời trận đấu. Bạn ghi được ${this.playerScore} điểm!`;
        } else {
          emoji = '👋';
          title = 'Bạn đã rời trận đấu';
          subtitle = `Chiến thắng thuộc về ${opp.name}.`;
        }
      } else if (this.playerScore > this.opponentScore) {
        emoji = '🏆';
        title = 'Chiến thắng Solo Xếp chữ!';
      } else if (this.playerScore < this.opponentScore) {
        emoji = '💪';
        title = `${opp.name} chiến thắng!`;
      }

      this.renderGameoverModal({
        emoji,
        title,
        subtitle,
        score: this.playerScore,
        solvedCount: this.solvedCount,
        fastestTimeSec: this.fastestTimeSec,
      });
    }
  }

  tickOnlineTimer() {
    if (this.mode !== 'pvp' || !this.isActive || !this.roundDeadline) return;

    const now = this.rt.getServerNow();
    this.timeLeft = Math.max(0, (this.roundDeadline - now) / 1000);
    this.updateTimerUI();

    if (now >= this.roundDeadline + 250 && !this.roundResolved) {
      this.roundResolved = true;
      this.setControlsDisabled(true);
      const roundObj = this.rounds[this.roundIndex];
      if (!this.hasSolvedRound && roundObj) {
        this.setPlayerState('Hết giờ', false);
        this.setFeedback(
          `⏱️ Hết giờ! Đáp án: ${roundObj.word.toUpperCase()} (${roundObj.meaning})`,
          'info'
        );
      }
      this.scheduleOnlineAdvance(this.roundIndex);
    }
  }

  async submitOnlineRoundSolve(points, solveDuration) {
    if (!this.matchId) return;
    const myId = this.rt.playerId;
    const targetRound = this.roundIndex;

    await this.rt.transactionPath(`matches/word-scramble/${this.matchId}`, (cur) => {
      if (cur === null || cur.status !== 'playing') return undefined;
      if (Number(cur.currentRound) !== targetRound) return undefined;

      if (!cur.roundSubmissions) cur.roundSubmissions = {};
      if (!cur.roundSubmissions[targetRound]) cur.roundSubmissions[targetRound] = {};
      if (cur.roundSubmissions[targetRound][myId]) return undefined;

      cur.roundSubmissions[targetRound][myId] = {
        points,
        solveDuration: Number(solveDuration.toFixed(1)),
        at: this.rt.getServerNow(),
      };

      if (cur.players?.[myId]) {
        cur.players[myId].score = (Number(cur.players[myId].score) || 0) + points;
        cur.players[myId].solvedCount = (Number(cur.players[myId].solvedCount) || 0) + 1;
      }

      return cur;
    });
  }

  scheduleOnlineAdvance(fromRoundIdx) {
    if (this.nextRoundTimeout) clearTimeout(this.nextRoundTimeout);
    this.nextRoundTimeout = setTimeout(() => {
      this.advanceOnlineRound(fromRoundIdx);
    }, WS_INTERMISSION_MS);
  }

  async advanceOnlineRound(fromRoundIdx) {
    if (!this.matchId || this.txInFlight) return;
    this.txInFlight = true;
    try {
      await this.rt.transactionPath(`matches/word-scramble/${this.matchId}`, (cur) => {
        if (cur === null || cur.status !== 'playing') return undefined;
        if (Number(cur.currentRound) !== fromRoundIdx) return undefined;

        const roundsArr = toArray(cur.rounds);
        const nextIdx = fromRoundIdx + 1;
        if (nextIdx >= roundsArr.length) {
          cur.status = 'finished';
          cur.endReason = 'completed';
          const pEntries = Object.entries(cur.players || {});
          if (pEntries.length >= 2) {
            const [idA, pA] = pEntries[0];
            const [idB, pB] = pEntries[1];
            const sA = Number(pA.score) || 0;
            const sB = Number(pB.score) || 0;
            cur.winnerId = sA > sB ? idA : sB > sA ? idB : null;
          }
        } else {
          cur.currentRound = nextIdx;
          cur.roundDeadline = this.rt.getServerNow() + WS_ROUND_DURATION_MS;
        }
        return cur;
      });
    } finally {
      this.txInFlight = false;
    }
  }

  async forfeitOnlineMatch() {
    if (!this.matchId) return;
    const myId = this.rt.playerId;
    await this.rt.transactionPath(`matches/word-scramble/${this.matchId}`, (cur) => {
      if (cur === null || cur.status !== 'playing') return undefined;
      const pIds = Object.keys(cur.players || {});
      const winnerId = pIds.find((id) => id !== myId) || null;
      cur.status = 'finished';
      cur.endReason = 'forfeit';
      cur.winnerId = winnerId;
      return cur;
    });
  }

  // ==========================================================================
  // SHARED UI & CLEANUP HELPERS
  // ==========================================================================

  stop() {
    this.isActive = false;
    this.clearTimers();
    window.removeEventListener('keydown', this.handleKeyDown);
    if (this.matchUnsubscribe) {
      this.matchUnsubscribe();
      this.matchUnsubscribe = null;
    }
    this.matchId = null;
  }

  clearTimers() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    if (this.botTimeout) {
      clearTimeout(this.botTimeout);
      this.botTimeout = null;
    }
    if (this.nextRoundTimeout) {
      clearTimeout(this.nextRoundTimeout);
      this.nextRoundTimeout = null;
    }
  }

  setControlsDisabled(disabled) {
    this.els.backspaceBtn.disabled = disabled;
    this.els.shuffleBtn.disabled = disabled;
    this.els.clearBtn.disabled = disabled;
  }

  updateTimerUI() {
    const ratio = Math.max(0, Math.min(1, this.timeLeft / WS_ROUND_DURATION_SEC));
    this.els.timerFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    this.els.timerText.textContent = `${Math.ceil(this.timeLeft)}s`;

    this.els.timerFill.classList.remove('wc-timer-fill--warn', 'wc-timer-fill--danger');
    if (this.timeLeft <= 4) {
      this.els.timerFill.classList.add('wc-timer-fill--danger');
    } else if (this.timeLeft <= 7) {
      this.els.timerFill.classList.add('wc-timer-fill--warn');
    }
  }

  updateScoreDisplay() {
    this.els.playerScore.textContent = `${this.playerScore} đ`;
    this.els.opponentScore.textContent = `${this.opponentScore} đ`;
  }

  setPlayerState(text, solved = false) {
    this.els.playerState.textContent = text;
    this.els.playerCard.classList.toggle('wc-fighter--active', solved);
  }

  setOpponentState(text, solved = false) {
    this.els.opponentState.textContent = text;
    this.els.opponentCard.classList.toggle('wc-fighter--active', solved);
  }

  setFeedback(msg, type = '') {
    this.els.feedback.textContent = msg;
    this.els.feedback.className = 'ws-feedback';
    if (type === 'success') this.els.feedback.classList.add('ws-feedback--success');
    else if (type === 'error') this.els.feedback.classList.add('ws-feedback--error');
    else if (type === 'info') this.els.feedback.classList.add('ws-feedback--info');
  }

  renderGameoverModal({ emoji, title, subtitle, score, solvedCount, fastestTimeSec }) {
    this.els.gameoverEmoji.textContent = emoji;
    this.els.gameoverTitle.textContent = title;
    this.els.gameoverSubtitle.textContent = subtitle;

    this.els.gameoverStats.innerHTML = `
      <div class="lb-stat">
        <div class="lb-stat__value">+${score} đ</div>
        <div class="lb-stat__label">Điểm đạt được</div>
      </div>
      <div class="lb-stat">
        <div class="lb-stat__value">${solvedCount}/${WS_TOTAL_ROUNDS}</div>
        <div class="lb-stat__label">Câu đúng</div>
      </div>
      <div class="lb-stat">
        <div class="lb-stat__value">${fastestTimeSec !== null ? `${fastestTimeSec.toFixed(1)}s` : '—'}</div>
        <div class="lb-stat__label">Nhanh nhất</div>
      </div>
    `;

    this.els.gameoverModal.hidden = false;
  }
}
