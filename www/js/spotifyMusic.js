(function (root) {
  const DEFAULT_SPOTIFY_CLIENT_ID = '3f4cb52e17814e399a9ff46c78a4273f';
  const STORAGE_KEY = 'gogu_spotify_v1';
  const PKCE_KEY = 'gogu_spotify_pkce_v1';
  const SCOPES = [
    'user-read-private',
    'user-read-email',
    'playlist-read-private',
    'playlist-read-collaborative',
    'user-library-read',
    'streaming',
    'user-read-playback-state',
    'user-modify-playback-state',
  ].join(' ');

  const ANDROID_NATIVE_REDIRECT = 'com.cligames.gogu://spotify-callback';

  function isNativeAndroidApp() {
    if (typeof window === 'undefined') return false;
    if (window.GoguNativeAuth && typeof window.GoguNativeAuth.openExternalAuthUrl === 'function') return true;
    return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }

  function getDefaultRedirectUri() {
    if (isNativeAndroidApp()) return ANDROID_NATIVE_REDIRECT;
    if (typeof window === 'undefined' || !window.location) return 'https://playgogu.web.app/';
    const { origin, protocol, hostname } = window.location;
    if (/^https?:$/i.test(protocol) && hostname !== 'localhost' && hostname !== '127.0.0.1') {
      return `${origin}/`;
    }
    return 'https://playgogu.web.app/';
  }

  function randomString(len) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    const bytes = new Uint8Array(len);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let out = '';
    for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
    return out;
  }

  async function sha256Base64Url(plain) {
    const data = new TextEncoder().encode(plain);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    let str = '';
    for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function parseSpotifyResource(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    // Matches spotify:track:ID, spotify:playlist:ID, spotify:album:ID, spotify:artist:ID
    const uriMatch = raw.match(/^spotify:(track|playlist|album|artist):([a-zA-Z0-9]+)$/i);
    if (uriMatch) {
      const type = uriMatch[1].toLowerCase();
      const id = uriMatch[2];
      return { type, id, uri: `spotify:${type}:${id}`, embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0` };
    }
    // Matches https://open.spotify.com/(intl-xx/)?(track|playlist|album|artist)/ID
    const urlMatch = raw.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|playlist|album|artist)\/([a-zA-Z0-9]+)/i);
    if (urlMatch) {
      const type = urlMatch[1].toLowerCase();
      const id = urlMatch[2];
      return { type, id, uri: `spotify:${type}:${id}`, embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0` };
    }
    return null;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadPersisted() {
    try {
      if (root.GoguAndroidStorage && typeof root.GoguAndroidStorage.get === 'function') {
        const v = await root.GoguAndroidStorage.get('kv', STORAGE_KEY);
        if (v && typeof v === 'object') return v;
      }
    } catch (_) {}
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  async function savePersisted(obj) {
    try {
      if (root.GoguAndroidStorage && typeof root.GoguAndroidStorage.set === 'function') {
        await root.GoguAndroidStorage.set('kv', STORAGE_KEY, obj);
      }
    } catch (_) {}
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch (_) {}
  }

  class GoguSpotifyController {
    constructor() {
      this.state = {
        clientId: (root.GOGU_SPOTIFY_CONFIG && root.GOGU_SPOTIFY_CONFIG.clientId) || DEFAULT_SPOTIFY_CLIENT_ID,
        accessToken: null,
        refreshToken: null,
        expiresAt: 0,
        user: null,
        activeTab: 'playlists', // 'playlists' | 'liked' | 'search'
        playlists: [],
        likedTracks: [],
        playlistTracks: [],
        activePlaylistName: '',
        searchResults: [],
        recentItems: [],
        activeEmbed: null, // { type, id, uri, embedUrl, title, subtitle }
      };
      this.sdkPlayer = null;
      this.sdkDeviceId = null;
      this.sdkReady = false;
      this.dockCollapsed = false;
    }

    async init() {
      const saved = await loadPersisted();
      this.state = {
        ...this.state,
        clientId: saved.clientId || this.state.clientId || '',
        accessToken: saved.accessToken || null,
        refreshToken: saved.refreshToken || null,
        expiresAt: saved.expiresAt || 0,
        user: saved.user || null,
        recentItems: Array.isArray(saved.recentItems) ? saved.recentItems.slice(0, 12) : [],
      };

      this.bindDom();
      await this.handleOAuthCallbackIfPresent();
      await this.checkPendingNativeCallback();
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) this.checkPendingNativeCallback();
        });
      }
      this.render();

      if (this.isSignedIn()) {
        this.refreshProfileAndLibrary().catch(() => {});
        this.tryInitWebPlaybackSdk();
      }
    }

    isSignedIn() {
      return Boolean(this.state.accessToken && (this.state.refreshToken || Date.now() < this.state.expiresAt));
    }

    async persist() {
      await savePersisted({
        clientId: this.state.clientId,
        accessToken: this.state.accessToken,
        refreshToken: this.state.refreshToken,
        expiresAt: this.state.expiresAt,
        user: this.state.user,
        recentItems: this.state.recentItems.slice(0, 12),
      });
    }

    toast(msg) {
      const stack = document.getElementById('toast-stack');
      if (!stack) return;
      const item = document.createElement('div');
      item.className = 'toast';
      item.textContent = msg;
      stack.appendChild(item);
      setTimeout(() => item.remove(), 3400);
    }

    pauseLocalGoguAudio() {
      const audio = document.getElementById('gogu-music-audio');
      if (audio && !audio.paused) {
        try { audio.pause(); } catch (_) {}
      }
    }

    async checkPendingNativeCallback() {
      try {
        if (window.GoguNativeAuth && typeof window.GoguNativeAuth.consumePendingSpotifyCallback === 'function') {
          const pending = window.GoguNativeAuth.consumePendingSpotifyCallback();
          if (pending) {
            await this.handleNativeRedirectUrl(pending);
          }
        }
      } catch (_) {}
    }

    async handleNativeRedirectUrl(callbackUrl) {
      if (!callbackUrl) return;
      try {
        const qIdx = callbackUrl.indexOf('?');
        const query = qIdx >= 0 ? callbackUrl.slice(qIdx + 1) : '';
        await this.processOAuthParams(new URLSearchParams(query), false);
      } catch (e) {
        this.toast(`Spotify callback error: ${e.message}`);
      }
    }

    async handleOAuthCallbackIfPresent() {
      if (typeof window === 'undefined' || !window.location) return;
      const params = new URLSearchParams(window.location.search);
      if (!params.get('code') && !params.get('error')) return;
      await this.processOAuthParams(params, true);
    }

    async processOAuthParams(params, cleanHistory) {
      const code = params.get('code');
      const state = params.get('state');
      const err = params.get('error');
      if (!code && !err) return;

      let pkce = null;
      try {
        const raw = sessionStorage.getItem(PKCE_KEY) || localStorage.getItem(PKCE_KEY);
        if (raw) pkce = JSON.parse(raw);
      } catch (_) {}
      if (!pkce || (state && pkce.state && state !== pkce.state)) return;

      if (cleanHistory) {
        try {
          const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash || ''}`;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch (_) {}
      }
      try {
        sessionStorage.removeItem(PKCE_KEY);
        localStorage.removeItem(PKCE_KEY);
      } catch (_) {}

      if (err) {
        this.toast(`Spotify sign-in cancelled: ${err}`);
        return;
      }

      try {
        const body = new URLSearchParams({
          client_id: pkce.clientId,
          grant_type: 'authorization_code',
          code,
          redirect_uri: pkce.redirectUri,
          code_verifier: pkce.verifier,
        });
        const resp = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
        const data = await resp.json();
        if (!resp.ok || !data.access_token) {
          throw new Error(data.error_description || data.error || 'Token exchange failed');
        }
        this.state.clientId = pkce.clientId;
        this.state.accessToken = data.access_token;
        this.state.refreshToken = data.refresh_token || this.state.refreshToken;
        this.state.expiresAt = Date.now() + ((data.expires_in || 3600) - 60) * 1000;
        await this.persist();
        await this.refreshProfileAndLibrary();
        this.tryInitWebPlaybackSdk();
        this.toast('Connected to Spotify!');
        const musicTab = document.querySelector('.nav-tab[data-view="profile"]');
        if (musicTab) musicTab.click();
      } catch (e) {
        this.toast(`Spotify sign-in error: ${e.message}`);
      }
    }

    async ensureValidToken() {
      if (!this.state.accessToken) return null;
      if (Date.now() < this.state.expiresAt) return this.state.accessToken;
      if (!this.state.refreshToken || !this.state.clientId) return null;

      try {
        const body = new URLSearchParams({
          client_id: this.state.clientId,
          grant_type: 'refresh_token',
          refresh_token: this.state.refreshToken,
        });
        const resp = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
        const data = await resp.json();
        if (!resp.ok || !data.access_token) throw new Error('Refresh failed');
        this.state.accessToken = data.access_token;
        if (data.refresh_token) this.state.refreshToken = data.refresh_token;
        this.state.expiresAt = Date.now() + ((data.expires_in || 3600) - 60) * 1000;
        await this.persist();
        return this.state.accessToken;
      } catch (_) {
        await this.signOut(true);
        return null;
      }
    }

    async apiFetch(endpoint, options = {}) {
      const token = await this.ensureValidToken();
      if (!token) throw new Error('Sign in to Spotify first.');
      const resp = await fetch(`https://api.spotify.com/v1${endpoint}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.headers || {}),
        },
      });
      if (resp.status === 204) return null;
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error((data.error && data.error.message) || `Spotify API error (${resp.status})`);
      }
      return data;
    }

    async startSignIn() {
      const input = document.getElementById('input-spotify-client-id');
      const clientId = String((input && input.value) || this.state.clientId || '').trim();
      if (!clientId) {
        this.toast('Paste your Spotify App Client ID first (from developer.spotify.com), or paste any Spotify playlist/song link below to play right away!');
        if (input) input.focus();
        return;
      }
      this.state.clientId = clientId;
      await this.persist();

      if (!window.crypto || !window.crypto.subtle) {
        this.toast('Spotify OAuth requires HTTPS (open Gogu on https://playgogu.web.app or paste a Spotify link below).');
        return;
      }

      const verifier = randomString(64);
      const challenge = await sha256Base64Url(verifier);
      const oauthState = randomString(20);
      const redirectUri = getDefaultRedirectUri();

      const pkcePayload = JSON.stringify({ clientId, verifier, state: oauthState, redirectUri });
      try { sessionStorage.setItem(PKCE_KEY, pkcePayload); } catch (_) {}
      try { localStorage.setItem(PKCE_KEY, pkcePayload); } catch (_) {}

      const authUrl = new URL('https://accounts.spotify.com/authorize');
      authUrl.searchParams.set('client_id', clientId);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('scope', SCOPES);
      authUrl.searchParams.set('state', oauthState);
      authUrl.searchParams.set('code_challenge_method', 'S256');
      authUrl.searchParams.set('code_challenge', challenge);
      if (window.GoguNativeAuth && typeof window.GoguNativeAuth.openExternalAuthUrl === 'function') {
        window.GoguNativeAuth.openExternalAuthUrl(authUrl.toString());
      } else {
        window.location.href = authUrl.toString();
      }
    }

    async signOut(silent) {
      if (this.sdkPlayer) {
        try { this.sdkPlayer.disconnect(); } catch (_) {}
        this.sdkPlayer = null;
        this.sdkDeviceId = null;
        this.sdkReady = false;
      }
      this.state.accessToken = null;
      this.state.refreshToken = null;
      this.state.expiresAt = 0;
      this.state.user = null;
      this.state.playlists = [];
      this.state.likedTracks = [];
      this.state.playlistTracks = [];
      this.state.activePlaylistName = '';
      this.state.searchResults = [];
      await this.persist();
      this.render();
      if (!silent) this.toast('Signed out of Spotify.');
    }

    async refreshProfileAndLibrary() {
      const me = await this.apiFetch('/me');
      this.state.user = {
        id: me.id,
        name: me.display_name || me.id || 'Spotify User',
        product: me.product || 'free',
        avatar: (me.images && me.images[0] && me.images[0].url) || null,
      };
      await this.persist();

      const [plRes, likedRes] = await Promise.all([
        this.apiFetch('/me/playlists?limit=25').catch(() => ({ items: [] })),
        this.apiFetch('/me/tracks?limit=25').catch(() => ({ items: [] })),
      ]);

      this.state.playlists = (plRes && plRes.items ? plRes.items : [])
        .filter(Boolean)
        .map((p) => ({
          id: p.id,
          uri: p.uri,
          name: p.name || 'Playlist',
          count: (p.tracks && p.tracks.total) || 0,
          image: (p.images && p.images[0] && p.images[0].url) || null,
          owner: (p.owner && p.owner.display_name) || '',
        }));

      this.state.likedTracks = (likedRes && likedRes.items ? likedRes.items : [])
        .map((it) => it && it.track)
        .filter((tr) => tr && tr.id)
        .map((tr) => ({
          id: tr.id,
          uri: tr.uri,
          name: tr.name,
          artist: (tr.artists || []).map((a) => a.name).join(', '),
          image: (tr.album && tr.album.images && tr.album.images[tr.album.images.length - 1] && tr.album.images[tr.album.images.length - 1].url) || null,
        }));

      this.render();
    }

    async openPlaylistTracks(playlistId, playlistName) {
      try {
        const res = await this.apiFetch(`/playlists/${encodeURIComponent(playlistId)}/tracks?limit=30`);
        this.state.activePlaylistName = playlistName || 'Playlist';
        this.state.playlistTracks = (res && res.items ? res.items : [])
          .map((it) => it && it.track)
          .filter((tr) => tr && tr.id)
          .map((tr) => ({
            id: tr.id,
            uri: tr.uri,
            name: tr.name,
            artist: (tr.artists || []).map((a) => a.name).join(', '),
            image: (tr.album && tr.album.images && tr.album.images[tr.album.images.length - 1] && tr.album.images[tr.album.images.length - 1].url) || null,
          }));
        this.renderLibraryList();
      } catch (e) {
        this.toast(`Could not load playlist tracks: ${e.message}`);
      }
    }

    async searchSpotify(query) {
      const q = String(query || '').trim();
      if (!q) return;
      try {
        const res = await this.apiFetch(`/search?type=track,playlist&limit=10&q=${encodeURIComponent(q)}`);
        const tracks = (res && res.tracks && res.tracks.items ? res.tracks.items : []).map((tr) => ({
          type: 'track',
          id: tr.id,
          uri: tr.uri,
          name: tr.name,
          subtitle: (tr.artists || []).map((a) => a.name).join(', '),
          image: (tr.album && tr.album.images && tr.album.images[tr.album.images.length - 1] && tr.album.images[tr.album.images.length - 1].url) || null,
        }));
        const playlists = (res && res.playlists && res.playlists.items ? res.playlists.items : []).filter(Boolean).map((p) => ({
          type: 'playlist',
          id: p.id,
          uri: p.uri,
          name: p.name,
          subtitle: `Playlist • ${(p.tracks && p.tracks.total) || 0} tracks`,
          image: (p.images && p.images[0] && p.images[0].url) || null,
        }));
        this.state.searchResults = [...tracks, ...playlists];
        this.state.activeTab = 'search';
        this.render();
      } catch (e) {
        this.toast(`Spotify search failed: ${e.message}`);
      }
    }

    tryInitWebPlaybackSdk() {
      if (this.sdkPlayer || !this.state.user || this.state.user.product !== 'premium') return;
      if (typeof window === 'undefined' || !/^https?:$/i.test(window.location.protocol)) return;

      const initSdk = () => {
        if (!window.Spotify || !window.Spotify.Player || this.sdkPlayer) return;
        const player = new window.Spotify.Player({
          name: 'Gogu Match Player',
          getOAuthToken: (cb) => {
            this.ensureValidToken().then((tk) => cb(tk || ''));
          },
          volume: this.getSliderVolume(),
        });
        player.addListener('ready', ({ device_id }) => {
          this.sdkDeviceId = device_id;
          this.sdkReady = true;
        });
        player.addListener('not_ready', () => {
          this.sdkReady = false;
        });
        player.connect();
        this.sdkPlayer = player;
      };

      if (window.Spotify && window.Spotify.Player) {
        initSdk();
        return;
      }
      window.onSpotifyWebPlaybackSDKReady = initSdk;
      if (!document.getElementById('gogu-spotify-sdk')) {
        const s = document.createElement('script');
        s.id = 'gogu-spotify-sdk';
        s.src = 'https://sdk.scdn.co/spotify-player.js';
        s.async = true;
        document.head.appendChild(s);
      }
    }

    getSliderVolume() {
      const slider = document.getElementById('music-volume-slider');
      const v = slider ? Number(slider.value) / 100 : 0.45;
      return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.45));
    }

    async playSpotifyItem(item) {
      const parsed = item && item.embedUrl ? item : parseSpotifyResource(item && (item.uri || item.url));
      if (!parsed) {
        this.toast('Enter a valid Spotify track, playlist, or album link.');
        return;
      }
      const title = (item && item.name) || `Spotify ${parsed.type}`;
      const subtitle = (item && item.subtitle) || (item && item.artist) || '';
      const entry = { ...parsed, title, subtitle };

      this.pauseLocalGoguAudio();
      this.state.activeEmbed = entry;
      this.state.recentItems = [
        entry,
        ...this.state.recentItems.filter((r) => r.uri !== entry.uri),
      ].slice(0, 10);
      await this.persist();

      // If Premium + Web Playback SDK ready, trigger direct full-track playback too
      if (this.sdkReady && this.sdkDeviceId && this.isSignedIn()) {
        try {
          const payload = parsed.type === 'track'
            ? { uris: [parsed.uri] }
            : { context_uri: parsed.uri };
          await this.apiFetch(`/me/player/play?device_id=${encodeURIComponent(this.sdkDeviceId)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          this.toast(`Playing on Spotify: ${title}`);
        } catch (_) {
          // Embed dock below handles playback seamlessly as fallback
        }
      }

      this.dockCollapsed = false;
      this.renderDock();
      this.renderRecent();

      const nowTitle = document.getElementById('music-now-title');
      if (nowTitle) nowTitle.textContent = `Spotify: ${title}`;
    }

    stopSpotifyDock() {
      if (this.sdkPlayer) {
        try { this.sdkPlayer.pause(); } catch (_) {}
      }
      this.state.activeEmbed = null;
      this.renderDock();
    }

    renderDock() {
      const dock = document.getElementById('spotify-mini-dock');
      const frameWrap = document.getElementById('spotify-dock-iframe-wrap');
      const titleEl = document.getElementById('spotify-dock-title');
      const collapseBtn = document.getElementById('btn-spotify-dock-toggle');
      if (!dock || !frameWrap) return;

      if (!this.state.activeEmbed) {
        dock.classList.add('hidden');
        frameWrap.innerHTML = '';
        return;
      }

      if (window.GoguAcidJazz) window.GoguAcidJazz.stop();
      dock.classList.remove('hidden');
      dock.classList.toggle('collapsed', this.dockCollapsed);
      if (titleEl) {
        titleEl.textContent = this.state.activeEmbed.title || 'Spotify Player';
      }
      if (collapseBtn) {
        collapseBtn.textContent = this.dockCollapsed ? 'Expand' : 'Minimize';
      }
      const existing = frameWrap.querySelector('iframe');
      if (!existing || existing.src !== this.state.activeEmbed.embedUrl) {
        frameWrap.innerHTML =
          `<iframe src="${escapeHtml(this.state.activeEmbed.embedUrl)}" width="100%" height="80" frameBorder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" style="border-radius:10px;display:block;"></iframe>`;
      }
    }

    renderRecent() {
      const box = document.getElementById('spotify-recent-list');
      if (!box) return;
      if (!this.state.recentItems.length) {
        box.innerHTML = '<div class="muted small">Paste any Spotify link above or sign in to play your playlists while in a match.</div>';
        return;
      }
      box.innerHTML = this.state.recentItems.map((it, idx) => `
        <div class="spotify-item-row">
          <div class="spotify-item-meta">
            <strong>${escapeHtml(it.title)}</strong>
            <span class="muted small">${escapeHtml(it.subtitle || it.type)}</span>
          </div>
          <button type="button" class="btn btn-xs btn-spotify" data-sp-recent="${idx}">Play</button>
        </div>
      `).join('');
      box.querySelectorAll('[data-sp-recent]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = this.state.recentItems[Number(btn.dataset.spRecent)];
          if (item) this.playSpotifyItem(item);
        });
      });
    }

    renderLibraryList() {
      const wrap = document.getElementById('spotify-library-list');
      if (!wrap) return;
      if (!this.isSignedIn()) {
        wrap.innerHTML = '';
        return;
      }

      if (this.state.activeTab === 'playlists') {
        if (this.state.playlistTracks.length && this.state.activePlaylistName) {
          wrap.innerHTML = `
            <div class="spotify-subbar">
              <strong>${escapeHtml(this.state.activePlaylistName)}</strong>
              <button type="button" id="btn-sp-back-playlists" class="btn btn-xs btn-secondary">← Playlists</button>
            </div>
            ${this.state.playlistTracks.map((tr, idx) => `
              <div class="spotify-item-row">
                ${tr.image ? `<img src="${escapeHtml(tr.image)}" class="spotify-thumb" alt="" />` : ''}
                <div class="spotify-item-meta">
                  <strong>${escapeHtml(tr.name)}</strong>
                  <span class="muted small">${escapeHtml(tr.artist)}</span>
                </div>
                <button type="button" class="btn btn-xs btn-spotify" data-sp-pl-track="${idx}">Play</button>
              </div>
            `).join('')}
          `;
          const backBtn = document.getElementById('btn-sp-back-playlists');
          if (backBtn) {
            backBtn.addEventListener('click', () => {
              this.state.playlistTracks = [];
              this.state.activePlaylistName = '';
              this.renderLibraryList();
            });
          }
          wrap.querySelectorAll('[data-sp-pl-track]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const tr = this.state.playlistTracks[Number(btn.dataset.spPlTrack)];
              if (tr) this.playSpotifyItem(tr);
            });
          });
          return;
        }

        if (!this.state.playlists.length) {
          wrap.innerHTML = '<div class="muted small">No Spotify playlists found yet.</div>';
          return;
        }
        wrap.innerHTML = this.state.playlists.map((pl, idx) => `
          <div class="spotify-item-row">
            ${pl.image ? `<img src="${escapeHtml(pl.image)}" class="spotify-thumb" alt="" />` : ''}
            <div class="spotify-item-meta">
              <strong>${escapeHtml(pl.name)}</strong>
              <span class="muted small">${pl.count} tracks${pl.owner ? ` • ${escapeHtml(pl.owner)}` : ''}</span>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-xs btn-secondary" data-sp-open-pl="${idx}">Tracks</button>
              <button type="button" class="btn btn-xs btn-spotify" data-sp-play-pl="${idx}">Play</button>
            </div>
          </div>
        `).join('');
        wrap.querySelectorAll('[data-sp-open-pl]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const pl = this.state.playlists[Number(btn.dataset.spOpenPl)];
            if (pl) this.openPlaylistTracks(pl.id, pl.name);
          });
        });
        wrap.querySelectorAll('[data-sp-play-pl]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const pl = this.state.playlists[Number(btn.dataset.spPlayPl)];
            if (pl) this.playSpotifyItem({ uri: pl.uri, name: pl.name, subtitle: `${pl.count} tracks` });
          });
        });
      } else if (this.state.activeTab === 'liked') {
        if (!this.state.likedTracks.length) {
          wrap.innerHTML = '<div class="muted small">No Liked Songs found.</div>';
          return;
        }
        wrap.innerHTML = this.state.likedTracks.map((tr, idx) => `
          <div class="spotify-item-row">
            ${tr.image ? `<img src="${escapeHtml(tr.image)}" class="spotify-thumb" alt="" />` : ''}
            <div class="spotify-item-meta">
              <strong>${escapeHtml(tr.name)}</strong>
              <span class="muted small">${escapeHtml(tr.artist)}</span>
            </div>
            <button type="button" class="btn btn-xs btn-spotify" data-sp-liked="${idx}">Play</button>
          </div>
        `).join('');
        wrap.querySelectorAll('[data-sp-liked]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tr = this.state.likedTracks[Number(btn.dataset.spLiked)];
            if (tr) this.playSpotifyItem(tr);
          });
        });
      } else {
        if (!this.state.searchResults.length) {
          wrap.innerHTML = '<div class="muted small">Search any song or playlist on Spotify above.</div>';
          return;
        }
        wrap.innerHTML = this.state.searchResults.map((it, idx) => `
          <div class="spotify-item-row">
            ${it.image ? `<img src="${escapeHtml(it.image)}" class="spotify-thumb" alt="" />` : ''}
            <div class="spotify-item-meta">
              <strong>${escapeHtml(it.name)}</strong>
              <span class="muted small">${escapeHtml(it.subtitle)}</span>
            </div>
            <button type="button" class="btn btn-xs btn-spotify" data-sp-search="${idx}">Play</button>
          </div>
        `).join('');
        wrap.querySelectorAll('[data-sp-search]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const it = this.state.searchResults[Number(btn.dataset.spSearch)];
            if (it) this.playSpotifyItem(it);
          });
        });
      }
    }

    render() {
      const statusBadge = document.getElementById('spotify-status-badge');
      const signinBtn = document.getElementById('btn-spotify-signin');
      const signoutBtn = document.getElementById('btn-spotify-signout');
      const libSection = document.getElementById('spotify-library-section');
      const clientInput = document.getElementById('input-spotify-client-id');
      const redirectHint = document.getElementById('spotify-redirect-hint');

      if (clientInput && !clientInput.value && this.state.clientId) {
        clientInput.value = this.state.clientId;
      }
      if (redirectHint) {
        redirectHint.textContent = getDefaultRedirectUri();
      }

      const signed = this.isSignedIn();
      if (statusBadge) {
        statusBadge.textContent = signed && this.state.user
          ? `Connected: ${this.state.user.name} (${this.state.user.product === 'premium' ? 'Premium' : 'Free'})`
          : 'Not Signed In';
        statusBadge.classList.toggle('connected', signed);
      }
      if (signinBtn) signinBtn.classList.toggle('hidden', signed);
      if (signoutBtn) signoutBtn.classList.toggle('hidden', !signed);
      if (libSection) libSection.classList.toggle('hidden', !signed);

      document.querySelectorAll('[data-spotify-tab]').forEach((tabBtn) => {
        tabBtn.classList.toggle('active', tabBtn.dataset.spotifyTab === this.state.activeTab);
      });

      this.renderLibraryList();
      this.renderRecent();
      this.renderDock();
    }

    bindDom() {
      const signinBtn = document.getElementById('btn-spotify-signin');
      const signoutBtn = document.getElementById('btn-spotify-signout');
      const saveIdBtn = document.getElementById('btn-save-spotify-client-id');
      const playLinkBtn = document.getElementById('btn-spotify-play-link');
      const linkInput = document.getElementById('input-spotify-link');
      const searchBtn = document.getElementById('btn-spotify-search');
      const searchInput = document.getElementById('input-spotify-search');
      const dockToggle = document.getElementById('btn-spotify-dock-toggle');
      const dockClose = document.getElementById('btn-spotify-dock-close');
      const volSlider = document.getElementById('music-volume-slider');

      if (signinBtn) signinBtn.addEventListener('click', () => this.startSignIn());
      if (signoutBtn) signoutBtn.addEventListener('click', () => this.signOut(false));
      if (saveIdBtn) {
        saveIdBtn.addEventListener('click', async () => {
          const inp = document.getElementById('input-spotify-client-id');
          this.state.clientId = String((inp && inp.value) || '').trim();
          await this.persist();
          this.toast(this.state.clientId ? 'Spotify Client ID saved!' : 'Spotify Client ID cleared.');
        });
      }
      if (playLinkBtn && linkInput) {
        const triggerPlay = () => {
          const parsed = parseSpotifyResource(linkInput.value);
          if (!parsed) {
            this.toast('Paste a valid Spotify track, playlist, or album link (open.spotify.com/...).');
            return;
          }
          this.playSpotifyItem({ ...parsed, name: `Spotify ${parsed.type.toUpperCase()}`, subtitle: 'Loaded from link' });
          linkInput.value = '';
        };
        playLinkBtn.addEventListener('click', triggerPlay);
        linkInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); triggerPlay(); } });
      }
      if (searchBtn && searchInput) {
        const triggerSearch = () => this.searchSpotify(searchInput.value);
        searchBtn.addEventListener('click', triggerSearch);
        searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); triggerSearch(); } });
      }
      document.querySelectorAll('[data-spotify-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.state.activeTab = btn.dataset.spotifyTab;
          this.state.playlistTracks = [];
          this.state.activePlaylistName = '';
          this.render();
        });
      });
      if (dockToggle) {
        dockToggle.addEventListener('click', () => {
          this.dockCollapsed = !this.dockCollapsed;
          this.renderDock();
        });
      }
      if (dockClose) {
        dockClose.addEventListener('click', () => this.stopSpotifyDock());
      }
      if (volSlider) {
        volSlider.addEventListener('input', () => {
          if (this.sdkPlayer && typeof this.sdkPlayer.setVolume === 'function') {
            this.sdkPlayer.setVolume(this.getSliderVolume()).catch(() => {});
          }
        });
      }
    }
  }

  root.GoguSpotify = new GoguSpotifyController();
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => root.GoguSpotify.init());
    } else {
      root.GoguSpotify.init();
    }
  }
})(window);
