import * as THREE from 'three';
import { G } from './state.js';
import { Agent } from './agent.js';
import { fireWeapon, throwGrenade } from './weapons.js';
import { BOTS, MATCH } from './config.js';
import { raycast } from './physics.js';
import { rand, clamp, angDiff, yawTo, damp } from './utils.js';

const _v = new THREE.Vector3();
const _myPos = new THREE.Vector3();
const _ePos = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();

export class Bot extends Agent {
  constructor(opts) {
    super(opts);
    this.path = null;
    this.pathIdx = 0;
    this.repathT = 0;
    this.goal = null;          // Vector3 destination
    this.role = 'hunt';
    this.targetEnemy = null;
    this.lastSeen = null;
    this.lastSeenT = -99;
    this.reactAt = 0;          // when we're allowed to shoot current target
    this.burstLeft = 0;
    this.strafeDir = 1;
    this.strafeT = 0;
    this.thinkT = rand(0, 1 / BOTS.thinkHz);
    this.stuckT = 0;
    this.interactT = 0;
    this.interactTarget = null;
    this.nadeCd = rand(4, 10);
  }

  spawnAt(pos) {
    super.spawnAt(pos);
    this.path = null; this.goal = null;
    this.targetEnemy = null; this.role = 'hunt';
    this.interactT = 0; this.interactTarget = null;
  }

  onHurtBy(attacker) {
    // getting shot reveals the attacker
    if (!this.targetEnemy && attacker.alive) {
      this.targetEnemy = attacker;
      this.lastSeen = attacker.pos;
      this.lastSeenT = G.time;
      this.reactAt = G.time + rand(...BOTS.reactionMs) / 1000 * 0.6;
    }
  }

  // ---------- perception ----------
  visibleEnemies() {
    const out = [];
    this.getPos(_myPos);
    for (const a of G.agents) {
      if (!a.alive || a.team === this.team) continue;
      const bp = a.body.position;
      const d = Math.hypot(bp.x - _myPos.x, bp.y - _myPos.y, bp.z - _myPos.z);
      if (d > BOTS.viewDist) continue;
      // fov check (bots see all around when already in combat)
      if (!this.targetEnemy) {
        const dirYaw = Math.atan2(-(bp.x - _myPos.x), -(bp.z - _myPos.z));
        if (Math.abs(angDiff(this.yaw, dirYaw)) > BOTS.fov / 2) continue;
      }
      if (this.hasLOS(a)) out.push([a, d]);
    }
    out.sort((x, y) => x[1] - y[1]);
    return out;
  }

  hasLOS(enemy) {
    this.getEye(_from);
    enemy.getPos(_to); _to.y += 0.45;
    const hit = raycast(G.world, _from, _to, { hitAgents: false });
    return !hit.hasHit;
  }

  // ---------- think: pick objective ----------
  think() {
    const obj = G.objectives;
    const myPos = this.pos;

    // perceive
    const seen = this.visibleEnemies();
    if (seen.length) {
      const [e] = seen[0];
      if (this.targetEnemy !== e) {
        this.targetEnemy = e;
        this.reactAt = G.time + rand(...BOTS.reactionMs) / 1000;
      }
      this.lastSeen = e.pos;
      this.lastSeenT = G.time;
    } else if (this.targetEnemy && (!this.targetEnemy.alive || G.time - this.lastSeenT > 5)) {
      this.targetEnemy = null;
    }

    // role selection
    const prevRole = this.role;
    let newGoal = null;

    if (this.carrying) {
      this.role = 'deposit';
      newGoal = obj.bestStationFor(this)?.pos.clone();
    } else if (obj.cashBox.state !== 'secured') {
      // cash is up for grabs — am I among the two closest teammates?
      const boxPos = obj.cashBox.pos;
      const mates = G.agents.filter(a => a.alive && a.team === this.team && !a.carrying)
        .sort((a, b) => a.pos.distanceTo(boxPos) - b.pos.distanceTo(boxPos));
      if (mates.indexOf(this) >= 0 && mates.indexOf(this) < 2) {
        this.role = 'getCash';
        newGoal = boxPos.clone();
      }
    }
    if (!newGoal && obj.hotStation) {
      const st = obj.hotStation;
      if (st.owner === this.team) {
        this.role = 'defend';
        const ang = rand(0, Math.PI * 2);
        newGoal = new THREE.Vector3(st.pos.x + Math.cos(ang) * rand(4, 8), 0, st.pos.z + Math.sin(ang) * rand(4, 8));
      } else {
        // go steal — closest two attackers
        const foes = G.agents.filter(a => a.alive && a.team === this.team)
          .sort((a, b) => a.pos.distanceTo(st.pos) - b.pos.distanceTo(st.pos));
        if (foes.indexOf(this) < 2) {
          this.role = 'steal';
          newGoal = st.pos.clone();
        }
      }
    }
    if (!newGoal) {
      this.role = 'hunt';
      // roam: toward nearest living enemy or a random vault spawn
      const enemies = G.agents.filter(a => a.alive && a.team !== this.team);
      if (enemies.length && Math.random() < 0.7) {
        const e = enemies[Math.floor(Math.random() * enemies.length)];
        newGoal = e.pos.clone();
      } else {
        const vs = G.arena.vaultSpawns[Math.floor(Math.random() * G.arena.vaultSpawns.length)];
        newGoal = vs.clone().add(new THREE.Vector3(rand(-8, 8), 0, rand(-8, 8)));
      }
    }

    const goalChanged = !this.goal || (newGoal && this.goal.distanceTo(newGoal) > 3);
    if (newGoal && (goalChanged || prevRole !== this.role)) {
      this.goal = newGoal;
      this.repath();
    }
  }

  repath() {
    if (!this.goal) return;
    this.path = G.nav.findPath(this.pos.x, this.pos.z, this.goal.x, this.goal.z);
    this.pathIdx = 0;
    this.repathT = rand(1.2, 2.2);
  }

  // ---------- per-frame ----------
  update(dt) {
    if (!this.alive) return;
    this.updateGrounded();
    this.updateWeapon(dt);
    this.padCooldown = Math.max(0, this.padCooldown - dt);
    this.nadeCd -= dt;

    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = (1 / BOTS.thinkHz) * rand(0.8, 1.3); // jittered, avoids aligned spikes
      this.think();
    }
    this.repathT -= dt;

    const myPos = this.getPos(_myPos);
    const enemy = this.targetEnemy?.alive ? this.targetEnemy : null;
    const enemyDist = enemy ? enemy.getPos(_ePos).distanceTo(myPos) : Infinity;
    const fighting = enemy && enemyDist < 30;

    // ---- movement ----
    const wish = new THREE.Vector3();
    let wantSpeed = this.classDef.speed * 0.94;

    if (fighting) {
      // strafe around the enemy
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafeT = rand(0.7, 1.6);
        this.strafeDir = Math.random() < 0.5 ? -1 : 1;
        if (Math.random() < 0.25) this.tryJump();
      }
      enemy.getPos(_ePos);
      _v.subVectors(_ePos, myPos).setY(0).normalize();
      const side = new THREE.Vector3(-_v.z, 0, _v.x).multiplyScalar(this.strafeDir);
      const toward = enemyDist > 18 ? 0.55 : (enemyDist < 7 ? -0.5 : 0);
      wish.addScaledVector(side, 1).addScaledVector(_v, toward).normalize().multiplyScalar(wantSpeed);
      // keep some objective progress while far
      if (enemyDist > 26) this.followPath(wish, wantSpeed * 0.5, dt);
    } else if (this.carrying || this.role !== 'hunt' || true) {
      this.followPath(wish, wantSpeed, dt);
    }

    // separation from teammates
    for (const a of G.agents) {
      if (a === this || !a.alive || a.team !== this.team) continue;
      const bp = a.body.position;
      const dx = myPos.x - bp.x, dz = myPos.z - bp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < BOTS.separation * BOTS.separation && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        wish.x += (dx / d) * (BOTS.separation - d) * 2.2;
        wish.z += (dz / d) * (BOTS.separation - d) * 2.2;
      }
    }

    this.move(wish, dt);

    // stuck? hop
    const hSpeed = Math.hypot(this.body.velocity.x, this.body.velocity.z);
    if (wish.lengthSq() > 1 && hSpeed < 0.6) {
      this.stuckT += dt;
      if (this.stuckT > 0.7) { this.tryJump(); this.stuckT = 0; this.repath(); }
    } else this.stuckT = 0;

    // jump pads (opportunistic)
    for (const p of G.arena.jumpPads) {
      if (this.padCooldown > 0) break;
      const dx = this.body.position.x - p.pos.x, dz = this.body.position.z - p.pos.z;
      if (dx * dx + dz * dz < 1.7 && Math.abs(this.body.position.y - p.pos.y) < 1.2) {
        this.body.velocity.y = p.vy;
        this.padCooldown = 0.6;
        G.audio.play('pad', { pos: this.pos });
      }
    }

    // ---- aiming & firing ----
    if (enemy) {
      const aimPos = enemy.getPos(_ePos); aimPos.y += 0.35;
      const wantYaw = yawTo(myPos, aimPos);
      const dy = angDiff(this.yaw, wantYaw);
      this.yaw += clamp(dy, -7 * dt, 7 * dt);
      // pitch for far targets
      const flatD = Math.hypot(aimPos.x - myPos.x, aimPos.z - myPos.z);
      this.pitch = clamp(Math.atan2(aimPos.y - this.eyePos.y, flatD), -0.6, 0.6);

      if (G.time >= this.reactAt && Math.abs(dy) < 0.12 && this.hasLOS(enemy)) {
        if (this.burstLeft <= 0 && this.canFire && Math.random() < 0.5) {
          this.burstLeft = Math.round(rand(...BOTS.burst));
        }
        if (this.burstLeft > 0 && this.canFire) {
          this.consumeShot();
          this.burstLeft--;
          const err = BOTS.aimErrBase + hSpeed * 0.004 + enemyDist * 0.0006;
          fireWeapon(this, this.eyePos, this.forwardDir(), err);
          G.audio.play('shot_' + this.classDef.weapon, { pos: myPos, vol: 0.8 });
        }
        // grenade at clustered / mid-range enemies
        if (this.nadeCd <= 0 && this.weaponState.nades > 0 && enemyDist > 9 && enemyDist < 24 && Math.random() < BOTS.grenadeChance * dt * 2) {
          this.nadeCd = rand(6, 12);
          const lob = enemy.getPos(_ePos).sub(this.getEye(_from)).normalize();
          lob.y += 0.25; lob.normalize();
          throwGrenade(this, lob);
        }
      }
      // reload in cover-ish moments
      if (this.weaponState.mag < this.weapon.mag * 0.3 && !this.hasLOS(enemy)) this.startReload();
    } else {
      // face movement direction
      if (wish.lengthSq() > 0.5) {
        const wantYaw = Math.atan2(-wish.x, -wish.z);
        this.yaw += clamp(angDiff(this.yaw, wantYaw), -4.5 * dt, 4.5 * dt);
        this.pitch = damp(this.pitch, 0, 6, dt);
      }
      if (this.weaponState.mag < this.weapon.mag * 0.5) this.startReload();
    }

    // ---- objective channel ----
    this.updateInteract(dt);

    this.syncAvatar(dt);
  }

  followPath(wish, speed, dt) {
    if (this.goal && (!this.path || this.repathT <= 0)) {
      const gd = Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z);
      if (gd > 2.2) this.repath();
    }
    if (!this.path || this.pathIdx >= this.path.length) {
      if (this.goal) {
        const d = Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z);
        if (d > 2.0) {
          // walk straight (path failed or done)
          _v.set(this.goal.x - this.pos.x, 0, this.goal.z - this.pos.z).normalize().multiplyScalar(speed);
          wish.add(_v);
        }
      }
      return;
    }
    const [wx, wz] = this.path[this.pathIdx];
    const d = Math.hypot(wx - this.pos.x, wz - this.pos.z);
    if (d < 1.1) {
      this.pathIdx++;
      return;
    }
    _v.set(wx - this.pos.x, 0, wz - this.pos.z).normalize().multiplyScalar(speed);
    wish.add(_v);
  }

  updateInteract(dt) {
    const target = G.objectives.findInteract(this);
    if (!target) { this.interactT = 0; this.interactTarget = null; return; }
    if (!this.interactTarget || this.interactTarget.key !== target.key) {
      this.interactTarget = target;
      this.interactT = 0;
    }
    // don't channel while being shot at closely
    if (this.targetEnemy && this.targetEnemy.alive && target.type !== 'steal') {
      const bp = this.targetEnemy.body.position, mp = this.body.position;
      if (Math.hypot(bp.x - mp.x, bp.z - mp.z) < 14) return;
    }
    this.interactT += dt;
    if (this.interactT >= target.time) {
      G.objectives.completeInteract(this, target);
      this.interactTarget = null;
      this.interactT = 0;
    }
  }
}

export const BOT_NAMES = [
  'MiraVolt', 'Django', 'Kiwi', 'BOSSMAN', 'LilNova', 'Fern',
  'Zed', 'Poppy', 'Rex', 'Iris', 'Gus', 'Vex', 'Sable', 'Juno', 'Patch',
];
