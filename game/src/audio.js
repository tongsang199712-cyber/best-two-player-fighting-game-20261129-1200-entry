// Neon Clash DX — synthesized sound (WebAudio, no audio files).
// Every fighter's weapon has its own voice: fists thump, flames roar,
// claws tear, the sword rings. Two original looped BGM tracks — a calm
// menu loop and a driving battle loop (drums + bass + lead, sequenced
// live) — start after the first key or click, per browser autoplay
// rules. M toggles all sound.

const NOTE = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this._noiseBuf = null;
    this.bgmTrack = null; // 'select' | 'battle' | null
    this._bgmTimer = null;
    this._bgmStep = 0;
    this._bgmNext = 0;
  }

  // Must be called from a user gesture at least once.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  _toneAt(t, freq, dur, type, vol, slideTo) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _noiseAt(t, dur, vol, filterFreq, slideTo, type = 'bandpass') {
    if (!this.ctx || !this._noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(filterFreq, t);
    if (slideTo) filter.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t + dur);
    filter.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  _tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    this._toneAt(this.ctx.currentTime, freq, dur, type, vol, slideTo);
  }

  _noise(dur, vol, filterFreq, slideTo, type) {
    if (!this.ctx || this.muted || !this._noiseBuf) return;
    this._noiseAt(this.ctx.currentTime, dur, vol, filterFreq, slideTo, type);
  }

  // ---- strike sounds, per weapon ----
  punch() { this._tone(160, 0.1, 'sine', 0.9, 55); this._noise(0.08, 0.5, 900, 300); }
  // BUILD 7: the rising-uppercut SLAM — a deep sub thud that drops
  // to 32 Hz, a hard mid crack and a low noise body. Heavier than
  // any other strike sound in the game.
  dragonHit() { this._tone(72, 0.24, 'sine', 1.0, 32); this._tone(196, 0.07, 'square', 0.18, 120); this._noise(0.15, 0.65, 520, 130); }
  kick() { this._tone(110, 0.14, 'sine', 1.0, 40); this._noise(0.12, 0.6, 600, 200); }
  flameHit() { this._tone(120, 0.16, 'sine', 0.9, 45); this._noise(0.2, 0.65, 480, 1600); this._noise(0.1, 0.3, 2200, 700); }
  clawHit() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) this._noiseAt(t + i * 0.045, 0.06, 0.5, 2600 - i * 500, 1100);
    this._tone(190, 0.1, 'sawtooth', 0.22, 70);
  }
  // The violet-flame burst when Yaksha Rise connects: a detuned saw
  // growl under a rising flame whoosh — Iori-purple, not orange.
  purpleHit() {
    this._tone(150, 0.18, 'sawtooth', 0.3, 60);
    this._tone(159, 0.18, 'sawtooth', 0.22, 64);
    this._noise(0.22, 0.55, 900, 2800);
    this._tone(110, 0.14, 'sine', 0.8, 42);
  }
  swordHit() { this._tone(1900, 0.09, 'square', 0.22, 1200); this._tone(2750, 0.14, 'sine', 0.3, 1900); this._noise(0.07, 0.4, 3800, 1500); }
  block() { this._tone(1200, 0.05, 'square', 0.18, 900); this._noise(0.05, 0.25, 2400, 1800); }
  whiff() { this._noise(0.12, 0.18, 1400, 500); }
  throw() { this._tone(130, 0.16, 'sine', 0.9, 48); this._noise(0.14, 0.5, 700, 220); }
  grab() { this._tone(98, 0.2, 'sine', 0.95, 40); this._noise(0.16, 0.55, 500, 180); }
  burst() { this._tone(82, 0.42, 'sine', 1.0, 30); this._noise(0.4, 0.7, 900, 120); this._tone(340, 0.3, 'sawtooth', 0.3, 60); }

  // ---- cast sounds, per special family ----
  waveCast() { this._tone(180, 0.16, 'sawtooth', 0.22, 520); this._noise(0.14, 0.2, 700, 2100); }
  flameCast() { this._noise(0.3, 0.5, 300, 1500); this._tone(90, 0.28, 'sawtooth', 0.3, 220); }
  purpleCast() { this._tone(140, 0.3, 'sawtooth', 0.26, 420); this._tone(147, 0.3, 'sawtooth', 0.2, 440); this._noise(0.26, 0.3, 1100, 2600); }
  clawCast() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) this._noiseAt(t + i * 0.05, 0.07, 0.4, 3000 - i * 600, 1400);
  }
  swordCast() { this._noise(0.16, 0.42, 4200, 1300, 'highpass'); this._tone(3300, 0.22, 'sine', 0.16, 2100); }
  charge() { this.waveCast(); }
  fireball() { this._noise(0.34, 0.42, 500, 2600); this._tone(320, 0.3, 'triangle', 0.25, 140); }
  superFire() { this._noise(0.55, 0.6, 300, 3400); this._tone(140, 0.5, 'sawtooth', 0.4, 720); this._tone(90, 0.55, 'sine', 0.7, 45); }
  dragon() { this._tone(240, 0.32, 'sawtooth', 0.4, 1180); this._noise(0.28, 0.3, 900, 3000); }
  spin() { this._noise(0.3, 0.34, 2400, 700); this._noise(0.22, 0.26, 1800, 3200); }

  // The super-art activation sting, voiced per weapon (SF-style freeze).
  superCast(weapon) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this._toneAt(t, 55, 0.5, 'sine', 1.0, 36); // the floor drops out
    if (weapon === 'flame') {
      this._noiseAt(t, 0.5, 0.6, 240, 2400);
      this._toneAt(t, 110, 0.45, 'sawtooth', 0.35, 660);
    } else if (weapon === 'claw') {
      this._toneAt(t, 98, 0.5, 'sawtooth', 0.4, 392);
      this._toneAt(t, 104, 0.5, 'sawtooth', 0.3, 415);
      this._noiseAt(t, 0.4, 0.35, 900, 3400);
    } else if (weapon === 'sword') {
      this._toneAt(t, 3520, 0.55, 'sine', 0.32, 1760);
      this._toneAt(t + 0.07, 2637, 0.4, 'sine', 0.2, 1568);
      this._noiseAt(t, 0.3, 0.3, 4600, 1600, 'highpass');
    } else {
      this._toneAt(t, 196, 0.45, 'square', 0.3, 784);
      this._noiseAt(t, 0.4, 0.4, 500, 3000);
    }
  }

  // ---- system sounds ----
  jump() { this._noise(0.18, 0.16, 500, 1800); }
  land() { this._tone(90, 0.08, 'sine', 0.35, 50); }
  dash() { this._noise(0.14, 0.2, 900, 2400); }
  select() { this._tone(660, 0.07, 'triangle', 0.4); this._tone(990, 0.09, 'triangle', 0.35); }
  move() { this._tone(440, 0.05, 'triangle', 0.25); }
  bell() { this._tone(1180, 0.5, 'sine', 0.5); this._tone(1760, 0.4, 'sine', 0.3); }
  ko() {
    this._tone(70, 0.7, 'sine', 1.0, 28);
    this._noise(0.6, 0.8, 400, 60);
    this._tone(220, 0.5, 'sawtooth', 0.25, 55);
  }
  super() { this._tone(220, 0.35, 'sawtooth', 0.5, 880); this._noise(0.3, 0.4, 800, 3200); }
  win() {
    [523, 659, 784, 1047].forEach((f, i) => {
      setTimeout(() => this._tone(f, 0.28, 'triangle', 0.45), i * 110);
    });
  }

  // ---- BGM: two original sequenced loops ----
  // Switch tracks by game phase group; safe to call every frame.
  musicFor(group) {
    if (!this.ctx) return;
    const want = group === 'fight' ? 'battle' : 'select';
    if (want !== this.bgmTrack) this.startBgm(want);
  }

  startBgm(track) {
    if (!this.ctx) return;
    this.stopBgm();
    this.bgmTrack = track;
    this._bgmStep = 0;
    this._bgmNext = this.ctx.currentTime + 0.08;
    this._bgmTimer = setInterval(() => this._schedule(), 42);
  }

  stopBgm() {
    if (this._bgmTimer) clearInterval(this._bgmTimer);
    this._bgmTimer = null;
    this.bgmTrack = null;
  }

  _schedule() {
    if (!this.ctx || !this.bgmTrack) return;
    const bpm = this.bgmTrack === 'battle' ? 132 : 96;
    const stepDur = 60 / bpm / 4; // sixteenth notes
    while (this._bgmNext < this.ctx.currentTime + 0.14) {
      this._playStep(this.bgmTrack, this._bgmStep, this._bgmNext);
      this._bgmNext += stepDur;
      this._bgmStep = (this._bgmStep + 1) % 64; // 4 bars of 16ths
    }
  }

  _playStep(track, s, t) {
    const bar = Math.floor(s / 16);
    const st = s % 16;
    if (track === 'battle') {
      // Drums: four-on-the-floor kick, snare on 4/12, hats on 8ths.
      if (st % 4 === 0) this._toneAt(t, 120, 0.12, 'sine', 0.85, 42);
      if (st === 4 || st === 12) this._noiseAt(t, 0.11, 0.4, 1800, 900);
      if (st % 2 === 0) this._noiseAt(t, 0.03, st % 4 === 2 ? 0.16 : 0.1, 7000, 6000, 'highpass');
      if (st === 14) this._noiseAt(t, 0.09, 0.14, 6500, 5000, 'highpass');
      // Bass: driving 8ths on the bar root (A A F G), octave hops.
      const roots = [33, 33, 29, 31];
      if (st % 2 === 0) {
        const root = roots[bar] + (st % 8 === 4 ? 12 : 0);
        this._toneAt(t, NOTE(root), 0.16, 'sawtooth', 0.20);
        this._toneAt(t, NOTE(root - 12 + 12), 0.16, 'triangle', 0.12);
      }
      // Lead: a two-bar-answer riff in bars 3 and 4 (A minor pentatonic).
      const riff = {
        32: 69, 34: 72, 36: 76, 38: 74, 40: 72, 42: 69, 44: 67, 46: 69,
        48: 76, 50: 79, 52: 76, 54: 74, 56: 72, 58: 74, 60: 69,
      };
      if (riff[s]) this._toneAt(t, NOTE(riff[s]), 0.19, 'square', 0.10);
    } else {
      // Select loop: soft pads, half-note bass, sparse plucks (Am F C G).
      const roots = [45, 41, 48, 43];
      const chords = [
        [57, 60, 64], [53, 57, 60], [55, 59, 62], [55, 59, 62],
      ];
      if (st === 0) {
        for (const n of chords[bar]) this._toneAt(t, NOTE(n), 1.5, 'triangle', 0.055);
        this._toneAt(t, NOTE(roots[bar] - 12), 1.4, 'sine', 0.16);
      }
      if (st === 8) this._toneAt(t, NOTE(roots[bar] - 12), 0.9, 'sine', 0.12);
      const pluck = { 4: 69, 12: 72, 20: 76, 28: 74, 36: 72, 44: 69, 52: 67, 60: 64 };
      if (pluck[s]) this._toneAt(t, NOTE(pluck[s]), 0.3, 'triangle', 0.09);
      if (st % 4 === 0) this._noiseAt(t, 0.02, 0.03, 8000, 7000, 'highpass');
    }
  }
}
