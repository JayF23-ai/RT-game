// Overall Leaderboard module with localStorage persistence

const STORAGE_KEY = 'vocabhub_leaderboard_v1';

const DEFAULT_MEMBERS = [
  { id: 'bot-thaovy', name: 'Thảo Vy', color: '#D97706', icon: '🦉', score: 68, wordsPlayed: 11, isPlayer: false },
  { id: 'bot-minhanh', name: 'Minh Anh', color: '#E05A47', icon: '🐱', score: 52, wordsPlayed: 9, isPlayer: false },
  { id: 'bot-baonam', name: 'Bảo Nam', color: '#2563EB', icon: '🐼', score: 34, wordsPlayed: 6, isPlayer: false },
  { id: 'member-giahuy', name: 'Gia Huy', color: '#7C3AED', icon: '🚀', score: 21, wordsPlayed: 4, isPlayer: false },
  { id: 'member-khanhlinh', name: 'Khánh Linh', color: '#0D9488', icon: '🐸', score: 12, wordsPlayed: 2, isPlayer: false },
];

export class LeaderboardStore {
  constructor() {
    this.entries = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage errors and use default seed
    }
    return DEFAULT_MEMBERS.map((m) => ({ ...m }));
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // Ignore storage quota errors
    }
  }

  ensurePlayer(profile) {
    let playerEntry = this.entries.find((e) => e.isPlayer);
    if (!playerEntry) {
      playerEntry = {
        id: 'local-player',
        name: profile.name,
        color: profile.color,
        icon: profile.icon,
        score: 0,
        wordsPlayed: 0,
        isPlayer: true,
      };
      this.entries.push(playerEntry);
    } else {
      playerEntry.name = profile.name;
      playerEntry.color = profile.color;
      playerEntry.icon = profile.icon;
    }
    this.save();
    return playerEntry;
  }

  addPlayerPoints(profile, pointsDelta, wordsDelta = 0) {
    const entry = this.ensurePlayer(profile);
    entry.score += Math.max(0, pointsDelta);
    entry.wordsPlayed += Math.max(0, wordsDelta);
    this.save();
    return entry;
  }

  getPlayerEntry() {
    return this.entries.find((e) => e.isPlayer) || null;
  }

  getPlayerScore() {
    const entry = this.getPlayerEntry();
    return entry ? entry.score : 0;
  }

  getSortedEntries() {
    return [...this.entries].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.wordsPlayed - a.wordsPlayed;
    });
  }

  render(listEl, summaryEl) {
    const sorted = this.getSortedEntries();
    const myIndex = sorted.findIndex((e) => e.isPlayer);
    const myEntry = myIndex >= 0 ? sorted[myIndex] : null;

    if (summaryEl) {
      const rankLabel = myIndex >= 0 ? `#${myIndex + 1}` : '—';
      const myScore = myEntry ? myEntry.score : 0;
      const myWords = myEntry ? myEntry.wordsPlayed : 0;

      summaryEl.innerHTML = `
        <div class="lb-stat">
          <div class="lb-stat__value">${rankLabel}</div>
          <div class="lb-stat__label">Hạng của bạn</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">${myScore} đ</div>
          <div class="lb-stat__label">Tổng điểm</div>
        </div>
        <div class="lb-stat">
          <div class="lb-stat__value">${myWords}</div>
          <div class="lb-stat__label">Từ đã nối</div>
        </div>
      `;
    }

    if (!listEl) return;
    listEl.innerHTML = '';

    sorted.forEach((member, idx) => {
      const li = document.createElement('li');
      li.className = `lb-row${member.isPlayer ? ' lb-row--me' : ''}`;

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

      if (member.isPlayer) {
        const badge = document.createElement('span');
        badge.className = 'lb-badge';
        badge.textContent = 'Bạn';
        nameRow.appendChild(badge);
      }

      const subEl = document.createElement('div');
      subEl.className = 'lb-sub';
      subEl.textContent = `${member.wordsPlayed} từ đã hoàn thành`;

      infoEl.appendChild(nameRow);
      infoEl.appendChild(subEl);

      const ptsEl = document.createElement('div');
      ptsEl.className = 'lb-points';
      ptsEl.textContent = `${member.score} đ`;

      li.appendChild(rankEl);
      li.appendChild(avatarEl);
      li.appendChild(infoEl);
      li.appendChild(ptsEl);
      listEl.appendChild(li);
    });
  }
}
