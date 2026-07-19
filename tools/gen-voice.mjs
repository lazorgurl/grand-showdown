// One-off announcer voice generation via ElevenLabs.
// Usage: ELEVENLABS_API_KEY=sk_... node tools/gen-voice.mjs [--force]
// (or put ELEVENLABS_API_KEY in .env — never committed)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { VOICE_LINES } from '../src/voice-lines.js';

const KEY = process.env.ELEVENLABS_API_KEY
  || (() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/ELEVENLABS_API_KEY=(\S+)/)?.[1]; } catch { return null; } })();
if (!KEY) { console.error('ELEVENLABS_API_KEY not set'); process.exit(1); }

const FORCE = process.argv.includes('--force');
const OUT_DIR = new URL('../public/voice', import.meta.url).pathname;
mkdirSync(OUT_DIR, { recursive: true });

const PREFERRED = ['Charlie', 'Liam', 'Harry', 'Adam', 'Brian', 'Antoni'];
const MODEL = 'eleven_turbo_v2_5';

async function api(path, opts = {}) {
  const res = await fetch(`https://api.elevenlabs.io${path}`, {
    ...opts,
    headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${await res.text()}`);
  return res;
}

// pick a voice
const voicesRes = await api('/v1/voices');
const { voices } = await voicesRes.json();
let voice = null;
for (const name of PREFERRED) {
  voice = voices.find(v => v.name.split(' - ')[0].trim().toLowerCase() === name.toLowerCase());
  if (voice) break;
}
if (!voice) voice = voices[0];
console.log(`using voice: ${voice.name} (${voice.voice_id}), model ${MODEL}`);
console.log(`generating ${Object.keys(VOICE_LINES).length} lines...`);

let done = 0, skipped = 0;
for (const [key, text] of Object.entries(VOICE_LINES)) {
  const out = `${OUT_DIR}/${key}.mp3`;
  if (!FORCE && existsSync(out)) { skipped++; continue; }
  const res = await api(`/v1/text-to-speech/${voice.voice_id}?output_format=mp3_44100_128`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      model_id: MODEL,
      voice_settings: { stability: 0.35, similarity_boost: 0.75, style: 0.65, use_speaker_boost: true, speed: 1.06 },
    }),
  });
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  done++;
  console.log(`  ${key}.mp3  "${text.slice(0, 48)}${text.length > 48 ? '…' : ''}"`);
  await new Promise(r => setTimeout(r, 250)); // be polite
}
console.log(`done: ${done} generated, ${skipped} skipped -> ${OUT_DIR}`);
