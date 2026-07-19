// Where does frame time go? Instruments physics step vs renderer in-page.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5196;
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
await sleep(1500);
await page.click('#btn-play');
await sleep(200);
await page.click('#btn-deploy');
for (let i = 0; i < 30; i++) { await sleep(500); if ((await page.evaluate(() => window.G.game.state)) === 'playing') break; }

await page.evaluate(() => {
  setInterval(() => window.__boom((Math.random() - 0.5) * 70, 2, (Math.random() - 0.5) * 70), 2500);
  window.__prof = { phys: [], render: [], game: [], chunks: [] };
  const P = window.__prof;
  const w = G.world, r = G.renderer, gm = G.game, ch = G.chunks;
  const wrap = (obj, name, arr) => {
    const fn = obj[name].bind(obj);
    obj[name] = (...a) => {
      const t0 = performance.now();
      const out = fn(...a);
      arr.push(performance.now() - t0);
      return out;
    };
  };
  wrap(w, 'step', P.phys);
  wrap(r, 'render', P.render);
  wrap(gm, 'update', P.game);
  wrap(ch, 'update', P.chunks);
});

await sleep(10000);

const stats = await page.evaluate(() => {
  const P = window.__prof;
  const s = (arr) => {
    if (!arr.length) return null;
    const a = [...arr].sort((x, y) => x - y);
    const q = (p) => a[Math.floor(a.length * p)].toFixed(1);
    return { n: a.length, avg: (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2), p95: q(0.95), max: q(0.999) };
  };
  return { phys: s(P.phys), render: s(P.render), game: s(P.game), chunksUpdate: s(P.chunks) };
});
console.log(JSON.stringify(stats, null, 1));

await browser.close();
server.kill();
