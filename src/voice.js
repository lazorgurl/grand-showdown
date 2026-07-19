import { G } from './state.js';
import { VOICE_LINES } from './voice-lines.js';

// Pre-rendered announcer voice lines (ElevenLabs, see tools/gen-voice.mjs).
// Played through WebAudio like every other sound — no main-thread TTS at runtime.
export class VoiceLines {
  constructor() {
    this.buffers = new Map();
    this.started = false;
    this.bus = null;
  }

  // fetch + decode everything; call once after AudioContext exists
  async load() {
    if (this.started) return;
    this.started = true;
    const ctx = G.audio.ctx;
    if (!ctx) return;

    // stadium PA chain: dry -> master, dry -> slapback echo -> master
    this.bus = ctx.createGain();
    this.bus.gain.value = 1.0;
    const delay = ctx.createDelay(0.6);
    delay.delayTime.value = 0.14;
    const fb = ctx.createGain();
    fb.gain.value = 0.24;
    const wet = ctx.createGain();
    wet.gain.value = 0.4;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 3200;
    this.bus.connect(G.audio.master);
    this.bus.connect(delay);
    delay.connect(fb); fb.connect(delay);
    delay.connect(lp); lp.connect(wet); wet.connect(G.audio.master);

    const base = import.meta.env.BASE_URL;
    await Promise.all(Object.keys(VOICE_LINES).map(async (key) => {
      try {
        const res = await fetch(`${base}voice/${key}.mp3`);
        if (!res.ok) return;
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(key, buf);
      } catch { /* missing file -> speechSynthesis fallback */ }
    }));
  }

  play(key) {
    const buf = this.buffers.get(key);
    if (!buf || !G.audio.ctx || !this.bus) return false;
    const src = G.audio.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.bus);
    src.start();
    return true;
  }
}
