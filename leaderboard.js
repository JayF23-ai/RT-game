// Real-time Overall Leaderboard synced with Firebase Realtime Database (`leaderboard`)

import { nicknameToKey } from './firebase-client.js?v=20261224';
import { t } from './utils/i18n.js?v=20261224';

export class LeaderboardStore {
  constructor(realtimeService, { onUpdate } = {}) {
    this.rt = realtimeService;
    this.onUpdate = onUpdate;
    this.entries = [];
    this.activeNicknameKey = '';
    this.unsubscribe = null;
  }

  startListening() {
    if (this.unsubscribe) return;
    this.unsubscribe = this.rt.subscribePath('leaderboard', (data) => {
      if (data && typeof data === 'object') {
        this.entries = Object.entries(data)
          .filter(([, val]) => val && typeof val === 'object' && val.name)
          .map(([key, val]) => ({
            key: val.key || key,
            name: String(val.name),
            color: val.color || '#2F855A',
            icon: val.icon || '🦊',
            score: Number(val.score) || 0,
            wordsPlayed: Number(val.wordsPlayed) || 0,
            updatedAt: Number(val.updatedAt) || 0,
          }));
      } else {
        this.entries = [];
      }

      if (this.onUpdate) {
        this.onUpdate(this.entries);
      }
    });
  }

  stopListening() {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  setActiveProfile(profile) {
    this.activeNicknameKey = nicknameToKey(profile?.name || '');
  }

  async ensurePlayer(profile) {
    const key = nicknameToKey(profile?.name || '');
    if (!key) return null;
    this.activeNicknameKey = key;

    const now = this.rt.getServerNow();
    const res = await this.rt.transactionPath(`leaderboard/${key}`, (cur) => {
      if (cur === null) {
        return {
          key,
          name: profile.name,
          color: profile.color,
          icon: profile.icon,
          score: 0,
          wordsPlayed: 0,
          updatedAt: now,
        };
      }
      return {
        ...cur,
        key,
        name: profile.name,
        color: profile.color,
        icon: profile.icon,
        score: Number(cur.score) || 0,
        wordsPlayed: Number(cur.wordsPlayed) || 0,
        updatedAt: now,
      };
    });

    return res.value;
  }

  async addPlayerPoints(profile, pointsDelta, wordsDelta = 0) {
    const key = nicknameToKey(profile?.name || '');
    if (!key) return null;
    this.activeNicknameKey = key;

    const safePoints = Math.max(0, Number(pointsDelta) || 0);
    const safeWords = Math.max(0, Number(wordsDelta) || 0);
    const now = this.rt.getServerNow();

    const res = await this.rt.transactionPath(`leaderboard/${key}`, (cur) => {
      if (cur === null) {
        return {
          key,
          name: profile.name,
          color: profile.color,
          icon: profile.icon,
          score: safePoints,
          wordsPlayed: safeWords,
          updatedAt: now,
        };
      }
      return {
        ...cur,
        key,
        name: profile.name,
        color: profile.color,
        icon: profile.icon,
        score: (Number(cur.score) || 0) + safePoints,
        wordsPlayed: (Number(cur.wordsPlayed) || 0) + safeWords,
        updatedAt: now,
      };
    });

    return res.value;
  }

  getPlayerEntry() {
    if (!this.activeNicknameKey) return null;
    return this.entries.find((e) => e.key === this.activeNicknameKey) || null;
  }

  getPlayerScore() {
    const entry = this.getPlayerEntry();
    return entry ? entry.score : 0;
  }

  getSortedEntries() {
    return [...this.entries].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.wordsPlayed !== a.wordsPlayed) return b.wordsPlayed - a.wordsPlayed;
      return a.name.localeCompare(b.name, 'en');
    });
  }

  render(listEl, summaryEl) {
    const sorted = this.getSortedEntries();
    const myIndex = sorted.findIndex((e) => e.key === this.activeNicknameKey);
    const myEntry = myIndex >= 0 ? sorted[myIndex] : null;

    if (summaryEl) {
      const rankLabel = myIndex >= 0 ? `#${myIndex + 1}` : '—';
      const myScore = myEntry ? myEntry.score : 0;
      const myWords = myEntry ? myEntry.wordsPlayed : 0;

      summaryEl.innerHTML = `
        <div class="lb-stat">
          <div class="lb-stat__value">${rankLabel}</div>
          <div class="lb-stat__label">${t('lb.yourRank')}</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">${t('common.ptsUnit', { n: myScore })}</div>
          <div class="lb-stat__label">${t('lb.totalScore')}</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">${myWords}</div>
          <div class="lb-stat__label">${t('lb.wordsPlayed')}</div>
        </div>
      `;
    }

    if (!listEl) return;
    listEl.innerHTML = '';

    if (sorted.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'lb-row';
      emptyLi.textContent = t('lb.empty');
      listEl.appendChild(emptyLi);
      return;
    }

    sorted.forEach((member, idx) => {
      const isMe = member.key === this.activeNicknameKey;
      const li = document.createElement('li');
      li.className = `lb-row${isMe ? ' lb-row--me' : ''}`;

      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;

      const rankEl = document.createElement('div');
      rankEl.className = 'lb-rank';
      rankEl.textContent = medal;

      const avatarEl = document.createElement('span');
      avatarEl.className = 'mini-avatar';
      avatarEl.style.setProperty('--avatar-bg', member.color);
      avatarEl.textContent = member.icon;

      const infoEl = document.createElement('div');
      infoEl.className = 'lb-info';

      const nameRow = document.createElement('div');
      nameRow.className = 'lb-name';
      nameRow.textContent = member.name;

      if (isMe) {
        const badge = document.createElement('span');
        badge.className = 'lb-badge';
        badge.textContent = t('common.you');
        nameRow.appendChild(badge);
      }

      const subEl = document.createElement('div');
      subEl.className = 'lb-sub';
      subEl.textContent = t('lb.wordsCompleted', { n: member.wordsPlayed });

      infoEl.appendChild(nameRow);
      infoEl.appendChild(subEl);

      const ptsEl = document.createElement('div');
      ptsEl.className = 'lb-points';
      ptsEl.textContent = t('common.ptsUnit', { n: member.score });

      li.appendChild(rankEl);
      li.appendChild(avatarEl);
      li.appendChild(infoEl);
      li.appendChild(ptsEl);
      listEl.appendChild(li);
    });
  }
}
