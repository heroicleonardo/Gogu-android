(function (root) {
  // =========================================================================
  // GOGU DUAL-MODE JAZZ SYNTHESIZER (CLI games)
  //   • 'menu'  — Acid Jazz Lounge (104 BPM, D Dorian): warm Rhodes 9th/13th chords,
  //               nocturnal funk bass, brushed snare & muted-brass fills.
  //   • 'table' — Tabletop Jazz Groove (114 BPM, F Minor / Eb Major): crisp swung
  //               jazz ride cymbal, walking jazz-funk bass, bright Rhodes stabs
  //               & playful vibraphone licks for the Play Area!
  // 100% Web Audio API — zero external assets, instant load, smooth fade in/out!
  // =========================================================================

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // MODE 1: Main Menu — Acid Jazz Lounge (D Dorian, 104 BPM)
  const MENU_CHORDS = [
    { name: 'Dm9',    bass: 38, notes: [53, 57, 60, 64, 67] },
    { name: 'G13',    bass: 43, notes: [53, 57, 59, 64, 67] },
    { name: 'Bbmaj9', bass: 46, notes: [53, 57, 60, 62, 65] },
    { name: 'A7#9',   bass: 45, notes: [55, 61, 64, 67, 72] },
    { name: 'Dm9',    bass: 38, notes: [53, 57, 60, 64, 69] },
    { name: 'Gm9',    bass: 43, notes: [53, 58, 62, 65, 69] },
    { name: 'C13',    bass: 48, notes: [55, 58, 62, 64, 69] },
    { name: 'Em7b5',  bass: 40, notes: [55, 58, 62, 64, 67] },
  ];
  const MENU_BASS_PATTERNS = [
    [0, null, null, 0,  null, 7, null, 10,  12, null, 7, null,  5, null, 3, null],
    [0, null, 0, null,  null, 5, 7, null,   10, null, 7, 5,     3, null, 2, null],
  ];
  const MENU_LEAD_PHRASES = [
    { 2: 74, 5: 77, 8: 76, 11: 72, 14: 74 },
    { 3: 79, 6: 77, 9: 74, 12: 72, 15: 69 },
    { 0: 74, 4: 76, 7: 77, 10: 81, 13: 79 },
    { 2: 76, 5: 74, 8: 72, 10: 69, 13: 72 },
  ];

  // MODE 2: Play Area — Tabletop Jazz Groove (F Minor / Eb Major, 114 BPM)
  const TABLE_CHORDS = [
    { name: 'Fm9',    bass: 41, notes: [56, 60, 63, 67, 70] }, // F2 | Ab3 C4 Eb4 G4 Bb4
    { name: 'Bb13',   bass: 46, notes: [56, 60, 62, 67, 70] }, // Bb2| Ab3 C4 D4 G4 Bb4
    { name: 'Ebmaj9', bass: 39, notes: [55, 58, 62, 65, 67] }, // Eb2| G3 Bb3 D4 F4 G4
    { name: 'Abmaj9', bass: 44, notes: [55, 60, 63, 67, 70] }, // Ab2| G3 C4 Eb4 G4 Bb4
    { name: 'Dm7b5',  bass: 38, notes: [56, 60, 62, 65, 69] }, // D2 | Ab3 C4 D4 F4 A4
    { name: 'G7alt',  bass: 43, notes: [56, 59, 63, 65, 70] }, // G2 | Ab3 B3 Eb4 F4 Bb4
    { name: 'Cm9',    bass: 48, notes: [55, 58, 62, 63, 67] }, // C3 | G3 Bb3 D4 Eb4 G4
    { name: 'C7#9',   bass: 48, notes: [58, 64, 67, 70, 75] }, // C3 | Bb3 E4 G4 Bb4 Eb5
  ];
  const TABLE_WALKING_BASS = [
    [0, null, 3, null,  5, null, 7, null,   10, null, 7, null,  5, null, 3, 2],
    [0, null, null, 7,  5, null, 3, null,   7, null, 10, null,  12, null, 10, 7],
  ];
  const TABLE_VIBE_LICKS = [
    { 0: 77, 3: 80, 6: 82, 8: 84, 11: 82, 14: 79 },
    { 2: 75, 4: 77, 7: 80, 10: 79, 13: 75 },
    { 0: 82, 2: 80, 5: 77, 8: 79, 12: 75, 14: 77 },
    { 1: 79, 4: 82, 6: 84, 9: 87, 12: 84, 15: 82 },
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
      this.mode = 'menu'; // 'menu' | 'table'
      this.bpm = 104;
      this.timerId = null;
      this.nextStepTime = 0;
      this.stepIndex = 0; // 0..127 (8 bars x 16 steps)
      this.onStateChange = null;
    }

    getModeLabel() {
      return this.mode === 'table'
        ? '🎷 Tabletop Jazz Groove (Play Area)'
        : '🎷 Gogu Acid Jazz Lounge (Menu Theme)';
    }

    setMode(nextMode) {
      const clean = nextMode === 'table' ? 'table' : 'menu';
      if (this.mode === clean) return;
      this.mode = clean;
      this.bpm = clean === 'table' ? 114 : 104;
      this.stepIndex = 0;
      if (this.delayNode && this.ctx) {
        try {
          this.delayNode.delayTime.setValueAtTime((60 / this.bpm) * 0.75, this.ctx.currentTime);
        } catch (_) {}
      }
      if (this.isPlaying && this.ctx) {
        // Brief silky cross-dip when transitioning between Menu & Play Table jazz
        this.syncGain(0.18);
      }
    }

    ensureContext() {
      if (this.ctx) return true;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      try {
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.0001;

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.01;
        comp.release.value = 0.18;

        this.delayNode = this.ctx.createDelay(1.0);
        this.delayNode.delayTime.value = (60 / this.bpm) * 0.75;
        const delayFilter = this.ctx.createBiquadFilter();
        delayFilter.type = 'lowpass';
        delayFilter.frequency.value = 2200;
        const delayFeedback = this.ctx.createGain();
        delayFeedback.gain.value = 0.26;
        const delayWet = this.ctx.createGain();
        delayWet.gain.value = 0.22;

        this.delayNode.connect(delayFilter);
        delayFilter.connect(delayFeedback);
        delayFeedback.connect(this.delayNode);
        delayFilter.connect(delayWet);
        delayWet.connect(this.masterGain);

        this.masterGain.connect(comp);
        comp.connect(this.ctx.destination);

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
      // Keep Play Area jazz slightly tucked (-12%) so card SFX stay punchy
      const modeScale = this.mode === 'table' ? 0.62 : 0.72;
      return Math.max(0.0001, Math.min(0.85, (this.volume ?? 0.45) * modeScale));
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

    start(modeOverride) {
      if (modeOverride) this.setMode(modeOverride);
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
        const barIndex = Math.floor(this.stepIndex / 16) % 8;
        const swingRatio = this.mode === 'table' ? 0.22 : 0.18;
        const swingOffset = (stepInBar % 2 === 1) ? sixteenth * swingRatio : 0;
        const playTime = this.nextStepTime + swingOffset;

        if (this.mode === 'table') {
          this.scheduleTableStep(barIndex, stepInBar, playTime, sixteenth);
        } else {
          this.scheduleMenuStep(barIndex, stepInBar, playTime, sixteenth);
        }
        this.nextStepTime += sixteenth;
        this.stepIndex = (this.stepIndex + 1) % 128;
      }
    }

    scheduleMenuStep(barIndex, step, t, sixteenth) {
      const chord = MENU_CHORDS[barIndex];

      if (step === 0 || step === 7 || step === 10 || (barIndex % 2 === 1 && step === 14)) {
        this.triggerKick(t, step === 0 ? 0.52 : 0.36);
      }
      if (step === 4 || step === 12) {
        this.triggerSnare(t, 0.28, false);
      } else if (step === 9 || step === 15) {
        this.triggerSnare(t, 0.085, true);
      }
      if (step === 14 && barIndex % 2 === 0) {
        this.triggerHat(t, 0.14, true);
      } else if (step % 2 === 0 || step === 3 || step === 11) {
        this.triggerHat(t, step % 4 === 0 ? 0.095 : 0.055, false);
      }

      const bassPat = MENU_BASS_PATTERNS[barIndex % MENU_BASS_PATTERNS.length];
      const bassOff = bassPat[step];
      if (bassOff !== null && bassOff !== undefined) {
        this.triggerBass(t, midiToFreq(chord.bass + bassOff), sixteenth * 1.75);
      }

      if (step === 0) {
        this.triggerRhodesChord(t, chord.notes, sixteenth * 5.5, 0.17);
      } else if (step === 6) {
        this.triggerRhodesChord(t, chord.notes.slice(1), sixteenth * 2.8, 0.12);
      } else if (step === 11 && barIndex % 2 === 1) {
        this.triggerRhodesChord(t, chord.notes.slice(0, 4), sixteenth * 2.4, 0.11);
      }

      if (barIndex % 2 === 1) {
        const phrase = MENU_LEAD_PHRASES[Math.floor(barIndex / 2) % MENU_LEAD_PHRASES.length];
        const note = phrase[step];
        if (note) {
          this.triggerLead(t, midiToFreq(note), sixteenth * 2.4);
        }
      }
    }

    scheduleTableStep(barIndex, step, t, sixteenth) {
      const chord = TABLE_CHORDS[barIndex];

      // Upbeat jazz-funk pocket kick + crisp rimshot snare
      if (step === 0 || step === 6 || step === 10 || (barIndex % 2 === 1 && step === 15)) {
        this.triggerKick(t, step === 0 ? 0.46 : 0.3);
      }
      if (step === 4 || step === 12) {
        this.triggerSnare(t, 0.24, false);
      } else if (step === 7 || step === 14) {
        this.triggerSnare(t, 0.075, true);
      }

      // Classic swung jazz Ride Cymbal (ding, ding-a, ding, ding-a!)
      if (step === 0 || step === 4 || step === 7 || step === 8 || step === 12 || step === 15) {
        this.triggerRide(t, (step === 0 || step === 8) ? 0.11 : 0.07);
      }
      if (step === 4 || step === 12) {
        this.triggerHat(t, 0.06, false);
      }

      // Walking jazz-funk bassline
      const bassPat = TABLE_WALKING_BASS[barIndex % TABLE_WALKING_BASS.length];
      const bassOff = bassPat[step];
      if (bassOff !== null && bassOff !== undefined) {
        this.triggerBass(t, midiToFreq(chord.bass + bassOff), sixteenth * 1.65);
      }

      // Crisp syncopated jazz comping stabs
      if (step === 0 || step === 6) {
        this.triggerRhodesChord(t, chord.notes, sixteenth * 3.4, 0.14);
      } else if (step === 10 || (barIndex % 2 === 1 && step === 14)) {
        this.triggerRhodesChord(t, chord.notes.slice(1), sixteenth * 2.1, 0.11);
      }

      // Playful metallic-warm Vibraphone jazz licks on every bar (alternating phrases)
      const lick = TABLE_VIBE_LICKS[barIndex % TABLE_VIBE_LICKS.length];
      const vibeNote = lick[step];
      if (vibeNote) {
        this.triggerVibraphone(t, midiToFreq(vibeNote), sixteenth * 3.2);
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

    triggerRide(t, gainAmt) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 5400;
      bp.Q.value = 2.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gainAmt, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.2);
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

    triggerVibraphone(t, freq, dur) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const g = ctx.createGain();
      const og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 4, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      og.gain.setValueAtTime(0.028, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(g);
      overtone.connect(og);
      og.connect(g);
      g.connect(this.masterGain);
      if (this.delayNode) g.connect(this.delayNode);
      osc.start(t);
      overtone.start(t);
      osc.stop(t + dur + 0.04);
      overtone.stop(t + 0.11);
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
