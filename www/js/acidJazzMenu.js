(function (root) {
  // =========================================================================
  // GOGU ACID JAZZ MENU SYNTHESIZER (CLI games)
  // 104 BPM swung nocturnal lounge groove in D Dorian:
  //   • Warm Fender Rhodes electric piano (Dm9 → G13 → Bbmaj9 → A7alt)
  //   • Syncopated acid-jazz funk bassline
  //   • Swung 16th-note brushed snare, warm kick & crisp hi-hats
  //   • Mellow muted-brass / lounge synth lead fills with stereo delay
  // 100% Web Audio API — zero external assets, instant load, smooth fade in/out!
  // =========================================================================

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // 8-bar Acid Jazz progression in D Dorian (MIDI note voicings)
  const CHORD_BARS = [
    { name: 'Dm9',    bass: 38, notes: [53, 57, 60, 64, 67] }, // D2 | F3 A3 C4 E4 G4
    { name: 'G13',    bass: 43, notes: [53, 57, 59, 64, 67] }, // G2 | F3 A3 B3 E4 G4
    { name: 'Bbmaj9', bass: 46, notes: [53, 57, 60, 62, 65] }, // Bb2| F3 A3 C4 D4 F4
    { name: 'A7#9',   bass: 45, notes: [55, 61, 64, 67, 72] }, // A2 | G3 C#4 E4 G4 C5
    { name: 'Dm9',    bass: 38, notes: [53, 57, 60, 64, 69] }, // D2 | F3 A3 C4 E4 A4
    { name: 'Gm9',    bass: 43, notes: [53, 58, 62, 65, 69] }, // G2 | F3 Bb3 D4 F4 A4
    { name: 'C13',    bass: 48, notes: [55, 58, 62, 64, 69] }, // C3 | G3 Bb3 D4 E4 A4
    { name: 'Em7b5',  bass: 40, notes: [55, 58, 62, 64, 67] }, // E2 | G3 Bb3 D4 E4 G4
  ];

  // Syncopated 16-step funk bass pattern (semitone offsets from bar root, null = rest)
  const BASS_PATTERNS = [
    [0, null, null, 0,  null, 7, null, 10,  12, null, 7, null,  5, null, 3, null],
    [0, null, 0, null,  null, 5, 7, null,   10, null, 7, 5,     3, null, 2, null],
  ];

  // Tasteful muted-brass / Rhodes top melody fills (MIDI notes on sparse steps, D Dorian)
  const LEAD_PHRASES = [
    { 2: 74, 5: 77, 8: 76, 11: 72, 14: 74 },
    { 3: 79, 6: 77, 9: 74, 12: 72, 15: 69 },
    { 0: 74, 4: 76, 7: 77, 10: 81, 13: 79 },
    { 2: 76, 5: 74, 8: 72, 10: 69, 13: 72 },
  ];

  class AcidJazzMenuPlayer {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.delayNode = null;
      this.noiseBuffer = null;
      this.isPlaying = false;
      this.enabled = true;
      this.muted = false;
      this.volume = 0.45;
      this.bpm = 104;
      this.timerId = null;
      this.nextStepTime = 0;
      this.stepIndex = 0; // 0..127 (8 bars x 16 steps)
      this.onStateChange = null;
    }

    ensureContext() {
      if (this.ctx) return true;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      try {
        this.ctx = new AudioCtx();

        // Warm lounge master bus: Gain -> Compressor -> Destination
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.0001;

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.01;
        comp.release.value = 0.18;

        // Subtle dotted-8th stereo-ish lounge echo send
        this.delayNode = this.ctx.createDelay(1.0);
        this.delayNode.delayTime.value = (60 / this.bpm) * 0.75;
        const delayFilter = this.ctx.createBiquadFilter();
        delayFilter.type = 'lowpass';
        delayFilter.frequency.value = 2100;
        const delayFeedback = this.ctx.createGain();
        delayFeedback.gain.value = 0.28;
        const delayWet = this.ctx.createGain();
        delayWet.gain.value = 0.22;

        this.delayNode.connect(delayFilter);
        delayFilter.connect(delayFeedback);
        delayFeedback.connect(this.delayNode);
        delayFilter.connect(delayWet);
        delayWet.connect(this.masterGain);

        this.masterGain.connect(comp);
        comp.connect(this.ctx.destination);

        // Pre-bake 0.5s white noise buffer for brushed snare & crisp swung hi-hats
        const len = Math.floor(this.ctx.sampleRate * 0.5);
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        return true;
      } catch (_) {
        return false;
      }
    }

    getTargetGain() {
      if (!this.isPlaying || this.muted || !this.enabled) return 0.0001;
      return Math.max(0.0001, Math.min(0.85, (this.volume ?? 0.45) * 0.72));
    }

    syncGain(fadeSec = 0.12) {
      if (!this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const target = this.getTargetGain();
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
        this.masterGain.gain.linearRampToValueAtTime(target, now + fadeSec);
      } catch (_) {
        this.masterGain.gain.value = target;
      }
    }

    setVolume(vol01) {
      this.volume = Math.max(0, Math.min(1, Number(vol01) || 0));
      this.syncGain(0.08);
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      this.syncGain(0.08);
    }

    setEnabled(enabled) {
      this.enabled = Boolean(enabled);
      if (!this.enabled) {
        this.stop();
      }
    }

    start() {
      if (!this.enabled) return false;
      if (!this.ensureContext()) return false;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.isPlaying) {
        this.syncGain(0.15);
        return true;
      }
      this.isPlaying = true;
      this.nextStepTime = this.ctx.currentTime + 0.06;
      this.syncGain(0.35);

      this.timerId = setInterval(() => this.schedulerTick(), 35);
      if (this.onStateChange) this.onStateChange(true);
      return true;
    }

    stop() {
      if (!this.isPlaying) return;
      this.isPlaying = false;
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      this.syncGain(0.18);
      if (this.onStateChange) this.onStateChange(false);
    }

    toggle() {
      if (this.isPlaying) {
        this.stop();
        return false;
      }
      this.enabled = true;
      return this.start();
    }

    schedulerTick() {
      if (!this.isPlaying || !this.ctx) return;
      const lookahead = 0.14;
      const sixteenth = (60 / this.bpm) / 4;
      while (this.nextStepTime < this.ctx.currentTime + lookahead) {
        const stepInBar = this.stepIndex % 16;
        const barIndex = Math.floor(this.stepIndex / 16) % CHORD_BARS.length;
        // Real jazz 16th swing on odd steps
        const swingOffset = (stepInBar % 2 === 1) ? sixteenth * 0.18 : 0;
        const playTime = this.nextStepTime + swingOffset;

        this.scheduleStep(barIndex, stepInBar, playTime, sixteenth);
        this.nextStepTime += sixteenth;
        this.stepIndex = (this.stepIndex + 1) % (CHORD_BARS.length * 16);
      }
    }

    scheduleStep(barIndex, step, t, sixteenth) {
      const chord = CHORD_BARS[barIndex];

      // 1. Kick drum (classic acid-jazz pocket: beat 1, & of 2, 3-e, syncopated 4)
      if (step === 0 || step === 7 || step === 10 || (barIndex % 2 === 1 && step === 14)) {
        this.triggerKick(t, step === 0 ? 0.52 : 0.36);
      }

      // 2. Brushed snare on 2 & 4 + jazzy ghost notes
      if (step === 4 || step === 12) {
        this.triggerSnare(t, 0.28, false);
      } else if (step === 9 || step === 15) {
        this.triggerSnare(t, 0.085, true);
      }

      // 3. Swung hi-hat groove (open hat on step 14 every other bar)
      if (step === 14 && barIndex % 2 === 0) {
        this.triggerHat(t, 0.14, true);
      } else if (step % 2 === 0 || step === 3 || step === 11) {
        this.triggerHat(t, step % 4 === 0 ? 0.095 : 0.055, false);
      }

      // 4. Syncopated Acid-Jazz Funk Bassline
      const bassPat = BASS_PATTERNS[barIndex % BASS_PATTERNS.length];
      const bassOff = bassPat[step];
      if (bassOff !== null && bassOff !== undefined) {
        this.triggerBass(t, midiToFreq(chord.bass + bassOff), sixteenth * 1.75);
      }

      // 5. Lush Rhodes Electric Piano comping (beat 1, syncopated & of 2, & of 4)
      if (step === 0) {
        this.triggerRhodesChord(t, chord.notes, sixteenth * 5.5, 0.17);
      } else if (step === 6) {
        this.triggerRhodesChord(t, chord.notes.slice(1), sixteenth * 2.8, 0.12);
      } else if (step === 11 && barIndex % 2 === 1) {
        this.triggerRhodesChord(t, chord.notes.slice(0, 4), sixteenth * 2.4, 0.11);
      }

      // 6. Mellow Muted-Brass / Lounge Synth Fills on alternating bars
      if (barIndex % 2 === 1) {
        const phrase = LEAD_PHRASES[Math.floor(barIndex / 2) % LEAD_PHRASES.length];
        const note = phrase[step];
        if (note) {
          this.triggerLead(t, midiToFreq(note), sixteenth * 2.4);
        }
      }
    }

    triggerKick(t, gainAmt) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(128, t);
      osc.frequency.exponentialRampToValueAtTime(46, t + 0.11);
      g.gain.setValueAtTime(gainAmt, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.24);
    }

    triggerSnare(t, gainAmt, isGhost) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isGhost ? 2400 : 1850;
      bp.Q.value = 1.3;
      const g = ctx.createGain();
      const dur = isGhost ? 0.055 : 0.14;
      g.gain.setValueAtTime(gainAmt, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + dur + 0.02);

      if (!isGhost) {
        const body = ctx.createOscillator();
        const bg = ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(215, t);
        body.frequency.exponentialRampToValueAtTime(130, t + 0.06);
        bg.gain.setValueAtTime(gainAmt * 0.45, t);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
        body.connect(bg);
        bg.connect(this.masterGain);
        body.start(t);
        body.stop(t + 0.1);
      }
    }

    triggerHat(t, gainAmt, open) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;
      const g = ctx.createGain();
      const dur = open ? 0.22 : 0.045;
      g.gain.setValueAtTime(gainAmt, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + dur + 0.02);
    }

    triggerBass(t, freq, dur) {
      const ctx = this.ctx;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc1.type = 'triangle';
      osc2.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq, t);
      osc2.frequency.setValueAtTime(freq, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(920, t);
      lp.frequency.exponentialRampToValueAtTime(260, t + dur);
      lp.Q.value = 2.4;

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      const g2 = ctx.createGain();
      g2.gain.value = 0.28;
      osc1.connect(lp);
      osc2.connect(g2);
      g2.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + dur + 0.03);
      osc2.stop(t + dur + 0.03);
    }

    triggerRhodesChord(t, midiNotes, dur, gainAmt) {
      const ctx = this.ctx;
      const chordGain = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, t);
      lp.frequency.exponentialRampToValueAtTime(880, t + dur);

      chordGain.gain.setValueAtTime(0.0001, t);
      chordGain.gain.linearRampToValueAtTime(gainAmt / Math.max(1, midiNotes.length * 0.65), t + 0.022);
      chordGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      lp.connect(chordGain);
      chordGain.connect(this.masterGain);
      if (this.delayNode) chordGain.connect(this.delayNode);

      for (let i = 0; i < midiNotes.length; i++) {
        const freq = midiToFreq(midiNotes[i]);
        const strum = i * 0.012;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t + strum);

        // Rhodes tine bell overtone
        const tine = ctx.createOscillator();
        const tineGain = ctx.createGain();
        tine.type = 'triangle';
        tine.frequency.setValueAtTime(freq * 2, t + strum);
        tineGain.gain.setValueAtTime(0.16, t + strum);
        tineGain.gain.exponentialRampToValueAtTime(0.0001, t + strum + 0.14);

        osc.connect(lp);
        tine.connect(tineGain);
        tineGain.connect(lp);
        osc.start(t + strum);
        tine.start(t + strum);
        osc.stop(t + dur + 0.05);
        tine.stop(t + strum + 0.16);
      }
    }

    triggerLead(t, freq, dur) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);

      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(600, t);
      lp.frequency.linearRampToValueAtTime(1650, t + 0.08);
      lp.frequency.exponentialRampToValueAtTime(720, t + dur);
      lp.Q.value = 3.2;

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.095, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      if (this.delayNode) g.connect(this.delayNode);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  }

  root.GoguAcidJazz = new AcidJazzMenuPlayer();
})(window);
