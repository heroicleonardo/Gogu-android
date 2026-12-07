const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const os = require('os');
const https = require('https');
const C = require('../www/engine/constants');
const Engine = require('../www/engine/gameEngine');
const Bot = require('../www/engine/botAi');
const Themes = require('../www/engine/themeStore');
const { isSafeAvatarDataUrl, isSafeAudioDataUrl, hashBufferOrString } = require('./userPrefsStore');

function hashTheme(theme) {
  return crypto.createHash('sha256').update(JSON.stringify(theme)).digest('hex').slice(0, 16);
}

function generateRoomCode(existing) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!existing.has(code)) return code;
  }
  return `G${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5)}`;
}

function getLocalLanAddresses() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const [ifaceName, list] of Object.entries(nets)) {
    if (!list) continue;
    const lower = String(ifaceName || '').toLowerCase();
    const isVirtual = /vethernet|wsl|docker|virtualbox|vmware|hyper-v|loopback|tailscale|zerotier|hamachi|bluetooth/i.test(lower);
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) {
        let score = 50;
        if (net.address.startsWith('192.168.')) score = 10;
        else if (net.address.startsWith('10.')) score = 20;
        else if (/^172\.(1[6-9]|2\d|3[01])\./.test(net.address)) score = 35;
        else if (net.address.startsWith('169.254.')) score = 95;
        if (isVirtual) score += 40;
        candidates.push({ address: net.address, score });
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const nonLinkLocal = candidates.filter((c) => !c.address.startsWith('169.254.'));
  const picked = nonLinkLocal.length ? nonLinkLocal : candidates;
  return Array.from(new Set(picked.map((c) => c.address)));
}

let _cachedPublicIp = { ip: null, checkedAt: 0 };

function fetchPublicIp(timeoutMs = 2400, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && _cachedPublicIp.checkedAt && (now - _cachedPublicIp.checkedAt) < 5 * 60 * 1000) {
    return Promise.resolve(_cachedPublicIp.ip);
  }
  const endpoints = [
    'https://api4.ipify.org?format=json',
    'https://api.ipify.org?format=json',
  ];
  const tryEndpoint = (idx) => new Promise((resolve) => {
    if (idx >= endpoints.length) {
      _cachedPublicIp = { ip: null, checkedAt: Date.now() };
      return resolve(null);
    }
    let settled = false;
    const finish = (ip) => {
      if (settled) return;
      settled = true;
      if (ip && /^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
        _cachedPublicIp = { ip, checkedAt: Date.now() };
        resolve(ip);
      } else {
        tryEndpoint(idx + 1).then(resolve);
      }
    };
    try {
      const req = https.get(endpoints[idx], { timeout: timeoutMs }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += String(chunk); });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            finish(parsed && parsed.ip ? String(parsed.ip).trim() : null);
          } catch (_) {
            finish(body.trim());
          }
        });
      });
      req.on('timeout', () => { req.destroy(); finish(null); });
      req.on('error', () => finish(null));
    } catch (_) {
      finish(null);
    }
  });
  return tryEndpoint(0);
}

class GoguLobbyServer {
  constructor(options = {}) {
    this.botDelayMs = typeof options.botDelayMs === 'number' ? options.botDelayMs : 850;
    this.turnTimeoutMs = typeof options.turnTimeoutMs === 'number' ? options.turnTimeoutMs : 10000;
    this.nextRoundDelayMs = typeof options.nextRoundDelayMs === 'number' ? options.nextRoundDelayMs : 3500;
    this.emptyGraceMs = typeof options.emptyGraceMs === 'number' ? options.emptyGraceMs : 5 * 60 * 1000;
    this.rooms = new Map();
    this.wss = null;
    this.port = null;
  }

  attachToHttpServer(httpServer) {
    this.wss = new WebSocketServer({ server: httpServer, maxPayload: 16 * 1024 * 1024 });
    this.setupListeners();
    return this.wss;
  }

  listen(port = 4781, host = '0.0.0.0') {
    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({ port, host, maxPayload: 16 * 1024 * 1024 });
      wss.once('listening', () => {
        this.wss = wss;
        this.port = wss.address().port;
        this.setupListeners();
        resolve({ port: this.port, lanIps: getLocalLanAddresses() });
      });
      wss.once('error', reject);
    });
  }

  close() {
    for (const room of this.rooms.values()) {
      if (room.botTimer) clearTimeout(room.botTimer);
      if (room.turnTimer) clearTimeout(room.turnTimer);
      if (room.nextRoundTimer) clearTimeout(room.nextRoundTimer);
      if (room.emptyCleanupTimer) clearTimeout(room.emptyCleanupTimer);
    }
    this.rooms.clear();
    return new Promise((resolve) => {
      if (!this.wss) return resolve();
      this.wss.close(() => {
        this.wss = null;
        resolve();
      });
    });
  }

  setupListeners() {
    this.wss.on('connection', (ws) => {
      ws._gogu = { roomCode: null, seat: null, playerId: `p-${Date.now()}-${Math.floor(Math.random() * 10000)}` };

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(String(raw));
        } catch (_) {
          this.send(ws, { type: 'error', error: 'Invalid JSON message.' });
          return;
        }
        this.handleMessage(ws, msg);
      });

      ws.on('close', () => {
        this.handleDisconnect(ws);
      });
    });
  }

  send(ws, payload) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  storeSeatTheme(room, seat, rawTheme) {
    if (!rawTheme) {
      room.seatThemes[seat] = null;
      return { ok: true };
    }
    const check = Themes.validateThemePack(rawTheme);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    const serialized = JSON.stringify(check.theme);
    const hash = hashTheme(check.theme);
    room.seatThemes[seat] = {
      seat,
      hash,
      name: check.theme.name,
      author: check.theme.author,
      imageCount: Themes.countCustomImages(check.theme),
      sizeBytes: Buffer.byteLength(serialized, 'utf8'),
      theme: check.theme,
    };
    return { ok: true, entry: room.seatThemes[seat] };
  }

  storeSeatMusic(room, seat, rawMusic, ownerName) {
    if (!rawMusic) {
      room.seatMusic[seat] = null;
      if (room.activeMusicSeat === seat) {
        const nextSeat = room.seatMusic.findIndex((m) => m !== null);
        room.activeMusicSeat = nextSeat >= 0 ? nextSeat : null;
      }
      return { ok: true };
    }
    if (!isSafeAudioDataUrl(rawMusic.dataUrl)) {
      return { ok: false, error: 'Unsupported or oversized music track (max ~8 MB MP3/WAV/OGG/M4A/WebM).' };
    }
    const hash = hashBufferOrString(rawMusic.dataUrl);
    const name = String(rawMusic.name || 'Shared Track').trim().slice(0, 48) || 'Shared Track';
    const sizeBytes = Buffer.byteLength(rawMusic.dataUrl, 'utf8');
    room.seatMusic[seat] = {
      seat,
      hash,
      name,
      ownerName: ownerName || `Player ${seat + 1}`,
      sizeBytes,
      dataUrl: rawMusic.dataUrl,
    };
    room.activeMusicSeat = seat;
    return { ok: true, entry: room.seatMusic[seat] };
  }

  buildSeatThemeIndex(room) {
    return room.seatThemes.map((entry, idx) => {
      if (!entry) return null;
      return {
        seat: idx,
        hash: entry.hash,
        name: entry.name,
        author: entry.author,
        imageCount: entry.imageCount,
        sizeBytes: entry.sizeBytes,
      };
    });
  }

  buildSeatMusicIndex(room) {
    return room.seatMusic.map((entry, idx) => {
      if (!entry) return null;
      return {
        seat: idx,
        hash: entry.hash,
        name: entry.name,
        ownerName: entry.ownerName,
        sizeBytes: entry.sizeBytes,
      };
    });
  }

  broadcastRoomMeta(room) {
    const humanCount = room.seats.filter(Boolean).length;
    const meta = {
      type: 'room_update',
      roomCode: room.code,
      isPublic: Boolean(room.isPublic),
      lobbyName: room.lobbyName || '',
      hostSeat: room.hostSeat,
      maxPlayers: room.maxPlayers,
      fillWithBots: room.fillWithBots,
      rules: room.rules,
      status: room.game ? room.game.phase : 'lobby',
      sharedTheme: room.sharedTheme,
      seatThemeIndex: this.buildSeatThemeIndex(room),
      seatMusicIndex: this.buildSeatMusicIndex(room),
      activeMusicSeat: room.activeMusicSeat,
      playAgainVotes: Array.from(room.playAgainVotes),
      humanCount,
      chatHistory: room.chatHistory.slice(-40),
      seats: room.seats.slice(0, room.maxPlayers).map((s, idx) => ({
        seat: idx,
        occupied: Boolean(s),
        name: s ? s.name : (C.DEFAULT_BOT_NAMES[idx - 1] || `Bot ${idx}`),
        avatar: s ? s.avatar : null,
        cardEffect: s ? (s.cardEffect || 'none') : 'none',
        isBot: !s,
        isHost: idx === room.hostSeat,
        themeMeta: room.seatThemes[idx]
          ? {
              hash: room.seatThemes[idx].hash,
              name: room.seatThemes[idx].name,
              imageCount: room.seatThemes[idx].imageCount,
              sizeBytes: room.seatThemes[idx].sizeBytes,
            }
          : null,
        musicMeta: room.seatMusic[idx]
          ? {
              hash: room.seatMusic[idx].hash,
              name: room.seatMusic[idx].name,
              sizeBytes: room.seatMusic[idx].sizeBytes,
            }
          : null,
      })),
    };
    for (const s of room.seats) {
      if (s && s.ws) {
        this.send(s.ws, { ...meta, yourSeat: s.seat, yourReconnectToken: s.reconnectToken || null });
      }
    }
  }

  makeReconnectToken(preferred) {
    const clean = typeof preferred === 'string' ? preferred.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) : '';
    return clean.length >= 8 ? clean : crypto.randomBytes(12).toString('hex');
  }

  findRejoinableSeat(room, reconnectToken, playerName) {
    const tok = typeof reconnectToken === 'string' ? reconnectToken.trim() : '';
    const lowerName = String(playerName || '').trim().toLowerCase();
    if (tok) {
      for (let i = 0; i < room.maxPlayers; i++) {
        const d = room.disconnectedSeats && room.disconnectedSeats[i];
        if (d && d.reconnectToken === tok && !room.seats[i]) return i;
      }
    }
    if (lowerName) {
      for (let i = 0; i < room.maxPlayers; i++) {
        const d = room.disconnectedSeats && room.disconnectedSeats[i];
        if (d && String(d.originalName || d.name || '').trim().toLowerCase() === lowerName && !room.seats[i]) return i;
      }
    }
    return -1;
  }

  listRejoinableRooms({ tokens = [], playerName = '' } = {}) {
    const tokenSet = new Set(Array.isArray(tokens) ? tokens.filter((t) => typeof t === 'string' && t.length >= 8) : []);
    const lowerName = String(playerName || '').trim().toLowerCase();
    const results = [];
    for (const room of this.rooms.values()) {
      let matchedSeat = -1;
      for (let i = 0; i < room.maxPlayers; i++) {
        const d = room.disconnectedSeats && room.disconnectedSeats[i];
        if (!d || room.seats[i]) continue;
        if (d.reconnectToken && tokenSet.has(d.reconnectToken)) {
          matchedSeat = i;
          break;
        }
        if (lowerName && String(d.originalName || d.name || '').trim().toLowerCase() === lowerName) {
          matchedSeat = i;
        }
      }
      if (matchedSeat === -1) continue;
      const connectedHumans = room.seats.filter(Boolean).length;
      const hostObj = room.seats[room.hostSeat] || (room.disconnectedSeats && room.disconnectedSeats[room.hostSeat]);
      results.push({
        roomCode: room.code,
        seat: matchedSeat,
        status: room.game ? room.game.phase : 'lobby',
        connectedHumans,
        maxPlayers: room.maxPlayers,
        hostName: (hostObj && (hostObj.originalName || hostObj.name)) || 'Host',
        leftAt: room.disconnectedSeats[matchedSeat].leftAt || null,
        canRejoin: true,
      });
    }
    return results;
  }

  listPublicLobbies() {
    const lobbies = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic) continue;
      const status = room.game ? room.game.phase : 'lobby';
      if (status !== 'lobby') continue;
      const humanCount = room.seats.filter(Boolean).length;
      if (humanCount <= 0 || humanCount >= room.maxPlayers) continue;
      const hostObj = room.seats[room.hostSeat] || room.seats.find(Boolean);
      const r = Engine.normalizeRules(room.rules);
      lobbies.push({
        roomCode: room.code,
        isPublic: true,
        lobbyName: room.lobbyName || `${(hostObj && hostObj.name) || 'Host'}'s Open Table`,
        hostName: (hostObj && hostObj.name) || 'Host',
        hostAvatar: (hostObj && hostObj.avatar) || null,
        humanCount,
        maxPlayers: room.maxPlayers,
        fillWithBots: Boolean(room.fillWithBots),
        startingHp: r.startingHp,
        roundDamage: r.roundDamage,
        startingHandSize: r.startingHandSize,
        rules: r,
        status,
        updatedAt: room.updatedAt || Date.now(),
      });
    }
    lobbies.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return lobbies;
  }

  broadcastGameState(room) {
    if (!room.game) return;
    const turnRemainingMs = (room.game.phase === 'playing' && room.turnDeadlineMs)
      ? Math.max(0, room.turnDeadlineMs - Date.now())
      : null;
    const nextRoundInMs = (room.game.phase === 'round_over' && room.nextRoundDeadlineMs)
      ? Math.max(0, room.nextRoundDeadlineMs - Date.now())
      : null;
    for (const s of room.seats) {
      if (s && s.ws) {
        const view = Engine.getPublicStateForPlayer(room.game, s.seat);
        view.turnRemainingMs = turnRemainingMs;
        view.turnDurationMs = this.turnTimeoutMs;
        view.nextRoundInMs = nextRoundInMs;
        this.send(s.ws, {
          type: 'game_state',
          roomCode: room.code,
          state: view,
        });
      }
    }
  }

  startMatchInRoom(room, keepScores) {
    const activeSeats = room.seats.slice(0, room.maxPlayers);
    const humanSeats = activeSeats.filter(Boolean);
    if (!room.fillWithBots && humanSeats.length < C.MIN_PLAYERS) {
      return { ok: false, error: `At least ${C.MIN_PLAYERS} players are required to start a match (or enable AI Bot Fill).` };
    }
    const targetCount = room.fillWithBots
      ? Engine.clampPlayerCount(room.maxPlayers)
      : Engine.clampPlayerCount(humanSeats.length);

    room.playAgainVotes.clear();
    const prevScores = keepScores && room.game ? room.game.players.map((p) => p.score) : [0, 0, 0, 0];
    const players = [];
    if (room.fillWithBots) {
      for (let idx = 0; idx < targetCount; idx++) {
        const s = activeSeats[idx];
        players.push({
          id: s ? s.playerId : `bot-${idx}`,
          name: s ? s.name : (C.DEFAULT_BOT_NAMES[idx - 1] || `Bot ${idx}`),
          isBot: !s,
          score: prevScores[idx] || 0,
        });
      }
    } else {
      // Compact human seats cleanly when playing without bots (2, 3, or 4 humans)
      let newIdx = 0;
      const compactedSeats = [null, null, null, null];
      const compactedThemes = [null, null, null, null];
      const compactedMusic = [null, null, null, null];
      for (let idx = 0; idx < activeSeats.length; idx++) {
        const s = activeSeats[idx];
        if (!s) continue;
        s.seat = newIdx;
        if (s.ws && s.ws._gogu) s.ws._gogu.seat = newIdx;
        if (room.hostSeat === idx) room.hostSeat = newIdx;
        compactedSeats[newIdx] = s;
        compactedThemes[newIdx] = room.seatThemes[idx];
        compactedMusic[newIdx] = room.seatMusic[idx];
        players.push({
          id: s.playerId,
          name: s.name,
          isBot: false,
          score: prevScores[newIdx] || 0,
        });
        newIdx++;
      }
      room.seats = compactedSeats;
      room.seatThemes = compactedThemes;
      room.seatMusic = compactedMusic;
      room.maxPlayers = players.length;
    }

    room.game = Engine.createGame({ players, playerCount: players.length, rules: room.rules });
    room.turnTimerKey = null;
    if (room.nextRoundTimer) {
      clearTimeout(room.nextRoundTimer);
      room.nextRoundTimer = null;
      room.nextRoundDeadlineMs = null;
    }
    this.scheduleBotTurn(room);
    this.broadcastRoomMeta(room);
    this.broadcastGameState(room);
    return { ok: true };
  }

  clearTurnTimer(room) {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadlineMs = null;
    room.turnTimerKey = null;
  }

  scheduleBotTurn(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (!room.game) {
      this.clearTurnTimer(room);
      return;
    }
    if (room.game.phase === 'round_over') {
      this.clearTurnTimer(room);
      if (room.nextRoundTimer) return;
      room.nextRoundDeadlineMs = Date.now() + this.nextRoundDelayMs;
      room.nextRoundTimer = setTimeout(() => {
        room.nextRoundTimer = null;
        room.nextRoundDeadlineMs = null;
        if (!room.game || room.game.phase !== 'round_over') return;
        const nr = Engine.startNextRound(room.game);
        if (nr.ok) {
          this.scheduleBotTurn(room);
          this.broadcastRoomMeta(room);
          this.broadcastGameState(room);
        }
      }, this.nextRoundDelayMs);
      return;
    }
    if (room.game.phase !== 'playing') {
      this.clearTurnTimer(room);
      if (room.nextRoundTimer) {
        clearTimeout(room.nextRoundTimer);
        room.nextRoundTimer = null;
        room.nextRoundDeadlineMs = null;
      }
      return;
    }

    const currentSeat = room.game.currentPlayer;
    const currentPlayer = room.game.players[currentSeat];
    if (!currentPlayer) {
      this.clearTurnTimer(room);
      return;
    }

    if (!currentPlayer.isBot) {
      // Authoritative 10-second human turn/draw timer
      const key = `${room.game.turnNumber}:${currentSeat}:${room.game.drawnPlayableCardId || ''}`;
      if (room.turnTimer && room.turnTimerKey === key) return;
      this.clearTurnTimer(room);
      room.turnTimerKey = key;
      room.turnDeadlineMs = Date.now() + this.turnTimeoutMs;
      room.turnTimer = setTimeout(() => {
        room.turnTimer = null;
        room.turnDeadlineMs = null;
        room.turnTimerKey = null;
        if (!room.game || room.game.phase !== 'playing') return;
        const seat = room.game.currentPlayer;
        const activeP = room.game.players[seat];
        if (!activeP || activeP.isBot) return;
        Engine.autoPlayOrDraw(room.game, seat);
        if (room.game.phase === 'finished') {
          this.broadcastGameState(room);
          this.broadcastRoomMeta(room);
        } else {
          this.scheduleBotTurn(room);
          this.broadcastGameState(room);
        }
      }, this.turnTimeoutMs);
      return;
    }

    this.clearTurnTimer(room);
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (!room.game || room.game.phase !== 'playing') return;
      const seat = room.game.currentPlayer;
      if (!room.game.players[seat].isBot) return;

      const move = Bot.chooseBotMove(room.game, seat);
      if (move.type === 'catch') {
        Engine.catchGogu(room.game, seat, move.targetIndex);
        this.scheduleBotTurn(room);
        this.broadcastGameState(room);
        return;
      }
      if (move.type === 'play') {
        if (move.callGogu) {
          Engine.callGogu(room.game, seat);
        }
        Engine.playCard(room.game, seat, move.cardId, move.chosenColor, move.swapTarget);
      } else if (move.type === 'draw') {
        Engine.drawCard(room.game, seat);
      } else if (move.type === 'pass') {
        Engine.passAfterDraw(room.game, seat);
      }
      if (room.game.phase === 'finished') {
        this.clearTurnTimer(room);
        this.broadcastGameState(room);
        this.broadcastRoomMeta(room);
      } else {
        this.scheduleBotTurn(room);
        this.broadcastGameState(room);
      }
    }, this.botDelayMs);
  }

  handleMessage(ws, msg) {
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'create_room') {
      const code = generateRoomCode(this.rooms);
      const name = String(msg.name || 'Host').trim().slice(0, 24) || 'Host';
      const avatar = isSafeAvatarDataUrl(msg.avatar) ? (msg.avatar || null) : null;
      const cardEffect = typeof msg.cardEffect === 'string' ? msg.cardEffect.replace(/[^a-z0-9-]/g, '').slice(0, 32) : 'none';
      const maxPlayers = Engine.clampPlayerCount(msg.maxPlayers !== undefined ? msg.maxPlayers : 4);
      const fillWithBots = msg.fillWithBots !== false;
      const rules = Engine.normalizeRules(msg.rules);
      const isPublic = Boolean(msg.isPublic);
      const rawLobbyName = typeof msg.lobbyName === 'string' ? msg.lobbyName.trim().slice(0, 40) : '';
      const lobbyName = rawLobbyName || (isPublic ? `${name}'s Open Table` : `${name}'s Private Table`);
      const room = {
        code,
        isPublic,
        lobbyName,
        updatedAt: Date.now(),
        hostSeat: 0,
        maxPlayers,
        fillWithBots,
        rules,
        seats: [null, null, null, null],
        seatThemes: [null, null, null, null],
        seatMusic: [null, null, null, null],
        activeMusicSeat: null,
        playAgainVotes: new Set(),
        chatSeq: 0,
        chatHistory: [],
        game: null,
        sharedTheme: null,
        botTimer: null,
        turnTimer: null,
        turnDeadlineMs: null,
        turnTimerKey: null,
        nextRoundTimer: null,
        nextRoundDeadlineMs: null,
        disconnectedSeats: [null, null, null, null],
        emptyCleanupTimer: null,
      };
      if (msg.theme) {
        const res = this.storeSeatTheme(room, 0, msg.theme);
        if (res.ok && res.entry) {
          room.sharedTheme = res.entry.theme;
        }
      }
      if (msg.music) {
        this.storeSeatMusic(room, 0, msg.music, name);
      }
      const reconnectToken = this.makeReconnectToken(msg.reconnectToken);
      room.seats[0] = { seat: 0, name, avatar, cardEffect, ws, playerId: ws._gogu.playerId, reconnectToken };
      ws._gogu.roomCode = code;
      ws._gogu.seat = 0;
      this.rooms.set(code, room);
      this.broadcastRoomMeta(room);
      return;
    }

    if (msg.type === 'list_rejoinable') {
      const rooms = this.listRejoinableRooms({
        tokens: Array.isArray(msg.tokens) ? msg.tokens : [],
        playerName: msg.name || '',
      });
      this.send(ws, { type: 'rejoinable_list', rooms });
      return;
    }

    if (msg.type === 'list_public_lobbies') {
      this.send(ws, { type: 'public_lobbies_list', lobbies: this.listPublicLobbies() });
      return;
    }

    if (msg.type === 'rejoin_room') {
      const code = String(msg.roomCode || '').trim().toUpperCase();
      const room = this.rooms.get(code);
      if (!room) {
        this.send(ws, { type: 'error', error: `Lobby "${code}" has ended and is no longer rejoinable.` });
        return;
      }
      let targetSeat = this.findRejoinableSeat(room, msg.reconnectToken, msg.name);
      if (targetSeat === -1 && (!room.game || room.game.phase !== 'playing')) {
        targetSeat = room.seats.slice(0, room.maxPlayers).findIndex((s) => s === null);
      }
      if (targetSeat === -1) {
        this.send(ws, { type: 'error', error: `No reserved seat available to rejoin in room "${code}".` });
        return;
      }
      if (room.emptyCleanupTimer) {
        clearTimeout(room.emptyCleanupTimer);
        room.emptyCleanupTimer = null;
      }
      const prev = room.disconnectedSeats[targetSeat];
      room.disconnectedSeats[targetSeat] = null;
      const name = String(msg.name || (prev && prev.originalName) || `Player ${targetSeat + 1}`).trim().slice(0, 24) || `Player ${targetSeat + 1}`;
      const avatar = isSafeAvatarDataUrl(msg.avatar) ? (msg.avatar || (prev && prev.avatar) || null) : ((prev && prev.avatar) || null);
      const cardEffect = typeof msg.cardEffect === 'string'
        ? msg.cardEffect.replace(/[^a-z0-9-]/g, '').slice(0, 32)
        : ((prev && prev.cardEffect) || 'none');
      const reconnectToken = this.makeReconnectToken((prev && prev.reconnectToken) || msg.reconnectToken);
      room.seats[targetSeat] = { seat: targetSeat, name, avatar, cardEffect, ws, playerId: ws._gogu.playerId, reconnectToken };
      if (msg.theme) this.storeSeatTheme(room, targetSeat, msg.theme);
      if (msg.music) this.storeSeatMusic(room, targetSeat, msg.music, name);
      ws._gogu.roomCode = code;
      ws._gogu.seat = targetSeat;
      if (room.seats.filter(Boolean).length === 1) {
        room.hostSeat = targetSeat;
      }
      if (room.game && room.game.players[targetSeat]) {
        room.game.players[targetSeat].isBot = false;
        room.game.players[targetSeat].name = name;
        room.game.log.push({ type: 'join', text: `${name} rejoined Seat ${targetSeat + 1}!` });
      }
      if (room.game && room.game.phase === 'playing') {
        this.scheduleBotTurn(room);
      }
      this.broadcastRoomMeta(room);
      if (room.game) {
        this.broadcastGameState(room);
      }
      return;
    }

    if (msg.type === 'join_room') {
      const code = String(msg.roomCode || '').trim().toUpperCase();
      const room = this.rooms.get(code);
      if (!room) {
        this.send(ws, { type: 'error', error: `Room "${code}" not found.` });
        return;
      }
      const reservedSeat = this.findRejoinableSeat(room, msg.reconnectToken, msg.name);
      if (reservedSeat !== -1) {
        this.handleMessage(ws, { ...msg, type: 'rejoin_room' });
        return;
      }
      if (room.game && room.game.phase === 'playing') {
        this.send(ws, { type: 'error', error: 'Match already in progress in that room.' });
        return;
      }
      const openSeat = room.seats.slice(0, room.maxPlayers).findIndex((s) => s === null);
      if (openSeat === -1) {
        this.send(ws, { type: 'error', error: `Room is full (${room.maxPlayers}/${room.maxPlayers} players).` });
        return;
      }
      if (room.emptyCleanupTimer) {
        clearTimeout(room.emptyCleanupTimer);
        room.emptyCleanupTimer = null;
      }
      const name = String(msg.name || `Player ${openSeat + 1}`).trim().slice(0, 24) || `Player ${openSeat + 1}`;
      const avatar = isSafeAvatarDataUrl(msg.avatar) ? (msg.avatar || null) : null;
      const cardEffect = typeof msg.cardEffect === 'string' ? msg.cardEffect.replace(/[^a-z0-9-]/g, '').slice(0, 32) : 'none';
      const reconnectToken = this.makeReconnectToken(msg.reconnectToken);
      room.seats[openSeat] = { seat: openSeat, name, avatar, cardEffect, ws, playerId: ws._gogu.playerId, reconnectToken };
      if (msg.theme) {
        this.storeSeatTheme(room, openSeat, msg.theme);
      }
      if (msg.music) {
        this.storeSeatMusic(room, openSeat, msg.music, name);
      }
      ws._gogu.roomCode = code;
      ws._gogu.seat = openSeat;
      this.broadcastRoomMeta(room);
      return;
    }

    const room = ws._gogu.roomCode ? this.rooms.get(ws._gogu.roomCode) : null;
    if (!room) {
      this.send(ws, { type: 'error', error: 'You are not in a room.' });
      return;
    }
    const seat = ws._gogu.seat;
    const seatObj = room.seats[seat];

    // Live profile update (display name + gamer profile photo)
    if (msg.type === 'set_profile') {
      if (seatObj) {
        if (typeof msg.name === 'string' && msg.name.trim()) {
          seatObj.name = msg.name.trim().slice(0, 24);
          if (room.game && room.game.players[seat]) {
            room.game.players[seat].name = seatObj.name;
          }
        }
        if (msg.avatar !== undefined) {
          if (!isSafeAvatarDataUrl(msg.avatar)) {
            this.send(ws, { type: 'error', error: 'Invalid or oversized profile photo.' });
            return;
          }
          seatObj.avatar = msg.avatar || null;
        }
        if (typeof msg.cardEffect === 'string') {
          seatObj.cardEffect = msg.cardEffect.replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'none';
        }
        this.broadcastRoomMeta(room);
        if (room.game) this.broadcastGameState(room);
      }
      return;
    }

    // Any player can upload/update their own seat's custom theme for other players to download
    if (msg.type === 'set_seat_theme') {
      const res = this.storeSeatTheme(room, seat, msg.theme);
      if (!res.ok) {
        this.send(ws, { type: 'error', error: res.error });
        return;
      }
      this.broadcastRoomMeta(room);
      return;
    }

    // Download another player's custom theme pack on demand
    if (msg.type === 'request_seat_theme') {
      const targetSeat = Number(msg.seat);
      if (!Number.isInteger(targetSeat) || targetSeat < 0 || targetSeat >= C.MAX_PLAYERS) {
        this.send(ws, { type: 'error', error: 'Invalid seat requested.' });
        return;
      }
      const entry = room.seatThemes[targetSeat];
      if (!entry) {
        this.send(ws, { type: 'seat_theme_data', seat: targetSeat, hash: null, theme: null });
        return;
      }
      this.send(ws, {
        type: 'seat_theme_data',
        seat: targetSeat,
        hash: entry.hash,
        sizeBytes: entry.sizeBytes,
        theme: entry.theme,
      });
      return;
    }

    // Share/clear custom match music track
    if (msg.type === 'set_seat_music') {
      const ownerName = seatObj ? seatObj.name : `Player ${seat + 1}`;
      const res = this.storeSeatMusic(room, seat, msg.music, ownerName);
      if (!res.ok) {
        this.send(ws, { type: 'error', error: res.error });
        return;
      }
      this.broadcastRoomMeta(room);
      return;
    }

    // Download another player's shared custom music track on demand (only called if receiver allows shared content)
    if (msg.type === 'request_seat_music') {
      const targetSeat = Number(msg.seat);
      if (!Number.isInteger(targetSeat) || targetSeat < 0 || targetSeat >= C.MAX_PLAYERS) {
        this.send(ws, { type: 'error', error: 'Invalid seat requested.' });
        return;
      }
      const entry = room.seatMusic[targetSeat];
      if (!entry) {
        this.send(ws, { type: 'seat_music_data', seat: targetSeat, hash: null, music: null });
        return;
      }
      this.send(ws, {
        type: 'seat_music_data',
        seat: targetSeat,
        hash: entry.hash,
        music: {
          name: entry.name,
          ownerName: entry.ownerName,
          sizeBytes: entry.sizeBytes,
          dataUrl: entry.dataUrl,
        },
      });
      return;
    }

    // In-game & lobby chat
    if (msg.type === 'chat_message') {
      const text = String(msg.text || '').trim().slice(0, 220);
      if (!text) return;
      const chatItem = {
        id: ++room.chatSeq,
        seat,
        name: seatObj ? seatObj.name : `Player ${seat + 1}`,
        avatar: seatObj ? seatObj.avatar : null,
        text,
        timestamp: new Date().toISOString(),
      };
      room.chatHistory.push(chatItem);
      if (room.chatHistory.length > 60) room.chatHistory.shift();
      for (const s of room.seats) {
        if (s && s.ws) {
          this.send(s.ws, { type: 'chat_message', message: chatItem });
        }
      }
      return;
    }

    if (msg.type === 'set_theme') {
      if (seat !== room.hostSeat) {
        this.send(ws, { type: 'error', error: 'Only the host can set the shared room fallback theme.' });
        return;
      }
      if (msg.theme === null) {
        room.sharedTheme = null;
        this.broadcastRoomMeta(room);
        return;
      }
      const res = this.storeSeatTheme(room, seat, msg.theme);
      if (!res.ok) {
        this.send(ws, { type: 'error', error: res.error });
        return;
      }
      room.sharedTheme = res.entry ? res.entry.theme : null;
      this.broadcastRoomMeta(room);
      return;
    }

    if (msg.type === 'regenerate_code') {
      if (seat !== room.hostSeat) {
        this.send(ws, { type: 'error', error: 'Only the host can generate a new room code.' });
        return;
      }
      if (room.game && room.game.phase === 'playing') {
        this.send(ws, { type: 'error', error: 'Cannot change room code while a match is in progress.' });
        return;
      }
      const oldCode = room.code;
      const newCode = generateRoomCode(this.rooms);
      this.rooms.delete(oldCode);
      room.code = newCode;
      this.rooms.set(newCode, room);
      for (const s of room.seats) {
        if (s && s.ws && s.ws._gogu) {
          s.ws._gogu.roomCode = newCode;
        }
      }
      this.broadcastRoomMeta(room);
      return;
    }

    // Play Again voting after match finishes (any human player can vote!)
    if (msg.type === 'vote_play_again') {
      if (!room.game || room.game.phase !== 'finished') {
        this.send(ws, { type: 'error', error: 'Match is not finished yet.' });
        return;
      }
      const ready = msg.ready !== false;
      if (ready) room.playAgainVotes.add(seat);
      else room.playAgainVotes.delete(seat);

      const activeHumanSeats = room.seats.filter(Boolean).map((s) => s.seat);
      const allReady = activeHumanSeats.length > 0 && activeHumanSeats.every((s) => room.playAgainVotes.has(s));
      if (allReady) {
        this.startMatchInRoom(room, true);
      } else {
        this.broadcastRoomMeta(room);
      }
      return;
    }

    // Host can update room player count (2, 3, or 4) and bot-fill toggle before match starts
    if (msg.type === 'set_room_options') {
      if (seat !== room.hostSeat) {
        this.send(ws, { type: 'error', error: 'Only the host can change lobby player count.' });
        return;
      }
      if (room.game && room.game.phase === 'playing') {
        this.send(ws, { type: 'error', error: 'Cannot change player count while a match is running.' });
        return;
      }
      if (msg.maxPlayers !== undefined) {
        const requested = Number(msg.maxPlayers);
        if (!Number.isInteger(requested) || requested < C.MIN_PLAYERS || requested > C.MAX_PLAYERS) {
          this.send(ws, { type: 'error', error: `Player count must be between ${C.MIN_PLAYERS} and ${C.MAX_PLAYERS}.` });
          return;
        }
        const highestOccupied = room.seats.reduce((acc, s, idx) => (s ? Math.max(acc, idx + 1) : acc), 0);
        if (requested < highestOccupied) {
          this.send(ws, { type: 'error', error: `Cannot lower max players below currently seated players (${highestOccupied}).` });
          return;
        }
        room.maxPlayers = requested;
      }
      if (typeof msg.fillWithBots === 'boolean') {
        room.fillWithBots = msg.fillWithBots;
      }
      if (typeof msg.isPublic === 'boolean') {
        room.isPublic = msg.isPublic;
      }
      if (typeof msg.lobbyName === 'string') {
        const cleaned = msg.lobbyName.trim().slice(0, 40);
        if (cleaned) room.lobbyName = cleaned;
      }
      if (msg.rules && typeof msg.rules === 'object') {
        room.rules = Engine.normalizeRules(msg.rules);
      }
      room.updatedAt = Date.now();
      this.broadcastRoomMeta(room);
      return;
    }

    if (msg.type === 'next_round') {
      if (room.game && room.game.phase === 'round_over' && seat === room.hostSeat) {
        if (room.nextRoundTimer) {
          clearTimeout(room.nextRoundTimer);
          room.nextRoundTimer = null;
          room.nextRoundDeadlineMs = null;
        }
        const nr = Engine.startNextRound(room.game);
        if (nr.ok) {
          this.scheduleBotTurn(room);
          this.broadcastRoomMeta(room);
          this.broadcastGameState(room);
        }
      }
      return;
    }

    if (msg.type === 'start_game' || msg.type === 'rematch') {
      if (msg.type === 'rematch' && room.game && room.game.phase !== 'finished') {
        this.send(ws, { type: 'error', error: 'Cannot start a brand new game until the current match has a final survivor!' });
        return;
      }
      if (seat !== room.hostSeat) {
        this.send(ws, { type: 'error', error: 'Only the host can start the match.' });
        return;
      }
      const res = this.startMatchInRoom(room, msg.type === 'rematch');
      if (!res.ok) {
        this.send(ws, { type: 'error', error: res.error });
      }
      return;
    }

    if (!room.game) {
      this.send(ws, { type: 'error', error: 'Match has not started yet.' });
      return;
    }

    let result = { ok: false, error: 'Unknown action.' };
    if (msg.type === 'play_card') {
      result = Engine.playCard(room.game, seat, msg.cardId, msg.chosenColor, msg.swapTarget);
    } else if (msg.type === 'draw_card') {
      result = Engine.drawCard(room.game, seat);
    } else if (msg.type === 'pass_draw') {
      result = Engine.passAfterDraw(room.game, seat);
    } else if (msg.type === 'call_gogu') {
      result = Engine.callGogu(room.game, seat);
    } else if (msg.type === 'catch_gogu') {
      result = Engine.catchGogu(room.game, seat, msg.targetIndex);
    } else {
      return;
    }

    if (!result.ok) {
      this.send(ws, { type: 'error', error: result.error });
      return;
    }

    if (room.game.phase === 'finished') {
      this.clearTurnTimer(room);
      this.broadcastGameState(room);
      this.broadcastRoomMeta(room);
    } else {
      this.scheduleBotTurn(room);
      this.broadcastGameState(room);
    }
  }

  handleDisconnect(ws) {
    const code = ws._gogu && ws._gogu.roomCode;
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) return;
    const seat = ws._gogu.seat;

    if (seat !== null && room.seats[seat] && room.seats[seat].ws === ws) {
      const departing = room.seats[seat];
      room.seats[seat] = null;
      room.playAgainVotes.delete(seat);
      if (!room.disconnectedSeats) room.disconnectedSeats = [null, null, null, null];
      room.disconnectedSeats[seat] = {
        seat,
        name: departing.name,
        originalName: departing.name,
        avatar: departing.avatar || null,
        cardEffect: departing.cardEffect || 'none',
        reconnectToken: departing.reconnectToken || null,
        leftAt: new Date().toISOString(),
      };
      if (room.game && room.game.players[seat]) {
        room.game.players[seat].isBot = true;
        room.game.players[seat].name = `${departing.name} (Away Bot)`;
        room.game.log.push({ type: 'leave', text: `${departing.name} left — bot covering Seat ${seat + 1} until they rejoin.` });
      }
    }

    const remainingHumans = room.seats.filter(Boolean);
    if (remainingHumans.length === 0) {
      if (room.botTimer) {
        clearTimeout(room.botTimer);
        room.botTimer = null;
      }
      this.clearTurnTimer(room);
      if (room.emptyCleanupTimer) clearTimeout(room.emptyCleanupTimer);
      room.emptyCleanupTimer = setTimeout(() => {
        room.emptyCleanupTimer = null;
        if (room.seats.filter(Boolean).length === 0) {
          if (room.botTimer) clearTimeout(room.botTimer);
          this.clearTurnTimer(room);
          this.rooms.delete(code);
        }
      }, this.emptyGraceMs);
      return;
    }

    if (room.hostSeat === seat) {
      room.hostSeat = remainingHumans[0].seat;
    }

    this.broadcastRoomMeta(room);
    if (room.game) {
      this.scheduleBotTurn(room);
      this.broadcastGameState(room);
    }
  }
}

if (require.main === module) {
  const port = parseInt(process.env.GOGU_PORT || '4781', 10);
  const server = new GoguLobbyServer();
  server.listen(port).then(({ port: p, lanIps }) => {
    console.log(`[Gogu Lobby Server] Listening on ws://127.0.0.1:${p}`);
    for (const ip of lanIps) {
      console.log(`[Gogu Lobby Server] LAN address: ws://${ip}:${p}`);
    }
  });
}

module.exports = { GoguLobbyServer, getLocalLanAddresses, fetchPublicIp, hashTheme };
