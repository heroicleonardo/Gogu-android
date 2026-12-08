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
      provider: 'none', // 'google-oauth' | 'google-android-account' | 'google-local' | 'none'
      googleId: null,
      email: '',
      name: '',
      picture: null,
      pictureUrl: null,
      clientId: (root.GOGU_GOOGLE_CONFIG && root.GOGU_GOOGLE_CONFIG.clientId) || '',
      accessToken: null,
      lastCloudSyncAt: null,
      achievements: {},
      stats: { wins: 0, gamesPlayed: 0, goguCalls: 0, catches: 0 },
    };
  }

  function hasNativeGoogleBridge() {
    return Boolean(
      typeof window !== 'undefined'
      && window.GoguNativeGoogleSignIn
      && typeof window.GoguNativeGoogleSignIn.signIn === 'function'
    );
  }

  class GoogleAccountService {
    constructor() {
      this.data = defaultAccountState();
      this.gisLoaded = false;
      this.onChange = null;
      this._pendingNativeResolve = null;
      this._pendingNativeTimer = null;
      this._pendingPhotoResolve = null;
      this._pendingPhotoTimer = null;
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
      let mode = 'Not Signed In';
      if (this.data.signedIn) {
        if (this.data.provider === 'google-oauth') mode = 'Google Sign-In Connected';
        else if (this.data.provider === 'google-android-account') mode = 'Google Account Connected (Android)';
        else mode = 'Google Account Linked (Device)';
      }
      return {
        signedIn: Boolean(this.data.signedIn),
        provider: this.data.provider,
        mode,
        googleId: this.data.googleId || 'GUEST',
        email: this.data.email || '',
        name: this.data.name || '',
        picture: this.data.picture || null,
        pictureUrl: this.data.pictureUrl || null,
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

    // Called from MainActivity.java when Credential Manager or Android Account Chooser returns
    async handleNativeGoogleSignInResult(payload) {
      if (this._pendingNativeTimer) {
        clearTimeout(this._pendingNativeTimer);
        this._pendingNativeTimer = null;
      }
      const resolver = this._pendingNativeResolve;
      this._pendingNativeResolve = null;

      if (!payload || !payload.ok) {
        const res = {
          ok: false,
          cancelled: Boolean(payload && payload.cancelled),
          error: (payload && payload.error) || 'Google Sign-In was cancelled.',
        };
        if (resolver) resolver(res);
        return res;
      }

      const jwt = payload.idToken ? decodeJwtPayload(payload.idToken) : null;
      const email = String(payload.email || (jwt && jwt.email) || '').trim();
      const name = String(
        payload.name
        || (jwt && (jwt.name || jwt.given_name))
        || (email ? email.split('@')[0] : 'Google Player')
      ).trim().slice(0, 24);
      const rawPictureUrl = payload.pictureUrl
        || (typeof payload.picture === 'string' && /^https?:\/\//i.test(payload.picture) ? payload.picture : null)
        || (jwt && jwt.picture)
        || null;
      const picture = payload.picture || rawPictureUrl || this.data.picture || null;
      const googleId = String(
        payload.googleId
        || (jwt && jwt.sub)
        || (email ? `google-${btoa(email.toLowerCase()).replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}` : `g-${Date.now()}`)
      );

      this.data.signedIn = true;
      this.data.provider = payload.provider || 'google-oauth';
      this.data.googleId = googleId;
      this.data.email = email;
      this.data.name = name || 'Google Player';
      if (picture) this.data.picture = picture;
      if (rawPictureUrl) this.data.pictureUrl = rawPictureUrl;
      await this.persist();

      const out = { ok: true, status: this.getStatus() };
      if (resolver) resolver(out);
      return out;
    }

    // Called from MainActivity.java when native Google photo download / sync completes
    async handleNativeGooglePhotoResult(payload) {
      if (this._pendingPhotoTimer) {
        clearTimeout(this._pendingPhotoTimer);
        this._pendingPhotoTimer = null;
      }
      const resolver = this._pendingPhotoResolve;
      this._pendingPhotoResolve = null;

      if (!payload || !payload.ok || !payload.picture) {
        const res = {
          ok: false,
          error: (payload && payload.error) || 'Could not pull Google profile photo.',
          status: this.getStatus(),
        };
        if (resolver) resolver(res);
        return res;
      }

      this.data.picture = payload.picture;
      if (payload.pictureUrl) this.data.pictureUrl = payload.pictureUrl;
      if (payload.name && (!this.data.name || this.data.name === 'Google Player')) {
        this.data.name = String(payload.name).trim().slice(0, 24);
      }
      await this.persist();

      const out = { ok: true, status: this.getStatus() };
      if (resolver) resolver(out);
      return out;
    }

    syncGoogleProfilePhoto() {
      if (!this.data.signedIn) {
        return Promise.resolve({ ok: false, error: 'Sign in with Google first.' });
      }
      if (
        hasNativeGoogleBridge()
        && typeof window.GoguNativeGoogleSignIn.syncGooglePhoto === 'function'
      ) {
        if (this._pendingPhotoResolve) {
          this._pendingPhotoResolve({ ok: false, cancelled: true });
          this._pendingPhotoResolve = null;
        }
        if (this._pendingPhotoTimer) {
          clearTimeout(this._pendingPhotoTimer);
          this._pendingPhotoTimer = null;
        }
        const existingUrl = this.data.pictureUrl
          || (typeof this.data.picture === 'string' && /^https?:\/\//i.test(this.data.picture) ? this.data.picture : '');
        return new Promise((resolve) => {
          this._pendingPhotoResolve = resolve;
          this._pendingPhotoTimer = setTimeout(() => {
            if (this._pendingPhotoResolve) {
              const fn = this._pendingPhotoResolve;
              this._pendingPhotoResolve = null;
              fn({ ok: false, error: 'Google photo sync timed out.', status: this.getStatus() });
            }
          }, 12000);
          try {
            window.GoguNativeGoogleSignIn.syncGooglePhoto(this.data.clientId || '', existingUrl || '');
          } catch (err) {
            clearTimeout(this._pendingPhotoTimer);
            this._pendingPhotoTimer = null;
            this._pendingPhotoResolve = null;
            resolve({ ok: false, error: err.message || 'Could not sync Google photo.' });
          }
        });
      }
      return Promise.resolve({
        ok: Boolean(this.data.picture),
        status: this.getStatus(),
      });
    }

    // Triggers native Android Credential Manager (or Android Google Account Picker)
    signInWithNativeAndroid(explicitButtonTap) {
      if (!hasNativeGoogleBridge()) {
        return Promise.resolve({ ok: false, error: 'Native Android Google bridge unavailable.' });
      }
      if (this._pendingNativeResolve) {
        this._pendingNativeResolve({ ok: false, cancelled: true, error: 'Superseded by new sign-in request.' });
        this._pendingNativeResolve = null;
      }
      if (this._pendingNativeTimer) {
        clearTimeout(this._pendingNativeTimer);
        this._pendingNativeTimer = null;
      }

      return new Promise((resolve) => {
        this._pendingNativeResolve = resolve;
        this._pendingNativeTimer = setTimeout(() => {
          if (this._pendingNativeResolve) {
            const fn = this._pendingNativeResolve;
            this._pendingNativeResolve = null;
            fn({ ok: false, error: 'Google Sign-In timed out. Please try again.' });
          }
        }, 60000);
        try {
          window.GoguNativeGoogleSignIn.signIn(this.data.clientId || '', Boolean(explicitButtonTap));
        } catch (err) {
          clearTimeout(this._pendingNativeTimer);
          this._pendingNativeTimer = null;
          this._pendingNativeResolve = null;
          resolve({ ok: false, error: err.message || 'Could not launch Google Sign-In.' });
        }
      });
    }

    // Called automatically right after startup splash when user is not yet signed in
    async tryAutoPromptGoogleSignIn() {
      if (this.data.signedIn) return { ok: true, status: this.getStatus() };
      if (hasNativeGoogleBridge()) {
        try {
          const hasWebId = typeof window.GoguNativeGoogleSignIn.hasWebClientId === 'function'
            && window.GoguNativeGoogleSignIn.hasWebClientId(this.data.clientId || '');
          if (hasWebId) {
            return await this.signInWithNativeAndroid(false);
          }
        } catch (_) {}
        return { ok: false, needsUserTap: true };
      }

      // On Web with a configured Client ID, invoke official Google One Tap prompt
      if (this.data.clientId && typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
        const ready = await this.loadGisScript();
        if (ready && window.google && window.google.accounts && window.google.accounts.id) {
          return new Promise((resolve) => {
            try {
              window.google.accounts.id.initialize({
                client_id: this.data.clientId,
                auto_select: false,
                callback: async (response) => {
                  const jwt = decodeJwtPayload(response && response.credential);
                  if (!jwt || !jwt.email) return resolve({ ok: false, needsUserTap: true });
                  this.data.signedIn = true;
                  this.data.provider = 'google-oauth';
                  this.data.googleId = jwt.sub || `g-${Date.now()}`;
                  this.data.email = jwt.email || '';
                  this.data.name = String(jwt.name || jwt.given_name || 'Google Player').slice(0, 24);
                  this.data.picture = jwt.picture || null;
                  await this.persist();
                  resolve({ ok: true, status: this.getStatus() });
                },
              });
              window.google.accounts.id.prompt();
            } catch (_) {
              resolve({ ok: false, needsUserTap: true });
            }
          });
        }
      }
      return { ok: false, needsUserTap: true };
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

    // Firebase Auth Web Google Popup (works on https://playgogu.web.app when Google Auth is enabled in Firebase)
    async signInWithFirebaseWebGoogle() {
      if (typeof window === 'undefined' || !/^https?:$/i.test(window.location.protocol)) {
        return { ok: false, unsupported: true };
      }
      if (!root.GoguFirebase || typeof root.GoguFirebase.ensureReady !== 'function') {
        return { ok: false, unsupported: true };
      }
      try {
        await root.GoguFirebase.ensureReady();
        if (!root.GoguFirebase.app) return { ok: false, unsupported: true };
        const authMod = await import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js');
        const auth = authMod.getAuth(root.GoguFirebase.app);
        const provider = new authMod.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await authMod.signInWithPopup(auth, provider);
        const user = result && result.user;
        if (!user) return { ok: false, error: 'Google Sign-In did not return a user profile.' };
        this.data.signedIn = true;
        this.data.provider = 'google-oauth';
        this.data.googleId = user.uid || `g-${Date.now()}`;
        this.data.email = user.email || '';
        this.data.name = String(user.displayName || (user.email ? user.email.split('@')[0] : 'Google Player')).slice(0, 24);
        this.data.picture = user.photoURL || null;
        await this.persist();
        return { ok: true, status: this.getStatus() };
      } catch (err) {
        const code = err && err.code ? String(err.code) : '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          return { ok: false, cancelled: true, error: 'Google Sign-In was cancelled.' };
        }
        return { ok: false, error: (err && err.message) || 'Firebase Google Sign-In unavailable.' };
      }
    }

    async signInWithGoogleOAuth() {
      // 1. On installed Android app: always use Official Android Credential Manager / Google Account Picker
      if (hasNativeGoogleBridge()) {
        return this.signInWithNativeAndroid(true);
      }

      // 2. On Web with a configured Google OAuth Client ID: use Google Identity Services
      const clientId = this.data.clientId;
      if (clientId) {
        const ready = await this.loadGisScript();
        if (ready && window.google && window.google.accounts && window.google.accounts.oauth2) {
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
      }

      // 3. On Web (https://playgogu.web.app): try Firebase Auth Google Sign-In popup
      const fbRes = await this.signInWithFirebaseWebGoogle();
      if (fbRes.ok || fbRes.cancelled) return fbRes;

      return {
        ok: false,
        needsClientId: true,
        error: 'Enable Google Sign-In in Firebase Console (or enter your Google email in the Google tab for instant sign-in).',
      };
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
      if (hasNativeGoogleBridge() && typeof window.GoguNativeGoogleSignIn.signOut === 'function') {
        try { window.GoguNativeGoogleSignIn.signOut(); } catch (_) {}
      }
      this.data.signedIn = false;
      this.data.provider = 'none';
      this.data.accessToken = null;
      this.data.picture = null;
      this.data.pictureUrl = null;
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

  // Official Android Badge Notifications + In-App Achievement Banner + Web App Badging API
  class GoguNotificationService {
    constructor() {
      this.unreadBadges = 0;
      this.permissionAsked = false;
      this.permissionGranted = this.checkPermissionGranted();
      this.bannerQueue = [];
      this.bannerShowing = false;
      this.onPermissionChange = null;
    }

    hasNativeBridge() {
      return Boolean(
        typeof window !== 'undefined'
        && window.GoguNativeNotifications
        && typeof window.GoguNativeNotifications.notifyBadgeUnlocked === 'function'
      );
    }

    checkPermissionGranted() {
      if (this.hasNativeBridge() && typeof window.GoguNativeNotifications.isPermissionGranted === 'function') {
        try { return Boolean(window.GoguNativeNotifications.isPermissionGranted()); } catch (_) {}
      }
      if (typeof Notification !== 'undefined') {
        return Notification.permission === 'granted';
      }
      return false;
    }

    onPermissionResult(granted) {
      this.permissionGranted = Boolean(granted);
      this.permissionAsked = true;
      if (typeof this.onPermissionChange === 'function') {
        this.onPermissionChange(this.permissionGranted);
      }
    }

    requestPermissionIfNeeded(forcePrompt) {
      if (this.checkPermissionGranted()) {
        this.permissionGranted = true;
        if (typeof this.onPermissionChange === 'function') this.onPermissionChange(true);
        return;
      }
      if (this.permissionAsked && !forcePrompt) return;
      this.permissionAsked = true;

      if (this.hasNativeBridge() && typeof window.GoguNativeNotifications.requestPermission === 'function') {
        try { window.GoguNativeNotifications.requestPermission(); } catch (_) {}
        return;
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        Notification.requestPermission().then((perm) => {
          this.onPermissionResult(perm === 'granted');
        }).catch(() => {});
      }
    }

    syncAppBadges() {
      const dot = typeof document !== 'undefined' ? document.getElementById('google-nav-badge') : null;
      if (dot) {
        dot.textContent = String(this.unreadBadges);
        dot.classList.toggle('hidden', this.unreadBadges <= 0);
      }
      if (typeof navigator !== 'undefined') {
        try {
          if (this.unreadBadges > 0 && typeof navigator.setAppBadge === 'function') {
            navigator.setAppBadge(this.unreadBadges).catch(() => {});
          } else if (this.unreadBadges <= 0 && typeof navigator.clearAppBadge === 'function') {
            navigator.clearAppBadge().catch(() => {});
          }
        } catch (_) {}
      }
    }

    notifyBadgeUnlocked(badgeTitle, badgeDescription) {
      this.unreadBadges += 1;
      this.syncAppBadges();

      // 1. Official Android System Heads-Up Notification + App Icon Badge Dot
      if (this.hasNativeBridge()) {
        try {
          window.GoguNativeNotifications.notifyBadgeUnlocked(
            String(badgeTitle || 'Gogu Badge'),
            String(badgeDescription || 'New Gogu badge unlocked!'),
            this.unreadBadges
          );
        } catch (_) {}
      } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(`Badge Unlocked: ${badgeTitle}`, {
            body: badgeDescription || 'New Gogu Google Account badge unlocked!',
            icon: 'assets/gogu-icon.png',
            badge: 'assets/gogu-icon.png',
          });
        } catch (_) {}
      }

      // 2. Official-style Top Floating In-App Badge Notification Pill
      this.enqueueBanner({
        kicker: 'GOOGLE BADGE UNLOCKED',
        title: badgeTitle || 'New Badge',
        subtitle: badgeDescription || 'Synced to your Google Account',
      });
    }

    notifyMatchAlert(title, body) {
      if (this.hasNativeBridge()) {
        try {
          window.GoguNativeNotifications.notifyMatchAlert(
            String(title || 'Gogu Match Update'),
            String(body || 'It is your turn in Gogu!'),
            Math.max(1, this.unreadBadges + 1)
          );
        } catch (_) {}
      } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(title || 'Gogu Match Update', {
            body: body || 'It is your turn in Gogu!',
            icon: 'assets/gogu-icon.png',
          });
        } catch (_) {}
      }
    }

    clearBadges() {
      this.unreadBadges = 0;
      this.syncAppBadges();
      if (this.hasNativeBridge() && typeof window.GoguNativeNotifications.clearBadges === 'function') {
        try { window.GoguNativeNotifications.clearBadges(); } catch (_) {}
      }
    }

    enqueueBanner(item) {
      this.bannerQueue.push(item);
      if (!this.bannerShowing) this._showNextBanner();
    }

    _showNextBanner() {
      if (typeof document === 'undefined') return;
      const el = document.getElementById('badge-unlock-banner');
      if (!el || !this.bannerQueue.length) {
        this.bannerShowing = false;
        return;
      }
      this.bannerShowing = true;
      const item = this.bannerQueue.shift();
      const kickerEl = document.getElementById('badge-banner-kicker');
      const titleEl = document.getElementById('badge-banner-title');
      const subEl = document.getElementById('badge-banner-sub');
      if (kickerEl) kickerEl.textContent = item.kicker || 'BADGE UNLOCKED';
      if (titleEl) titleEl.textContent = item.title || '';
      if (subEl) subEl.textContent = item.subtitle || '';

      el.classList.remove('hidden');
      // Force reflow for smooth CSS slide-down animation
      void el.offsetWidth;
      el.classList.add('visible');

      setTimeout(() => {
        el.classList.remove('visible');
        setTimeout(() => {
          el.classList.add('hidden');
          this._showNextBanner();
        }, 320);
      }, 3600);
    }
  }

  root.GoguGoogleAccount = new GoogleAccountService();
  root.GoguNotifications = new GoguNotificationService();
  root.GoguGoogleDecodeJwt = decodeJwtPayload;
})(window);
