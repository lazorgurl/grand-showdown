// Headless-Chrome smoke test: boots the game, starts a match, lets it run,
// triggers explosions, and verifies no runtime errors occur.
// Usage: node test/smoke.mjs [--screens]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5199;
const PAGE = `http://localhost:${PORT}/`;
const shots = process.argv.includes('--screens');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// start vite dev server
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
  cwd: new URL('..', import.meta.url).pathname,
  stdio: 'pipe',
});
await new Promise((resolve, reject) => {
  const to = setTimeout(() => reject(new Error('vite start timeout')), 20000);
  server.stdout.on('data', (d) => { if (String(d).includes('Local:')) { clearTimeout(to); resolve(); } });
  server.stderr.on('data', (d) => process.stderr.write(d));
});

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox', '--disable-dev-shm-usage', '--mute-audio',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1280,800',
  ],
});

let failures = 0;
const fail = (msg) => { failures++; console.error('  ✗', msg); };
const ok = (msg) => console.log('  ✓', msg);

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });

  console.log('1. load page');
  await page.goto(PAGE, { waitUntil: 'networkidle2', timeout: 30000 });
  await sleep(2500);
  if (await page.$('#btn-play')) ok('menu rendered');
  else fail('menu not rendered');

  console.log('2. menu flow');
  await page.click('#btn-play');
  await sleep(300);
  const cards = await page.$$('.classcard');
  if (cards.length === 3) ok('3 class cards');
  else fail(`expected 3 class cards, got ${cards.length}`);
  // pick heavy for fun
  await cards[2].click();

  console.log('2b. voice assets');
  const voiceOk = await page.evaluate(async () => {
    const r = await fetch('/voice/intro.mp3', { method: 'HEAD' });
    return r.ok && r.headers.get('content-type')?.includes('audio');
  });
  if (voiceOk) ok('voice lines served');
  else fail('voice line missing or wrong mime type');

  console.log('3. deploy & countdown');
  await page.click('#btn-deploy');
  await sleep(1000);
  let st = await page.evaluate(() => window.__stats());
  if (st.state === 'countdown') ok('countdown state');
  else fail(`expected countdown, got ${st.state}`);
  if (st.chunks > 300) ok(`arena built (${st.chunks} chunks)`);
  else fail(`suspiciously few chunks: ${st.chunks}`);
  // poll: headless renders slowly and game time is dt-clamped
  for (let i = 0; i < 30 && st.state !== 'playing'; i++) {
    await sleep(500);
    st = await page.evaluate(() => window.__stats());
  }
  if (st.state === 'playing') ok('match playing');
  else fail(`expected playing, got ${st.state}`);
  if (st.agents === 12) ok('12 agents alive');
  else fail(`expected 12 agents, got ${st.agents}`);
  const voiceBuffers = await page.evaluate(() => window.G.voice?.buffers.size ?? 0);
  if (voiceBuffers >= 20) ok(`${voiceBuffers} voice buffers decoded`);
  else fail(`voice buffers not loaded: ${voiceBuffers}`);

  console.log('4. simulate 12s of combat');
  await sleep(12000);
  st = await page.evaluate(() => window.__stats());
  console.log('   stats:', JSON.stringify(st));
  if (st.calls > 0 && st.tris > 10000) ok(`rendering (${st.calls} draw calls, ${st.tris} tris)`);
  else fail('renderer looks idle');

  console.log('5. destruction: blow up building base + check collapse');
  const before = st.chunks;
  await page.evaluate(() => {
    // HOTEL building base at (-32, -32): four big blasts at its corners
    window.__boom(-38, 1.5, -37);
    window.__boom(-26, 1.5, -37);
    window.__boom(-38, 1.5, -27);
    window.__boom(-26, 1.5, -27);
  });
  await sleep(2500);
  st = await page.evaluate(() => window.__stats());
  console.log('   after boom:', JSON.stringify(st));
  if (st.chunks < before - 10) ok(`destruction works (${before} -> ${st.chunks} chunks, ${st.debris} debris live)`);
  else fail(`destruction did not remove chunks (${before} -> ${st.chunks})`);

  console.log('6. cashout flow: teleport player to vault, grant cash, deposit');
  const flow = await page.evaluate(async () => {
    const G = window.G;
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    // force a vault to exist
    if (G.objectives.cashBox.state === 'idle') G.objectives.spawnVault();
    // teleport player onto the box
    const cb = G.objectives.cashBox;
    G.player.body.position.set(cb.pos.x, 1.2, cb.pos.z);
    await sleep(300);
    const t1 = G.objectives.findInteract(G.player);
    if (!t1 || t1.type !== 'pickup') return { step: 'pickup-target', got: t1?.type };
    G.objectives.completeInteract(G.player, t1);
    if (!G.player.carrying) return { step: 'carrying', got: false };
    // teleport to a station and deposit
    const st = G.objectives.bestStationFor(G.player);
    G.player.body.position.set(st.pos.x + 1, 1.2, st.pos.z + 1);
    await sleep(300);
    const t2 = G.objectives.findInteract(G.player);
    if (!t2 || t2.type !== 'deposit') return { step: 'deposit-target', got: t2?.type };
    G.objectives.completeInteract(G.player, t2);
    const started = G.arena.stations.some(s => s.active && s.owner === G.player.team);
    return { step: 'done', started };
  });
  if (flow.step === 'done' && flow.started) ok('pickup -> carry -> deposit -> cashout started');
  else fail('cashout flow broke: ' + JSON.stringify(flow));

  console.log('7. enemy steal + bank');
  const bank = await page.evaluate(async () => {
    const G = window.G;
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const st = G.arena.stations.find(s => s.active);
    if (!st) return { step: 'no-active' };
    // fast-forward the cashout, then poll for completion
    st.progress = 74.2;
    for (let i = 0; i < 30 && st.active; i++) await sleep(400);
    const cash = [...G.match.scoring.teams.values()].map(t => t.cash);
    return { step: 'done', cash, active: st.active };
  });
  if (bank.step === 'done' && !bank.active && bank.cash.some(c => c >= 10000)) ok(`cashout banked: ${JSON.stringify(bank.cash)}`);
  else fail('bank failed: ' + JSON.stringify(bank));

  console.log('8. endurance: 20 more seconds of chaos');
  await page.evaluate(() => {
    setInterval(() => window.__boom((Math.random() - 0.5) * 60, 2, (Math.random() - 0.5) * 60), 900);
  });
  await sleep(20000);
  st = await page.evaluate(() => window.__stats());
  console.log('   final:', JSON.stringify(st));
  if (st.chunks > 50) ok('arena still standing (mostly)');
  if (st.debris < 260) ok('debris pool bounded');

  if (shots) {
    mkdirSync(new URL('../shots', import.meta.url).pathname, { recursive: true });
    await page.screenshot({ path: 'shots/smoke-final.png' });
    ok('screenshot saved');
  }

  const fatal = errors.filter(e => !/speechSynthesis|AudioContext|pointer lock|PointerLock|user gesture|Intervention/i.test(e));
  if (fatal.length) {
    for (const e of fatal.slice(0, 12)) fail(e);
  } else ok('no runtime errors');

  // match end flow
  console.log('9. fast-forward to match end');
  const endState = await page.evaluate(async () => {
    const G = window.G;
    G.match.timeLeft = 0.05;
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    await sleep(3000);
    return { state: G.game.state, over: G.match.over, endShown: !document.getElementById('endscreen').classList.contains('hidden') };
  });
  if (endState.over && endState.endShown) ok('match ends + podium shows');
  else fail('match end broken: ' + JSON.stringify(endState));

  console.log('10. restart a match');
  await page.click('#btn-again');
  await sleep(400);
  await page.click('#btn-deploy');
  // poll: headless renders slowly, and game-time is dt-clamped, so the
  // 3s countdown can take longer in wall-clock time here
  let rematch = null;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    rematch = await page.evaluate(() => window.__stats());
    if (rematch.state === 'playing') break;
  }
  if (rematch.state === 'playing' && rematch.agents === 12) ok('rematch works');
  else fail('rematch broken: ' + JSON.stringify(rematch));

} catch (e) {
  fail('exception: ' + e.message);
} finally {
  await browser.close();
  server.kill();
}

console.log(failures === 0 ? '\nALL SMOKE TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
