// Screenshot capture: menu, class select, gameplay, destruction.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5198;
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
await page.setViewport({ width: 1440, height: 810, deviceScaleFactor: 1 });
page.on('pageerror', e => console.error('pageerror:', e.message));

mkdirSync(new URL('../shots', import.meta.url).pathname, { recursive: true });

await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle2' });
await sleep(4000);
await page.screenshot({ path: 'shots/1-menu.png' });

await page.click('#btn-play');
await sleep(600);
await page.screenshot({ path: 'shots/2-class.png' });

await page.click('#btn-deploy');
await sleep(1500);
await page.screenshot({ path: 'shots/3-countdown.png' });

// wait for playing, then look toward plaza and move forward a bit
for (let i = 0; i < 30; i++) { await sleep(500); if ((await page.evaluate(() => window.G.game.state)) === 'playing') break; }
await page.evaluate(() => {
  const G = window.G;
  G.player.yaw = Math.atan2(-(0 - G.player.body.position.x), -(0 - G.player.body.position.z));
  G.player.pitch = 0.02;
});
await page.keyboard.down('KeyW');
await sleep(1800);
await page.keyboard.up('KeyW');
await sleep(400);
await page.screenshot({ path: 'shots/4-gameplay.png' });

// destruction showcase: blow up whatever we're looking at
await page.evaluate(() => {
  const G = window.G;
  const p = G.player.eyePos, f = G.player.forwardDir();
  window.__boom(p.x + f.x * 12, 1.5, p.z + f.z * 12);
  window.__boom(p.x + f.x * 18, 4.5, p.z + f.z * 18);
});
await sleep(700);
await page.screenshot({ path: 'shots/5-destruction.png' });
await sleep(2600);
await page.screenshot({ path: 'shots/6-aftermath.png' });

// street canyon view: stand in the north street looking down it
await page.evaluate(() => {
  const G = window.G;
  G.player.body.position.set(-14, 1.2, -16);
  G.player.body.velocity.set(0, 0, 0);
  G.player.yaw = Math.atan2(-(30 - -14), 0) + Math.PI; // look +x down the street
  G.player.yaw = -Math.PI / 2; // face +x
  G.player.pitch = 0.03;
});
await sleep(800);
await page.screenshot({ path: 'shots/7-rooftop.png' });

console.log('shots saved');
await browser.close();
server.kill();
