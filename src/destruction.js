import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { G } from './state.js';
import { CHUNK } from './config.js';
import { findDetached } from './core/connectivity.js';
import { GROUP } from './physics.js';
import { rand } from './utils.js';

const MAX_CHUNKS = 4096;
const MAX_DEBRIS = 256;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

// ChunkSystem owns every destructible piece of the arena:
// rendering (one InstancedMesh), static physics bodies, HP, debris, and
// structural-integrity collapse (unsupported chunks physically fall).
export class ChunkSystem {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.chunks = [];
    this.freeInstance = 0;
    this.integrityTimer = -1;   // debounce for collapse checks
    this.onBarrelBoom = null;   // wired by game
    this.onChunkChanged = null; // wired to nav grid

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_CHUNKS);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);

    const dGeo = new THREE.BoxGeometry(1, 1, 1);
    const dMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05 });
    this.debrisMesh = new THREE.InstancedMesh(dGeo, dMat, MAX_DEBRIS);
    this.debrisMesh.count = 0;
    this.debrisMesh.castShadow = true;
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.debrisMesh);
    this.debris = []; // live: { body, idx, born, size, color }
    this.debrisFree = [];
  }

  addChunk({ pos, size, type = 'wall', hp, color = 0x9aa0b4, foundation = false, quat = null }) {
    if (this.freeInstance >= MAX_CHUNKS) return -1;
    const id = this.chunks.length;
    const idx = this.freeInstance++;
    hp = hp ?? (type === 'wall' ? CHUNK.wallHp : type === 'floor' ? CHUNK.floorHp : type === 'barrel' ? CHUNK.barrelHp : CHUNK.crateHp);

    const body = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: this.world.matStatic,
      shape: new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)),
      position: new CANNON.Vec3(pos[0], pos[1], pos[2]),
      collisionFilterGroup: GROUP.STATIC,
      // no STATIC in mask: static-vs-static pairs are useless and there are
      // thousands of touching chunk neighbors — this cuts broadphase massively
      collisionFilterMask: GROUP.AGENT | GROUP.DEBRIS | GROUP.GRENADE,
    });
    if (quat) body.quaternion.set(quat[0], quat[1], quat[2], quat[3]);
    body.chunkId = id;
    this.world.addBody(body);

    _p.set(pos[0], pos[1], pos[2]);
    _q.set(0, 0, 0, 1);
    if (quat) _q.set(quat[0], quat[1], quat[2], quat[3]);
    _s.set(size[0], size[1], size[2]);
    _m.compose(_p, _q, _s);
    this.mesh.setMatrixAt(idx, _m);
    _c.set(color);
    this.mesh.setColorAt(idx, _c);
    this.mesh.count = this.freeInstance;

    // AABB (axis-aligned chunks only — ramps are NOT chunks)
    const chunk = {
      id, idx, alive: true, type, hp, maxHp: hp,
      baseColor: new THREE.Color(color),
      isFoundation: foundation,
      min: [pos[0] - size[0] / 2, pos[1] - size[1] / 2, pos[2] - size[2] / 2],
      max: [pos[0] + size[0] / 2, pos[1] + size[1] / 2, pos[2] + size[2] / 2],
      center: [pos[0], pos[1], pos[2]],
      size: [size[0], size[1], size[2]],
      body,
    };
    this.chunks.push(chunk);
    return id;
  }

  // ---- damage ----
  damageChunk(id, amount, hitPoint = null, cause = 'bullet') {
    const c = this.chunks[id];
    if (!c || !c.alive) return false;
    c.hp -= amount;
    // visual wear
    const f = Math.max(0, c.hp / c.maxHp);
    _c.copy(c.baseColor).multiplyScalar(0.45 + 0.55 * f);
    this.mesh.setColorAt(c.idx, _c);
    this.mesh.instanceColor.needsUpdate = true;
    if (c.hp <= 0) {
      this.destroyChunk(id, cause, hitPoint);
      return true;
    }
    return false;
  }

  // Sphere AoE chunk damage (explosions)
  damageAt(center, radius, amount, cause = 'explosion') {
    const r2 = radius * radius;
    const destroyed = [];
    for (const c of this.chunks) {
      if (!c.alive) continue;
      // distance from sphere to AABB
      const dx = Math.max(c.min[0] - center.x, 0, center.x - c.max[0]);
      const dy = Math.max(c.min[1] - center.y, 0, center.y - c.max[1]);
      const dz = Math.max(c.min[2] - center.z, 0, center.z - c.max[2]);
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      const d = Math.sqrt(d2);
      const fall = Math.max(0.3, 1 - d / radius);
      if (this.damageChunk(c.id, amount * fall, null, cause)) destroyed.push(c.id);
    }
    return destroyed;
  }

  destroyChunk(id, cause = 'bullet', hitPoint = null) {
    const c = this.chunks[id];
    if (!c || !c.alive) return;
    c.alive = false;
    // hide instance
    _p.set(0, -1000, 0); _s.set(0.001, 0.001, 0.001); _q.identity();
    _m.compose(_p, _q, _s);
    this.mesh.setMatrixAt(c.idx, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
    // remove physics
    this.world.removeBody(c.body);

    const center = new THREE.Vector3(c.center[0], c.center[1], c.center[2]);

    // barrels explode!
    if (c.type === 'barrel' && this.onBarrelBoom) {
      this.onBarrelBoom(center.clone());
    } else {
      // break into debris pieces
      const pieces = cause === 'explosion' ? (c.size[0] > 3 ? 4 : 3) : 2;
      for (let i = 0; i < pieces; i++) {
        const ps = [
          c.size[0] * rand(0.3, 0.55),
          c.size[1] * rand(0.3, 0.55),
          Math.max(0.14, c.size[2] * rand(0.4, 0.8)),
        ];
        const vel = new THREE.Vector3(rand(-2.5, 2.5), rand(1, 5.5), rand(-2.5, 2.5));
        if (hitPoint) {
          vel.add(new THREE.Vector3().subVectors(center, hitPoint).normalize().multiplyScalar(rand(3, 7)));
        }
        this.spawnDebris(center, ps, vel, c.baseColor);
      }
      G.fx?.dustBurst(center, c.baseColor, cause === 'explosion' ? 14 : 6);
      G.audio?.play('crumble', { pos: center });
    }

    // schedule structural integrity re-check (debounced)
    if (this.integrityTimer < 0) this.integrityTimer = CHUNK.collapseDelay;
    this.onChunkChanged?.(c);
  }

  spawnDebris(centerPos, size, velocity, color) {
    // recycle oldest if at cap
    if (this.debris.length >= CHUNK.maxDebris || this.debris.length >= MAX_DEBRIS) {
      this.killDebris(this.debris[0]);
    }
    let idx;
    if (this.debrisFree.length) idx = this.debrisFree.pop();
    else idx = this.debris.length; // count grows via debrisMesh.count management below

    const body = new CANNON.Body({
      mass: size[0] * size[1] * size[2] * 24,
      material: this.world.matDebris,
      shape: new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)),
      position: new CANNON.Vec3(
        centerPos.x + rand(-0.2, 0.2), centerPos.y + rand(-0.2, 0.2), centerPos.z + rand(-0.2, 0.2)),
      collisionFilterGroup: GROUP.DEBRIS,
      collisionFilterMask: GROUP.STATIC | GROUP.DEBRIS,
      angularDamping: 0.3,
      linearDamping: 0.05,
    });
    body.velocity.set(velocity.x, velocity.y, velocity.z);
    body.angularVelocity.set(rand(-6, 6), rand(-6, 6), rand(-6, 6));
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.5;
    body.sleepTimeLimit = 0.7;
    this.world.addBody(body);

    const d = { body, idx, born: G.time, size, color: new THREE.Color(color) };
    this.debris.push(d);
    this.debrisMesh.setColorAt(idx, d.color);
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    this.debrisMesh.count = Math.max(this.debrisMesh.count, idx + 1);
    return d;
  }

  killDebris(d) {
    this.world.removeBody(d.body);
    _p.set(0, -1000, 0); _s.set(0.001, 0.001, 0.001); _q.identity();
    _m.compose(_p, _q, _s);
    this.debrisMesh.setMatrixAt(d.idx, _m);
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    const i = this.debris.indexOf(d);
    if (i >= 0) this.debris.splice(i, 1);
    this.debrisFree.push(d.idx);
  }

  runIntegrityCheck(maxPasses = 4) {
    let pass = 0;
    while (pass++ < maxPasses) {
      const detachedGroups = findDetached(this.chunks);
      if (detachedGroups.length === 0) break;
      for (const group of detachedGroups) {
        for (const i of group) {
          const c = this.chunks[i];
          if (!c.alive) continue;
          c.alive = false;
          _p.set(0, -1000, 0); _s.set(0.001, 0.001, 0.001); _q.identity();
          _m.compose(_p, _q, _s);
          this.mesh.setMatrixAt(c.idx, _m);
          this.world.removeBody(c.body);
          // the whole chunk becomes a falling slab
          const center = new THREE.Vector3(c.center[0], c.center[1], c.center[2]);
          this.spawnDebris(center, c.size, new THREE.Vector3(rand(-1, 1), rand(-1, 0.2), rand(-1, 1)), c.baseColor);
          this.onChunkChanged?.(c);
        }
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    if (pass > 1) G.audio?.play('collapse');
  }

  // Restore every chunk (new match). Clears all debris.
  reset() {
    for (let i = this.debris.length - 1; i >= 0; i--) this.killDebris(this.debris[i]);
    for (const c of this.chunks) {
      if (!c.alive) {
        c.alive = true;
        this.world.addBody(c.body);
      }
      c.hp = c.maxHp;
      _p.set(c.center[0], c.center[1], c.center[2]);
      _q.identity();
      _s.set(c.size[0], c.size[1], c.size[2]);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(c.idx, _m);
      this.mesh.setColorAt(c.idx, c.baseColor);
    }
    this.mesh.count = this.freeInstance;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.integrityTimer = -1;
  }

  update(dt) {
    // debounced structural integrity
    if (this.integrityTimer >= 0) {
      this.integrityTimer -= dt;
      if (this.integrityTimer < 0) this.runIntegrityCheck();
    }
    // debris lifecycle
    const now = G.time;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      const age = now - d.born;
      if (age > CHUNK.debrisLife) { this.killDebris(d); continue; }
      const b = d.body;
      _p.set(b.position.x, b.position.y, b.position.z);
      _q.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      let shrink = 1;
      if (age > CHUNK.debrisLife - 0.6) shrink = Math.max(0.001, (CHUNK.debrisLife - age) / 0.6);
      _s.set(d.size[0] * shrink, d.size[1] * shrink, d.size[2] * shrink);
      _m.compose(_p, _q, _s);
      this.debrisMesh.setMatrixAt(d.idx, _m);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  // total alive chunk count (for stats/tests)
  get aliveCount() { return this.chunks.reduce((n, c) => n + (c.alive ? 1 : 0), 0); }
}
