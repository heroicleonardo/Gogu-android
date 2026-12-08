(function (root) {
  const C = root.GoguConstants;
  const Engine = root.GoguEngine;
  const Bot = root.GoguBot;
  const Themes = root.GoguThemes;

  const CLOUD_URL = 'firebase://gogu-bde91';
  const MAX_PLAYLIST_SONGS = 10;

  function isFirebaseUrl(url) {
    return /^firebase:\/\//i.test(String(url || '').trim());
  }

  function randomCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) {
      out += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return out;
  }

  function randomToken() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 8)}`;
  }

  function simpleHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (`00000000${(h >>> 0).toString(16)}`).slice(-8);
  }

  function stripUndefined(obj) {
    return JSON.parse(JSON.stringify(obj === undefined ? null : obj));
  }

  /**
   * Drop-in WebSocket-compatible client backed by Firebase Realtime Database.
   * Works seamlessly with existing Gogu Desktop & Android multiplayer code!
   */
  class FirebaseLobbySocket {
    constructor(url) {
      this.url = url || CLOUD_URL;
      this.readyState = 0; // CONNECTING
      this._listeners = { open: [], message: [], error: [], close: [] };
      this._unsubs = [];
      this._closed = false;

      this.isHost = false;
      this.roomCode = null;
      this.yourSeat = null;
      this.clientId = `cli-${randomToken()}`;
      this.reconnectToken = randomToken();

      // Host authoritative state
      this.room = null;
      this._pubHeartbeat = null;
      this._pubOnDisconnectBound = false;
      this._seenChatIds = new Set();
      this._seenActionKeys = new Set();
      this._lastMetaJson = '';
      this._lastViewJson = '';

      this._boot();
    }

    addEventListener(type, fn) {
      if (this._listeners[type]) this._listeners[type].push(fn);
    }

    _emit(type, payload) {
      for (const fn of this._listeners[type] || []) {
        try { fn(payload); } catch (_) {}
      }
    }

    _emitMsg(obj) {
      this._emit('message', { data: JSON.stringify(obj) });
    }

    async _boot() {
      const fb = root.GoguFirebase;
      if (!fb || typeof fb.ensureReady !== 'function') {
        this.readyState = 3;
        this._emit('error', new Error('Firebase SDK not loaded.'));
        this._emit('close', {});
        return;
      }
      await fb.ensureReady();
      if (this._closed) return;
      if (!fb.dbReady || !fb.db || !fb.dbApi) {
        this.readyState = 3;
        this._emit('error', new Error('Firebase Realtime Database unavailable (check internet or enable RTDB in Firebase Console).'));
        this._emit('close', {});
        return;
      }
      this.db = fb.db;
      this.api = fb.dbApi;
      this.readyState = 1; // OPEN
      this._emit('open', {});
    }

    send(raw) {
      if (this._closed || this.readyState !== 1) return;
      let msg;
      try { msg = JSON.parse(String(raw)); } catch (_) { return; }
      this._dispatchOutgoing(msg).catch((err) => {
        this._emitMsg({ type: 'error', error: `Firebase error: ${err && err.message ? err.message : String(err)}` });
      });
    }

    close() {
      if (this._closed) return;
      this._closed = true;
      this.readyState = 3;

      for (const unsub of this._unsubs) {
        try { if (typeof unsub === 'function') unsub(); } catch (_) {}
      }
      this._unsubs = [];

      if (this._pubHeartbeat) {
        clearInterval(this._pubHeartbeat);
        this._pubHeartbeat = null;
      }
      if (this.room) {
        if (this.room.botTimer) clearTimeout(this.room.botTimer);
        if (this.room.turnTimer) clearTimeout(this.room.turnTimer);
        if (this.room.nextRoundTimer) clearTimeout(this.room.nextRoundTimer);
        if (this.room.rulesIntroTimer) clearTimeout(this.room.rulesIntroTimer);
      }

      if (this.db && this.api && this.roomCode && this.yourSeat !== null) {
        try {
          this.api.remove(this.api.ref(this.db, `rooms/${this.roomCode}/presence/${this.yourSeat}`));
        } catch (_) {}
        if (this.isHost) {
          try {
            this.api.remove(this.api.ref(this.db, `public_lobbies/${this.roomCode}`));
          } catch (_) {}
        }
      }
      this._emit('close', {});
    }

    async _dispatchOutgoing(msg) {
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'list_rejoinable') {
        await this._handleListRejoinable(msg);
        return;
      }
      if (msg.type === 'list_public_lobbies') {
        const lobbies = await listPublicLobbies();
        this._emitMsg({ type: 'public_lobbies_list', lobbies });
        return;
      }
      if (msg.type === 'create_room') {
        await this._hostCreateRoom(msg);
        return;
      }
      if (msg.type === 'join_room' || msg.type === 'rejoin_room') {
        await this._guestJoinOrRejoin(msg);
        return;
      }
      if (msg.type === 'spectate_room') {
        await this._guestSpectateRoom(msg);
        return;
      }
      if (msg.type === 'request_playlist_song' && msg.songId && this.roomCode) {
        if (this.isHost && this.room && this.room.playlistAudio && this.room.playlistAudio[msg.songId]) {
          this._emitMsg({ type: 'playlist_song_data', songId: msg.songId, dataUrl: this.room.playlistAudio[msg.songId] });
          return;
        }
        try {
          const snap = await this.api.get(this.api.ref(this.db, `rooms/${this.roomCode}/playlistAudio/${msg.songId}`));
          const val = snap.val();
          if (val && val.dataUrl) {
            this._emitMsg({ type: 'playlist_song_data', songId: msg.songId, dataUrl: val.dataUrl });
          }
        } catch (_) {}
        return;
      }

      if (this.isHost && this.room) {
        await this._hostProcessAction(this.yourSeat, this.clientId, msg);
        return;
      }

      // Guest: push action to host's Firebase queue
      if (this.roomCode && this.yourSeat !== null) {
        const actionsRef = this.api.ref(this.db, `rooms/${this.roomCode}/actions`);
        await this.api.push(actionsRef, stripUndefined({
          ...msg,
          seat: this.yourSeat,
          clientId: this.clientId,
          ts: Date.now(),
        }));
      }
    }

    // ========================
    // PROBE REJOINABLE ROOMS
    // ========================
    async _handleListRejoinable(msg) {
      const tokens = new Set(Array.isArray(msg.tokens) ? msg.tokens.filter(Boolean) : []);
      const lowerName = String(msg.name || '').trim().toLowerCase();
      const rooms = [];
      try {
        const snap = await this.api.get(this.api.ref(this.db, 'rooms'));
        const all = snap.val() || {};
        for (const [code, data] of Object.entries(all)) {
          const meta = data && data.meta;
          if (!meta || !meta.disconnectedSeats) continue;
          const maxP = meta.maxPlayers || 4;
          const seats = meta.seats || [];
          let matchedSeat = -1;
          for (let i = 0; i < maxP; i++) {
            const d = meta.disconnectedSeats[i];
            const occupied = seats[i] && seats[i].occupied;
            if (!d || occupied) continue;
            if (d.reconnectToken && tokens.has(d.reconnectToken)) { matchedSeat = i; break; }
            if (lowerName && String(d.originalName || d.name || '').trim().toLowerCase() === lowerName) matchedSeat = i;
          }
          if (matchedSeat === -1) continue;
          const hostSeat = meta.hostSeat || 0;
          const hostName = (seats[hostSeat] && seats[hostSeat].name) || 'Host';
          rooms.push({
            roomCode: code,
            seat: matchedSeat,
            status: meta.status || 'lobby',
            connectedHumans: meta.humanCount || 0,
            maxPlayers: maxP,
            hostName,
            canRejoin: true,
          });
        }
      } catch (_) {}
      this._emitMsg({ type: 'rejoinable_list', rooms });
    }

    // ========================
    // HOST MODE (AUTHORITATIVE)
    // ========================
    async _hostCreateRoom(msg) {
      let code = randomCode();
      for (let i = 0; i < 6; i++) {
        const snap = await this.api.get(this.api.ref(this.db, `rooms/${code}/meta`));
        if (!snap.exists()) break;
        code = randomCode();
      }

      const name = String(msg.name || 'Host').trim().slice(0, 24) || 'Host';
      const maxPlayers = Engine.clampPlayerCount(msg.maxPlayers !== undefined ? msg.maxPlayers : 4);
      const fillWithBots = Boolean(msg.fillWithBots === true);
      const isPublic = Boolean(msg.isPublic);
      const rawLobbyName = typeof msg.lobbyName === 'string' ? msg.lobbyName.trim().slice(0, 40) : '';
      const lobbyName = rawLobbyName || (isPublic ? `${name}'s Open Table` : `${name}'s Private Table`);
      const rules = Engine.normalizeRules(msg.rules);
      this.reconnectToken = msg.reconnectToken || randomToken();

      this.isHost = true;
      this.roomCode = code;
      this.yourSeat = 0;
      const initialSlotBots = [false, false, false, false];
      if (fillWithBots) {
        for (let i = 1; i < maxPlayers; i++) initialSlotBots[i] = true;
      }
      this.room = {
        code,
        isPublic,
        lobbyName,
        hostSeat: 0,
        maxPlayers,
        fillWithBots,
        slotBots: initialSlotBots,
        rules,
        seats: [null, null, null, null],
        disconnectedSeats: [null, null, null, null],
        seatThemes: [null, null, null, null],
        seatMusic: [null, null, null, null],
        playlist: [],
        playlistAudio: {},
        activeMusicSeat: null,
        chatHistory: [],
        chatSeq: 0,
        playAgainVotes: new Set(),
        game: null,
        botTimer: null,
        turnTimer: null,
        turnDeadlineMs: null,
        turnTimerKey: null,
        nextRoundTimer: null,
        nextRoundDeadlineMs: null,
        rulesIntroTimer: null,
        rulesIntroUntilMs: null,
      };

      this.room.seats[0] = {
        seat: 0,
        name,
        avatar: msg.avatar || null,
        cardEffect: String(msg.cardEffect || 'none').slice(0, 32),
        clientId: this.clientId,
        reconnectToken: this.reconnectToken,
      };
      if (msg.theme) this._storeSeatTheme(0, msg.theme);
      if (msg.music) this._storeSeatMusic(0, msg.music, name);

      // Clear any stale room tree and write fresh meta + presence
      await this.api.set(this.api.ref(this.db, `rooms/${code}`), {
        updatedAt: Date.now(),
        hostClientId: this.clientId,
        presence: { 0: { clientId: this.clientId, online: true } },
      });
      try {
        this.api.onDisconnect(this.api.ref(this.db, `rooms/${code}/presence/0`)).remove();
      } catch (_) {}

      await this._hostSyncMeta();
      this._hostAttachListeners(code);
      if (this._pubHeartbeat) clearInterval(this._pubHeartbeat);
      this._pubHeartbeat = setInterval(() => {
        if (!this._closed && this.isHost && this.room && this.room.isPublic && (!this.room.game || this.room.game.phase === 'playing' || this.room.game.phase === 'round_over')) {
          this._hostSyncPublicDirectory().catch(() => {});
        }
      }, 45000);
    }

    _hostAttachListeners(code) {
      const actionsRef = this.api.ref(this.db, `rooms/${code}/actions`);
      const unsubActions = this.api.onChildAdded(actionsRef, async (snap) => {
        const key = snap.key;
        if (!key || this._seenActionKeys.has(key)) return;
        this._seenActionKeys.add(key);
        const payload = snap.val();
        try { await this.api.remove(snap.ref); } catch (_) {}
        if (!payload || !this.room || this._closed) return;
        await this._hostHandleRemoteAction(payload);
      });
      this._unsubs.push(unsubActions);

      const presRef = this.api.ref(this.db, `rooms/${code}/presence`);
      const unsubPres = this.api.onValue(presRef, async (snap) => {
        if (!this.room || this._closed) return;
        const pres = snap.val() || {};
        let changed = false;
        for (let i = 1; i < this.room.maxPlayers; i++) {
          const s = this.room.seats[i];
          if (s && !pres[i]) {
            // Guest disconnected! Reserve seat in disconnectedSeats so they can rejoin
            this.room.disconnectedSeats[i] = {
              seat: i,
              name: s.name,
              originalName: s.name,
              avatar: s.avatar || null,
              cardEffect: s.cardEffect || 'none',
              reconnectToken: s.reconnectToken,
              leftAt: new Date().toISOString(),
            };
            this.room.seats[i] = null;
            this.room.playAgainVotes.delete(i);
            if (this.room.game && this.room.game.players[i]) {
              this.room.game.players[i].isBot = true;
              this.room.game.players[i].name = `${s.name} (Away Bot)`;
              this.room.game.log.push({ type: 'leave', text: `${s.name} left — bot covering Seat ${i + 1} until they rejoin.` });
            }
            changed = true;
          }
        }
        if (changed) {
          await this._hostSyncMeta();
          if (this.room.game) {
            this._hostScheduleTurn();
            await this._hostSyncGameViews();
          }
        }
      });
      this._unsubs.push(unsubPres);
    }

    _storeSeatTheme(seat, rawTheme) {
      if (!rawTheme || !Themes) return;
      const check = Themes.validateThemePack(rawTheme);
      if (!check.ok) return;
      const serialized = JSON.stringify(check.theme);
      this.room.seatThemes[seat] = {
        hash: simpleHash(serialized),
        name: check.theme.name,
        imageCount: Themes.countCustomImages(check.theme),
        sizeBytes: serialized.length,
        theme: check.theme,
      };
      if (this.roomCode && this.db && this.api) {
        this.api.set(this.api.ref(this.db, `rooms/${this.roomCode}/themes/${seat}`), stripUndefined({
          hash: this.room.seatThemes[seat].hash,
          theme: check.theme,
        })).catch(() => {});
      }
    }

    _storeSeatMusic(seat, rawMusic, ownerName) {
      if (!rawMusic || !rawMusic.dataUrl) {
        this.room.seatMusic[seat] = null;
        return;
      }
      this.room.seatMusic[seat] = {
        hash: simpleHash(String(rawMusic.dataUrl).slice(0, 4096) + String(rawMusic.dataUrl).length),
        name: String(rawMusic.name || 'Custom Track').slice(0, 60),
        ownerName: ownerName || `Seat ${seat + 1}`,
        sizeBytes: String(rawMusic.dataUrl).length,
        dataUrl: rawMusic.dataUrl,
      };
      this.room.activeMusicSeat = seat;
    }

    _buildMetaPayload() {
      const r = this.room;
      const humanCount = r.seats.filter(Boolean).length;
      return {
        type: 'room_update',
        roomCode: r.code,
        isPublic: Boolean(r.isPublic),
        lobbyName: r.lobbyName || '',
        hostSeat: r.hostSeat,
        maxPlayers: r.maxPlayers,
        fillWithBots: r.fillWithBots,
        rules: r.rules,
        status: r.game ? r.game.phase : 'lobby',
        sharedTheme: null,
        seatThemeIndex: r.seatThemes.map((t) => (t ? { hash: t.hash, name: t.name, imageCount: t.imageCount, sizeBytes: t.sizeBytes } : null)),
        seatMusicIndex: r.seatMusic.map((m) => (m ? { hash: m.hash, name: m.name, ownerName: m.ownerName, sizeBytes: m.sizeBytes } : null)),
        playlist: (r.playlist || []).slice(0, MAX_PLAYLIST_SONGS),
        maxPlaylistSongs: MAX_PLAYLIST_SONGS,
        slotBots: (r.slotBots || [false, false, false, false]).slice(0, 4),
        activeMusicSeat: r.activeMusicSeat,
        playAgainVotes: Array.from(r.playAgainVotes),
        humanCount,
        chatHistory: r.chatHistory.slice(-40),
        disconnectedSeats: r.disconnectedSeats,
        seats: r.seats.slice(0, r.maxPlayers).map((s, idx) => {
          const isBotSlot = !s && Boolean((r.slotBots && r.slotBots[idx]) || r.fillWithBots);
          return {
            seat: idx,
            occupied: Boolean(s),
            name: s ? s.name : (isBotSlot ? (C.DEFAULT_BOT_NAMES[idx - 1] || `Bot ${idx}`) : 'Open Slot'),
            avatar: s ? s.avatar : null,
            cardEffect: s ? (s.cardEffect || 'none') : 'none',
            isBot: isBotSlot,
            isOpenSlot: !s && !isBotSlot,
            isHost: idx === r.hostSeat,
            themeMeta: r.seatThemes[idx] ? { hash: r.seatThemes[idx].hash, name: r.seatThemes[idx].name, imageCount: r.seatThemes[idx].imageCount, sizeBytes: r.seatThemes[idx].sizeBytes } : null,
            musicMeta: r.seatMusic[idx] ? { hash: r.seatMusic[idx].hash, name: r.seatMusic[idx].name, sizeBytes: r.seatMusic[idx].sizeBytes } : null,
          };
        }),
        updatedAt: Date.now(),
      };
    }

    async _hostSyncPublicDirectory() {
      if (!this.room || !this.db || !this.api || this._closed) return;
      const r = this.room;
      const pubRef = this.api.ref(this.db, `public_lobbies/${r.code}`);
      const humanCount = r.seats.filter(Boolean).length;
      const status = r.game ? r.game.phase : 'lobby';
      const canListLobby = status === 'lobby' && humanCount > 0 && humanCount < r.maxPlayers;
      const canListLiveSpectate = (status === 'playing' || status === 'round_over') && humanCount > 0;
      if (r.isPublic && (canListLobby || canListLiveSpectate)) {
        const hostObj = r.seats[r.hostSeat] || r.seats.find(Boolean);
        const cleanRules = Engine.normalizeRules(r.rules);
        // Keep avatar lightweight for directory listing (skip huge custom photos > 28KB)
        const hostAvatar = (hostObj && typeof hostObj.avatar === 'string' && hostObj.avatar.length <= 28000)
          ? hostObj.avatar
          : null;
        await this.api.set(pubRef, stripUndefined({
          roomCode: r.code,
          isPublic: true,
          lobbyName: r.lobbyName || `${(hostObj && hostObj.name) || 'Host'}'s Open Table`,
          hostName: (hostObj && hostObj.name) || 'Host',
          hostAvatar,
          humanCount,
          maxPlayers: r.maxPlayers,
          fillWithBots: Boolean(r.fillWithBots),
          startingHp: cleanRules.startingHp,
          roundDamage: cleanRules.roundDamage,
          startingHandSize: cleanRules.startingHandSize,
          rules: cleanRules,
          status,
          updatedAt: Date.now(),
        }));
        if (!this._pubOnDisconnectBound) {
          this._pubOnDisconnectBound = true;
          try { this.api.onDisconnect(pubRef).remove(); } catch (_) {}
        }
      } else {
        try { await this.api.remove(pubRef); } catch (_) {}
      }
    }

    async _hostSyncMeta() {
      if (!this.room || this._closed) return;
      const meta = this._buildMetaPayload();
      await this.api.set(this.api.ref(this.db, `rooms/${this.room.code}/meta`), stripUndefined(meta));
      await this._hostSyncPublicDirectory();
      this._emitMsg({ ...meta, yourSeat: this.yourSeat, yourReconnectToken: this.reconnectToken });
    }

    async _hostSyncGameViews() {
      if (!this.room || !this.room.game || this._closed) return;
      const g = this.room.game;
      const turnRemainingMs = (g.phase === 'playing' && this.room.turnDeadlineMs)
        ? Math.max(0, this.room.turnDeadlineMs - Date.now())
        : null;
      const nextRoundInMs = (g.phase === 'round_over' && this.room.nextRoundDeadlineMs)
        ? Math.max(0, this.room.nextRoundDeadlineMs - Date.now())
        : null;
      const rulesIntroRemainingMs = (g.phase === 'playing' && this.room.rulesIntroUntilMs)
        ? Math.max(0, this.room.rulesIntroUntilMs - Date.now())
        : 0;

      const viewsMap = {};
      for (let idx = 0; idx < g.players.length; idx++) {
        const view = Engine.getPublicStateForPlayer(g, idx);
        view.turnRemainingMs = rulesIntroRemainingMs > 0 ? null : turnRemainingMs;
        view.turnDurationMs = 10000;
        view.nextRoundInMs = nextRoundInMs;
        view.rulesIntroRemainingMs = rulesIntroRemainingMs;
        const targetSeat = typeof g.players[idx].roomSeat === 'number' ? g.players[idx].roomSeat : idx;
        viewsMap[targetSeat] = { roomCode: this.room.code, state: view, seq: Date.now() };
      }
      // Sanitized live spectator view (no private hands revealed)
      const specView = Engine.getPublicStateForPlayer(g, 0);
      if (Array.isArray(specView.players)) {
        specView.players = specView.players.map((p) => ({ ...p, hand: [] }));
      }
      specView.isSpectatorView = true;
      specView.turnRemainingMs = rulesIntroRemainingMs > 0 ? null : turnRemainingMs;
      specView.turnDurationMs = 10000;
      specView.nextRoundInMs = nextRoundInMs;
      specView.rulesIntroRemainingMs = rulesIntroRemainingMs;
      viewsMap.spectator = { roomCode: this.room.code, state: specView, seq: Date.now() };
      await this.api.set(this.api.ref(this.db, `rooms/${this.room.code}/views`), stripUndefined(viewsMap));
      if (viewsMap[this.yourSeat]) {
        this._emitMsg({ type: 'game_state', roomCode: this.room.code, state: viewsMap[this.yourSeat].state });
      }
    }

    _hostClearTurnTimer() {
      if (this.room && this.room.turnTimer) {
        clearTimeout(this.room.turnTimer);
        this.room.turnTimer = null;
      }
      if (this.room) {
        this.room.turnDeadlineMs = null;
        this.room.turnTimerKey = null;
      }
    }

    _hostScheduleTurn() {
      const r = this.room;
      if (!r || this._closed) return;
      if (r.botTimer) { clearTimeout(r.botTimer); r.botTimer = null; }
      if (!r.game) { this._hostClearTurnTimer(); return; }

      if (r.game.phase === 'round_over') {
        this._hostClearTurnTimer();
        if (r.nextRoundTimer) return;
        r.nextRoundDeadlineMs = Date.now() + 4200;
        r.nextRoundTimer = setTimeout(async () => {
          r.nextRoundTimer = null;
          r.nextRoundDeadlineMs = null;
          if (!r.game || r.game.phase !== 'round_over' || this._closed) return;
          const nr = Engine.startNextRound(r.game);
          if (nr.ok) {
            this._hostScheduleTurn();
            await this._hostSyncMeta();
            await this._hostSyncGameViews();
          }
        }, 4200);
        return;
      }

      if (r.game.phase !== 'playing') {
        this._hostClearTurnTimer();
        if (r.nextRoundTimer) { clearTimeout(r.nextRoundTimer); r.nextRoundTimer = null; r.nextRoundDeadlineMs = null; }
        return;
      }

      // Pause bot moves and turn timer while the 10-second pre-match rules showcase is displayed
      if (r.rulesIntroUntilMs && Date.now() < r.rulesIntroUntilMs) {
        this._hostClearTurnTimer();
        return;
      }

      const curSeat = r.game.currentPlayer;
      const curPlayer = r.game.players[curSeat];
      if (!curPlayer) { this._hostClearTurnTimer(); return; }

      if (!curPlayer.isBot) {
        const key = `${r.game.turnNumber}:${curSeat}:${r.game.drawnPlayableCardId || ''}`;
        if (r.turnTimer && r.turnTimerKey === key) return;
        this._hostClearTurnTimer();
        r.turnTimerKey = key;
        r.turnDeadlineMs = Date.now() + 10000;
        r.turnTimer = setTimeout(async () => {
          r.turnTimer = null;
          r.turnDeadlineMs = null;
          r.turnTimerKey = null;
          if (!r.game || r.game.phase !== 'playing' || this._closed) return;
          const s = r.game.currentPlayer;
          if (!r.game.players[s] || r.game.players[s].isBot) return;
          Engine.autoPlayOrDraw(r.game, s);
          this._hostScheduleTurn();
          await this._hostSyncGameViews();
          if (r.game.phase === 'finished') await this._hostSyncMeta();
        }, 10000);
        return;
      }

      this._hostClearTurnTimer();
      r.botTimer = setTimeout(async () => {
        r.botTimer = null;
        if (!r.game || r.game.phase !== 'playing' || this._closed) return;
        const s = r.game.currentPlayer;
        if (!r.game.players[s] || !r.game.players[s].isBot) return;
        const move = Bot.chooseBotMove(r.game, s);
        if (move.type === 'catch') Engine.catchGogu(r.game, s, move.targetIndex);
        else if (move.type === 'play') {
          if (move.callGogu) Engine.callGogu(r.game, s);
          Engine.playCard(r.game, s, move.cardId, move.chosenColor, move.swapTarget);
        } else if (move.type === 'draw') Engine.drawCard(r.game, s);
        else if (move.type === 'pass') Engine.passAfterDraw(r.game, s);
        this._hostScheduleTurn();
        await this._hostSyncGameViews();
        if (r.game.phase === 'finished') await this._hostSyncMeta();
      }, 1150);
    }

    async _replyToClient(clientId, payload) {
      if (!clientId || !this.roomCode) return;
      await this.api.set(this.api.ref(this.db, `rooms/${this.roomCode}/replies/${clientId}`), stripUndefined(payload));
    }

    async _hostHandleRemoteAction(payload) {
      const r = this.room;
      if (!r) return;
      const clientId = payload.clientId;

      if (payload.type === 'join_room' || payload.type === 'rejoin_room') {
        const tok = typeof payload.reconnectToken === 'string' ? payload.reconnectToken.trim() : '';
        const lowerName = String(payload.name || '').trim().toLowerCase();
        let targetSeat = -1;
        // 1. Check reserved disconnected seats
        for (let i = 0; i < r.maxPlayers; i++) {
          const d = r.disconnectedSeats[i];
          if (!d || r.seats[i]) continue;
          if (tok && d.reconnectToken === tok) { targetSeat = i; break; }
          if (lowerName && String(d.originalName || d.name || '').trim().toLowerCase() === lowerName) targetSeat = i;
        }
        // 2. If not rejoining and lobby is open, pick first empty seat
        if (targetSeat === -1) {
          if (r.game && r.game.phase === 'playing') {
            await this._replyToClient(clientId, { ok: false, error: 'Match already in progress in that room.' });
            return;
          }
          targetSeat = r.seats.slice(0, r.maxPlayers).findIndex((s, idx) => s === null && !(r.slotBots && r.slotBots[idx]));
          if (targetSeat === -1) {
            targetSeat = r.seats.slice(0, r.maxPlayers).findIndex((s) => s === null);
          }
          if (targetSeat === -1) {
            await this._replyToClient(clientId, { ok: false, error: `Room is full (${r.maxPlayers}/${r.maxPlayers} players).` });
            return;
          }
        }

        const prev = r.disconnectedSeats[targetSeat];
        r.disconnectedSeats[targetSeat] = null;
        if (r.slotBots) r.slotBots[targetSeat] = false;
        const name = String(payload.name || (prev && prev.originalName) || `Player ${targetSeat + 1}`).trim().slice(0, 24) || `Player ${targetSeat + 1}`;
        const reconnectToken = (prev && prev.reconnectToken) || tok || randomToken();
        r.seats[targetSeat] = {
          seat: targetSeat,
          name,
          avatar: payload.avatar || (prev && prev.avatar) || null,
          cardEffect: String(payload.cardEffect || (prev && prev.cardEffect) || 'none').slice(0, 32),
          clientId,
          reconnectToken,
        };
        if (payload.theme) this._storeSeatTheme(targetSeat, payload.theme);
        if (payload.music) this._storeSeatMusic(targetSeat, payload.music, name);

        if (r.game && r.game.players[targetSeat]) {
          r.game.players[targetSeat].isBot = false;
          r.game.players[targetSeat].name = name;
          r.game.log.push({ type: 'join', text: `${name} rejoined Seat ${targetSeat + 1}!` });
        }

        await this.api.set(this.api.ref(this.db, `rooms/${r.code}/presence/${targetSeat}`), { clientId, online: true });
        await this._replyToClient(clientId, { ok: true, seat: targetSeat, reconnectToken });
        await this._hostSyncMeta();
        if (r.game) {
          this._hostScheduleTurn();
          await this._hostSyncGameViews();
        }
        return;
      }

      const seat = typeof payload.seat === 'number' ? payload.seat : -1;
      if (seat < 0 || !r.seats[seat] || r.seats[seat].clientId !== clientId) return;
      await this._hostProcessAction(seat, clientId, payload);
    }

    async _hostProcessAction(seat, clientId, msg) {
      const r = this.room;
      const seatObj = r.seats[seat];
      if (!seatObj) return;

      if (msg.type === 'set_profile') {
        if (typeof msg.name === 'string' && msg.name.trim()) {
          seatObj.name = msg.name.trim().slice(0, 24);
          if (r.game && r.game.players[seat]) r.game.players[seat].name = seatObj.name;
        }
        if (msg.avatar !== undefined) seatObj.avatar = msg.avatar || null;
        if (typeof msg.cardEffect === 'string') seatObj.cardEffect = msg.cardEffect.replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'none';
        await this._hostSyncMeta();
        if (r.game) await this._hostSyncGameViews();
        return;
      }

      if (msg.type === 'set_room_options') {
        if (seat !== r.hostSeat) return;
        if (msg.maxPlayers !== undefined && (!r.game || r.game.phase !== 'playing')) {
          r.maxPlayers = Engine.clampPlayerCount(msg.maxPlayers);
        }
        if (msg.fillWithBots !== undefined) {
          r.fillWithBots = Boolean(msg.fillWithBots);
          if (r.slotBots) {
            for (let i = 0; i < r.maxPlayers; i++) {
              if (!r.seats[i]) r.slotBots[i] = r.fillWithBots;
            }
          }
        }
        if (msg.isPublic !== undefined) r.isPublic = Boolean(msg.isPublic);
        if (typeof msg.lobbyName === 'string' && msg.lobbyName.trim()) {
          r.lobbyName = msg.lobbyName.trim().slice(0, 40);
        }
        if (msg.rules) r.rules = Engine.normalizeRules(msg.rules);
        await this._hostSyncMeta();
        return;
      }

      if (msg.type === 'set_slot_bot') {
        if (seat !== r.hostSeat) return;
        if (r.game && r.game.phase === 'playing') return;
        const target = Number(msg.targetSeat);
        if (!Number.isInteger(target) || target < 0 || target >= r.maxPlayers) return;
        if (r.seats[target]) return; // Occupied by a human
        if (!r.slotBots) r.slotBots = [false, false, false, false];
        r.slotBots[target] = Boolean(msg.isBot);
        if (!msg.isBot) r.fillWithBots = false;
        await this._hostSyncMeta();
        return;
      }

      if (msg.type === 'set_seat_theme' || msg.type === 'upload_theme') {
        if (r.game && (r.game.phase === 'playing' || r.game.phase === 'round_over')) {
          const errMsg = 'Themes must be selected in the waiting room before the match starts.';
          if (seat === this.yourSeat) this._emitMsg({ type: 'error', error: errMsg });
          else await this._replyToClient(clientId, { ok: false, error: errMsg });
          return;
        }
        this._storeSeatTheme(seat, msg.theme);
        await this._hostSyncMeta();
        return;
      }

      if (msg.type === 'add_playlist_song') {
        if (r.game && (r.game.phase === 'playing' || r.game.phase === 'round_over')) {
          const errMsg = 'Songs can only be added in the waiting room before the match starts.';
          if (seat === this.yourSeat) this._emitMsg({ type: 'error', error: errMsg });
          else await this._replyToClient(clientId, { ok: false, error: errMsg });
          return;
        }
        if (!Array.isArray(r.playlist)) r.playlist = [];
        if (r.playlist.length >= MAX_PLAYLIST_SONGS) {
          const errMsg = `Match playlist is full (maximum ${MAX_PLAYLIST_SONGS} songs). Remove a song first.`;
          if (seat === this.yourSeat) this._emitMsg({ type: 'error', error: errMsg });
          else await this._replyToClient(clientId, { ok: false, error: errMsg });
          return;
        }
        const song = msg.song || {};
        const kind = song.kind === 'spotify' ? 'spotify' : 'audio';
        const name = String(song.name || 'Match Track').trim().slice(0, 64) || 'Match Track';
        const songId = `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        if (kind === 'audio') {
          if (!song.dataUrl || typeof song.dataUrl !== 'string') return;
          if (!r.playlistAudio) r.playlistAudio = {};
          r.playlistAudio[songId] = song.dataUrl;
          await this.api.set(this.api.ref(this.db, `rooms/${r.code}/playlistAudio/${songId}`), {
            songId,
            dataUrl: song.dataUrl,
          });
        }
        r.playlist.push({
          id: songId,
          name,
          kind,
          addedBy: seatObj.name,
          addedBySeat: seat,
          sizeBytes: kind === 'audio' ? String(song.dataUrl).length : 0,
          spotifyUri: kind === 'spotify' ? String(song.spotifyUri || '') : '',
          embedUrl: kind === 'spotify' ? String(song.embedUrl || '') : '',
        });
        await this._hostSyncMeta();
        return;
      }

      if (msg.type === 'remove_playlist_song') {
        if (r.game && (r.game.phase === 'playing' || r.game.phase === 'round_over')) return;
        const songId = String(msg.songId || '');
        if (!songId || !Array.isArray(r.playlist)) return;
        const idx = r.playlist.findIndex((s) => s.id === songId);
        if (idx === -1) return;
        const targetSong = r.playlist[idx];
        if (seat !== r.hostSeat && targetSong.addedBySeat !== seat) {
          const errMsg = 'Only the host or the player who added this song can remove it.';
          if (seat === this.yourSeat) this._emitMsg({ type: 'error', error: errMsg });
          else await this._replyToClient(clientId, { ok: false, error: errMsg });
          return;
        }
        r.playlist.splice(idx, 1);
        if (r.playlistAudio) delete r.playlistAudio[songId];
        try { await this.api.remove(this.api.ref(this.db, `rooms/${r.code}/playlistAudio/${songId}`)); } catch (_) {}
        await this._hostSyncMeta();
        return;
      }

      if (msg.type === 'request_seat_theme') {
        const target = Number(msg.seat);
        const entry = r.seatThemes[target];
        if (entry && seat === this.yourSeat) {
          this._emitMsg({ type: 'seat_theme_data', seat: target, hash: entry.hash, theme: entry.theme });
        }
        return;
      }

      if (msg.type === 'share_music') {
        this._storeSeatMusic(seat, msg.music, seatObj.name);
        await this._hostSyncMeta();
        return;
      }

      if (msg.type === 'chat_send' || msg.type === 'chat_message') {
        const text = String(msg.text || '').trim().slice(0, 240);
        if (!text) return;
        const nowIso = new Date().toISOString();
        const entry = {
          id: `c-${++r.chatSeq}-${Date.now()}`,
          seat,
          name: seatObj.name,
          avatar: seatObj.avatar || null,
          text,
          ts: nowIso,
          timestamp: nowIso,
        };
        r.chatHistory.push(entry);
        if (r.chatHistory.length > 60) r.chatHistory.shift();
        await this.api.push(this.api.ref(this.db, `rooms/${r.code}/chat`), stripUndefined(entry));
        this._emitMsg({ type: 'chat_message', message: entry });
        return;
      }

      if (msg.type === 'vote_play_again') {
        if (!r.game || r.game.phase !== 'finished') return;
        if (msg.ready === false) r.playAgainVotes.delete(seat);
        else r.playAgainVotes.add(seat);
        const humanSeats = r.seats.filter(Boolean).map((s) => s.seat);
        const allReady = humanSeats.length > 0 && humanSeats.every((s) => r.playAgainVotes.has(s));
        if (allReady) {
          await this._hostStartMatch(true);
        } else {
          await this._hostSyncMeta();
        }
        return;
      }

      if (msg.type === 'next_round') {
        if (r.game && r.game.phase === 'round_over' && seat === r.hostSeat) {
          if (r.nextRoundTimer) { clearTimeout(r.nextRoundTimer); r.nextRoundTimer = null; r.nextRoundDeadlineMs = null; }
          const nr = Engine.startNextRound(r.game);
          if (nr.ok) {
            this._hostScheduleTurn();
            await this._hostSyncMeta();
            await this._hostSyncGameViews();
          }
        }
        return;
      }

      if (msg.type === 'set_spectate') {
        const gIdx = r.game ? r.game.players.findIndex((p, i) => (typeof p.roomSeat === 'number' ? p.roomSeat : i) === seat) : -1;
        if (r.game && gIdx >= 0 && r.game.players[gIdx]) {
          const wantSpec = Boolean(msg.spectating);
          r.game.players[gIdx].isBot = wantSpec;
          r.game.players[gIdx].name = wantSpec ? `${seatObj.name} (Spectating)` : seatObj.name;
          r.game.log.push({
            type: wantSpec ? 'leave' : 'join',
            text: wantSpec
              ? `${seatObj.name} switched to Spectate Mode (AI covering Seat ${seat + 1}).`
              : `${seatObj.name} resumed playing Seat ${seat + 1}!`,
          });
          this._hostScheduleTurn();
          await this._hostSyncMeta();
          await this._hostSyncGameViews();
        }
        return;
      }

      if (msg.type === 'start_game' || msg.type === 'rematch') {
        if (seat !== r.hostSeat) return;
        if (msg.type === 'rematch' && r.game && r.game.phase !== 'finished') {
          this._emitMsg({ type: 'error', error: 'Cannot restart until the match has a final survivor!' });
          return;
        }
        await this._hostStartMatch(msg.type === 'rematch');
        return;
      }

      if (!r.game) return;
      if (r.rulesIntroUntilMs && Date.now() < r.rulesIntroUntilMs) return;
      const gSeat = r.game.players.findIndex((p, i) => (typeof p.roomSeat === 'number' ? p.roomSeat : i) === seat);
      if (gSeat < 0) return;
      let res = { ok: false, error: 'Unknown action.' };
      if (msg.type === 'play_card') res = Engine.playCard(r.game, gSeat, msg.cardId, msg.chosenColor, msg.swapTarget);
      else if (msg.type === 'draw_card') res = Engine.drawCard(r.game, gSeat);
      else if (msg.type === 'pass_draw') res = Engine.passAfterDraw(r.game, gSeat);
      else if (msg.type === 'call_gogu') res = Engine.callGogu(r.game, gSeat);
      else if (msg.type === 'catch_gogu') res = Engine.catchGogu(r.game, gSeat, msg.targetIndex);
      else return;

      if (!res.ok) {
        if (seat === this.yourSeat) this._emitMsg({ type: 'error', error: res.error });
        else await this._replyToClient(clientId, { ok: false, error: res.error });
        return;
      }

      this._hostScheduleTurn();
      await this._hostSyncGameViews();
      if (r.game.phase === 'finished') await this._hostSyncMeta();
    }

    async _hostStartMatch(keepScores) {
      const r = this.room;
      const activeSeats = r.seats.slice(0, r.maxPlayers);
      const prevScores = keepScores && r.game ? r.game.players.map((p) => p.score) : [0, 0, 0, 0];
      const players = [];
      for (let idx = 0; idx < r.maxPlayers; idx++) {
        const s = activeSeats[idx];
        const useBot = !s && Boolean((r.slotBots && r.slotBots[idx]) || r.fillWithBots);
        if (s) {
          players.push({
            id: s.clientId,
            name: s.name,
            isBot: false,
            roomSeat: idx,
            score: prevScores[players.length] || 0,
          });
        } else if (useBot) {
          players.push({
            id: `bot-${idx}`,
            name: C.DEFAULT_BOT_NAMES[idx - 1] || `Bot ${idx}`,
            isBot: true,
            roomSeat: idx,
            score: prevScores[players.length] || 0,
          });
        }
      }
      if (players.length < C.MIN_PLAYERS) {
        this._emitMsg({ type: 'error', error: `Need at least ${C.MIN_PLAYERS} players to start! Wait for someone to join or replace an open slot with a Bot.` });
        return;
      }
      r.playAgainVotes.clear();
      r.game = Engine.createGame({ players, playerCount: players.length, rules: r.rules });
      r.turnTimerKey = null;
      if (r.nextRoundTimer) { clearTimeout(r.nextRoundTimer); r.nextRoundTimer = null; r.nextRoundDeadlineMs = null; }
      if (r.rulesIntroTimer) { clearTimeout(r.rulesIntroTimer); r.rulesIntroTimer = null; }
      r.rulesIntroUntilMs = Date.now() + 10000;
      await this._hostSyncMeta();
      await this._hostSyncGameViews();
      r.rulesIntroTimer = setTimeout(async () => {
        r.rulesIntroTimer = null;
        r.rulesIntroUntilMs = null;
        if (!r.game || r.game.phase !== 'playing' || this._closed) return;
        this._hostScheduleTurn();
        await this._hostSyncGameViews();
      }, 10000);
    }

    // ========================
    // GUEST MODE
    // ========================
    async _guestJoinOrRejoin(msg) {
      const code = String(msg.roomCode || '').trim().toUpperCase();
      if (!code) {
        this._emitMsg({ type: 'error', error: 'Enter a 6-character Lobby Code.' });
        return;
      }
      const metaSnap = await this.api.get(this.api.ref(this.db, `rooms/${code}/meta`));
      if (!metaSnap.exists()) {
        this._emitMsg({ type: 'error', error: `Firebase room "${code}" not found.` });
        return;
      }

      this.isHost = false;
      this.roomCode = code;
      const replyRef = this.api.ref(this.db, `rooms/${code}/replies/${this.clientId}`);

      const replyPromise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Host did not respond (is host still connected?).')), 8000);
        const unsub = this.api.onValue(replyRef, (snap) => {
          const val = snap.val();
          if (val) {
            clearTimeout(timer);
            unsub();
            this.api.remove(replyRef).catch(() => {});
            resolve(val);
          }
        });
      });

      await this.api.push(this.api.ref(this.db, `rooms/${code}/actions`), stripUndefined({
        ...msg,
        roomCode: code,
        clientId: this.clientId,
        reconnectToken: msg.reconnectToken || this.reconnectToken,
        ts: Date.now(),
      }));

      const reply = await replyPromise;
      if (!reply || !reply.ok) {
        this._emitMsg({ type: 'error', error: (reply && reply.error) || 'Could not join room.' });
        return;
      }

      this.yourSeat = reply.seat;
      this.reconnectToken = reply.reconnectToken || this.reconnectToken;

      const myPresRef = this.api.ref(this.db, `rooms/${code}/presence/${this.yourSeat}`);
      await this.api.set(myPresRef, { clientId: this.clientId, online: true });
      try { this.api.onDisconnect(myPresRef).remove(); } catch (_) {}

      // Subscribe to meta
      const unsubMeta = this.api.onValue(this.api.ref(this.db, `rooms/${code}/meta`), (snap) => {
        const m = snap.val();
        if (!m || this._closed) return;
        const json = JSON.stringify(m);
        if (json === this._lastMetaJson) return;
        this._lastMetaJson = json;
        this._emitMsg({ ...m, yourSeat: this.yourSeat, yourReconnectToken: this.reconnectToken });
      });
      this._unsubs.push(unsubMeta);

      // Subscribe to private per-seat game state view
      const unsubView = this.api.onValue(this.api.ref(this.db, `rooms/${code}/views/${this.yourSeat}`), (snap) => {
        const v = snap.val();
        if (!v || !v.state || this._closed) return;
        const json = JSON.stringify(v);
        if (json === this._lastViewJson) return;
        this._lastViewJson = json;
        this._emitMsg({ type: 'game_state', roomCode: code, state: v.state });
      });
      this._unsubs.push(unsubView);

      // Subscribe to live chat
      const unsubChat = this.api.onChildAdded(this.api.ref(this.db, `rooms/${code}/chat`), (snap) => {
        const entry = snap.val();
        if (!entry || !entry.id || this._seenChatIds.has(entry.id) || this._closed) return;
        this._seenChatIds.add(entry.id);
        this._emitMsg({ type: 'chat_message', message: entry });
      });
      this._unsubs.push(unsubChat);

      // Subscribe to peer custom themes
      const unsubThemes = this.api.onValue(this.api.ref(this.db, `rooms/${code}/themes`), (snap) => {
        const all = snap.val() || {};
        for (const [seatStr, data] of Object.entries(all)) {
          const s = Number(seatStr);
          if (s === this.yourSeat || !data || !data.theme) continue;
          this._emitMsg({ type: 'seat_theme_data', seat: s, hash: data.hash, theme: data.theme });
        }
      });
      this._unsubs.push(unsubThemes);
    }

    // ========================
    // LIVE SPECTATOR MODE (Watch any online match without taking a seat)
    // ========================
    async _guestSpectateRoom(msg) {
      const code = String(msg.roomCode || '').trim().toUpperCase();
      if (!code) {
        this._emitMsg({ type: 'error', error: 'Enter a 6-character Lobby Code to spectate.' });
        return;
      }
      const metaSnap = await this.api.get(this.api.ref(this.db, `rooms/${code}/meta`));
      if (!metaSnap.exists()) {
        this._emitMsg({ type: 'error', error: `Online room "${code}" not found.` });
        return;
      }
      this.isHost = false;
      this.roomCode = code;
      this.yourSeat = null;

      const unsubMeta = this.api.onValue(this.api.ref(this.db, `rooms/${code}/meta`), (snap) => {
        const m = snap.val();
        if (!m || this._closed) return;
        const json = JSON.stringify(m);
        if (json === this._lastMetaJson) return;
        this._lastMetaJson = json;
        this._emitMsg({ ...m, yourSeat: null, spectatorOnly: true });
      });
      this._unsubs.push(unsubMeta);

      const unsubSpecView = this.api.onValue(this.api.ref(this.db, `rooms/${code}/views/spectator`), (snap) => {
        const v = snap.val();
        if (!v || !v.state || this._closed) return;
        const json = JSON.stringify(v);
        if (json === this._lastViewJson) return;
        this._lastViewJson = json;
        this._emitMsg({ type: 'game_state', roomCode: code, spectatorOnly: true, state: { ...v.state, isSpectatorView: true } });
      });
      this._unsubs.push(unsubSpecView);

      const unsubChat = this.api.onChildAdded(this.api.ref(this.db, `rooms/${code}/chat`), (snap) => {
        const entry = snap.val();
        if (!entry || !entry.id || this._seenChatIds.has(entry.id) || this._closed) return;
        this._seenChatIds.add(entry.id);
        this._emitMsg({ type: 'chat_message', message: entry });
      });
      this._unsubs.push(unsubChat);

      const unsubThemes = this.api.onValue(this.api.ref(this.db, `rooms/${code}/themes`), (snap) => {
        const all = snap.val() || {};
        for (const [seatStr, data] of Object.entries(all)) {
          const s = Number(seatStr);
          if (!data || !data.theme) continue;
          this._emitMsg({ type: 'seat_theme_data', seat: s, hash: data.hash, theme: data.theme });
        }
      });
      this._unsubs.push(unsubThemes);
    }
  }

  async function recordCloudLeaderboardMatch(record) {
    const fb = root.GoguFirebase;
    if (!fb || !fb.dbReady || !fb.db || !fb.dbApi || !record) return;
    try {
      for (const p of record.players || []) {
        if (p.isBot) continue;
        const key = String(p.name || 'player').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32) || 'player';
        const pRef = fb.dbApi.ref(fb.db, `leaderboard/${key}`);
        const snap = await fb.dbApi.get(pRef);
        const cur = snap.val() || { name: p.name, wins: 0, matches: 0, totalPoints: 0, bestStreak: 0, currentStreak: 0 };
        const nextMatches = (cur.matches || 0) + 1;
        const nextWins = (cur.wins || 0) + (p.won ? 1 : 0);
        const nextStreak = p.won ? (cur.currentStreak || 0) + 1 : 0;
        const nextBest = Math.max(cur.bestStreak || 0, nextStreak);
        const nextPts = (cur.totalPoints || 0) + (p.won ? (Number(record.pointsEarned) || 0) : 0);
        await fb.dbApi.set(pRef, {
          name: p.name,
          wins: nextWins,
          matches: nextMatches,
          totalPoints: nextPts,
          currentStreak: nextStreak,
          bestStreak: nextBest,
          updatedAt: Date.now(),
        });
      }
    } catch (_) {}
  }

  function normalizePublicLobbiesMap(rawMap) {
    const now = Date.now();
    const out = [];
    for (const [code, item] of Object.entries(rawMap || {})) {
      if (!item || typeof item !== 'object') continue;
      const st = item.status || 'lobby';
      if (st !== 'lobby' && st !== 'playing' && st !== 'round_over') continue;
      const updatedAt = Number(item.updatedAt) || 0;
      // Filter out stale entries whose host disconnected > 5 minutes ago without cleanup
      if (updatedAt && (now - updatedAt) > 5 * 60 * 1000) continue;
      const maxPlayers = Number(item.maxPlayers) || 4;
      const humanCount = Number(item.humanCount) || 1;
      if (st === 'lobby' && humanCount >= maxPlayers) continue;
      out.push({
        roomCode: item.roomCode || code,
        isPublic: true,
        lobbyName: item.lobbyName || `${item.hostName || 'Host'}'s Open Table`,
        hostName: item.hostName || 'Host',
        hostAvatar: item.hostAvatar || null,
        humanCount,
        maxPlayers,
        fillWithBots: item.fillWithBots !== false,
        startingHp: Number(item.startingHp) || (item.rules && item.rules.startingHp) || 100,
        roundDamage: Number(item.roundDamage) || (item.rules && item.rules.roundDamage) || 25,
        startingHandSize: Number(item.startingHandSize) || (item.rules && item.rules.startingHandSize) || 7,
        rules: item.rules || null,
        status: st,
        updatedAt,
        source: 'cloud',
      });
    }
    out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return out;
  }

  async function listPublicLobbies() {
    const fb = root.GoguFirebase;
    if (!fb || typeof fb.ensureReady !== 'function') return [];
    await fb.ensureReady();
    if (!fb.dbReady || !fb.db || !fb.dbApi) return [];
    try {
      const snap = await fb.dbApi.get(fb.dbApi.ref(fb.db, 'public_lobbies'));
      return normalizePublicLobbiesMap(snap.val() || {});
    } catch (_) {
      return [];
    }
  }

  function watchPublicLobbies(callback) {
    let unsub = null;
    let cancelled = false;
    (async () => {
      const fb = root.GoguFirebase;
      if (!fb || typeof fb.ensureReady !== 'function') {
        if (!cancelled) callback([]);
        return;
      }
      await fb.ensureReady();
      if (cancelled || !fb.dbReady || !fb.db || !fb.dbApi) {
        if (!cancelled) callback([]);
        return;
      }
      const pubRef = fb.dbApi.ref(fb.db, 'public_lobbies');
      unsub = fb.dbApi.onValue(pubRef, (snap) => {
        if (cancelled) return;
        callback(normalizePublicLobbiesMap(snap.val() || {}));
      }, () => {
        if (!cancelled) callback([]);
      });
    })();
    return () => {
      cancelled = true;
      if (typeof unsub === 'function') {
        try { unsub(); } catch (_) {}
      }
    };
  }

  const GLOBAL_CHANNEL_CAPACITY = 30;
  const GLOBAL_PRESENCE_STALE_MS = 2 * 60 * 1000;

  /**
   * Auto-scaling Global Chat Channel Manager (max 30 active players per channel).
   * Automatically creates new channels (#1, #2, #3...) on demand whenever existing channels hit 30 users.
   */
  class GlobalChatManager {
    constructor(options = {}) {
      this.onMessages = options.onMessages || (() => {});
      this.onChannelInfo = options.onChannelInfo || (() => {});
      this.onError = options.onError || (() => {});
      this.clientId = `gc-${randomToken()}`;
      this.connected = false;
      this.channelId = null;
      this.channelNumber = null;
      this.channelsList = [];
      this.messages = [];
      this._seenIds = new Set();
      this._unsubs = [];
      this._heartbeat = null;
      this._presRef = null;
      this._db = null;
      this._api = null;
      this._playerName = 'Player';
      this._playerAvatar = null;
    }

    _countActivePresence(presMap) {
      if (!presMap || typeof presMap !== 'object') return 0;
      const now = Date.now();
      let count = 0;
      for (const entry of Object.values(presMap)) {
        if (!entry || typeof entry !== 'object') continue;
        const ts = Number(entry.ts) || 0;
        if (!ts || (now - ts) <= GLOBAL_PRESENCE_STALE_MS) count += 1;
      }
      return count;
    }

    _parseChannelsSnapshot(raw) {
      const list = [];
      for (const [id, data] of Object.entries(raw || {})) {
        const m = /^ch-(\d+)$/.exec(id);
        if (!m) continue;
        const num = Number(m[1]);
        const count = this._countActivePresence(data && data.presence);
        list.push({
          id,
          number: num,
          label: `Global #${num}`,
          count,
          maxUsers: GLOBAL_CHANNEL_CAPACITY,
        });
      }
      list.sort((a, b) => a.number - b.number);
      return list;
    }

    async _ensureDb() {
      const fb = root.GoguFirebase;
      if (!fb || typeof fb.ensureReady !== 'function') throw new Error('Firebase not loaded.');
      await fb.ensureReady();
      if (!fb.dbReady || !fb.db || !fb.dbApi) throw new Error('Global Chat server offline (check internet).');
      this._db = fb.db;
      this._api = fb.dbApi;
    }

    _detachListeners() {
      for (const u of this._unsubs) {
        try { if (typeof u === 'function') u(); } catch (_) {}
      }
      this._unsubs = [];
      if (this._heartbeat) {
        clearInterval(this._heartbeat);
        this._heartbeat = null;
      }
    }

    async leave() {
      this._detachListeners();
      if (this._presRef && this._api) {
        try { await this._api.remove(this._presRef); } catch (_) {}
      }
      this._presRef = null;
      this.connected = false;
      this.channelId = null;
      this.channelNumber = null;
    }

    async connect({ name, avatar, preferredChannelId } = {}) {
      this._playerName = String(name || 'Player').trim().slice(0, 24) || 'Player';
      this._playerAvatar = (typeof avatar === 'string' && avatar.length <= 28000) ? avatar : null;
      try {
        await this._ensureDb();
      } catch (err) {
        this.onError(err.message || 'Could not connect to Global Chat.');
        return { ok: false, error: err.message };
      }

      if (this.connected && (!preferredChannelId || preferredChannelId === this.channelId)) {
        return { ok: true, channelId: this.channelId, channelNumber: this.channelNumber };
      }

      // Leave previous channel presence before moving
      await this.leave();

      const snap = await this._api.get(this._api.ref(this._db, 'global_chat/channels'));
      const existing = this._parseChannelsSnapshot(snap.val() || {});

      let chosen = null;
      if (preferredChannelId) {
        const pref = existing.find((c) => c.id === preferredChannelId);
        if (pref && pref.count < GLOBAL_CHANNEL_CAPACITY) {
          chosen = pref;
        } else if (pref && pref.count >= GLOBAL_CHANNEL_CAPACITY) {
          this.onError(`${pref.label} is full (${GLOBAL_CHANNEL_CAPACITY}/${GLOBAL_CHANNEL_CAPACITY}) — moving you to an open channel.`);
        }
      }

      if (!chosen) {
        chosen = existing.find((c) => c.count < GLOBAL_CHANNEL_CAPACITY) || null;
      }

      // Dynamically create a brand new channel if none exist or every existing channel has 30 users!
      if (!chosen) {
        const nextNum = existing.length > 0 ? (existing[existing.length - 1].number + 1) : 1;
        const newId = `ch-${nextNum}`;
        chosen = {
          id: newId,
          number: nextNum,
          label: `Global #${nextNum}`,
          count: 0,
          maxUsers: GLOBAL_CHANNEL_CAPACITY,
        };
        await this._api.set(this._api.ref(this._db, `global_chat/channels/${newId}/meta`), {
          id: newId,
          number: nextNum,
          label: chosen.label,
          maxUsers: GLOBAL_CHANNEL_CAPACITY,
          createdAt: Date.now(),
        });
      }

      this.channelId = chosen.id;
      this.channelNumber = chosen.number;
      this.connected = true;
      this.messages = [];
      this._seenIds.clear();

      // Register live presence in chosen channel (auto-removed on disconnect)
      const presRef = this._api.ref(this._db, `global_chat/channels/${chosen.id}/presence/${this.clientId}`);
      this._presRef = presRef;
      await this._api.set(presRef, {
        clientId: this.clientId,
        name: this._playerName,
        ts: Date.now(),
      });
      try { this._api.onDisconnect(presRef).remove(); } catch (_) {}

      this._heartbeat = setInterval(() => {
        if (this.connected && this._presRef && this._api) {
          this._api.set(this._presRef, {
            clientId: this.clientId,
            name: this._playerName,
            ts: Date.now(),
          }).catch(() => {});
        }
      }, 45000);

      // Watch channel directory counts (lightweight updates for channel switcher)
      const unsubDir = this._api.onValue(this._api.ref(this._db, 'global_chat/channels'), (dirSnap) => {
        if (!this.connected) return;
        this.channelsList = this._parseChannelsSnapshot(dirSnap.val() || {});
        const cur = this.channelsList.find((c) => c.id === this.channelId) || {
          id: this.channelId,
          number: this.channelNumber,
          label: `Global #${this.channelNumber}`,
          count: 1,
          maxUsers: GLOBAL_CHANNEL_CAPACITY,
        };
        this.onChannelInfo({
          channelId: cur.id,
          channelNumber: cur.number,
          label: cur.label,
          count: cur.count,
          maxUsers: GLOBAL_CHANNEL_CAPACITY,
          channels: this.channelsList,
        });
      });
      this._unsubs.push(unsubDir);

      // Subscribe ONLY to messages in this assigned channel
      const msgRef = this._api.ref(this._db, `global_chat/channels/${chosen.id}/messages`);
      const unsubMsgs = this._api.onChildAdded(msgRef, (mSnap) => {
        if (!this.connected) return;
        const entry = mSnap.val();
        if (!entry || !entry.id || this._seenIds.has(entry.id)) return;
        this._seenIds.add(entry.id);
        this.messages.push(entry);
        if (this.messages.length > 60) this.messages.shift();
        this.onMessages(this.messages.slice(), entry);
      });
      this._unsubs.push(unsubMsgs);

      this.onMessages([], null);
      return { ok: true, channelId: chosen.id, channelNumber: chosen.number };
    }

    async sendMessage(rawText, { name, avatar } = {}) {
      const text = String(rawText || '').trim().slice(0, 220);
      if (!text) return { ok: false };
      if (!this.connected || !this.channelId || !this._db || !this._api) {
        return { ok: false, error: 'Not connected to Global Chat.' };
      }
      const senderName = String(name || this._playerName || 'Player').trim().slice(0, 24) || 'Player';
      const senderAvatar = (typeof avatar === 'string' && avatar.length <= 28000) ? avatar : this._playerAvatar;
      const nowIso = new Date().toISOString();
      const entry = {
        id: `gm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        clientId: this.clientId,
        channelId: this.channelId,
        name: senderName,
        avatar: senderAvatar || null,
        text,
        timestamp: nowIso,
      };
      await this._api.push(this._api.ref(this._db, `global_chat/channels/${this.channelId}/messages`), stripUndefined(entry));
      return { ok: true };
    }
  }

  function createSocket(url) {
    if (isFirebaseUrl(url)) {
      return new FirebaseLobbySocket(url);
    }
    return new WebSocket(url);
  }

  root.GoguFirebaseLobby = {
    CLOUD_URL,
    GLOBAL_CHANNEL_CAPACITY,
    isFirebaseUrl,
    FirebaseLobbySocket,
    GlobalChatManager,
    createSocket,
    recordCloudLeaderboardMatch,
    listPublicLobbies,
    watchPublicLobbies,
  };
})(typeof window !== 'undefined' ? window : globalThis);
