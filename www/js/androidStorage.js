(function (root) {
  const DB_NAME = 'gogu_android_db_v1';
  const DB_VERSION = 1;
  const STORES = ['kv', 'music', 'downloadedThemes'];

  class AndroidStorage {
    constructor() {
      this.dbPromise = null;
      this.mem = { kv: new Map(), music: new Map(), downloadedThemes: new Map() };
    }

    open() {
      if (this.dbPromise) return this.dbPromise;
      this.dbPromise = new Promise((resolve) => {
        if (typeof indexedDB === 'undefined') {
          return resolve(null);
        }
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            for (const name of STORES) {
              if (!db.objectStoreNames.contains(name)) {
                db.createObjectStore(name);
              }
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
      return this.dbPromise;
    }

    async get(storeName, key) {
      const db = await this.open();
      if (!db) {
        if (storeName === 'kv') {
          try {
            const raw = localStorage.getItem(`gogu_a_${key}`);
            if (raw !== null) return JSON.parse(raw);
          } catch (_) {}
        }
        return this.mem[storeName].get(key) ?? null;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    }

    async set(storeName, key, value) {
      const db = await this.open();
      if (!db) {
        this.mem[storeName].set(key, value);
        if (storeName === 'kv') {
          try { localStorage.setItem(`gogu_a_${key}`, JSON.stringify(value)); } catch (_) {}
        }
        return true;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).put(value, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
    }

    async del(storeName, key) {
      const db = await this.open();
      if (!db) {
        this.mem[storeName].delete(key);
        if (storeName === 'kv') {
          try { localStorage.removeItem(`gogu_a_${key}`); } catch (_) {}
        }
        return true;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).delete(key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
    }

    async clearStore(storeName) {
      const db = await this.open();
      if (!db) {
        this.mem[storeName].clear();
        return true;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).clear();
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
    }
  }

  root.GoguAndroidStorage = new AndroidStorage();
})(window);
