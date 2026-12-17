// Mini-game: Word Chain (Nối từ Tiếng Anh) vs Simulated Bot

const TURN_DURATION_SEC = 12;

// Supplementary basic English words so the bot can respond reliably across letters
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
  constructor({ onScoreEarned, onExit }) {
    this.onScoreEarned = onScoreEarned;
    this.onExit = onExit;

    this.vocabList = [];
    this.vocabMap = new Map();
    this.botPool = [];

    this.playerProfile = { name: 'Bạn', color: '#2F855A', icon: '🦊' };
    this.botProfile = { name: 'Bot Leo', color: '#2563EB', icon: '🦉' };

    this.usedWords = new Set();
    this.currentWord = '';
    this.requiredLetter = '';
    this.turn = 'player'; // 'player' | 'bot'
    this.isActive = false;

    this.playerScore = 0;
    this.botScore = 0;
    this.playerWordsCount = 0;
    this.longestPlayerWord = '';

    this.timeLeft = TURN_DURATION_SEC;
    this.timerInterval = null;
    this.botTimeout = null;

    // Cache DOM elements
    this.els = {
      backBtn: document.getElementById('wc-back-btn'),
      restartTopBtn: document.getElementById('wc-restart-top-btn'),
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
      this.handlePlayerSubmit();
    });

    this.els.hintBtn.addEventListener('click', () => this.showHint());
    this.els.restartTopBtn.addEventListener('click', () => this.startNewMatch());
    this.els.playAgainBtn.addEventListener('click', () => this.startNewMatch());

    const handleBack = () => {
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

  start(playerProfile) {
    this.playerProfile = { ...playerProfile };
    this.els.playerAvatar.textContent = this.playerProfile.icon;
    this.els.playerAvatar.style.setProperty('--avatar-bg', this.playerProfile.color);
    this.els.playerName.textContent = this.playerProfile.name;

    this.els.botAvatar.textContent = this.botProfile.icon;
    this.els.botAvatar.style.setProperty('--avatar-bg', this.botProfile.color);
    this.els.botName.textContent = this.botProfile.name;

    this.startNewMatch();
  }

  stop() {
    this.isActive = false;
    this.clearTimers();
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

  startNewMatch() {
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

    // Pick a starter word from vocab-data.json
    const starterPool = this.vocabList.length > 0 ? this.vocabList : EXTRA_BOT_WORDS;
    const starter = starterPool[Math.floor(Math.random() * starterPool.length)];
    const word = starter.word.toLowerCase();

    this.usedWords.add(word);
    this.currentWord = word;
    this.requiredLetter = word[word.length - 1];

    this.renderSpotlight(word, starter.meaning);
    this.appendHistory('system', `Từ mở đầu: ${word.toUpperCase()} (${starter.meaning}) — Bắt đầu nối từ!`);

    this.beginTurn('player');
  }

  beginTurn(who) {
    if (!this.isActive) return;
    this.clearTimers();
    this.turn = who;
    this.timeLeft = TURN_DURATION_SEC;

    const isPlayerTurn = who === 'player';
    this.els.playerCard.classList.toggle('wc-fighter--active', isPlayerTurn);
    this.els.botCard.classList.toggle('wc-fighter--active', !isPlayerTurn);
    this.els.turnLabel.textContent = isPlayerTurn ? 'Lượt của bạn' : `${this.botProfile.name} đang nghĩ...`;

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
          this.endMatch('timeout_player');
        } else {
          this.endMatch('timeout_bot');
        }
      }
    }, 80);

    if (!isPlayerTurn) {
      const thinkMs = 1100 + Math.random() * 1000;
      this.botTimeout = setTimeout(() => this.performBotMove(), thinkMs);
    }
  }

  updateTimerUI() {
    const ratio = Math.max(0, Math.min(1, this.timeLeft / TURN_DURATION_SEC));
    this.els.timerFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    this.els.timerText.textContent = `${Math.ceil(this.timeLeft)}s`;

    this.els.timerFill.classList.remove('wc-timer-fill--warn', 'wc-timer-fill--danger');
    if (this.timeLeft <= 3) {
      this.els.timerFill.classList.add('wc-timer-fill--danger');
    } else if (this.timeLeft <= 5.5) {
      this.els.timerFill.classList.add('wc-timer-fill--warn');
    }
  }

  handlePlayerSubmit() {
    if (!this.isActive || this.turn !== 'player') return;

    const raw = this.els.input.value.trim().toLowerCase();
    if (!raw) {
      this.setFeedback(`Hãy nhập một từ bắt đầu bằng chữ "${this.requiredLetter.toUpperCase()}"!`);
      return;
    }

    if (!/^[a-z]{2,24}$/.test(raw)) {
      this.setFeedback('Chỉ nhập 1 từ tiếng Anh hợp lệ (từ 2 chữ cái trở lên, không dấu cách).');
      return;
    }

    if (raw[0] !== this.requiredLetter) {
      this.setFeedback(`Chữ cái đầu phải là "${this.requiredLetter.toUpperCase()}" (trùng chữ cuối của "${this.currentWord.toUpperCase()}")!`);
      return;
    }

    if (this.usedWords.has(raw)) {
      this.setFeedback(`Từ "${raw.toUpperCase()}" đã được dùng rồi, hãy chọn từ khác!`);
      return;
    }

    // Valid word!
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

    // Save earned points directly to Overall Leaderboard
    if (this.onScoreEarned) {
      this.onScoreEarned(points, 1);
    }

    this.beginTurn('bot');
  }

  performBotMove() {
    if (!this.isActive || this.turn !== 'bot') return;

    const candidates = this.botPool.filter(
      (item) => item.word[0] === this.requiredLetter && !this.usedWords.has(item.word)
    );

    if (candidates.length === 0) {
      this.endMatch('bot_out_of_words');
      return;
    }

    // Prefer words from vocab-data.json so the player sees core vocabulary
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

    this.beginTurn('player');
  }

  showHint() {
    if (!this.isActive || this.turn !== 'player') return;
    const match = this.botPool.find(
      (item) => item.word[0] === this.requiredLetter && !this.usedWords.has(item.word)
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

  endMatch(reason) {
    this.isActive = false;
    this.clearTimers();
    this.els.input.disabled = true;
    this.els.submitBtn.disabled = true;
    this.els.hintBtn.disabled = true;

    let emoji = '⏱️';
    let title = 'Hết giờ!';
    let subtitle = `Bạn đã hết 12 giây ở chữ cái "${this.requiredLetter.toUpperCase()}".`;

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

    this.els.gameoverEmoji.textContent = emoji;
    this.els.gameoverTitle.textContent = title;
    this.els.gameoverSubtitle.textContent = subtitle;

    this.els.gameoverStats.innerHTML = `
      <div class="lb-stat">
        <div class="lb-stat__value">+${this.playerScore} đ</div>
        <div class="lb-stat__label">Điểm trận này</div>
      </div>
      <div class="lb-stat">
        <div class="lb-stat__value">${this.playerWordsCount}</div>
        <div class="lb-stat__label">Từ đã nối</div>
      </div>
      <div class="lb-stat">
        <div class="lb-stat__value">${this.longestPlayerWord ? this.longestPlayerWord.toUpperCase() : '—'}</div>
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
    this.els.currentMeaning.textContent = meaning ? `Nghĩa tiếng Việt: ${meaning}` : 'Từ tiếng Anh hợp lệ';
    this.els.requiredLetter.textContent = tail;
  }

  appendHistory(type, wordOrText, meaning = '', points = 0) {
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
