import * as THREE from 'three';
import { G } from './state.js';
import { WEAPONS, PHYS, MATCH, PLAYER_TEAM } from './config.js';
import { makeAgentBody, raycast } from './physics.js';
import { makeCanvas, clamp, damp } from './utils.js';

const _down = new THREE.Vector3();

export class Agent {
  constructor({ name, team, classDef, isPlayer = false }) {
    this.name = name;
    this.team = team;
    this.isPlayer = isPlayer;
    this.alive = true;
    this.setClass(classDef);

    this.body = makeAgentBody(G.world, [0, -100, 0]);
    this.body.agent = this;
    this.grounded = false;
    this.padCooldown = 0;

    this.yaw = 0; this.pitch = 0;
    this.kills = 0; this.deaths = 0;
    this.carrying = false;
    this.respawnAt = 0;

    this.buildAvatar();
  }

  setClass(classDef) {
    this.classDef = classDef;
    this.maxHp = classDef.hp;
    this.hp = this.maxHp;
    this.weapon = WEAPONS[classDef.weapon];
    this.weaponState = {
      mag: this.weapon.mag,
      reserve: this.weapon.reserve,
      nades: classDef.nades,
      reloading: 0,
      nextShotAt: 0,
    };
  }

  buildAvatar() {
    const teamCol = new THREE.Color(G.teams[this.team].color);
    const s = this.classDef.scale;
    const g = new THREE.Group();

    const suit = new THREE.MeshStandardMaterial({ color: teamCol, roughness: 0.6, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1626, roughness: 0.5, metalness: 0.4 });

    this.torso = new THREE.Mesh(new THREE.BoxGeometry(0.6 * s, 0.72 * s, 0.34 * s), suit);
    this.torso.position.y = 0.45;
    this.torso.castShadow = true;
    g.add(this.torso);

    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.5 * s, 0.42 * s, 0.3 * s), dark);
    hips.position.y = -0.12;
    hips.castShadow = true;
    g.add(hips);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32 * s, 0.3 * s, 0.32 * s), dark);
    head.position.y = 1.02;
    head.castShadow = true;
    g.add(head);
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.26 * s, 0.09 * s, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x111111, emissive: teamCol, emissiveIntensity: 2.4 })
    );
    visor.position.set(0, 1.03, -0.15 * s);
    g.add(visor);

    // glowing team accents: chest stripe + shoulder pads (readable at range, in the dark)
    const glowMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: teamCol, emissiveIntensity: 1.5, roughness: 0.5 });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.62 * s, 0.1 * s, 0.36 * s), glowMat);
    stripe.position.y = 0.62;
    g.add(stripe);
    for (const side of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.1 * s, 0.3 * s), glowMat);
      pad.position.set(0.36 * s * side, 0.78, 0);
      g.add(pad);
    }

    // gun in hands
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.72), dark);
    gun.position.set(0.22 * s, 0.42, -0.42);
    g.add(gun);

    // cash box (visible when carrying)
    this.cashBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.36, 0.3),
      new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xaa7700, emissiveIntensity: 0.7, metalness: 0.7, roughness: 0.3 })
    );
    this.cashBox.position.set(0, 0.72, 0.34);
    this.cashBox.visible = false;
    g.add(this.cashBox);

    // name tag + overhead marker (ring = teammate, chevron = enemy)
    if (!this.isPlayer) {
      const [c, ctx] = makeCanvas(256, 48);
      ctx.font = 'italic 900 30px Arial';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = G.teams[this.team].css;
      ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
      ctx.fillText(this.name, 128, 24);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true }));
      this.tag.scale.set(2.4, 0.45, 1);
      this.tag.position.y = 1.55;
      g.add(this.tag);

      const isMate = this.team === PLAYER_TEAM;
      const [mc, mctx] = makeCanvas(96, 96);
      if (isMate) {
        // soft cyan ring for teammates
        mctx.strokeStyle = '#7df9ff';
        mctx.lineWidth = 10;
        mctx.shadowColor = '#2ee6ff'; mctx.shadowBlur = 12;
        mctx.beginPath(); mctx.arc(48, 48, 30, 0, Math.PI * 2); mctx.stroke();
      } else {
        // bold team-colored chevron for enemies
        mctx.fillStyle = G.teams[this.team].css;
        mctx.strokeStyle = '#0b0616';
        mctx.lineWidth = 8;
        mctx.shadowColor = G.teams[this.team].css; mctx.shadowBlur = 14;
        mctx.beginPath();
        mctx.moveTo(16, 26); mctx.lineTo(80, 26); mctx.lineTo(48, 70); mctx.closePath();
        mctx.fill(); mctx.stroke();
      }
      const mtex = new THREE.CanvasTexture(mc);
      mtex.colorSpace = THREE.SRGBColorSpace;
      this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: mtex, transparent: true, depthTest: true }));
      this.marker.scale.set(0.9, 0.9, 1);
      this.marker.position.y = 2.1;
      g.add(this.marker);
    }

    this.avatar = g;
    // first-person: own body is never drawn
    g.visible = !this.isPlayer;
    G.scene.add(g);
  }

  get pos() {
    return new THREE.Vector3(this.body.position.x, this.body.position.y, this.body.position.z);
  }
  get eyePos() {
    const p = this.body.position;
    return new THREE.Vector3(p.x, p.y + PHYS.agentEye, p.z);
  }
  // allocation-free variants for hot paths
  getPos(out) {
    const p = this.body.position;
    return out.set(p.x, p.y, p.z);
  }
  getEye(out) {
    const p = this.body.position;
    return out.set(p.x, p.y + PHYS.agentEye, p.z);
  }
  forwardDir(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  spawnAt(pos) {
    this.body.position.set(pos.x, pos.y, pos.z);
    this.body.velocity.set(0, 0, 0);
    this.hp = this.maxHp;
    this.alive = true;
    this.avatar.visible = !this.isPlayer;
    this.weaponState.mag = this.weapon.mag;
    this.weaponState.reserve = this.weapon.reserve;
    this.weaponState.nades = this.classDef.nades;
    this.weaponState.reloading = 0;
    this.carrying = false;
    this.cashBox.visible = false;
  }

  // Arcade movement: drive horizontal velocity, keep physics Y.
  move(desiredVel, dt) {
    const v = this.body.velocity;
    const accel = this.grounded ? 14 : 4;
    v.x = damp(v.x, desiredVel.x, accel, dt);
    v.z = damp(v.z, desiredVel.z, accel, dt);
  }

  tryJump() {
    if (!this.grounded) return false;
    this.body.velocity.y = this.classDef.jumpVel;
    this.grounded = false;
    return true;
  }

  updateGrounded() {
    _down.set(this.body.position.x, this.body.position.y - 1.6, this.body.position.z);
    const hit = raycast(G.world, this.body.position, _down, { hitAgents: false });
    this.grounded = hit.hasHit && this.body.velocity.y <= 0.1;
  }

  startReload() {
    const ws = this.weaponState;
    if (ws.reloading > 0 || ws.mag >= this.weapon.mag || ws.reserve <= 0) return;
    ws.reloading = this.weapon.reload;
    if (this.isPlayer) G.audio.play('reload');
  }

  updateWeapon(dt) {
    const ws = this.weaponState;
    if (ws.reloading > 0) {
      ws.reloading -= dt;
      if (ws.reloading <= 0) {
        const need = this.weapon.mag - ws.mag;
        const take = Math.min(need, ws.reserve);
        ws.mag += take;
        ws.reserve -= take;
        ws.reloading = 0;
        if (this.isPlayer) G.hud.refreshAmmo();
      }
    }
  }

  get canFire() {
    const ws = this.weaponState;
    return this.alive && ws.reloading <= 0 && ws.mag > 0 && G.time >= ws.nextShotAt;
  }

  consumeShot() {
    const ws = this.weaponState;
    ws.mag--;
    ws.nextShotAt = G.time + 60 / this.weapon.rpm;
    if (ws.mag <= 0) this.startReload();
    if (this.isPlayer) G.hud.refreshAmmo();
  }

  takeDamage(amount, attacker = null) {
    if (!this.alive || G.match?.over) return;
    this.hp -= amount;
    if (this.isPlayer) {
      G.hud.damageFlash();
      G.audio.play('hurt', { vol: 0.5 });
      G.hud.refreshHealth();
    }
    if (this.hp <= 0) this.die(attacker);
    else if (!this.isPlayer && attacker) this.onHurtBy?.(attacker);
  }

  die(attacker = null) {
    if (!this.alive) return;
    this.alive = false;
    this.deaths++;
    this.hp = 0;
    this.respawnAt = G.time + MATCH.respawnDelay;
    this.avatar.visible = false;
    this.body.velocity.set(0, 0, 0);
    this.body.position.set(0, -120, 0); // park the body out of the arena
    if (attacker && attacker !== this && attacker.team !== this.team) {
      attacker.kills++;
      G.game.onKill(attacker, this);
    } else {
      G.game.onKill(null, this);
    }
    // poof
    G.fx.dustBurst(this.pos.setY(1), new THREE.Color(G.teams[this.team].color), 18, 5, 0.9);
    this.carrying = false;
    this.cashBox.visible = false;
  }

  syncAvatar(dt) {
    if (!this.avatar.visible) return;
    const p = this.body.position;
    this.avatar.position.set(p.x, p.y - 0.55, p.z);
    this.avatar.rotation.y = this.yaw;
    // simple walk bob
    const speed = Math.hypot(this.body.velocity.x, this.body.velocity.z);
    this.torso.position.y = 0.45 + Math.sin(G.time * 10) * 0.02 * Math.min(1, speed / 4);
  }

  dispose() {
    G.scene.remove(this.avatar);
    G.world.removeBody(this.body);
  }
}
