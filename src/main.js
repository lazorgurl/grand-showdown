import * as THREE from 'three';
import { G } from './state.js';
import { TEAMS, BARREL_BOOM } from './config.js';
import { createWorld } from './physics.js';
import { ChunkSystem } from './destruction.js';
import { buildArena } from './arena.js';
import { NavGrid } from './navgrid.js';
import { FX } from './fx.js';
import { AudioSys } from './audio.js';
import { HUD, Announcer } from './hud.js';
import { Menus } from './menus.js';
import { Game } from './game.js';
import { VoiceLines } from './voice.js';
import { explode } from './weapons.js';

// ---------------- renderer ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
document.getElementById('app').appendChild(renderer.domElement);

G.renderer = renderer;
G.canvas = renderer.domElement;
G.scene = new THREE.Scene();
G.camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.08, 900);
G.camera.position.set(40, 30, 40);
G.scene.add(G.camera);
G.teams = TEAMS;
for (const t of TEAMS) t.colObj = new THREE.Color(t.color); // cached, avoids per-frame allocs

// ---------------- systems ----------------
G.world = createWorld();
G.chunks = new ChunkSystem(G.scene, G.world);
G.arena = buildArena();
G.nav = new NavGrid();
G.nav.extraBlockers = G.arena.staticBlockers;
G.nav.rebuild();
G.fx = new FX(G.scene);
G.audio = new AudioSys();
G.hud = new HUD();
G.announcer = new Announcer();
G.menus = new Menus();
G.game = new Game();
G.voice = new VoiceLines();

// wiring
G.chunks.onBarrelBoom = (pos) => explode(pos, { ...BARREL_BOOM });
G.chunks.onChunkChanged = (c) => G.nav.onChunkRemoved(c);

window.addEventListener('resize', () => {
  G.camera.aspect = window.innerWidth / window.innerHeight;
  G.camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------- pointer lock ----------------
function tryLock() {
  try {
    const p = G.canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch { /* user gesture cooldown — they'll click again */ }
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === G.canvas;
  if (!locked && (G.game.state === 'playing' || G.game.state === 'countdown') && !G.match?.over && !G.paused) {
    G.game.pause();
  }
});
G.canvas.addEventListener('click', () => {
  if ((G.game.state === 'playing' || G.game.state === 'countdown') && document.pointerLockElement !== G.canvas && !G.paused) {
    tryLock();
  }
});

// expose for tests / debugging
window.G = G;
window.__boom = (x, y, z) => explode(new THREE.Vector3(x, y, z), {});
window.__stats = () => ({
  state: G.game.state,
  agents: G.agents.filter(a => a.alive).length,
  chunks: G.chunks.aliveCount,
  debris: G.chunks.debris.length,
  calls: G.renderer.info.render.calls,
  tris: G.renderer.info.render.triangles,
});

// ---------------- main loop ----------------
const clock = new THREE.Clock();
let orbitAngle = 0;

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (!G.paused) {
    G.time += dt;

    // menu / endscreen: slow cinematic orbit
    if (G.game.state === 'menu' || G.game.state === 'ended') {
      orbitAngle += dt * 0.06;
      const r = 52;
      G.camera.position.set(Math.cos(orbitAngle) * r, 26 + Math.sin(orbitAngle * 0.7) * 6, Math.sin(orbitAngle) * r);
      G.camera.lookAt(0, 4, 0);
      G.camera.fov = 60;
      G.camera.updateProjectionMatrix();
    }

    G.game.update(dt);
    G.world.step(1 / 60, dt, 3);
    G.fx.update(dt);
    G.arena.update(dt);

    // audio listener follows camera
    G.audio.listener.x = G.camera.position.x;
    G.audio.listener.y = G.camera.position.y;
    G.audio.listener.z = G.camera.position.z;
  }

  renderer.render(G.scene, G.camera);
}
frame();
