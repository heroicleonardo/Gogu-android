(function () {
  const C = window.GoguConstants;
  const Engine = window.GoguEngine;
  const Bot = window.GoguBot;
  const Themes = window.GoguThemes;
  const Sfx = window.GoguSfx;
  const Renderer = window.GoguCardRenderer;
  const Media = window.GoguProfileMedia;
  const Storage = window.GoguAndroidStorage;
  const GoogleAcct = window.GoguGoogleAccount;
  const Notifs = window.GoguNotifications;
  const Fx = window.GoguCardEffects;

  let studioController = null;
  let effectsMenuController = null;
  let inspectedPeerTheme = null;

  const BOT_CHAT_QUIPS = [
    'Nice move!',
    'Ooh, watch out for my next shape!',
    'Don\'t forget to shout GOGU!',
    'Good game so far!',
    'I\'ve got a wild card with your name on it...',
  ];

  const state = {
    currentView: 'menu',
    mode: 'solo',
    soloPlayerCount: 4,
    mpPlayerCount: 4,
    mpFillWithBots: false,
    hasActiveMatch: false,
    spectating: false,
    spectatorOnly: false,
    soloGame: null,
    soloBotTimer: null,
    soloNextRoundTimer: null,
    publicView: null,
    pendingWildCardId: null,
    pendingSwapCardId: null,
    activeTheme: Themes.PRESET_THEMES[0],

    prefs: {
      sharedContentAsked: false,
      allowSharedContent: true,
      displayName: 'Player 1',
      avatarDataUrl: Media.AVATAR_PRESETS[0].url,
      musicVolume: 0.45,
      musicMuted: false,
      shareMyMusic: true,
      activeTrackId: null,
      cardEffect: 'none',
      rules: { ...C.DEFAULT_RULES },
    },

    googleStatus: null,
    leaderboardHumansOnly: false,
    leaderboardRows: [],
    matchHistory: [],

    myMusicTracks: [],
    soloPlaylist: [],
    playlistAudioCache: {},
    activeMatchPlaylist: [],
    activeMatchPlaylistIndex: -1,
    currentAudioSource: null,
    isMusicPlaying: false,
    peerMusicByHash: {},
    downloadingMusicHashes: new Set(),

    downloadedThemesList: [],
    sessionThemesByHash: {},
    seatThemes: [null, null, null, null],
    seatThemeStatus: ['local', 'bot', 'bot', 'bot'],
    downloadingHashes: new Set(),

    chatOpen: false,
    chatMode: 'lobby', // 'lobby' | 'global'
    chatMessages: [],
    chatUnread: 0,
    globalChatMessages: [],
    globalChatUnread: 0,
    globalChatInfo: null,
    globalChatManager: null,
    soloChatSeq: 0,

    mp: {
      ws: null,
      roomCode: null,
      isPublic: false,
      lobbyName: '',
      yourSeat: null,
      hostSeat: 0,
      maxPlayers: 4,
      fillWithBots: true,
      rules: { ...C.DEFAULT_RULES },
      seats: [],
      seatThemeIndex: [null, null, null, null],
      seatMusicIndex: [null, null, null, null],
      playlist: [],
      slotBots: [false, false, false, false],
      activeMusicSeat: null,
      playAgainVotes: [],
      humanCount: 0,
      serverUrl: null,
      reconnectToken: null,
      lanIps: [],
      primaryLanIp: null,
      publicIp: null,
      publicWebUrl: null,
      hostPort: 4785,
    },
    rejoinableLobbies: [],
    publicLobbiesCloud: [],
    publicLobbiesLan: [],
    unsubPublicLobbies: null,
    lastWinnerAnnounced: null,
    lastNotifiedTurnKey: null,
    lastNotifiedRoundKey: null,
    turnSweepTimer: null,
    waitingHouseRulesOpen: {},
    rulesIntro: {
      active: false,
      deadlineMs: null,
      durationMs: 10000,
      rafId: null,
      timerId: null,
      lastSecs: null,
      lastKey: null,
    },
    pendingPlayOriginRect: null,
    prevTableSnap: null,
    turnTimer: {
      intervalId: null,
      rafId: null,
      timeoutId: null,
      deadlineMs: null,
      durationMs: 10000,
      key: null,
      lastSecs: null,
      labelText: '',
    },
  };

  function showToast(message) {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function closeTableMenuDropdown() {
    const dd = document.getElementById('table-menu-dropdown');
    const btn = document.getElementById('btn-table-menu-toggle');
    if (dd) dd.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function updateTableMenuUi() {
    const specBtn = document.getElementById('btn-table-menu-spectate');
    if (!specBtn) return;
    if (state.spectatorOnly || (state.publicView && state.publicView.isSpectatorView)) {
      specBtn.classList.add('hidden');
    } else {
      specBtn.classList.remove('hidden');
      specBtn.textContent = state.spectating ? '🎮 Resume Playing' : '👁️ Spectate Match';
    }
  }

  function toggleTableMenuDropdown(force) {
    const dd = document.getElementById('table-menu-dropdown');
    const btn = document.getElementById('btn-table-menu-toggle');
    if (!dd || !btn) return;
    const willOpen = typeof force === 'boolean' ? force : dd.classList.contains('hidden');
    if (willOpen && state.chatOpen) toggleChatDrawer(false);
    updateTableMenuUi();
    dd.classList.toggle('hidden', !willOpen);
    btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  }

  function setSpectateMode(enable) {
    const wantSpec = Boolean(enable);
    closeTableMenuDropdown();
    if (state.mode === 'solo' && state.soloGame) {
      state.spectating = wantSpec;
      state.spectatorOnly = false;
      const p0 = state.soloGame.players[0];
      if (p0) {
        p0.isBot = wantSpec;
        p0.name = wantSpec ? `${state.prefs.displayName || 'You'} (Spectating)` : (state.prefs.displayName || 'You');
      }
      if (wantSpec) clearTurnTimer();
      state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
      const badge = document.getElementById('match-mode-badge');
      if (badge) badge.textContent = wantSpec ? `👁️ Spectating (${state.soloGame.players.length}P CPU)` : `Solo (${state.soloGame.players.length}P)`;
      renderTable();
      updateTableMenuUi();
      scheduleSoloBots();
      showToast(wantSpec ? '👁️ Spectate Mode ON — AI bot is playing your seat!' : '🎮 Back in control — you are playing again!');
      return;
    }

    if (state.mode === 'multiplayer' && state.mp.ws && state.mp.ws.readyState === 1 && state.mp.roomCode && !state.spectatorOnly) {
      state.spectating = wantSpec;
      state.mp.ws.send(JSON.stringify({ type: 'set_spectate', spectating: wantSpec }));
      if (wantSpec) clearTurnTimer();
      updateTableMenuUi();
      renderTable();
      showToast(wantSpec ? '👁️ Switched to Spectate Mode — AI bot covering your seat!' : '🎮 Resuming your seat in the match!');
    }
  }

  const MAX_MATCH_PLAYLIST_SONGS = 10;

  function parseSpotifyLinkQuick(raw) {
    const str = String(raw || '').trim();
    if (!str) return null;
    const uriMatch = str.match(/^spotify:(track|playlist|album|artist):([a-zA-Z0-9]+)$/i);
    if (uriMatch) {
      const type = uriMatch[1].toLowerCase();
      const id = uriMatch[2];
      return { type, id, uri: `spotify:${type}:${id}`, embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0` };
    }
    const urlMatch = str.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|playlist|album|artist)\/([a-zA-Z0-9]+)/i);
    if (urlMatch) {
      const type = urlMatch[1].toLowerCase();
      const id = urlMatch[2];
      return { type, id, uri: `spotify:${type}:${id}`, embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0` };
    }
    return null;
  }

  function clearMatchRulesIntro() {
    if (state.rulesIntro.rafId) { cancelAnimationFrame(state.rulesIntro.rafId); state.rulesIntro.rafId = null; }
    if (state.rulesIntro.timerId) { clearTimeout(state.rulesIntro.timerId); state.rulesIntro.timerId = null; }
    state.rulesIntro.active = false;
    state.rulesIntro.deadlineMs = null;
    state.rulesIntro.lastSecs = null;
    document.getElementById('match-rules-intro-overlay')?.classList.add('hidden');
  }

  function startMatchRulesIntro({ rules, playerCount, durationMs = 10000, key, onComplete }) {
    const cleanDuration = Math.max(1000, Number(durationMs) || 10000);
    if (key && state.rulesIntro.lastKey === key) return;
    clearMatchRulesIntro();
    state.rulesIntro.lastKey = key || `intro-${Date.now()}`;
    state.rulesIntro.active = true;
    state.rulesIntro.durationMs = cleanDuration;
    state.rulesIntro.deadlineMs = Date.now() + cleanDuration;
    state.rulesIntro.lastSecs = null;

    const overlay = document.getElementById('match-rules-intro-overlay');
    const bar = document.getElementById('rules-intro-bar');
    const kickerEl = document.getElementById('rules-intro-kicker');
    const titleEl = document.getElementById('rules-intro-title');
    const specsEl = document.getElementById('rules-intro-specs');
    const chipsEl = document.getElementById('rules-intro-chips');
    const fillEl = document.getElementById('rules-intro-progress-fill');
    if (!overlay || !bar) {
      state.rulesIntro.active = false;
      if (onComplete) onComplete();
      return;
    }

    const r = Engine.normalizeRules(rules);
    const presetName = detectRulePresetName(r);
    const t = state.activeTheme || Themes.PRESET_THEMES[0];
    const pal = t.palette || Themes.PRESET_THEMES[0].palette;
    const accent1 = pal.amber || '#fbbf24';
    const accent2 = C.COLOR_META.cobalt.hex;
    bar.style.setProperty('--intro-accent', accent1);
    bar.style.setProperty('--intro-accent-2', accent2);
    bar.style.setProperty('--intro-glow', `${accent1}66`);
    if (t.tableMatStyle) {
      bar.style.setProperty('--intro-bg', `linear-gradient(155deg, rgba(8, 14, 26, 0.94), rgba(5, 9, 18, 0.96)), ${t.tableMatStyle}`);
    }

    if (titleEl) titleEl.textContent = presetName.toUpperCase();
    if (specsEl) {
      specsEl.innerHTML = `
        <span class="rules-intro-spec-pill">${playerCount || 4} Players</span>
        <span class="rules-intro-spec-pill">${r.startingHandSize} Starting Cards</span>
        <span class="rules-intro-spec-pill">♥ ${r.startingHp} HP</span>
        <span class="rules-intro-spec-pill">-${r.roundDamage} HP / Round Win</span>
      `;
    }
    if (chipsEl) {
      const enabledDefs = C.RULE_DEFINITIONS.filter((d) => {
        if (d.key === 'enableGoguCatch') return !r.enableGoguCatch;
        return Boolean(r[d.key]);
      });
      if (!enabledDefs.length) {
        chipsEl.innerHTML = `<div class="rules-intro-chip"><strong>Standard Gogu:</strong> Match Color or Shape • Shout GOGU! on 1 card • Last survivor wins!</div>`;
      } else {
        chipsEl.innerHTML = enabledDefs.map((d) => {
          const label = d.key === 'enableGoguCatch' ? 'Chill GOGU (No Penalty)' : d.name;
          return `<div class="rules-intro-chip"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(d.desc)}</div>`;
        }).join('');
      }
    }

    overlay.classList.remove('hidden');
    clearTurnTimer();

    const tick = () => {
      if (!state.rulesIntro.active || !state.rulesIntro.deadlineMs) return;
      const rem = Math.max(0, state.rulesIntro.deadlineMs - Date.now());
      const secs = Math.ceil(rem / 1000);
      const ratio = Math.max(0, Math.min(1, rem / state.rulesIntro.durationMs));
      if (secs !== state.rulesIntro.lastSecs) {
        state.rulesIntro.lastSecs = secs;
        if (kickerEl) kickerEl.textContent = `MATCH RULES • STARTING IN ${secs}s`;
      }
      if (fillEl) fillEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
      if (rem > 0) {
        state.rulesIntro.rafId = requestAnimationFrame(tick);
      } else {
        clearMatchRulesIntro();
        if (onComplete) onComplete();
      }
    };
    state.rulesIntro.rafId = requestAnimationFrame(tick);
    state.rulesIntro.timerId = setTimeout(() => {
      if (state.rulesIntro.active) {
        clearMatchRulesIntro();
        if (onComplete) onComplete();
      }
    }, cleanDuration + 120);
  }

  function renderWaitingRoomRulesEditor(containerId, badgeId, rules, canEdit, onChange) {
    const wrap = document.getElementById(containerId);
    const badge = document.getElementById(badgeId);
    const r = Engine.normalizeRules(rules);
    const presetName = detectRulePresetName(r);
    if (badge) badge.textContent = presetName;
    if (!wrap) return;
    wrap.innerHTML = '';

    const grid = document.createElement('div');
    grid.className = 'waiting-rules-select-grid';

    const makeSelectField = (labelText, options, currentValue, onSelect) => {
      const field = document.createElement('label');
      field.className = 'waiting-rule-field';
      const lbl = document.createElement('span');
      lbl.className = 'waiting-rule-field-label';
      lbl.textContent = labelText;
      const sel = document.createElement('select');
      sel.className = 'waiting-select';
      sel.disabled = !canEdit;
      for (const opt of options) {
        const o = document.createElement('option');
        o.value = String(opt.value);
        o.textContent = opt.label;
        if (String(opt.value) === String(currentValue)) o.selected = true;
        sel.appendChild(o);
      }
      if (canEdit) {
        sel.addEventListener('change', () => onSelect(sel.value));
      }
      field.appendChild(lbl);
      field.appendChild(sel);
      return field;
    };

    // 1. Rule Preset dropdown
    const presetEntries = Object.entries(C.RULE_PRESETS);
    const presetOptions = presetEntries.map(([key, p]) => ({ value: key, label: p.name }));
    const matchedPreset = presetEntries.find(([, p]) => p.name === presetName);
    const activePresetKey = matchedPreset ? matchedPreset[0] : '__custom__';
    if (!matchedPreset) {
      presetOptions.push({ value: '__custom__', label: 'Custom Rules' });
    }
    grid.appendChild(makeSelectField('Rule Preset', presetOptions, activePresetKey, (val) => {
      if (val === '__custom__') return;
      const preset = C.RULE_PRESETS[val];
      if (preset) onChange({ ...preset.rules });
    }));

    // 2. Starting Cards dropdown
    const cardSizes = [5, 7, 10];
    if (!cardSizes.includes(r.startingHandSize)) cardSizes.push(r.startingHandSize);
    cardSizes.sort((a, b) => a - b);
    grid.appendChild(makeSelectField(
      'Starting Cards',
      cardSizes.map((sz) => ({ value: sz, label: `${sz} Cards` })),
      r.startingHandSize,
      (val) => onChange({ ...r, startingHandSize: Number(val) })
    ));

    // 3. Starting Health (HP) dropdown
    const hpChoices = [50, 100, 150, 200];
    if (!hpChoices.includes(r.startingHp)) hpChoices.push(r.startingHp);
    hpChoices.sort((a, b) => a - b);
    grid.appendChild(makeSelectField(
      'Starting Health',
      hpChoices.map((hp) => ({ value: hp, label: `♥ ${hp} HP` })),
      r.startingHp,
      (val) => onChange({ ...r, startingHp: Number(val) })
    ));

    // 4. Round Damage dropdown
    const dmgChoices = [10, 25, 50];
    if (!dmgChoices.includes(r.roundDamage)) dmgChoices.push(r.roundDamage);
    dmgChoices.sort((a, b) => a - b);
    grid.appendChild(makeSelectField(
      'Round Damage',
      dmgChoices.map((dmg) => ({ value: dmg, label: `-${dmg} HP / win` })),
      r.roundDamage,
      (val) => onChange({ ...r, roundDamage: Number(val) })
    ));

    wrap.appendChild(grid);

    // 5. House Rules collapsible dropdown section
    const activeHouseCount = C.RULE_DEFINITIONS.filter((def) => Boolean(r[def.key])).length;
    const details = document.createElement('details');
    details.className = 'waiting-rules-dropdown';
    if (state.waitingHouseRulesOpen[containerId]) details.open = true;
    details.addEventListener('toggle', () => {
      state.waitingHouseRulesOpen[containerId] = details.open;
    });

    const summary = document.createElement('summary');
    summary.className = 'waiting-rules-dropdown-summary';
    summary.innerHTML = `
      <span class="waiting-rules-summary-title">House Rules <span class="waiting-rules-summary-count">${activeHouseCount} / ${C.RULE_DEFINITIONS.length} active</span></span>
      <span class="waiting-rules-chevron" aria-hidden="true">▾</span>
    `;
    details.appendChild(summary);

    const body = document.createElement('div');
    body.className = 'waiting-rules-dropdown-body';
    for (const def of C.RULE_DEFINITIONS) {
      const row = document.createElement('label');
      row.className = `waiting-house-rule-item ${r[def.key] ? 'active' : ''} ${canEdit ? '' : 'readonly'}`;
      row.title = def.desc;
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = Boolean(r[def.key]);
      chk.disabled = !canEdit;
      if (canEdit) {
        chk.addEventListener('change', () => onChange({ ...r, [def.key]: chk.checked }));
      }
      const txt = document.createElement('div');
      txt.className = 'waiting-house-rule-text';
      txt.innerHTML = `<strong>${escapeHtml(def.name)}</strong><span class="muted small">${escapeHtml(def.desc)}</span>`;
      row.appendChild(chk);
      row.appendChild(txt);
      body.appendChild(row);
    }
    details.appendChild(body);
    wrap.appendChild(details);
  }

  function renderWaitingThemePickers() {
    const allThemes = studioController ? studioController.getAllThemes() : Themes.PRESET_THEMES;
    const activeTheme = state.activeTheme || Themes.PRESET_THEMES[0];
    const activeId = activeTheme.id;
    const activeSwatch = activeTheme.cardBackStyle || (activeTheme.palette && activeTheme.palette.crimson) || '#2B7FFF';
    const soloName = document.getElementById('solo-active-theme-name');
    const mpName = document.getElementById('mp-active-theme-name');
    if (soloName) soloName.textContent = activeTheme.name;
    if (mpName) mpName.textContent = activeTheme.name;

    const unlockedSet = getUnlockedAchievementSet();
    const coreThemes = allThemes.filter((t) => t.builtin !== false && !t.isVault);
    const unlockedVaultThemes = allThemes.filter((t) => t.builtin !== false && t.isVault && Themes.isThemeUnlocked(t, unlockedSet));
    const customThemes = allThemes.filter((t) => t.builtin === false);

    for (const id of ['solo-theme-picker', 'mp-waiting-theme-picker']) {
      const wrap = document.getElementById(id);
      if (!wrap) continue;
      wrap.innerHTML = '';

      const row = document.createElement('div');
      row.className = 'waiting-theme-dropdown-row';

      const swatch = document.createElement('span');
      swatch.className = 'waiting-theme-swatch waiting-theme-swatch-lg';
      swatch.style.background = activeSwatch;
      swatch.setAttribute('aria-hidden', 'true');

      const sel = document.createElement('select');
      sel.className = 'waiting-select waiting-theme-select';
      sel.setAttribute('aria-label', 'Select Match Theme');

      const appendGroup = (label, list) => {
        if (!list.length) return;
        const grp = document.createElement('optgroup');
        grp.label = label;
        for (const th of list) {
          const opt = document.createElement('option');
          opt.value = th.id;
          opt.textContent = th.name;
          if (th.id === activeId) opt.selected = true;
          grp.appendChild(opt);
        }
        sel.appendChild(grp);
      };

      appendGroup(`Core Themes (${coreThemes.length})`, coreThemes);
      if (unlockedVaultThemes.length) {
        appendGroup(`Unlocked Collector Themes (${unlockedVaultThemes.length} / 300)`, unlockedVaultThemes);
      }
      if (customThemes.length) {
        appendGroup(`Custom & Saved Themes (${customThemes.length})`, customThemes);
      }

      sel.addEventListener('change', async () => {
        if (state.currentView === 'table') return showToast('Choose your theme in the waiting room before the match starts!');
        const chosen = allThemes.find((t) => t.id === sel.value);
        if (!chosen) return;
        if (studioController && typeof studioController.selectThemeById === 'function') {
          await studioController.selectThemeById(chosen.id);
        } else {
          state.activeTheme = chosen;
          pushMyThemeToRoom();
        }
        renderWaitingThemePickers();
        showToast(`Selected "${chosen.name}" theme for this match!`);
      });

      row.appendChild(swatch);
      row.appendChild(sel);
      wrap.appendChild(row);
    }
  }

  function renderSoloSetupUi() {
    document.querySelectorAll('[data-solo-count]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.soloCount) === state.soloPlayerCount);
    });
    const slotsWrap = document.getElementById('solo-slots-preview');
    if (slotsWrap) {
      slotsWrap.innerHTML = '';
      const count = Engine.clampPlayerCount(state.soloPlayerCount);
      for (let i = 0; i < count; i++) {
        const isMe = i === 0;
        const name = isMe ? (state.prefs.displayName || 'You') : (C.DEFAULT_BOT_NAMES[i - 1] || `CPU ${i}`);
        const av = isMe ? state.prefs.avatarDataUrl : Media.BOT_AVATARS[(i - 1) % 3];
        const row = document.createElement('div');
        row.className = `lobby-seat ${isMe ? 'human' : 'bot-slot'}`;
        row.innerHTML = `
          <div class="lobby-seat-top">
            <span class="score-row-left">
              <span class="avatar-sm">${Media.renderAvatarHtml(name, av)}</span>
              <span>Seat ${i + 1}: <strong>${escapeHtml(name)}</strong>${isMe ? ' (You)' : ''}</span>
            </span>
            <span class="pill-badge">${isMe ? 'PLAYER' : '🤖 CPU BOT'}</span>
          </div>
        `;
        slotsWrap.appendChild(row);
      }
    }
    renderWaitingThemePickers();
    renderWaitingRoomRulesEditor(
      'solo-waiting-rules-editor',
      'solo-rules-preset-badge',
      state.prefs.rules,
      true,
      async (nextRules) => {
        await updateRules(nextRules);
        renderSoloSetupUi();
      }
    );
    renderPlaylistTrackSelects();
    renderSoloPlaylistUi();
  }

  function renderPlaylistTrackSelects() {
    const tracks = state.myMusicTracks || [];
    for (const selId of ['solo-playlist-track-select', 'mp-playlist-track-select']) {
      const sel = document.getElementById(selId);
      if (!sel) continue;
      const prevVal = sel.value;
      if (!tracks.length) {
        sel.innerHTML = '<option value="">No uploaded music yet — tap + Upload Song</option>';
        continue;
      }
      sel.innerHTML = tracks.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('');
      if (prevVal && tracks.some((t) => t.id === prevVal)) sel.value = prevVal;
    }
  }

  async function loadSoloPlaylist() {
    const saved = await Storage.get('kv', 'solo_playlist_v1');
    state.soloPlaylist = Array.isArray(saved) ? saved.slice(0, MAX_MATCH_PLAYLIST_SONGS) : [];
    renderSoloPlaylistUi();
  }

  async function persistSoloPlaylist() {
    state.soloPlaylist = (state.soloPlaylist || []).slice(0, MAX_MATCH_PLAYLIST_SONGS);
    await Storage.set('kv', 'solo_playlist_v1', state.soloPlaylist);
    renderSoloPlaylistUi();
  }

  function renderSoloPlaylistUi() {
    const listEl = document.getElementById('solo-playlist-list');
    const countEl = document.getElementById('solo-playlist-count');
    const clearBtn = document.getElementById('btn-solo-playlist-clear');
    const addBtn = document.getElementById('btn-solo-playlist-add');
    const addSpBtn = document.getElementById('btn-solo-playlist-add-spotify');
    const q = state.soloPlaylist || [];
    if (countEl) countEl.textContent = `${q.length} / ${MAX_MATCH_PLAYLIST_SONGS} Songs`;
    if (clearBtn) clearBtn.classList.toggle('hidden', q.length === 0);
    if (addBtn) addBtn.disabled = q.length >= MAX_MATCH_PLAYLIST_SONGS;
    if (addSpBtn) addSpBtn.disabled = q.length >= MAX_MATCH_PLAYLIST_SONGS;
    if (!listEl) return;
    if (!q.length) {
      listEl.innerHTML = '<div class="empty-downloaded muted small">No songs queued yet (0 / 10). Add uploaded music or a Spotify link above!</div>';
      return;
    }
    listEl.innerHTML = '';
    q.forEach((song, idx) => {
      const row = document.createElement('div');
      row.className = 'playlist-queue-item';
      row.innerHTML = `
        <span class="playlist-queue-num">${idx + 1}</span>
        <div class="playlist-queue-meta">
          <strong>${escapeHtml(song.name)}</strong>
          <span class="muted small">${song.kind === 'spotify' ? 'Spotify Queue Item' : 'Uploaded Audio Track'}</span>
        </div>
      `;
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-xs btn-danger';
      rmBtn.textContent = '×';
      rmBtn.title = 'Remove from queue';
      rmBtn.addEventListener('click', async () => {
        state.soloPlaylist = state.soloPlaylist.filter((s) => s.id !== song.id);
        await persistSoloPlaylist();
      });
      row.appendChild(rmBtn);
      listEl.appendChild(row);
    });
  }

  function renderMpPlaylistUi() {
    const listEl = document.getElementById('mp-playlist-list');
    const countEl = document.getElementById('mp-playlist-count');
    const addBtn = document.getElementById('btn-mp-playlist-add');
    const addSpBtn = document.getElementById('btn-mp-playlist-add-spotify');
    const q = state.mp.playlist || [];
    const isFull = q.length >= MAX_MATCH_PLAYLIST_SONGS;
    if (countEl) countEl.textContent = `${q.length} / ${MAX_MATCH_PLAYLIST_SONGS} Songs`;
    if (addBtn) addBtn.disabled = isFull;
    if (addSpBtn) addSpBtn.disabled = isFull;
    if (!listEl) return;
    if (!q.length) {
      listEl.innerHTML = '<div class="empty-downloaded muted small">No songs in the room playlist yet (0 / 10). Add songs above so everyone listens together!</div>';
      return;
    }
    const isHost = state.mp.yourSeat === state.mp.hostSeat;
    listEl.innerHTML = '';
    q.forEach((song, idx) => {
      const canRemove = isHost || song.addedBySeat === state.mp.yourSeat;
      const row = document.createElement('div');
      row.className = 'playlist-queue-item';
      row.innerHTML = `
        <span class="playlist-queue-num">${idx + 1}</span>
        <div class="playlist-queue-meta">
          <strong>${escapeHtml(song.name)}</strong>
          <span class="muted small">Added by ${escapeHtml(song.addedBy || 'Player')} • ${song.kind === 'spotify' ? 'Spotify' : 'Audio'}</span>
        </div>
      `;
      if (canRemove) {
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'btn btn-xs btn-danger';
        rmBtn.textContent = '×';
        rmBtn.title = 'Remove from room playlist';
        rmBtn.addEventListener('click', () => {
          if (state.mp.ws && state.mp.ws.readyState === 1) {
            state.mp.ws.send(JSON.stringify({ type: 'remove_playlist_song', songId: song.id }));
          }
        });
        row.appendChild(rmBtn);
      }
      listEl.appendChild(row);
    });
  }

  async function playMatchPlaylistIndex(index) {
    const queue = state.activeMatchPlaylist || [];
    if (!queue.length) return;
    const safeIdx = ((index % queue.length) + queue.length) % queue.length;
    state.activeMatchPlaylistIndex = safeIdx;
    const song = queue[safeIdx];
    if (!song) return;

    if (song.kind === 'spotify' && song.embedUrl && window.GoguSpotify && typeof window.GoguSpotify.playSpotifyItem === 'function') {
      window.GoguSpotify.playSpotifyItem({
        type: 'track',
        id: song.id,
        uri: song.spotifyUri || song.embedUrl,
        embedUrl: song.embedUrl,
        name: song.name,
        subtitle: `Queue ${safeIdx + 1}/${queue.length}`,
      });
      if (state.currentView === 'table') {
        window.GoguSpotify.dockCollapsed = true;
        window.GoguSpotify.renderDock();
      }
      return;
    }

    let dataUrl = song.dataUrl || state.playlistAudioCache[song.id] || null;
    if (!dataUrl && song.trackId) {
      dataUrl = await Storage.get('music', song.trackId);
    }
    if (dataUrl) {
      setAudioSource({
        id: song.id,
        name: `[${safeIdx + 1}/${queue.length}] ${song.name}`,
        ownerName: song.addedBy || 'Playlist',
        isPeer: Boolean(song.addedBySeat !== undefined && song.addedBySeat !== state.mp.yourSeat),
        dataUrl,
      }, true);
      return;
    }
    if (state.mode === 'multiplayer' && state.mp.ws && state.mp.ws.readyState === 1) {
      state.mp.ws.send(JSON.stringify({ type: 'request_playlist_song', songId: song.id }));
    }
  }

  function startMatchPlaylistPlayback(queue) {
    const list = Array.isArray(queue) ? queue.slice(0, MAX_MATCH_PLAYLIST_SONGS) : [];
    state.activeMatchPlaylist = list;
    state.activeMatchPlaylistIndex = -1;
    const audio = document.getElementById('gogu-music-audio');
    if (audio) audio.loop = list.length <= 1;
    if (list.length > 0) {
      playMatchPlaylistIndex(0);
    }
  }

  function leaveCurrentMatch() {
    closeTableMenuDropdown();
    clearMatchRulesIntro();
    clearTurnTimer();
    clearSoloTimer();
    document.getElementById('winner-modal')?.classList.add('hidden');
    if (state.mode === 'multiplayer') {
      const wasSpecOnly = state.spectatorOnly;
      state.spectating = false;
      state.spectatorOnly = false;
      state.hasActiveMatch = false;
      disconnectMultiplayer(wasSpecOnly);
      if (wasSpecOnly) showToast('Left spectated match.');
      switchView('menu');
      return;
    }
    state.spectating = false;
    state.spectatorOnly = false;
    state.hasActiveMatch = false;
    state.soloGame = null;
    state.publicView = null;
    switchView('menu');
    showToast('Left match.');
  }

  function startSoloSpectate() {
    startSoloMatch(false, true);
    setSpectateMode(true);
  }

  function switchView(viewId) {
    state.currentView = viewId;
    closeTableMenuDropdown();
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('in-play-mode', viewId === 'table');
    }
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewId);
    });
    if (typeof syncMenuAcidJazz === 'function') syncMenuAcidJazz();
    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${viewId}`);
    });
    if (viewId !== 'table') {
      clearMatchRulesIntro();
      if (state.mode === 'solo') clearTurnTimer();
    }
    if (viewId === 'table' && window.GoguSpotify && window.GoguSpotify.state && window.GoguSpotify.state.activeEmbed && !window.GoguSpotify.dockCollapsed) {
      window.GoguSpotify.dockCollapsed = true;
      window.GoguSpotify.renderDock();
    }
    if (viewId === 'menu') renderStartMenuUi();
    else if (viewId === 'solo-setup') renderSoloSetupUi();
    else if (viewId === 'mp-waiting') { setChatMode('lobby', true); renderLobbyUi(); }
    else if (viewId === 'table' && state.publicView) { setChatMode('lobby', true); updateTableMenuUi(); renderTable(); }
    else if (viewId === 'multiplayer') { refreshHostNetworkInfo(false); startWatchingPublicLobbies(); refreshPublicLobbies(false); renderRejoinableLobbiesUi(); refreshRejoinableLobbiesStatus(); renderLobbyUi(); }
    else if (viewId === 'rules') renderRulesUi();
    else if (viewId === 'leaderboard') refreshLeaderboardAndHistory();
    else if (viewId === 'google') { if (Notifs) Notifs.clearBadges(); renderGoogleView(); }
    else if (viewId === 'effects' && effectsMenuController) effectsMenuController.render();
  }

  function getBotPresetForSeat(seatIdx) {
    const presets = Themes.PRESET_THEMES;
    return presets[(seatIdx % (presets.length - 1)) + 1] || presets[0];
  }

  function getAvatarForSeat(seatIdx) {
    const mySeat = state.publicView ? state.publicView.viewerIndex : (state.mp.yourSeat ?? 0);
    if (seatIdx === mySeat) return state.prefs.avatarDataUrl || null;
    if (state.mode === 'multiplayer') {
      const s = state.mp.seats && state.mp.seats[seatIdx];
      if (s && s.occupied) return state.prefs.allowSharedContent ? (s.avatar || null) : null;
      return Media.BOT_AVATARS[(seatIdx - 1 + 3) % 3] || null;
    }
    return Media.BOT_AVATARS[(seatIdx - 1 + 3) % 3] || null;
  }

  function getUnlockedAchievementSet() {
    const set = new Set();
    if (state.googleStatus && Array.isArray(state.googleStatus.achievements)) {
      for (const a of state.googleStatus.achievements) {
        if (a.unlocked) set.add(a.id);
      }
    }
    return set;
  }

  function getEffectForSeat(seatIdx) {
    const mySeat = state.publicView ? state.publicView.viewerIndex : (state.mp.yourSeat ?? 0);
    if (seatIdx === mySeat) return state.prefs.cardEffect || 'none';
    if (!state.prefs.allowSharedContent) return 'none';
    if (state.mode === 'multiplayer') {
      const s = state.mp.seats && state.mp.seats[seatIdx];
      if (s && s.occupied && s.cardEffect) return s.cardEffect;
    }
    return 'none';
  }

  function getThemeForSeat(seatIdx) {
    const mySeat = state.publicView ? state.publicView.viewerIndex : (state.mp.yourSeat ?? 0);
    if (seatIdx === mySeat || !state.prefs.allowSharedContent) return state.activeTheme;
    if (state.mode === 'multiplayer') {
      if (state.seatThemes[seatIdx]) return state.seatThemes[seatIdx];
      const seatInfo = state.mp.seats && state.mp.seats[seatIdx];
      if (seatInfo && seatInfo.isBot) return getBotPresetForSeat(seatIdx);
      return state.activeTheme;
    }
    return getBotPresetForSeat(seatIdx);
  }

  // ========================
  // START MENU & RULES
  // ========================
  function detectRulePresetName(rules) {
    const r = Engine.normalizeRules(rules);
    for (const preset of Object.values(C.RULE_PRESETS)) {
      const pr = Engine.normalizeRules(preset.rules);
      let match = pr.startingHandSize === r.startingHandSize
        && pr.startingHp === r.startingHp
        && pr.roundDamage === r.roundDamage;
      if (match) {
        for (const def of C.RULE_DEFINITIONS) {
          if (Boolean(pr[def.key]) !== Boolean(r[def.key])) {
            match = false;
            break;
          }
        }
      }
      if (match) return preset.name;
    }
    return 'Custom Rules';
  }

  function getActiveRuleShortLabels(rules) {
    const r = Engine.normalizeRules(rules);
    const labels = [];
    if (r.startingHandSize !== 7) labels.push(`${r.startingHandSize} Cards`);
    if (r.startingHp !== 100) labels.push(`${r.startingHp} HP`);
    if (r.roundDamage !== 25) labels.push(`-${r.roundDamage} HP/win`);
    if (r.stackDraw2) labels.push('Cascade +2');
    if (r.stackWild4) labels.push('Prism +4 Stack');
    if (r.drawUntilPlayable) labels.push('Endless Draw');
    if (r.circleRotateHands) labels.push('Circle Orbit');
    if (r.starSwapHands) labels.push('Star Swap');
    if (r.jumpIn) labels.push('Shape Flash');
    if (r.forcePlayDrawn) labels.push('Force Play');
    if (r.noWildFinish) labels.push('Shape Finish');
    if (r.mercyRule) labels.push('Prism Mercy 25');
    if (!r.enableGoguCatch) labels.push('Chill GOGU');
    return labels;
  }

  function renderStartMenuUi() {
    const av = document.getElementById('menu-avatar');
    const nm = document.getElementById('menu-player-name');
    const sum = document.getElementById('menu-google-summary');
    const resumeBtn = document.getElementById('btn-menu-resume');
    const rulesPill = document.getElementById('menu-rules-pill');

    if (av) av.innerHTML = Media.renderAvatarHtml(state.prefs.displayName, state.prefs.avatarDataUrl);
    if (nm) nm.textContent = state.prefs.displayName || 'Player 1';
    renderMenuRejoinBanner();
    if (sum) {
      const g = state.googleStatus;
      sum.textContent = g && g.signedIn
        ? `Google: ${g.email} • ${state.activeTheme.name}`
        : `Tap to sign in with Google • ${state.activeTheme.name}`;
    }
    if (rulesPill) rulesPill.textContent = `Rules: ${detectRulePresetName(state.prefs.rules)}`;
    const canResume = Boolean(state.hasActiveMatch && state.publicView && state.publicView.phase === 'playing');
    if (resumeBtn) resumeBtn.classList.toggle('hidden', !canResume);
    const resumeStrip = document.getElementById('menu-resume-strip');
    if (resumeStrip) resumeStrip.classList.toggle('hidden', !canResume);

    document.querySelectorAll('[data-solo-count]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.soloCount) === state.soloPlayerCount);
    });
    document.querySelectorAll('[data-mp-count]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.mpCount) === state.mpPlayerCount);
    });
    const menuBotChk = document.getElementById('chk-menu-bot-fill');
    if (menuBotChk) menuBotChk.checked = state.mpFillWithBots;
    const mpMaxSel = document.getElementById('mp-max-players');
    if (mpMaxSel) mpMaxSel.value = String(state.mpPlayerCount);
    const mpBotChk = document.getElementById('chk-mp-bot-fill');
    if (mpBotChk) mpBotChk.checked = state.mpFillWithBots;
    if (state.currentView === 'solo-setup') renderSoloSetupUi();
  }

  function renderRulesUi() {
    const r = Engine.normalizeRules(state.prefs.rules);
    const presetName = detectRulePresetName(r);
    const menuPill = document.getElementById('menu-rules-pill');
    if (menuPill) menuPill.textContent = `Rules: ${presetName}`;

    const presetGrid = document.getElementById('rule-presets-grid');
    if (presetGrid) {
      presetGrid.innerHTML = '';
      for (const preset of Object.values(C.RULE_PRESETS)) {
        const card = document.createElement('button');
        card.className = `rule-preset-card ${presetName === preset.name ? 'active' : ''}`;
        card.innerHTML = `<strong>${escapeHtml(preset.name)}</strong><span class="muted small" style="margin:0;">${escapeHtml(preset.desc)}</span>`;
        card.addEventListener('click', async () => {
          await updateRules({ ...preset.rules });
          showToast(`Selected "${preset.name}" rule preset!`);
        });
        presetGrid.appendChild(card);
      }
    }

    document.querySelectorAll('[data-hand-size]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.handSize) === r.startingHandSize);
    });

    document.querySelectorAll('[data-starting-hp]').forEach((btn) => {
      const active = Number(btn.dataset.startingHp) === r.startingHp;
      btn.classList.toggle('btn-accent', active);
      btn.classList.toggle('btn-secondary', !active);
      btn.classList.toggle('active', active);
    });
    const hpInput = document.getElementById('input-rule-starting-hp');
    if (hpInput && document.activeElement !== hpInput) {
      hpInput.value = String(r.startingHp);
    }

    document.querySelectorAll('[data-round-damage]').forEach((btn) => {
      const active = Number(btn.dataset.roundDamage) === r.roundDamage;
      btn.classList.toggle('btn-accent', active);
      btn.classList.toggle('btn-secondary', !active);
      btn.classList.toggle('active', active);
    });
    const dmgInput = document.getElementById('input-rule-round-damage');
    if (dmgInput && document.activeElement !== dmgInput) {
      dmgInput.value = String(r.roundDamage);
    }

    const togglesGrid = document.getElementById('rule-toggles-grid');
    if (togglesGrid) {
      togglesGrid.innerHTML = '';
      for (const def of C.RULE_DEFINITIONS) {
        const card = document.createElement('div');
        card.className = 'setting-toggle-card';
        card.innerHTML = `
          <div>
            <strong style="font-size:13px;">${escapeHtml(def.name)}</strong>
            <p class="muted small" style="margin:3px 0 0;">${escapeHtml(def.desc)}</p>
          </div>
          <label class="switch">
            <input type="checkbox" ${r[def.key] ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        `;
        const chk = card.querySelector('input');
        chk.addEventListener('change', () => updateRules({ ...r, [def.key]: chk.checked }));
        togglesGrid.appendChild(card);
      }
    }
  }

  async function updateRules(nextRules) {
    const clean = Engine.normalizeRules(nextRules);
    await saveUserPrefs({ rules: clean });
    if (detectRulePresetName(clean) !== 'Classic Gogu') unlockBadge('RULE_EXPLORER');
    if (state.mp.ws && state.mp.ws.readyState === 1 && state.mp.roomCode && state.mp.yourSeat === state.mp.hostSeat) {
      state.mp.ws.send(JSON.stringify({ type: 'set_room_options', rules: clean }));
    }
    renderRulesUi();
    renderLobbyUi();
  }

  // ========================
  // USER PREFS & GOOGLE ACCOUNT
  // ========================
  async function loadUserPrefs() {
    const loaded = await Storage.get('kv', 'user_prefs_v1');
    if (loaded && typeof loaded === 'object') {
      state.prefs = { ...state.prefs, ...loaded, rules: Engine.normalizeRules(loaded.rules) };
    }
    if (!state.prefs.avatarDataUrl) {
      state.prefs.avatarDataUrl = Media.AVATAR_PRESETS[0].url;
    }
    syncPrefsToUi();
  }

  async function saveUserPrefs(patch) {
    state.prefs = { ...state.prefs, ...(patch || {}) };
    state.prefs.rules = Engine.normalizeRules(state.prefs.rules);
    await Storage.set('kv', 'user_prefs_v1', state.prefs);
    syncPrefsToUi();
  }

  function syncPrefsToUi() {
    const allow = Boolean(state.prefs.allowSharedContent);
    const pill = document.getElementById('btn-shared-toggle-pill');
    if (pill) {
      pill.textContent = allow ? 'Shared: ON' : 'Shared: OFF';
      pill.classList.toggle('on', allow);
      pill.classList.toggle('off', !allow);
    }
    const chkProfile = document.getElementById('chk-allow-shared-content');
    if (chkProfile) chkProfile.checked = allow;
    const chkLobby = document.getElementById('chk-show-peer-themes');
    if (chkLobby) chkLobby.checked = allow;
    const chkShareMusic = document.getElementById('chk-share-my-music');
    if (chkShareMusic) chkShareMusic.checked = Boolean(state.prefs.shareMyMusic);
    const chkAcidJazz = document.getElementById('chk-menu-acid-jazz');
    if (chkAcidJazz) chkAcidJazz.checked = state.prefs.menuMusicEnabled !== false;

    const volPct = Math.round((state.prefs.musicVolume ?? 0.45) * 100);
    const volSlider = document.getElementById('music-volume-slider');
    const volVal = document.getElementById('music-volume-val');
    if (volSlider) volSlider.value = String(volPct);
    if (volVal) volVal.textContent = `${volPct}%`;

    const audio = document.getElementById('gogu-music-audio');
    if (audio) {
      audio.volume = state.prefs.musicMuted ? 0 : (state.prefs.musicVolume ?? 0.45);
      audio.muted = Boolean(state.prefs.musicMuted);
    }
    if (window.GoguAcidJazz) {
      window.GoguAcidJazz.setVolume(state.prefs.musicVolume ?? 0.45);
      window.GoguAcidJazz.setMuted(Boolean(state.prefs.musicMuted));
      window.GoguAcidJazz.setEnabled(state.prefs.menuMusicEnabled !== false);
    }
    if (typeof syncMenuAcidJazz === 'function') syncMenuAcidJazz();
    const muteBtn = document.getElementById('btn-music-mute');
    if (muteBtn) muteBtn.textContent = state.prefs.musicMuted ? 'Unmute' : 'Mute';

    const mpName = document.getElementById('mp-player-name');
    const profName = document.getElementById('profile-name-input');
    if (mpName && mpName.value !== state.prefs.displayName) mpName.value = state.prefs.displayName;
    if (profName && profName.value !== state.prefs.displayName) profName.value = state.prefs.displayName;

    renderProfileAvatarUi();
    renderStartMenuUi();
    renderRulesUi();
  }

  async function setAllowSharedContent(allow, markAsked = true) {
    await saveUserPrefs({
      allowSharedContent: Boolean(allow),
      sharedContentAsked: markAsked ? true : state.prefs.sharedContentAsked,
    });
    if (!allow && state.currentAudioSource && state.currentAudioSource.isPeer) {
      stopMusicPlayback();
      showToast('Shared content turned OFF — stopped shared peer music.');
    } else if (allow) {
      showToast('Shared content ON — showing peer themes, music & profile photos.');
      if (state.mp.roomCode) {
        syncPeerThemesFromIndex(state.mp.seatThemeIndex);
        syncPeerMusicFromIndex(state.mp.seatMusicIndex, state.mp.activeMusicSeat);
      }
    } else {
      showToast('Shared content OFF — showing only your own content.');
    }
    renderTable();
    renderLobbyUi();
    renderRoomMusicList();
    renderChatMessages();
  }

  function renderProfileAvatarUi() {
    const preview = document.getElementById('profile-avatar-preview');
    if (preview) preview.innerHTML = Media.renderAvatarHtml(state.prefs.displayName, state.prefs.avatarDataUrl);
    const selfAv = document.getElementById('self-avatar');
    if (selfAv) selfAv.innerHTML = Media.renderAvatarHtml(state.prefs.displayName, state.prefs.avatarDataUrl);

    const presetRow = document.getElementById('avatar-preset-row');
    if (presetRow) {
      presetRow.innerHTML = '';
      for (const preset of Media.AVATAR_PRESETS) {
        const btn = document.createElement('button');
        btn.className = `avatar-preset-btn ${state.prefs.avatarDataUrl === preset.url ? 'active' : ''}`;
        btn.title = preset.label;
        btn.innerHTML = `<img src="${preset.url}" alt="${preset.label}" class="avatar-img" />`;
        btn.addEventListener('click', async () => {
          await saveUserPrefs({ avatarDataUrl: preset.url });
          pushProfileToRoom();
          renderTable();
          renderLobbyUi();
          showToast(`Equipped "${preset.label}" gamer photo!`);
        });
        presetRow.appendChild(btn);
      }
    }
  }

  function pushProfileToRoom() {
    if (state.mp.ws && state.mp.ws.readyState === 1 && state.mp.roomCode) {
      state.mp.ws.send(JSON.stringify({
        type: 'set_profile',
        name: state.prefs.displayName,
        avatar: state.prefs.avatarDataUrl,
        cardEffect: state.prefs.cardEffect || 'none',
      }));
    }
    if (state.mode === 'solo' && state.soloGame && state.soloGame.players[0]) {
      state.soloGame.players[0].name = state.prefs.displayName;
      state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
    }
  }

  function renderGoogleView() {
    const g = state.googleStatus;
    if (!g) return;

    const pill = document.getElementById('google-pill');
    if (pill) {
      pill.textContent = g.signedIn ? `Google: ${g.name}` : 'Google: Sign In';
    }

    const details = document.getElementById('google-details-box');
    if (details) {
      details.innerHTML = `
        <div class="account-kv"><span>Account Status</span><strong>${escapeHtml(g.mode)}</strong></div>
        <div class="account-kv"><span>Google Email</span><strong>${escapeHtml(g.email || 'Not signed in')}</strong></div>
        <div class="account-kv"><span>Profile Name</span><strong>${escapeHtml(g.name || state.prefs.displayName)}</strong></div>
        <div class="account-kv"><span>Google Player ID</span><strong>${escapeHtml(g.googleId)}</strong></div>
      `;
    }

    const signoutBtn = document.getElementById('btn-google-signout');
    if (signoutBtn) signoutBtn.classList.toggle('hidden', !g.signedIn);

    const cidInput = document.getElementById('input-google-client-id');
    if (cidInput && !cidInput.value && g.clientId) cidInput.value = g.clientId;
    const emInput = document.getElementById('input-google-email');
    if (emInput && !emInput.value && g.email) emInput.value = g.email;
    const nmInput = document.getElementById('input-google-name');
    if (nmInput && !nmInput.value && g.name) nmInput.value = g.name;

    const statsGrid = document.getElementById('google-stats-grid');
    if (statsGrid) {
      statsGrid.innerHTML = `
        <div class="stat-box"><strong>${g.stats.wins || 0}</strong><span>Matches Won</span></div>
        <div class="stat-box"><strong>${g.stats.gamesPlayed || 0}</strong><span>Matches Played</span></div>
        <div class="stat-box"><strong>${g.stats.goguCalls || 0}</strong><span>GOGU! Calls</span></div>
        <div class="stat-box"><strong>${g.stats.catches || 0}</strong><span>Opponents Caught</span></div>
      `;
    }

    const achList = document.getElementById('achievements-list');
    if (achList) {
      achList.innerHTML = '';
      for (const ach of g.achievements) {
        const row = document.createElement('div');
        row.className = `ach-row ${ach.unlocked ? 'unlocked' : ''}`;
        row.innerHTML = `
          <div class="ach-icon">${ach.unlocked ? '★' : '🔒'}</div>
          <div>
            <strong>${ach.title}</strong>
            <div class="muted small" style="margin:0;">${ach.desc}</div>
          </div>
        `;
        achList.appendChild(row);
      }
    }
    renderStartMenuUi();
    renderNotificationPermissionUi();
  }

  function renderNotificationPermissionUi() {
    const statusEl = document.getElementById('notif-permission-status');
    const enableBtn = document.getElementById('btn-enable-badge-notifs');
    if (!statusEl || !enableBtn || !Notifs) return;
    const granted = Notifs.checkPermissionGranted();
    statusEl.textContent = granted
      ? 'Official Android badge notifications & app icon dots are ENABLED.'
      : 'Enable official Android notifications & app icon badge dots for unlocked badges.';
    enableBtn.textContent = granted ? 'Notifications ON ✓' : 'Enable Notifications';
    enableBtn.classList.toggle('btn-accent', !granted);
    enableBtn.classList.toggle('btn-secondary', granted);
  }

  async function applySignedInGoogleProfile(status) {
    state.googleStatus = status;
    const patch = {};
    if (status.name) patch.displayName = status.name;
    if (status.picture) patch.avatarDataUrl = status.picture;
    if (Object.keys(patch).length > 0) {
      await saveUserPrefs(patch);
      pushProfileToRoom();
    }
    renderGoogleView();
    renderTable();
    renderLobbyUi();
  }

  async function unlockBadge(id) {
    const res = await GoogleAcct.unlockAchievement(id);
    if (res && res.newlyUnlocked && res.achievement) {
      Sfx.goguCall();
      const unlockedEffectsCount = Fx ? Fx.CARD_EFFECTS.filter((f) => f.unlockAchievement === id).length : 0;
      const unlockedThemesCount = Themes ? Themes.PRESET_THEMES.filter((t) => t.unlockAchievement === id).length : 0;
      const rewardParts = [];
      if (unlockedThemesCount) rewardParts.push(`${unlockedThemesCount} Themes`);
      if (unlockedEffectsCount) rewardParts.push(`${unlockedEffectsCount} Card Effects`);
      const fxNote = rewardParts.length ? ` Unlocked ${rewardParts.join(' & ')}!` : '';
      if (Notifs) {
        Notifs.notifyBadgeUnlocked(res.achievement.title, `${res.achievement.desc}${fxNote}`);
      } else {
        showToast(`Google Badge Unlocked: ${res.achievement.title}!${fxNote}`);
      }
      state.googleStatus = GoogleAcct.getStatus();
      renderGoogleView();
      if (effectsMenuController) effectsMenuController.render();
      if (studioController) studioController.renderStudio();
      renderWaitingThemePickers();
      if (id !== 'CARD_COLLECTOR' && getUnlockedAchievementSet().size >= 6) {
        await unlockBadge('CARD_COLLECTOR');
      }
    }
  }

  async function recordGoogleStat(key, delta = 1) {
    await GoogleAcct.recordStat(key, delta);
    state.googleStatus = GoogleAcct.getStatus();
    renderGoogleView();
  }

  // ========================
  // LEADERBOARD & MATCH HISTORY (IndexedDB)
  // ========================
  function computeLeaderboard(matches, humansOnly) {
    const chronological = matches.slice().reverse();
    const map = new Map();
    for (const match of chronological) {
      for (const p of match.players || []) {
        if (humansOnly && p.isBot) continue;
        const key = `${p.isBot ? 'bot:' : 'human:'}${String(p.name).toLowerCase()}`;
        let row = map.get(key);
        if (!row) {
          row = { name: p.name, isBot: Boolean(p.isBot), avatar: p.avatar || null, wins: 0, losses: 0, matches: 0, totalPoints: 0, currentStreak: 0, bestStreak: 0 };
          map.set(key, row);
        }
        row.matches += 1;
        if (p.avatar) row.avatar = p.avatar;
        if (p.won) {
          row.wins += 1;
          row.totalPoints += Number(match.pointsEarned) || 0;
          row.currentStreak += 1;
          if (row.currentStreak > row.bestStreak) row.bestStreak = row.currentStreak;
        } else {
          row.losses += 1;
          row.currentStreak = 0;
        }
      }
    }
    const rows = Array.from(map.values()).map((r) => ({ ...r, winRate: r.matches > 0 ? Math.round((r.wins / r.matches) * 100) : 0 }));
    rows.sort((a, b) => (b.wins - a.wins) || (b.totalPoints - a.totalPoints) || (b.winRate - a.winRate));
    return rows.map((r, idx) => ({ rank: idx + 1, ...r }));
  }

  async function refreshLeaderboardAndHistory() {
    const saved = await Storage.get('kv', 'match_history_v1');
    state.matchHistory = Array.isArray(saved) ? saved : [];
    state.leaderboardRows = computeLeaderboard(state.matchHistory, state.leaderboardHumansOnly);
    renderLeaderboardView();
  }

  async function recordCompletedMatch(view) {
    if (!view || view.phase !== 'finished' || view.winnerIndex === null) return;
    const winner = view.players[view.winnerIndex];
    const pts = (view.lastAction && view.lastAction.points) || 0;
    const rules = view.rules || state.prefs.rules;
    const record = {
      id: `m-${Date.now()}`,
      playedAt: new Date().toISOString(),
      mode: state.mode,
      roomCode: state.mode === 'multiplayer' ? (state.mp.roomCode || '') : '',
      playerCount: view.players.length,
      turns: view.turnNumber,
      winnerName: winner.name,
      winnerIsBot: Boolean(winner.isBot),
      pointsEarned: pts,
      winningCard: view.winningCard ? `${C.COLOR_META[view.winningCard.color].label} ${C.SYMBOL_MAP[view.winningCard.symbol].label}` : null,
      rulePresetName: detectRulePresetName(rules),
      activeRuleLabels: getActiveRuleShortLabels(rules),
      players: view.players.map((p) => ({
        name: p.name,
        isBot: Boolean(p.isBot),
        won: p.seat === view.winnerIndex,
        eliminated: Boolean(p.eliminated),
        cardsLeft: p.cardCount,
        score: p.score,
        avatar: getAvatarForSeat(p.seat),
      })),
    };
    const next = [record, ...state.matchHistory].slice(0, 200);
    await Storage.set('kv', 'match_history_v1', next);
    if (window.GoguFirebaseLobby && window.GoguFirebaseLobby.recordCloudLeaderboardMatch) {
      window.GoguFirebaseLobby.recordCloudLeaderboardMatch(record);
    }
    await refreshLeaderboardAndHistory();
  }

  function renderLeaderboardView() {
    const lbWrap = document.getElementById('leaderboard-table-wrap');
    const histWrap = document.getElementById('match-history-list');
    const histCount = document.getElementById('history-count');
    const clearBtn = document.getElementById('btn-clear-history');
    const allBtn = document.getElementById('btn-lb-all');
    const humBtn = document.getElementById('btn-lb-humans');

    if (allBtn && humBtn) {
      allBtn.className = `btn btn-xs ${state.leaderboardHumansOnly ? 'btn-secondary' : 'btn-accent'}`;
      humBtn.className = `btn btn-xs ${state.leaderboardHumansOnly ? 'btn-accent' : 'btn-secondary'}`;
    }

    if (lbWrap) {
      if (!state.leaderboardRows.length) {
        lbWrap.innerHTML = '<div class="empty-downloaded muted small">No completed matches yet. Finish a game to rank on the Leaderboard!</div>';
      } else {
        lbWrap.innerHTML = '';
        for (const r of state.leaderboardRows) {
          const medal = r.rank === 1 ? '🥇' : (r.rank === 2 ? '🥈' : (r.rank === 3 ? '🥉' : `#${r.rank}`));
          const row = document.createElement('div');
          row.className = `lb-row ${r.rank === 1 ? 'rank-1' : ''}`;
          row.innerHTML = `
            <div class="lb-rank">${medal}</div>
            <div class="avatar-sm">${Media.renderAvatarHtml(r.name, r.avatar)}</div>
            <div class="lb-player">
              <strong>${escapeHtml(r.name)}</strong>
              <span class="muted small">${r.isBot ? 'AI Bot' : 'Human'} • Streak: ${r.currentStreak} (Best ${r.bestStreak})</span>
            </div>
            <div class="lb-stats">
              <div class="lb-stat-col"><strong>${r.wins}-${r.losses}</strong><span>W-L</span></div>
              <div class="lb-stat-col"><strong>${r.winRate}%</strong><span>Win %</span></div>
              <div class="lb-stat-col"><strong>${r.totalPoints}</strong><span>Pts</span></div>
            </div>
          `;
          lbWrap.appendChild(row);
        }
      }
    }

    if (histCount) histCount.textContent = String(state.matchHistory.length);
    if (clearBtn) clearBtn.classList.toggle('hidden', state.matchHistory.length === 0);

    if (histWrap) {
      if (!state.matchHistory.length) {
        histWrap.innerHTML = '<div class="empty-downloaded muted small">No match history recorded yet.</div>';
      } else {
        histWrap.innerHTML = '';
        for (const m of state.matchHistory) {
          const when = m.playedAt ? new Date(m.playedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
          const modeLabel = m.mode === 'multiplayer' ? `Lobby ${m.roomCode || ''}` : `Solo ${m.playerCount}P`;
          const card = document.createElement('div');
          card.className = 'history-card';
          const badgesHtml = (m.activeRuleLabels || []).map((lbl) => `<span class="rule-mini-badge">${escapeHtml(lbl)}</span>`).join('');
          const playersHtml = (m.players || []).map((p) => `<span>${p.won ? '★ ' : (p.eliminated ? '☠ ' : '')}${escapeHtml(p.name)} (${p.cardsLeft} left)</span>`).join(' • ');
          card.innerHTML = `
            <div class="history-top">
              <div class="history-winner">★ ${escapeHtml(m.winnerName)} won (+${m.pointsEarned} pts)</div>
              <span class="muted small" style="margin:0;">${when}</span>
            </div>
            <div class="muted small" style="margin:0;">${escapeHtml(modeLabel)} • ${m.turns} turns • ${escapeHtml(m.rulePresetName || 'Classic Gogu')}${m.winningCard ? ` • Last: ${escapeHtml(m.winningCard)}` : ''}</div>
            ${badgesHtml ? `<div class="history-badges">${badgesHtml}</div>` : ''}
            <div class="history-players">${playersHtml}</div>
          `;
          histWrap.appendChild(card);
        }
      }
    }
  }

  // ========================
  // CUSTOM MUSIC (IndexedDB)
  // ========================
  async function loadMyMusicTracks() {
    const saved = await Storage.get('kv', 'music_index_v1');
    state.myMusicTracks = Array.isArray(saved) ? saved : [];
    renderMyMusicList();
    if (state.prefs.activeTrackId && !state.currentAudioSource) {
      const found = state.myMusicTracks.find((t) => t.id === state.prefs.activeTrackId);
      if (found) {
        const dataUrl = await Storage.get('music', found.id);
        if (dataUrl) setAudioSource({ id: found.id, name: found.name, ownerName: 'You', isPeer: false, dataUrl }, false);
      }
    }
  }

  async function uploadCustomMusicFile(file) {
    try {
      const { name, dataUrl } = await Media.readAudioFile(file);
      const id = `trk-${Date.now()}`;
      const track = { id, hash: id, name, fromPlayer: state.prefs.displayName, sizeBytes: dataUrl.length, addedAt: new Date().toISOString() };
      await Storage.set('music', id, dataUrl);
      state.myMusicTracks.unshift(track);
      await Storage.set('kv', 'music_index_v1', state.myMusicTracks);
      await saveUserPrefs({ activeTrackId: id });
      setAudioSource({ id, name, ownerName: 'You', isPeer: false, dataUrl }, true);
      renderMyMusicList();
      if (state.prefs.shareMyMusic) pushMyMusicToRoom();
      unlockBadge('MUSIC_DJ');
      showToast(`Uploaded & playing "${name}"!`);
    } catch (err) {
      showToast(err.message || 'Failed to upload music file.');
    }
  }

  async function removeMyMusicTrack(trackId) {
    await Storage.del('music', trackId);
    state.myMusicTracks = state.myMusicTracks.filter((t) => t.id !== trackId);
    await Storage.set('kv', 'music_index_v1', state.myMusicTracks);
    if (state.currentAudioSource && state.currentAudioSource.id === trackId) {
      stopMusicPlayback();
      state.currentAudioSource = null;
      updateMusicPlayerUi();
    }
    renderMyMusicList();
    showToast('Removed music track.');
  }

  function isSpotifyPlayingVisible() {
    const dock = document.getElementById('spotify-mini-dock');
    return Boolean(dock && !dock.classList.contains('hidden'));
  }

  function syncMenuAcidJazz() {
    const jazz = window.GoguAcidJazz;
    if (!jazz) return;
    const menuOn = state.prefs.menuMusicEnabled !== false;
    const muted = Boolean(state.prefs.musicMuted);
    jazz.setVolume(state.prefs.musicVolume ?? 0.45);
    jazz.setMuted(muted);
    jazz.setEnabled(menuOn);
    const hasLobbyMatchPlaylist = (
      state.currentView === 'table'
      && Array.isArray(state.activeMatchPlaylist)
      && state.activeMatchPlaylist.length > 0
    );
    const hasCustomMusic = Boolean(
      state.currentAudioSource
      || state.isMusicPlaying
      || isSpotifyPlayingVisible()
      || hasLobbyMatchPlaylist
    );
    const shouldPlay = (
      state.userAudioUnlocked === true
      && menuOn
      && !muted
      && !hasCustomMusic
    );
    if (shouldPlay) {
      jazz.setMode(state.currentView === 'table' ? 'table' : 'menu');
      jazz.start();
    } else if (jazz.isPlaying) {
      jazz.stop();
    }
    updateMusicPlayerUi();
  }

  function switchToAcidJazzMenuMusic() {
    const audio = document.getElementById('gogu-music-audio');
    if (audio) { audio.pause(); audio.currentTime = 0; audio.src = ''; }
    state.currentAudioSource = null;
    state.isMusicPlaying = false;
    state.userAudioUnlocked = true;
    saveUserPrefs({ menuMusicEnabled: true, musicMuted: false });
    if (window.GoguAcidJazz) {
      window.GoguAcidJazz.setEnabled(true);
      window.GoguAcidJazz.setMuted(false);
      window.GoguAcidJazz.setVolume(state.prefs.musicVolume ?? 0.45);
      window.GoguAcidJazz.start();
    }
    updateMusicPlayerUi();
    showToast('🎷 Switched to Gogu Acid Jazz Menu Music!');
  }

  function setAudioSource(source, autoplay) {
    const audio = document.getElementById('gogu-music-audio');
    if (!audio) return;
    if (source && window.GoguAcidJazz) window.GoguAcidJazz.stop();
    state.currentAudioSource = source;
    audio.src = source ? source.dataUrl : '';
    audio.volume = state.prefs.musicMuted ? 0 : (state.prefs.musicVolume ?? 0.45);
    audio.muted = Boolean(state.prefs.musicMuted);
    if (autoplay && source && !state.prefs.musicMuted) {
      audio.play().then(() => { state.isMusicPlaying = true; updateMusicPlayerUi(); }).catch(() => { state.isMusicPlaying = false; updateMusicPlayerUi(); });
    } else {
      audio.pause();
      state.isMusicPlaying = false;
      updateMusicPlayerUi();
    }
  }

  function togglePlayPauseMusic() {
    state.userAudioUnlocked = true;
    const audio = document.getElementById('gogu-music-audio');
    if (!state.currentAudioSource) {
      const jazz = window.GoguAcidJazz;
      if (!jazz) return showToast('Upload a music track in Music first!');
      if (jazz.isPlaying) {
        jazz.stop();
        saveUserPrefs({ menuMusicEnabled: false });
        showToast('Acid Jazz Menu Music turned OFF.');
      } else {
        saveUserPrefs({ menuMusicEnabled: true, musicMuted: false });
        jazz.setEnabled(true);
        jazz.setMuted(false);
        jazz.setVolume(state.prefs.musicVolume ?? 0.45);
        jazz.start();
        showToast('🎷 Playing Gogu Acid Jazz Menu Music!');
      }
      updateMusicPlayerUi();
      return;
    }
    if (!audio) return;
    if (audio.paused) {
      if (window.GoguAcidJazz) window.GoguAcidJazz.stop();
      audio.play().then(() => { state.isMusicPlaying = true; updateMusicPlayerUi(); }).catch(() => showToast('Tap Play again to start audio.'));
    } else {
      audio.pause();
      state.isMusicPlaying = false;
      updateMusicPlayerUi();
    }
  }

  function stopMusicPlayback() {
    const audio = document.getElementById('gogu-music-audio');
    if (audio) { audio.pause(); audio.currentTime = 0; }
    state.isMusicPlaying = false;
    updateMusicPlayerUi();
  }

  function updateMusicPlayerUi() {
    const titleEl = document.getElementById('music-now-title');
    const playBtn = document.getElementById('btn-music-play-pause');
    const topBtn = document.getElementById('btn-topbar-music');
    const chip = document.getElementById('now-playing-chip');
    const src = state.currentAudioSource;
    const jazzOn = Boolean(window.GoguAcidJazz && window.GoguAcidJazz.isPlaying);
    const anyPlaying = state.isMusicPlaying || jazzOn;
    if (titleEl) {
      if (src) {
        titleEl.textContent = `${src.name} (${src.isPeer ? `Shared by ${src.ownerName}` : 'Your Track'})`;
      } else if (jazzOn) {
        titleEl.textContent = window.GoguAcidJazz.getModeLabel ? window.GoguAcidJazz.getModeLabel() : '🎷 Gogu Acid Jazz Lounge';
      } else {
        titleEl.textContent = state.prefs.menuMusicEnabled !== false ? '🎷 Gogu Acid Jazz (Ready — tap Play)' : 'Music Off';
      }
    }
    if (playBtn) { playBtn.disabled = false; playBtn.textContent = anyPlaying ? 'Pause' : 'Play'; }
    if (topBtn) topBtn.textContent = anyPlaying ? '⏸' : '♫';
    if (chip) {
      const showJazzChip = !src && jazzOn;
      chip.classList.toggle('hidden', !src && !showJazzChip);
      if (src) {
        chip.textContent = `♫ ${src.name}${src.isPeer ? ` (${src.ownerName})` : ''}${state.isMusicPlaying ? '' : ' • Paused'}`;
      } else if (showJazzChip) {
        chip.textContent = window.GoguAcidJazz.mode === 'table' ? '🎷 Tabletop Jazz' : '🎷 Acid Jazz';
      }
    }
    renderMyMusicList();
  }

  function renderMyMusicList() {
    renderPlaylistTrackSelects();
    const list = document.getElementById('my-music-list');
    const count = document.getElementById('my-music-count');
    if (!list || !count) return;
    count.textContent = String(state.myMusicTracks.length);
    if (!state.myMusicTracks.length) {
      list.innerHTML = '<div class="empty-downloaded muted small">No custom music uploaded yet.</div>';
      return;
    }
    list.innerHTML = '';
    for (const track of state.myMusicTracks) {
      const isCurrent = state.currentAudioSource && state.currentAudioSource.id === track.id;
      const row = document.createElement('div');
      row.className = `music-item ${isCurrent ? 'active-track' : ''}`;
      row.innerHTML = `<div style="min-width:0;flex:1;"><strong style="font-size:13px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(track.name)}</strong><span class="muted small">${formatBytes(track.sizeBytes)}</span></div>`;
      const btns = document.createElement('div');
      btns.className = 'btn-row';
      const playBtn = document.createElement('button');
      playBtn.className = 'btn btn-xs btn-primary';
      playBtn.textContent = isCurrent && state.isMusicPlaying ? 'Pause' : 'Play';
      playBtn.addEventListener('click', async () => {
        if (isCurrent) return togglePlayPauseMusic();
        const dataUrl = await Storage.get('music', track.id);
        if (!dataUrl) return showToast('Could not read track audio.');
        await saveUserPrefs({ activeTrackId: track.id });
        setAudioSource({ id: track.id, name: track.name, ownerName: 'You', isPeer: false, dataUrl }, true);
        if (state.prefs.shareMyMusic) pushMyMusicToRoom();
      });
      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-xs btn-danger';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => removeMyMusicTrack(track.id));
      btns.appendChild(playBtn);
      btns.appendChild(delBtn);
      row.appendChild(btns);
      list.appendChild(row);
    }
  }

  function pushMyMusicToRoom() {
    if (!state.mp.ws || state.mp.ws.readyState !== 1 || !state.mp.roomCode) return;
    if (!state.prefs.shareMyMusic) {
      state.mp.ws.send(JSON.stringify({ type: 'set_seat_music', music: null }));
      return;
    }
    if (state.currentAudioSource && !state.currentAudioSource.isPeer && state.currentAudioSource.dataUrl) {
      state.mp.ws.send(JSON.stringify({ type: 'set_seat_music', music: { name: state.currentAudioSource.name, dataUrl: state.currentAudioSource.dataUrl } }));
    }
  }

  function syncPeerMusicFromIndex(seatMusicIndex, activeMusicSeat) {
    state.mp.seatMusicIndex = Array.isArray(seatMusicIndex) ? seatMusicIndex : [null, null, null, null];
    state.mp.activeMusicSeat = activeMusicSeat ?? null;
    renderRoomMusicList();
    if (!state.prefs.allowSharedContent || activeMusicSeat === null || activeMusicSeat === state.mp.yourSeat) return;
    const meta = state.mp.seatMusicIndex[activeMusicSeat];
    if (!meta || !meta.hash) return;
    if (state.peerMusicByHash[meta.hash]) {
      const c = state.peerMusicByHash[meta.hash];
      if (!state.currentAudioSource || state.currentAudioSource.id !== meta.hash) {
        setAudioSource({ id: meta.hash, name: c.name, ownerName: c.ownerName, isPeer: true, dataUrl: c.dataUrl }, true);
      }
      return;
    }
    if (!state.downloadingMusicHashes.has(meta.hash) && state.mp.ws && state.mp.ws.readyState === 1) {
      state.downloadingMusicHashes.add(meta.hash);
      state.mp.ws.send(JSON.stringify({ type: 'request_seat_music', seat: activeMusicSeat, hash: meta.hash }));
    }
  }

  function handleDownloadedSeatMusic(msg) {
    const { hash, music } = msg;
    if (hash) state.downloadingMusicHashes.delete(hash);
    if (!music || !hash || !state.prefs.allowSharedContent) return;
    state.peerMusicByHash[hash] = music;
    setAudioSource({ id: hash, name: music.name, ownerName: music.ownerName, isPeer: true, dataUrl: music.dataUrl }, true);
    renderRoomMusicList();
    showToast(`Playing shared music "${music.name}" from ${music.ownerName}!`);
  }

  function renderRoomMusicList() {
    const wrap = document.getElementById('room-music-list');
    if (!wrap) return;
    if (!state.mp.roomCode) {
      wrap.innerHTML = '<div class="empty-downloaded muted small">Join or host a lobby to see shared music from other players.</div>';
      return;
    }
    if (!state.prefs.allowSharedContent) {
      wrap.innerHTML = '<div class="empty-downloaded muted small">Shared content is OFF. Enable Allow Shared Content to hear shared music.</div>';
      return;
    }
    const entries = (state.mp.seatMusicIndex || []).filter(Boolean);
    if (!entries.length) {
      wrap.innerHTML = '<div class="empty-downloaded muted small">No players are sharing music in this room yet.</div>';
      return;
    }
    wrap.innerHTML = '';
    for (const item of entries) {
      const isMe = item.seat === state.mp.yourSeat;
      const row = document.createElement('div');
      row.className = 'music-item';
      row.innerHTML = `<div style="min-width:0;flex:1;"><strong style="font-size:13px;display:block;">♫ ${escapeHtml(item.name)}</strong><span class="muted small">Shared by ${escapeHtml(item.ownerName)}${isMe ? ' (You)' : ''}</span></div>`;
      if (!isMe) {
        const listenBtn = document.createElement('button');
        listenBtn.className = 'btn btn-xs btn-accent';
        listenBtn.textContent = 'Listen';
        listenBtn.addEventListener('click', () => {
          const cached = state.peerMusicByHash[item.hash];
          if (cached) setAudioSource({ id: item.hash, name: cached.name, ownerName: cached.ownerName, isPeer: true, dataUrl: cached.dataUrl }, true);
          else if (state.mp.ws && state.mp.ws.readyState === 1) state.mp.ws.send(JSON.stringify({ type: 'request_seat_music', seat: item.seat, hash: item.hash }));
        });
        row.appendChild(listenBtn);
      }
      wrap.appendChild(row);
    }
  }

  // ========================
  // DOWNLOADED PEER THEMES (IndexedDB)
  // ========================
  async function refreshDownloadedThemesList() {
    const saved = await Storage.get('kv', 'downloaded_themes_index_v1');
    state.downloadedThemesList = Array.isArray(saved) ? saved : [];
    renderDownloadedThemesList();
  }

  async function loadCachedDownloadedTheme(hash) {
    if (!hash) return null;
    if (state.sessionThemesByHash[hash]) return state.sessionThemesByHash[hash];
    const stored = await Storage.get('downloadedThemes', hash);
    if (stored) {
      const check = Themes.validateThemePack(stored);
      if (check.ok) {
        state.sessionThemesByHash[hash] = check.theme;
        return check.theme;
      }
    }
    return null;
  }

  async function saveDownloadedTheme(hash, theme, fromPlayer, roomCode) {
    if (!hash || !theme) return;
    state.sessionThemesByHash[hash] = theme;
    await Storage.set('downloadedThemes', hash, theme);
    const list = state.downloadedThemesList.slice();
    const now = new Date().toISOString();
    const idx = list.findIndex((e) => e.hash === hash);
    const meta = {
      hash,
      name: theme.name,
      fromPlayer: String(fromPlayer || theme.author || 'Other Player').slice(0, 32),
      roomCode: roomCode || '',
      imageCount: Themes.countCustomImages(theme),
      sizeBytes: JSON.stringify(theme).length,
      cardBackPreview: (theme.images && theme.images.cardBack) || null,
      cardBackStyle: theme.cardBackStyle,
      downloadedAt: idx >= 0 ? list[idx].downloadedAt : now,
      lastSeenAt: now,
    };
    if (idx >= 0) list[idx] = meta;
    else list.unshift(meta);
    state.downloadedThemesList = list;
    await Storage.set('kv', 'downloaded_themes_index_v1', list);
    renderDownloadedThemesList();
  }

  async function removeDownloadedTheme(hash) {
    delete state.sessionThemesByHash[hash];
    await Storage.del('downloadedThemes', hash);
    state.downloadedThemesList = state.downloadedThemesList.filter((e) => e.hash !== hash);
    await Storage.set('kv', 'downloaded_themes_index_v1', state.downloadedThemesList);
    renderDownloadedThemesList();
    showToast('Removed downloaded theme.');
  }

  async function clearAllDownloadedThemes() {
    state.sessionThemesByHash = {};
    await Storage.clearStore('downloadedThemes');
    state.downloadedThemesList = [];
    await Storage.set('kv', 'downloaded_themes_index_v1', []);
    renderDownloadedThemesList();
    showToast('Cleared all downloaded peer themes.');
  }

  function renderDownloadedThemesList() {
    const listEl = document.getElementById('downloaded-themes-list');
    const countEl = document.getElementById('downloaded-themes-count');
    const clearBtn = document.getElementById('btn-clear-downloaded');
    if (!listEl || !countEl) return;
    const items = state.downloadedThemesList || [];
    countEl.textContent = String(items.length);
    if (clearBtn) clearBtn.classList.toggle('hidden', items.length === 0);
    if (!items.length) {
      listEl.innerHTML = '<div class="empty-downloaded muted small">No peer themes downloaded yet.</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'downloaded-item';
      const thumb = document.createElement('div');
      thumb.className = 'downloaded-thumb';
      if (item.cardBackPreview) thumb.style.backgroundImage = `url("${item.cardBackPreview}")`;
      else { thumb.style.background = item.cardBackStyle || Themes.PRESET_THEMES[0].cardBackStyle; thumb.textContent = 'G'; }
      const info = document.createElement('div');
      info.className = 'downloaded-info';
      info.innerHTML = `<strong>${escapeHtml(item.name)}</strong><div class="downloaded-meta">From ${escapeHtml(item.fromPlayer)} • ${item.imageCount || 0} imgs</div>`;
      const actions = document.createElement('div');
      actions.className = 'btn-row';
      const btnPreview = document.createElement('button');
      btnPreview.className = 'btn btn-xs btn-secondary';
      btnPreview.textContent = 'Preview';
      btnPreview.addEventListener('click', async () => {
        const full = await loadCachedDownloadedTheme(item.hash);
        if (full) openPeerThemePreview(item.fromPlayer, full);
      });
      const btnUse = document.createElement('button');
      btnUse.className = 'btn btn-xs btn-primary';
      btnUse.textContent = 'Use';
      btnUse.addEventListener('click', async () => {
        const full = await loadCachedDownloadedTheme(item.hash);
        if (full && studioController) {
          const copy = Themes.cloneTheme(full);
          copy.builtin = false;
          await studioController.addImportedTheme(copy);
        }
      });
      const btnRm = document.createElement('button');
      btnRm.className = 'btn btn-xs btn-danger';
      btnRm.textContent = '×';
      btnRm.addEventListener('click', () => removeDownloadedTheme(item.hash));
      actions.appendChild(btnPreview);
      actions.appendChild(btnUse);
      actions.appendChild(btnRm);
      row.appendChild(thumb);
      row.appendChild(info);
      row.appendChild(actions);
      listEl.appendChild(row);
    }
  }

  async function syncPeerThemesFromIndex(seatThemeIndex) {
    if (!Array.isArray(seatThemeIndex)) return;
    state.mp.seatThemeIndex = seatThemeIndex;
    if (!state.prefs.allowSharedContent) {
      renderLobbyUi();
      if (state.mode === 'multiplayer' && state.publicView) renderTable();
      return;
    }
    for (let seatIdx = 0; seatIdx < C.MAX_PLAYERS; seatIdx++) {
      const meta = seatThemeIndex[seatIdx];
      if (seatIdx === state.mp.yourSeat) {
        state.seatThemes[seatIdx] = state.activeTheme;
        state.seatThemeStatus[seatIdx] = 'local';
        continue;
      }
      if (!meta || !meta.hash) {
        state.seatThemes[seatIdx] = null;
        state.seatThemeStatus[seatIdx] = 'bot';
        continue;
      }
      const cached = await loadCachedDownloadedTheme(meta.hash);
      if (cached) {
        state.seatThemes[seatIdx] = cached;
        state.seatThemeStatus[seatIdx] = 'synced';
        continue;
      }
      state.seatThemeStatus[seatIdx] = 'downloading';
      if (!state.downloadingHashes.has(meta.hash) && state.mp.ws && state.mp.ws.readyState === 1) {
        state.downloadingHashes.add(meta.hash);
        state.mp.ws.send(JSON.stringify({ type: 'request_seat_theme', seat: seatIdx, hash: meta.hash }));
      }
    }
    renderLobbyUi();
    if (state.mode === 'multiplayer' && state.publicView) renderTable();
  }

  async function handleDownloadedSeatTheme(msg) {
    const { seat, hash, theme } = msg;
    if (hash) state.downloadingHashes.delete(hash);
    if (!theme || !hash || !state.prefs.allowSharedContent) return;
    const validated = Themes.validateThemePack(theme);
    if (!validated.ok) return;
    const seatObj = state.mp.seats && state.mp.seats[seat];
    const ownerName = seatObj ? seatObj.name : `Player ${seat + 1}`;
    await saveDownloadedTheme(hash, validated.theme, ownerName, state.mp.roomCode);
    state.seatThemes[seat] = validated.theme;
    state.seatThemeStatus[seat] = 'synced';
    showToast(`Downloaded ${ownerName}'s theme "${validated.theme.name}"!`);
    renderLobbyUi();
    if (state.mode === 'multiplayer' && state.publicView) renderTable();
  }

  function pushMyThemeToRoom() {
    if (state.mp.ws && state.mp.ws.readyState === 1 && state.mp.roomCode) {
      state.mp.ws.send(JSON.stringify({ type: 'set_seat_theme', theme: state.activeTheme }));
      if (state.mp.yourSeat !== null) state.seatThemes[state.mp.yourSeat] = state.activeTheme;
    }
  }

  function openPeerThemePreview(ownerName, theme) {
    if (!theme) return;
    inspectedPeerTheme = theme;
    document.getElementById('peer-theme-title').textContent = `${ownerName}'s Theme — ${theme.name}`;
    document.getElementById('peer-theme-subtitle').textContent = `Saved in Downloaded from Players (${Themes.countCustomImages(theme)} custom images).`;
    const mat = document.getElementById('peer-theme-preview-mat');
    const wrap = document.getElementById('peer-theme-preview-cards');
    Renderer.applyTableMatStyle(mat, theme);
    wrap.innerHTML = '';
    wrap.appendChild(Renderer.renderCardBackElement(theme));
    for (const s of [
      { id: 'pv1', color: 'crimson', kind: 'shape', symbol: 'star' },
      { id: 'pv2', color: 'cobalt', kind: 'shape', symbol: 'triangle' },
      { id: 'pv3', color: 'emerald', kind: 'shape', symbol: 'hexagon' },
      { id: 'pv4', color: 'wild', kind: 'wild', symbol: 'wild4' },
    ]) wrap.appendChild(Renderer.renderCardElement(s, theme));
    document.getElementById('peer-theme-modal').classList.remove('hidden');
  }

  // ========================
  // LOBBY / MATCH & AUTO-SCALING GLOBAL CHAT DRAWER
  // ========================
  function ensureGlobalChatManager() {
    if (state.globalChatManager) return state.globalChatManager;
    if (!window.GoguFirebaseLobby || typeof window.GoguFirebaseLobby.GlobalChatManager !== 'function') return null;
    state.globalChatManager = new window.GoguFirebaseLobby.GlobalChatManager({
      onMessages: (allMsgs, latest) => {
        state.globalChatMessages = Array.isArray(allMsgs) ? allMsgs : [];
        if (latest && (!state.chatOpen || state.chatMode !== 'global')) {
          if (state.chatMode === 'global') {
            state.globalChatUnread += 1;
            updateChatBadge();
          }
        }
        if (state.chatMode === 'global') renderChatMessages();
      },
      onChannelInfo: (info) => {
        state.globalChatInfo = info;
        renderChatHeaderAndContext();
      },
      onError: (msg) => {
        if (msg) showToast(msg);
      },
    });
    return state.globalChatManager;
  }

  async function setChatMode(mode, silent) {
    const next = mode === 'global' ? 'global' : 'lobby';
    const prev = state.chatMode;
    state.chatMode = next;

    if (next === 'lobby') {
      // Disconnect Global Chat while in Lobby/Match chat so global never leaks into waiting room or match
      if (state.globalChatManager && state.globalChatManager.connected) {
        state.globalChatManager.leave().catch(() => {});
      }
      if (state.chatOpen) state.chatUnread = 0;
    } else if (next === 'global') {
      if (state.chatOpen) state.globalChatUnread = 0;
      const mgr = ensureGlobalChatManager();
      if (mgr) {
        if (!mgr.connected) {
          const res = await mgr.connect({
            name: state.prefs.displayName || 'Player',
            avatar: state.prefs.avatarDataUrl,
          });
          if (res && res.ok && !silent && prev !== 'global') {
            showToast(`Connected to Global #${res.channelNumber} (max 30 players/channel)`);
          }
        }
      } else if (!silent) {
        showToast('Global Chat requires an internet connection.');
      }
    }

    renderChatHeaderAndContext();
    updateChatBadge();
    renderChatMessages();
  }

  function renderChatHeaderAndContext() {
    const titleEl = document.getElementById('chat-drawer-title');
    const ctxText = document.getElementById('chat-context-text');
    const globalCtrl = document.getElementById('global-channel-controls');
    const pillEl = document.getElementById('global-channel-pill');
    const selEl = document.getElementById('global-channel-select');
    const inputEl = document.getElementById('chat-input');

    document.querySelectorAll('[data-chat-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.chatMode === state.chatMode);
    });

    if (state.chatMode === 'global') {
      const info = state.globalChatInfo;
      if (titleEl) titleEl.textContent = info ? `Global Chat — ${info.label}` : 'Global Server Chat';
      if (ctxText) ctxText.textContent = 'Server-wide chat (30 players max per channel; new channels auto-created as needed).';
      if (globalCtrl) globalCtrl.classList.remove('hidden');
      if (pillEl) pillEl.textContent = info ? `${info.label} • ${info.count}/${info.maxUsers}` : 'Connecting...';
      if (selEl && info && Array.isArray(info.channels)) {
        selEl.innerHTML = info.channels.map((ch) => {
          const fullTag = ch.count >= ch.maxUsers ? ' (FULL)' : '';
          return `<option value="${escapeHtml(ch.id)}" ${ch.id === info.channelId ? 'selected' : ''}>${escapeHtml(ch.label)} (${ch.count}/${ch.maxUsers}${fullTag})</option>`;
        }).join('');
      }
      if (inputEl) inputEl.placeholder = info ? `Message ${info.label}...` : 'Message Global Chat...';
    } else {
      const inRoom = Boolean(state.mp.roomCode);
      if (titleEl) titleEl.textContent = inRoom ? `Room ${state.mp.roomCode} Chat` : 'Lobby / Match Chat';
      if (ctxText) {
        ctxText.textContent = inRoom
          ? `Private to players in Room ${state.mp.roomCode} only (Global Chat hidden).`
          : 'Private to players in your current match only (Global Chat hidden).';
      }
      if (globalCtrl) globalCtrl.classList.add('hidden');
      if (inputEl) inputEl.placeholder = inRoom ? `Message Room ${state.mp.roomCode}...` : 'Message match...';
    }
  }

  function toggleChatDrawer(forceState, forceMode) {
    state.chatOpen = typeof forceState === 'boolean' ? forceState : !state.chatOpen;
    if (state.chatOpen) closeTableMenuDropdown();
    document.getElementById('chat-drawer').classList.toggle('hidden', !state.chatOpen);
    if (state.chatOpen) {
      if (forceMode === 'lobby' || forceMode === 'global') {
        setChatMode(forceMode, true);
      } else {
        if (state.chatMode === 'global') state.globalChatUnread = 0;
        else state.chatUnread = 0;
        renderChatHeaderAndContext();
        updateChatBadge();
        renderChatMessages();
      }
    }
  }

  function updateChatBadge() {
    const lobbyUnread = state.chatUnread || 0;
    const globalUnread = state.globalChatUnread || 0;
    const inRoomOrMatch = state.currentView === 'table' || state.currentView === 'mp-waiting';
    const topTotal = inRoomOrMatch ? lobbyUnread : (lobbyUnread + globalUnread);

    const b = document.getElementById('chat-unread-badge');
    if (b) { b.textContent = String(topTotal); b.classList.toggle('hidden', topTotal <= 0); }
    const tb = document.getElementById('table-chat-unread');
    if (tb) { tb.textContent = String(lobbyUnread); tb.classList.toggle('hidden', lobbyUnread <= 0); }
    const lb = document.getElementById('chat-lobby-unread');
    if (lb) { lb.textContent = String(lobbyUnread); lb.classList.toggle('hidden', lobbyUnread <= 0); }
    const gb = document.getElementById('chat-global-unread');
    if (gb) { gb.textContent = String(globalUnread); gb.classList.toggle('hidden', globalUnread <= 0); }
  }

  function pushChatMessageLocal(msg) {
    state.chatMessages.push(msg);
    if (state.chatMessages.length > 80) state.chatMessages.shift();
    if (!state.chatOpen || state.chatMode !== 'lobby') { state.chatUnread += 1; updateChatBadge(); }
    if (state.chatMode === 'lobby') renderChatMessages();
  }

  function renderChatMessages() {
    const wrap = document.getElementById('chat-messages');
    if (!wrap) return;
    const isGlobal = state.chatMode === 'global';
    const list = isGlobal ? (state.globalChatMessages || []) : (state.chatMessages || []);
    if (!list.length) {
      wrap.innerHTML = isGlobal
        ? '<div class="muted small" style="text-align:center; padding: 14px 8px;">Welcome to Global Chat! Say hi to players in this channel.</div>'
        : '<div class="muted small" style="text-align:center; padding: 14px 8px;">Room &amp; match chat is private to players in your game. Say hi!</div>';
      return;
    }
    wrap.innerHTML = '';
    const mySeat = state.publicView ? state.publicView.viewerIndex : (state.mp.yourSeat ?? 0);
    const myGlobalId = state.globalChatManager ? state.globalChatManager.clientId : null;
    for (const m of list) {
      const isSelf = isGlobal ? Boolean(myGlobalId && m.clientId === myGlobalId) : (m.seat === mySeat);
      const av = isSelf ? state.prefs.avatarDataUrl : (state.prefs.allowSharedContent ? m.avatar : null);
      const rawTs = m.timestamp || m.ts;
      const time = rawTs ? new Date(rawTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      const row = document.createElement('div');
      row.className = `chat-msg ${isSelf ? 'is-self' : ''}`;
      row.innerHTML = `
        <div class="avatar-sm">${Media.renderAvatarHtml(m.name, av)}</div>
        <div class="chat-msg-body">
          <div class="chat-msg-head"><strong>${escapeHtml(m.name)}</strong><span>${time}</span></div>
          <div class="chat-msg-text">${escapeHtml(m.text)}</div>
        </div>
      `;
      wrap.appendChild(row);
    }
    wrap.scrollTop = wrap.scrollHeight;
  }

  async function sendChatMessage(rawText) {
    const text = String(rawText || '').trim().slice(0, 220);
    if (!text) return;
    unlockBadge('SOCIAL_BUTTERFLY');

    if (state.chatMode === 'global') {
      const mgr = ensureGlobalChatManager();
      if (!mgr || !mgr.connected) {
        await setChatMode('global', true);
      }
      if (state.globalChatManager && state.globalChatManager.connected) {
        await state.globalChatManager.sendMessage(text, {
          name: state.prefs.displayName || 'Player',
          avatar: state.prefs.avatarDataUrl,
        });
      } else {
        showToast('Could not send — Global Chat is offline.');
      }
      return;
    }

    if (state.mp.ws && state.mp.ws.readyState === 1 && state.mp.roomCode) {
      state.mp.ws.send(JSON.stringify({ type: 'chat_message', text }));
      return;
    }
    pushChatMessageLocal({ id: ++state.soloChatSeq, seat: 0, name: state.prefs.displayName, avatar: state.prefs.avatarDataUrl, text, timestamp: new Date().toISOString() });
    setTimeout(() => {
      if (state.mode !== 'solo') return;
      const botSeat = 1 + Math.floor(Math.random() * 3);
      pushChatMessageLocal({
        id: ++state.soloChatSeq,
        seat: botSeat,
        name: C.DEFAULT_BOT_NAMES[botSeat - 1],
        avatar: Media.BOT_AVATARS[botSeat - 1],
        text: BOT_CHAT_QUIPS[Math.floor(Math.random() * BOT_CHAT_QUIPS.length)],
        timestamp: new Date().toISOString(),
      });
    }, 900);
  }

  // ========================
  // SOLO MATCH & GAMEPLAY
  // ========================
  function clearSoloTimer() {
    if (state.soloBotTimer) { clearTimeout(state.soloBotTimer); state.soloBotTimer = null; }
    if (state.soloNextRoundTimer) { clearTimeout(state.soloNextRoundTimer); state.soloNextRoundTimer = null; }
  }

  function advanceSoloNextRoundNow() {
    if (state.soloNextRoundTimer) { clearTimeout(state.soloNextRoundTimer); state.soloNextRoundTimer = null; }
    if (state.mode !== 'solo' || !state.soloGame || state.soloGame.phase !== 'round_over') return;
    const nr = Engine.startNextRound(state.soloGame);
    if (nr.ok) {
      state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
      renderTable();
      scheduleSoloBots();
    }
  }

  function scheduleSoloNextRound() {
    if (state.mode !== 'solo' || !state.soloGame || state.soloGame.phase !== 'round_over') return;
    if (state.soloNextRoundTimer) return;
    state.soloNextRoundTimer = setTimeout(() => advanceSoloNextRoundNow(), 4200);
  }

  function clearTurnTimer() {
    if (state.turnTimer.intervalId) { clearInterval(state.turnTimer.intervalId); state.turnTimer.intervalId = null; }
    if (state.turnTimer.rafId) { cancelAnimationFrame(state.turnTimer.rafId); state.turnTimer.rafId = null; }
    if (state.turnTimer.timeoutId) { clearTimeout(state.turnTimer.timeoutId); state.turnTimer.timeoutId = null; }
    state.turnTimer.deadlineMs = null;
    state.turnTimer.key = null;
    state.turnTimer.lastSecs = null;
    const box = document.getElementById('turn-timer-box');
    if (box) { box.classList.add('hidden'); box.classList.remove('warn', 'urgent'); }
  }

  function updateTurnTimerVisual(labelText) {
    const box = document.getElementById('turn-timer-box');
    const textEl = document.getElementById('turn-timer-text');
    const labelEl = document.getElementById('turn-timer-label');
    const fillEl = document.getElementById('turn-timer-fill');
    if (!box || !state.turnTimer.deadlineMs) return;

    const remaining = Math.max(0, state.turnTimer.deadlineMs - Date.now());
    const secs = Math.ceil(remaining / 1000);
    const ratio = Math.max(0, Math.min(1, remaining / (state.turnTimer.durationMs || 10000)));

    if (box.classList.contains('hidden')) box.classList.remove('hidden');
    if (labelEl && labelText && labelEl.textContent !== labelText) labelEl.textContent = labelText;
    if (secs !== state.turnTimer.lastSecs) {
      state.turnTimer.lastSecs = secs;
      box.classList.toggle('warn', secs <= 5 && secs > 3);
      box.classList.toggle('urgent', secs <= 3);
      if (textEl) textEl.textContent = `${secs}s`;
    }
    if (fillEl) fillEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }

  function startTurnTimerRaf(labelText) {
    if (state.turnTimer.rafId) cancelAnimationFrame(state.turnTimer.rafId);
    state.turnTimer.labelText = labelText;
    const tick = () => {
      if (!state.turnTimer.deadlineMs) { state.turnTimer.rafId = null; return; }
      updateTurnTimerVisual(state.turnTimer.labelText);
      if (Date.now() < state.turnTimer.deadlineMs) {
        state.turnTimer.rafId = requestAnimationFrame(tick);
      } else {
        state.turnTimer.rafId = null;
      }
    };
    updateTurnTimerVisual(labelText);
    state.turnTimer.rafId = requestAnimationFrame(tick);
  }

  function syncTurnTimer(view, hasPlayableCard) {
    const TURN_MS = 10000;
    if (state.rulesIntro && state.rulesIntro.active) { clearTurnTimer(); return; }
    if (!view || view.phase !== 'playing') { clearTurnTimer(); return; }
    const curPlayer = view.players && view.players[view.currentPlayer];
    if (!curPlayer || curPlayer.isBot) { clearTurnTimer(); return; }

    const myTurn = view.currentPlayer === view.viewerIndex;
    if (!myTurn) {
      state.pendingWildCardId = null;
      state.pendingSwapCardId = null;
      document.getElementById('wild-modal')?.classList.add('hidden');
      document.getElementById('swap-modal')?.classList.add('hidden');
    }

    const labelText = myTurn
      ? (view.drawnPlayableCardId
        ? '⏱ Auto-play drawn card'
        : (hasPlayableCard ? '⏱ Auto-play next card' : '⏱ Auto-draw card'))
      : `⏱ ${curPlayer.name}'s turn`;

    if (state.mode === 'solo') {
      if (state.currentView !== 'table' || !myTurn) { clearTurnTimer(); return; }
      const key = `solo:${view.turnNumber}:${view.currentPlayer}:${view.drawnPlayableCardId || ''}`;
      if (state.turnTimer.key === key && state.turnTimer.deadlineMs) {
        updateTurnTimerVisual(labelText);
        return;
      }
      clearTurnTimer();
      state.turnTimer.key = key;
      state.turnTimer.durationMs = TURN_MS;
      state.turnTimer.deadlineMs = Date.now() + TURN_MS;
      startTurnTimerRaf(labelText);
      state.turnTimer.timeoutId = setTimeout(() => {
        clearTurnTimer();
        if (state.mode !== 'solo' || !state.soloGame || state.soloGame.phase !== 'playing') return;
        if (state.soloGame.currentPlayer !== 0) return;
        state.pendingWildCardId = null;
        state.pendingSwapCardId = null;
        document.getElementById('wild-modal')?.classList.add('hidden');
        document.getElementById('swap-modal')?.classList.add('hidden');
        const autoRes = Engine.autoPlayOrDraw(state.soloGame, 0);
        if (autoRes && autoRes.ok) {
          if (autoRes.action === 'play') {
            Sfx.playCard();
            const cName = C.COLOR_META[autoRes.chosenColor || autoRes.card.color]?.label || autoRes.card.color;
            const sName = C.SYMBOL_MAP[autoRes.card.symbol]?.label || autoRes.card.symbol;
            showToast(`⏱ 10s up! Auto-played ${cName} ${sName}.`);
          } else {
            Sfx.drawCard();
            showToast('⏱ 10s up! Auto-drew from the deck.');
          }
          state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
          renderTable();
          checkVictoryHooks();
          scheduleSoloBots();
        }
      }, TURN_MS);
      return;
    }

    if (typeof view.turnRemainingMs !== 'number') { clearTurnTimer(); return; }
    const dur = view.turnDurationMs || TURN_MS;
    const key = `mp:${view.turnNumber}:${view.currentPlayer}:${view.drawnPlayableCardId || ''}`;
    if (state.turnTimer.intervalId) clearInterval(state.turnTimer.intervalId);
    if (state.turnTimer.rafId) cancelAnimationFrame(state.turnTimer.rafId);
    if (state.turnTimer.timeoutId) clearTimeout(state.turnTimer.timeoutId);
    state.turnTimer.key = key;
    state.turnTimer.durationMs = dur;
    state.turnTimer.deadlineMs = Date.now() + view.turnRemainingMs;
    state.turnTimer.lastSecs = null;
    startTurnTimerRaf(labelText);
  }

  function startSoloMatch(keepScores = false, openTable = true) {
    clearSoloTimer();
    if (state.mode === 'multiplayer') disconnectMultiplayer(true);
    state.mode = 'solo';
    state.hasActiveMatch = true;
    state.spectating = false;
    state.spectatorOnly = false;
    state.lastWinnerAnnounced = null;
    state.lastNotifiedTurnKey = null;
    state.lastNotifiedRoundKey = null;
    state.prevTableSnap = null;
    state.pendingPlayOriginRect = null;

    const count = Engine.clampPlayerCount(state.soloPlayerCount);
    const myName = state.prefs.displayName || 'You';
    const prevScores = keepScores && state.soloGame && state.soloGame.players.length === count
      ? state.soloGame.players.map((p) => p.score)
      : new Array(count).fill(0);
    const players = [{ id: 'human-0', name: myName, isBot: false, score: prevScores[0] || 0 }];
    for (let i = 1; i < count; i++) {
      players.push({ id: `bot-${i}`, name: C.DEFAULT_BOT_NAMES[i - 1] || `Bot ${i}`, isBot: true, score: prevScores[i] || 0 });
    }
    const rules = Engine.normalizeRules(state.prefs.rules);
    state.soloGame = Engine.createGame({ players, playerCount: count, rules });
    state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
    document.getElementById('match-mode-badge').textContent = `Solo (${count}P)`;
    document.getElementById('winner-modal').classList.add('hidden');
    if (openTable) {
      switchView('table');
      if (state.soloPlaylist && state.soloPlaylist.length > 0) {
        startMatchPlaylistPlayback(state.soloPlaylist);
      }
      startMatchRulesIntro({
        rules,
        playerCount: count,
        durationMs: 10000,
        key: `solo-${Date.now()}`,
        onComplete: () => {
          if (state.mode !== 'solo' || !state.soloGame || state.currentView !== 'table') return;
          renderTable();
          scheduleSoloBots();
        },
      });
    } else {
      renderTable();
      renderStartMenuUi();
    }
  }

  function scheduleSoloBots() {
    if (state.soloBotTimer) { clearTimeout(state.soloBotTimer); state.soloBotTimer = null; }
    if (state.rulesIntro && state.rulesIntro.active) return;
    if (state.mode !== 'solo' || !state.soloGame) return;
    if (state.soloGame.phase === 'round_over') { scheduleSoloNextRound(); return; }
    if (state.soloGame.phase !== 'playing') return;
    if (!state.soloGame.players[state.soloGame.currentPlayer].isBot) return;
    state.soloBotTimer = setTimeout(() => {
      state.soloBotTimer = null;
      if (!state.soloGame || state.soloGame.phase !== 'playing') return;
      const seat = state.soloGame.currentPlayer;
      if (!state.soloGame.players[seat].isBot) return;
      const move = Bot.chooseBotMove(state.soloGame, seat);
      if (move.type === 'catch') { Engine.catchGogu(state.soloGame, seat, move.targetIndex); Sfx.action(); }
      else if (move.type === 'play') {
        if (move.callGogu) { Engine.callGogu(state.soloGame, seat); Sfx.goguCall(); }
        const res = Engine.playCard(state.soloGame, seat, move.cardId, move.chosenColor, move.swapTarget);
        if (res.ok) Sfx.playCard();
      } else if (move.type === 'draw') { Engine.drawCard(state.soloGame, seat); Sfx.drawCard(); }
      else if (move.type === 'pass') { Engine.passAfterDraw(state.soloGame, seat); }
      state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
      renderTable();
      checkVictoryHooks();
      scheduleSoloBots();
    }, 1150);
  }

  function attemptPlayCard(card, sourceButtonEl) {
    if (state.rulesIntro && state.rulesIntro.active) return;
    const view = state.publicView;
    if (!view || view.phase !== 'playing') return;
    const isMyTurn = view.currentPlayer === view.viewerIndex;
    const isJumpIn = !isMyTurn && Engine.canJumpInCard(
      { phase: view.phase, rules: view.rules, currentPlayer: view.currentPlayer, pendingDrawCount: view.pendingDrawCount, drawnPlayableCardId: view.drawnPlayableCardId, discardPile: [view.discardTop], players: view.players },
      view.viewerIndex,
      card
    );
    if (!isMyTurn && !isJumpIn) return;
    if (isMyTurn && view.drawnPlayableCardId && view.drawnPlayableCardId !== card.id) {
      Sfx.error();
      return showToast('Play the drawn card or tap Pass.');
    }
    if (sourceButtonEl) {
      const r = sourceButtonEl.getBoundingClientRect();
      state.pendingPlayOriginRect = { left: r.left, top: r.top, width: r.width, height: r.height };
    }
    if (card.color === 'wild') { state.pendingWildCardId = card.id; return openWildColorModal(); }
    const activeOthers = view.players.filter((p) => p.seat !== view.viewerIndex && !p.eliminated);
    if (card.symbol === 'star' && view.rules && view.rules.starSwapHands && activeOthers.length > 1) {
      state.pendingSwapCardId = card.id;
      return openSwapTargetModal(activeOthers);
    }
    const defaultSwap = (card.symbol === 'star' && view.rules && view.rules.starSwapHands && activeOthers.length === 1) ? activeOthers[0].seat : null;
    sendPlayAction(card.id, null, defaultSwap);
  }

  function openSwapTargetModal(opponents) {
    const wrap = document.getElementById('swap-target-choices');
    wrap.innerHTML = '';
    for (const opp of opponents) {
      const btn = document.createElement('button');
      btn.className = 'swap-target-btn';
      btn.innerHTML = `<span class="score-row-left"><span class="avatar-sm">${Media.renderAvatarHtml(opp.name, getAvatarForSeat(opp.seat))}</span><span>${escapeHtml(opp.name)}</span></span><span>${opp.cardCount} cards</span>`;
      btn.addEventListener('click', () => {
        const cardId = state.pendingSwapCardId;
        state.pendingSwapCardId = null;
        document.getElementById('swap-modal').classList.add('hidden');
        sendPlayAction(cardId, null, opp.seat);
      });
      wrap.appendChild(btn);
    }
    document.getElementById('swap-modal').classList.remove('hidden');
  }

  function sendPlayAction(cardId, chosenColor, swapTarget) {
    if (state.mode === 'multiplayer' && state.mp.ws) {
      state.mp.ws.send(JSON.stringify({ type: 'play_card', cardId, chosenColor, swapTarget }));
      Sfx.playCard();
      return;
    }
    const res = Engine.playCard(state.soloGame, 0, cardId, chosenColor, swapTarget);
    if (!res.ok) { Sfx.error(); return showToast(res.error); }
    const playedEvt = res.events.find((e) => e.type === 'play');
    if (playedEvt && playedEvt.card && (playedEvt.card.symbol === 'draw2' || playedEvt.card.symbol === 'wild4')) unlockBadge('STACK_SURVIVOR');
    Sfx.playCard();
    state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
    renderTable();
    checkVictoryHooks();
    scheduleSoloBots();
  }

  function handleDrawAction() {
    if (state.rulesIntro && state.rulesIntro.active) return;
    const view = state.publicView;
    if (!view || view.phase !== 'playing' || view.currentPlayer !== view.viewerIndex || view.drawnPlayableCardId) return;
    if (state.mode === 'multiplayer' && state.mp.ws) {
      state.mp.ws.send(JSON.stringify({ type: 'draw_card' }));
      Sfx.drawCard();
      return;
    }
    const res = Engine.drawCard(state.soloGame, 0);
    if (!res.ok) { Sfx.error(); return showToast(res.error); }
    Sfx.drawCard();
    state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
    renderTable();
    checkVictoryHooks();
    scheduleSoloBots();
  }

  function handlePassAction() {
    if (state.mode === 'multiplayer' && state.mp.ws) { state.mp.ws.send(JSON.stringify({ type: 'pass_draw' })); return; }
    const res = Engine.passAfterDraw(state.soloGame, 0);
    if (!res.ok) return showToast(res.error);
    state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
    renderTable();
    scheduleSoloBots();
  }

  function handleCallGogu() {
    if (state.mode === 'multiplayer' && state.mp.ws) {
      state.mp.ws.send(JSON.stringify({ type: 'call_gogu' }));
      Sfx.goguCall();
      recordGoogleStat('goguCalls', 1);
      unlockBadge('GOGU_CALLER');
      return;
    }
    const res = Engine.callGogu(state.soloGame, 0);
    if (!res.ok) { Sfx.error(); return showToast(res.error); }
    Sfx.goguCall();
    recordGoogleStat('goguCalls', 1);
    unlockBadge('GOGU_CALLER');
    state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
    renderTable();
  }

  function handleCatchPlayer(targetSeat) {
    if (state.mode === 'multiplayer' && state.mp.ws) {
      state.mp.ws.send(JSON.stringify({ type: 'catch_gogu', targetIndex: targetSeat }));
      Sfx.action();
      recordGoogleStat('catches', 1);
      unlockBadge('CATCH_EM');
      return;
    }
    const res = Engine.catchGogu(state.soloGame, 0, targetSeat);
    if (!res.ok) return showToast(res.error);
    Sfx.action();
    recordGoogleStat('catches', 1);
    unlockBadge('CATCH_EM');
    state.publicView = Engine.getPublicStateForPlayer(state.soloGame, 0);
    renderTable();
  }

  function openWildColorModal() {
    const theme = state.activeTheme;
    const wrap = document.getElementById('wild-color-choices');
    wrap.innerHTML = '';
    for (const col of C.COLORS) {
      const btn = document.createElement('button');
      btn.className = 'wild-color-btn';
      btn.style.background = col === 'cobalt' ? C.COLOR_META.cobalt.hex : ((theme.palette && theme.palette[col]) || C.COLOR_META[col].hex);
      btn.textContent = C.COLOR_META[col].label;
      btn.addEventListener('click', () => {
        const cardId = state.pendingWildCardId;
        state.pendingWildCardId = null;
        document.getElementById('wild-modal').classList.add('hidden');
        sendPlayAction(cardId, col, null);
      });
      wrap.appendChild(btn);
    }
    document.getElementById('wild-modal').classList.remove('hidden');
  }

  function renderWinnerModalControls() {
    const view = state.publicView;
    if (!view || view.phase !== 'finished') return;
    const statusBox = document.getElementById('play-again-status');
    const playAgainBtn = document.getElementById('btn-play-again');
    const resetBtn = document.getElementById('btn-play-again-reset');
    const hostForceBtn = document.getElementById('btn-host-force-rematch');

    if (state.mode === 'multiplayer' && state.mp.roomCode) {
      const votes = state.mp.playAgainVotes || [];
      const humanCount = Math.max(1, state.mp.humanCount || 1);
      const iVoted = votes.includes(state.mp.yourSeat);
      const isHost = state.mp.yourSeat === state.mp.hostSeat;
      statusBox.classList.remove('hidden');
      statusBox.textContent = `Play Again Votes: ${votes.length} / ${humanCount} ready`;
      playAgainBtn.textContent = iVoted ? 'Ready ✓ (Cancel)' : 'Play Again (Vote Ready)';
      resetBtn.classList.add('hidden');
      hostForceBtn.classList.toggle('hidden', !isHost || humanCount <= 1);
    } else {
      statusBox.classList.add('hidden');
      playAgainBtn.textContent = 'Play Again (Keep Scores)';
      resetBtn.classList.remove('hidden');
      hostForceBtn.classList.add('hidden');
    }
  }

  async function checkVictoryHooks() {
    const view = state.publicView;
    if (!view || view.phase !== 'finished') return;
    const key = `${view.turnNumber}-${view.winnerIndex}`;
    if (state.lastWinnerAnnounced === key) return renderWinnerModalControls();
    state.lastWinnerAnnounced = key;

    Sfx.win();
    await recordGoogleStat('gamesPlayed', 1);
    recordCompletedMatch(view);
    const winner = view.players[view.winnerIndex];
    const youWon = view.winnerIndex === view.viewerIndex;
    if (youWon) {
      await recordGoogleStat('wins', 1);
      await unlockBadge('FIRST_WIN');
      if (state.googleStatus && state.googleStatus.stats && state.googleStatus.stats.wins >= 3) await unlockBadge('WIN_STREAK_3');
      if (view.winningCard && (view.winningCard.kind === 'wild' || view.winningCard.kind === 'action')) await unlockBadge('SHAPE_MASTER');
    }

    document.getElementById('winner-title').textContent = youWon ? 'You Are the Last Survivor!' : `${winner.name} Won the Match!`;
    const pts = (view.lastAction && view.lastAction.points) || 0;
    const matchMaxHp = winner.maxHp || (view.rules && view.rules.startingHp) || 100;
    document.getElementById('winner-subtitle').textContent = `${winner.name} is the last player standing with ${winner.hp} / ${matchMaxHp} HP after ${view.roundNumber || 1} round${(view.roundNumber || 1) === 1 ? '' : 's'} (+${pts} pts). Everyone resets to ${matchMaxHp} HP in a new game!`;
    const board = document.getElementById('winner-scoreboard');
    board.innerHTML = '';
    for (const p of view.players.slice().sort((a, b) => (b.hp - a.hp) || (b.score - a.score))) {
      const hp = typeof p.hp === 'number' ? p.hp : 0;
      const hpTag = hp > 0 ? `♥ ${hp} HP` : '💀 0 HP (KO)';
      const row = document.createElement('div');
      row.className = 'score-row';
      row.innerHTML = `<span class="score-row-left"><span class="avatar-sm">${Media.renderAvatarHtml(p.name, getAvatarForSeat(p.seat))}</span><strong>${escapeHtml(p.name)}</strong></span><span><strong>${hpTag}</strong> • ${p.score} pts</span>`;
      board.appendChild(row);
    }
    renderWinnerModalControls();
    document.getElementById('winner-modal').classList.remove('hidden');
  }

  function getHpColorClass(hp, maxHp = 100) {
    if (hp <= 0) return 'hp-out';
    const pct = (hp / (maxHp || 100)) * 100;
    if (pct <= 25) return 'hp-low';
    if (pct <= 50) return 'hp-mid';
    return 'hp-high';
  }

  // ========================
  // TABLE RENDERING & ANIMATIONS
  // ========================
  function triggerTableSweep({ title, subtitle, accent, glow }) {
    const el = document.getElementById('turn-sweep-notifier');
    const titleEl = document.getElementById('turn-sweep-title') || el?.querySelector('.turn-sweep-title');
    const sub = document.getElementById('turn-sweep-sub');
    if (state.currentView !== 'table' || !el) return;

    const barColor = accent || '#fbbf24';
    el.style.setProperty('--turn-accent', barColor);
    el.style.setProperty('--turn-accent-glow', glow || `${barColor}88`);
    if (titleEl) titleEl.textContent = title || 'YOUR TURN!';
    if (sub) sub.textContent = subtitle || '';
    if (state.turnSweepTimer) clearTimeout(state.turnSweepTimer);
    el.classList.remove('hidden', 'sweeping');
    void el.offsetWidth;
    el.classList.add('sweeping');
    state.turnSweepTimer = setTimeout(() => {
      el.classList.remove('sweeping');
      el.classList.add('hidden');
      state.turnSweepTimer = null;
    }, 2500);
  }

  function triggerYourTurnSweep(view) {
    if (state.currentView !== 'table' || !view || view.phase !== 'playing') return;
    if (view.currentPlayer !== view.viewerIndex || view.drawnPlayableCardId) return;
    const turnKey = `${state.mode}-${state.mp.roomCode || 'solo'}-${view.turnNumber}-${view.currentPlayer}`;
    if (state.lastNotifiedTurnKey === turnKey) return;
    state.lastNotifiedTurnKey = turnKey;

    const accent = view.activeColor === 'cobalt' ? C.COLOR_META.cobalt.hex : ((state.activeTheme.palette && state.activeTheme.palette[view.activeColor]) || C.COLOR_META[view.activeColor].hex);
    const topSym = C.SYMBOL_MAP[view.discardTop.symbol];
    const subText = `Match ${C.COLOR_META[view.activeColor].label} or ${topSym ? topSym.label : view.discardTop.symbol} — or Draw!`;
    if (state.mode === 'multiplayer' && typeof document !== 'undefined' && document.hidden && Notifs) {
      Notifs.notifyMatchAlert('Your Turn in Gogu!', subText);
    }
    triggerTableSweep({ title: 'YOUR TURN!', subtitle: subText, accent, glow: `${accent}88` });
    Sfx.yourTurn();
  }

  function triggerRoundOverSweep(view) {
    if (state.currentView !== 'table' || !view || view.phase !== 'round_over') return;
    const sum = view.lastRoundSummary || {};
    const rNum = sum.roundNumber || view.roundNumber || 1;
    const roundKey = `${state.mode}-${state.mp.roomCode || 'solo'}-r${rNum}-${sum.winnerName || ''}`;
    if (state.lastNotifiedRoundKey === roundKey) return;
    state.lastNotifiedRoundKey = roundKey;

    const roundDmg = sum.damage || (view.rules && view.rules.roundDamage) || 25;
    const koNames = (sum.knockedOutSeats || []).map((s) => view.players[s]?.name).filter(Boolean);
    const koNote = koNames.length ? ` • KO: ${koNames.join(', ')}` : '';
    const subText = `${sum.winnerName || 'Winner'} won! Opponents -${roundDmg} HP${koNote} • Dealing Round ${rNum + 1}...`;
    triggerTableSweep({
      title: `ROUND ${rNum} COMPLETE!`,
      subtitle: subText,
      accent: '#f59e0b',
      glow: 'rgba(245, 158, 11, 0.65)',
    });
    Sfx.win();
  }

  function getSeatDomRect(seatIdx, view) {
    const meIdx = view.viewerIndex;
    if (seatIdx === meIdx) return document.getElementById('player-hand')?.getBoundingClientRect() || null;
    const total = view.players.length;
    let elId = 'seat-top';
    if (total === 3) elId = seatIdx === (meIdx + 1) % 3 ? 'seat-left' : 'seat-right';
    else if (total === 4) elId = seatIdx === (meIdx + 1) % 4 ? 'seat-left' : (seatIdx === (meIdx + 2) % 4 ? 'seat-top' : 'seat-right');
    const seatEl = document.getElementById(elId);
    return seatEl ? (seatEl.querySelector('.mini-hand') || seatEl).getBoundingClientRect() : null;
  }

  function launchCardFlight({ cardEl, fromRect, toRect, fromScale = 1, toScale = 1, fromRot = 0, toRot = 0, delayMs = 0, isDraw = false, onArrive }) {
    const layer = document.getElementById('card-fx-layer');
    if (!layer || !cardEl || !fromRect || !toRect || state.currentView !== 'table' || (fromRect.width === 0 && fromRect.height === 0)) {
      if (onArrive) onArrive();
      return;
    }
    const wrapper = document.createElement('div');
    wrapper.className = `flying-card ${isDraw ? 'draw-flight' : ''}`;
    wrapper.style.left = `${fromRect.left}px`;
    wrapper.style.top = `${fromRect.top}px`;
    wrapper.style.width = `${toRect.width || 94}px`;
    wrapper.style.height = `${toRect.height || 136}px`;
    wrapper.style.transform = `translate3d(0,0,0) scale(${fromScale}) rotate(${fromRot}deg)`;
    wrapper.appendChild(cardEl);
    const run = () => {
      layer.appendChild(wrapper);
      const dx = (toRect.left + (toRect.width || 94) / 2) - (fromRect.left + (toRect.width || 94) / 2);
      const dy = (toRect.top + (toRect.height || 136) / 2) - (fromRect.top + (toRect.height || 136) / 2);
      requestAnimationFrame(() => requestAnimationFrame(() => { wrapper.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${toScale}) rotate(${toRot}deg)`; }));
      setTimeout(() => { wrapper.remove(); if (onArrive) onArrive(); }, isDraw ? 560 : 600);
    };
    if (delayMs > 0) setTimeout(run, delayMs);
    else run();
  }

  function runCardTransitionAnimations(prevSnap, view) {
    if (!prevSnap || state.currentView !== 'table' || prevSnap.mode !== state.mode || view.turnNumber < prevSnap.turnNumber) return;
    // Batch all DOM layout reads BEFORE mutating styles/nodes to stay locked at 60 FPS
    const drawRect = document.getElementById('draw-pile-stack')?.getBoundingClientRect();
    const discardEl = document.getElementById('discard-pile-visual');
    const discardRect = discardEl?.getBoundingClientRect();

    let playJob = null;
    if (view.discardTop && view.discardTop.id !== prevSnap.discardTopId && discardRect) {
      const playedBy = typeof view.discardTop.playedBy === 'number' ? view.discardTop.playedBy : null;
      const isMe = playedBy === view.viewerIndex;
      const fromRect = (isMe && state.pendingPlayOriginRect) ? state.pendingPlayOriginRect : (playedBy !== null ? getSeatDomRect(playedBy, view) : null);
      state.pendingPlayOriginRect = null;
      if (fromRect) {
        playJob = {
          playedBy,
          isMe,
          fromRect,
          topLayer: discardEl.querySelector('.discard-layer:last-child'),
        };
      }
    } else state.pendingPlayOriginRect = null;

    const me = view.players[view.viewerIndex];
    const myNew = (me && me.hand) ? me.hand.filter((c) => !prevSnap.myHandIds.has(c.id)) : [];
    const drawJobs = [];
    if (myNew.length > 0 && drawRect) {
      myNew.slice(0, 4).forEach((card, idx) => {
        const btn = document.querySelector(`#player-hand .hand-card-btn[data-card-id="${card.id}"]`);
        if (!btn) return;
        drawJobs.push({ card, idx, btn, toRect: btn.getBoundingClientRect() });
      });
    }

    if (playJob) {
      const cardTheme = playJob.playedBy !== null ? getThemeForSeat(playJob.playedBy) : state.activeTheme;
      const cardFx = playJob.playedBy !== null ? getEffectForSeat(playJob.playedBy) : (state.prefs.cardEffect || 'none');
      if (playJob.topLayer) playJob.topLayer.style.opacity = '0';
      launchCardFlight({
        cardEl: Renderer.renderCardElement(view.discardTop, cardTheme, cardFx),
        fromRect: playJob.fromRect,
        toRect: discardRect,
        fromScale: playJob.isMe ? 1.04 : 0.48,
        toScale: 1,
        fromRot: playJob.isMe ? -6 : 14,
        toRot: 0,
        onArrive: () => { if (playJob.topLayer) { playJob.topLayer.style.opacity = '1'; playJob.topLayer.classList.add('just-landed'); } },
      });
    }

    for (const job of drawJobs) {
      job.btn.classList.add('card-arriving');
      launchCardFlight({
        cardEl: Renderer.renderCardElement(job.card, state.activeTheme, state.prefs.cardEffect || 'none'),
        fromRect: drawRect,
        toRect: job.toRect,
        fromScale: 0.9,
        toScale: 1,
        fromRot: -10,
        toRot: 0,
        delayMs: job.idx * 130,
        isDraw: true,
        onArrive: () => job.btn.classList.remove('card-arriving'),
      });
    }
  }

  function renderSeat(containerId, player, seatIdx, view) {
    const el = document.getElementById(containerId);
    el.innerHTML = '';
    const seatTheme = getThemeForSeat(seatIdx);
    const seatAvatar = getAvatarForSeat(seatIdx);
    const isTurn = view.phase === 'playing' && view.currentPlayer === seatIdx;
    const isCatchable = view.catchable && view.catchable.includes(seatIdx);

    const hp = typeof player.hp === 'number' ? player.hp : 100;
    const maxHp = player.maxHp || (view.rules && view.rules.startingHp) || 100;
    const hpPct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
    const hpCls = getHpColorClass(hp, maxHp);

    const plate = document.createElement('div');
    plate.className = `seat-plate ${isTurn ? 'is-turn' : ''} ${player.eliminated ? 'eliminated' : ''}`;
    plate.innerHTML = `<div class="seat-avatar">${Media.renderAvatarHtml(player.name, seatAvatar)}</div><div class="seat-info"><div class="seat-name">${escapeHtml(player.name)}</div><div class="seat-meta">${player.eliminated ? 'Knocked Out • Watching' : `${player.cardCount} cards • ${player.score} pts`}</div><div class="hp-bar-wrap"><div class="hp-bar-top"><span class="hp-text">${hp > 0 ? `♥ ${hp} / ${maxHp} HP` : '💀 0 HP (OUT)'}</span></div><div class="hp-bar-track"><div class="hp-bar-fill ${hpCls}" style="width:${hpPct}%;"></div></div></div></div>`;
    if (player.eliminated) { const ko = document.createElement('span'); ko.className = 'ko-tag'; ko.textContent = 'KO'; plate.appendChild(ko); }
    if (player.calledGogu && player.cardCount === 1) { const tag = document.createElement('span'); tag.className = 'gogu-tag'; tag.textContent = 'GOGU!'; plate.appendChild(tag); }
    if (isCatchable) {
      const cBtn = document.createElement('button');
      cBtn.className = 'btn-catch';
      cBtn.textContent = 'CATCH! +2';
      cBtn.addEventListener('click', () => handleCatchPlayer(seatIdx));
      plate.appendChild(cBtn);
    }
    el.appendChild(plate);

    const miniHand = document.createElement('div');
    miniHand.className = 'mini-hand';
    const hasCustomBack = Boolean(seatTheme.images && seatTheme.images.cardBack);
    for (let i = 0; i < Math.min(player.cardCount, 6); i++) {
      const c = document.createElement('div');
      c.className = `mini-card-back ${hasCustomBack ? 'has-custom-img' : ''}`;
      c.style.borderColor = seatTheme.cardBorderColor || '#ffffff';
      if (hasCustomBack) c.style.backgroundImage = `url("${seatTheme.images.cardBack}")`;
      else c.style.background = seatTheme.cardBackStyle;
      miniHand.appendChild(c);
    }
    el.appendChild(miniHand);
  }

  function renderTable() {
    const view = state.publicView;
    if (!view) return;
    const prevSnap = state.prevTableSnap;
    const myTheme = state.activeTheme;

    const tableRulesChip = document.getElementById('table-rules-chip');
    if (tableRulesChip) tableRulesChip.textContent = `Rules: ${detectRulePresetName(view.rules || state.prefs.rules)}`;
    const stackBanner = document.getElementById('draw-stack-banner');
    const stackCount = view.pendingDrawCount || 0;
    stackBanner.classList.toggle('hidden', stackCount <= 0);
    if (stackCount > 0) stackBanner.textContent = `STACK +${stackCount}! Stack or tap DRAW to take ${stackCount}!`;

    Renderer.applyTableMatStyle(document.getElementById('table-surface'), myTheme);

    const meIdx = view.viewerIndex;
    const total = view.players.length;
    const seatLeft = document.getElementById('seat-left');
    const seatTop = document.getElementById('seat-top');
    const seatRight = document.getElementById('seat-right');
    if (total === 2) {
      seatLeft.classList.add('hidden'); seatRight.classList.add('hidden'); seatTop.classList.remove('hidden');
      renderSeat('seat-top', view.players[(meIdx + 1) % 2], (meIdx + 1) % 2, view);
    } else if (total === 3) {
      seatTop.classList.add('hidden'); seatLeft.classList.remove('hidden'); seatRight.classList.remove('hidden');
      renderSeat('seat-left', view.players[(meIdx + 1) % 3], (meIdx + 1) % 3, view);
      renderSeat('seat-right', view.players[(meIdx + 2) % 3], (meIdx + 2) % 3, view);
    } else {
      seatLeft.classList.remove('hidden'); seatTop.classList.remove('hidden'); seatRight.classList.remove('hidden');
      renderSeat('seat-left', view.players[(meIdx + 1) % 4], (meIdx + 1) % 4, view);
      renderSeat('seat-top', view.players[(meIdx + 2) % 4], (meIdx + 2) % 4, view);
      renderSeat('seat-right', view.players[(meIdx + 3) % 4], (meIdx + 3) % 4, view);
    }

    const activeHex = view.activeColor === 'cobalt' ? C.COLOR_META.cobalt.hex : ((myTheme.palette && myTheme.palette[view.activeColor]) || C.COLOR_META[view.activeColor].hex);
    document.getElementById('direction-ring').style.borderColor = activeHex;
    document.getElementById('direction-label').textContent = view.direction === 1 ? '↻ Clockwise' : '↺ Counter-Clockwise';
    if (!state.rulesIntro.active) {
      if (view.phase === 'playing' && view.currentPlayer === meIdx) triggerYourTurnSweep(view);
      else if (view.phase === 'round_over') triggerRoundOverSweep(view);
    }

    const drawStack = document.getElementById('draw-pile-stack');
    drawStack.innerHTML = '';
    drawStack.appendChild(Renderer.renderCardBackElement(myTheme));
    document.getElementById('draw-count-badge').textContent = view.drawCount;

    const myTurn = view.phase === 'playing' && view.currentPlayer === meIdx;
    const drawBtn = document.getElementById('draw-pile-btn');
    drawBtn.disabled = !myTurn || Boolean(view.drawnPlayableCardId);
    drawBtn.classList.toggle('highlight', myTurn && !view.drawnPlayableCardId);

    const discardWrap = document.getElementById('discard-pile-visual');
    discardWrap.innerHTML = '';
    const history = view.discardHistory || [view.discardTop];
    history.forEach((card, i) => {
      const layer = document.createElement('div');
      layer.className = 'discard-layer';
      layer.style.transform = `rotate(${((i - history.length + 1) * 5) + ((card.id.charCodeAt(card.id.length - 1) % 7) - 3)}deg)`;
      const cardTheme = typeof card.playedBy === 'number' ? getThemeForSeat(card.playedBy) : myTheme;
      const cardFx = typeof card.playedBy === 'number' ? getEffectForSeat(card.playedBy) : (state.prefs.cardEffect || 'none');
      layer.appendChild(Renderer.renderCardElement(card, cardTheme, cardFx));
      discardWrap.appendChild(layer);
    });

    const topSym = C.SYMBOL_MAP[view.discardTop.symbol];
    const colorPill = document.getElementById('active-color-pill');
    colorPill.textContent = `${C.COLOR_META[view.activeColor].label} • ${topSym ? topSym.label : view.discardTop.symbol}`;
    colorPill.style.borderColor = activeHex;

    const banner = document.getElementById('turn-banner');
    const roundBanner = document.getElementById('round-banner');
    const roundTitle = document.getElementById('round-banner-title');
    const roundSub = document.getElementById('round-banner-sub');
    const nextRoundBtn = document.getElementById('btn-next-round-now');

    if (view.phase === 'finished') {
      banner.className = 'turn-banner';
      banner.textContent = `Match Over — ${view.players[view.winnerIndex].name} is the Last Player Standing!`;
      if (roundBanner) roundBanner.classList.add('hidden');
    } else if (view.phase === 'round_over') {
      const sum = view.lastRoundSummary || {};
      banner.className = 'turn-banner';
      banner.textContent = `Round ${sum.roundNumber || view.roundNumber || 1} Over — Dealing Next Round...`;
      if (roundBanner) {
        roundBanner.classList.remove('hidden');
        const roundDmg = sum.damage || (view.rules && view.rules.roundDamage) || 25;
        if (roundTitle) roundTitle.textContent = `🔥 Round ${sum.roundNumber || view.roundNumber || 1} Winner: ${sum.winnerName || 'Winner'}! (-${roundDmg} HP to opponents)`;
        const koNames = (sum.knockedOutSeats || []).map((s) => view.players[s]?.name).filter(Boolean);
        const koMsg = koNames.length ? ` 💀 ${koNames.join(', ')} knocked out (0 HP — watching)!` : '';
        if (roundSub) roundSub.textContent = `${sum.survivorsCount || 2} players still alive.${koMsg} Next round deals automatically...`;
        const canSkip = state.mode === 'solo' || (state.mode === 'multiplayer' && state.mp.yourSeat === state.mp.hostSeat);
        if (nextRoundBtn) {
          nextRoundBtn.classList.toggle('hidden', !canSkip);
          nextRoundBtn.textContent = `Start Round ${(sum.roundNumber || view.roundNumber || 1) + 1} Now`;
        }
      }
    } else if (view.players[meIdx]?.eliminated || (view.players[meIdx]?.hp <= 0)) {
      banner.className = 'turn-banner';
      banner.textContent = `👁️ Spectating Round ${view.roundNumber || 1} — ${view.players[view.currentPlayer].name}'s Turn...`;
      if (roundBanner) roundBanner.classList.add('hidden');
    } else if (myTurn) {
      banner.className = 'turn-banner your-turn';
      banner.textContent = `Your Turn (Round ${view.roundNumber || 1}) — Match ${C.COLOR_META[view.activeColor].label} or ${topSym.label}!`;
      if (roundBanner) roundBanner.classList.add('hidden');
    } else {
      banner.className = 'turn-banner';
      banner.textContent = `Round ${view.roundNumber || 1} — ${view.players[view.currentPlayer].name}'s Turn...`;
      if (roundBanner) roundBanner.classList.add('hidden');
    }

    const feed = document.getElementById('action-feed');
    feed.innerHTML = '';
    for (const item of (view.log || []).slice(-2)) {
      const line = document.createElement('div');
      line.className = `feed-line type-${item.type}`;
      line.textContent = item.text;
      feed.appendChild(line);
    }

    const me = view.players[meIdx];
    const myHp = typeof me.hp === 'number' ? me.hp : 100;
    const myMaxHp = me.maxHp || (view.rules && view.rules.startingHp) || 100;
    const isKnockedOut = Boolean(me.eliminated || myHp <= 0);
    const isSpectator = Boolean(isKnockedOut || state.spectating || state.spectatorOnly || view.isSpectatorView);
    if (isSpectator) {
      drawBtn.disabled = true;
      drawBtn.classList.remove('highlight');
    }
    if (isSpectator && view.phase === 'playing') {
      banner.className = 'turn-banner';
      banner.textContent = `👁️ Spectating Round ${view.roundNumber || 1} — ${view.players[view.currentPlayer].name}'s Turn...`;
    }
    document.getElementById('self-avatar').innerHTML = Media.renderAvatarHtml(me.name, state.prefs.avatarDataUrl);
    document.getElementById('self-name').textContent = (state.spectatorOnly || view.isSpectatorView) ? 'Spectator' : me.name;
    const selfRoundPill = document.getElementById('self-round-pill');
    if (selfRoundPill) selfRoundPill.textContent = `Round ${view.roundNumber || 1}`;
    const selfHpText = document.getElementById('self-hp-text');
    const selfHpFill = document.getElementById('self-hp-fill');
    if (selfHpText) selfHpText.textContent = (state.spectatorOnly || view.isSpectatorView) ? '👁️ SPECTATING' : (myHp > 0 ? `♥ ${myHp} / ${myMaxHp} HP` : '💀 0 HP (WATCHING)');
    if (selfHpFill) {
      selfHpFill.style.width = `${Math.max(0, Math.min(100, Math.round((myHp / myMaxHp) * 100)))}%`;
      selfHpFill.className = `hp-bar-fill ${getHpColorClass(myHp, myMaxHp)}`;
    }
    document.getElementById('self-score').textContent = `${me.score} pts`;
    document.getElementById('self-card-count').textContent = isSpectator ? 'Spectating' : `${me.cardCount} cards`;
    document.getElementById('self-gogu-status').classList.toggle('hidden', isSpectator || !(me.calledGogu && me.cardCount <= 2));
    document.getElementById('btn-call-gogu').disabled = isSpectator || !(view.phase === 'playing' && !me.calledGogu && (me.cardCount === 1 || (me.cardCount === 2 && myTurn)));
    document.getElementById('btn-pass-draw').classList.toggle('hidden', isSpectator || !(myTurn && view.drawnPlayableCardId && !(view.rules && view.rules.forcePlayDrawn)));
    const leaveOnlineTableBtn = document.getElementById('btn-leave-online-table');
    if (leaveOnlineTableBtn) leaveOnlineTableBtn.classList.add('hidden');

    const handEl = document.getElementById('player-hand');
    handEl.innerHTML = '';
    const cards = isSpectator ? [] : (me.hand || []);
    const evalState = { phase: view.phase, rules: view.rules, activeColor: view.activeColor, currentPlayer: view.currentPlayer, pendingDrawCount: view.pendingDrawCount || 0, pendingDrawType: view.pendingDrawType || null, drawnPlayableCardId: view.drawnPlayableCardId, discardPile: [view.discardTop], players: view.players };
    let hasPlayable = false;
    if (isSpectator && view.phase !== 'finished') {
      const specBox = document.createElement('div');
      specBox.className = 'spectator-hand-box';
      const titleText = isKnockedOut
        ? `👁️ You Were Knocked Out (0 / ${myMaxHp} HP) — Spectating Live!`
        : ((state.spectatorOnly || view.isSpectatorView)
          ? '👁️ Spectating Live Online Match'
          : '👁️ Spectating Live Match — AI Bot Covering Your Seat');
      const subText = isKnockedOut
        ? `Watch the remaining players battle until one survivor has HP left.`
        : ((state.spectatorOnly || view.isSpectatorView)
          ? 'Watching all players live. Use Menu ▾ or Leave Match below anytime.'
          : 'Watch the bots and players live, or jump right back into your seat anytime!');
      specBox.innerHTML = `<strong>${titleText}</strong><span class="muted small">${subText}</span>`;
      const btnRow = document.createElement('div');
      btnRow.className = 'btn-row';
      btnRow.style.justifyContent = 'center';
      if (!isKnockedOut && !state.spectatorOnly && !view.isSpectatorView) {
        const resumePlayBtn = document.createElement('button');
        resumePlayBtn.type = 'button';
        resumePlayBtn.className = 'btn btn-xs btn-accent';
        resumePlayBtn.textContent = '🎮 Resume Playing';
        resumePlayBtn.addEventListener('click', () => setSpectateMode(false));
        btnRow.appendChild(resumePlayBtn);
      }
      const leaveBtn = document.createElement('button');
      leaveBtn.type = 'button';
      leaveBtn.className = 'btn btn-xs btn-danger';
      leaveBtn.textContent = '🚪 Leave Match';
      leaveBtn.addEventListener('click', () => leaveCurrentMatch());
      btnRow.appendChild(leaveBtn);
      specBox.appendChild(btnRow);
      handEl.appendChild(specBox);
    } else {
      for (const card of cards) {
        const playable = myTurn && (!view.drawnPlayableCardId || view.drawnPlayableCardId === card.id) && Engine.canPlayCard(evalState, card);
        if (playable) hasPlayable = true;
        const jumpReady = !myTurn && Engine.canJumpInCard(evalState, meIdx, card);
        const btn = document.createElement('button');
        btn.className = `hand-card-btn ${playable ? 'playable' : (jumpReady ? 'jump-in-ready' : 'unplayable')}`;
        btn.dataset.cardId = card.id;
        btn.appendChild(Renderer.renderCardElement(card, myTheme, state.prefs.cardEffect || 'none'));
        btn.addEventListener('click', () => { if (playable || jumpReady) attemptPlayCard(card, btn); else if (myTurn) Sfx.error(); });
        handEl.appendChild(btn);
      }
    }

    syncTurnTimer(view, hasPlayable);
    runCardTransitionAnimations(prevSnap, view);
    state.prevTableSnap = { mode: state.mode, roomCode: state.mp.roomCode || 'solo', turnNumber: view.turnNumber, discardTopId: view.discardTop ? view.discardTop.id : null, counts: view.players.map((p) => p.cardCount), myHandIds: new Set(cards.map((c) => c.id)) };
  }

  // ========================
  // MULTIPLAYER LOBBY (WebSocket)
  // ========================
  function connectLobbySocket(wsUrl, onOpen) {
    disconnectMultiplayer(false);
    const ws = (window.GoguFirebaseLobby && window.GoguFirebaseLobby.createSocket)
      ? window.GoguFirebaseLobby.createSocket(wsUrl)
      : new WebSocket(wsUrl);
    state.mp.ws = ws;
    state.mp.serverUrl = wsUrl;
    ws.addEventListener('open', () => { if (onOpen) onOpen(ws); });
    ws.addEventListener('message', (evt) => {
      let msg;
      try { msg = JSON.parse(evt.data); } catch (_) { return; }
      if (msg.type === 'error') { Sfx.error(); return showToast(msg.error); }
      if (msg.type === 'room_update') {
        const firstJoin = state.mp.roomCode !== msg.roomCode;
        state.mp.roomCode = msg.roomCode;
        state.mp.isPublic = Boolean(msg.isPublic);
        state.mp.lobbyName = msg.lobbyName || '';
        state.mp.yourSeat = msg.yourSeat;
        if (msg.yourReconnectToken) state.mp.reconnectToken = msg.yourReconnectToken;
        state.mp.hostSeat = msg.hostSeat;
        state.mp.maxPlayers = msg.maxPlayers || 4;
        state.mp.fillWithBots = Boolean(msg.fillWithBots === true);
        if (msg.rules) state.mp.rules = Engine.normalizeRules(msg.rules);
        state.mp.seats = msg.seats;
        if (Array.isArray(msg.playlist)) state.mp.playlist = msg.playlist.slice(0, MAX_MATCH_PLAYLIST_SONGS);
        if (Array.isArray(msg.slotBots)) state.mp.slotBots = msg.slotBots.slice(0, 4);
        state.mp.playAgainVotes = msg.playAgainVotes || [];
        state.mp.humanCount = msg.humanCount || 1;
        state.mpPlayerCount = state.mp.maxPlayers;
        state.mpFillWithBots = state.mp.fillWithBots;
        recordRejoinableLobby({
          roomCode: msg.roomCode,
          serverUrl: state.mp.serverUrl,
          reconnectToken: state.mp.reconnectToken,
          seat: msg.yourSeat,
          playerName: state.prefs.displayName || 'Player',
          hostName: (msg.seats && msg.seats[msg.hostSeat] && msg.seats[msg.hostSeat].name) || 'Host',
          maxPlayers: state.mp.maxPlayers,
          status: msg.status || 'lobby',
          leftAt: null,
        });
        if (firstJoin) {
          state.chatMessages = Array.isArray(msg.chatHistory) ? msg.chatHistory.slice() : [];
          state.chatUnread = 0;
          setChatMode('lobby', true);
        }
        syncPeerThemesFromIndex(msg.seatThemeIndex || []);
        syncPeerMusicFromIndex(msg.seatMusicIndex || [], msg.activeMusicSeat);
        renderLobbyUi();
        renderPublicLobbiesUi();
        renderStartMenuUi();
        if (firstJoin && !msg.spectatorOnly && (msg.status === 'lobby' || !msg.status)) {
          switchView('mp-waiting');
        }
        if (state.publicView && state.publicView.phase === 'finished') renderWinnerModalControls();
        return;
      }
      if (msg.type === 'playlist_song_data' && msg.songId && msg.dataUrl) {
        state.playlistAudioCache[msg.songId] = msg.dataUrl;
        const cur = state.activeMatchPlaylist && state.activeMatchPlaylist[state.activeMatchPlaylistIndex];
        if (cur && cur.id === msg.songId) {
          playMatchPlaylistIndex(state.activeMatchPlaylistIndex);
        }
        return;
      }
      if (msg.type === 'seat_theme_data') return handleDownloadedSeatTheme(msg);
      if (msg.type === 'seat_music_data') return handleDownloadedSeatMusic(msg);
      if (msg.type === 'chat_message' && msg.message) return pushChatMessageLocal(msg.message);
      if (msg.type === 'game_state') {
        const wasOnTable = state.currentView === 'table' && state.mode === 'multiplayer';
        clearSoloTimer();
        state.mode = 'multiplayer';
        state.hasActiveMatch = true;
        state.publicView = msg.state;
        if (msg.state.phase === 'playing') {
          if (msg.state.turnNumber === 1) { state.lastNotifiedTurnKey = null; state.lastNotifiedRoundKey = null; state.prevTableSnap = null; }
          state.lastWinnerAnnounced = null;
          document.getElementById('winner-modal').classList.add('hidden');
        }
        if (msg.spectatorOnly) {
          state.spectating = true;
          state.spectatorOnly = true;
        }
        document.getElementById('match-mode-badge').textContent = (state.spectatorOnly || msg.spectatorOnly)
          ? `👁️ Spectating Lobby: ${msg.roomCode}`
          : `${msg.state.players.length}P Lobby: ${msg.roomCode}`;
        switchView('table');
        if (!wasOnTable && state.prefs.allowSharedContent && state.mp.playlist && state.mp.playlist.length > 0) {
          startMatchPlaylistPlayback(state.mp.playlist);
        }
        if (typeof msg.state.rulesIntroRemainingMs === 'number' && msg.state.rulesIntroRemainingMs > 250) {
          startMatchRulesIntro({
            rules: msg.state.rules || state.mp.rules,
            playerCount: msg.state.players.length,
            durationMs: msg.state.rulesIntroRemainingMs,
            key: `mp-${msg.roomCode}-${msg.state.roundNumber || 1}-${msg.state.turnNumber}`,
            onComplete: () => {
              if (state.currentView === 'table' && state.publicView) renderTable();
            },
          });
        } else if (state.rulesIntro.active) {
          clearMatchRulesIntro();
        }
        renderTable();
        checkVictoryHooks();
      }
    });
    ws.addEventListener('error', () => showToast(`Could not connect to lobby server at ${wsUrl}`));
    ws.addEventListener('close', () => {
      if (state.mp.ws === ws) {
        if (state.mp.roomCode) markRejoinableLobbyLeft(state.mp.roomCode, state.mp.serverUrl);
        state.mp.ws = null;
        state.mp.roomCode = null;
        renderLobbyUi();
        renderRejoinableLobbiesUi();
        renderStartMenuUi();
        renderRoomMusicList();
      }
    });
  }

  const REJOIN_STORAGE_KEY = 'gogu-android-rejoinable-lobbies-v1';

  function loadRejoinableLobbies() {
    try {
      const parsed = JSON.parse(localStorage.getItem(REJOIN_STORAGE_KEY) || '[]');
      state.rejoinableLobbies = Array.isArray(parsed) ? parsed.slice(0, 8) : [];
    } catch (_) {
      state.rejoinableLobbies = [];
    }
    return state.rejoinableLobbies;
  }

  function persistRejoinableLobbies() {
    try { localStorage.setItem(REJOIN_STORAGE_KEY, JSON.stringify((state.rejoinableLobbies || []).slice(0, 8))); } catch (_) {}
  }

  function recordRejoinableLobby(entry) {
    if (!entry || !entry.roomCode || !entry.serverUrl) return;
    const key = `${entry.roomCode.toUpperCase()}@${entry.serverUrl}`;
    const existing = (state.rejoinableLobbies || []).find((r) => `${r.roomCode}@${r.serverUrl}` === key);
    const merged = { ...(existing || {}), ...entry, roomCode: entry.roomCode.toUpperCase(), updatedAt: new Date().toISOString() };
    state.rejoinableLobbies = [merged, ...(state.rejoinableLobbies || []).filter((r) => `${r.roomCode}@${r.serverUrl}` !== key)].slice(0, 8);
    persistRejoinableLobbies();
    renderRejoinableLobbiesUi();
    renderMenuRejoinBanner();
  }

  function markRejoinableLobbyLeft(roomCode, serverUrl) {
    if (!roomCode || !serverUrl) return;
    const key = `${roomCode.toUpperCase()}@${serverUrl}`;
    const item = (state.rejoinableLobbies || []).find((r) => `${r.roomCode}@${r.serverUrl}` === key);
    if (item) {
      item.leftAt = new Date().toISOString();
      item.liveState = 'saved';
      persistRejoinableLobbies();
    }
  }

  function removeRejoinableLobby(roomCode, serverUrl) {
    const key = `${roomCode.toUpperCase()}@${serverUrl}`;
    state.rejoinableLobbies = (state.rejoinableLobbies || []).filter((r) => `${r.roomCode}@${r.serverUrl}` !== key);
    persistRejoinableLobbies();
    renderRejoinableLobbiesUi();
    renderMenuRejoinBanner();
  }

  function getBestRejoinableEntry() {
    return (state.rejoinableLobbies || []).find((r) => {
      if (state.mp.roomCode && r.roomCode === state.mp.roomCode && r.serverUrl === state.mp.serverUrl) return false;
      return r.liveState !== 'ended';
    }) || null;
  }

  function renderMenuRejoinBanner() {
    const banner = document.getElementById('menu-rejoin-banner');
    const sub = document.getElementById('menu-rejoin-sub');
    if (!banner) return;
    const entry = getBestRejoinableEntry();
    if (!entry) { banner.classList.add('hidden'); return; }
    banner.classList.remove('hidden');
    const cleanHost = String(entry.serverUrl || '').replace(/^wss?:\/\//, '');
    if (sub) sub.textContent = `Room ${entry.roomCode} • Seat ${(entry.seat || 0) + 1} (${cleanHost})`;
  }

  function renderRejoinableLobbiesUi() {
    const wrap = document.getElementById('rejoinable-lobbies-list');
    if (!wrap) return;
    const items = (state.rejoinableLobbies || []).filter((r) => !(state.mp.roomCode && r.roomCode === state.mp.roomCode && r.serverUrl === state.mp.serverUrl));
    if (items.length === 0) {
      wrap.innerHTML = '<p class="muted small">No left online lobbies to rejoin right now. If you leave or disconnect from an online game, it appears here so you can jump back in!</p>';
      return;
    }
    wrap.innerHTML = '';
    for (const item of items) {
      const row = document.createElement('div');
      const isLive = item.liveState === 'live';
      const isEnded = item.liveState === 'ended';
      row.className = `rejoinable-row ${isLive ? 'live' : ''}`;
      const cleanHost = String(item.serverUrl || '').replace(/^wss?:\/\//, '');
      const statusText = isLive
        ? (item.status === 'playing' ? 'Live • In Match' : 'Live • Lobby')
        : (isEnded ? 'Ended' : 'Saved • Ready to Rejoin');
      const statusCls = isLive ? 'live' : (isEnded ? 'ended' : '');
      row.innerHTML = `
        <div class="rejoinable-meta">
          <div class="rejoinable-head">
            <span class="room-code-badge" style="font-size:12px;padding:3px 9px;">${escapeHtml(item.roomCode)}</span>
            <span class="rejoin-status-pill ${statusCls}">${escapeHtml(statusText)}</span>
            <span class="muted small" style="margin:0;">Seat ${(item.seat || 0) + 1} • Host: ${escapeHtml(item.hostName || 'Host')}</span>
          </div>
          <span class="muted small" style="margin:0;">Server: ${escapeHtml(cleanHost)}</span>
        </div>
        <div class="btn-row">
          <button class="btn btn-xs ${isEnded ? 'btn-secondary' : 'btn-accent'} btn-rejoin-now" ${isEnded ? 'disabled' : ''}>↩ Rejoin Match</button>
          <button class="btn btn-xs btn-secondary btn-rejoin-remove" title="Remove">✕</button>
        </div>
      `;
      row.querySelector('.btn-rejoin-now').addEventListener('click', () => rejoinSavedLobby(item));
      row.querySelector('.btn-rejoin-remove').addEventListener('click', () => removeRejoinableLobby(item.roomCode, item.serverUrl));
      wrap.appendChild(row);
    }
  }

  async function refreshRejoinableLobbiesStatus() {
    const items = (state.rejoinableLobbies || []).slice();
    if (items.length === 0) return;
    const byServer = new Map();
    for (const item of items) {
      if (!byServer.has(item.serverUrl)) byServer.set(item.serverUrl, []);
      byServer.get(item.serverUrl).push(item);
    }
    for (const [serverUrl, list] of byServer.entries()) {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        try {
          const probe = (window.GoguFirebaseLobby && window.GoguFirebaseLobby.createSocket)
            ? window.GoguFirebaseLobby.createSocket(serverUrl)
            : new WebSocket(serverUrl);
          const t = setTimeout(() => { try { probe.close(); } catch (_) {} done(); }, 2200);
          probe.addEventListener('open', () => {
            probe.send(JSON.stringify({
              type: 'list_rejoinable',
              tokens: list.map((x) => x.reconnectToken).filter(Boolean),
              name: state.prefs.displayName || '',
            }));
          });
          probe.addEventListener('message', (evt) => {
            try {
              const m = JSON.parse(evt.data);
              if (m.type === 'rejoinable_list' && Array.isArray(m.rooms)) {
                const liveMap = new Map(m.rooms.map((r) => [r.roomCode, r]));
                for (const entry of list) {
                  const found = liveMap.get(entry.roomCode);
                  if (found) {
                    entry.liveState = 'live';
                    entry.status = found.status;
                    entry.seat = found.seat;
                    entry.hostName = found.hostName || entry.hostName;
                  } else {
                    entry.liveState = 'ended';
                  }
                }
                persistRejoinableLobbies();
                renderRejoinableLobbiesUi();
                renderMenuRejoinBanner();
              }
            } catch (_) {}
            clearTimeout(t);
            try { probe.close(); } catch (_) {}
            done();
          });
          probe.addEventListener('error', () => { clearTimeout(t); done(); });
        } catch (_) { done(); }
      });
    }
  }

  function rejoinSavedLobby(entry) {
    if (!entry || !entry.roomCode || !entry.serverUrl) return;
    document.getElementById('mp-server-url').value = entry.serverUrl;
    document.getElementById('mp-room-code').value = entry.roomCode;
    const playerName = state.prefs.displayName || entry.playerName || 'Player';
    connectLobbySocket(entry.serverUrl, (ws) => {
      ws.send(JSON.stringify({
        type: 'rejoin_room',
        roomCode: entry.roomCode,
        reconnectToken: entry.reconnectToken || undefined,
        name: playerName,
        avatar: state.prefs.avatarDataUrl,
        cardEffect: state.prefs.cardEffect || 'none',
        theme: state.activeTheme,
        music: getActiveShareableMusicPayload(),
      }));
      showToast(`Rejoining online lobby ${entry.roomCode}...`);
    });
  }

  function disconnectMultiplayer(silent) {
    const leftCode = state.mp.roomCode;
    const leftUrl = state.mp.serverUrl;
    if (leftCode && leftUrl) markRejoinableLobbyLeft(leftCode, leftUrl);
    if (state.mp.ws) { try { state.mp.ws.close(); } catch (_) {} state.mp.ws = null; }
    state.mp.roomCode = null; state.mp.yourSeat = null; state.mp.seats = []; state.mp.playAgainVotes = []; state.mp.playlist = []; state.mp.slotBots = [false, false, false, false];
    state.seatThemes = [null, null, null, null];
    clearTurnTimer();
    renderLobbyUi();
    renderRejoinableLobbiesUi();
    renderStartMenuUi();
    renderRoomMusicList();
    if (!silent) {
      showToast(leftCode ? `Left online lobby ${leftCode} — jump back in from Rejoinable Lobbies!` : 'Left lobby.');
    }
  }

  function renderPublicLobbiesUi() {
    const listEl = document.getElementById('public-lobbies-list');
    const badgeEl = document.getElementById('public-lobbies-count-badge');
    if (!listEl) return;

    const merged = [];
    const seen = new Set();
    for (const item of [...(state.publicLobbiesCloud || []), ...(state.publicLobbiesLan || [])]) {
      const key = `${item.serverUrl || 'firebase://gogu-bde91'}::${item.roomCode}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    merged.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    if (badgeEl) {
      badgeEl.textContent = merged.length > 0 ? `Live • ${merged.length} Open` : 'Live • 0 Open';
    }

    listEl.innerHTML = '';
    if (!merged.length) {
      listEl.innerHTML = `<p class="muted small" style="margin:0;">No open lobbies waiting right now. Tap <strong>🌍 Create Open Lobby</strong> to start a discoverable table — anyone can join without a code!</p>`;
      return;
    }

    for (const item of merged) {
      const isMine = Boolean(state.mp.roomCode && state.mp.roomCode === item.roomCode);
      const card = document.createElement('div');
      card.className = `public-lobby-item ${isMine ? 'is-mine' : ''}`;
      const hpLabel = `${item.startingHp || 100} HP • -${item.roundDamage || 25}/win`;
      const srcBadge = item.source === 'lan' ? '📶 LAN' : '☁️ Online';
      const botLabel = item.fillWithBots ? 'AI Bot Fill' : 'Humans Only';
      card.innerHTML = `
        <div class="public-lobby-head">
          <span class="score-row-left">
            <span class="avatar-sm">${Media.renderAvatarHtml(item.hostName || 'Host', item.hostAvatar || null)}</span>
            <div>
              <strong class="public-lobby-title">${escapeHtml(item.lobbyName || `${item.hostName || 'Host'}'s Open Table`)}</strong>
              <div class="muted small" style="margin:0;">Host: ${escapeHtml(item.hostName || 'Host')} • ${srcBadge}</div>
            </div>
          </span>
          <span class="pill-badge">${item.humanCount || 1} / ${item.maxPlayers || 4} Players</span>
        </div>
        <div class="public-lobby-meta">
          <span class="pill-badge">${escapeHtml(hpLabel)}</span>
          <span class="pill-badge">${botLabel}</span>
        </div>
        <div class="btn-row" style="justify-content:flex-end;"></div>
      `;
      const btnRow = card.querySelector('.btn-row');
      const isPlayingLive = item.status === 'playing' || item.status === 'round_over';
      if (isMine) {
        const tag = document.createElement('span');
        tag.className = 'pill-badge';
        tag.textContent = '✓ Your Open Lobby';
        btnRow.appendChild(tag);
      } else if (isPlayingLive) {
        const specBtn = document.createElement('button');
        specBtn.className = 'btn btn-xs btn-primary';
        specBtn.textContent = '👁️ Spectate Live';
        specBtn.addEventListener('click', () => spectatePublicLobby(item));
        btnRow.appendChild(specBtn);
      } else {
        const joinBtn = document.createElement('button');
        joinBtn.className = 'btn btn-xs btn-accent';
        joinBtn.textContent = 'Join Open Lobby';
        joinBtn.addEventListener('click', () => joinPublicLobby(item));
        btnRow.appendChild(joinBtn);
      }
      listEl.appendChild(card);
    }
  }

  function startWatchingPublicLobbies() {
    if (state.unsubPublicLobbies) return;
    if (window.GoguFirebaseLobby && typeof window.GoguFirebaseLobby.watchPublicLobbies === 'function') {
      state.unsubPublicLobbies = window.GoguFirebaseLobby.watchPublicLobbies((lobbies) => {
        state.publicLobbiesCloud = (lobbies || []).map((l) => ({ ...l, serverUrl: 'firebase://gogu-bde91', source: 'cloud' }));
        renderPublicLobbiesUi();
      });
    }
  }

  async function refreshPublicLobbies(showFeedback = false) {
    startWatchingPublicLobbies();
    if (window.GoguFirebaseLobby && typeof window.GoguFirebaseLobby.listPublicLobbies === 'function') {
      try {
        const cloud = await window.GoguFirebaseLobby.listPublicLobbies();
        state.publicLobbiesCloud = (cloud || []).map((l) => ({ ...l, serverUrl: 'firebase://gogu-bde91', source: 'cloud' }));
      } catch (_) {}
    }
    state.publicLobbiesLan = [];
    if (window.location.protocol.startsWith('http') && !isFirebaseHostedOrigin()) {
      try {
        const resp = await fetch('/api/public-lobbies', { cache: 'no-store' });
        if (resp.ok) {
          const data = await resp.json();
          const wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
          state.publicLobbiesLan = (data.lobbies || []).map((l) => ({ ...l, serverUrl: wsUrl, source: 'lan' }));
        }
      } catch (_) {}
    }
    renderPublicLobbiesUi();
    if (showFeedback) {
      const total = (state.publicLobbiesCloud.length || 0) + (state.publicLobbiesLan.length || 0);
      showToast(total ? `Found ${total} open lobby${total === 1 ? '' : 'ies'}!` : 'Refreshed open lobbies — none waiting right now.');
    }
  }

  function joinPublicLobby(entry) {
    if (!entry || !entry.roomCode) return;
    const wsUrl = entry.serverUrl || 'firebase://gogu-bde91';
    const urlInput = document.getElementById('mp-server-url');
    if (urlInput) urlInput.value = wsUrl;
    state.spectating = false;
    state.spectatorOnly = false;
    connectLobbySocket(wsUrl, (ws) => {
      ws.send(JSON.stringify({
        type: 'join_room',
        roomCode: entry.roomCode,
        name: state.prefs.displayName || 'Guest',
        avatar: state.prefs.avatarDataUrl,
        cardEffect: state.prefs.cardEffect || 'none',
        theme: state.activeTheme,
        music: getActiveShareableMusicPayload(),
      }));
      showToast(`Joining open lobby "${entry.lobbyName || 'Open Table'}"...`);
    });
  }

  function spectatePublicLobby(entry) {
    if (!entry || !entry.roomCode) return;
    const wsUrl = entry.serverUrl || 'firebase://gogu-bde91';
    const urlInput = document.getElementById('mp-server-url');
    if (urlInput) urlInput.value = wsUrl;
    state.spectating = true;
    state.spectatorOnly = true;
    connectLobbySocket(wsUrl, (ws) => {
      ws.send(JSON.stringify({ type: 'spectate_room', roomCode: entry.roomCode }));
      showToast(`👁️ Connecting to spectate "${entry.lobbyName || entry.roomCode}"...`);
    });
  }

  function spectateRoomByCode() {
    let wsUrl = normalizeServerAddress(document.getElementById('mp-server-url').value, state.mp.hostPort || 4785);
    const rawCode = document.getElementById('mp-room-code').value.trim();
    let roomCode = rawCode.toUpperCase();
    if (rawCode.includes('@')) {
      const [c, h] = rawCode.split('@');
      roomCode = c.trim().toUpperCase();
      if (h && h.trim()) {
        wsUrl = normalizeServerAddress(h.trim(), state.mp.hostPort || 4785);
        document.getElementById('mp-server-url').value = wsUrl;
      }
    }
    if (!roomCode) return showToast('Enter a 6-character Lobby Code to spectate.');
    if (!wsUrl) wsUrl = 'firebase://gogu-bde91';
    state.spectating = true;
    state.spectatorOnly = true;
    connectLobbySocket(wsUrl, (ws) => {
      ws.send(JSON.stringify({ type: 'spectate_room', roomCode }));
      showToast(`👁️ Spectating room ${roomCode}...`);
    });
  }

  function renderLobbyUi() {
    const codeBadge = document.getElementById('lobby-code-badge');
    const netInfo = document.getElementById('lobby-network-info');
    const seatsWrap = document.getElementById('lobby-seats');
    const startBtn = document.getElementById('btn-start-mp-match');
    const leaveBtn = document.getElementById('btn-leave-room');
    const syncBtn = document.getElementById('btn-sync-my-theme');
    const shareMusicBtn = document.getElementById('btn-share-my-music-lobby');
    const shareBtn = document.getElementById('btn-android-share');
    const togglePrivacyBtn = document.getElementById('btn-toggle-lobby-privacy');
    const copyCodeBtn = document.getElementById('btn-copy-code');
    const copyWebInviteBtn = document.getElementById('btn-copy-web-invite');
    const copyInviteBtn = document.getElementById('btn-copy-invite');
    const copyPublicInviteBtn = document.getElementById('btn-copy-public-invite');
    const regenBtn = document.getElementById('btn-regen-code');

    const lobbyRulesEl = document.getElementById('lobby-rules-summary');
    if (lobbyRulesEl) {
      const r = state.mp.roomCode ? state.mp.rules : state.prefs.rules;
      lobbyRulesEl.innerHTML = `Active Rules: <strong>${escapeHtml(detectRulePresetName(r))}</strong> (${r.startingHandSize} cards) <button id="btn-lobby-edit-rules" class="btn btn-xs btn-secondary" style="margin-left:6px;">Configure</button>`;
      document.getElementById('btn-lobby-edit-rules')?.addEventListener('click', () => switchView('rules'));
    }

    if (!state.mp.roomCode) {
      codeBadge.textContent = 'Not Connected';
      codeBadge.classList.remove('is-open');
      netInfo.textContent = 'Create an Open Lobby (no code needed!) or a Closed Lobby with a private 6-character code.';
      [startBtn, leaveBtn, syncBtn, shareMusicBtn, togglePrivacyBtn, copyCodeBtn, copyWebInviteBtn, copyInviteBtn, copyPublicInviteBtn, regenBtn].forEach((b) => b && b.classList.add('hidden'));
      if (shareBtn) shareBtn.disabled = true;
      renderHostIpCard();
      return;
    }

    const isHost = state.mp.yourSeat === state.mp.hostSeat;
    const isOpen = Boolean(state.mp.isPublic);
    const isCloud = /^firebase:\/\//i.test(state.mp.serverUrl || '');
    codeBadge.classList.toggle('is-open', isOpen);
    codeBadge.textContent = isOpen ? '🌍 OPEN LOBBY' : `🔒 Code: ${state.mp.roomCode}`;
    const hostPort = getEffectiveHostPort();
    const rawHostClean = (state.mp.serverUrl || '').replace(/^wss?:\/\//, '');
    const lanHost = state.mp.primaryLanIp
      ? `${state.mp.primaryLanIp}:${hostPort}`
      : (rawHostClean && !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(rawHostClean) ? rawHostClean : (state.mp.publicIp ? `${state.mp.publicIp}:${hostPort}` : rawHostClean));
    const pubHost = state.mp.publicIp ? `${state.mp.publicIp}:${hostPort}` : null;
    const webBase = getPublicWebBaseUrl();
    const friendJoinLink = webBase ? `${webBase}/?join=${encodeURIComponent(state.mp.roomCode)}` : null;
    if (isOpen) {
      const displayName = state.mp.lobbyName || 'Open Table';
      netInfo.textContent = isCloud
        ? `🌍 Open & Discoverable: "${displayName}" — anyone on playgogu.web.app, Android, or Desktop can join with one tap (no code needed)!`
        : `🌍 Open LAN Lobby: "${displayName}" — discoverable on your network without a code!`;
    } else if (friendJoinLink) {
      netInfo.textContent = `🔒 Closed Lobby — Send Friend Link: ${friendJoinLink}  (Code: ${state.mp.roomCode})`;
    } else if (pubHost) {
      netInfo.textContent = `🔒 Closed Lobby — LAN Invite: ${state.mp.roomCode}@${lanHost}  |  Public Invite: ${state.mp.roomCode}@${pubHost}`;
    } else {
      netInfo.textContent = `🔒 Closed Lobby — Share Code "${state.mp.roomCode}" or Invite "${state.mp.roomCode}@${lanHost}"`;
    }
    startBtn.classList.toggle('hidden', !isHost);
    startBtn.textContent = `Start ${state.mp.maxPlayers}-Player Match`;
    if (togglePrivacyBtn) {
      togglePrivacyBtn.classList.toggle('hidden', !isHost);
      togglePrivacyBtn.textContent = isOpen ? '🔒 Switch to Closed (Code)' : '🌍 Make Open (No Code)';
    }
    regenBtn.classList.toggle('hidden', !isHost || isOpen);
    [leaveBtn, syncBtn, shareMusicBtn].forEach((b) => b && b.classList.remove('hidden'));
    if (copyCodeBtn) copyCodeBtn.classList.toggle('hidden', isOpen);
    if (copyInviteBtn) copyInviteBtn.classList.toggle('hidden', isOpen || isCloud);
    if (copyWebInviteBtn) copyWebInviteBtn.classList.toggle('hidden', !friendJoinLink || isOpen);
    if (copyPublicInviteBtn) copyPublicInviteBtn.classList.toggle('hidden', isOpen || isCloud || !pubHost);
    if (shareBtn) shareBtn.disabled = false;
    renderHostIpCard();

    const returnWaitBtn = document.getElementById('btn-mp-return-waiting');
    if (returnWaitBtn) returnWaitBtn.classList.toggle('hidden', !state.mp.roomCode);
    const waitTitle = document.getElementById('mp-waiting-title');
    if (waitTitle) waitTitle.textContent = state.mp.lobbyName || (state.mp.roomCode ? `Room ${state.mp.roomCode}` : 'Multiplayer Waiting Room');
    const leaderTag = document.getElementById('mp-rules-leader-tag');
    if (leaderTag) leaderTag.textContent = isHost ? 'You are Room Leader' : 'Room Leader Only';

    seatsWrap.innerHTML = '';
    for (const s of state.mp.seats) {
      const div = document.createElement('div');
      const isOpenSlot = !s.occupied && !s.isBot;
      const isBotSlot = !s.occupied && s.isBot;
      div.className = `lobby-seat ${s.occupied ? 'human' : (isBotSlot ? 'bot-slot' : 'open-slot')}`;
      const top = document.createElement('div');
      top.className = 'lobby-seat-top';
      const themeTag = s.themeMeta && s.themeMeta.name ? ` • 🎨 ${escapeHtml(s.themeMeta.name)}` : '';
      const roleLabel = s.isHost ? '👑 ROOM LEADER' : (s.occupied ? 'HUMAN' : (isBotSlot ? '🤖 CPU BOT' : 'OPEN SLOT'));
      top.innerHTML = `
        <span class="score-row-left">
          <span class="avatar-sm">${s.occupied ? Media.renderAvatarHtml(s.name, getAvatarForSeat(s.seat)) : (isBotSlot ? '🤖' : '+')}</span>
          <span>Seat ${s.seat + 1}: <strong>${escapeHtml(s.occupied ? s.name : (isBotSlot ? s.name : 'Open Slot — Waiting...'))}</strong>${s.seat === state.mp.yourSeat ? ' (You)' : ''}${themeTag}</span>
        </span>
        <span class="muted small" style="margin:0;">${roleLabel}</span>
      `;
      div.appendChild(top);

      if (isHost && !s.occupied) {
        const slotBtns = document.createElement('div');
        slotBtns.className = 'btn-row';
        slotBtns.style.justifyContent = 'flex-end';
        slotBtns.style.marginTop = '6px';
        const toggleBotBtn = document.createElement('button');
        toggleBotBtn.type = 'button';
        toggleBotBtn.className = isOpenSlot ? 'btn btn-xs btn-primary' : 'btn btn-xs btn-secondary';
        toggleBotBtn.textContent = isOpenSlot ? '🤖 Replace with Bot' : '↺ Re-open Slot';
        toggleBotBtn.addEventListener('click', () => {
          if (state.mp.ws && state.mp.ws.readyState === 1) {
            state.mp.ws.send(JSON.stringify({ type: 'set_slot_bot', targetSeat: s.seat, isBot: isOpenSlot }));
          }
        });
        slotBtns.appendChild(toggleBotBtn);
        div.appendChild(slotBtns);
      }
      seatsWrap.appendChild(div);
    }

    renderWaitingThemePickers();
    renderWaitingRoomRulesEditor(
      'mp-waiting-rules-editor',
      'mp-rules-preset-badge',
      state.mp.rules || state.prefs.rules,
      isHost,
      (nextRules) => {
        if (!isHost || !state.mp.ws || state.mp.ws.readyState !== 1) return;
        const clean = Engine.normalizeRules(nextRules);
        state.mp.rules = clean;
        state.mp.ws.send(JSON.stringify({ type: 'set_room_options', rules: clean }));
        renderLobbyUi();
      }
    );
    renderPlaylistTrackSelects();
    renderMpPlaylistUi();
  }

  function getActiveShareableMusicPayload() {
    if (!state.prefs.shareMyMusic) return null;
    if (state.currentAudioSource && !state.currentAudioSource.isPeer && state.currentAudioSource.dataUrl) {
      return { name: state.currentAudioSource.name, dataUrl: state.currentAudioSource.dataUrl };
    }
    return null;
  }

  function isPrivateOrLocalHost(hostname) {
    const h = String(hostname || '').toLowerCase();
    return !h || h === 'localhost' || h === '127.0.0.1' || /^192\.168\./.test(h) || /^10\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
  }

  function getPublicWebBaseUrl() {
    if (state.mp.publicWebUrl) return String(state.mp.publicWebUrl).replace(/\/$/, '');
    if (window.location.protocol.startsWith('http') && !isPrivateOrLocalHost(window.location.hostname)) {
      return window.location.origin.replace(/\/$/, '');
    }
    return null;
  }

  function getEffectiveHostPort() {
    if (state.mp.serverUrl) {
      try {
        const u = new URL(state.mp.serverUrl);
        if (u.port) return u.port;
      } catch (_) {}
    }
    return String(state.mp.hostPort || (window.location.port || 4785));
  }

  function isFirebaseHostedOrigin() {
    return typeof window !== 'undefined' && /(\.(web\.app|firebaseapp\.com)|^(www\.)?playgogu\.com)$/i.test(window.location.hostname || '');
  }

  function normalizeServerAddress(raw, defaultPort = 4785) {
    let val = String(raw || '').trim();
    if (!val) return '';
    if (/^firebase:\/\//i.test(val)) return val;
    if (/^https:\/\//i.test(val)) val = val.replace(/^https:\/\//i, 'wss://');
    else if (/^http:\/\//i.test(val)) val = val.replace(/^http:\/\//i, 'ws://');
    else if (!/^wss?:\/\//i.test(val)) val = `ws://${val}`;
    try {
      const u = new URL(val);
      // Never force a custom port onto secure wss:// tunnel/cloud URLs
      if (!u.port && u.protocol === 'ws:' && isPrivateOrLocalHost(u.hostname)) {
        u.port = String(defaultPort);
      } else if (!u.port && u.protocol === 'ws:' && /^(\d{1,3}\.){3}\d{1,3}$/.test(u.hostname)) {
        u.port = String(defaultPort);
      }
      return u.toString().replace(/\/$/, '');
    } catch (_) {
      return val;
    }
  }

  function renderHostIpCard() {
    const port = getEffectiveHostPort();
    const webEl = document.getElementById('host-web-link-display');
    const lanEl = document.getElementById('host-lan-ip-display');
    const pubEl = document.getElementById('host-public-ip-display');
    const copyWebBtn = document.getElementById('btn-copy-web-link');
    const copyLanBtn = document.getElementById('btn-copy-lan-ip');
    const copyPubBtn = document.getElementById('btn-copy-public-ip');
    const webBase = getPublicWebBaseUrl();
    const fullWebLink = webBase
      ? (state.mp.roomCode ? `${webBase}/?join=${encodeURIComponent(state.mp.roomCode)}` : webBase)
      : null;
    if (webEl) webEl.textContent = fullWebLink || 'Run Online Web Host launcher to get a public link';
    if (copyWebBtn) copyWebBtn.disabled = !fullWebLink;
    if (lanEl) lanEl.textContent = state.mp.primaryLanIp ? `${state.mp.primaryLanIp}:${port}` : 'Use Host PC LAN IP';
    if (pubEl) pubEl.textContent = state.mp.publicIp ? `${state.mp.publicIp}:${port}` : 'Unavailable (Offline)';
    if (copyLanBtn) copyLanBtn.disabled = !state.mp.primaryLanIp;
    if (copyPubBtn) copyPubBtn.disabled = !state.mp.publicIp;
  }

  async function refreshHostNetworkInfo(forceRefresh = false) {
    let info = null;
    if (window.location.protocol.startsWith('http')) {
      try {
        const resp = await fetch(`/api/network-info${forceRefresh ? '?refresh=1' : ''}`, { cache: 'no-store' });
        if (resp.ok) info = await resp.json();
      } catch (_) {}
    }
    if (!info || !info.publicIp) {
      try {
        const r = await fetch('https://api4.ipify.org?format=json');
        if (r.ok) {
          const d = await r.json();
          info = { ...(info || {}), publicIp: d.ip || null };
        }
      } catch (_) {}
    }

    if (info) {
      if (Array.isArray(info.lanIps)) state.mp.lanIps = info.lanIps;
      if (info.primaryLanIp || (info.lanIps && info.lanIps[0])) {
        state.mp.primaryLanIp = info.primaryLanIp || info.lanIps[0];
      } else if (window.location.hostname && !/^(127\.0\.0\.1|localhost)$/i.test(window.location.hostname)) {
        state.mp.primaryLanIp = window.location.hostname;
      }
      if (info.publicIp) state.mp.publicIp = info.publicIp;
      if (info.publicWebUrl) state.mp.publicWebUrl = info.publicWebUrl;
      if (info.port) state.mp.hostPort = info.port;
    }

    const input = document.getElementById('mp-server-url');
    if (input) {
      const cur = input.value.trim();
      const isLocalOrBlank = !cur || /^wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(cur);
      const isPublicOrigin = window.location.protocol.startsWith('http') && !isPrivateOrLocalHost(window.location.hostname);
      if (isFirebaseHostedOrigin() && isLocalOrBlank) {
        input.value = 'firebase://gogu-bde91';
      } else if (isPublicOrigin && isLocalOrBlank) {
        input.value = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
      } else if (isLocalOrBlank && state.mp.publicWebUrl) {
        input.value = state.mp.publicWebUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
      } else if (isLocalOrBlank && (state.mp.primaryLanIp || state.mp.publicIp)) {
        const preferredIp = state.mp.primaryLanIp || state.mp.publicIp;
        input.value = `ws://${preferredIp}:${state.mp.hostPort || 4785}`;
      }
    }
    renderHostIpCard();
    if (state.mp.roomCode) renderLobbyUi();
  }

  function getPreferredShareServerUrl() {
    const webBase = getPublicWebBaseUrl();
    if (webBase) return webBase.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    const port = getEffectiveHostPort();
    if (state.mp.primaryLanIp) return `ws://${state.mp.primaryLanIp}:${port}`;
    if (state.mp.publicIp) return `ws://${state.mp.publicIp}:${port}`;
    return state.mp.serverUrl || '';
  }

  async function hostRoom(isPublic = false) {
    const openFlag = Boolean(isPublic === true);
    const lobbyNameInput = document.getElementById('mp-lobby-name');
    const customLobbyName = lobbyNameInput ? lobbyNameInput.value.trim().slice(0, 40) : '';
    let wsUrl = normalizeServerAddress(document.getElementById('mp-server-url').value, state.mp.hostPort || 4785);
    const isPublicOrigin = window.location.protocol.startsWith('http') && !isPrivateOrLocalHost(window.location.hostname);
    if (openFlag && !/^firebase:\/\//i.test(wsUrl) && window.GoguFirebase && typeof window.GoguFirebase.ensureReady === 'function') {
      await window.GoguFirebase.ensureReady();
      if (window.GoguFirebase.dbReady && (isFirebaseHostedOrigin() || !wsUrl || isPrivateOrLocalHost(window.location.hostname))) {
        wsUrl = 'firebase://gogu-bde91';
      }
    }
    if (!wsUrl || /^wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(wsUrl)) {
      if (isFirebaseHostedOrigin()) {
        wsUrl = 'firebase://gogu-bde91';
      } else if (isPublicOrigin) {
        wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
      } else if (state.mp.publicWebUrl) {
        wsUrl = state.mp.publicWebUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
      } else if (state.mp.primaryLanIp) {
        wsUrl = `ws://${state.mp.primaryLanIp}:${state.mp.hostPort || 4785}`;
      } else if (window.location.protocol.startsWith('http')) {
        wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
      }
    }
    if (!wsUrl) wsUrl = 'firebase://gogu-bde91';
    document.getElementById('mp-server-url').value = wsUrl;
    state.spectating = false;
    state.spectatorOnly = false;
    connectLobbySocket(wsUrl, (ws) => {
      ws.send(JSON.stringify({
        type: 'create_room',
        isPublic: openFlag,
        lobbyName: customLobbyName,
        name: state.prefs.displayName || 'Host',
        avatar: state.prefs.avatarDataUrl,
        cardEffect: state.prefs.cardEffect || 'none',
        theme: state.activeTheme,
        music: getActiveShareableMusicPayload(),
        maxPlayers: Engine.clampPlayerCount(state.mpPlayerCount),
        fillWithBots: state.mpFillWithBots,
        rules: Engine.normalizeRules(state.prefs.rules),
      }));
      unlockBadge('MULTIPLAYER_HOST');
      const webBase = getPublicWebBaseUrl();
      if (openFlag) {
        showToast('🌍 Created Open Lobby! Players can now discover & join without a code!');
      } else {
        showToast(webBase
          ? '🔒 Closed Lobby created! Tap "Copy Friend Web Link" or share the 6-character code.'
          : `🔒 Closed ${state.mpPlayerCount}-Player Lobby hosted on ${wsUrl.replace(/^wss?:\/\//, '')}!`);
      }
    });
  }

  function joinRoom() {
    let wsUrl = normalizeServerAddress(document.getElementById('mp-server-url').value, state.mp.hostPort || 4785);
    const rawCode = document.getElementById('mp-room-code').value.trim();
    let roomCode = rawCode.toUpperCase();
    if (rawCode.includes('@')) {
      const [c, h] = rawCode.split('@');
      roomCode = c.trim().toUpperCase();
      if (h && h.trim()) {
        wsUrl = normalizeServerAddress(h.trim(), state.mp.hostPort || 4785);
        document.getElementById('mp-server-url').value = wsUrl;
      }
    }
    if (!wsUrl || !roomCode) return showToast('Enter Lobby Code and Host IP Address.');
    state.spectating = false;
    state.spectatorOnly = false;
    connectLobbySocket(wsUrl, (ws) => {
      ws.send(JSON.stringify({ type: 'join_room', roomCode, name: state.prefs.displayName || 'Player', avatar: state.prefs.avatarDataUrl, cardEffect: state.prefs.cardEffect || 'none', theme: state.activeTheme, music: getActiveShareableMusicPayload() }));
    });
  }

  function finishStartupGoogleGate() {
    const gModal = document.getElementById('google-startup-modal');
    if (gModal) gModal.classList.add('hidden');
    if (Notifs) Notifs.requestPermissionIfNeeded(false);
    if (!state.prefs.sharedContentAsked) {
      const scModal = document.getElementById('shared-content-modal');
      if (scModal) scModal.classList.remove('hidden');
    }
  }

  function showStartupGooglePromptIfNeeded() {
    if (state.googleStatus && state.googleStatus.signedIn) {
      finishStartupGoogleGate();
      return;
    }
    const gModal = document.getElementById('google-startup-modal');
    if (gModal) {
      gModal.classList.remove('hidden');
      // Avoid racing an unsolicited background native sign-in call against an immediate user button tap on Android.
      // Only run silent Google One Tap on Web where it doesn't collide with native CredentialManager callbacks.
      const hasNativeGoogle = Boolean(window.GoguNativeGoogleSignIn && typeof window.GoguNativeGoogleSignIn.signIn === 'function');
      if (!hasNativeGoogle) {
        GoogleAcct.tryAutoPromptGoogleSignIn().then(async (res) => {
          if (res && res.ok && res.status) {
            await applySignedInGoogleProfile(res.status);
            showToast(`Signed in with Google as ${res.status.name}!`);
            finishStartupGoogleGate();
          }
        }).catch(() => {});
      }
    } else {
      finishStartupGoogleGate();
    }
  }

  function setupSplashScreen() {
    const splash = document.getElementById('splash-screen');
    if (!splash) return;
    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      splash.classList.add('fade-out');
      setTimeout(() => {
        splash.classList.add('hidden');
        showStartupGooglePromptIfNeeded();
      }, 480);
    };
    splash.addEventListener('click', dismiss);
    window.addEventListener('keydown', dismiss, { once: true });
    setTimeout(dismiss, 2200);
  }

  async function init() {
    await loadUserPrefs();
    state.googleStatus = await GoogleAcct.init((updated) => { state.googleStatus = updated; renderGoogleView(); });
    if (state.googleStatus.signedIn && state.prefs.displayName === 'Player 1' && state.googleStatus.name) {
      await saveUserPrefs({ displayName: state.googleStatus.name, avatarDataUrl: state.googleStatus.picture || state.prefs.avatarDataUrl });
    }
    if (isFirebaseHostedOrigin()) {
      document.getElementById('mp-server-url').value = 'firebase://gogu-bde91';
    } else if (window.location.protocol.startsWith('http') && !/^(127\.0\.0\.1|localhost)$/i.test(window.location.hostname)) {
      document.getElementById('mp-server-url').value = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
    }
    refreshHostNetworkInfo(false);

    setupSplashScreen();

    document.querySelectorAll('.nav-tab').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    document.querySelectorAll('[data-menu-nav]').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.menuNav)));
    document.getElementById('menu-profile-chip').addEventListener('click', () => switchView('google'));
    document.getElementById('google-pill').addEventListener('click', () => switchView('google'));

    // Main Menu, Solo Setup, Multiplayer Waiting Room & Playlist Controls
    document.getElementById('btn-open-solo-setup')?.addEventListener('click', () => switchView('solo-setup'));
    document.getElementById('btn-open-multiplayer-hub')?.addEventListener('click', () => switchView('multiplayer'));
    document.getElementById('btn-solo-setup-back')?.addEventListener('click', () => switchView('menu'));
    document.getElementById('btn-solo-open-rules')?.addEventListener('click', () => switchView('rules'));
    document.getElementById('btn-mp-hub-back')?.addEventListener('click', () => switchView('menu'));
    document.getElementById('btn-mp-return-waiting')?.addEventListener('click', () => switchView('mp-waiting'));
    document.getElementById('btn-waiting-open-rules')?.addEventListener('click', () => switchView('rules'));

    // Solo Playlist Queue (Max 10 Songs)
    document.getElementById('btn-solo-playlist-add')?.addEventListener('click', async () => {
      if ((state.soloPlaylist || []).length >= MAX_MATCH_PLAYLIST_SONGS) return showToast(`Maximum ${MAX_MATCH_PLAYLIST_SONGS} songs per match!`);
      const sel = document.getElementById('solo-playlist-track-select');
      const trackId = sel && sel.value;
      const track = (state.myMusicTracks || []).find((t) => t.id === trackId);
      if (!track) return showToast('Upload a song first using + Upload Song.');
      state.soloPlaylist.push({ id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, trackId: track.id, name: track.name, kind: 'audio' });
      await persistSoloPlaylist();
      showToast(`Added "${track.name}" to Solo playlist (${state.soloPlaylist.length}/${MAX_MATCH_PLAYLIST_SONGS})!`);
    });
    document.getElementById('input-solo-playlist-upload')?.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if ((state.soloPlaylist || []).length >= MAX_MATCH_PLAYLIST_SONGS) return showToast(`Maximum ${MAX_MATCH_PLAYLIST_SONGS} songs per match!`);
      await uploadCustomMusicFile(f);
      const newest = state.myMusicTracks && state.myMusicTracks[0];
      if (newest) {
        state.soloPlaylist.push({ id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, trackId: newest.id, name: newest.name, kind: 'audio' });
        await persistSoloPlaylist();
        renderPlaylistTrackSelects();
      }
    });
    document.getElementById('btn-solo-playlist-add-spotify')?.addEventListener('click', async () => {
      if ((state.soloPlaylist || []).length >= MAX_MATCH_PLAYLIST_SONGS) return showToast(`Maximum ${MAX_MATCH_PLAYLIST_SONGS} songs per match!`);
      const inp = document.getElementById('input-solo-playlist-spotify');
      const parsed = parseSpotifyLinkQuick(inp && inp.value);
      if (!parsed) return showToast('Paste a valid Spotify track or playlist link (open.spotify.com/...).');
      state.soloPlaylist.push({ id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: `Spotify ${parsed.type.toUpperCase()}`, kind: 'spotify', spotifyUri: parsed.uri, embedUrl: parsed.embedUrl });
      if (inp) inp.value = '';
      await persistSoloPlaylist();
      showToast(`Added Spotify item to Solo playlist (${state.soloPlaylist.length}/${MAX_MATCH_PLAYLIST_SONGS})!`);
    });
    document.getElementById('btn-solo-playlist-clear')?.addEventListener('click', async () => {
      state.soloPlaylist = [];
      await persistSoloPlaylist();
      showToast('Cleared Solo match playlist.');
    });

    // Multiplayer Waiting Room Shared Playlist Queue (Max 10 Songs)
    document.getElementById('btn-mp-playlist-add')?.addEventListener('click', async () => {
      if (!state.mp.ws || state.mp.ws.readyState !== 1) return showToast('Join or open a room first.');
      if ((state.mp.playlist || []).length >= MAX_MATCH_PLAYLIST_SONGS) return showToast(`Match playlist is full (max ${MAX_MATCH_PLAYLIST_SONGS} songs)!`);
      const sel = document.getElementById('mp-playlist-track-select');
      const trackId = sel && sel.value;
      const track = (state.myMusicTracks || []).find((t) => t.id === trackId);
      if (!track) return showToast('Upload a song first using + Upload Song to Room.');
      const dataUrl = await Storage.get('music', track.id);
      if (!dataUrl) return showToast('Could not read audio track.');
      state.mp.ws.send(JSON.stringify({ type: 'add_playlist_song', song: { kind: 'audio', name: track.name, dataUrl } }));
      showToast(`Added "${track.name}" to room match playlist!`);
    });
    document.getElementById('input-mp-playlist-upload')?.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (!state.mp.ws || state.mp.ws.readyState !== 1) return showToast('Join or open a room first.');
      if ((state.mp.playlist || []).length >= MAX_MATCH_PLAYLIST_SONGS) return showToast(`Match playlist is full (max ${MAX_MATCH_PLAYLIST_SONGS} songs)!`);
      try {
        const { name, dataUrl } = await Media.readAudioFile(f);
        state.mp.ws.send(JSON.stringify({ type: 'add_playlist_song', song: { kind: 'audio', name, dataUrl } }));
        showToast(`Added "${name}" to room match playlist!`);
      } catch (err) {
        showToast(err.message || 'Could not upload song.');
      }
    });
    document.getElementById('btn-mp-playlist-add-spotify')?.addEventListener('click', () => {
      if (!state.mp.ws || state.mp.ws.readyState !== 1) return showToast('Join or open a room first.');
      if ((state.mp.playlist || []).length >= MAX_MATCH_PLAYLIST_SONGS) return showToast(`Match playlist is full (max ${MAX_MATCH_PLAYLIST_SONGS} songs)!`);
      const inp = document.getElementById('input-mp-playlist-spotify');
      const parsed = parseSpotifyLinkQuick(inp && inp.value);
      if (!parsed) return showToast('Paste a valid Spotify track or playlist link (open.spotify.com/...).');
      state.mp.ws.send(JSON.stringify({ type: 'add_playlist_song', song: { kind: 'spotify', name: `Spotify ${parsed.type.toUpperCase()}`, spotifyUri: parsed.uri, embedUrl: parsed.embedUrl } }));
      if (inp) inp.value = '';
      showToast('Added Spotify pick to room match playlist!');
    });

    // Auto-advance queued match playlist songs when audio track finishes
    const musicAudioEl = document.getElementById('gogu-music-audio');
    if (musicAudioEl) {
      musicAudioEl.addEventListener('ended', () => {
        if (state.activeMatchPlaylist && state.activeMatchPlaylist.length > 1) {
          playMatchPlaylistIndex(state.activeMatchPlaylistIndex + 1);
        }
      });
    }

    document.querySelectorAll('[data-solo-count]').forEach((btn) => btn.addEventListener('click', () => { state.soloPlayerCount = Engine.clampPlayerCount(Number(btn.dataset.soloCount)); renderStartMenuUi(); renderSoloSetupUi(); }));
    document.querySelectorAll('[data-mp-count]').forEach((btn) => btn.addEventListener('click', () => { state.mpPlayerCount = Engine.clampPlayerCount(Number(btn.dataset.mpCount)); renderStartMenuUi(); }));
    document.getElementById('chk-menu-bot-fill')?.addEventListener('change', (e) => { state.mpFillWithBots = e.target.checked; renderStartMenuUi(); });
    document.getElementById('mp-max-players').addEventListener('change', (e) => { state.mpPlayerCount = Engine.clampPlayerCount(Number(e.target.value)); renderStartMenuUi(); });
    document.getElementById('chk-mp-bot-fill').addEventListener('change', (e) => { state.mpFillWithBots = e.target.checked; renderStartMenuUi(); });
    document.getElementById('btn-menu-start-solo').addEventListener('click', () => startSoloMatch(false, true));
    document.getElementById('btn-menu-spectate-solo')?.addEventListener('click', () => startSoloSpectate());
    document.getElementById('btn-menu-resume')?.addEventListener('click', () => switchView('table'));
    document.getElementById('btn-table-menu-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleTableMenuDropdown();
    });
    document.getElementById('btn-table-menu-spectate')?.addEventListener('click', (e) => {
      e.stopPropagation();
      setSpectateMode(!state.spectating);
    });
    document.getElementById('btn-table-menu-leave')?.addEventListener('click', (e) => {
      e.stopPropagation();
      leaveCurrentMatch();
    });
    document.addEventListener('click', (e) => {
      const wrap = document.querySelector('.table-menu-wrap');
      if (wrap && !wrap.contains(e.target)) closeTableMenuDropdown();
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTableMenuDropdown(); });
    document.getElementById('btn-menu-host-open-lobby')?.addEventListener('click', () => { switchView('multiplayer'); hostRoom(true); });
    document.getElementById('btn-menu-host-lobby')?.addEventListener('click', () => { switchView('multiplayer'); hostRoom(false); });
    document.getElementById('btn-menu-browse-open')?.addEventListener('click', () => { switchView('multiplayer'); document.getElementById('public-lobbies-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    document.getElementById('btn-menu-join-lobby')?.addEventListener('click', () => { switchView('multiplayer'); document.getElementById('mp-room-code').focus(); });
    document.getElementById('btn-menu-rejoin-lobbies')?.addEventListener('click', () => { switchView('multiplayer'); document.getElementById('rejoinable-lobbies-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    document.getElementById('btn-menu-quick-rejoin')?.addEventListener('click', () => { const e = getBestRejoinableEntry(); if (e) rejoinSavedLobby(e); });
    document.getElementById('btn-leave-online-table')?.addEventListener('click', () => { disconnectMultiplayer(false); switchView('multiplayer'); refreshRejoinableLobbiesStatus(); });
    document.getElementById('btn-refresh-rejoinable')?.addEventListener('click', async () => { await refreshRejoinableLobbiesStatus(); showToast('Checked live status of rejoinable lobbies!'); });
    document.getElementById('btn-clear-rejoinable')?.addEventListener('click', () => { state.rejoinableLobbies = []; persistRejoinableLobbies(); renderRejoinableLobbiesUi(); renderMenuRejoinBanner(); showToast('Cleared rejoinable lobbies list.'); });
    document.getElementById('btn-menu-open-chat').addEventListener('click', () => toggleChatDrawer(true));
    document.getElementById('btn-menu-open-rules').addEventListener('click', () => document.getElementById('rules-modal').classList.remove('hidden'));
    document.getElementById('btn-back-to-menu')?.addEventListener('click', () => switchView('menu'));
    document.getElementById('btn-winner-menu').addEventListener('click', () => { document.getElementById('winner-modal').classList.add('hidden'); leaveCurrentMatch(); });

    // Google Account Controls & Official Startup Prompt
    let googleSignInBusy = false;
    const triggerOfficialGoogleSignIn = async (fromStartupModal) => {
      if (googleSignInBusy) return;
      googleSignInBusy = true;
      const startupBtn = document.getElementById('btn-startup-google-signin');
      const oauthBtn = document.getElementById('btn-google-oauth');
      const activeBtn = fromStartupModal ? startupBtn : oauthBtn;
      const labelSpan = activeBtn ? activeBtn.querySelector('span') : null;
      const origLabel = labelSpan ? labelSpan.textContent : (activeBtn ? activeBtn.textContent : '');
      if (activeBtn) activeBtn.disabled = true;
      if (labelSpan) labelSpan.textContent = 'Opening Google Sign-In...';
      try {
        const res = await GoogleAcct.signInWithGoogleOAuth();
        if (!res.ok) {
          if (res.cancelled) {
            showToast('Google Sign-In cancelled — tap Sign in with Google again or use Google tab.');
          } else {
            showToast(res.error || 'Could not complete Google Sign-In. You can also sign in from the Google tab.');
          }
          return;
        }
        await applySignedInGoogleProfile(res.status);
        showToast(`Signed in with Google as ${res.status.name}!`);
        if (fromStartupModal) finishStartupGoogleGate();
      } finally {
        googleSignInBusy = false;
        if (activeBtn) activeBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = origLabel;
      }
    };
    document.getElementById('btn-google-oauth').addEventListener('click', () => triggerOfficialGoogleSignIn(false));
    document.getElementById('btn-startup-google-signin')?.addEventListener('click', () => triggerOfficialGoogleSignIn(true));
    document.getElementById('btn-startup-continue-guest')?.addEventListener('click', () => finishStartupGoogleGate());
    if (Notifs) {
      Notifs.onPermissionChange = (granted) => {
        renderNotificationPermissionUi();
        if (granted) showToast('Official Android badge notifications enabled!');
      };
    }
    document.getElementById('btn-enable-badge-notifs')?.addEventListener('click', () => {
      if (Notifs) Notifs.requestPermissionIfNeeded(true);
    });
    document.getElementById('btn-test-badge-notif')?.addEventListener('click', () => {
      if (!Notifs) return;
      if (!Notifs.checkPermissionGranted()) {
        Notifs.requestPermissionIfNeeded(true);
      }
      Notifs.notifyBadgeUnlocked('Gogu Badge Alerts Active', 'Official Android badge notifications & app icon dots are ready!');
    });
    document.getElementById('badge-unlock-banner')?.addEventListener('click', () => switchView('google'));
    document.getElementById('btn-google-local-signin').addEventListener('click', async () => {
      const email = document.getElementById('input-google-email').value;
      const name = document.getElementById('input-google-name').value;
      const res = await GoogleAcct.signInWithLocalGoogleProfile({ email, name, picture: state.prefs.avatarDataUrl });
      if (!res.ok) return showToast(res.error);
      await applySignedInGoogleProfile(res.status);
      showToast(`Linked Google Account (${res.status.email})!`);
    });
    document.getElementById('btn-google-signout').addEventListener('click', async () => {
      state.googleStatus = await GoogleAcct.signOut();
      renderGoogleView();
      showToast('Signed out of Google Account.');
    });
    document.getElementById('btn-save-google-client-id').addEventListener('click', async () => {
      const cid = document.getElementById('input-google-client-id').value;
      state.googleStatus = await GoogleAcct.setClientId(cid);
      renderGoogleView();
      showToast('Saved Google OAuth Client ID!');
    });
    document.getElementById('btn-google-export-backup').addEventListener('click', async () => {
      const backup = {
        exportedAt: new Date().toISOString(),
        googleAccount: GoogleAcct.getStatus(),
        prefs: state.prefs,
        matchHistory: state.matchHistory,
        downloadedThemesList: state.downloadedThemesList,
      };
      await GoogleAcct.markCloudSync();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'gogu-google-account-backup.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported Google Account backup!');
    });
    document.getElementById('btn-google-import-backup').addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          if (parsed.prefs) await saveUserPrefs(parsed.prefs);
          if (Array.isArray(parsed.matchHistory)) {
            await Storage.set('kv', 'match_history_v1', parsed.matchHistory);
            await refreshLeaderboardAndHistory();
          }
          showToast('Restored Google Account backup!');
        } catch (err) {
          showToast(`Invalid backup file: ${err.message}`);
        }
      };
      input.click();
    });

    // Shared Content, Profile, Music, Chat, Rules, Leaderboard & Gameplay listeners
    document.getElementById('btn-first-allow-shared').addEventListener('click', async () => { document.getElementById('shared-content-modal').classList.add('hidden'); await setAllowSharedContent(true, true); });
    document.getElementById('btn-first-deny-shared').addEventListener('click', async () => { document.getElementById('shared-content-modal').classList.add('hidden'); await setAllowSharedContent(false, true); });
    document.getElementById('btn-shared-toggle-pill').addEventListener('click', () => setAllowSharedContent(!state.prefs.allowSharedContent, true));
    document.getElementById('chk-allow-shared-content').addEventListener('change', (e) => setAllowSharedContent(e.target.checked, true));
    document.getElementById('chk-show-peer-themes').addEventListener('change', (e) => setAllowSharedContent(e.target.checked, true));

    const onNameEdited = async (val) => { const clean = String(val || '').trim().slice(0, 24); if (!clean) return; await saveUserPrefs({ displayName: clean }); pushProfileToRoom(); renderTable(); renderLobbyUi(); };
    document.getElementById('profile-name-input').addEventListener('change', (e) => onNameEdited(e.target.value));
    document.getElementById('mp-player-name').addEventListener('change', (e) => onNameEdited(e.target.value));
    document.getElementById('input-avatar-upload').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try { const url = await Media.cropAvatarFile(f); await saveUserPrefs({ avatarDataUrl: url }); pushProfileToRoom(); renderTable(); renderLobbyUi(); showToast('Updated gamer photo!'); } catch (err) { showToast(err.message); }
      e.target.value = '';
    });
    document.getElementById('btn-clear-avatar').addEventListener('click', async () => { await saveUserPrefs({ avatarDataUrl: null }); pushProfileToRoom(); renderTable(); });

    document.getElementById('input-music-upload').addEventListener('change', async (e) => { const f = e.target.files && e.target.files[0]; if (f) await uploadCustomMusicFile(f); e.target.value = ''; });
    document.getElementById('btn-music-play-pause').addEventListener('click', togglePlayPauseMusic);
    document.getElementById('btn-play-acid-jazz')?.addEventListener('click', switchToAcidJazzMenuMusic);
    document.getElementById('chk-menu-acid-jazz')?.addEventListener('change', (e) => {
      state.userAudioUnlocked = true;
      saveUserPrefs({ menuMusicEnabled: e.target.checked });
      showToast(e.target.checked ? '🎷 Acid Jazz Main Menu Music ON!' : 'Acid Jazz Main Menu Music OFF.');
    });
    const unlockMenuAudioOnce = () => {
      if (state.userAudioUnlocked) return;
      state.userAudioUnlocked = true;
      syncMenuAcidJazz();
    };
    window.addEventListener('pointerdown', unlockMenuAudioOnce, { once: true });
    window.addEventListener('keydown', unlockMenuAudioOnce, { once: true });
    document.getElementById('btn-topbar-music').addEventListener('click', togglePlayPauseMusic);
    document.getElementById('now-playing-chip')?.addEventListener('click', togglePlayPauseMusic);
    document.getElementById('btn-music-mute').addEventListener('click', () => saveUserPrefs({ musicMuted: !state.prefs.musicMuted }));
    document.getElementById('music-volume-slider').addEventListener('input', (e) => { const p = parseInt(e.target.value, 10); saveUserPrefs({ musicVolume: p / 100, musicMuted: p === 0 }); });
    document.getElementById('chk-share-my-music').addEventListener('change', async (e) => { await saveUserPrefs({ shareMyMusic: e.target.checked }); pushMyMusicToRoom(); });

    document.getElementById('btn-toggle-chat').addEventListener('click', () => toggleChatDrawer());
    document.getElementById('btn-table-open-chat')?.addEventListener('click', () => toggleChatDrawer(true, 'lobby'));
    document.getElementById('btn-waiting-open-chat')?.addEventListener('click', () => toggleChatDrawer(true, 'lobby'));
    document.getElementById('btn-close-chat').addEventListener('click', () => toggleChatDrawer(false));
    document.querySelectorAll('[data-chat-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setChatMode(btn.dataset.chatMode, false));
    });
    document.getElementById('global-channel-select')?.addEventListener('change', async (e) => {
      const targetId = e.target.value;
      if (!targetId) return;
      const mgr = ensureGlobalChatManager();
      if (!mgr) return;
      const res = await mgr.connect({
        name: state.prefs.displayName || 'Player',
        avatar: state.prefs.avatarDataUrl,
        preferredChannelId: targetId,
      });
      if (res && res.ok) showToast(`Switched to Global #${res.channelNumber}!`);
    });
    document.getElementById('chat-form').addEventListener('submit', (e) => { e.preventDefault(); const i = document.getElementById('chat-input'); if (i.value.trim()) { sendChatMessage(i.value); i.value = ''; } });
    document.querySelectorAll('[data-quick-chat]').forEach((b) => b.addEventListener('click', () => sendChatMessage(b.dataset.quickChat)));

    document.getElementById('btn-sfx').addEventListener('click', (e) => { Sfx.enabled = !Sfx.enabled; e.target.textContent = Sfx.enabled ? '🔊' : '🔇'; });
    document.getElementById('btn-rules').addEventListener('click', () => document.getElementById('rules-modal').classList.remove('hidden'));
    document.getElementById('btn-close-rules').addEventListener('click', () => document.getElementById('rules-modal').classList.add('hidden'));
    document.getElementById('btn-clear-downloaded').addEventListener('click', clearAllDownloadedThemes);
    document.getElementById('btn-close-peer-theme').addEventListener('click', () => document.getElementById('peer-theme-modal').classList.add('hidden'));
    document.getElementById('btn-save-peer-theme').addEventListener('click', async () => { if (inspectedPeerTheme && studioController) { const copy = Themes.cloneTheme(inspectedPeerTheme); copy.builtin = false; await studioController.addImportedTheme(copy); document.getElementById('peer-theme-modal').classList.add('hidden'); } });

    document.querySelectorAll('[data-hand-size]').forEach((b) => b.addEventListener('click', () => updateRules({ ...state.prefs.rules, startingHandSize: Number(b.dataset.handSize) })));
    document.querySelectorAll('[data-starting-hp]').forEach((b) => b.addEventListener('click', () => updateRules({ ...state.prefs.rules, startingHp: Number(b.dataset.startingHp) })));
    document.getElementById('input-rule-starting-hp')?.addEventListener('change', (e) => {
      const val = Number(e.target.value);
      if (Number.isFinite(val)) updateRules({ ...state.prefs.rules, startingHp: val });
    });
    document.querySelectorAll('[data-round-damage]').forEach((b) => b.addEventListener('click', () => updateRules({ ...state.prefs.rules, roundDamage: Number(b.dataset.roundDamage) })));
    document.getElementById('input-rule-round-damage')?.addEventListener('change', (e) => {
      const val = Number(e.target.value);
      if (Number.isFinite(val)) updateRules({ ...state.prefs.rules, roundDamage: val });
    });
    document.getElementById('btn-rules-reset').addEventListener('click', async () => { await updateRules({ ...C.DEFAULT_RULES }); showToast('Reset to Classic Gogu rules!'); });
    document.getElementById('btn-rules-play-now').addEventListener('click', () => switchView('solo-setup'));
    document.getElementById('table-rules-chip')?.addEventListener('click', () => switchView('rules'));
    document.getElementById('btn-cancel-swap').addEventListener('click', () => { state.pendingSwapCardId = null; document.getElementById('swap-modal').classList.add('hidden'); });
    document.getElementById('btn-lb-all').addEventListener('click', () => { state.leaderboardHumansOnly = false; refreshLeaderboardAndHistory(); });
    document.getElementById('btn-lb-humans').addEventListener('click', () => { state.leaderboardHumansOnly = true; refreshLeaderboardAndHistory(); });
    document.getElementById('btn-clear-history').addEventListener('click', async () => { await Storage.set('kv', 'match_history_v1', []); await refreshLeaderboardAndHistory(); showToast('Cleared match history.'); });

    document.getElementById('btn-open-studio-quick')?.addEventListener('click', () => switchView('themes'));
    document.getElementById('btn-apply-and-play').addEventListener('click', () => switchView('menu'));
    document.getElementById('btn-new-solo')?.addEventListener('click', () => startSoloMatch(false, true));
    document.getElementById('draw-pile-btn').addEventListener('click', handleDrawAction);
    document.getElementById('btn-pass-draw').addEventListener('click', handlePassAction);
    document.getElementById('btn-call-gogu').addEventListener('click', handleCallGogu);
    document.getElementById('btn-next-round-now')?.addEventListener('click', () => {
      if (state.mode === 'multiplayer' && state.mp.ws && state.mp.roomCode) state.mp.ws.send(JSON.stringify({ type: 'next_round' }));
      else advanceSoloNextRoundNow();
    });
    document.getElementById('btn-cancel-wild').addEventListener('click', () => { state.pendingWildCardId = null; document.getElementById('wild-modal').classList.add('hidden'); });
    document.getElementById('btn-play-again').addEventListener('click', () => {
      if (state.mode === 'multiplayer' && state.mp.ws && state.mp.roomCode) {
        const iVoted = (state.mp.playAgainVotes || []).includes(state.mp.yourSeat);
        state.mp.ws.send(JSON.stringify({ type: 'vote_play_again', ready: !iVoted }));
      } else { document.getElementById('winner-modal').classList.add('hidden'); startSoloMatch(true, true); }
    });
    document.getElementById('btn-play-again-reset').addEventListener('click', () => { document.getElementById('winner-modal').classList.add('hidden'); startSoloMatch(false, true); });
    document.getElementById('btn-host-force-rematch').addEventListener('click', () => { if (state.mp.ws) state.mp.ws.send(JSON.stringify({ type: 'rematch' })); });
    document.getElementById('btn-close-winner').addEventListener('click', () => document.getElementById('winner-modal').classList.add('hidden'));

    document.getElementById('btn-host-open-room')?.addEventListener('click', () => hostRoom(true));
    document.getElementById('btn-quick-create-open')?.addEventListener('click', () => hostRoom(true));
    document.getElementById('btn-refresh-public-lobbies')?.addEventListener('click', () => refreshPublicLobbies(true));
    document.getElementById('btn-host-room').addEventListener('click', () => hostRoom(false));
    document.getElementById('btn-toggle-lobby-privacy')?.addEventListener('click', () => {
      if (!state.mp.ws || !state.mp.roomCode || state.mp.yourSeat !== state.mp.hostSeat) return;
      const nextPublic = !state.mp.isPublic;
      state.mp.ws.send(JSON.stringify({ type: 'set_room_options', isPublic: nextPublic }));
      showToast(nextPublic
        ? '🌍 Lobby is now OPEN & Discoverable (no code needed)!'
        : `🔒 Lobby is now CLOSED (Code Only: ${state.mp.roomCode})!`);
    });
    document.getElementById('btn-join-room').addEventListener('click', joinRoom);
    document.getElementById('btn-spectate-room')?.addEventListener('click', spectateRoomByCode);
    document.getElementById('btn-use-firebase-cloud')?.addEventListener('click', () => {
      document.getElementById('mp-server-url').value = 'firebase://gogu-bde91';
      showToast('Switched to Firebase Cloud Realtime Database! Create or Join any lobby from anywhere.');
    });
    document.getElementById('btn-android-share').addEventListener('click', async () => {
      if (!state.mp.roomCode) return;
      const webBase = getPublicWebBaseUrl();
      const shareUrl = webBase ? `${webBase}/?join=${encodeURIComponent(state.mp.roomCode)}` : getPreferredShareServerUrl();
      const res = await GoogleAcct.shareLobbyInvite({ roomCode: state.mp.roomCode, serverUrl: shareUrl });
      if (res && res.message) showToast(res.message);
    });
    document.getElementById('btn-copy-code').addEventListener('click', async () => { try { await navigator.clipboard.writeText(state.mp.roomCode); showToast(`Copied ${state.mp.roomCode}`); } catch (_) {} });
    const copyWebInviteAction = async () => {
      const webBase = getPublicWebBaseUrl();
      if (!webBase) return showToast('Run Start-Play-With-Friends-Online.bat to generate a public link.');
      const url = state.mp.roomCode ? `${webBase}/?join=${encodeURIComponent(state.mp.roomCode)}` : webBase;
      try { await navigator.clipboard.writeText(url); showToast(`Copied Friend Web Link: ${url}`); } catch (_) { showToast(`Friend Web Link: ${url}`); }
    };
    document.getElementById('btn-copy-web-invite')?.addEventListener('click', copyWebInviteAction);
    document.getElementById('btn-copy-web-link')?.addEventListener('click', copyWebInviteAction);
    document.getElementById('btn-copy-invite').addEventListener('click', async () => {
      const port = getEffectiveHostPort();
      const h = state.mp.primaryLanIp ? `${state.mp.primaryLanIp}:${port}` : getPreferredShareServerUrl().replace(/^wss?:\/\//, '');
      const invite = `${state.mp.roomCode}@${h}`;
      try { await navigator.clipboard.writeText(invite); showToast(`Copied LAN invite: ${invite}`); } catch (_) { showToast(`Invite: ${invite}`); }
    });
    document.getElementById('btn-copy-public-invite')?.addEventListener('click', async () => {
      if (!state.mp.roomCode || !state.mp.publicIp) return;
      const invite = `${state.mp.roomCode}@${state.mp.publicIp}:${getEffectiveHostPort()}`;
      try { await navigator.clipboard.writeText(invite); showToast(`Copied Public invite: ${invite}`); } catch (_) { showToast(`Public Invite: ${invite}`); }
    });
    document.getElementById('btn-copy-lan-ip')?.addEventListener('click', async () => {
      if (!state.mp.primaryLanIp) return;
      const addr = `${state.mp.primaryLanIp}:${getEffectiveHostPort()}`;
      try { await navigator.clipboard.writeText(addr); showToast(`Copied LAN IP: ${addr}`); } catch (_) { showToast(`LAN IP: ${addr}`); }
    });
    document.getElementById('btn-copy-public-ip')?.addEventListener('click', async () => {
      if (!state.mp.publicIp) return;
      const addr = `${state.mp.publicIp}:${getEffectiveHostPort()}`;
      try { await navigator.clipboard.writeText(addr); showToast(`Copied Public IP: ${addr}`); } catch (_) { showToast(`Public IP: ${addr}`); }
    });
    document.getElementById('btn-refresh-ip')?.addEventListener('click', async () => {
      await refreshHostNetworkInfo(true);
      showToast('Refreshed LAN & Public IP addresses!');
    });
    document.getElementById('btn-regen-code').addEventListener('click', () => { if (state.mp.ws) state.mp.ws.send(JSON.stringify({ type: 'regenerate_code' })); });
    document.getElementById('btn-leave-room').addEventListener('click', () => { disconnectMultiplayer(false); refreshRejoinableLobbiesStatus(); switchView('multiplayer'); });
    document.getElementById('btn-start-mp-match').addEventListener('click', () => { if (state.mp.ws) state.mp.ws.send(JSON.stringify({ type: 'start_game' })); });
    document.getElementById('btn-sync-my-theme').addEventListener('click', () => { pushMyThemeToRoom(); showToast('Re-synced your theme!'); });
    document.getElementById('btn-share-my-music-lobby').addEventListener('click', () => { pushMyMusicToRoom(); showToast('Shared active music!'); });

    studioController = new Renderer.ThemeStudioController({
      onThemeChange: (theme) => {
        if (state.currentView === 'table') return;
        state.activeTheme = theme;
        pushMyThemeToRoom();
        renderLobbyUi();
        renderStartMenuUi();
        renderWaitingThemePickers();
      },
      onToast: showToast,
      onAchievement: unlockBadge,
      getUnlockedAchievements: () => getUnlockedAchievementSet(),
    });

    document.getElementById('btn-effects-back-table').addEventListener('click', () => switchView('table'));
    effectsMenuController = new window.GoguEffectsMenuController({
      getTheme: () => state.activeTheme,
      getEquippedId: () => state.prefs.cardEffect || 'none',
      getUnlockedAchievements: getUnlockedAchievementSet,
      onEquip: async (effectId) => {
        await saveUserPrefs({ cardEffect: effectId });
        pushProfileToRoom();
        renderTable();
      },
      onToast: showToast,
    });

    loadRejoinableLobbies();
    renderGoogleView();
    renderRejoinableLobbiesUi();
    renderMenuRejoinBanner();
    await refreshDownloadedThemesList();
    await loadMyMusicTracks();
    await loadSoloPlaylist();
    await refreshLeaderboardAndHistory();
    await studioController.init();
    effectsMenuController.init();
    renderRulesUi();
    renderSoloSetupUi();

    // If friend opened a Web Invite Link (?join=ROOMCODE), jump straight to Multiplayer Lobby pre-filled!
    const urlParams = new URLSearchParams(window.location.search || '');
    const joinParam = (urlParams.get('join') || '').trim().toUpperCase();
    if (joinParam) {
      document.getElementById('mp-room-code').value = joinParam;
      if (isFirebaseHostedOrigin()) {
        document.getElementById('mp-server-url').value = 'firebase://gogu-bde91';
      } else if (window.location.protocol.startsWith('http')) {
        document.getElementById('mp-server-url').value = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
      }
      switchView('multiplayer');
      showToast(`Invite detected for Lobby ${joinParam}! Enter your name and tap Join Lobby.`);
    } else {
      switchView('menu');
    }
  }

  window.addEventListener('DOMContentLoaded', init);
})();
