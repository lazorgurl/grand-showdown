import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { G } from './state.js';
import { GRENADE, BARREL_BOOM } from './config.js';
import { raycast, GROUP } from './physics.js';
import { rand, clamp } from './utils.js';

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _spreadV = new THREE.Vector3();

export const grenades = [];

// Fire one trigger-pull's worth of pellets. Agent must have .weaponState ready.
export function fireWeapon(agent, origin, dir, spread) {
  const w = agent.weapon;
  for (let p = 0; p < w.pellets; p++) {
    _dir.copy(dir);
    // apply spread
    _spreadV.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(spread);
    _dir.add(_spreadV).normalize();
    _from.copy(origin);
    _to.copy(origin).addScaledVector(_dir, 120);
    const hit = raycast(G.world, _from, _to, { hitAgents: true, skipBody: agent.body });
    if (hit.hasHit) {
      const hitPoint = new THREE.Vector3(hit.hitPointWorld.x, hit.hitPointWorld.y, hit.hitPointWorld.z);
      G.fx.tracer(origin, hitPoint, w.tracer);
      const body = hit.body;
      if (body.agent && body.agent !== agent && body.agent.alive) {
        const victim = body.agent;
        if (victim.team !== agent.team) {
          const dist = origin.distanceTo(hitPoint);
          let mult = 1;
          if (dist > w.range) mult = Math.max(w.minDmgMult, 1 - (dist - w.range) / (w.falloffEnd - w.range) * (1 - w.minDmgMult));
          victim.takeDamage(w.damage * mult, agent);
          if (agent.isPlayer) G.hud.hitmarker(victim.alive ? 'hit' : 'kill');
          G.audio.play('hit', { vol: agent.isPlayer ? 0.7 : 0.25, pos: agent.isPlayer ? null : hitPoint });
        }
      } else if (body.chunkId !== undefined) {
        G.chunks.damageChunk(body.chunkId, w.chunkDamage, hitPoint, 'bullet');
        G.fx.impact(hitPoint);
      } else {
        G.fx.impact(hitPoint);
      }
    } else {
      G.fx.tracer(origin, _to.clone(), w.tracer);
    }
  }
}

export function throwGrenade(agent, dir) {
  const body = new CANNON.Body({
    mass: 0.4,
    material: G.world.matGrenade,
    shape: new CANNON.Sphere(0.16),
    position: new CANNON.Vec3(agent.eyePos.x, agent.eyePos.y - 0.1, agent.eyePos.z),
    collisionFilterGroup: GROUP.GRENADE,
    collisionFilterMask: GROUP.STATIC | GROUP.DEBRIS,
    angularDamping: 0.4,
  });
  body.velocity.set(
    dir.x * GRENADE.throwVel,
    dir.y * GRENADE.throwVel + GRENADE.upBoost,
    dir.z * GRENADE.throwVel
  );
  G.world.addBody(body);
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x2a3340, emissive: 0xff2e2e, emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.6 })
  );
  G.scene.add(mesh);
  grenades.push({ body, mesh, fuse: GRENADE.fuse, owner: agent });
  agent.weaponState.nades--;
  G.hud?.refreshNades();
}

export function explode(pos, opts = {}) {
  const {
    damageAgents = GRENADE.damageAgents, agentRadius = GRENADE.agentRadius,
    damageChunks = GRENADE.damageChunks, chunkRadius = GRENADE.chunkRadius,
    impulse = GRENADE.impulse, owner = null,
  } = opts;

  // chunks (and possible chain reactions via barrels)
  G.chunks.damageAt(pos, chunkRadius, damageChunks, 'explosion');

  // agents
  for (const a of G.agents) {
    if (!a.alive) continue;
    const d = a.pos.distanceTo(pos);
    if (d > agentRadius) continue;
    const fall = 1 - (d / agentRadius) * 0.75;
    // friendly fire off for damage, but self-damage ON (own grenades hurt)
    if (owner && a.team === owner.team && a !== owner) {
      // no damage to teammates, still shove them
    } else {
      a.takeDamage(damageAgents * fall, owner && a !== owner ? owner : owner);
    }
    // physics shove
    const push = new THREE.Vector3().subVectors(a.pos, pos);
    push.y = Math.abs(push.y) + 0.6;
    push.normalize().multiplyScalar(impulse * fall);
    a.body.velocity.x += push.x;
    a.body.velocity.y += push.y * 0.7;
    a.body.velocity.z += push.z;
  }

  // shove debris
  for (const d of G.chunks.debris) {
    const dist = d.body.position.distanceTo(new CANNON.Vec3(pos.x, pos.y, pos.z));
    if (dist < chunkRadius) {
      const f = (1 - dist / chunkRadius) * impulse * 0.8;
      d.body.wakeUp();
      d.body.velocity.x += (d.body.position.x - pos.x) / (dist + 0.3) * f;
      d.body.velocity.y += f * 0.8;
      d.body.velocity.z += (d.body.position.z - pos.z) / (dist + 0.3) * f;
    }
  }

  G.fx.explosion(pos, chunkRadius);
}

export function updateGrenades(dt) {
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    g.fuse -= dt;
    g.mesh.position.set(g.body.position.x, g.body.position.y, g.body.position.z);
    g.mesh.material.emissiveIntensity = (Math.sin(G.time * 20) > 0 ? 1.4 : 0.3);
    if (g.fuse <= 0) {
      const pos = new THREE.Vector3(g.body.position.x, g.body.position.y, g.body.position.z);
      G.world.removeBody(g.body);
      G.scene.remove(g.mesh);
      grenades.splice(i, 1);
      explode(pos, { owner: g.owner });
    }
  }
}

export function clearGrenades() {
  for (const g of grenades) {
    G.world.removeBody(g.body);
    G.scene.remove(g.mesh);
  }
  grenades.length = 0;
}
