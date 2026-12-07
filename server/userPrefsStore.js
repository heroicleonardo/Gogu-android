const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('../www/engine/constants');

const MAX_AVATAR_BYTES = 350 * 1024; // 350 KB max for 128x128 avatar data URL
const MAX_MUSIC_BYTES = 12 * 1024 * 1024; // 12 MB max per uploaded audio track (base64 data URL)

function isSafeAvatarDataUrl(value) {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string') return false;
  if (Buffer.byteLength(value, 'utf8') > MAX_AVATAR_BYTES) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function isSafeAudioDataUrl(value) {
  if (typeof value !== 'string' || !value) return false;
  if (Buffer.byteLength(value, 'utf8') > MAX_MUSIC_BYTES) return false;
  return /^data:audio\/(mpeg|mp3|wav|x-wav|ogg|webm|mp4|aac|flac);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function hashBufferOrString(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex').slice(0, 16);
}

function sanitizeId(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
}

function defaultSettings() {
  return {
    version: 1,
    sharedContentAsked: false,
    allowSharedContent: true,
    displayName: 'Player 1',
    avatarDataUrl: null,
    musicVolume: 0.45,
    musicMuted: false,
    shareMyMusic: true,
    activeTrackId: null,
    rules: { ...C.DEFAULT_RULES },
  };
}

class UserPrefsStore {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.settingsPath = path.join(baseDir, 'gogu-settings.json');
    this.musicDir = path.join(baseDir, 'custom-music');
    this.musicIndexPath = path.join(this.musicDir, 'index.json');
  }

  ensureDirs() {
    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.mkdirSync(this.musicDir, { recursive: true });
  }

  loadSettings() {
    const defaults = defaultSettings();
    try {
      if (!fs.existsSync(this.settingsPath)) return defaults;
      const raw = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
      const merged = { ...defaults, ...raw };
      if (!isSafeAvatarDataUrl(merged.avatarDataUrl)) {
        merged.avatarDataUrl = null;
      }
      merged.allowSharedContent = Boolean(merged.allowSharedContent);
      merged.sharedContentAsked = Boolean(merged.sharedContentAsked);
      merged.shareMyMusic = merged.shareMyMusic !== false;
      merged.musicMuted = Boolean(merged.musicMuted);
      merged.musicVolume = typeof merged.musicVolume === 'number'
        ? Math.max(0, Math.min(1, merged.musicVolume))
        : defaults.musicVolume;
      merged.displayName = String(merged.displayName || defaults.displayName).trim().slice(0, 24) || defaults.displayName;
      merged.rules = { ...C.DEFAULT_RULES, ...(merged.rules && typeof merged.rules === 'object' ? merged.rules : {}) };
      return merged;
    } catch (_) {
      return defaults;
    }
  }

  saveSettings(patch) {
    const current = this.loadSettings();
    const next = { ...current, ...(patch || {}) };
    if (patch && patch.avatarDataUrl !== undefined && !isSafeAvatarDataUrl(patch.avatarDataUrl)) {
      return { ok: false, error: 'Invalid or oversized gamer profile photo (max 350 KB).' };
    }
    next.allowSharedContent = Boolean(next.allowSharedContent);
    next.sharedContentAsked = Boolean(next.sharedContentAsked);
    next.shareMyMusic = Boolean(next.shareMyMusic);
    next.musicMuted = Boolean(next.musicMuted);
    next.musicVolume = typeof next.musicVolume === 'number'
      ? Math.max(0, Math.min(1, next.musicVolume))
      : 0.45;
    next.displayName = String(next.displayName || 'Player 1').trim().slice(0, 24) || 'Player 1';
    next.rules = { ...C.DEFAULT_RULES, ...(next.rules && typeof next.rules === 'object' ? next.rules : {}) };

    this.ensureDirs();
    fs.writeFileSync(this.settingsPath, JSON.stringify(next, null, 2), 'utf8');
    return { ok: true, settings: next };
  }

  listMusicTracks() {
    try {
      if (!fs.existsSync(this.musicIndexPath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.musicIndexPath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  saveMusicTrack({ name, dataUrl, fromPlayer, isShared }) {
    if (!isSafeAudioDataUrl(dataUrl)) {
      return { ok: false, error: 'Unsupported audio format or file too large (max ~8 MB audio file: MP3, WAV, OGG, M4A, WebM).' };
    }
    this.ensureDirs();
    const hash = hashBufferOrString(dataUrl);
    const id = `trk-${hash}`;
    const cleanName = String(name || 'Custom Track').trim().slice(0, 48) || 'Custom Track';
    const sizeBytes = Buffer.byteLength(dataUrl, 'utf8');

    fs.writeFileSync(path.join(this.musicDir, `${id}.txt`), dataUrl, 'utf8');

    const tracks = this.listMusicTracks();
    const existingIdx = tracks.findIndex((t) => t.id === id);
    const meta = {
      id,
      hash,
      name: cleanName,
      fromPlayer: fromPlayer ? String(fromPlayer).slice(0, 24) : 'You',
      isShared: Boolean(isShared),
      sizeBytes,
      addedAt: existingIdx >= 0 ? tracks[existingIdx].addedAt : new Date().toISOString(),
    };
    if (existingIdx >= 0) tracks[existingIdx] = meta;
    else tracks.unshift(meta);

    fs.writeFileSync(this.musicIndexPath, JSON.stringify(tracks, null, 2), 'utf8');
    return { ok: true, track: meta, tracks };
  }

  getMusicTrackData(trackId) {
    const cleanId = sanitizeId(trackId);
    if (!cleanId) return null;
    const file = path.join(this.musicDir, `${cleanId}.txt`);
    if (!fs.existsSync(file)) return null;
    try {
      const dataUrl = fs.readFileSync(file, 'utf8');
      return isSafeAudioDataUrl(dataUrl) ? dataUrl : null;
    } catch (_) {
      return null;
    }
  }

  removeMusicTrack(trackId) {
    const cleanId = sanitizeId(trackId);
    if (!cleanId) return { ok: false, tracks: this.listMusicTracks() };
    try {
      fs.rmSync(path.join(this.musicDir, `${cleanId}.txt`), { force: true });
    } catch (_) {
      // ignore
    }
    const next = this.listMusicTracks().filter((t) => t.id !== cleanId);
    this.ensureDirs();
    fs.writeFileSync(this.musicIndexPath, JSON.stringify(next, null, 2), 'utf8');
    return { ok: true, tracks: next };
  }
}

module.exports = {
  UserPrefsStore,
  isSafeAvatarDataUrl,
  isSafeAudioDataUrl,
  hashBufferOrString,
  defaultSettings,
  MAX_AVATAR_BYTES,
  MAX_MUSIC_BYTES,
};
