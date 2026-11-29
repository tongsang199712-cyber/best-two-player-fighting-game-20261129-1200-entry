// Neon Clash — synthesized sound effects (WebAudio, no audio files).
// Everything is generated: thumps, whooshes, bells and a KO boom.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this._noiseBuf = null;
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

  _tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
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

  _noise(dur, vol, filterFreq, slideTo) {
    if (!this.ctx || this.muted || !this._noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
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

  punch() { this._tone(160, 0.1, 'sine', 0.9, 55); this._noise(0.08, 0.5, 900, 300); }
  kick() { this._tone(110, 0.14, 'sine', 1.0, 40); this._noise(0.12, 0.6, 600, 200); }
  block() { this._tone(1200, 0.05, 'square', 0.18, 900); this._noise(0.05, 0.25, 2400, 1800); }
  whiff() { this._noise(0.12, 0.18, 1400, 500); }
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
}
