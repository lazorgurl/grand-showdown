import * as THREE from 'three';
import { G } from './state.js';
import { Agent } from './agent.js';
import { fireWeapon, throwGrenade } from './weapons.js';
import { PHYS, MATCH } from './config.js';
import { clamp, damp, lerp } from './utils.js';

const SENS = 0.0023;
const _fireOrigin = new THREE.Vector3();
const _fireDir = new THREE.Vector3();

export class Player extends Agent {
  constructor(opts) {
    super({ ...opts, isPlayer: true });
    this.keys = new Set();
    this.mouseDown = false;
    this.ads = false;
    this.adsF = 0;          // 0..1 ads blend
    this.baseFov = 78;
    this.recoil = 0;
    this.slide = 0;         // slide timer
    this.interact = null;   // { type, target, t, need }
    this.buildViewmodel();
    this.bindInput();
  }

  buildViewmodel() {
    // simple gun from boxes, attached to camera
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x232030, roughness: 0.45, metalness: 0.55 });
    const accent = new THREE.MeshStandardMaterial({ color: G.teams[this.team].color, emissive: G.teams[this.team].color, emissiveIntensity: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.62), dark);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.3), dark);
    barrel.position.set(0, 0.045, -0.42);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.1), dark);
    mag.position.set(0, -0.14, 0.05);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.06), accent);
    sight.position.set(0, 0.11, -0.1);
    g.add(body, barrel, mag, sight);
    g.scale.setScalar(0.42);
    g.position.set(0.23, -0.19, -0.46);
    this.viewmodel = g;
    G.camera.add(g);
    this.vmBob = 0;
  }

  bindInput() {
    this._onKeyDown = (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (!G.game.isPlaying()) return;
      if (e.code === 'KeyR') this.startReload();
      if (e.code === 'KeyG') this.tryGrenade();
      if (!this.alive) {
        // class swap while dead
        const map = { Digit1: 'light', Digit2: 'medium', Digit3: 'heavy' };
        if (map[e.code]) G.game.queueClassSwap(map[e.code]);
      }
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onMouseMove = (e) => {
      if (document.pointerLockElement !== G.canvas || !this.alive) return;
      this.yaw -= e.movementX * SENS;
      this.pitch = clamp(this.pitch - e.movementY * SENS, -1.45, 1.45);
    };
    this._onMouseDown = (e) => {
      if (document.pointerLockElement !== G.canvas) return;
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.ads = true;
    };
    this._onMouseUp = (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.ads = false;
    };
    this._onCtx = (e) => e.preventDefault();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('contextmenu', this._onCtx);
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('contextmenu', this._onCtx);
    G.camera.remove(this.viewmodel);
    super.dispose();
  }

  tryGrenade() {
    if (!this.alive || this.weaponState.nades <= 0) return;
    throwGrenade(this, this.forwardDir());
  }

  die(attacker = null) {
    if (this.alive) this.deathPos = this.eyePos;
    super.die(attacker);
  }

  spawnAt(pos) {
    super.spawnAt(pos);
    this.deathPos = null;
    this.slide = 0;
    this.recoil = 0;
  }

  update(dt) {
    if (!this.alive) {
      // hold camera where we died, drifting upward slightly
      if (this.deathPos) {
        this.deathPos.y += dt * 0.8;
        G.camera.position.copy(this.deathPos);
      }
      this.viewmodel.visible = false;
      return;
    }
    this.updateGrounded();
    this.updateWeapon(dt);
    this.padCooldown = Math.max(0, this.padCooldown - dt);

    // ---- movement ----
    const k = this.keys;
    const fwd = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const str = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const sprinting = k.has('ShiftLeft') && fwd > 0 && !this.ads;
    let speed = this.classDef.speed * (sprinting ? this.classDef.sprintMult : 1);
    if (this.ads) speed *= 0.55;

    // slide: crouch while sprinting & grounded
    if (k.has('KeyC') && sprinting && this.grounded && this.slide <= 0 && Math.hypot(this.body.velocity.x, this.body.velocity.z) > 5) {
      this.slide = 0.65;
      const dir = new THREE.Vector3(this.body.velocity.x, 0, this.body.velocity.z).normalize();
      this.body.velocity.x = dir.x * speed * 1.45;
      this.body.velocity.z = dir.z * speed * 1.45;
      G.audio.play('jump', { vol: 0.2 });
    }
    if (this.slide > 0) {
      this.slide -= dt;
      speed *= 0.2; // low control during slide
    }

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wish = new THREE.Vector3(
      (-sin * fwd + cos * str), 0, (-cos * fwd - sin * str)
    );
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
    this.move(wish, dt);

    if (k.has('Space') && this.tryJump()) G.audio.play('jump', { vol: 0.3 });

    // ---- shooting ----
    if (this.mouseDown && G.game.isPlaying()) {
      if (this.canFire) {
        this.consumeShot();
        const spread = lerp(this.weapon.spread, this.weapon.adsSpread, this.adsF) * (this.grounded ? 1 : 1.6);
        const origin = this.getEye(_fireOrigin);
        const dir = this.forwardDir(_fireDir);
        fireWeapon(this, origin, dir, spread);
        this.recoil += this.weapon.kick;
        G.fx.addShake(0.04);
        G.audio.play('shot_' + this.classDef.weapon, { vol: 0.9 });
        G.fx.muzzleFlash(_fireDir.multiplyScalar(0.9).add(origin));
      } else if (this.weaponState.mag <= 0 && this.weaponState.reloading <= 0 && this.mouseDown) {
        // dry fire click once per press handled crudely by mag check
      }
    }

    // ---- interact channel ----
    this.updateInteract(dt);

    // ---- jump pads ----
    for (const p of G.arena.jumpPads) {
      if (this.padCooldown > 0) break;
      const dx = this.body.position.x - p.pos.x, dz = this.body.position.z - p.pos.z;
      if (dx * dx + dz * dz < 1.7 && Math.abs(this.body.position.y - p.pos.y) < 1.2) {
        this.body.velocity.y = p.vy;
        this.padCooldown = 0.6;
        G.audio.play('pad');
        G.fx.addShake(0.12);
      }
    }

    this.updateCamera(dt);
    this.syncAvatar(dt);
  }

  updateInteract(dt) {
    const target = G.objectives.findInteract(this);
    if (!target) {
      this.interact = null;
      G.hud.showInteract(null);
      return;
    }
    G.hud.showInteract(target.label);
    const holding = this.keys.has('KeyE');
    if (!this.interact || this.interact.key !== target.key) this.interact = { ...target, t: 0 };
    if (holding) {
      this.interact.t += dt;
      G.hud.interactProgress(this.interact.t / target.time);
      if (this.interact.t >= target.time) {
        G.objectives.completeInteract(this, target);
        this.interact = null;
        G.hud.showInteract(null);
      }
    } else {
      this.interact.t = 0;
      G.hud.interactProgress(0);
    }
  }

  updateCamera(dt) {
    // ADS blend
    this.adsF = damp(this.adsF, this.ads && this.alive ? 1 : 0, 14, dt);
    const cam = G.camera;
    cam.fov = lerp(this.baseFov, 56, this.adsF);
    cam.updateProjectionMatrix();

    // recoil decay
    this.recoil = damp(this.recoil, 0, 10, dt);

    // eye position (slide lowers camera)
    const slideDrop = this.slide > 0 ? 0.42 : 0;
    const p = this.body.position;
    const eyeY = p.y + PHYS.agentEye - slideDrop;

    // camera shake
    const sh = G.fx.shake;
    const shx = sh > 0 ? (Math.random() - 0.5) * sh * 0.12 : 0;
    const shy = sh > 0 ? (Math.random() - 0.5) * sh * 0.12 : 0;

    cam.position.set(p.x + shx, eyeY + shy, p.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw;
    cam.rotation.x = this.pitch + this.recoil;
    cam.rotation.z = this.slide > 0 ? 0.06 : 0;

    // viewmodel bob & ads pose
    if (this.viewmodel) {
      const speed = Math.hypot(this.body.velocity.x, this.body.velocity.z);
      this.vmBob += dt * (4 + speed * 0.9);
      const bobY = Math.sin(this.vmBob * 2) * 0.012 * Math.min(1, speed / 5);
      const bobX = Math.cos(this.vmBob) * 0.008 * Math.min(1, speed / 5);
      const adsPos = { x: 0, y: -0.048, z: -0.4 };
      this.viewmodel.position.set(
        lerp(0.23 + bobX, adsPos.x, this.adsF),
        lerp(-0.19 + bobY - (this.slide > 0 ? 0.05 : 0), adsPos.y, this.adsF),
        lerp(-0.46, adsPos.z, this.adsF)
      );
      this.viewmodel.rotation.x = this.recoil * 2.2;
      this.viewmodel.visible = this.alive;
    }
  }
}
