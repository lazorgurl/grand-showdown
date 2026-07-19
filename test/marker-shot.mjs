// One-off: verify enemy chevron + nameplate by staging an enemy in front of the player.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5195;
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
await page.setViewport({ width: 1440, height: 810 });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle2' });
await sleep(1500);
await page.click('#btn-play');
await sleep(200);
await page.click('#btn-deploy');
for (let i = 0; i < 30; i++) { await sleep(500); if ((await page.evaluate(() => window.G.game.state)) === 'playing') break; }

await page.evaluate(() => {
  const G = window.G;
  // place player mid-plaza facing north
  G.player.body.position.set(0, 1.2, 4);
  G.player.body.velocity.set(0, 0, 0);
  G.player.yaw = 0; G.player.pitch = 0.02;
  // an enemy directly ahead, a teammate off to the left
  const enemy = G.agents.find(a => a.team !== 0 && a !== G.player && a.alive);
  const mate = G.agents.find(a => a.team === 0 && a !== G.player && a.alive);
  enemy.body.position.set(0, 1.2, -6);
  enemy.body.velocity.set(0, 0, 0);
  enemy.yaw = Math.PI;
  enemy.update = (dt) => enemy.syncAvatar(dt); // hold position for the photo
  if (mate) {
    mate.body.position.set(-4, 1.2, -4);
    mate.body.velocity.set(0, 0, 0);
    mate.update = (dt) => mate.syncAvatar(dt);
  }
});
await sleep(900);
await page.screenshot({ path: 'shots/8-enemy.png' });
console.log('saved shots/8-enemy.png');
await browser.close();
server.kill();
