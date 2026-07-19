// Frame-time probe: samples rAF deltas in-page during live combat.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5197;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
  cwd: new URL('..', import.meta.url).pathname, stdio: 'pipe',
});
await new Promise((res) => server.stdout.on('data', d => String(d).includes('Local:') && res()));

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle2' });
await sleep(2000);
await page.click('#btn-play');
await sleep(200);
await page.click('#btn-deploy');
for (let i = 0; i < 30; i++) { await sleep(500); if ((await page.evaluate(() => window.G.game.state)) === 'playing') break; }

if (process.argv.includes('--nolights')) {
  await page.evaluate(() => {
    G.scene.traverse(o => { if (o.isPointLight) o.intensity = 0; });
  });
  console.log('(point lights disabled)');
}
if (process.argv.includes('--nodestruction') === false) {}

// periodic explosions to stress destruction systems
await page.evaluate(() => {
  setInterval(() => window.__boom((Math.random() - 0.5) * 70, 2, (Math.random() - 0.5) * 70), 2500);
});

const stats = await page.evaluate(() => new Promise((resolve) => {
  const deltas = [];
  let last = performance.now();
  let n = 0;
  const N = 600; // ~10s at 60fps, more at low fps
  function tick(t) {
    deltas.push(t - last);
    last = t;
    if (++n < N) requestAnimationFrame(tick);
    else {
      deltas.sort((a, b) => a - b);
      const q = (p) => deltas[Math.floor(deltas.length * p)].toFixed(1);
      resolve({
        frames: deltas.length,
        avg: (deltas.reduce((s, d) => s + d, 0) / deltas.length).toFixed(1),
        p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(0.999),
        over50ms: deltas.filter(d => d > 50).length,
        over100ms: deltas.filter(d => d > 100).length,
      });
    }
  }
  requestAnimationFrame(tick);
}));
console.log('frame times (ms):', JSON.stringify(stats, null, 1));

await browser.close();
server.kill();
