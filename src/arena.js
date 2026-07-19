import * as THREE from 'three';
import { G } from './state.js';
import { ARENA } from './config.js';
import { makeStaticBox } from './physics.js';
import { rand, pick, makeCanvas } from './utils.js';

const FH = ARENA.floorY[1]; // floor height (3.3)

// City layout: 3×3 blocks (24m) separated by 8m streets, plus a wide perimeter
// ring road. Block centers at -32 / 0 / +32.
const BLOCKS = [-32, 0, 32];

// Builds the whole arena: static world, destructible buildings, decor, stations.
export function buildArena() {
  const { scene, world, chunks } = G;
  const half = ARENA.size / 2;

  // ---------- lighting & sky ----------
  const hemi = new THREE.HemisphereLight(0x9d8cff, 0x2a2044, 1.15);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0x40335f, 0.55));
  const sun = new THREE.DirectionalLight(0xfff2e0, 1.75);
  sun.position.set(60, 90, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -80; sun.shadow.camera.right = 80;
  sun.shadow.camera.top = 80; sun.shadow.camera.bottom = -80;
  sun.shadow.camera.far = 260;
  sun.shadow.bias = -0.0008;
  scene.add(sun);
  scene.fog = new THREE.Fog(0x1a1030, 100, 360);

  // gradient sky dome
  {
    const [c, ctx] = makeCanvas(4, 256);
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#2a1257');
    grad.addColorStop(0.45, '#4b1a63');
    grad.addColorStop(0.75, '#b3337e');
    grad.addColorStop(1, '#ff7d54');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(420, 24, 16),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
    );
    scene.add(dome);
  }

  // ---------- ground (painted city streets) ----------
  {
    const tex = new THREE.CanvasTexture(paintCityGround());
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA.size + 4, ARENA.size + 4),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    makeStaticBox(world, [half + 2, 0.5, half + 2], [0, -0.5, 0]);
  }

  // ---------- perimeter walls (indestructible) ----------
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1c1540, roughness: 0.7, metalness: 0.3 });
  const stripMat = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: 0xff2e7e, emissiveIntensity: 1.8 });
  const stripMat2 = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: 0x2ee6ff, emissiveIntensity: 1.6 });
  for (const [x, z, w, d] of [
    [0, -half, ARENA.size + 1, 1], [0, half, ARENA.size + 1, 1],
    [-half, 0, 1, ARENA.size + 1], [half, 0, 1, ARENA.size + 1],
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, ARENA.wallHeight, d), wallMat);
    m.position.set(x, ARENA.wallHeight / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    makeStaticBox(world, [w / 2, ARENA.wallHeight / 2, d / 2], [x, ARENA.wallHeight / 2, z]);
    const horizontal = w > d;
    for (const [y, mat] of [[2.2, stripMat], [6.5, stripMat2], [11, stripMat]]) {
      const s = new THREE.Mesh(
        new THREE.BoxGeometry(horizontal ? w : 0.3, 0.35, horizontal ? 0.3 : d), mat);
      s.position.set(x + (horizontal ? 0 : (x > 0 ? -0.6 : 0.6)), y, z + (horizontal ? (z > 0 ? -0.6 : 0.6) : 0));
      scene.add(s);
    }
  }

  // ---------- city skyline silhouettes ----------
  {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0x181030, roughness: 1 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x181030, emissive: 0x7755cc, emissiveIntensity: 0.8 });
    for (let i = 0; i < 46; i++) {
      const ang = (i / 46) * Math.PI * 2 + rand(-0.05, 0.05);
      const dist = rand(150, 260);
      const wdt = rand(14, 34), hgt = rand(25, 110);
      const b = new THREE.Mesh(geo, Math.random() < 0.5 ? mat : winMat);
      b.scale.set(wdt, hgt, wdt);
      b.position.set(Math.cos(ang) * dist, hgt / 2 - 2, Math.sin(ang) * dist);
      scene.add(b);
    }
  }

  // ---------- destructible buildings (city blocks) ----------
  const palette = [
    { wall: 0xc0bcd4, trim: 0xff2e7e },
    { wall: 0xbcc6d2, trim: 0x2ee6ff },
    { wall: 0xd0c2ae, trim: 0xffd34d },
    { wall: 0xb4c2ce, trim: 0x8b5cff },
  ];
  const buildings = [
    { x: -32, z: -32, w: 14, d: 12, floors: 3, pal: 0, name: 'HOTEL' },
    { x: 0, z: -32, w: 16, d: 12, floors: 2, pal: 1, name: 'CINEMA' },
    { x: 32, z: -32, w: 12, d: 12, floors: 3, pal: 2, name: 'APARTMENTS' },
    { x: -32, z: 0, w: 14, d: 12, floors: 3, pal: 3, name: 'OFFICES' },
    { x: 32, z: 0, w: 16, d: 12, floors: 2, pal: 1, name: 'MALL' },
    { x: -32, z: 32, w: 14, d: 12, floors: 2, pal: 2, name: 'GARAGE' },
    { x: 0, z: 32, w: 16, d: 10, floors: 2, pal: 3, name: 'MARKET' },
    { x: 32, z: 32, w: 12, d: 12, floors: 4, pal: 0, name: 'TOWER' },
    { x: -7, z: -5, w: 6, d: 5, floors: 1, pal: 2, name: 'SNACKS' },
  ];
  for (const b of buildings) buildBuilding(b, palette[b.pal]);

  // ---------- street props ----------
  const staticBlockers = [];

  // parked cars (destructible cover — they auto-block nav and free it when destroyed)
  const carDefs = [
    // [x, z, alongZ] — hug the curb edges of the streets
    [16, 34, true], [-16, -34, true], [34, -16, false], [-34, 16, false],
    [48, -20, true], [-48, 20, true], [20, 48, false], [-20, -48, false],
  ];
  const carColors = [0xd94f4f, 0x4f7bd9, 0xd9c44f, 0x55d97b, 0xb44fd9, 0xd97b4f, 0x4fd9c8, 0xd94f9e];
  carDefs.forEach(([x, z, alongZ], i) => buildCar(x, z, alongZ, carColors[i % carColors.length]));

  // dumpsters (destructible crates, dark green)
  const dumpsterSpots = [
    [16, 6], [-16, -6], [8, -16], [-8, 16], [48, 8], [-48, -8], [8, 44], [-8, -44],
    [19, -42], [-19, 42],
  ];
  for (const [x, z] of dumpsterSpots) {
    chunks.addChunk({ pos: [x, 0.7, z], size: [2.2, 1.4, 1.4], type: 'crate', color: 0x2e6b3e, foundation: true });
  }

  // concrete planters in the plaza (indestructible)
  const planterMat = new THREE.MeshStandardMaterial({ color: 0x9a9aa8, roughness: 0.9 });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x3e7a44, roughness: 0.95 });
  for (const [x, z] of [[8, 8], [-8, 8], [8, -8], [-8, -8]]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 1.6), planterMat);
    p.position.set(x, 0.4, z);
    p.castShadow = p.receiveShadow = true;
    scene.add(p);
    const bush = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.7, 1.3), bushMat);
    bush.position.set(x, 1.1, z);
    bush.castShadow = true;
    scene.add(bush);
    makeStaticBox(world, [0.8, 0.75, 0.8], [x, 0.75, z]);
    staticBlockers.push({ min: [x - 0.8, 0, z - 0.8], max: [x + 0.8, 1.5, z + 0.8] });
  }

  // concrete barriers along the ring road (indestructible)
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0x8d8d99, roughness: 0.9 });
  for (const [x, z, rot] of [
    [48, -8, false], [-48, 8, false], [8, 48, true], [-8, -48, true],
    [40, 40, true], [-40, -40, true], [40, -40, false], [-40, 40, false],
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(rot ? 4 : 1.1, 1.1, rot ? 1.1 : 4), barrierMat);
    m.position.set(x, 0.55, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    makeStaticBox(world, [rot ? 2 : 0.55, 0.55, rot ? 0.55 : 2], [x, 0.55, z]);
    staticBlockers.push({ min: [x - (rot ? 2 : 0.55), 0, z - (rot ? 0.55 : 2)], max: [x + (rot ? 2 : 0.55), 1.1, z + (rot ? 0.55 : 2)] });
  }

  // explosive barrels near stations & in alleys
  for (const [x, z] of [[3, -13], [-3, 13], [14, -28], [-14, 28], [28, 14], [-28, -14], [44, 30], [-44, -30]]) {
    chunks.addChunk({ pos: [x, 0.55, z], size: [0.9, 1.1, 0.9], type: 'barrel', color: 0xd92b2b, foundation: true });
  }

  // ---------- streetlights (real point lights — it was too dark!) ----------
  {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2a35, roughness: 0.5, metalness: 0.7 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff0c8, emissiveIntensity: 3.2 });
    const spots = [
      [19.5, 34], [-19.5, -34], [19.5, -34], [-19.5, 34],
      [34, 19.5], [-34, -19.5], [34, -19.5], [-34, 19.5],
    ];
    spots.forEach(([x, z], i) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 6, 8), poleMat);
      pole.position.set(x, 3, z);
      pole.castShadow = true;
      scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.3), headMat);
      head.position.set(x, 6, z);
      scene.add(head);
      makeStaticBox(world, [0.12, 3, 0.12], [x, 3, z]);
      // every pole glows visually, but only half get real lights (forward rendering
      // evaluates every light per fragment — keep the count low)
      if (i % 2 === 0) {
        const light = new THREE.PointLight(0xffd9a0, 42, 26, 1.9);
        light.position.set(x, 5.6, z);
        scene.add(light);
      }
    });
    // plaza glow
    const plaza = new THREE.PointLight(0x8adfff, 36, 30, 1.9);
    plaza.position.set(0, 7, 0);
    scene.add(plaza);
  }

  // ---------- cashout stations (in the north/south streets) ----------
  const stations = [];
  const stationDefs = [
    { key: 'A', x: 0, z: -16 },
    { key: 'B', x: 0, z: 16 },
  ];
  for (const def of stationDefs) {
    const group = new THREE.Group();
    group.position.set(def.x, 0, def.z);
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.6, 0.22, 28),
      new THREE.MeshStandardMaterial({ color: 0x241a44, roughness: 0.5, metalness: 0.4 })
    );
    pad.position.y = 0.11;
    pad.receiveShadow = true;
    group.add(pad);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.1, 0.09, 8, 40),
      new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffd34d, emissiveIntensity: 2.2 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.24;
    group.add(ring);
    const console_ = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 1.35, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x2c2450, roughness: 0.4, metalness: 0.6, emissive: 0x2211aa, emissiveIntensity: 0.35 })
    );
    console_.position.set(0, 0.9, 0);
    console_.castShadow = true;
    group.add(console_);
    makeStaticBox(world, [0.55, 0.75, 0.35], [def.x, 0.75, def.z]);
    staticBlockers.push({ min: [def.x - 0.55, 0, def.z - 0.35], max: [def.x + 0.55, 1.5, def.z + 0.35] });
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.9, 26, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    );
    beam.position.y = 13;
    group.add(beam);
    const glow = new THREE.PointLight(0xffd34d, 22, 18, 1.8);
    glow.position.y = 4;
    group.add(glow);
    scene.add(group);
    stations.push({ ...def, pos: new THREE.Vector3(def.x, 1.2, def.z), group, ring, beam, owner: null, progress: 0, active: false });
  }

  // ---------- vault spawn points ----------
  const vaultSpawns = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-16, 0, -40),
    new THREE.Vector3(16, 0, 40),
  ];

  // ---------- jump pads (vy sized to actually reach the roof: apex = vy²/2g) ----------
  const jumpPads = [];
  const padDefs = [
    { x: -32, z: -24.5, vy: 22.5 }, // HOTEL (3 floors, roof ~10.2m)
    { x: 32, z: -24.5, vy: 22.5 },  // APARTMENTS (3 floors)
    { x: -23.5, z: 0, vy: 22.5 },   // OFFICES (3 floors)
    { x: 22.5, z: 0, vy: 18.5 },    // MALL (2 floors, roof ~6.9m)
    { x: -32, z: 24.5, vy: 18.5 },  // GARAGE (2 floors)
    { x: 32, z: 24.5, vy: 25.5 },   // TOWER (4 floors, roof ~13.5m)
  ];
  const padGeo = new THREE.CylinderGeometry(1.3, 1.45, 0.3, 20);
  for (const def of padDefs) {
    const m = new THREE.Mesh(padGeo, new THREE.MeshStandardMaterial({
      color: 0x181030, emissive: 0x2ee6ff, emissiveIntensity: 1.5, roughness: 0.4,
    }));
    m.position.set(def.x, 0.15, def.z);
    scene.add(m);
    jumpPads.push({ pos: new THREE.Vector3(def.x, 0.3, def.z), vy: def.vy, mesh: m, pulse: rand(0, 6) });
  }

  // ---------- billboards ----------
  const billboards = [];
  const bbTexts = ['GRAND SHOWDOWN', 'DESTRUCTION GUARANTEED', 'CASHOUT OR CRY', 'SPONSORED BY OSPUZE', 'WHO WANTS TO BE RICH?'];
  for (let i = 0; i < 4; i++) {
    const [c, ctx] = makeCanvas(512, 128);
    ctx.fillStyle = '#0d0819'; ctx.fillRect(0, 0, 512, 128);
    ctx.font = 'italic 900 64px Arial';
    ctx.fillStyle = i % 2 ? '#2ee6ff' : '#ff2e7e';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(bbTexts[i % bbTexts.length], 256, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const bb = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 6.5),
      new THREE.MeshBasicMaterial({ map: tex, fog: false })
    );
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const dist = half - 1.2;
    bb.position.set(Math.cos(ang) * dist, 10.5, Math.sin(ang) * dist);
    bb.lookAt(0, 6, 0);
    scene.add(bb);
    billboards.push(bb);
  }

  // ---------- team spawns (perimeter ring corners) ----------
  const spawns = {
    0: [new THREE.Vector3(-50, 1.2, -50), new THREE.Vector3(-53, 1.2, -48), new THREE.Vector3(-48, 1.2, -53)],
    1: [new THREE.Vector3(50, 1.2, -50), new THREE.Vector3(53, 1.2, -48), new THREE.Vector3(48, 1.2, -53)],
    2: [new THREE.Vector3(-50, 1.2, 50), new THREE.Vector3(-53, 1.2, 48), new THREE.Vector3(-48, 1.2, 53)],
    3: [new THREE.Vector3(50, 1.2, 50), new THREE.Vector3(53, 1.2, 48), new THREE.Vector3(48, 1.2, 53)],
  };

  return {
    stations, vaultSpawns, jumpPads, spawns, staticBlockers,
    update(dt) {
      for (const s of stations) {
        s.ring.rotation.z += dt * 0.8;
        const target = s.active ? 0.34 : 0.14;
        s.beam.material.opacity += (target - s.beam.material.opacity) * dt * 4;
        if (s.owner != null) {
          const col = G.teams[s.owner].colObj;
          s.beam.material.color.lerp(col, dt * 5);
          s.ring.material.emissive.lerp(col, dt * 5);
        }
      }
      for (const p of jumpPads) {
        p.pulse += dt * 3;
        p.mesh.material.emissiveIntensity = 1.3 + Math.sin(p.pulse) * 0.5;
      }
    },
  };
}

// Painted city ground: roads, sidewalks, crosswalks, plaza.
function paintCityGround() {
  const S = 1024;
  const world = ARENA.size + 4;           // plane size in meters
  const px = S / world;                    // pixels per meter
  const [c, ctx] = makeCanvas(S, S);
  const toPx = (m) => (m + world / 2) * px; // world meter -> canvas px

  // base asphalt
  ctx.fillStyle = '#33333f';
  ctx.fillRect(0, 0, S, S);
  // noise scuffs
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = `rgba(${rand(10, 50) | 0},${rand(10, 45) | 0},${rand(25, 70) | 0},0.22)`;
    ctx.fillRect(rand(0, S), rand(0, S), rand(2, 10), rand(2, 10));
  }

  // sidewalk blocks (lighter, with curb edge)
  const spans = [[-44, -20], [-12, 12], [20, 44]];
  for (const [x0, x1] of spans) {
    for (const [z0, z1] of spans) {
      ctx.fillStyle = '#4c4c5e';
      ctx.fillRect(toPx(x0), toPx(z0), (x1 - x0) * px, (z1 - z0) * px);
      ctx.strokeStyle = '#63637a';
      ctx.lineWidth = 4;
      ctx.strokeRect(toPx(x0) + 2, toPx(z0) + 2, (x1 - x0) * px - 4, (z1 - z0) * px - 4);
      // sidewalk tile lines
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      for (let gx = x0 + 4; gx < x1; gx += 4) {
        ctx.beginPath(); ctx.moveTo(toPx(gx), toPx(z0)); ctx.lineTo(toPx(gx), toPx(z1)); ctx.stroke();
      }
      for (let gz = z0 + 4; gz < z1; gz += 4) {
        ctx.beginPath(); ctx.moveTo(toPx(x0), toPx(gz)); ctx.lineTo(toPx(x1), toPx(gz)); ctx.stroke();
      }
    }
  }

  // center plaza pattern
  ctx.fillStyle = '#555068';
  ctx.beginPath();
  ctx.arc(toPx(0), toPx(0), 10 * px, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffd34d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(toPx(0), toPx(0), 6 * px, 0, Math.PI * 2);
  ctx.stroke();

  // crosswalk stripes where streets meet the plaza & mid blocks
  const stripe = (x, z, horizontal) => {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (let i = -3; i <= 3; i++) {
      if (horizontal) ctx.fillRect(toPx(x + i * 1.1 - 0.35), toPx(z - 3), 0.7 * px, 6 * px);
      else ctx.fillRect(toPx(x - 3), toPx(z + i * 1.1 - 0.35), 6 * px, 0.7 * px);
    }
  };
  stripe(0, -16, true); stripe(0, 16, true);
  stripe(-16, 0, false); stripe(16, 0, false);
  stripe(-16, -40, true); stripe(16, 40, true);

  // lane dashes along ring road
  ctx.fillStyle = 'rgba(255,211,77,0.5)';
  for (let m = -54; m < 54; m += 4) {
    ctx.fillRect(toPx(m), toPx(-51), 2 * px, 0.3 * px);
    ctx.fillRect(toPx(m), toPx(51), 2 * px, 0.3 * px);
    ctx.fillRect(toPx(-51), toPx(m), 0.3 * px, 2 * px);
    ctx.fillRect(toPx(51), toPx(m), 0.3 * px, 2 * px);
  }
  return c;
}

// A parked car: two destructible chunks (body + cabin). Axis-aligned only.
function buildCar(x, z, alongZ, color) {
  const { chunks } = G;
  const L = 4.2, W = 1.9;
  const bodySize = alongZ ? [W, 1.0, L] : [L, 1.0, W];
  const cabinSize = alongZ ? [W * 0.85, 0.6, L * 0.45] : [L * 0.45, 0.6, W * 0.85];
  chunks.addChunk({ pos: [x, 0.5, z], size: bodySize, type: 'car', hp: 280, color, foundation: true });
  chunks.addChunk({ pos: [x, 1.3, z], size: cabinSize, type: 'car', hp: 200, color: new THREE.Color(color).multiplyScalar(0.7).getHex() });
}

// One destructible building made of chunks: perimeter wall panels per floor,
// slab floors + roof, door/window openings, accent trim.
function buildBuilding({ x, z, w, d, floors, pal, name }, palette) {
  const { chunks } = G;
  const t = 0.35;
  const panelW = 2;
  const baseX = x - w / 2, baseZ = z - d / 2;
  const wallColor = palette.wall;
  const trimColor = palette.trim;

  const vary = (col, amt = 0.06) => {
    const c = new THREE.Color(col);
    c.offsetHSL(0, 0, rand(-amt, amt));
    return c.getHex();
  };

  for (let f = 0; f < floors; f++) {
    const y0 = f * FH, yc = y0 + FH / 2;
    const foundation = f === 0;
    const nx = Math.round(w / panelW);
    const nz = Math.round(d / panelW);
    for (let i = 0; i < nx; i++) {
      const px = baseX + panelW / 2 + i * panelW;
      for (const pz of [baseZ + t / 2, baseZ + d - t / 2]) {
        const isDoor = f === 0 && pz === baseZ + d - t / 2 && (i === Math.floor(nx / 2) || (nx > 6 && i === 1));
        const isWindow = f > 0 && i % 3 === 1;
        if (isDoor) {
          chunks.addChunk({ pos: [px, y0 + FH - 0.45, pz], size: [panelW, 0.9, t], type: 'wall', color: vary(trimColor, 0.02), foundation });
          continue;
        }
        if (isWindow) {
          chunks.addChunk({ pos: [px, y0 + 0.55, pz], size: [panelW, 1.1, t], type: 'wall', color: vary(wallColor), foundation });
          chunks.addChunk({ pos: [px, y0 + FH - 0.5, pz], size: [panelW, 1.0, t], type: 'wall', color: vary(wallColor) });
          continue;
        }
        chunks.addChunk({ pos: [px, yc, pz], size: [panelW, FH, t], type: 'wall', color: vary(i === 0 || i === nx - 1 ? trimColor : wallColor), foundation });
      }
    }
    for (let i = 0; i < nz; i++) {
      const pz = baseZ + panelW / 2 + i * panelW;
      for (const px of [baseX + t / 2, baseX + w - t / 2]) {
        const isWindow = f > 0 && i % 3 === 0;
        if (isWindow) {
          chunks.addChunk({ pos: [px, y0 + 0.55, pz], size: [t, 1.1, panelW], type: 'wall', color: vary(wallColor), foundation });
          chunks.addChunk({ pos: [px, y0 + FH - 0.5, pz], size: [t, 1.0, panelW], type: 'wall', color: vary(wallColor) });
          continue;
        }
        chunks.addChunk({ pos: [px, yc, pz], size: [t, FH, panelW], type: 'wall', color: vary(wallColor), foundation });
      }
    }
    // slab above this floor (floor of next storey / roof)
    const slabY = y0 + FH + 0.15;
    const sx = Math.round(w / 2), sz = Math.round(d / 2);
    for (let i = 0; i < sx; i++) {
      for (let j = 0; j < sz; j++) {
        chunks.addChunk({
          pos: [baseX + 1 + i * 2, slabY, baseZ + 1 + j * 2],
          size: [2, 0.3, 2], type: 'floor',
          color: vary(new THREE.Color(wallColor).multiplyScalar(0.82).getHex(), 0.04),
        });
      }
    }
  }

  // building sign (static, indestructible, sits on roof edge)
  const { scene } = G;
  const [c, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = '#0d0819'; ctx.fillRect(0, 0, 256, 64);
  ctx.font = 'italic 900 40px Arial';
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(8, 2, 0.4),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  sign.position.set(x, floors * FH + 1.3, baseZ - 0.2);
  scene.add(sign);
}
