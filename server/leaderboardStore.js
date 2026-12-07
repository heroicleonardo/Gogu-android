const fs = require('fs');
const path = require('path');

const MAX_MATCH_HISTORY = 200;

class LeaderboardStore {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.filePath = path.join(baseDir, 'gogu-history.json');
  }

  ensureDir() {
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  readAll() {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  writeAll(matches) {
    this.ensureDir();
    fs.writeFileSync(this.filePath, JSON.stringify(matches, null, 2), 'utf8');
  }

  listMatches(limit = 50) {
    const all = this.readAll();
    return all.slice(0, Math.max(1, limit));
  }

  recordMatch(record) {
    if (!record || !Array.isArray(record.players) || record.players.length < 2) {
      return { ok: false, error: 'Invalid match record.' };
    }

    const entry = {
      id: `m-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      playedAt: record.playedAt || new Date().toISOString(),
      mode: record.mode === 'multiplayer' ? 'multiplayer' : 'solo',
      roomCode: record.roomCode ? String(record.roomCode).slice(0, 12) : '',
      playerCount: record.players.length,
      turns: Number(record.turns) || 1,
      winnerName: String(record.winnerName || 'Unknown').slice(0, 28),
      winnerIsBot: Boolean(record.winnerIsBot),
      pointsEarned: Number(record.pointsEarned) || 0,
      winningCard: record.winningCard || null,
      rulePresetName: String(record.rulePresetName || 'Classic Gogu').slice(0, 32),
      activeRuleLabels: Array.isArray(record.activeRuleLabels) ? record.activeRuleLabels.slice(0, 12) : [],
      players: record.players.map((p) => ({
        name: String(p.name || 'Player').slice(0, 28),
        isBot: Boolean(p.isBot),
        won: Boolean(p.won),
        eliminated: Boolean(p.eliminated),
        cardsLeft: Number(p.cardsLeft) || 0,
        score: Number(p.score) || 0,
        avatar: typeof p.avatar === 'string' && p.avatar.length < 360000 ? p.avatar : null,
      })),
    };

    const all = this.readAll();
    all.unshift(entry);
    if (all.length > MAX_MATCH_HISTORY) {
      all.length = MAX_MATCH_HISTORY;
    }
    this.writeAll(all);
    return { ok: true, entry, matches: all.slice(0, 50), leaderboard: this.getLeaderboard() };
  }

  getLeaderboard(options = {}) {
    const humansOnly = Boolean(options.humansOnly);
    const all = this.readAll();
    // Process oldest -> newest so currentStreak & bestStreak compute accurately
    const chronological = all.slice().reverse();
    const map = new Map();

    for (const match of chronological) {
      for (const p of match.players || []) {
        if (humansOnly && p.isBot) continue;
        const key = `${p.isBot ? 'bot:' : 'human:'}${p.name.toLowerCase()}`;
        let row = map.get(key);
        if (!row) {
          row = {
            name: p.name,
            isBot: Boolean(p.isBot),
            avatar: p.avatar || null,
            wins: 0,
            losses: 0,
            matches: 0,
            totalPoints: 0,
            currentStreak: 0,
            bestStreak: 0,
            lastPlayedAt: match.playedAt,
          };
          map.set(key, row);
        }
        row.matches += 1;
        row.lastPlayedAt = match.playedAt;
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

    const rows = Array.from(map.values()).map((r) => ({
      ...r,
      winRate: r.matches > 0 ? Math.round((r.wins / r.matches) * 100) : 0,
    }));

    rows.sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.winRate !== a.winRate) return b.winRate - a.winRate;
      return b.matches - a.matches;
    });

    return rows.map((r, idx) => ({ rank: idx + 1, ...r }));
  }

  clear() {
    this.writeAll([]);
    return { ok: true, matches: [], leaderboard: [] };
  }
}

module.exports = { LeaderboardStore };
