import {
  Lobby2D,
  AVATAR_OUTFITS,
  normalizeOutfit,
  renderChibiPreview,
  computePlayerStatus,
} from './lobby.js?v=20261246';
import { LeaderboardStore } from './leaderboard.js?v=20261234';
import { WordChainGame } from './games/word-chain.js?v=20261235';
import { WordScrambleGame } from './games/word-scramble.js?v=20261234';
import { QuestDungeonGame } from './games/quest-dungeon.js?v=20261249';
import { RealtimeService } from './firebase-client.js?v=20261234';
import { t } from './utils/i18n.js?v=20261235';

const PROFILE_STORAGE_KEY = 'vocabhub_profile_v1';
const SESSION_PROFILE_KEY = 'vocabhub_session_profile_v1';
const ADMIN_NICKNAMES = ['jayf23'];
const MATCHMAKING_ZONES = new Set(['word-chain', 'word-scramble']);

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
  'Alex',
  'Mia',
  'Leo',
  'Chloe',
  'Noah',
  'Hana',
  'Liam',
  'Maya',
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
    this.activeLeaderboardTab = 'overall';
    this.toastTimer = null;

    // Real-time lobby & Solo matchmaking state
    this.rt = new RealtimeService();
    this.hasEnteredLobby = false;
    this.lobbyPlayers = {};
    this.lobbyUnsubscribe = null;
    this.kickUnsubscribe = null;
    this.myZoneEnteredAt = 0;

    this.activeChallengeZone = null;
    this.activeChallengePairId = null;
    this.activeChallengeData = null;
    this.challengeUnsubscribe = null;
    this.dismissedChallengeVisitKeys = new Set();
    this.ensuringChallengeKey = null;
    this.launchingMatchId = null;

    this.screens = {
      entry: document.getElementById('screen-entry'),
      lobby: document.getElementById('screen-lobby'),
      leaderboard: document.getElementById('screen-leaderboard'),
      wordChain: document.getElementById('screen-word-chain'),
      wordScramble: document.getElementById('screen-word-scramble'),
      questDungeon: document.getElementById('screen-quest-dungeon'),
    };

    this.els = {
      entryForm: document.getElementById('entry-form'),
      nicknameInput: document.getElementById('nickname-input'),
      nicknameError: document.getElementById('nickname-error'),
      randomNameBtn: document.getElementById('random-name-btn'),
      colorPicker: document.getElementById('color-picker'),
      outfitPicker: document.getElementById('outfit-picker'),
      avatarPreviewCanvas: document.getElementById('avatar-preview-canvas'),
      avatarPreviewName: document.getElementById('avatar-preview-name'),
      avatarPreviewOutfit: document.getElementById('avatar-preview-outfit'),

      lobbyCanvas: document.getElementById('lobby-canvas'),
      hudAvatar: document.getElementById('hud-avatar'),
      hudNickname: document.getElementById('hud-nickname'),
      hudScore: document.getElementById('hud-score'),
      hudOnlineDot: document.getElementById('hud-online-dot'),
      hudOnlineText: document.getElementById('hud-online-text'),
      hudAdminBtn: document.getElementById('hud-admin-btn'),
      hudLeaderboardBtn: document.getElementById('hud-leaderboard-btn'),
      hudEditProfileBtn: document.getElementById('hud-edit-profile-btn'),
      lobbyHint: document.getElementById('lobby-hint'),

      zoneActionBar: document.getElementById('zone-action-bar'),
      zoneActionIcon: document.getElementById('zone-action-icon'),
      zoneActionTitle: document.getElementById('zone-action-title'),
      zoneActionDesc: document.getElementById('zone-action-desc'),
      zoneActionBtn: document.getElementById('zone-action-btn'),
      zoneSecondaryBtn: document.getElementById('zone-secondary-btn'),

      quickChatToggle: document.getElementById('quick-chat-toggle'),
      quickChatPanel: document.getElementById('quick-chat-panel'),
      quickChatClose: document.getElementById('quick-chat-close'),
      quickChatPresets: document.getElementById('quick-chat-presets'),
      quickChatForm: document.getElementById('quick-chat-form'),
      quickChatInput: document.getElementById('quick-chat-input'),

      adminModal: document.getElementById('admin-panel-modal'),
      adminModalClose: document.getElementById('admin-modal-close'),
      adminPlayerList: document.getElementById('admin-player-list'),

      soloModal: document.getElementById('solo-challenge-modal'),
      soloTitle: document.getElementById('solo-challenge-title'),
      soloAvatarA: document.getElementById('solo-avatar-a'),
      soloNameA: document.getElementById('solo-name-a'),
      soloReadyA: document.getElementById('solo-ready-a'),
      soloAvatarB: document.getElementById('solo-avatar-b'),
      soloNameB: document.getElementById('solo-name-b'),
      soloReadyB: document.getElementById('solo-ready-b'),
      soloStatus: document.getElementById('solo-challenge-status'),
      soloAcceptBtn: document.getElementById('solo-accept-btn'),
      soloCancelBtn: document.getElementById('solo-cancel-btn'),

      leaderboardBackBtn: document.getElementById('leaderboard-back-btn'),
      leaderboardPanelTitle: document.getElementById('leaderboard-panel-title'),
      lbTabOverall: document.getElementById('lb-tab-overall'),
      lbTabDungeon: document.getElementById('lb-tab-dungeon'),
      leaderboardSummary: document.getElementById('leaderboard-summary'),
      leaderboardList: document.getElementById('leaderboard-list'),

      toast: document.getElementById('toast'),
    };

    this.leaderboard = new LeaderboardStore(this.rt, {
      onUpdate: () => {
        this.syncHud();
        if (this.currentScreen === 'leaderboard' && this.activeLeaderboardTab === 'overall') {
          this.leaderboard.render(this.els.leaderboardList, this.els.leaderboardSummary);
        }
      },
    });

    this.lobby = new Lobby2D(this.els.lobbyCanvas, {
      onZoneChange: (zone) => this.handleZoneChange(zone),
      onZoneActivate: (zone) => this.activateZone(zone),
      onPlayerSync: (snapshot) => this.handleLocalPlayerSync(snapshot),
    });

    this.wordChain = new WordChainGame({
      realtimeService: this.rt,
      onScoreEarned: (points, wordsCount) => {
        this.leaderboard.addPlayerPoints(this.profile, points, wordsCount);
      },
      onExit: () => {
        this.launchingMatchId = null;
        if (this.hasEnteredLobby) {
          const snap = this.lobby.getPlayerSnapshot();
          const nextStatus = computePlayerStatus({ zone: snap.zone, inMatch: null });
          this.rt.joinOrUpdateLobby({ inMatch: null, status: nextStatus }, false);
        }
        this.navigateTo('lobby');
      },
    });

    this.wordScramble = new WordScrambleGame({
      realtimeService: this.rt,
      onScoreEarned: (points, solvedCount) => {
        this.leaderboard.addPlayerPoints(this.profile, points, solvedCount);
      },
      onExit: () => {
        this.launchingMatchId = null;
        if (this.hasEnteredLobby) {
          const snap = this.lobby.getPlayerSnapshot();
          const nextStatus = computePlayerStatus({ zone: snap.zone, inMatch: null });
          this.rt.joinOrUpdateLobby({ inMatch: null, status: nextStatus }, false);
        }
        this.navigateTo('lobby');
      },
    });

    this.questDungeon = new QuestDungeonGame({
      realtimeService: this.rt,
      onEquipmentChange: (equippedPayload) => {
        this.lobby.setPlayerEquipped(equippedPayload);
        if (this.hasEnteredLobby) {
          this.rt.joinOrUpdateLobby({ equipped: equippedPayload }, false);
        }
      },
      onExit: () => {
        this.lobby.stepOutOfDungeonZone();
        this.activeZone = null;
        if (this.hasEnteredLobby) {
          const snap = this.lobby.getPlayerSnapshot();
          this.rt.joinOrUpdateLobby(
            {
              x: snap.x,
              y: snap.y,
              zone: '',
              inMatch: null,
              status: 'online',
              equipped: this.questDungeon.getCompactEquippedPayload(),
            },
            false
          );
        }
        this.navigateTo('lobby');
      },
    });

    this.questDungeon.onDungeonLeaderboardUpdate = () => {
      if (this.currentScreen === 'leaderboard' && this.activeLeaderboardTab === 'dungeon') {
        this.questDungeon.renderDungeonLeaderboard(
          this.els.leaderboardList,
          this.els.leaderboardSummary
        );
      }
    };
  }

  async init() {
    this.setupEntryUI();
    this.bindNavigationEvents();
    this.bindSoloChallengeEvents();
    this.bindQuickChatEvents();
    this.bindAdminEvents();

    const [, vocabLoaded] = await Promise.all([
      this.rt.init(),
      this.loadVocabData(),
      this.questDungeon.init(),
    ]);
    void vocabLoaded;

    this.wordChain.setVocabData(this.vocabData);
    this.wordScramble.setVocabData(this.vocabData);
    this.leaderboard.startListening();
    this.questDungeon.startLeaderboardListener();

    this.rt.onConnectionChange(() => {
      this.updateOnlineIndicator();
    });
  }

  loadProfile() {
    try {
      const raw =
        sessionStorage.getItem(SESSION_PROFILE_KEY) || localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.name) {
          const outfit = normalizeOutfit(parsed.outfit);
          const outfitMeta = AVATAR_OUTFITS.find((o) => o.id === outfit);
          return {
            name: String(parsed.name).slice(0, 16),
            color: AVATAR_COLORS.includes(parsed.color) ? parsed.color : AVATAR_COLORS[0],
            outfit,
            icon: outfitMeta ? outfitMeta.icon : AVATAR_OUTFITS[0].icon,
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return {
      name: '',
      color: AVATAR_COLORS[0],
      outfit: AVATAR_OUTFITS[0].id,
      icon: AVATAR_OUTFITS[0].icon,
    };
  }

  saveProfile() {
    try {
      const serialized = JSON.stringify(this.profile);
      sessionStorage.setItem(SESSION_PROFILE_KEY, serialized);
      localStorage.setItem(PROFILE_STORAGE_KEY, serialized);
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
    this.els.colorPicker.innerHTML = '';
    AVATAR_COLORS.forEach((color) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.style.backgroundColor = color;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', t('entry.colorLabel', { color }));
      btn.setAttribute('aria-checked', String(this.profile.color === color));
      btn.addEventListener('click', () => {
        this.profile.color = color;
        this.updateEntryPreview();
      });
      this.els.colorPicker.appendChild(btn);
    });

    this.els.outfitPicker.innerHTML = '';
    AVATAR_OUTFITS.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'outfit-btn';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', t('entry.outfitLabel', { label: item.label }));
      btn.setAttribute('aria-checked', String(this.profile.outfit === item.id));

      const iconSpan = document.createElement('span');
      iconSpan.className = 'outfit-btn__icon';
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.textContent = item.icon;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'outfit-btn__label';
      labelSpan.textContent = item.label;

      btn.appendChild(iconSpan);
      btn.appendChild(labelSpan);

      btn.addEventListener('click', () => {
        this.profile.outfit = item.id;
        this.profile.icon = item.icon;
        this.updateEntryPreview();
      });
      this.els.outfitPicker.appendChild(btn);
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

    this.els.entryForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = this.els.nicknameInput.value.trim();
      if (name.length < 2) {
        this.els.nicknameError.textContent = t('entry.nicknameError');
        this.els.nicknameError.hidden = false;
        this.els.nicknameInput.focus();
        return;
      }

      this.profile.name = name;
      this.saveProfile();
      this.leaderboard.setActiveProfile(this.profile);
      await this.leaderboard.ensurePlayer(this.profile);

      this.lobby.setPlayerProfile(this.profile);
      this.enterSharedLobby();
    });
  }

  updateEntryPreview() {
    const outfitMeta = AVATAR_OUTFITS.find((o) => o.id === this.profile.outfit) || AVATAR_OUTFITS[0];
    this.profile.outfit = outfitMeta.id;
    this.profile.icon = outfitMeta.icon;

    renderChibiPreview(this.els.avatarPreviewCanvas, {
      color: this.profile.color,
      outfit: this.profile.outfit,
      name: this.profile.name,
    });
    this.els.avatarPreviewName.textContent = this.profile.name || t('common.player');
    this.els.avatarPreviewOutfit.textContent = `${outfitMeta.icon} ${outfitMeta.label}`;

    const colorBtns = this.els.colorPicker.querySelectorAll('.swatch-btn');
    colorBtns.forEach((btn, idx) => {
      btn.setAttribute('aria-checked', String(AVATAR_COLORS[idx] === this.profile.color));
    });

    const outfitBtns = this.els.outfitPicker.querySelectorAll('.outfit-btn');
    outfitBtns.forEach((btn, idx) => {
      btn.setAttribute('aria-checked', String(AVATAR_OUTFITS[idx].id === this.profile.outfit));
    });
  }

  bindNavigationEvents() {
    this.els.hudLeaderboardBtn.addEventListener('click', () => {
      this.navigateTo('leaderboard');
    });

    this.els.hudEditProfileBtn.addEventListener('click', async () => {
      await this.cancelPendingChallengeIfAny();
      this.closeChallengeSubscription();
      this.els.adminModal.hidden = true;
      this.hasEnteredLobby = false;
      if (this.lobbyUnsubscribe) {
        this.lobbyUnsubscribe();
        this.lobbyUnsubscribe = null;
      }
      if (this.kickUnsubscribe) {
        this.kickUnsubscribe();
        this.kickUnsubscribe = null;
      }
      await this.rt.leaveLobby();
      this.navigateTo('entry');
    });

    this.els.leaderboardBackBtn.addEventListener('click', () => {
      this.navigateTo('lobby');
    });

    if (this.els.lbTabOverall) {
      this.els.lbTabOverall.addEventListener('click', () => {
        this.switchLeaderboardTab('overall');
      });
    }

    if (this.els.lbTabDungeon) {
      this.els.lbTabDungeon.addEventListener('click', () => {
        this.switchLeaderboardTab('dungeon');
      });
    }

    this.els.zoneActionBtn.addEventListener('click', () => {
      if (this.activeZone) {
        this.activateZone(this.activeZone);
      }
    });

    this.els.zoneSecondaryBtn.addEventListener('click', () => {
      if (this.activeZone?.id === 'word-chain') {
        this.startBotWordChain();
      } else if (this.activeZone?.id === 'word-scramble') {
        this.startBotWordScramble();
      }
    });
  }

  switchLeaderboardTab(tab) {
    this.activeLeaderboardTab = tab === 'dungeon' ? 'dungeon' : 'overall';
    const isDungeon = this.activeLeaderboardTab === 'dungeon';

    if (this.els.lbTabOverall) {
      this.els.lbTabOverall.classList.toggle('lb-tab--active', !isDungeon);
      this.els.lbTabOverall.setAttribute('aria-selected', String(!isDungeon));
    }
    if (this.els.lbTabDungeon) {
      this.els.lbTabDungeon.classList.toggle('lb-tab--active', isDungeon);
      this.els.lbTabDungeon.setAttribute('aria-selected', String(isDungeon));
    }
    if (this.els.leaderboardPanelTitle) {
      this.els.leaderboardPanelTitle.textContent = isDungeon
        ? t('lb.titleDungeon')
        : t('lb.titleOverall');
    }

    if (isDungeon) {
      this.questDungeon.loadProfileProgress(this.profile);
      this.questDungeon.renderDungeonLeaderboard(
        this.els.leaderboardList,
        this.els.leaderboardSummary
      );
    } else {
      this.leaderboard.setActiveProfile(this.profile);
      this.leaderboard.render(this.els.leaderboardList, this.els.leaderboardSummary);
    }
  }

  bindSoloChallengeEvents() {
    this.els.soloAcceptBtn.addEventListener('click', async () => {
      if (!this.activeChallengePairId || !this.activeChallengeZone || !this.activeChallengeData) {
        return;
      }
      const myId = this.rt.playerId;
      this.els.soloAcceptBtn.disabled = true;
      await this.rt.setPath(
        `lobby/challenges/${this.activeChallengeZone}/${this.activeChallengePairId}/accepted/${myId}`,
        true
      );
    });

    this.els.soloCancelBtn.addEventListener('click', async () => {
      await this.cancelPendingChallengeIfAny();
    });
  }

  bindQuickChatEvents() {
    this.els.quickChatToggle.addEventListener('click', () => {
      const isOpen = !this.els.quickChatPanel.hidden;
      this.setQuickChatOpen(!isOpen);
    });

    this.els.quickChatClose.addEventListener('click', () => {
      this.setQuickChatOpen(false);
    });

    this.els.quickChatPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('.quick-chat__chip');
      if (!btn) return;
      const phrase = btn.dataset.phrase || btn.textContent;
      this.sendQuickChat(phrase);
    });

    this.els.quickChatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.els.quickChatInput.value.trim();
      if (!text) return;
      this.sendQuickChat(text);
      this.els.quickChatInput.value = '';
    });
  }

  setQuickChatOpen(open) {
    this.els.quickChatPanel.hidden = !open;
    this.els.quickChatToggle.setAttribute('aria-expanded', String(open));
    if (open) {
      setTimeout(() => this.els.quickChatInput.focus(), 30);
    }
  }

  sendQuickChat(rawText) {
    const text = String(rawText || '').trim().slice(0, 30);
    if (!text) return;

    this.lobby.showLocalChatBubble(text);
    this.setQuickChatOpen(false);

    if (this.hasEnteredLobby) {
      this.rt.joinOrUpdateLobby(
        {
          chatText: text,
          chatAt: this.rt.getServerNow(),
        },
        false
      );
    }
  }

  // ==========================================================================
  // ADMIN PANEL & KICK (`lobby/kicks/{playerId}`)
  // ==========================================================================

  isAdmin() {
    return ADMIN_NICKNAMES.includes((this.profile.name || '').trim().toLowerCase());
  }

  bindAdminEvents() {
    this.els.hudAdminBtn.addEventListener('click', () => {
      if (!this.isAdmin()) return;
      this.renderAdminPlayerList();
      this.els.adminModal.hidden = false;
    });

    this.els.adminModalClose.addEventListener('click', () => {
      this.els.adminModal.hidden = true;
    });

    this.els.adminModal.addEventListener('click', (e) => {
      if (e.target === this.els.adminModal) {
        this.els.adminModal.hidden = true;
      }
    });
  }

  renderAdminPlayerList() {
    const listEl = this.els.adminPlayerList;
    if (!listEl) return;
    listEl.innerHTML = '';

    const myId = this.rt.playerId;
    const entries = Object.entries(this.lobbyPlayers || {})
      .filter(([, p]) => p && typeof p === 'object')
      .map(([id, p]) => ({ id, ...p }))
      .sort((a, b) => {
        if (a.id === myId) return -1;
        if (b.id === myId) return 1;
        return (a.name || '').localeCompare(b.name || '', 'vi');
      });

    const othersCount = entries.filter((p) => p.id !== myId).length;
    if (othersCount === 0) {
      const empty = document.createElement('li');
      empty.className = 'admin-empty';
      empty.textContent = t('lobby.adminEmpty');
      listEl.appendChild(empty);
      return;
    }

    const statusLabels = {
      online: t('lobby.status.online'),
      waiting: t('lobby.status.waiting'),
      playing: t('lobby.status.playing'),
    };

    for (const player of entries) {
      const li = document.createElement('li');
      li.className = 'admin-player-row';

      const left = document.createElement('div');
      left.className = 'admin-player-row__left';

      const avatar = document.createElement('span');
      avatar.className = 'mini-avatar';
      avatar.style.setProperty('--avatar-bg', player.color || '#2563EB');
      avatar.textContent = player.icon || '🐼';

      const meta = document.createElement('div');
      meta.className = 'admin-player-row__meta';

      const nameEl = document.createElement('span');
      nameEl.className = 'admin-player-row__name';
      nameEl.textContent =
        player.id === myId ? `${player.name} (${t('common.admin')})` : player.name || t('common.player');

      const statusKey =
        player.status || computePlayerStatus({ zone: player.zone, inMatch: player.inMatch });
      const statusEl = document.createElement('span');
      statusEl.className = 'admin-player-row__status';
      statusEl.textContent = statusLabels[statusKey] || statusLabels.online;

      meta.appendChild(nameEl);
      meta.appendChild(statusEl);
      left.appendChild(avatar);
      left.appendChild(meta);
      li.appendChild(left);

      if (player.id === myId) {
        const badge = document.createElement('span');
        badge.className = 'lb-badge';
        badge.textContent = t('common.admin');
        li.appendChild(badge);
      } else {
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'btn btn--danger';
        kickBtn.textContent = 'Kick';
        kickBtn.addEventListener('click', () => this.kickPlayer(player));
        li.appendChild(kickBtn);
      }

      listEl.appendChild(li);
    }
  }

  async kickPlayer(target) {
    if (!this.isAdmin() || !target || !target.id || target.id === this.rt.playerId) return;
    await this.rt.setPath(`lobby/kicks/${target.id}`, {
      by: this.profile.name,
      at: this.rt.getServerNow(),
    });
    await this.rt.removePath(`lobby/players/${target.id}`);
    this.showToast(t('lobby.kickedToast', { name: target.name || t('common.player') }));
  }

  async handleKickedFromLobby(kickData) {
    if (!this.hasEnteredLobby) return;
    this.hasEnteredLobby = false;
    this.launchingMatchId = null;

    if (this.lobbyUnsubscribe) {
      this.lobbyUnsubscribe();
      this.lobbyUnsubscribe = null;
    }
    if (this.kickUnsubscribe) {
      this.kickUnsubscribe();
      this.kickUnsubscribe = null;
    }

    await this.cancelPendingChallengeIfAny();
    this.closeChallengeSubscription();
    this.els.adminModal.hidden = true;
    this.wordChain.stop();
    this.wordScramble.stop();
    this.questDungeon.stop();

    await this.rt.removePath(`lobby/kicks/${this.rt.playerId}`);
    await this.rt.leaveLobby();

    this.navigateTo('entry');
    this.showToast(t('lobby.kickedNotice', { by: kickData.by || 'JayF23' }));
  }

  // ==========================================================================
  // SHARED 2D LOBBY PRESENCE (`lobby/players`)
  // ==========================================================================

  async enterSharedLobby() {
    this.hasEnteredLobby = true;
    this.questDungeon.loadProfileProgress(this.profile);
    const equippedPayload = this.questDungeon.getCompactEquippedPayload();
    this.lobby.setPlayerEquipped(equippedPayload);

    const snap = this.lobby.getPlayerSnapshot();
    this.myZoneEnteredAt = MATCHMAKING_ZONES.has(snap.zone) ? this.rt.getServerNow() : 0;

    // Clear any stale kick signal before subscribing
    await this.rt.removePath(`lobby/kicks/${this.rt.playerId}`);

    this.rt.joinOrUpdateLobby(
      {
        name: this.profile.name,
        color: this.profile.color,
        outfit: this.profile.outfit,
        icon: this.profile.icon,
        equipped: equippedPayload,
        x: snap.x,
        y: snap.y,
        zone: snap.zone,
        status: snap.status,
        zoneEnteredAt: this.myZoneEnteredAt,
        inMatch: null,
      },
      true
    );

    this.subscribeLobbyPresence();

    if (!this.kickUnsubscribe) {
      this.kickUnsubscribe = this.rt.subscribePath(`lobby/kicks/${this.rt.playerId}`, (kickData) => {
        if (kickData && kickData.at) {
          this.handleKickedFromLobby(kickData);
        }
      });
    }

    this.syncHud();
    this.navigateTo('lobby');
  }

  subscribeLobbyPresence() {
    if (this.lobbyUnsubscribe) return;
    this.lobbyUnsubscribe = this.rt.subscribePath('lobby/players', (playersMap) => {
      this.lobbyPlayers = playersMap && typeof playersMap === 'object' ? playersMap : {};
      this.lobby.setRemotePlayers(this.lobbyPlayers, this.rt.playerId, this.rt.getServerNow());
      this.updateOnlineIndicator();
      this.refreshZoneActionBar();
      this.evaluateZoneMatchmaking();
      if (!this.els.adminModal.hidden) {
        this.renderAdminPlayerList();
      }
    });
  }

  pauseLobbyPresence() {
    if (this.lobbyUnsubscribe) {
      this.lobbyUnsubscribe();
      this.lobbyUnsubscribe = null;
    }
  }

  handleLocalPlayerSync({ x, y, zone, status, zoneChanged }) {
    if (!this.hasEnteredLobby || this.currentScreen !== 'lobby') return;
    const payload = {
      name: this.profile.name,
      color: this.profile.color,
      outfit: this.profile.outfit,
      icon: this.profile.icon,
      equipped: this.questDungeon.getCompactEquippedPayload(),
      x,
      y,
      zone,
      status: status || computePlayerStatus({ zone, inMatch: null }),
    };
    if (zoneChanged) {
      this.myZoneEnteredAt = MATCHMAKING_ZONES.has(zone) ? this.rt.getServerNow() : 0;
      payload.zoneEnteredAt = this.myZoneEnteredAt;
    }
    this.rt.joinOrUpdateLobby(payload, false);
  }

  updateOnlineIndicator() {
    const count = Math.max(1, Object.keys(this.lobbyPlayers || {}).length);
    const isFirebase = this.rt.mode === 'firebase';

    this.els.hudOnlineDot.classList.toggle('online-dot--demo', !isFirebase);
    if (isFirebase) {
      this.els.hudOnlineText.textContent =
        count === 1 ? t('lobby.onlineSingle') : t('lobby.onlineCount', { n: count });
    } else {
      this.els.hudOnlineText.textContent = t('lobby.localDemoCount', { n: count });
    }
  }

  syncHud() {
    this.els.hudAvatar.textContent = this.profile.icon;
    this.els.hudAvatar.style.setProperty('--avatar-bg', this.profile.color);
    this.els.hudNickname.textContent = this.profile.name || t('common.player');
    this.els.hudScore.textContent = t('common.ptsUnit', { n: this.leaderboard.getPlayerScore() });
    this.els.hudAdminBtn.hidden = !this.isAdmin();
    this.updateOnlineIndicator();
  }

  // ==========================================================================
  // ZONE INTERACTION & SOLO MATCHMAKING (WORD CHAIN & WORD SCRAMBLE)
  // ==========================================================================

  handleZoneChange(zone) {
    const prevZoneId = this.activeZone?.id || null;
    const nextZoneId = zone?.id || null;
    this.activeZone = zone;

    if (MATCHMAKING_ZONES.has(prevZoneId) && nextZoneId !== prevZoneId) {
      this.myZoneEnteredAt = 0;
      this.cancelPendingChallengeIfAny();
      this.closeChallengeSubscription();
    }
    if (MATCHMAKING_ZONES.has(nextZoneId) && prevZoneId !== nextZoneId) {
      this.myZoneEnteredAt = this.rt.getServerNow();
    }

    // Requirement 1: Stepping into Cửa Dungeon opens Chapter Select directly (no 2-player Solo popup)
    if (
      nextZoneId === 'quest-dungeon' &&
      prevZoneId !== 'quest-dungeon' &&
      this.currentScreen === 'lobby'
    ) {
      this.enterQuestDungeon();
      return;
    }

    // Walking into the Lexicon Library interaction pad opens the existing Lexicon Book modal
    if (
      nextZoneId === 'lexicon-library' &&
      prevZoneId !== 'lexicon-library' &&
      this.currentScreen === 'lobby'
    ) {
      this.openLobbyLexiconBook();
    }

    this.refreshZoneActionBar();
    this.evaluateZoneMatchmaking();
  }

  getEligibleZonePartner(zoneId) {
    if (!MATCHMAKING_ZONES.has(zoneId)) return null;
    const myId = this.rt.playerId;
    const snap = this.lobby.getPlayerSnapshot();

    const candidatesMap = new Map();
    for (const [id, p] of Object.entries(this.lobbyPlayers || {})) {
      if (!p || p.zone !== zoneId || p.inMatch) continue;
      candidatesMap.set(id, {
        id,
        name: p.name || t('common.player'),
        color: p.color || '#2563EB',
        icon: p.icon || '🧥',
        zoneEnteredAt: Number(p.zoneEnteredAt) || 1,
      });
    }

    if (
      this.currentScreen === 'lobby' &&
      (this.activeZone?.id === zoneId || snap.zone === zoneId) &&
      !this.launchingMatchId
    ) {
      candidatesMap.set(myId, {
        id: myId,
        name: this.profile.name || t('common.player'),
        color: this.profile.color,
        icon: this.profile.icon,
        zoneEnteredAt: this.myZoneEnteredAt || Number(this.lobbyPlayers?.[myId]?.zoneEnteredAt) || 1,
      });
    } else {
      candidatesMap.delete(myId);
    }

    if (!candidatesMap.has(myId) || candidatesMap.size < 2) {
      return null;
    }

    const sorted = Array.from(candidatesMap.values()).sort((a, b) => {
      if (a.zoneEnteredAt !== b.zoneEnteredAt) return a.zoneEnteredAt - b.zoneEnteredAt;
      return a.id.localeCompare(b.id);
    });

    const myIdx = sorted.findIndex((c) => c.id === myId);
    if (myIdx < 0) return null;

    const partnerIdx = myIdx % 2 === 0 ? myIdx + 1 : myIdx - 1;
    if (partnerIdx < 0 || partnerIdx >= sorted.length) return null;

    return {
      me: sorted[myIdx],
      partner: sorted[partnerIdx],
    };
  }

  refreshZoneActionBar() {
    const zone = this.activeZone;
    if (!zone) {
      this.els.zoneActionBar.hidden = true;
      this.screens.lobby.classList.remove('lobby--zone-open');
      this.els.lobbyHint.style.opacity = '1';
      return;
    }

    this.els.zoneActionIcon.textContent = zone.icon;
    this.els.zoneActionTitle.textContent = zone.title;
    this.els.zoneSecondaryBtn.hidden = true;

    if (MATCHMAKING_ZONES.has(zone.id)) {
      const pairing = this.getEligibleZonePartner(zone.id);
      if (pairing) {
        this.els.zoneActionDesc.textContent = t('lobby.zonePartnerDesc', {
          name: pairing.partner.name,
          zone: zone.shortTitle,
        });
        this.els.zoneActionBtn.textContent =
          zone.id === 'word-scramble' ? t('lobby.zoneSoloWsBtn') : t('lobby.zoneSoloWcBtn');
        this.els.zoneSecondaryBtn.textContent = t('lobby.playVsBot');
        this.els.zoneSecondaryBtn.hidden = false;
      } else {
        this.els.zoneActionDesc.textContent = t('lobby.zoneAloneDesc');
        this.els.zoneActionBtn.textContent = t('lobby.playVsBot');
      }
    } else {
      this.els.zoneActionDesc.textContent = zone.desc;
      this.els.zoneActionBtn.textContent = zone.buttonText;
    }

    this.els.zoneActionBar.hidden = false;
    this.screens.lobby.classList.add('lobby--zone-open');
    this.els.lobbyHint.style.opacity = '0';
  }

  activateZone(zone) {
    if (zone.id === 'word-chain') {
      const pairing = this.getEligibleZonePartner('word-chain');
      if (pairing) {
        this.sendManualSoloChallenge('word-chain', pairing.me, pairing.partner);
      } else {
        this.startBotWordChain();
      }
    } else if (zone.id === 'word-scramble') {
      const pairing = this.getEligibleZonePartner('word-scramble');
      if (pairing) {
        this.sendManualSoloChallenge('word-scramble', pairing.me, pairing.partner);
      } else {
        this.startBotWordScramble();
      }
    } else if (zone.id === 'quest-dungeon') {
      this.enterQuestDungeon();
    } else if (zone.id === 'lexicon-library') {
      this.openLobbyLexiconBook();
    } else if (zone.id === 'leaderboard') {
      this.navigateTo('leaderboard');
    } else {
      this.showToast(t('lobby.zoneSoonToast', { title: zone.shortTitle }));
    }
  }

  openLobbyLexiconBook() {
    if (!this.questDungeon) return;
    if (!this.questDungeon.playerProfile?.name && this.profile?.name) {
      this.questDungeon.loadProfileProgress(this.profile);
    }
    this.questDungeon.openLexiconModal();
  }

  enterQuestDungeon() {
    this.cancelPendingChallengeIfAny();
    this.closeChallengeSubscription();
    if (this.hasEnteredLobby) {
      // Update presence once (keeping onDisconnect().remove() active) and pause lobby/players listener to save Spark quota
      this.rt.joinOrUpdateLobby({ inMatch: 'quest-dungeon', status: 'playing', zone: 'quest-dungeon' }, false);
      this.pauseLobbyPresence();
    }
    this.navigateTo('questDungeon');
  }

  startBotWordChain() {
    this.cancelPendingChallengeIfAny();
    this.closeChallengeSubscription();
    if (this.hasEnteredLobby) {
      this.rt.joinOrUpdateLobby({ inMatch: 'bot-wc', status: 'playing' }, false);
    }
    this.navigateTo('wordChain', { mode: 'bot' });
  }

  startBotWordScramble() {
    this.cancelPendingChallengeIfAny();
    this.closeChallengeSubscription();
    if (this.hasEnteredLobby) {
      this.rt.joinOrUpdateLobby({ inMatch: 'bot-ws', status: 'playing' }, false);
    }
    this.navigateTo('wordScramble', { mode: 'bot' });
  }

  evaluateZoneMatchmaking() {
    const zoneId = this.activeZone?.id;
    if (
      this.currentScreen !== 'lobby' ||
      !MATCHMAKING_ZONES.has(zoneId) ||
      this.launchingMatchId
    ) {
      return;
    }

    const pairing = this.getEligibleZonePartner(zoneId);
    if (!pairing) {
      if (this.activeChallengePairId) {
        const wasPending =
          this.activeChallengeData?.status === 'pending' && !this.els.soloModal.hidden;
        this.closeChallengeSubscription();
        if (wasPending) {
          this.showToast(t('solo.partnerLeftToast', { zone: this.activeZone.shortTitle }));
        }
      }
      return;
    }

    const [p1, p2] = [pairing.me, pairing.partner].sort((a, b) => a.id.localeCompare(b.id));
    const pairId = `${p1.id}__${p2.id}`;
    const visitKey = `${p1.zoneEnteredAt}_${p2.zoneEnteredAt}`;
    const dismissToken = `${zoneId}::${pairId}::${visitKey}`;

    if (this.activeChallengePairId !== pairId || this.activeChallengeZone !== zoneId) {
      this.subscribeToChallenge(zoneId, pairId);
    }

    if (
      !this.dismissedChallengeVisitKeys.has(dismissToken) &&
      this.ensuringChallengeKey !== dismissToken
    ) {
      this.ensuringChallengeKey = dismissToken;
      this.rt
        .transactionPath(`lobby/challenges/${zoneId}/${pairId}`, (cur) => {
          if (cur && cur.visitKey === visitKey) {
            return undefined;
          }
          return {
            pairId,
            visitKey,
            zone: zoneId,
            p1: { id: p1.id, name: p1.name, color: p1.color, icon: p1.icon },
            p2: { id: p2.id, name: p2.name, color: p2.color, icon: p2.icon },
            accepted: {
              [p1.id]: false,
              [p2.id]: false,
            },
            status: 'pending',
            cancelledBy: null,
            matchId: null,
            createdAt: this.rt.getServerNow(),
          };
        })
        .finally(() => {
          if (this.ensuringChallengeKey === dismissToken) {
            this.ensuringChallengeKey = null;
          }
        });
    }
  }

  async sendManualSoloChallenge(zoneId, me, partner) {
    const [p1, p2] = [me, partner].sort((a, b) => a.id.localeCompare(b.id));
    const pairId = `${p1.id}__${p2.id}`;
    const visitKey = `manual_${this.rt.getServerNow()}`;

    if (this.activeChallengePairId !== pairId || this.activeChallengeZone !== zoneId) {
      this.subscribeToChallenge(zoneId, pairId);
    }

    await this.rt.setPath(`lobby/challenges/${zoneId}/${pairId}`, {
      pairId,
      visitKey,
      zone: zoneId,
      p1: { id: p1.id, name: p1.name, color: p1.color, icon: p1.icon },
      p2: { id: p2.id, name: p2.name, color: p2.color, icon: p2.icon },
      accepted: {
        [p1.id]: false,
        [p2.id]: false,
      },
      status: 'pending',
      cancelledBy: null,
      matchId: null,
      createdAt: this.rt.getServerNow(),
    });
  }

  subscribeToChallenge(zoneId, pairId) {
    this.closeChallengeSubscription();
    this.activeChallengeZone = zoneId;
    this.activeChallengePairId = pairId;
    this.challengeUnsubscribe = this.rt.subscribePath(
      `lobby/challenges/${zoneId}/${pairId}`,
      (challenge) => {
        this.handleChallengeSnapshot(challenge);
      }
    );
  }

  closeChallengeSubscription() {
    if (this.challengeUnsubscribe) {
      this.challengeUnsubscribe();
      this.challengeUnsubscribe = null;
    }
    this.activeChallengeZone = null;
    this.activeChallengePairId = null;
    this.activeChallengeData = null;
    this.els.soloModal.hidden = true;
  }

  async cancelPendingChallengeIfAny() {
    if (!this.activeChallengePairId || !this.activeChallengeZone || !this.activeChallengeData) {
      this.els.soloModal.hidden = true;
      return;
    }
    const ch = this.activeChallengeData;
    const zoneId = ch.zone || this.activeChallengeZone;
    const dismissToken = `${zoneId}::${ch.pairId}::${ch.visitKey}`;
    this.dismissedChallengeVisitKeys.add(dismissToken);
    this.els.soloModal.hidden = true;

    if (ch.status === 'pending') {
      await this.rt.updatePath(`lobby/challenges/${zoneId}/${this.activeChallengePairId}`, {
        status: 'cancelled',
        cancelledBy: this.profile.name || t('common.player'),
      });
    }
  }

  handleChallengeSnapshot(challenge) {
    this.activeChallengeData = challenge;
    if (!challenge || this.currentScreen !== 'lobby') {
      this.els.soloModal.hidden = true;
      return;
    }

    const { p1, p2, status, accepted = {}, pairId, visitKey } = challenge;
    const zoneId = challenge.zone || this.activeChallengeZone || 'word-chain';
    if (!p1 || !p2) return;

    const dismissToken = `${zoneId}::${pairId}::${visitKey}`;

    if (status === 'cancelled') {
      const wasOpen = !this.els.soloModal.hidden;
      this.dismissedChallengeVisitKeys.add(dismissToken);
      this.els.soloModal.hidden = true;
      if (wasOpen && challenge.cancelledBy && challenge.cancelledBy !== this.profile.name) {
        this.showToast(t('solo.cancelledToast', { name: challenge.cancelledBy }));
      }
      return;
    }

    if (status === 'pending') {
      if (this.dismissedChallengeVisitKeys.has(dismissToken)) {
        this.els.soloModal.hidden = true;
        return;
      }

      this.renderSoloChallengeModal(challenge);

      if (accepted[p1.id] === true && accepted[p2.id] === true) {
        const prefix = zoneId === 'word-scramble' ? 'ws' : 'wc';
        const deterministicMatchId = `${prefix}_${challenge.createdAt}_${p1.id.slice(-4)}_${p2.id.slice(-4)}`;
        if (zoneId === 'word-scramble') {
          this.launchOnlineWordScrambleMatch(challenge, deterministicMatchId);
        } else {
          this.launchOnlineWordChainMatch(challenge, deterministicMatchId);
        }
      }
      return;
    }

    if (status === 'matched' && challenge.matchId) {
      if (!this.dismissedChallengeVisitKeys.has(dismissToken)) {
        if (zoneId === 'word-scramble') {
          this.launchOnlineWordScrambleMatch(challenge, challenge.matchId);
        } else {
          this.launchOnlineWordChainMatch(challenge, challenge.matchId);
        }
      }
    }
  }

  renderSoloChallengeModal(challenge) {
    const { p1, p2, accepted = {} } = challenge;
    const zoneId = challenge.zone || this.activeChallengeZone || 'word-chain';
    const myId = this.rt.playerId;

    this.els.soloTitle.textContent =
      zoneId === 'word-scramble'
        ? t('solo.wsTitle', { p1: p1.name, p2: p2.name })
        : t('solo.wcTitle', { p1: p1.name, p2: p2.name });

    this.els.soloAvatarA.textContent = p1.icon || '🧥';
    this.els.soloAvatarA.style.setProperty('--avatar-bg', p1.color || '#2F855A');
    this.els.soloNameA.textContent = p1.id === myId ? `${p1.name} (${t('common.you')})` : p1.name;
    const p1Ready = accepted[p1.id] === true;
    this.els.soloReadyA.textContent = p1Ready ? t('solo.ready') : t('solo.waiting');
    this.els.soloReadyA.classList.toggle('solo-fighter__status--ready', p1Ready);

    this.els.soloAvatarB.textContent = p2.icon || '🧥';
    this.els.soloAvatarB.style.setProperty('--avatar-bg', p2.color || '#2563EB');
    this.els.soloNameB.textContent = p2.id === myId ? `${p2.name} (${t('common.you')})` : p2.name;
    const p2Ready = accepted[p2.id] === true;
    this.els.soloReadyB.textContent = p2Ready ? t('solo.ready') : t('solo.waiting');
    this.els.soloReadyB.classList.toggle('solo-fighter__status--ready', p2Ready);

    const iAccepted = accepted[myId] === true;
    const partnerObj = p1.id === myId ? p2 : p1;
    const partnerAccepted = accepted[partnerObj.id] === true;

    this.els.soloAcceptBtn.disabled = iAccepted;
    this.els.soloAcceptBtn.textContent = iAccepted ? t('common.accepted') : t('common.accept');

    if (iAccepted && !partnerAccepted) {
      this.els.soloStatus.textContent = t('solo.waitingPartner', { name: partnerObj.name });
    } else if (!iAccepted && partnerAccepted) {
      this.els.soloStatus.textContent = t('solo.partnerReady', { name: partnerObj.name });
    } else if (zoneId === 'word-scramble') {
      this.els.soloStatus.textContent = t('solo.wsPrompt');
    } else {
      this.els.soloStatus.textContent = t('solo.wcPrompt');
    }

    this.els.soloModal.hidden = false;
  }

  async launchOnlineWordChainMatch(challenge, matchId) {
    if (this.launchingMatchId === matchId) return;
    this.launchingMatchId = matchId;

    const dismissToken = `word-chain::${challenge.pairId}::${challenge.visitKey}`;
    this.dismissedChallengeVisitKeys.add(dismissToken);
    this.els.soloModal.hidden = true;

    const starter = this.wordChain.pickDeterministicStarter(challenge.createdAt);
    const now = this.rt.getServerNow();
    const { p1, p2 } = challenge;

    await this.rt.transactionPath(`matches/word-chain/${matchId}`, (cur) => {
      if (cur !== null) return cur;
      return {
        matchId,
        status: 'playing',
        currentWord: starter.word,
        currentMeaning: starter.meaning,
        requiredLetter: starter.word[starter.word.length - 1],
        usedWords: [starter.word],
        turn: p1.id,
        turnDeadline: now + 25000,
        createdAt: now,
        winnerId: null,
        loserId: null,
        endReason: null,
        history: [
          {
            type: 'system',
            text: t('wc.starterSystem', {
              word: starter.word.toUpperCase(),
              meaning: starter.meaning,
              name: p1.name,
            }),
            ts: now,
          },
        ],
        players: {
          [p1.id]: {
            id: p1.id,
            name: p1.name,
            color: p1.color,
            icon: p1.icon,
            score: 0,
            wordsCount: 0,
            longestWord: '',
            connected: true,
          },
          [p2.id]: {
            id: p2.id,
            name: p2.name,
            color: p2.color,
            icon: p2.icon,
            score: 0,
            wordsCount: 0,
            longestWord: '',
            connected: true,
          },
        },
      };
    });

    await this.rt.updatePath(`lobby/challenges/word-chain/${challenge.pairId}`, {
      status: 'matched',
      matchId,
    });

    await this.rt.joinOrUpdateLobby({ inMatch: matchId, status: 'playing' }, false);
    this.closeChallengeSubscription();

    const opponentProfile = p1.id === this.rt.playerId ? p2 : p1;
    this.navigateTo('wordChain', {
      mode: 'pvp',
      matchId,
      opponentProfile,
    });
  }

  async launchOnlineWordScrambleMatch(challenge, matchId) {
    if (this.launchingMatchId === matchId) return;
    this.launchingMatchId = matchId;

    const dismissToken = `word-scramble::${challenge.pairId}::${challenge.visitKey}`;
    this.dismissedChallengeVisitKeys.add(dismissToken);
    this.els.soloModal.hidden = true;

    const rounds = this.wordScramble.buildRoundsForMatch(challenge.createdAt);
    const now = this.rt.getServerNow();
    const { p1, p2 } = challenge;

    await this.rt.transactionPath(`matches/word-scramble/${matchId}`, (cur) => {
      if (cur !== null) return cur;
      return {
        matchId,
        status: 'playing',
        rounds,
        currentRound: 0,
        roundDeadline: now + 15000,
        roundSubmissions: {},
        createdAt: now,
        winnerId: null,
        endReason: null,
        players: {
          [p1.id]: {
            id: p1.id,
            name: p1.name,
            color: p1.color,
            icon: p1.icon,
            score: 0,
            solvedCount: 0,
          },
          [p2.id]: {
            id: p2.id,
            name: p2.name,
            color: p2.color,
            icon: p2.icon,
            score: 0,
            solvedCount: 0,
          },
        },
      };
    });

    await this.rt.updatePath(`lobby/challenges/word-scramble/${challenge.pairId}`, {
      status: 'matched',
      matchId,
    });

    await this.rt.joinOrUpdateLobby({ inMatch: matchId, status: 'playing' }, false);
    this.closeChallengeSubscription();

    const opponentProfile = p1.id === this.rt.playerId ? p2 : p1;
    this.navigateTo('wordScramble', {
      mode: 'pvp',
      matchId,
      opponentProfile,
    });
  }

  // ==========================================================================
  // SCREEN NAVIGATION
  // ==========================================================================

  navigateTo(screenName, options = {}) {
    if (this.currentScreen === 'lobby' && screenName !== 'lobby') {
      this.lobby.stop();
      this.els.soloModal.hidden = true;
      this.els.adminModal.hidden = true;
      this.setQuickChatOpen(false);
    }
    if (this.currentScreen === 'wordChain' && screenName !== 'wordChain') {
      this.wordChain.stop();
    }
    if (this.currentScreen === 'wordScramble' && screenName !== 'wordScramble') {
      this.wordScramble.stop();
    }
    if (this.currentScreen === 'questDungeon' && screenName !== 'questDungeon') {
      this.questDungeon.stop();
    }

    Object.entries(this.screens).forEach(([key, el]) => {
      el.hidden = key !== screenName;
    });

    this.currentScreen = screenName;

    if (screenName === 'lobby') {
      if (this.hasEnteredLobby && !this.lobbyUnsubscribe) {
        this.subscribeLobbyPresence();
      }
      this.syncHud();
      this.lobby.setPlayerProfile(this.profile);
      this.lobby.setPlayerEquipped(this.questDungeon.getCompactEquippedPayload());
      this.lobby.start();
      if (this.hasEnteredLobby) {
        const snap = this.lobby.getPlayerSnapshot();
        this.rt.joinOrUpdateLobby(
          {
            name: this.profile.name,
            color: this.profile.color,
            outfit: this.profile.outfit,
            icon: this.profile.icon,
            equipped: this.questDungeon.getCompactEquippedPayload(),
            x: snap.x,
            y: snap.y,
            zone: snap.zone,
            status: snap.status,
            inMatch: null,
          },
          true
        );
      }
      this.refreshZoneActionBar();
      this.evaluateZoneMatchmaking();
    } else if (screenName === 'leaderboard') {
      this.switchLeaderboardTab(options.tab || this.activeLeaderboardTab || 'overall');
    } else if (screenName === 'questDungeon') {
      this.questDungeon.start(this.profile);
    } else if (screenName === 'wordChain') {
      if (options.mode === 'pvp' && options.matchId) {
        this.wordChain.startOnlineMatch({
          matchId: options.matchId,
          playerProfile: this.profile,
          opponentProfile: options.opponentProfile,
        });
      } else {
        this.wordChain.startBotMatch(this.profile);
      }
    } else if (screenName === 'wordScramble') {
      if (options.mode === 'pvp' && options.matchId) {
        this.wordScramble.startOnlineMatch({
          matchId: options.matchId,
          playerProfile: this.profile,
          opponentProfile: options.opponentProfile,
        });
      } else {
        this.wordScramble.startBotMatch(this.profile);
      }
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
