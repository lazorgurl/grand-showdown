import { G } from './state.js';
import { rand, clamp } from './utils.js';

// All-synthesized WebAudio SFX — no audio assets needed.
export class AudioSys {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.listener = { x: 0, y: 0, z: 0 };
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    // 2s of white noise, reused everywhere
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  resume() { this.ctx?.resume(); }

  _spatial(pos, base = 1) {
    if (!pos) return { vol: base, pan: 0 };
    const dx = pos.x - this.listener.x, dy = (pos.y ?? 0) - this.listener.y, dz = pos.z - this.listener.z;
    const d = Math.hypot(dx, dy, dz);
    const vol = base * clamp(14 / (14 + d * d * 0.06), 0.02, 1);
    return { vol, pan: clamp(dx * 0.04, -0.8, 0.8) };
  }

  _out(vol, pan = 0) {
    const g = this.ctx.createGain();
    g.gain.value = vol;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p); p.connect(this.master);
    } else g.connect(this.master);
    return g;
  }

  _noise(dur, filterFreq, type = 'lowpass') {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = filterFreq;
    src.connect(f);
    return { src, f };
  }

  play(name, opts = {}) {
    if (!this.ctx || !G.options.sound) return;
    const t = this.ctx.currentTime;
    const { vol, pan } = this._spatial(opts.pos, opts.vol ?? 1);
    if (vol < 0.03) return;
    switch (name) {
      case 'shot_smg': case 'shot_rifle': case 'shot_lmg': {
        const heavy = name === 'shot_lmg';
        const { src, f } = this._noise(0, heavy ? 900 : 1600, 'bandpass');
        const out = this._out(0);
        out.gain.setValueAtTime(vol * (heavy ? 0.5 : 0.4), t);
        out.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.16 : 0.11));
        f.frequency.setValueAtTime(heavy ? 700 : 1500, t);
        f.frequency.exponentialRampToValueAtTime(200, t + 0.1);
        src.connect(f); f.connect(out);
        src.start(t); src.stop(t + 0.2);
        // click transient
        const o = this.ctx.createOscillator();
        o.type = 'square';
        o.frequency.setValueAtTime(heavy ? 160 : 220, t);
        o.frequency.exponentialRampToValueAtTime(60, t + 0.05);
        const og = this._out(vol * 0.25, pan);
        og.gain.setValueAtTime(vol * 0.25, t);
        og.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
        o.connect(og); o.start(t); o.stop(t + 0.07);
        break;
      }
      case 'explosion': {
        const { src, f } = this._noise(0, 3000);
        const out = this._out(0, pan);
        out.gain.setValueAtTime(vol * 1.2, t);
        out.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
        f.frequency.setValueAtTime(2600, t);
        f.frequency.exponentialRampToValueAtTime(60, t + 0.9);
        src.connect(f); f.connect(out);
        src.start(t); src.stop(t + 1.2);
        const o = this.ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(110, t);
        o.frequency.exponentialRampToValueAtTime(28, t + 0.7);
        const og = this._out(vol * 0.9, pan);
        og.gain.setValueAtTime(vol * 0.9, t);
        og.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
        o.connect(og); o.start(t); o.stop(t + 0.85);
        break;
      }
      case 'crumble': {
        const { src, f } = this._noise(0, 500);
        const out = this._out(0, pan);
        out.gain.setValueAtTime(vol * 0.5, t);
        out.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
        f.frequency.setValueAtTime(700, t);
        f.frequency.exponentialRampToValueAtTime(120, t + 0.45);
        src.connect(f); f.connect(out);
        src.start(t); src.stop(t + 0.55);
        break;
      }
      case 'collapse': {
        const { src, f } = this._noise(0, 240);
        const out = this._out(0);
        out.gain.setValueAtTime(vol * 0.8, t);
        out.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
        f.frequency.setValueAtTime(300, t);
        f.frequency.exponentialRampToValueAtTime(45, t + 1.4);
        src.connect(f); f.connect(out);
        src.start(t); src.stop(t + 1.7);
        break;
      }
      case 'hit': this._blip(vol * 0.5, 1900, 0.05, 'square'); break;
      case 'kill': this._blip(vol * 0.7, 700, 0.18, 'sawtooth', 300); break;
      case 'hurt': this._blip(vol * 0.5, 300, 0.12, 'sawtooth', 120); break;
      case 'reload': this._blip(vol * 0.4, 900, 0.07, 'square', 500); break;
      case 'dryfire': this._blip(vol * 0.3, 1400, 0.03, 'square'); break;
      case 'jump': this._blip(vol * 0.25, 500, 0.08, 'sine', 750); break;
      case 'pad': {
        const o = this.ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(200, t);
        o.frequency.exponentialRampToValueAtTime(900, t + 0.3);
        const g = this._out(vol * 0.5, pan);
        g.gain.setValueAtTime(vol * 0.5, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        o.connect(g); o.start(t); o.stop(t + 0.4);
        break;
      }
      case 'pickup': this._blip(vol * 0.55, 880, 0.12, 'sine', 1320); break;
      case 'deposit': {
        this._blip(vol * 0.55, 660, 0.1, 'sine', 660);
        setTimeout(() => this._blip(vol * 0.55, 990, 0.14, 'sine', 990), 110);
        break;
      }
      case 'cash': { // cha-ching
        [523, 659, 784, 1047].forEach((fr, i) =>
          setTimeout(() => this._blip(vol * 0.5, fr, 0.16, 'triangle'), i * 70));
        break;
      }
      case 'steal': {
        [880, 740, 620].forEach((fr, i) =>
          setTimeout(() => this._blip(vol * 0.45, fr, 0.12, 'square'), i * 80));
        break;
      }
      case 'countdown': this._blip(vol * 0.6, 660, 0.12, 'square'); break;
      case 'go': this._blip(vol * 0.7, 1320, 0.3, 'square'); break;
      case 'crowd': {
        const { src, f } = this._noise(0, 1000, 'bandpass');
        const out = this._out(0);
        out.gain.setValueAtTime(0.001, t);
        out.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.25);
        out.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
        f.frequency.setValueAtTime(800, t);
        f.frequency.linearRampToValueAtTime(1400, t + 0.5);
        f.frequency.linearRampToValueAtTime(700, t + 1.6);
        src.connect(f); f.connect(out);
        src.start(t); src.stop(t + 1.9);
        break;
      }
      case 'whistle': this._blip(vol * 0.5, 2200, 0.35, 'sine', 2600); break;
    }
  }

  _blip(vol, freq, dur, type = 'sine', endFreq = null) {
    if (!this.ctx || !G.options.sound) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + dur);
    const g = this._out(vol);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.02);
  }

  // announcer voice (optional)
  speak(text) {
    if (!G.options.voice || !window.speechSynthesis) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.12; u.pitch = 1.15; u.volume = 0.9;
      window.speechSynthesis.speak(u);
    } catch { /* not critical */ }
  }
}
