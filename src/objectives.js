import * as THREE from 'three';
import { G } from './state.js';
import { MATCH } from './config.js';
import { addCash, addKill, standings, finishMatch, createMatchState } from './core/scoring.js';

// Cashout mode: vault spawns cash -> carry it -> deposit at a station ->
// defend the cashout until it banks. Enemies can steal.
export class Objectives {
  constructor() {
    this.stations = G.arena.stations;
    this.cashBox = { state: 'idle', pos: new THREE.Vector3(), value: MATCH.vaultValue, carrier: null };
    this.nextVaultAt = MATCH.firstVaultAt;
    this.vaultIdx = 0;
    this.hotStation = null;
    this.buildMeshes();
  }

  buildMeshes() {
    // the cash box
    const g = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.4, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xbb7f00, emissiveIntensity: 0.9, metalness: 0.75, roughness: 0.25 })
    );
    g.add(box);
    const halo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 1.0, 14, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    );
    halo.position.y = 6.5;
    g.add(halo);
    g.visible = false;
    G.scene.add(g);
    this.boxMesh = g;

    // vault hologram (where the box will spawn / sits)
    const v = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.3, 0.25, 24),
      new THREE.MeshStandardMaterial({ color: 0x1a1030, emissive: 0xffd34d, emissiveIntensity: 1.2, roughness: 0.4 })
    );
    v.visible = false;
    G.scene.add(v);
    this.vaultMesh = v;
  }

  reset() {
    this.cashBox = { state: 'idle', pos: new THREE.Vector3(), value: MATCH.vaultValue, carrier: null };
    this.nextVaultAt = MATCH.firstVaultAt;
    this.vaultIdx = 0;
    this.hotStation = null;
    for (const s of this.stations) {
      s.active = false; s.owner = null; s.progress = 0; s.value = 0;
      s.beam.material.color.set(0xffd34d);
      s.ring.material.emissive.set(0xffd34d);
    }
    this.boxMesh.visible = false;
    this.vaultMesh.visible = false;
  }

  spawnVault() {
    const spot = G.arena.vaultSpawns[this.vaultIdx % G.arena.vaultSpawns.length];
    this.vaultIdx++;
    this.cashBox.state = 'atVault';
    this.cashBox.pos.copy(spot).setY(0.7);
    this.cashBox.carrier = null;
    this.boxMesh.visible = true;
    this.vaultMesh.visible = true;
    this.vaultMesh.position.copy(spot).setY(0.13);
    G.announcer.say('A vault has appeared in the arena!', 'vault', 'vault');
    G.audio.play('deposit');
  }

  update(dt) {
    const cb = this.cashBox;
    const t = G.time;

    // vault spawn scheduling
    if (cb.state === 'idle' && t >= this.nextVaultAt && !G.match.over) this.spawnVault();

    // box follows carrier
    if (cb.state === 'carried' && cb.carrier) {
      if (!cb.carrier.alive) {
        this.dropBox(cb.carrier.body.position);
      } else {
        cb.pos.copy(cb.carrier.body.position);
      }
    }

    // box visuals
    if (this.boxMesh.visible) {
      this.boxMesh.position.copy(cb.pos);
      this.boxMesh.position.y = cb.state === 'carried' ? cb.pos.y + 0.4 : 0.7 + Math.sin(t * 2.4) * 0.12;
      this.boxMesh.rotation.y = t * 1.4;
    }

    // station cashout timers
    this.hotStation = null;
    for (const s of this.stations) {
      if (!s.active) continue;
      this.hotStation = s;
      s.progress += dt;
      if (s.progress >= MATCH.cashoutTime) {
        s.active = false;
        const owner = s.owner;
        s.owner = null;
        addCash(G.match.scoring, owner, s.value);
        s.value = 0;
        s.beam.material.color.set(0xffd34d);
        s.ring.material.emissive.set(0xffd34d);
        G.announcer.say(`${G.teams[owner].name} cashed out ${'$' + MATCH.vaultValue.toLocaleString()}!`, 'cash', `bank_${owner}`);
        G.audio.play('cash');
        G.audio.play('crowd', { vol: 0.8 });
        G.hud.refreshStandings();
        // schedule next vault shortly after a bank
        if (this.cashBox.state === 'secured') {
          this.cashBox.state = 'idle';
          this.nextVaultAt = t + MATCH.nextVaultDelay * 0.4;
        }
      }
    }
  }

  dropBox(atPos) {
    const cb = this.cashBox;
    cb.state = 'dropped';
    cb.carrier = null;
    cb.pos.set(atPos.x, 0.7, atPos.z);
    this.boxMesh.visible = true;
    G.announcer.say('The cash is loose!', 'drop', 'drop');
  }

  onAgentDied(agent) {
    if (agent.carrying) {
      agent.carrying = false;
      agent.cashBox.visible = false;
      this.dropBox(agent.pos);
    }
  }

  bestStationFor(agent) {
    // prefer an already-running cashout of ours, else a free station, nearest
    let best = null, bestScore = Infinity;
    for (const s of this.stations) {
      if (s.active && s.owner !== agent.team) continue; // can't deposit into enemy cashout
      if (s.active && s.owner === agent.team) continue; // already running, nothing to deposit
      const d = agent.pos.distanceTo(s.pos);
      if (d < bestScore) { bestScore = d; best = s; }
    }
    return best;
  }

  // What can this agent interact with right now?
  findInteract(agent) {
    if (!agent.alive) return null;
    const cb = this.cashBox;
    if (agent.carrying) {
      const st = this.bestStationFor(agent);
      if (st && agent.pos.distanceTo(st.pos) < MATCH.interactRange + 1.2) {
        return { key: 'deposit', type: 'deposit', time: MATCH.depositTime, station: st, label: 'HOLD <b>E</b> TO START CASHOUT' };
      }
      return null;
    }
    if (cb.state === 'atVault' || cb.state === 'dropped') {
      if (agent.pos.distanceTo(cb.pos) < MATCH.interactRange) {
        return { key: 'pickup', type: 'pickup', time: MATCH.pickupTime, label: 'HOLD <b>E</b> TO GRAB THE CASH' };
      }
    }
    for (const s of this.stations) {
      if (s.active && s.owner !== agent.team && agent.pos.distanceTo(s.pos) < MATCH.interactRange + 0.8) {
        return { key: 'steal' + s.key, type: 'steal', time: MATCH.stealTime, station: s, label: 'HOLD <b>E</b> TO STEAL THE CASHOUT' };
      }
    }
    return null;
  }

  completeInteract(agent, target) {
    const cb = this.cashBox;
    if (target.type === 'pickup' && (cb.state === 'atVault' || cb.state === 'dropped')) {
      cb.state = 'carried';
      cb.carrier = agent;
      agent.carrying = true;
      agent.cashBox.visible = true;
      this.boxMesh.visible = false;
      this.vaultMesh.visible = false;
      G.audio.play('pickup');
      G.announcer.say(`${G.teams[agent.team].name} have the cash!`, 'pickup', `cash_${agent.team}`);
      if (agent.isPlayer) G.hud.setCarrying(true);
    } else if (target.type === 'deposit' && agent.carrying) {
      const s = target.station;
      agent.carrying = false;
      agent.cashBox.visible = false;
      cb.state = 'secured';
      cb.carrier = null;
      s.active = true;
      s.owner = agent.team;
      s.progress = 0;
      s.value = cb.value;
      G.audio.play('deposit');
      G.announcer.say(`${G.teams[agent.team].name} have started a cashout!`, 'cashout', `cashout_${agent.team}`);
      G.audio.play('crowd', { vol: 0.5 });
      if (agent.isPlayer) G.hud.setCarrying(false);
    } else if (target.type === 'steal') {
      const s = target.station;
      if (s.active && s.owner !== agent.team) {
        const prev = s.owner;
        s.owner = agent.team;
        G.audio.play('steal');
        G.announcer.say(`${G.teams[agent.team].name} stole the cashout from ${G.teams[prev].name}!`, 'steal', 'steal');
      }
    }
  }

  // markers for HUD (world-space objective indicators) — reuses objects, no per-frame allocs
  getMarkers() {
    if (!this._markerBuf) {
      this._markerBuf = [];
      for (let i = 0; i < 6; i++) this._markerBuf.push({ pos: null, icon: '', label: '', color: '', sub: '' });
    }
    const out = [];
    const cb = this.cashBox;
    const take = () => this._markerBuf[out.length];
    if (cb.state === 'atVault' || cb.state === 'dropped') {
      const m = take();
      m.pos = cb.pos; m.icon = '💰'; m.label = cb.state === 'dropped' ? 'CASH DROPPED' : 'VAULT'; m.color = '#ffd34d'; m.sub = '';
      out.push(m);
    }
    for (const s of this.stations) {
      if (s.active) {
        const m = take();
        m.pos = s.pos; m.icon = '🏦'; m.label = `CASHOUT ${s.key}`;
        m.color = G.teams[s.owner].css; m.sub = `${Math.ceil(MATCH.cashoutTime - s.progress)}s`;
        out.push(m);
      } else if (G.player?.carrying) {
        const m = take();
        m.pos = s.pos; m.icon = '⬇️'; m.label = `DEPOSIT ${s.key}`; m.color = '#2ee6ff'; m.sub = '';
        out.push(m);
      }
    }
    return out;
  }
}
