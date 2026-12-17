import { Lobby2D } from './lobby.js';
import { LeaderboardStore } from './leaderboard.js';
import { WordChainGame } from './games/word-chain.js';

const PROFILE_STORAGE_KEY = 'vocabhub_profile_v1';

const AVATAR_COLORS = [
  '#2F855A',
  '#2563EB',
  '#EA6A47',
  '#D97706',
  '#7C3AED',
  '#DB2777',
  '#0D9488',
  '#334155',
];

const AVATAR_ICONS = ['🦊', '🐼', '🐱', '🐶', '🦉', '🐸', '🚀', '⭐'];

const SAMPLE_NICKNAMES = [
  'Minh Khoa',
  'Hà Linh',
  'Quốc Bảo',
  'Tuệ Nhi',
  'Đức Anh',
  'Ngọc Mai',
  'Gia Bảo',
  'Phương Vy',
];

const FALLBACK_VOCAB = [
  { word: 'apple', meaning: 'quả táo', pos: 'n' },
  { word: 'elephant', meaning: 'con voi', pos: 'n' },
  { word: 'table', meaning: 'cái bàn', pos: 'n' },
  { word: 'earth', meaning: 'trái đất', pos: 'n' },
  { word: 'house', meaning: 'ngôi nhà', pos: 'n' },
  { word: 'energy', meaning: 'năng lượng', pos: 'n' },
  { word: 'yellow', meaning: 'màu vàng', pos: 'adj' },
  { word: 'water', meaning: 'nước', pos: 'n' },
  { word: 'river', meaning: 'dòng sông', pos: 'n' },
  { word: 'rabbit', meaning: 'con thỏ', pos: 'n' },
];

class VocabHubApp {
  constructor() {
    this.profile = this.loadProfile();
    this.vocabData = [];
    this.currentScreen = 'entry';
    this.activeZone = null;
    this.toastTimer = null;

    this.screens = {
      entry: document.getElementById('screen-entry'),
      lobby: document.getElementById('screen-lobby'),
      leaderboard: document.getElementById('screen-leaderboard'),
      wordChain: document.getElementById('screen-word-chain'),
    };

    this.els = {
      entryForm: document.getElementById('entry-form'),
      nicknameInput: document.getElementById('nickname-input'),
      nicknameError: document.getElementById('nickname-error'),
      randomNameBtn: document.getElementById('random-name-btn'),
      colorPicker: document.getElementById('color-picker'),
      iconPicker: document.getElementById('icon-picker'),
      avatarPreview: document.getElementById('avatar-preview'),
      avatarPreviewIcon: document.getElementById('avatar-preview-icon'),
      avatarPreviewName: document.getElementById('avatar-preview-name'),

      lobbyCanvas: document.getElementById('lobby-canvas'),
      hudAvatar: document.getElementById('hud-avatar'),
      hudNickname: document.getElementById('hud-nickname'),
      hudScore: document.getElementById('hud-score'),
      hudLeaderboardBtn: document.getElementById('hud-leaderboard-btn'),
      hudEditProfileBtn: document.getElementById('hud-edit-profile-btn'),
      lobbyHint: document.getElementById('lobby-hint'),

      zoneActionBar: document.getElementById('zone-action-bar'),
      zoneActionIcon: document.getElementById('zone-action-icon'),
      zoneActionTitle: document.getElementById('zone-action-title'),
      zoneActionDesc: document.getElementById('zone-action-desc'),
      zoneActionBtn: document.getElementById('zone-action-btn'),

      leaderboardBackBtn: document.getElementById('leaderboard-back-btn'),
      leaderboardSummary: document.getElementById('leaderboard-summary'),
      leaderboardList: document.getElementById('leaderboard-list'),

      toast: document.getElementById('toast'),
    };

    this.leaderboard = new LeaderboardStore();

    this.lobby = new Lobby2D(this.els.lobbyCanvas, {
      onZoneChange: (zone) => this.handleZoneChange(zone),
      onZoneActivate: (zone) => this.activateZone(zone),
    });

    this.wordChain = new WordChainGame({
      onScoreEarned: (points, wordsCount) => {
        this.leaderboard.addPlayerPoints(this.profile, points, wordsCount);
        this.syncHud();
      },
      onExit: () => {
        this.navigateTo('lobby');
      },
    });
  }

  async init() {
    this.setupEntryUI();
    this.bindNavigationEvents();
    await this.loadVocabData();
    this.wordChain.setVocabData(this.vocabData);
  }

  loadProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.name) {
          return {
            name: String(parsed.name).slice(0, 16),
            color: AVATAR_COLORS.includes(parsed.color) ? parsed.color : AVATAR_COLORS[0],
            icon: AVATAR_ICONS.includes(parsed.icon) ? parsed.icon : AVATAR_ICONS[0],
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return {
      name: '',
      color: AVATAR_COLORS[0],
      icon: AVATAR_ICONS[0],
    };
  }

  saveProfile() {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.profile));
    } catch {
      // Ignore storage errors
    }
  }

  async loadVocabData() {
    try {
      const res = await fetch('./vocab-data.json');
      if (!res.ok) throw new Error('HTTP error');
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        this.vocabData = data;
        return;
      }
    } catch {
      // Fallback when opened without a server
    }
    this.vocabData = FALLBACK_VOCAB;
  }

  setupEntryUI() {
    // Render color swatches
    this.els.colorPicker.innerHTML = '';
    AVATAR_COLORS.forEach((color) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.style.backgroundColor = color;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', `Màu ${color}`);
      btn.setAttribute('aria-checked', String(this.profile.color === color));
      btn.addEventListener('click', () => {
        this.profile.color = color;
        this.updateEntryPreview();
      });
      this.els.colorPicker.appendChild(btn);
    });

    // Render avatar icons
    this.els.iconPicker.innerHTML = '';
    AVATAR_ICONS.forEach((icon) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-btn';
      btn.textContent = icon;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', `Biểu tượng ${icon}`);
      btn.setAttribute('aria-checked', String(this.profile.icon === icon));
      btn.addEventListener('click', () => {
        this.profile.icon = icon;
        this.updateEntryPreview();
      });
      this.els.iconPicker.appendChild(btn);
    });

    this.els.nicknameInput.value = this.profile.name;
    this.updateEntryPreview();

    this.els.nicknameInput.addEventListener('input', () => {
      this.els.nicknameError.hidden = true;
      this.profile.name = this.els.nicknameInput.value.trim();
      this.updateEntryPreview();
    });

    this.els.randomNameBtn.addEventListener('click', () => {
      const pick = SAMPLE_NICKNAMES[Math.floor(Math.random() * SAMPLE_NICKNAMES.length)];
      this.els.nicknameInput.value = pick;
      this.profile.name = pick;
      this.els.nicknameError.hidden = true;
      this.updateEntryPreview();
    });

    this.els.entryForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = this.els.nicknameInput.value.trim();
      if (name.length < 2) {
        this.els.nicknameError.textContent = 'Vui lòng nhập Nickname từ 2 ký tự trở lên.';
        this.els.nicknameError.hidden = false;
        this.els.nicknameInput.focus();
        return;
      }

      this.profile.name = name;
      this.saveProfile();
      this.leaderboard.ensurePlayer(this.profile);
      this.lobby.setPlayerProfile(this.profile);
      this.syncHud();
      this.navigateTo('lobby');
    });
  }

  updateEntryPreview() {
    this.els.avatarPreview.style.setProperty('--avatar-bg', this.profile.color);
    this.els.avatarPreviewIcon.textContent = this.profile.icon;
    this.els.avatarPreviewName.textContent = this.profile.name || 'Người chơi';

    const colorBtns = this.els.colorPicker.querySelectorAll('.swatch-btn');
    colorBtns.forEach((btn, idx) => {
      btn.setAttribute('aria-checked', String(AVATAR_COLORS[idx] === this.profile.color));
    });

    const iconBtns = this.els.iconPicker.querySelectorAll('.icon-btn');
    iconBtns.forEach((btn, idx) => {
      btn.setAttribute('aria-checked', String(AVATAR_ICONS[idx] === this.profile.icon));
    });
  }

  bindNavigationEvents() {
    this.els.hudLeaderboardBtn.addEventListener('click', () => {
      this.navigateTo('leaderboard');
    });

    this.els.hudEditProfileBtn.addEventListener('click', () => {
      this.navigateTo('entry');
    });

    this.els.leaderboardBackBtn.addEventListener('click', () => {
      this.navigateTo('lobby');
    });

    this.els.zoneActionBtn.addEventListener('click', () => {
      if (this.activeZone) {
        this.activateZone(this.activeZone);
      }
    });
  }

  syncHud() {
    this.els.hudAvatar.textContent = this.profile.icon;
    this.els.hudAvatar.style.setProperty('--avatar-bg', this.profile.color);
    this.els.hudNickname.textContent = this.profile.name || 'Người chơi';
    this.els.hudScore.textContent = `${this.leaderboard.getPlayerScore()} điểm`;
  }

  handleZoneChange(zone) {
    this.activeZone = zone;
    if (!zone) {
      this.els.zoneActionBar.hidden = true;
      this.els.lobbyHint.style.opacity = '1';
      return;
    }

    this.els.zoneActionIcon.textContent = zone.icon;
    this.els.zoneActionTitle.textContent = zone.title;
    this.els.zoneActionDesc.textContent = zone.desc;
    this.els.zoneActionBtn.textContent = zone.buttonText;
    this.els.zoneActionBar.hidden = false;
    this.els.lobbyHint.style.opacity = '0';
  }

  activateZone(zone) {
    if (zone.id === 'word-chain') {
      this.navigateTo('wordChain');
    } else if (zone.id === 'leaderboard') {
      this.navigateTo('leaderboard');
    } else {
      this.showToast(`🚧 ${zone.shortTitle} đang được phát triển và sẽ sớm ra mắt!`);
    }
  }

  navigateTo(screenName) {
    if (this.currentScreen === 'lobby' && screenName !== 'lobby') {
      this.lobby.stop();
    }
    if (this.currentScreen === 'wordChain' && screenName !== 'wordChain') {
      this.wordChain.stop();
    }

    Object.entries(this.screens).forEach(([key, el]) => {
      el.hidden = key !== screenName;
    });

    this.currentScreen = screenName;

    if (screenName === 'lobby') {
      this.syncHud();
      this.lobby.setPlayerProfile(this.profile);
      this.lobby.start();
    } else if (screenName === 'leaderboard') {
      this.leaderboard.ensurePlayer(this.profile);
      this.leaderboard.render(this.els.leaderboardList, this.els.leaderboardSummary);
    } else if (screenName === 'wordChain') {
      this.wordChain.start(this.profile);
    }
  }

  showToast(message) {
    this.els.toast.textContent = message;
    this.els.toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.els.toast.hidden = true;
    }, 2800);
  }
}

const app = new VocabHubApp();
app.init();
