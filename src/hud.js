import * as THREE from 'three';
import { G } from './state.js';
import { MATCH } from './config.js';
import { el, formatTime, formatCash, worldToScreen, clamp } from './utils.js';
import { standings } from './core/scoring.js';
import { raycast } from './physics.js';

const _v = new THREE.Vector3();
const _npDir = new THREE.Vector3();
const _npTo = new THREE.Vector3();

export class HUD {
  constructor() {
    this.root = el('hud');
    this.markerPool = [];
    this.hitT = 0;
    el('standings').innerHTML = '';
    this.standingRows = new Map();
  }

  show() { this.root.classList.remove('hidden'); }
  hide() { this.root.classList.add('hidden'); }

  setupMatch() {
    el('standings').innerHTML = '';
    this.standingRows.clear();
    el('killfeed').innerHTML = '';
    // station widgets
    const sw = el('stations');
    sw.innerHTML = '';
    this._stationEls = new Map();
    for (const s of G.arena.stations) {
      const div = document.createElement('div');
      div.className = 'station-widget';
      div.id = 'sw-' + s.key;
      div.innerHTML = `<div class="sw-name">STATION ${s.key}</div><div class="sw-bar"><i></i></div><div class="sw-time"></div>`;
      sw.appendChild(div);
      this._stationEls.set(s.key, { root: div, bar: div.querySelector('.sw-bar i'), time: div.querySelector('.sw-time') });
    }
    this._lastClock = '';
    this._stationTick = 0;
    this.refreshStandings();
    this.refreshHealth();
    this.refreshAmmo();
    this.refreshNades();
    this.setCarrying(false);
    el('classname').textContent = G.player.classDef.name + ' BUILD';
    el('weaponname').textContent = G.player.weapon.name;
  }

  refreshStandings() {
    const list = standings(G.match.scoring);
    list.forEach((t, i) => {
      let row = this.standingRows.get(t.id);
      if (!row) {
        row = document.createElement('div');
        row.className = 'standing-row';
        row.innerHTML = `<span class="sr-rank"></span><span class="sr-name"></span><span class="sr-cash"></span>`;
        el('standings').appendChild(row);
        this.standingRows.set(t.id, row);
      }
      row.style.borderLeftColor = G.teams[t.id].css;
      row.classList.toggle('me', t.id === G.player.team);
      row.querySelector('.sr-rank').textContent = i + 1;
      row.querySelector('.sr-name').textContent = G.teams[t.id].name;
      row.querySelector('.sr-cash').textContent = formatCash(t.cash);
      // keep DOM order matching rank
      el('standings').appendChild(row);
    });
  }

  refreshHealth() {
    const p = G.player;
    const f = clamp(p.hp / p.maxHp, 0, 1);
    el('healthbar').style.width = (f * 100).toFixed(1) + '%';
    el('healthbar').classList.toggle('hurt', f < 0.35);
    el('healthnum').textContent = Math.max(0, Math.ceil(p.hp));
    el('lowhp').style.opacity = f < 0.3 ? (0.5 + Math.sin(G.time * 6) * 0.3) : 0;
  }

  refreshAmmo() {
    const ws = G.player.weaponState;
    el('mag').textContent = ws.reloading > 0 ? '--' : ws.mag;
    el('reserve').textContent = '/ ' + ws.reserve;
  }

  refreshNades() {
    el('nades').textContent = '◆ '.repeat(G.player.weaponState.nades).trim() || '·';
  }

  setCarrying(on) {
    el('carrying').classList.toggle('hidden', !on);
  }

  damageFlash() {
    const v = el('vignette');
    v.classList.remove('hit');
    void v.offsetWidth;
    v.classList.add('hit');
    clearTimeout(this._vt);
    this._vt = setTimeout(() => v.classList.remove('hit'), 130);
  }

  hitmarker(kind) {
    const h = el('hitmarker');
    h.classList.remove('pop', 'kill');
    void h.offsetWidth;
    h.classList.add('pop');
    if (kind === 'kill') h.classList.add('kill');
  }

  killfeed(text, color = '#fff') {
    const kf = el('killfeed');
    const row = document.createElement('div');
    row.className = 'kf-row';
    row.innerHTML = text;
    kf.appendChild(row);
    while (kf.children.length > 5) kf.removeChild(kf.firstChild);
    setTimeout(() => row.remove(), 6000);
  }

  showInteract(label) {
    const box = el('interact');
    if (!label) {
      box.classList.add('hidden');
      this.interactProgress(0);
      return;
    }
    box.classList.remove('hidden');
    el('interactlabel').innerHTML = label;
  }
  interactProgress(f) {
    el('interactbar').style.width = clamp(f, 0, 1) * 100 + '%';
  }

  showRespawn(show, killerText = '', timeLeft = 0) {
    const rs = el('respawn');
    rs.classList.toggle('hidden', !show);
    if (show) {
      el('rs-killer').textContent = killerText;
      el('rs-timer').textContent = Math.ceil(timeLeft);
      el('rs-class').textContent = 'DEPLOYING AS: ' + G.game.pendingClass.name;
    }
  }

  announce(text, color = '#fff') {
    const an = el('announcer');
    const line = document.createElement('div');
    line.className = 'an-line';
    line.style.color = color;
    line.textContent = text;
    an.innerHTML = '';
    an.appendChild(line);
    clearTimeout(this._at);
    this._at = setTimeout(() => { an.innerHTML = ''; }, 4200);
  }

  update(dt) {
    // clock — only touch DOM when the displayed second changes
    const clockText = formatTime(G.match.timeLeft);
    if (clockText !== this._lastClock) {
      this._lastClock = clockText;
      const mc = el('matchclock');
      mc.textContent = clockText;
      mc.classList.toggle('late', G.match.timeLeft < 60);
    }

    // crosshair spread feedback
    const p = G.player;
    const spread = 4 + (p.ads ? -2 : 0) + Math.hypot(p.body.velocity.x, p.body.velocity.z) * 0.5;
    el('crosshair').style.setProperty('--sp', clamp(spread, 2, 14) + 'px');
    el('crosshair').style.opacity = p.adsF > 0.7 ? 0.4 : 1;

    // station widgets at 10 Hz
    this._stationTick -= dt;
    if (this._stationTick <= 0) {
      this._stationTick = 0.1;
      for (const s of G.arena.stations) {
        const w = this._stationEls?.get(s.key);
        if (!w) continue;
        w.root.classList.toggle('active', s.active);
        if (s.active) {
          w.bar.style.width = (s.progress / MATCH.cashoutTime) * 100 + '%';
          w.bar.style.background = G.teams[s.owner].css;
          const txt = Math.ceil(MATCH.cashoutTime - s.progress) + 's · ' + G.teams[s.owner].name;
          if (w.time.textContent !== txt) w.time.textContent = txt;
          w.time.style.color = G.teams[s.owner].css;
        } else {
          w.bar.style.width = '0%';
          if (w.time.textContent !== 'IDLE') w.time.textContent = 'IDLE';
          w.time.style.color = '#8f7bd8';
        }
      }
    }

    // enemy nameplate under crosshair (15 Hz)
    this._npTick = (this._npTick ?? 0) - dt;
    if (this._npTick <= 0) {
      this._npTick = 1 / 15;
      this.updateNameplate();
    }

    // objective markers
    this.updateMarkers();
  }

  updateNameplate() {
    const np = el('nameplate');
    if (!G.player?.alive || !G.game.isPlaying()) {
      np.classList.add('hidden');
      el('crosshair').classList.remove('enemy');
      return;
    }
    const cam = G.camera;
    _npDir.set(0, 0, -1).applyQuaternion(cam.quaternion);
    _npTo.copy(cam.position).addScaledVector(_npDir, 55);
    const hit = raycast(G.world, cam.position, _npTo, { hitAgents: true, skipBody: G.player.body });
    const agent = hit.hasHit && hit.body.agent;
    if (agent && agent.alive && agent.team !== G.player.team && hit.distance < 50) {
      np.classList.remove('hidden');
      const name = el('np-name');
      name.textContent = agent.name + ' · ' + G.teams[agent.team].name;
      name.style.color = G.teams[agent.team].css;
      const hp = el('np-hp');
      hp.style.width = clamp(agent.hp / agent.maxHp, 0, 1) * 100 + '%';
      hp.style.background = G.teams[agent.team].css;
      el('crosshair').classList.add('enemy');
    } else {
      np.classList.add('hidden');
      el('crosshair').classList.remove('enemy');
    }
  }

  updateMarkers() {
    const markers = G.objectives ? G.objectives.getMarkers() : [];
    const layer = el('markers');
    // grow pool
    while (this.markerPool.length < markers.length) {
      const d = document.createElement('div');
      d.className = 'marker';
      d.innerHTML = '<span class="mk-icon"></span><span class="mk-label"></span><span class="mk-dist"></span>';
      layer.appendChild(d);
      this.markerPool.push(d);
    }
    for (let i = 0; i < this.markerPool.length; i++) {
      const div = this.markerPool[i];
      if (i >= markers.length) { div.style.display = 'none'; continue; }
      const m = markers[i];
      _v.set(m.pos.x, (m.pos.y ?? 1) + 2.2, m.pos.z);
      const s = worldToScreen(_v, G.camera);
      if (s.behind) { div.style.display = 'none'; continue; }
      const dist = Math.round(_v.distanceTo(G.camera.position));
      div.style.display = 'block';
      div.style.left = s.x + 'px';
      div.style.top = s.y + 'px';
      div.style.color = m.color;
      div.style.opacity = dist < 6 ? 0.35 : 1;
      div.querySelector('.mk-icon').textContent = m.icon;
      div.querySelector('.mk-label').textContent = m.label;
      div.querySelector('.mk-dist').textContent = (m.sub ? m.sub + ' · ' : '') + dist + 'm';
    }
  }
}

// Announcer: text banner + pre-rendered voice line (speechSynthesis fallback)
export class Announcer {
  constructor() { this.lastSay = new Map(); }
  say(text, kind = 'generic', voiceKey = null) {
    // throttle repeated kinds
    const last = this.lastSay.get(kind) ?? -99;
    if (G.time - last < 2.5) return;
    this.lastSay.set(kind, G.time);
    G.hud.announce(text, '#ffd34d');
    if (!G.options.voice) return;
    const played = voiceKey && G.voice?.play(voiceKey);
    if (!played) G.audio.speak(text.replace(/THE /i, 'the '));
  }
}
