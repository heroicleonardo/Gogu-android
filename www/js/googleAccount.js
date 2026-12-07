(function (root) {
  const C = root.GoguConstants;
  const Storage = root.GoguAndroidStorage;

  function decodeJwtPayload(jwt) {
    try {
      const part = String(jwt || '').split('.')[1];
      if (!part) return null;
      const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      return JSON.parse(json);
    } catch (_) {
      return null;
    }
  }

  function defaultAccountState() {
    return {
      signedIn: false,
      provider: 'none', // 'google-oauth' | 'google-local' | 'none'
      googleId: null,
      email: '',
      name: '',
      picture: null,
      clientId: (root.GOGU_GOOGLE_CONFIG && root.GOGU_GOOGLE_CONFIG.clientId) || '',
      accessToken: null,
      lastCloudSyncAt: null,
      achievements: {},
      stats: { wins: 0, gamesPlayed: 0, goguCalls: 0, catches: 0 },
    };
  }

  class GoogleAccountService {
    constructor() {
      this.data = defaultAccountState();
      this.gisLoaded = false;
      this.onChange = null;
    }

    async init(onChange) {
      this.onChange = onChange;
      const saved = await Storage.get('kv', 'google_account_v1');
      if (saved && typeof saved === 'object') {
        this.data = {
          ...defaultAccountState(),
          ...saved,
          achievements: { ...(saved.achievements || {}) },
          stats: { ...defaultAccountState().stats, ...(saved.stats || {}) },
        };
      }
      if (!this.data.clientId && root.GOGU_GOOGLE_CONFIG && root.GOGU_GOOGLE_CONFIG.clientId) {
        this.data.clientId = root.GOGU_GOOGLE_CONFIG.clientId;
      }
      return this.getStatus();
    }

    async persist() {
      const toSave = { ...this.data, accessToken: null }; // Never persist short-lived OAuth tokens
      await Storage.set('kv', 'google_account_v1', toSave);
      if (this.onChange) this.onChange(this.getStatus());
    }

    getStatus() {
      return {
        signedIn: Boolean(this.data.signedIn),
        provider: this.data.provider,
        mode: this.data.signedIn
          ? (this.data.provider === 'google-oauth' ? 'Google OAuth Connected' : 'Google Account Linked (Device)')
          : 'Not Signed In',
        googleId: this.data.googleId || 'GUEST',
        email: this.data.email || '',
        name: this.data.name || '',
        picture: this.data.picture || null,
        clientId: this.data.clientId || '',
        lastCloudSyncAt: this.data.lastCloudSyncAt || null,
        achievements: C.ACHIEVEMENTS.map((a) => ({
          ...a,
          unlocked: Boolean(this.data.achievements[a.id]),
          unlockedAt: this.data.achievements[a.id] || null,
        })),
        stats: { ...this.data.stats },
      };
    }

    async setClientId(clientId) {
      this.data.clientId = String(clientId || '').trim();
      await this.persist();
      return this.getStatus();
    }

    // Load Google Identity Services script dynamically when online & Client ID is configured
    loadGisScript() {
      if (this.gisLoaded && window.google && window.google.accounts) return Promise.resolve(true);
      return new Promise((resolve) => {
        const existing = document.getElementById('gogu-gis-script');
        if (existing) return resolve(Boolean(window.google && window.google.accounts));
        const script = document.createElement('script');
        script.id = 'gogu-gis-script';
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onload = () => {
          this.gisLoaded = true;
          resolve(Boolean(window.google && window.google.accounts));
        };
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
      });
    }

    async signInWithGoogleOAuth() {
      const clientId = this.data.clientId;
      if (!clientId) {
        return {
          ok: false,
          needsClientId: true,
          error: 'No Google OAuth Client ID configured yet. Enter your Google email below for instant device sign-in, or paste a Google Cloud OAuth Client ID for live Google Sign-In!',
        };
      }
      const ready = await this.loadGisScript();
      if (!ready || !window.google || !window.google.accounts || !window.google.accounts.oauth2) {
        return {
          ok: false,
          error: 'Google Identity Services could not load (check internet connection). You can still sign in locally below.',
        };
      }

      return new Promise((resolve) => {
        try {
          const tokenClient = window.google.accounts.oauth2.initTokenClient({
            client_id: clientId,
            scope: (root.GOGU_GOOGLE_CONFIG && root.GOGU_GOOGLE_CONFIG.scopes) || 'openid email profile',
            callback: async (resp) => {
              if (!resp || resp.error || !resp.access_token) {
                return resolve({ ok: false, error: (resp && resp.error) || 'Google sign-in was cancelled.' });
              }
              try {
                const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: { Authorization: `Bearer ${resp.access_token}` },
                });
                const info = await profileRes.json();
                this.data.signedIn = true;
                this.data.provider = 'google-oauth';
                this.data.googleId = info.sub || `g-${Date.now()}`;
                this.data.email = info.email || '';
                this.data.name = String(info.name || info.given_name || 'Google Player').slice(0, 24);
                this.data.picture = info.picture || null;
                this.data.accessToken = resp.access_token;
                await this.persist();
                resolve({ ok: true, status: this.getStatus() });
              } catch (err) {
                resolve({ ok: false, error: `Could not fetch Google profile: ${err.message}` });
              }
            },
          });
          tokenClient.requestAccessToken({ prompt: 'select_account' });
        } catch (err) {
          resolve({ ok: false, error: err.message });
        }
      });
    }

    // Works offline & out of the box on Android before configuring Google Cloud OAuth Client ID
    async signInWithLocalGoogleProfile({ email, name, picture }) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { ok: false, error: 'Enter a valid Google email address (e.g. name@gmail.com).' };
      }
      const cleanName = String(name || cleanEmail.split('@')[0] || 'Player').trim().slice(0, 24);
      this.data.signedIn = true;
      this.data.provider = 'google-local';
      this.data.googleId = `google-${btoa(cleanEmail).replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}`;
      this.data.email = cleanEmail;
      this.data.name = cleanName;
      if (picture) this.data.picture = picture;
      await this.persist();
      return { ok: true, status: this.getStatus() };
    }

    async signOut() {
      this.data.signedIn = false;
      this.data.provider = 'none';
      this.data.accessToken = null;
      await this.persist();
      return this.getStatus();
    }

    async unlockAchievement(achievementId) {
      const def = C.ACHIEVEMENTS.find((a) => a.id === achievementId);
      if (!def) return { ok: false, newlyUnlocked: false };
      const already = Boolean(this.data.achievements[achievementId]);
      if (!already) {
        this.data.achievements[achievementId] = new Date().toISOString();
        await this.persist();
      }
      return { ok: true, newlyUnlocked: !already, achievement: def };
    }

    async recordStat(key, delta = 1) {
      if (typeof this.data.stats[key] !== 'number') this.data.stats[key] = 0;
      this.data.stats[key] += delta;
      await this.persist();
      return { ...this.data.stats };
    }

    // Native Android Share Sheet (replaces desktop invite overlays)
    async shareLobbyInvite({ roomCode, serverUrl }) {
      const text = `Join my Gogu match (by CLI games)!\nLobby Code: ${roomCode}\nServer: ${serverUrl}`;
      if (navigator.share) {
        try {
          await navigator.share({ title: 'Gogu — Join My Lobby', text });
          return { ok: true, shared: true };
        } catch (_) {
          // user cancelled share sheet
        }
      }
      try {
        await navigator.clipboard.writeText(text);
        return { ok: true, shared: false, message: `Copied invite for lobby ${roomCode} to clipboard!` };
      } catch (_) {
        return { ok: true, shared: false, message: `Share Lobby Code ${roomCode} (${serverUrl}) with friends!` };
      }
    }

    async markCloudSync() {
      this.data.lastCloudSyncAt = new Date().toISOString();
      await this.persist();
    }
  }

  root.GoguGoogleAccount = new GoogleAccountService();
  root.GoguGoogleDecodeJwt = decodeJwtPayload;
})(window);
