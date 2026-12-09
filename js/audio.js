/**
 * CyberAudioEngine — Procedural Web Audio Synthesizer & Real-Time Analyzer
 * 1) Kawaii robotic-fairy chatter + live AnalyserNode lip-sync envelope
 * 2) Expressive Royal Doya chime/fanfare
 * 3) 124 BPM chiptune / future-bass cyber beat loop + beat clock & spectrum
 * 4) Subtle cyber UI transition blips
 */

export class CyberAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.talkBus = null;
    this.talkAnalyser = null;
    this.talkTimeData = null;
    this.danceBus = null;
    this.danceAnalyser = null;
    this.danceFreqData = null;
    this.noiseBuffer = null;

    // Talk state
    this.talking = false;
    this.talkTimerId = null;
    this.talkSyllableIndex = 0;
    this.talkPhraseRemaining = 0;
    this.talkEnvelope = 0;
    this.talkTargetEnv = 0;
    this.talkSyllableStartMs = 0;
    this.talkSyllableDurMs = 110;
    this.talkSyllablePeak = 0.85;
    this.talkFormant = 0.5;
    this.talkSyllablePulse = 0;

    // Beat Dance state (124 BPM)
    this.dancing = false;
    this.bpm = 124;
    this.stepIntervalSec = 60 / this.bpm / 4; // 16th note
    this.danceTimerId = null;
    this.danceStartAudioSec = 0;
    this.danceStartWallMs = 0;
    this.nextStepAudioSec = 0;
    this.currentStep = 0;
    this.spectrumOut = new Float32Array(32);

    // Musical scales (Eb major / C minor cute cyber pop)
    // Frequencies in Hz
    this.talkScale = [523.25, 587.33, 622.25, 698.46, 783.99, 932.33, 1046.5, 1174.66];
    this.bassPattern = [
      // Bar 1 (Cm -> Ab)
      130.81, 0, 130.81, 155.56, 0, 130.81, 0, 155.56,
      103.83, 0, 103.83, 130.81, 0, 103.83, 116.54, 0,
      // Bar 2 (Bb -> G / Cm turnaround)
      116.54, 0, 116.54, 130.81, 0, 116.54, 0, 130.81,
      98.0, 0, 116.54, 130.81, 146.83, 0, 155.56, 0,
    ];
    this.arpPattern = [
      523.25, 622.25, 783.99, 1046.5, 783.99, 622.25, 932.33, 783.99,
      415.3, 523.25, 622.25, 830.61, 622.25, 523.25, 783.99, 622.25,
      466.16, 587.33, 698.46, 932.33, 698.46, 587.33, 830.61, 698.46,
      392.0, 493.88, 587.33, 783.99, 932.33, 783.99, 698.46, 587.33,
    ];
  }

  /**
   * Lazily initializes & unlocks Web Audio API on user gesture.
   * Safe in restricted/headless environments (never throws).
   */
  ensureContext() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;

      if (!this.ctx) {
        this.ctx = new AudioCtx();

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -14;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.004;
        this.compressor.release.value = 0.12;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.42;

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        // Talk bus + analyser
        this.talkBus = this.ctx.createGain();
        this.talkBus.gain.value = 0.85;
        this.talkAnalyser = this.ctx.createAnalyser();
        this.talkAnalyser.fftSize = 256;
        this.talkAnalyser.smoothingTimeConstant = 0.55;
        this.talkTimeData = new Uint8Array(this.talkAnalyser.fftSize);
        this.talkBus.connect(this.talkAnalyser);
        this.talkAnalyser.connect(this.compressor);

        // Dance bus + analyser
        this.danceBus = this.ctx.createGain();
        this.danceBus.gain.value = 0.78;
        this.danceAnalyser = this.ctx.createAnalyser();
        this.danceAnalyser.fftSize = 128;
        this.danceAnalyser.smoothingTimeConstant = 0.72;
        this.danceFreqData = new Uint8Array(this.danceAnalyser.frequencyBinCount);
        this.danceBus.connect(this.danceAnalyser);
        this.danceAnalyser.connect(this.compressor);

        // Pre-build 0.5s white noise buffer for crisp hats & claps
        const bufLen = Math.floor(this.ctx.sampleRate * 0.5);
        this.noiseBuffer = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufLen; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      }

      if (this.ctx.state === 'suspended') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /* =========================================================================
     1. Kawaii Robotic-Fairy Chatter (Talk Mode)
     ========================================================================= */
  setTalking(enabled) {
    const next = Boolean(enabled);
    if (this.talking === next) return;
    this.talking = next;

    if (this.talkTimerId !== null) {
      window.clearTimeout(this.talkTimerId);
      this.talkTimerId = null;
    }

    if (next) {
      this.ensureContext();
      this.talkPhraseRemaining = 4 + Math.floor(Math.random() * 4);
      this.talkSyllableIndex = 0;
      this._scheduleNextSyllable();
    } else {
      this.talkTargetEnv = 0;
      this.talkSyllablePulse = 0;
    }
  }

  _scheduleNextSyllable() {
    if (!this.talking) return;

    const nowMs = performance.now();

    // Brief cute breathing pause between phrases
    if (this.talkPhraseRemaining <= 0) {
      this.talkPhraseRemaining = 3 + Math.floor(Math.random() * 5);
      this.talkSyllableDurMs = 0;
      this.talkTargetEnv = 0;
      const pauseMs = 190 + Math.random() * 170;
      this.talkTimerId = window.setTimeout(() => this._scheduleNextSyllable(), pauseMs);
      return;
    }

    this.talkPhraseRemaining -= 1;
    this.talkSyllableIndex += 1;

    const durMs = 78 + Math.random() * 68;
    const gapMs = 26 + Math.random() * 34;
    const basePitch = this.talkScale[Math.floor(Math.random() * this.talkScale.length)];
    const pitchGlide = (Math.random() - 0.35) * 165;
    const formantHz = 950 + Math.random() * 1450;

    this.talkSyllableStartMs = nowMs;
    this.talkSyllableDurMs = durMs;
    this.talkSyllablePeak = 0.68 + Math.random() * 0.32;
    this.talkFormant = (formantHz - 950) / 1450;
    this.talkSyllablePulse = 1.0;

    this._playFairySyllable(basePitch, basePitch + pitchGlide, formantHz, durMs / 1000);

    this.talkTimerId = window.setTimeout(() => this._scheduleNextSyllable(), durMs + gapMs);
  }

  _playFairySyllable(startHz, endHz, formantHz, durSec) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.talkBus) return;

    try {
      const t0 = ctx.currentTime + 0.005;
      const tEnd = t0 + durSec;

      // Primary cute cyber-fairy voice oscillator
      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(startHz, t0);
      osc1.frequency.exponentialRampToValueAtTime(Math.max(260, endHz), tEnd);

      // Subtle robotic harmonic shimmer
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(startHz * 2.01, t0);
      osc2.frequency.exponentialRampToValueAtTime(Math.max(520, endHz * 2.01), tEnd);

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.16;

      // Formant-ish resonant bandpass + warm lowpass blend
      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(formantHz, t0);
      formant.Q.value = 3.2;

      const bodyFilter = ctx.createBiquadFilter();
      bodyFilter.type = 'lowpass';
      bodyFilter.frequency.setValueAtTime(2800, t0);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.28, t0 + Math.min(0.016, durSec * 0.25));
      env.gain.exponentialRampToValueAtTime(0.001, tEnd + 0.018);

      osc1.connect(formant);
      osc1.connect(bodyFilter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(formant);

      const formantMix = ctx.createGain();
      formantMix.gain.value = 0.85;
      const bodyMix = ctx.createGain();
      bodyMix.gain.value = 0.4;

      formant.connect(formantMix);
      bodyFilter.connect(bodyMix);
      formantMix.connect(env);
      bodyMix.connect(env);
      env.connect(this.talkBus);

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(tEnd + 0.03);
      osc2.stop(tEnd + 0.03);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  getTalkState(nowMs, dt) {
    if (!this.talking) {
      this.talkEnvelope = Math.max(0, this.talkEnvelope - dt * 9.0);
      this.talkSyllablePulse = Math.max(0, this.talkSyllablePulse - dt * 8.0);
      return {
        active: false,
        level: this.talkEnvelope,
        formant: this.talkFormant,
        pulse: this.talkSyllablePulse,
      };
    }

    // 1) Analytical envelope from active syllable schedule (works even if AudioContext suspended)
    let synthLevel = 0;
    if (this.talkSyllableDurMs > 0) {
      const elapsed = nowMs - this.talkSyllableStartMs;
      if (elapsed >= 0 && elapsed <= this.talkSyllableDurMs) {
        const u = elapsed / this.talkSyllableDurMs;
        // Smooth raised-sine vowel shape
        synthLevel = Math.sin(u * Math.PI) * this.talkSyllablePeak;
      }
    }

    // 2) Live Web Audio AnalyserNode RMS when audio graph is actively running
    let analyserLevel = 0;
    if (this.ctx && this.ctx.state === 'running' && this.talkAnalyser && this.talkTimeData) {
      this.talkAnalyser.getByteTimeDomainData(this.talkTimeData);
      let sumSq = 0;
      for (let i = 0; i < this.talkTimeData.length; i++) {
        const v = (this.talkTimeData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / this.talkTimeData.length);
      analyserLevel = Math.min(1, rms * 5.8);
    }

    const rawLevel = analyserLevel > 0.02
      ? Math.max(analyserLevel, synthLevel * 0.65)
      : synthLevel;

    // Fast attack, smooth release for expressive natural lip-sync
    const rate = rawLevel > this.talkEnvelope ? 26 : 16;
    this.talkEnvelope += (rawLevel - this.talkEnvelope) * Math.min(1, dt * rate);
    this.talkSyllablePulse = Math.max(0, this.talkSyllablePulse - dt * 6.5);

    return {
      active: true,
      level: Math.min(1, Math.max(0, this.talkEnvelope)),
      formant: this.talkFormant,
      pulse: this.talkSyllablePulse,
    };
  }

  /* =========================================================================
     2. Royal Doya / Nod Fanfare Chime
     ========================================================================= */
  playDoyaReaction() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const triggerNotes = () => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.compressor) return;
      try {
        const t0 = this.ctx.currentTime + 0.01;
        // Bright sparkly C-major/cyber royal arpeggio + crown shimmer
        const notes = [
          { freq: 523.25, delay: 0.0, dur: 0.16, gain: 0.19 },
          { freq: 659.25, delay: 0.075, dur: 0.16, gain: 0.19 },
          { freq: 783.99, delay: 0.15, dur: 0.2, gain: 0.21 },
          { freq: 1046.5, delay: 0.23, dur: 0.42, gain: 0.24 },
          { freq: 1318.5, delay: 0.31, dur: 0.45, gain: 0.15 },
          { freq: 1567.98, delay: 0.39, dur: 0.48, gain: 0.11 },
        ];

        for (const n of notes) {
          const osc = this.ctx.createOscillator();
          const sparkle = this.ctx.createOscillator();
          const env = this.ctx.createGain();
          const sparkleGain = this.ctx.createGain();

          osc.type = 'triangle';
          osc.frequency.setValueAtTime(n.freq, t0 + n.delay);
          sparkle.type = 'sine';
          sparkle.frequency.setValueAtTime(n.freq * 2, t0 + n.delay);
          sparkleGain.gain.value = 0.24;

          env.gain.setValueAtTime(0.0001, t0 + n.delay);
          env.gain.linearRampToValueAtTime(n.gain, t0 + n.delay + 0.015);
          env.gain.exponentialRampToValueAtTime(0.0008, t0 + n.delay + n.dur);

          osc.connect(env);
          sparkle.connect(sparkleGain);
          sparkleGain.connect(env);
          env.connect(this.compressor);

          osc.start(t0 + n.delay);
          sparkle.start(t0 + n.delay);
          osc.stop(t0 + n.delay + n.dur + 0.04);
          sparkle.stop(t0 + n.delay + n.dur + 0.04);
        }
      } catch {
        // Ignore
      }
    };

    if (ctx.state === 'running') {
      triggerNotes();
    } else {
      ctx.resume().then(triggerNotes).catch(() => {});
    }
  }

  /* =========================================================================
     3. 124 BPM Future-Bass / Chiptune Beat Loop (Dance Mode)
     ========================================================================= */
  setDancing(enabled) {
    const next = Boolean(enabled);
    if (this.dancing === next) return;
    this.dancing = next;

    if (this.danceTimerId !== null) {
      window.clearInterval(this.danceTimerId);
      this.danceTimerId = null;
    }

    if (next) {
      const ctx = this.ensureContext();
      this.currentStep = 0;
      this.danceStartWallMs = performance.now();
      this.danceStartAudioSec = ctx ? ctx.currentTime + 0.04 : 0;
      this.nextStepAudioSec = this.danceStartAudioSec;

      this._scheduleDanceSteps();
      this.danceTimerId = window.setInterval(() => this._scheduleDanceSteps(), 25);
    }
  }

  _scheduleDanceSteps() {
    if (!this.dancing || !this.ctx || this.ctx.state !== 'running') return;

    const scheduleAheadSec = 0.13;
    // Re-sync cleanly if context resumed slightly after dance started
    if (this.nextStepAudioSec < this.ctx.currentTime - 0.15) {
      this.danceStartAudioSec = this.ctx.currentTime + 0.02;
      this.nextStepAudioSec = this.danceStartAudioSec;
      this.danceStartWallMs = performance.now();
      this.currentStep = 0;
    }

    while (this.nextStepAudioSec < this.ctx.currentTime + scheduleAheadSec) {
      this._triggerBeatStep(this.currentStep, this.nextStepAudioSec);
      this.nextStepAudioSec += this.stepIntervalSec;
      this.currentStep = (this.currentStep + 1) % 32;
    }
  }

  _triggerBeatStep(step, t) {
    if (!this.ctx || !this.danceBus) return;
    const stepInBar = step % 16;

    // 1. Punchy 4-on-the-floor Cyber Kick + cheeky turnaround ghost kick
    if (stepInBar % 4 === 0 || step === 30) {
      const isGhost = step === 30;
      this._synthKick(t, isGhost ? 0.55 : 0.95);
    }

    // 2. Snappy Clap / Snare on beats 2 & 4
    if (stepInBar === 4 || stepInBar === 12) {
      this._synthSnare(t);
    }

    // 3. Crisp Cyber Hi-Hat
    if (stepInBar % 2 === 0 || stepInBar === 15) {
      const open = stepInBar % 4 === 2;
      this._synthHat(t, open);
    }

    // 4. Bouncy Neon Bassline
    const bassHz = this.bassPattern[step];
    if (bassHz > 0) {
      this._synthBass(t, bassHz, this.stepIntervalSec * 1.45);
    }

    // 5. Sparkly Kawaii Chiptune/Future-Bass Arpeggio
    const arpHz = this.arpPattern[step];
    if (arpHz > 0 && (step % 2 === 0 || step % 4 === 3)) {
      this._synthArp(t, arpHz, this.stepIntervalSec * 0.9);
    }
  }

  _synthKick(t, accent = 1) {
    try {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(158, t);
      osc.frequency.exponentialRampToValueAtTime(44, t + 0.085);

      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.55 * accent, t + 0.005);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.21);

      osc.connect(env);
      env.connect(this.danceBus);
      osc.start(t);
      osc.stop(t + 0.23);
    } catch {
      // Ignore
    }
  }

  _synthSnare(t) {
    try {
      // Filtered noise burst
      if (this.noiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1750, t);
        filter.Q.value = 1.2;

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.001, t);
        env.gain.linearRampToValueAtTime(0.28, t + 0.004);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

        noise.connect(filter);
        filter.connect(env);
        env.connect(this.danceBus);
        noise.start(t);
        noise.stop(t + 0.15);
      }

      // Snappy body transient
      const body = this.ctx.createOscillator();
      const bodyEnv = this.ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(220, t);
      body.frequency.exponentialRampToValueAtTime(115, t + 0.06);

      bodyEnv.gain.setValueAtTime(0.18, t);
      bodyEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

      body.connect(bodyEnv);
      bodyEnv.connect(this.danceBus);
      body.start(t);
      body.stop(t + 0.09);
    } catch {
      // Ignore
    }
  }

  _synthHat(t, open) {
    if (!this.noiseBuffer) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(open ? 6800 : 8600, t);

      const env = this.ctx.createGain();
      const dur = open ? 0.085 : 0.035;
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(open ? 0.13 : 0.07, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0008, t + dur);

      src.connect(hp);
      hp.connect(env);
      env.connect(this.danceBus);
      src.start(t);
      src.stop(t + dur + 0.02);
    } catch {
      // Ignore
    }
  }

  _synthBass(t, freq, dur) {
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1180, t);
      lp.frequency.exponentialRampToValueAtTime(240, t + dur);
      lp.Q.value = 3.5;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.22, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc.connect(lp);
      lp.connect(env);
      env.connect(this.danceBus);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {
      // Ignore
    }
  }

  _synthArp(t, freq, dur) {
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2600, t);
      lp.frequency.exponentialRampToValueAtTime(900, t + dur);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0008, t);
      env.gain.linearRampToValueAtTime(0.075, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0008, t + dur);

      osc.connect(lp);
      lp.connect(env);
      env.connect(this.danceBus);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {
      // Ignore
    }
  }

  getDanceState(nowMs) {
    if (!this.dancing) {
      for (let i = 0; i < this.spectrumOut.length; i++) {
        this.spectrumOut[i] *= 0.84;
      }
      return {
        active: false,
        bpm: this.bpm,
        beatTotal: 0,
        beatIndex: 0,
        beatPhase: 0,
        kickPulse: 0,
        barPhase: 0,
        spectrum: this.spectrumOut,
      };
    }

    // Continuous beat clock: AudioContext time when running, wall clock fallback otherwise
    let elapsedSec = 0;
    if (this.ctx && this.ctx.state === 'running') {
      elapsedSec = Math.max(0, this.ctx.currentTime - this.danceStartAudioSec);
    } else {
      elapsedSec = Math.max(0, (nowMs - this.danceStartWallMs) / 1000);
    }

    const beatsPerSec = this.bpm / 60;
    const beatTotal = elapsedSec * beatsPerSec;
    const beatPhase = beatTotal - Math.floor(beatTotal);
    const beatIndex = Math.floor(beatTotal) % 4;
    const barPhase = (beatTotal % 4) / 4;
    const kickPulse = Math.exp(-beatPhase * 5.2);

    // Fill 32-band visualizer spectrum from real FFT (or synchronized procedural fallback)
    let hasLiveFft = false;
    if (this.ctx && this.ctx.state === 'running' && this.danceAnalyser && this.danceFreqData) {
      this.danceAnalyser.getByteFrequencyData(this.danceFreqData);
      let energy = 0;
      for (let i = 0; i < 32; i++) {
        const bin = this.danceFreqData[i] || 0;
        energy += bin;
        const norm = bin / 255;
        this.spectrumOut[i] = this.spectrumOut[i] * 0.45 + norm * 0.55;
      }
      hasLiveFft = energy > 20;
    }

    if (!hasLiveFft) {
      // Synchronized musical spectrum curve when audio sink is muted/headless
      const t = elapsedSec;
      for (let i = 0; i < 32; i++) {
        const u = i / 31;
        const bassWeight = Math.exp(-u * 4.0) * kickPulse * 0.95;
        const midWave =
          Math.exp(-Math.pow((u - 0.45) * 3.8, 2)) *
          (0.35 + 0.5 * Math.pow(Math.abs(Math.sin(beatTotal * Math.PI + i * 0.4)), 2));
        const highSparkle =
          Math.pow(u, 1.4) * (0.2 + 0.45 * Math.abs(Math.sin(t * 14 + i * 1.15)));
        const val = Math.min(1, bassWeight + midWave + highSparkle);
        this.spectrumOut[i] = this.spectrumOut[i] * 0.4 + val * 0.6;
      }
    }

    return {
      active: true,
      bpm: this.bpm,
      beatTotal,
      beatIndex,
      beatPhase,
      kickPulse,
      barPhase,
      spectrum: this.spectrumOut,
    };
  }

  /* =========================================================================
     4. Soft Cyber UI Blip (Explode / Compare Toggle)
     ========================================================================= */
  playUiBlip(ascending = true) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.compressor) return;
    try {
      const t0 = ctx.currentTime + 0.005;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(ascending ? 520 : 840, t0);
      osc.frequency.exponentialRampToValueAtTime(ascending ? 980 : 460, t0 + 0.11);

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.09, t0 + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.13);

      osc.connect(env);
      env.connect(this.compressor);
      osc.start(t0);
      osc.stop(t0 + 0.15);
    } catch {
      // Ignore
    }
  }
}
