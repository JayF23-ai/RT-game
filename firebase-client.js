// Firebase Realtime Database client service (with automatic multi-tab local fallback
// when firebase-config.js still contains placeholder values).

import { firebaseConfig } from './firebase-config.js';

const FIREBASE_CDN_BASE = 'https://www.gstatic.com/firebasejs/10.14.1';
const SESSION_PLAYER_ID_KEY = 'vocabhub_session_player_id_v1';
const LOCAL_RTDB_STORAGE_KEY = 'vocabhub_local_rtdb_v1';
const LOCAL_RTDB_CHANNEL = 'vocabhub_local_rtdb_channel_v1';

export function isFirebaseConfigured(cfg = firebaseConfig) {
  if (!cfg || typeof cfg !== 'object') return false;
  const { apiKey, databaseURL, projectId } = cfg;
  if (!apiKey || !databaseURL || !projectId) return false;
  if (
    String(apiKey).includes('YOUR_') ||
    String(databaseURL).includes('YOUR_') ||
    String(projectId).includes('YOUR_')
  ) {
    return false;
  }
  return /^https:\/\/.+(firebaseio\.com|firebasedatabase\.app)/i.test(String(databaseURL).trim());
}

export function nicknameToKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[.#$[\]/\x00-\x1F\x7F]/g, '_')
    .replace(/\s+/g, '_');
}

export function toArray(val) {
  if (Array.isArray(val)) return val;
  if (val && typeof val === 'object') return Object.values(val);
  return [];
}

function getOrCreateSessionPlayerId() {
  try {
    const existing = sessionStorage.getItem(SESSION_PLAYER_ID_KEY);
    if (existing) return existing;
    const created = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    sessionStorage.setItem(SESSION_PLAYER_ID_KEY, created);
    return created;
  } catch {
    return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }
}

function cloneJson(val) {
  if (val === undefined) return undefined;
  return JSON.parse(JSON.stringify(val));
}

export class RealtimeService {
  constructor() {
    this.playerId = getOrCreateSessionPlayerId();
    this.mode = 'local'; // 'firebase' | 'local'
    this.connected = false;
    this.serverTimeOffset = 0;

    // Firebase SDK handles
    this.fbApp = null;
    this.db = null;
    this.fbApi = null;

    // Presence & disconnect bookkeeping
    this.currentPresence = null;
    this.activeMatchDisconnectPath = null;
    this.connectionListeners = new Set();

    // Local multi-tab fallback handles
    this.localListeners = new Map(); // path -> Set<callback>
    this.broadcastChannel = null;
    this.localHeartbeatTimer = null;
  }

  async init() {
    if (isFirebaseConfigured(firebaseConfig)) {
      try {
        const [appMod, dbMod] = await Promise.all([
          import(`${FIREBASE_CDN_BASE}/firebase-app.js`),
          import(`${FIREBASE_CDN_BASE}/firebase-database.js`),
        ]);

        this.fbApp = appMod.initializeApp(firebaseConfig);
        this.db = dbMod.getDatabase(this.fbApp);
        this.fbApi = dbMod;
        this.mode = 'firebase';

        // Track Firebase server clock offset for synchronized 12s countdowns
        dbMod.onValue(dbMod.ref(this.db, '.info/serverTimeOffset'), (snap) => {
          const offset = Number(snap.val());
          if (!Number.isNaN(offset)) {
            this.serverTimeOffset = offset;
          }
        });

        // Track connection state & arm onDisconnect().remove()
        dbMod.onValue(dbMod.ref(this.db, '.info/connected'), (snap) => {
          this.connected = snap.val() === true;
          if (this.connected) {
            const playerRef = dbMod.ref(this.db, `lobby/players/${this.playerId}`);
            dbMod.onDisconnect(playerRef).remove();

            if (this.currentPresence) {
              dbMod.set(playerRef, {
                ...this.currentPresence,
                updatedAt: dbMod.serverTimestamp(),
              });
            }

            if (this.activeMatchDisconnectPath) {
              const mRef = dbMod.ref(this.db, this.activeMatchDisconnectPath);
              dbMod.onDisconnect(mRef).set(false);
            }
          }
          this.notifyConnectionListeners();
        });

        // Extra browser tab-close cleanup for immediate removal
        window.addEventListener('pagehide', () => {
          this.leaveLobby();
        });

        return;
      } catch (err) {
        console.warn('[VocabHub] Không thể khởi tạo Firebase SDK, chuyển sang chế độ Demo cục bộ:', err);
      }
    }

    this.initLocalFallback();
  }

  getServerNow() {
    return Date.now() + this.serverTimeOffset;
  }

  onConnectionChange(cb) {
    this.connectionListeners.add(cb);
    cb({ mode: this.mode, connected: this.connected });
    return () => this.connectionListeners.delete(cb);
  }

  notifyConnectionListeners() {
    const info = { mode: this.mode, connected: this.connected };
    for (const cb of this.connectionListeners) {
      cb(info);
    }
  }

  // ========== LOBBY PRESENCE HELPERS ==========

  async joinOrUpdateLobby(presenceObj, isFullWrite = false) {
    const path = `lobby/players/${this.playerId}`;
    this.currentPresence = {
      ...(this.currentPresence || {}),
      ...presenceObj,
      id: this.playerId,
    };

    if (this.mode === 'firebase') {
      const { ref, set, update, onDisconnect, serverTimestamp } = this.fbApi;
      const playerRef = ref(this.db, path);
      if (isFullWrite) {
        onDisconnect(playerRef).remove();
        await set(playerRef, {
          ...this.currentPresence,
          updatedAt: serverTimestamp(),
        });
      } else {
        await update(playerRef, {
          ...presenceObj,
          id: this.playerId,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      if (isFullWrite) {
        await this.setPath(path, {
          ...this.currentPresence,
          updatedAt: Date.now(),
        });
      } else {
        await this.updatePath(path, {
          ...presenceObj,
          id: this.playerId,
          updatedAt: Date.now(),
        });
      }
    }
  }

  async leaveLobby() {
    this.currentPresence = null;
    const path = `lobby/players/${this.playerId}`;
    await this.removePath(path);
  }

  async registerMatchPresence(matchId) {
    const connPath = `matches/word-chain/${matchId}/players/${this.playerId}/connected`;
    this.activeMatchDisconnectPath = connPath;
    if (this.mode === 'firebase' && this.connected) {
      const { ref, onDisconnect } = this.fbApi;
      onDisconnect(ref(this.db, connPath)).set(false);
    }
  }

  async clearMatchPresence() {
    if (this.mode === 'firebase' && this.activeMatchDisconnectPath) {
      try {
        const { ref, onDisconnect } = this.fbApi;
        await onDisconnect(ref(this.db, this.activeMatchDisconnectPath)).cancel();
      } catch {
        // Ignore cancel errors
      }
    }
    this.activeMatchDisconnectPath = null;
  }

  // ========== CORE RTDB OPERATIONS ==========

  async setPath(path, value) {
    if (this.mode === 'firebase') {
      const { ref, set } = this.fbApi;
      await set(ref(this.db, path), value);
      return;
    }
    this.localWrite(path, value, false);
  }

  async updatePath(path, partialObj) {
    if (this.mode === 'firebase') {
      const { ref, update } = this.fbApi;
      await update(ref(this.db, path), partialObj);
      return;
    }
    this.localWrite(path, partialObj, true);
  }

  async readPathOnce(path) {
    const cleanPath = String(path || '').replace(/^\/+|\/+$/g, '');
    if (!cleanPath) return null;
    if (this.mode === 'firebase') {
      try {
        const { ref, get } = this.fbApi;
        const snapshot = await get(ref(this.db, cleanPath));
        return snapshot.exists() ? snapshot.val() : null;
      } catch (err) {
        console.warn(`[RealtimeService] Failed to read ${cleanPath}:`, err?.message || err);
        return null;
      }
    }
    return this.localRead(cleanPath);
  }

  async removePath(path) {
    if (this.mode === 'firebase') {
      const { ref, remove } = this.fbApi;
      await remove(ref(this.db, path));
      return;
    }
    this.localWrite(path, null, false);
  }

  subscribePath(path, callback, onError) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    if (this.mode === 'firebase') {
      const { ref, onValue } = this.fbApi;
      const targetRef = ref(this.db, cleanPath);
      const unsub = onValue(
        targetRef,
        (snapshot) => {
          callback(snapshot.val());
        },
        (err) => {
          console.warn(`[RealtimeService] Lỗi đọc ${cleanPath}:`, err?.message || err);
          if (typeof onError === 'function') onError(err);
        }
      );
      return unsub;
    }

    if (!this.localListeners.has(cleanPath)) {
      this.localListeners.set(cleanPath, new Set());
    }
    this.localListeners.get(cleanPath).add(callback);

    // Emit initial snapshot asynchronously to match Firebase behavior
    const initialVal = this.localRead(cleanPath);
    queueMicrotask(() => {
      if (this.localListeners.get(cleanPath)?.has(callback)) {
        callback(initialVal);
      }
    });

    return () => {
      const set = this.localListeners.get(cleanPath);
      if (set) {
        set.delete(callback);
        if (set.size === 0) this.localListeners.delete(cleanPath);
      }
    };
  }

  async transactionPath(path, updaterFn) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    if (this.mode === 'firebase') {
      const { ref, runTransaction } = this.fbApi;
      const result = await runTransaction(ref(this.db, cleanPath), updaterFn);
      return {
        committed: result.committed,
        value: result.snapshot.val(),
      };
    }

    const root = this.loadLocalRoot();
    const cur = this.getDeep(root, cleanPath);
    const next = updaterFn(cloneJson(cur ?? null));
    if (next === undefined) {
      return { committed: false, value: cur ?? null };
    }
    this.setDeep(root, cleanPath, next);
    this.saveLocalRoot(root);
    this.notifyLocalTree(cleanPath);
    return { committed: true, value: cloneJson(next) };
  }

  // ========== LOCAL MULTI-TAB FALLBACK (DEMO MODE) ==========

  initLocalFallback() {
    this.mode = 'local';
    this.connected = true;

    if (typeof BroadcastChannel !== 'undefined') {
      this.broadcastChannel = new BroadcastChannel(LOCAL_RTDB_CHANNEL);
      this.broadcastChannel.onmessage = (ev) => {
        if (ev.data && typeof ev.data.path === 'string') {
          this.notifyLocalSubscribers(ev.data.path);
        }
      };
    }

    window.addEventListener('storage', (ev) => {
      if (ev.key === LOCAL_RTDB_STORAGE_KEY) {
        this.notifyLocalSubscribers('');
      }
    });

    const handleUnload = () => {
      if (this.activeMatchDisconnectPath) {
        this.localWrite(this.activeMatchDisconnectPath, false, false);
      }
      if (this.currentPresence) {
        this.localWrite(`lobby/players/${this.playerId}`, null, false);
      }
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);

    // Heartbeat & stale-tab sweeper for local demo mode
    this.localHeartbeatTimer = setInterval(() => {
      if (this.currentPresence) {
        this.localWrite(
          `lobby/players/${this.playerId}`,
          { updatedAt: Date.now() },
          true
        );
      }
      this.pruneStaleLocalPlayers();
    }, 5000);

    this.pruneStaleLocalPlayers();
    this.notifyConnectionListeners();
  }

  pruneStaleLocalPlayers() {
    const root = this.loadLocalRoot();
    const players = root?.lobby?.players;
    if (!players || typeof players !== 'object') return;
    const now = Date.now();
    let changed = false;
    for (const [id, p] of Object.entries(players)) {
      if (id !== this.playerId && p && now - (p.updatedAt || 0) > 16000) {
        delete players[id];
        changed = true;
      }
    }
    if (changed) {
      this.saveLocalRoot(root);
      this.notifyLocalTree('lobby/players');
    }
  }

  loadLocalRoot() {
    try {
      const raw = localStorage.getItem(LOCAL_RTDB_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Ignore parse errors
    }
    return {};
  }

  saveLocalRoot(root) {
    try {
      localStorage.setItem(LOCAL_RTDB_STORAGE_KEY, JSON.stringify(root));
    } catch {
      // Ignore quota errors
    }
  }

  localRead(cleanPath) {
    const root = this.loadLocalRoot();
    const val = this.getDeep(root, cleanPath);
    return val === undefined ? null : cloneJson(val);
  }

  localWrite(path, value, isMerge) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    const root = this.loadLocalRoot();
    if (isMerge && value && typeof value === 'object') {
      const existing = this.getDeep(root, cleanPath);
      const base = existing && typeof existing === 'object' ? { ...existing } : {};
      for (const [k, v] of Object.entries(value)) {
        if (v === null) {
          delete base[k];
        } else {
          base[k] = v;
        }
      }
      this.setDeep(root, cleanPath, Object.keys(base).length > 0 ? base : null);
    } else {
      this.setDeep(root, cleanPath, value);
    }
    this.saveLocalRoot(root);
    this.notifyLocalTree(cleanPath);
  }

  notifyLocalTree(changedPath) {
    this.notifyLocalSubscribers(changedPath);
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({ path: changedPath });
    }
  }

  notifyLocalSubscribers(changedPath) {
    for (const [subPath, callbacks] of this.localListeners.entries()) {
      if (
        !changedPath ||
        !subPath ||
        changedPath.startsWith(subPath) ||
        subPath.startsWith(changedPath)
      ) {
        const val = this.localRead(subPath);
        for (const cb of callbacks) {
          cb(val);
        }
      }
    }
  }

  getDeep(obj, cleanPath) {
    if (!cleanPath) return obj;
    const parts = cleanPath.split('/');
    let cur = obj;
    for (const part of parts) {
      if (cur == null || typeof cur !== 'object') return null;
      cur = cur[part];
    }
    return cur ?? null;
  }

  setDeep(obj, cleanPath, value) {
    const parts = cleanPath.split('/');
    if (value === null || value === undefined) {
      const stack = [];
      let cur = obj;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!cur || typeof cur !== 'object') return;
        stack.push([cur, parts[i]]);
        cur = cur[parts[i]];
      }
      if (cur && typeof cur === 'object') {
        delete cur[parts[parts.length - 1]];
      }
      // Clean empty parent objects just like Firebase RTDB
      for (let i = stack.length - 1; i >= 0; i--) {
        const [parent, key] = stack[i];
        if (parent[key] && typeof parent[key] === 'object' && Object.keys(parent[key]).length === 0) {
          delete parent[key];
        }
      }
      return;
    }

    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (!cur[k] || typeof cur[k] !== 'object') {
        cur[k] = {};
      }
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = cloneJson(value);
  }
}
