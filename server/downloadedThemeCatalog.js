const fs = require('fs');
const path = require('path');
const Themes = require('../www/engine/themeStore');

function sanitizeHash(hash) {
  return String(hash || '').replace(/[^a-fA-F0-9_-]/g, '').slice(0, 32);
}

class DownloadedThemeCatalog {
  constructor(storageDir) {
    this.storageDir = storageDir;
    this.indexPath = path.join(storageDir, 'index.json');
  }

  ensureDir() {
    fs.mkdirSync(this.storageDir, { recursive: true });
  }

  readIndex() {
    try {
      if (!fs.existsSync(this.indexPath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  writeIndex(entries) {
    this.ensureDir();
    fs.writeFileSync(this.indexPath, JSON.stringify(entries, null, 2), 'utf8');
  }

  list() {
    const entries = this.readIndex();
    return entries.sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));
  }

  get(hash) {
    const key = sanitizeHash(hash);
    if (!key) return null;
    const filePath = path.join(this.storageDir, `${key}.json`);
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const check = Themes.validateThemePack(raw);
      return check.ok ? check.theme : null;
    } catch (_) {
      return null;
    }
  }

  save({ hash, theme, fromPlayer, roomCode }) {
    const key = sanitizeHash(hash);
    if (!key || !theme) return { ok: false, error: 'Missing theme hash or data.' };
    const check = Themes.validateThemePack(theme);
    if (!check.ok) return { ok: false, error: check.error };

    this.ensureDir();
    const serialized = JSON.stringify(check.theme);
    fs.writeFileSync(path.join(this.storageDir, `${key}.json`), serialized, 'utf8');

    const now = new Date().toISOString();
    const entries = this.readIndex();
    const existingIdx = entries.findIndex((e) => e.hash === key);
    const meta = {
      hash: key,
      name: check.theme.name,
      fromPlayer: String(fromPlayer || check.theme.author || 'Other Player').slice(0, 32),
      roomCode: roomCode ? String(roomCode).slice(0, 12) : '',
      imageCount: Themes.countCustomImages(check.theme),
      sizeBytes: Buffer.byteLength(serialized, 'utf8'),
      cardBackPreview: (check.theme.images && check.theme.images.cardBack) || null,
      cardBackStyle: check.theme.cardBackStyle,
      downloadedAt: existingIdx >= 0 ? entries[existingIdx].downloadedAt : now,
      lastSeenAt: now,
    };

    if (existingIdx >= 0) {
      entries[existingIdx] = meta;
    } else {
      entries.unshift(meta);
    }

    this.writeIndex(entries);
    return { ok: true, entry: meta, list: this.list() };
  }

  touch(hash, fromPlayer, roomCode) {
    const key = sanitizeHash(hash);
    if (!key) return null;
    const entries = this.readIndex();
    const idx = entries.findIndex((e) => e.hash === key);
    if (idx === -1) return null;
    entries[idx].lastSeenAt = new Date().toISOString();
    if (fromPlayer) entries[idx].fromPlayer = String(fromPlayer).slice(0, 32);
    if (roomCode) entries[idx].roomCode = String(roomCode).slice(0, 12);
    this.writeIndex(entries);
    return entries[idx];
  }

  remove(hash) {
    const key = sanitizeHash(hash);
    if (!key) return { ok: false };
    try {
      fs.rmSync(path.join(this.storageDir, `${key}.json`), { force: true });
    } catch (_) {
      // ignore
    }
    const next = this.readIndex().filter((e) => e.hash !== key);
    this.writeIndex(next);
    return { ok: true, list: this.list() };
  }

  clearAll() {
    try {
      fs.rmSync(this.storageDir, { recursive: true, force: true });
    } catch (_) {
      // ignore
    }
    return { ok: true, list: [] };
  }
}

module.exports = { DownloadedThemeCatalog };
