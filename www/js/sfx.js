(function (root) {
  class GoguSfx {
    constructor() {
      this.enabled = true;
      this.ctx = null;
    }

    ensureCtx() {
      if (!this.enabled) return null;
      if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    tone(freq, duration, type = 'sine', volume = 0.08, delay = 0) {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playCard() {
      this.tone(360, 0.08, 'triangle', 0.09, 0);
      this.tone(540, 0.09, 'sine', 0.06, 0.04);
    }

    drawCard() {
      this.tone(240, 0.07, 'sine', 0.07, 0);
      this.tone(300, 0.06, 'triangle', 0.05, 0.04);
    }

    action() {
      this.tone(440, 0.09, 'sawtooth', 0.05, 0);
      this.tone(660, 0.14, 'triangle', 0.08, 0.07);
    }

    goguCall() {
      this.tone(523.25, 0.12, 'triangle', 0.11, 0);
      this.tone(659.25, 0.12, 'triangle', 0.11, 0.09);
      this.tone(783.99, 0.22, 'triangle', 0.12, 0.18);
    }

    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => this.tone(n, 0.24, 'triangle', 0.1, idx * 0.1));
    }

    error() {
      this.tone(180, 0.14, 'sawtooth', 0.06, 0);
    }

    yourTurn() {
      this.tone(440, 0.09, 'sine', 0.08, 0);
      this.tone(659.25, 0.14, 'triangle', 0.09, 0.07);
    }
  }

  root.GoguSfx = new GoguSfx();
})(window);
