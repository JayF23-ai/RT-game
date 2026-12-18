// Mini-game: Word Chain (Nối từ Tiếng Anh)
// Supports BOTH:
// 1. Solo PvP Real-time Match (`matches/word-chain/{matchId}` on Firebase RTDB)
// 2. Practice vs Simulated Bot (`Bot Leo`)

import { toArray } from '../firebase-client.js';

export const TURN_DURATION_SEC = 25;
const TURN_DURATION_MS = TURN_DURATION_SEC * 1000;

const STEM_EXCEPTIONS = new Set([
  'morning',
  'evening',
  'spring',
  'string',
  'thing',
  'bring',
  'swing',
  'sing',
  'ring',
  'king',
  'wing',
  'bus',
  'gas',
  'yes',
  'glass',
  'dress',
  'grass',
  'class',
  'chess',
  'press',
  'cross',
  'boss',
  'loss',
  'mess',
  'less',
  'bed',
  'red',
  'fed',
  'led',
  'wed',
  'shed',
  'sled',
  'speed',
  'need',
  'seed',
  'feed',
  'weed',
]);

// Normalize English word to its base stem to prevent -s/-es/-ing/-ed duplicates
export function getWordStem(word) {
  const w = String(word || '').trim().toLowerCase();
  if (w.length <= 3 || STEM_EXCEPTIONS.has(w)) {
    return w;
  }

  // -ies -> -y (e.g. cities -> city, stories -> story)
  if (w.length > 4 && w.endsWith('ies')) {
    return `${w.slice(0, -3)}y`;
  }

  // -ied -> -y (e.g. studied -> study, tried -> try)
  if (w.length > 4 && w.endsWith('ied')) {
    return `${w.slice(0, -3)}y`;
  }

  // -ing (e.g. running -> run, playing -> play, stopping -> stop)
  if (w.length > 4 && w.endsWith('ing')) {
    let base = w.slice(0, -3);
    if (base.length >= 3 && /([bcdfghjklmnpqrstvwxyz])\1$/.test(base)) {
      base = base.slice(0, -1);
    }
    return base;
  }

  // -ed (e.g. stopped -> stop, walked -> walk, played -> play)
  if (w.length > 4 && w.endsWith('ed')) {
    let base = w.slice(0, -2);
    if (base.length >= 3 && /([bcdfghjklmnpqrstvwxyz])\1$/.test(base)) {
      base = base.slice(0, -1);
    }
    return base;
  }

  // -es after sibilants / o (e.g. boxes -> box, glasses -> glass, buses -> bus, watches -> watch)
  if (w.length > 4 && /(ches|shes|xes|zes|sses|oes|uses)$/.test(w)) {
    return w.slice(0, -2);
  }

  // -s (skip words ending in ss, us, is like glass, dress, bus, tennis)
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) {
    return w.slice(0, -1);
  }

  return w;
}

const EXTRA_BOT_WORDS = [
  { word: 'ant', meaning: 'con kiến' },
  { word: 'art', meaning: 'nghệ thuật' },
  { word: 'bird', meaning: 'con chim' },
  { word: 'bread', meaning: 'bánh mì' },
  { word: 'cat', meaning: 'con mèo' },
  { word: 'chair', meaning: 'cái ghế' },
  { word: 'city', meaning: 'thành phố' },
  { word: 'dog', meaning: 'con chó' },
  { word: 'duck', meaning: 'con vịt' },
  { word: 'egg', meaning: 'quả trứng' },
  { word: 'eye', meaning: 'đôi mắt' },
  { word: 'fish', meaning: 'con cá' },
  { word: 'flower', meaning: 'bông hoa' },
  { word: 'friend', meaning: 'người bạn' },
  { word: 'game', meaning: 'trò chơi' },
  { word: 'gift', meaning: 'món quà' },
  { word: 'glass', meaning: 'cái ly' },
  { word: 'gold', meaning: 'vàng' },
  { word: 'hat', meaning: 'cái mũ' },
  { word: 'heart', meaning: 'trái tim' },
  { word: 'ice', meaning: 'nước đá' },
  { word: 'island', meaning: 'hòn đảo' },
  { word: 'jacket', meaning: 'áo khoác' },
  { word: 'juice', meaning: 'nước ép' },
  { word: 'kite', meaning: 'con diều' },
  { word: 'leaf', meaning: 'chiếc lá' },
  { word: 'lemon', meaning: 'quả chanh' },
  { word: 'lion', meaning: 'con sư tử' },
  { word: 'milk', meaning: 'sữa' },
  { word: 'moon', meaning: 'mặt trăng' },
  { word: 'mountain', meaning: 'ngọn núi' },
  { word: 'nest', meaning: 'tổ chim' },
  { word: 'owl', meaning: 'chim cú' },
  { word: 'park', meaning: 'công viên' },
  { word: 'pen', meaning: 'cây bút' },
  { word: 'queen', meaning: 'nữ hoàng' },
  { word: 'road', meaning: 'con đường' },
  { word: 'robot', meaning: 'người máy' },
  { word: 'sand', meaning: 'cát' },
  { word: 'sea', meaning: 'biển' },
  { word: 'ship', meaning: 'con tàu' },
  { word: 'smile', meaning: 'nụ cười' },
  { word: 'snow', meaning: 'tuyết' },
  { word: 'sun', meaning: 'mặt trời' },
  { word: 'tea', meaning: 'trà' },
  { word: 'train', meaning: 'tàu hỏa' },
  { word: 'umbrella', meaning: 'cái ô' },
  { word: 'village', meaning: 'ngôi làng' },
  { word: 'voice', meaning: 'giọng nói' },
  { word: 'watch', meaning: 'đồng hồ' },
  { word: 'wind', meaning: 'cơn gió' },
  { word: 'wolf', meaning: 'chó sói' },
  { word: 'xray', meaning: 'tia X' },
  { word: 'yarn', meaning: 'cuộn len' },
  { word: 'zebra', meaning: 'ngựa vằn' },
  { word: 'zoo', meaning: 'sở thú' },
];

export class WordChainGame {
  constructor({ realtimeService, onScoreEarned, onExit }) {
    this.rt = realtimeService;
    this.onScoreEarned = onScoreEarned;
    this.onExit = onExit;

    this.vocabList = [];
    this.vocabMap = new Map();
    this.botPool = [];

    this.mode = 'bot'; // 'bot' | 'pvp'
    this.playerProfile = { name: 'Bạn', color: '#2F855A', icon: '🦊' };
    this.botProfile = { name: 'Bot Leo', color: '#2563EB', icon: '🦉' };

    // Shared state
    this.usedWords = new Set();
    this.currentWord = '';
    this.requiredLetter = '';
    this.turn = 'player';
    this.isActive = false;

    this.playerScore = 0;
    this.botScore = 0;
    this.playerWordsCount = 0;
    this.longestPlayerWord = '';

    this.timeLeft = TURN_DURATION_SEC;
    this.timerInterval = null;
    this.botTimeout = null;

    // Online PvP match state
    this.matchId = null;
    this.opponentId = null;
    this.opponentProfile = null;
    this.matchUnsubscribe = null;
    this.turnDeadline = 0;
    this.currentTurnPlayerId = null;
    this.lastHistorySig = '';
    this.lastTurnOwner = null;
    this.submittingPvp = false;
    this.timeoutTxInFlight = false;
    this.winBonusClaimedMatches = new Set();
    this.gameoverShownForMatch = null;

    this.els = {
      backBtn: document.getElementById('wc-back-btn'),
      restartTopBtn: document.getElementById('wc-restart-top-btn'),
      modeBadge: document.getElementById('wc-mode-badge'),
      playerCard: document.getElementById('wc-player-card'),
      botCard: document.getElementById('wc-bot-card'),
      playerAvatar: document.getElementById('wc-player-avatar'),
      playerName: document.getElementById('wc-player-name'),
      playerScore: document.getElementById('wc-player-score'),
      botAvatar: document.getElementById('wc-bot-avatar'),
      botName: document.getElementById('wc-bot-name'),
      botScore: document.getElementById('wc-bot-score'),
      turnLabel: document.getElementById('wc-turn-label'),
      timerFill: document.getElementById('wc-timer-fill'),
      timerText: document.getElementById('wc-timer-text'),
      currentWord: document.getElementById('wc-current-word'),
      currentMeaning: document.getElementById('wc-current-meaning'),
      requiredLetter: document.getElementById('wc-required-letter'),
      history: document.getElementById('wc-history'),
      form: document.getElementById('wc-form'),
      input: document.getElementById('wc-word-input'),
      hintBtn: document.getElementById('wc-hint-btn'),
      submitBtn: document.getElementById('wc-submit-btn'),
      feedback: document.getElementById('wc-feedback'),
      gameoverModal: document.getElementById('wc-gameover'),
      gameoverEmoji: document.getElementById('wc-gameover-emoji'),
      gameoverTitle: document.getElementById('wc-gameover-title'),
      gameoverSubtitle: document.getElementById('wc-gameover-subtitle'),
      gameoverStats: document.getElementById('wc-gameover-stats'),
      playAgainBtn: document.getElementById('wc-play-again-btn'),
      gameoverLobbyBtn: document.getElementById('wc-gameover-lobby-btn'),
    };

    this.bindEvents();
  }

  bindEvents() {
    this.els.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.mode === 'pvp') {
        this.handlePvpSubmit();
      } else {
        this.handleBotModeSubmit();
      }
    });

    this.els.hintBtn.addEventListener('click', () => this.showHint());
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
    this.vocabMap.clear();
    this.botPool = [];

    for (const item of this.vocabList) {
      const w = item.word.toLowerCase().trim();
      this.vocabMap.set(w, item.meaning);
      this.botPool.push({ word: w, meaning: item.meaning, fromCore: true });
    }

    for (const extra of EXTRA_BOT_WORDS) {
      const w = extra.word.toLowerCase().trim();
      if (!this.vocabMap.has(w)) {
        this.vocabMap.set(w, extra.meaning);
        this.botPool.push({ word: w, meaning: extra.meaning, fromCore: false });
      }
    }
  }

  pickRandomStarter() {
    const pool = this.vocabList.length > 0 ? this.vocabList : EXTRA_BOT_WORDS;
    const item = pool[Math.floor(Math.random() * pool.length)];
    return {
      word: item.word.toLowerCase().trim(),
      meaning: item.meaning,
    };
  }

  pickDeterministicStarter(seed) {
    const pool = this.vocabList.length > 0 ? this.vocabList : EXTRA_BOT_WORDS;
    const idx = Math.abs(Number(seed) || 0) % pool.length;
    const item = pool[idx];
    return {
      word: item.word.toLowerCase().trim(),
      meaning: item.meaning,
    };
  }

  // ==========================================================================
  // MODE 1: PRACTICE VS BOT
  // ==========================================================================

  startBotMatch(playerProfile) {
    this.stop();
    this.mode = 'bot';
    this.playerProfile = { ...playerProfile };

    if (this.els.modeBadge) {
      this.els.modeBadge.textContent = 'Đấu với Bot';
      this.els.modeBadge.classList.remove('wc-mode-badge--pvp');
    }
    this.els.restartTopBtn.hidden = false;
    this.els.playAgainBtn.hidden = false;

    this.els.playerAvatar.textContent = this.playerProfile.icon;
    this.els.playerAvatar.style.setProperty('--avatar-bg', this.playerProfile.color);
    this.els.playerName.textContent = this.playerProfile.name;

    this.els.botAvatar.textContent = this.botProfile.icon;
    this.els.botAvatar.style.setProperty('--avatar-bg', this.botProfile.color);
    this.els.botName.textContent = this.botProfile.name;

    this.startNewBotMatch();
  }

  startNewBotMatch() {
    this.clearTimers();
    this.usedWords.clear();
    this.playerScore = 0;
    this.botScore = 0;
    this.playerWordsCount = 0;
    this.longestPlayerWord = '';
    this.isActive = true;

    this.els.gameoverModal.hidden = true;
    this.els.history.innerHTML = '';
    this.setFeedback('');
    this.updateScoreDisplay();

    const starter = this.pickRandomStarter();
    this.usedWords.add(starter.word);
    this.currentWord = starter.word;
    this.requiredLetter = starter.word[starter.word.length - 1];

    this.renderSpotlight(starter.word, starter.meaning);
    this.appendHistory(
      'system',
      `Từ mở đầu: ${starter.word.toUpperCase()} (${starter.meaning}) — Bắt đầu nối từ!`
    );

    this.beginBotTurn('player');
  }

  beginBotTurn(who) {
    if (!this.isActive || this.mode !== 'bot') return;
    this.clearTimers();
    this.turn = who;
    this.timeLeft = TURN_DURATION_SEC;

    const isPlayerTurn = who === 'player';
    this.els.playerCard.classList.toggle('wc-fighter--active', isPlayerTurn);
    this.els.botCard.classList.toggle('wc-fighter--active', !isPlayerTurn);
    this.els.turnLabel.textContent = isPlayerTurn
      ? 'Lượt của bạn'
      : `${this.botProfile.name} đang nghĩ...`;

    this.els.input.disabled = !isPlayerTurn;
    this.els.submitBtn.disabled = !isPlayerTurn;
    this.els.hintBtn.disabled = !isPlayerTurn;

    if (isPlayerTurn) {
      this.els.input.placeholder = `Nhập từ bắt đầu bằng "${this.requiredLetter.toUpperCase()}"...`;
      this.els.input.value = '';
      setTimeout(() => this.els.input.focus(), 20);
    } else {
      this.els.input.placeholder = 'Đang chờ lượt của Bot...';
    }

    this.updateTimerUI();

    const startTime = performance.now();
    this.timerInterval = setInterval(() => {
      if (!this.isActive) return;
      const elapsedSec = (performance.now() - startTime) / 1000;
      this.timeLeft = Math.max(0, TURN_DURATION_SEC - elapsedSec);
      this.updateTimerUI();

      if (this.timeLeft <= 0) {
        this.clearTimers();
        if (this.turn === 'player') {
          this.endBotMatch('timeout_player');
        } else {
          this.endBotMatch('timeout_bot');
        }
      }
    }, 80);

    if (!isPlayerTurn) {
      const thinkMs = 1100 + Math.random() * 1000;
      this.botTimeout = setTimeout(() => this.performBotMove(), thinkMs);
    }
  }

  handleBotModeSubmit() {
    if (!this.isActive || this.turn !== 'player') return;

    const raw = this.validateWordInput();
    if (!raw) return;

    this.setFeedback('');
    const points = raw.length;
    const meaning = this.vocabMap.get(raw) || '';

    this.usedWords.add(raw);
    this.currentWord = raw;
    this.requiredLetter = raw[raw.length - 1];

    this.playerScore += points;
    this.playerWordsCount += 1;
    if (raw.length > this.longestPlayerWord.length) {
      this.longestPlayerWord = raw;
    }

    this.updateScoreDisplay();
    this.renderSpotlight(raw, meaning);
    this.appendHistory('player', raw, meaning, points);

    if (this.onScoreEarned) {
      this.onScoreEarned(points, 1);
    }

    this.beginBotTurn('bot');
  }

  performBotMove() {
    if (!this.isActive || this.turn !== 'bot') return;

    const candidates = this.botPool.filter(
      (item) =>
        item.word[0] === this.requiredLetter &&
        !this.usedWords.has(item.word) &&
        !this.findSameStemWord(item.word)
    );

    if (candidates.length === 0) {
      this.endBotMatch('bot_out_of_words');
      return;
    }

    const coreCandidates = candidates.filter((c) => c.fromCore);
    const pool = coreCandidates.length > 0 ? coreCandidates : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    const points = chosen.word.length;
    this.usedWords.add(chosen.word);
    this.currentWord = chosen.word;
    this.requiredLetter = chosen.word[chosen.word.length - 1];
    this.botScore += points;

    this.updateScoreDisplay();
    this.renderSpotlight(chosen.word, chosen.meaning);
    this.appendHistory('bot', chosen.word, chosen.meaning, points);

    this.beginBotTurn('player');
  }

  endBotMatch(reason) {
    this.isActive = false;
    this.clearTimers();
    this.els.input.disabled = true;
    this.els.submitBtn.disabled = true;
    this.els.hintBtn.disabled = true;

    let emoji = '⏱️';
    let title = 'Hết giờ!';
    let subtitle = `Bạn đã hết ${TURN_DURATION_SEC} giây ở chữ cái "${this.requiredLetter.toUpperCase()}".`;

    if (reason === 'bot_out_of_words' || reason === 'timeout_bot') {
      const bonus = 10;
      this.playerScore += bonus;
      this.updateScoreDisplay();
      if (this.onScoreEarned) {
        this.onScoreEarned(bonus, 0);
      }
      emoji = '🏆';
      title = 'Bạn đã chiến thắng!';
      subtitle = `${this.botProfile.name} không tìm được từ nối tiếp! Thưởng +${bonus} điểm chiến thắng.`;
    } else if (this.playerScore > this.botScore) {
      emoji = '🎉';
      title = 'Hết giờ — Điểm cao hơn Bot!';
      subtitle = `Bạn đạt ${this.playerScore} điểm so với ${this.botScore} điểm của ${this.botProfile.name}.`;
    }

    this.renderGameoverModal({
      emoji,
      title,
      subtitle,
      score: this.playerScore,
      wordsCount: this.playerWordsCount,
      longestWord: this.longestPlayerWord,
    });
  }

  // ==========================================================================
  // MODE 2: REAL-TIME SOLO PVP (`matches/word-chain/{matchId}`)
  // ==========================================================================

  async startOnlineMatch({ matchId, playerProfile, opponentProfile }) {
    this.stop();
    this.mode = 'pvp';
    this.matchId = matchId;
    this.playerProfile = { ...playerProfile };
    this.opponentProfile = { ...opponentProfile };
    this.opponentId = opponentProfile.id;
    this.lastHistorySig = '';
    this.lastTurnOwner = null;
    this.submittingPvp = false;
    this.timeoutTxInFlight = false;
    this.gameoverShownForMatch = null;
    this.isActive = true;

    if (this.els.modeBadge) {
      this.els.modeBadge.textContent = '⚔️ Solo Trực Tuyến';
      this.els.modeBadge.classList.add('wc-mode-badge--pvp');
    }
    this.els.restartTopBtn.hidden = true;
    this.els.playAgainBtn.hidden = true;
    this.els.gameoverModal.hidden = true;
    this.els.history.innerHTML = '';
    this.setFeedback('');

    this.els.playerAvatar.textContent = this.playerProfile.icon;
    this.els.playerAvatar.style.setProperty('--avatar-bg', this.playerProfile.color);
    this.els.playerName.textContent = this.playerProfile.name;

    this.els.botAvatar.textContent = this.opponentProfile.icon;
    this.els.botAvatar.style.setProperty('--avatar-bg', this.opponentProfile.color);
    this.els.botName.textContent = this.opponentProfile.name;

    await this.rt.registerMatchPresence(matchId);

    this.matchUnsubscribe = this.rt.subscribePath(`matches/word-chain/${matchId}`, (match) => {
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
    const me = players[myId] || { score: 0, wordsCount: 0, longestWord: '' };
    const oppId = Object.keys(players).find((id) => id !== myId) || this.opponentId;
    this.opponentId = oppId;
    const opp = players[oppId] || this.opponentProfile || { name: 'Đối thủ', score: 0 };

    if (opp.name) this.els.botName.textContent = opp.name;
    if (opp.icon) this.els.botAvatar.textContent = opp.icon;
    if (opp.color) this.els.botAvatar.style.setProperty('--avatar-bg', opp.color);

    this.playerScore = Number(me.score) || 0;
    this.botScore = Number(opp.score) || 0;
    this.playerWordsCount = Number(me.wordsCount) || 0;
    this.longestPlayerWord = me.longestWord || '';
    this.updateScoreDisplay();

    const usedArr = toArray(match.usedWords);
    this.usedWords = new Set(usedArr.map((w) => String(w).toLowerCase()));
    this.currentWord = String(match.currentWord || '').toLowerCase();
    this.requiredLetter = String(match.requiredLetter || '').toLowerCase();

    if (this.currentWord) {
      this.renderSpotlight(this.currentWord, match.currentMeaning || this.vocabMap.get(this.currentWord) || '');
    }

    // Sync history cleanly whenever snapshot content changes (handles transaction rollbacks too)
    const historyArr = toArray(match.history);
    const nextSig = JSON.stringify(historyArr);
    if (nextSig !== this.lastHistorySig) {
      this.lastHistorySig = nextSig;
      this.els.history.innerHTML = '';
      for (const item of historyArr) {
        if (!item) continue;
        if (item.type === 'system') {
          this.appendHistory('system', item.text);
        } else {
          const whoType = item.playerId === myId ? 'player' : 'bot';
          this.appendHistory(whoType, item.word, item.meaning, item.points, item.playerName);
        }
      }
    }

    // Detect opponent disconnect mid-game
    if (match.status === 'playing' && opp && opp.connected === false) {
      this.claimOpponentDisconnectWin();
      return;
    }

    if (match.status === 'playing') {
      this.isActive = true;
      this.turnDeadline = Number(match.turnDeadline) || this.rt.getServerNow() + TURN_DURATION_MS;
      this.currentTurnPlayerId = match.turn;

      const isMyTurn = match.turn === myId;
      this.turn = isMyTurn ? 'player' : 'bot';

      this.els.playerCard.classList.toggle('wc-fighter--active', isMyTurn);
      this.els.botCard.classList.toggle('wc-fighter--active', !isMyTurn);
      this.els.turnLabel.textContent = isMyTurn ? 'Lượt của bạn' : `Lượt của ${opp.name}`;

      this.els.input.disabled = !isMyTurn;
      this.els.submitBtn.disabled = !isMyTurn;
      this.els.hintBtn.disabled = !isMyTurn;

      if (this.lastTurnOwner !== match.turn) {
        this.lastTurnOwner = match.turn;
        this.setFeedback('');
        if (isMyTurn) {
          this.els.input.value = '';
          this.els.input.placeholder = `Nhập từ bắt đầu bằng "${this.requiredLetter.toUpperCase()}"...`;
          setTimeout(() => this.els.input.focus(), 20);
        } else {
          this.els.input.value = '';
          this.els.input.placeholder = `Đang chờ ${opp.name} nhập từ...`;
        }
      }

      this.tickOnlineTimer();
    } else if (match.status === 'finished') {
      this.isActive = false;
      this.els.input.disabled = true;
      this.els.submitBtn.disabled = true;
      this.els.hintBtn.disabled = true;

      if (this.gameoverShownForMatch === this.matchId) return;
      this.gameoverShownForMatch = this.matchId;

      const iWon = match.winnerId === myId;
      if (iWon && !this.winBonusClaimedMatches.has(this.matchId)) {
        this.winBonusClaimedMatches.add(this.matchId);
        if (this.onScoreEarned) {
          this.onScoreEarned(10, 0);
        }
      }

      let emoji = iWon ? '🏆' : '⏱️';
      let title = iWon ? 'Chiến thắng Solo!' : 'Kết thúc ván Solo';
      let subtitle = '';

      if (iWon) {
        if (match.endReason === 'forfeit' || match.endReason === 'disconnect') {
          subtitle = `${opp.name} đã rời trận đấu! Bạn được cộng +10 điểm thưởng chiến thắng.`;
        } else {
          subtitle = `${opp.name} đã hết ${TURN_DURATION_SEC} giây suy nghĩ! Bạn được cộng +10 điểm thưởng chiến thắng.`;
        }
      } else {
        if (match.endReason === 'forfeit') {
          subtitle = `Bạn đã rời trận đấu. Chiến thắng thuộc về ${opp.name}.`;
        } else {
          subtitle = `Bạn đã hết ${TURN_DURATION_SEC} giây ở chữ cái "${this.requiredLetter.toUpperCase()}". Chiến thắng thuộc về ${opp.name}!`;
        }
      }

      this.renderGameoverModal({
        emoji,
        title,
        subtitle,
        score: this.playerScore,
        wordsCount: this.playerWordsCount,
        longestWord: this.longestPlayerWord,
      });
    }
  }

  tickOnlineTimer() {
    if (this.mode !== 'pvp' || !this.isActive || !this.turnDeadline) return;

    const now = this.rt.getServerNow();
    this.timeLeft = Math.max(0, (this.turnDeadline - now) / 1000);
    this.updateTimerUI();

    const myId = this.rt.playerId;
    const graceMs = this.currentTurnPlayerId === myId ? 0 : 400;

    if (now >= this.turnDeadline + graceMs && !this.timeoutTxInFlight && this.matchId) {
      this.timeoutTxInFlight = true;
      this.rt
        .transactionPath(`matches/word-chain/${this.matchId}`, (cur) => {
          if (cur === null) return null;
          if (cur.status !== 'playing') return undefined;
          if (this.rt.getServerNow() < Number(cur.turnDeadline)) return undefined;

          const loserId = cur.turn;
          const pIds = Object.keys(cur.players || {});
          const winnerId = pIds.find((id) => id !== loserId) || null;

          cur.status = 'finished';
          cur.endReason = 'timeout';
          cur.loserId = loserId;
          cur.winnerId = winnerId;
          if (winnerId && cur.players?.[winnerId]) {
            cur.players[winnerId].score = (Number(cur.players[winnerId].score) || 0) + 10;
          }
          return cur;
        })
        .finally(() => {
          this.timeoutTxInFlight = false;
        });
    }
  }

  async handlePvpSubmit() {
    if (!this.isActive || this.mode !== 'pvp' || this.submittingPvp) return;
    const myId = this.rt.playerId;
    if (this.currentTurnPlayerId !== myId) return;

    const raw = this.validateWordInput();
    if (!raw) return;

    this.submittingPvp = true;
    this.setFeedback('');
    const meaning = this.vocabMap.get(raw) || '';
    const points = raw.length;

    try {
      const res = await this.rt.transactionPath(`matches/word-chain/${this.matchId}`, (cur) => {
        if (cur === null) return null;
        if (cur.status !== 'playing' || cur.turn !== myId) return undefined;

        const used = toArray(cur.usedWords).map((w) => String(w).toLowerCase());
        const candidateStem = getWordStem(raw);
        const hasSameStem = used.some((u) => getWordStem(u) === candidateStem);
        if (used.includes(raw) || hasSameStem || raw[0] !== String(cur.requiredLetter).toLowerCase()) {
          return undefined;
        }

        const pIds = Object.keys(cur.players || {});
        const nextTurnId = pIds.find((id) => id !== myId) || this.opponentId;
        const now = this.rt.getServerNow();

        cur.usedWords = [...used, raw];
        cur.currentWord = raw;
        cur.currentMeaning = meaning;
        cur.requiredLetter = raw[raw.length - 1];

        const myStats = cur.players[myId] || {
          id: myId,
          name: this.playerProfile.name,
          color: this.playerProfile.color,
          icon: this.playerProfile.icon,
          score: 0,
          wordsCount: 0,
          longestWord: '',
          connected: true,
        };
        myStats.score = (Number(myStats.score) || 0) + points;
        myStats.wordsCount = (Number(myStats.wordsCount) || 0) + 1;
        if (raw.length > (myStats.longestWord || '').length) {
          myStats.longestWord = raw;
        }
        cur.players[myId] = myStats;

        const hist = toArray(cur.history);
        hist.push({
          type: 'move',
          playerId: myId,
          playerName: this.playerProfile.name,
          word: raw,
          meaning,
          points,
          ts: now,
        });
        cur.history = hist;
        cur.turn = nextTurnId;
        cur.turnDeadline = now + TURN_DURATION_MS;
        return cur;
      });

      if (res.committed && this.onScoreEarned) {
        this.onScoreEarned(points, 1);
      }
    } finally {
      this.submittingPvp = false;
    }
  }

  async claimOpponentDisconnectWin() {
    if (!this.matchId || this.timeoutTxInFlight) return;
    const myId = this.rt.playerId;
    this.timeoutTxInFlight = true;
    try {
      await this.rt.transactionPath(`matches/word-chain/${this.matchId}`, (cur) => {
        if (cur === null) return null;
        if (cur.status !== 'playing') return undefined;
        const pIds = Object.keys(cur.players || {});
        const oppId = pIds.find((id) => id !== myId);
        if (!oppId || cur.players[oppId]?.connected !== false) return undefined;

        cur.status = 'finished';
        cur.endReason = 'disconnect';
        cur.loserId = oppId;
        cur.winnerId = myId;
        if (cur.players[myId]) {
          cur.players[myId].score = (Number(cur.players[myId].score) || 0) + 10;
        }
        return cur;
      });
    } finally {
      this.timeoutTxInFlight = false;
    }
  }

  async forfeitOnlineMatch() {
    if (!this.matchId) return;
    const myId = this.rt.playerId;
    await this.rt.transactionPath(`matches/word-chain/${this.matchId}`, (cur) => {
      if (cur === null) return null;
      if (cur.status !== 'playing') return undefined;
      const pIds = Object.keys(cur.players || {});
      const winnerId = pIds.find((id) => id !== myId) || null;
      cur.status = 'finished';
      cur.endReason = 'forfeit';
      cur.loserId = myId;
      cur.winnerId = winnerId;
      if (winnerId && cur.players?.[winnerId]) {
        cur.players[winnerId].score = (Number(cur.players[winnerId].score) || 0) + 10;
      }
      return cur;
    });
  }

  // ==========================================================================
  // SHARED UI & VALIDATION HELPERS
  // ==========================================================================

  findSameStemWord(candidate) {
    const candidateStem = getWordStem(candidate);
    for (const usedWord of this.usedWords) {
      if (getWordStem(usedWord) === candidateStem) {
        return usedWord;
      }
    }
    return null;
  }

  validateWordInput() {
    const raw = this.els.input.value.trim().toLowerCase();
    if (!raw) {
      this.setFeedback(`Hãy nhập một từ bắt đầu bằng chữ "${this.requiredLetter.toUpperCase()}"!`);
      return null;
    }

    if (!/^[a-z]{2,24}$/.test(raw)) {
      this.setFeedback('Chỉ nhập 1 từ tiếng Anh hợp lệ (từ 2 chữ cái trở lên, không dấu cách).');
      return null;
    }

    if (raw[0] !== this.requiredLetter) {
      this.setFeedback(
        `Chữ cái đầu phải là "${this.requiredLetter.toUpperCase()}" (trùng chữ cuối của "${this.currentWord.toUpperCase()}")!`
      );
      return null;
    }

    if (this.usedWords.has(raw)) {
      this.setFeedback(`Từ "${raw.toUpperCase()}" đã được dùng rồi, hãy chọn từ khác!`);
      return null;
    }

    const sameStemWord = this.findSameStemWord(raw);
    if (sameStemWord) {
      this.setFeedback(`Từ này cùng gốc với '${sameStemWord}', hãy chọn từ khác!`);
      return null;
    }

    return raw;
  }

  showHint() {
    if (!this.isActive || this.turn !== 'player') return;
    const match = this.botPool.find(
      (item) =>
        item.word[0] === this.requiredLetter &&
        !this.usedWords.has(item.word) &&
        !this.findSameStemWord(item.word)
    );

    if (match) {
      this.setFeedback(
        `💡 Gợi ý: "${match.meaning}" (${match.word.length} chữ cái, bắt đầu bằng ${match.word[0].toUpperCase()}...)`,
        true
      );
    } else {
      this.setFeedback(
        `💡 Hãy thử nghĩ một từ tiếng Anh bất kỳ bắt đầu bằng "${this.requiredLetter.toUpperCase()}"!`,
        true
      );
    }
    this.els.input.focus();
  }

  stop() {
    this.isActive = false;
    this.clearTimers();
    if (this.matchUnsubscribe) {
      this.matchUnsubscribe();
      this.matchUnsubscribe = null;
    }
    if (this.rt && this.matchId) {
      this.rt.clearMatchPresence();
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
  }

  updateTimerUI() {
    const ratio = Math.max(0, Math.min(1, this.timeLeft / TURN_DURATION_SEC));
    this.els.timerFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    this.els.timerText.textContent = `${Math.ceil(this.timeLeft)}s`;

    this.els.timerFill.classList.remove('wc-timer-fill--warn', 'wc-timer-fill--danger');
    if (this.timeLeft <= 5) {
      this.els.timerFill.classList.add('wc-timer-fill--danger');
    } else if (this.timeLeft <= 10) {
      this.els.timerFill.classList.add('wc-timer-fill--warn');
    }
  }

  renderGameoverModal({ emoji, title, subtitle, score, wordsCount, longestWord }) {
    this.els.gameoverEmoji.textContent = emoji;
    this.els.gameoverTitle.textContent = title;
    this.els.gameoverSubtitle.textContent = subtitle;

    this.els.gameoverStats.innerHTML = `
      <div class="lb-stat">
        <div class="lb-stat__value">+${score} đ</div>
        <div class="lb-stat__label">Điểm trận này</div>
      </div>
      <div class="lb-stat">
        <div class="lb-stat__value">${wordsCount}</div>
        <div class="lb-stat__label">Từ đã nối</div>
      </div>
      <div class="lb-stat">
        <div class="lb-stat__value">${longestWord ? longestWord.toUpperCase() : '—'}</div>
        <div class="lb-stat__label">Từ dài nhất</div>
      </div>
    `;

    this.els.gameoverModal.hidden = false;
  }

  renderSpotlight(word, meaning) {
    const upper = word.toUpperCase();
    const head = upper.slice(0, -1);
    const tail = upper.slice(-1);

    this.els.currentWord.innerHTML = `${head}<span class="last-char">${tail}</span>`;
    this.els.currentMeaning.textContent = meaning
      ? `Nghĩa tiếng Việt: ${meaning}`
      : 'Từ tiếng Anh hợp lệ';
    this.els.requiredLetter.textContent = tail;
  }

  appendHistory(type, wordOrText, meaning = '', points = 0, authorName = '') {
    const row = document.createElement('div');
    row.className = `wc-msg wc-msg--${type}`;

    if (type === 'system') {
      row.textContent = wordOrText;
    } else {
      const left = document.createElement('div');
      const wordSpan = document.createElement('span');
      wordSpan.className = 'wc-msg__word';
      wordSpan.textContent = wordOrText;
      left.appendChild(wordSpan);

      if (meaning) {
        const meanSpan = document.createElement('span');
        meanSpan.className = 'wc-msg__meaning';
        meanSpan.textContent = `(${meaning})`;
        left.appendChild(meanSpan);
      } else if (authorName && this.mode === 'pvp') {
        const meanSpan = document.createElement('span');
        meanSpan.className = 'wc-msg__meaning';
        meanSpan.textContent = `· ${authorName}`;
        left.appendChild(meanSpan);
      }

      const ptsSpan = document.createElement('span');
      ptsSpan.className = 'wc-msg__pts';
      ptsSpan.textContent = `+${points} đ`;

      row.appendChild(left);
      row.appendChild(ptsSpan);
    }

    this.els.history.appendChild(row);
    this.els.history.scrollTop = this.els.history.scrollHeight;
  }

  updateScoreDisplay() {
    this.els.playerScore.textContent = `${this.playerScore} đ`;
    this.els.botScore.textContent = `${this.botScore} đ`;
  }

  setFeedback(message, isInfo = false) {
    this.els.feedback.textContent = message;
    this.els.feedback.classList.toggle('wc-feedback--info', isInfo);
  }
}
