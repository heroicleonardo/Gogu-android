(function (root) {
  // Firebase Web SDK configuration (gogu-bde91 + Realtime Database)
  const firebaseConfig = {
    apiKey: 'AIzaSyAXB7hd7IFkOmtVOEZC_cIf5jdQLqsJv8s',
    authDomain: 'gogu-bde91.firebaseapp.com',
    databaseURL: 'https://gogu-bde91-default-rtdb.firebaseio.com',
    projectId: 'gogu-bde91',
    storageBucket: 'gogu-bde91.firebasestorage.app',
    messagingSenderId: '906539560513',
    appId: '1:906539560513:web:1de3d0a8c50c92c511e0c0',
    measurementId: 'G-8L4L7M1KZ1',
  };

  let initPromise = null;

  const state = {
    config: firebaseConfig,
    app: null,
    analytics: null,
    db: null,
    dbApi: null,
    ready: false,
    dbReady: false,
    error: null,
    _logEventFn: null,
    ensureReady() {
      return initPromise || initFirebase();
    },
    logEvent(eventName, params) {
      if (state.analytics && typeof state._logEventFn === 'function') {
        try {
          state._logEventFn(state.analytics, eventName, params || {});
        } catch (_) {}
      }
    },
    recordError(err, context) {
      const msg = err && err.message ? String(err.message) : String(err || 'Unknown error');
      const stack = err && err.stack ? String(err.stack) : '';
      const label = context ? `[${context}] ${msg}` : msg;
      try {
        if (typeof window !== 'undefined' && window.GoguNativeCrashlytics && typeof window.GoguNativeCrashlytics.recordError === 'function') {
          window.GoguNativeCrashlytics.recordError(label.slice(0, 300), stack.slice(0, 1000));
        }
      } catch (_) {}
      state.logEvent('exception', {
        description: label.slice(0, 150),
        fatal: false,
      });
    },
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('error', (event) => {
      const errObj = event && event.error ? event.error : (event && event.message ? event.message : 'Window error');
      state.recordError(errObj, 'window.error');
    });
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event && event.reason ? event.reason : 'Unhandled promise rejection';
      state.recordError(reason, 'unhandledrejection');
    });
  }

  root.GoguFirebase = state;

  function initFirebase() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return state;
      try {
        const appMod = await import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js');
        state.app = appMod.initializeApp(firebaseConfig);
        state.ready = true;

        try {
          const dbMod = await import('https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js');
          state.db = dbMod.getDatabase(state.app, firebaseConfig.databaseURL);
          state.dbApi = dbMod;
          state.dbReady = true;
        } catch (dbErr) {
          state.error = String(dbErr && dbErr.message ? dbErr.message : dbErr);
        }

        if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
          try {
            const analyticsMod = await import('https://www.gstatic.com/firebasejs/11.10.0/firebase-analytics.js');
            const supported = typeof analyticsMod.isSupported === 'function' ? await analyticsMod.isSupported() : false;
            if (supported) {
              state.analytics = analyticsMod.getAnalytics(state.app);
              state._logEventFn = analyticsMod.logEvent || null;
            }
          } catch (_) {}
        }
      } catch (err) {
        state.error = String(err && err.message ? err.message : err);
      }
      return state;
    })();
    return initPromise;
  }

  initFirebase();
})(typeof window !== 'undefined' ? window : globalThis);
