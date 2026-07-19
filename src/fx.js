import * as THREE from 'three';
import { G } from './state.js';
import { rand, clamp } from './utils.js';

// Pooled visual effects: tracers, explosion flashes, dust puffs, camera shake.
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.shake = 0;

    // ---- tracer pool (thin stretched boxes) ----
    this.tracers = [];
    const tGeo = new THREE.BoxGeometry(0.03, 0.03, 1);
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({
        color: 0xffe08a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      m.visible = false;
      scene.add(m);
      this.tracers.push({ mesh: m, life: 0 });
    }

    // ---- dust/particle pool (Points) ----
    this.puffs = [];
    for (let i = 0; i < 24; i++) {
      const n = 22;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const mat = new THREE.PointsMaterial({
        size: 0.55, transparent: true, opacity: 0.85, depthWrite: false,
        color: 0xbbbbbb, sizeAttenuation: true,
      });
      const pts = new THREE.Points(geo, mat);
      pts.visible = false;
      scene.add(pts);
      this.puffs.push({ pts, life: 0, max: 1, vels: new Float32Array(n * 3), n });
    }

    // ---- explosion flash: reusable light + sphere ----
    this.boomLight = new THREE.PointLight(0xffa040, 0, 26, 1.8);
    scene.add(this.boomLight);
    this.boomSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 12),
      new THREE.MeshBasicMaterial({ color: 0xffcf7a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.boomSphere.visible = false;
    scene.add(this.boomSphere);
    this.boomLife = 0;
    this.boomRadius = 6;

    // muzzle flash light (player only, cheap)
    this.muzzle = new THREE.PointLight(0xffc060, 0, 8, 2);
    scene.add(this.muzzle);
    this.muzzleLife = 0;
  }

  tracer(from, to, color = 0xffe08a) {
    const t = this.tracers.find(t => t.life <= 0);
    if (!t) return;
    const m = t.mesh;
    m.material.color.set(color);
    m.material.opacity = 0.9;
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.5) return;
    m.position.copy(from).addScaledVector(dir, 0.5);
    m.scale.set(1, 1, len);
    m.lookAt(to);
    m.visible = true;
    t.life = 0.09;
  }

  impact(pos, color = 0xffcc88) {
    this.dustBurst(pos, new THREE.Color(color), 5, 2.2, 0.35);
  }

  dustBurst(pos, color, count = 10, speed = 4, life = 0.8) {
    const p = this.puffs.find(p => p.life <= 0);
    if (!p) return;
    p.pts.material.color.copy(color).lerp(new THREE.Color(0xcccccc), 0.4);
    p.pts.material.opacity = 0.85;
    const arr = p.pts.geometry.attributes.position.array;
    for (let i = 0; i < p.n; i++) {
      arr[i * 3] = pos.x; arr[i * 3 + 1] = pos.y; arr[i * 3 + 2] = pos.z;
      const th = rand(0, Math.PI * 2), ph = rand(-0.4, 1.2);
      const v = rand(speed * 0.4, speed) * (i < count ? 1 : 0.6);
      p.vels[i * 3] = Math.cos(th) * Math.cos(ph) * v;
      p.vels[i * 3 + 1] = Math.sin(ph) * v + 1;
      p.vels[i * 3 + 2] = Math.sin(th) * Math.cos(ph) * v;
    }
    p.pts.geometry.attributes.position.needsUpdate = true;
    p.max = p.life = life;
    p.pts.visible = true;
  }

  explosion(pos, radius = 6) {
    this.boomLight.position.copy(pos).add(new THREE.Vector3(0, 1, 0));
    this.boomLight.intensity = 900;
    this.boomSphere.position.copy(pos);
    this.boomRadius = radius;
    this.boomLife = 0.35;
    this.boomSphere.visible = true;
    this.dustBurst(pos, new THREE.Color(0xff8c3b), 22, 9, 1.1);
    this.dustBurst(pos, new THREE.Color(0x777777), 22, 6, 1.4);
    const pp = G.player?.body.position;
    const d = pp ? Math.hypot(pos.x - pp.x, pos.y - pp.y, pos.z - pp.z) : 999;
    this.addShake(clamp(14 / (d + 2), 0, 0.8));
    G.audio?.play('explosion', { pos });
  }

  muzzleFlash(pos) {
    this.muzzle.position.copy(pos);
    this.muzzle.intensity = 26;
    this.muzzleLife = 0.05;
  }

  addShake(amt) { this.shake = Math.min(1.1, this.shake + amt); }

  update(dt) {
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        t.mesh.material.opacity = Math.max(0, t.life / 0.09) * 0.9;
        if (t.life <= 0) t.mesh.visible = false;
      }
    }
    for (const p of this.puffs) {
      if (p.life > 0) {
        p.life -= dt;
        const arr = p.pts.geometry.attributes.position.array;
        for (let i = 0; i < p.n; i++) {
          p.vels[i * 3 + 1] -= 12 * dt;
          arr[i * 3] += p.vels[i * 3] * dt;
          arr[i * 3 + 1] += p.vels[i * 3 + 1] * dt;
          arr[i * 3 + 2] += p.vels[i * 3 + 2] * dt;
          if (arr[i * 3 + 1] < 0.05) { arr[i * 3 + 1] = 0.05; p.vels[i * 3 + 1] *= -0.3; }
        }
        p.pts.geometry.attributes.position.needsUpdate = true;
        p.pts.material.opacity = 0.85 * Math.max(0, p.life / p.max);
        if (p.life <= 0) p.pts.visible = false;
      }
    }
    if (this.boomLife > 0) {
      this.boomLife -= dt;
      const f = Math.max(0, this.boomLife / 0.35);
      this.boomSphere.scale.setScalar(this.boomRadius * (1.1 - f * 0.6));
      this.boomSphere.material.opacity = f * 0.85;
      this.boomLight.intensity = 900 * f;
      if (this.boomLife <= 0) { this.boomSphere.visible = false; this.boomLight.intensity = 0; }
    }
    if (this.muzzleLife > 0) {
      this.muzzleLife -= dt;
      if (this.muzzleLife <= 0) this.muzzle.intensity = 0;
    }
    this.shake = Math.max(0, this.shake - dt * 2.4);
  }
}
