import * as THREE from 'three';
import { G } from './state.js';
import { TEAMS, TEAM_SIZE, PLAYER_TEAM, CLASSES, MATCH, CHUNK } from './config.js';
import { Player } from './player.js';
import { Bot, BOT_NAMES } from './bot.js';
import { Objectives } from './objectives.js';
import { updateGrenades, clearGrenades } from './weapons.js';
import { createMatchState, addKill, finishMatch, standings } from './core/scoring.js';
import { formatCash, pick, el } from './utils.js';

export class Game {
  constructor() {
    this.state = 'menu'; // menu | countdown | playing | ended
    this.pendingClass = CLASSES.medium;
    this.firstBlood = false;
  }

  isPlaying() {
    return this.state === 'playing' && !G.paused && !G.match?.over;
  }

  // ---------------- match lifecycle ----------------
  startMatch(classKey) {
    this.pendingClass = CLASSES[classKey];
    G.menus.hideAll();
    G.audio.init();
    G.audio.resume();
    G.voice?.load();
    window.speechSynthesis?.cancel();

    // reset world state
    clearGrenades();
    G.chunks.reset();
    G.nav.rebuild();
    for (const a of G.agents) a.dispose();
    G.agents.length = 0;

    // scoring
    G.match = {
      scoring: createMatchState(TEAMS.map(t => t.id)),
      timeLeft: MATCH.duration,
      over: false,
    };
    this.firstBlood = false;

    // objectives (fresh)
    if (!G.objectives) G.objectives = new Objectives();
    G.objectives.reset();

    // ---- create agents ----
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    let nameIdx = 0;
    for (const team of TEAMS) {
      for (let slot = 0; slot < TEAM_SIZE; slot++) {
        let agent;
        const classKeys = Object.keys(CLASSES);
        if (team.id === PLAYER_TEAM && slot === 0) {
          agent = new Player({ name: 'YOU', team: team.id, classDef: this.pendingClass });
          G.player = agent;
        } else {
          const cls = CLASSES[pick(classKeys)];
          agent = new Bot({ name: names[nameIdx++ % names.length], team: team.id, classDef: cls });
        }
        agent.slot = slot;
        G.agents.push(agent);
        agent.spawnAt(G.arena.spawns[team.id][slot]);
        agent.yaw = Math.atan2(-(0 - agent.body.position.x), -(0 - agent.body.position.z)); // face center
      }
    }

    // hud
    G.hud.setupMatch();
    G.hud.show();
    G.hud.refreshStandings();

    // lock pointer & countdown
    G.canvas.requestPointerLock();
    this.state = 'countdown';
    this.countdownT = MATCH.countdown;
    this._cdLast = MATCH.countdown + 1;
    G.announcer.say('Welcome to the Grand Showdown! Four teams. One prize. Total destruction!', 'intro', 'intro');
    G.audio.play('crowd', { vol: 0.7 });
  }

  endMatch() {
    if (G.match.over) return;
    finishMatch(G.match.scoring);
    G.match.over = true;
    this.state = 'ended';
    const win = standings(G.match.scoring)[0];
    G.announcer.say(`That's the match! ${TEAMS[win.id].name} take home ${formatCash(win.cash)}!`, 'end', `end_${win.id}`);
    G.audio.play('whistle');
    G.audio.play('crowd', { vol: 1 });
    document.exitPointerLock?.();
    setTimeout(() => G.menus.showEnd(), 2200);
  }

  quitToMenu() {
    this.state = 'menu';
    G.paused = false;
    document.exitPointerLock?.();
    clearGrenades();
    for (const a of G.agents) a.dispose();
    G.agents.length = 0;
    G.player = null;
    G.hud.hide();
    G.menus.showMenu();
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    G.paused = true;
    G.menus.showPause(true);
  }

  resume() {
    G.paused = false;
    G.menus.showPause(false);
    G.canvas.requestPointerLock();
  }

  queueClassSwap(key) {
    this.pendingClass = CLASSES[key];
    G.hud.showRespawn(true, this._killerText || '', Math.max(0, G.player.respawnAt - G.time));
  }

  // ---------------- combat events ----------------
  onKill(attacker, victim) {
    // cash box drop
    G.objectives.onAgentDied(victim);

    if (attacker) {
      addKill(G.match.scoring, attacker.team, MATCH.killReward);
      G.hud.refreshStandings();
      const aCol = TEAMS[attacker.team].css, vCol = TEAMS[victim.team].css;
      G.hud.killfeed(`<b style="color:${aCol}">${attacker.name}</b> ▸ <b style="color:${vCol}">${victim.name}</b>`);
      if (!this.firstBlood) {
        this.firstBlood = true;
        G.announcer.say(`First blood for ${TEAMS[attacker.team].name}!`, 'firstblood', `fb_${attacker.team}`);
      }
      if (attacker.isPlayer) {
        G.audio.play('kill');
        G.audio.play('crowd', { vol: 0.35 });
      }
      if (victim.isPlayer) {
        this._killerText = `eliminated by ${attacker.name} (${TEAMS[attacker.team].name})`;
      }
    } else {
      G.hud.killfeed(`<b style="color:${TEAMS[victim.team].css}">${victim.name}</b> flatlined`);
      if (victim.isPlayer) this._killerText = 'you eliminated yourself. impressive.';
    }
    if (victim.isPlayer) G.hud.setCarrying(false);
  }

  // ---------------- frame ----------------
  update(dt) {
    if (this.state === 'menu' || this.state === 'ended') return;
    if (G.paused) return;

    // countdown
    if (this.state === 'countdown') {
      this.countdownT -= dt;
      const c = Math.ceil(this.countdownT);
      if (c !== this._cdLast && c > 0) {
        this._cdLast = c;
        G.hud.announce(String(c), '#2ee6ff');
        G.audio.play('countdown');
      }
      if (this.countdownT <= 0) {
        this.state = 'playing';
        G.announcer.say('GO!', 'go', 'go');
        G.audio.play('go');
      }
    } else if (!G.match.over) {
      G.match.timeLeft -= dt;
      if (G.match.timeLeft <= 60 && !this._warned60) {
        this._warned60 = true;
        G.announcer.say('One minute left! Make it count!', '60s', 'minute');
      }
      if (G.match.timeLeft <= 0) this.endMatch();
    }

    const playing = this.isPlaying();

    // agents
    for (const a of G.agents) {
      if (a.alive && playing) a.update(dt);
      else if (a.alive) { a.updateGrounded?.(); a.syncAvatar?.(dt); }

      // respawns
      if (!a.alive && !G.match.over && G.time >= a.respawnAt) {
        if (a.isPlayer) {
          a.setClass(this.pendingClass);
          G.hud.refreshHealth();
          G.hud.refreshAmmo();
          G.hud.refreshNades();
          el('classname').textContent = a.classDef.name + ' BUILD';
          el('weaponname').textContent = a.weapon.name;
        }
        a.spawnAt(G.arena.spawns[a.team][a.slot]);
        if (a.isPlayer) G.hud.showRespawn(false);
      }
    }

    // player respawn overlay
    if (G.player && !G.player.alive && !G.match.over) {
      G.hud.showRespawn(true, this._killerText || '', Math.max(0, G.player.respawnAt - G.time));
    }

    if (playing) {
      updateGrenades(dt);
      G.objectives.update(dt);
      G.chunks.update(dt);
    }

    G.hud.update(dt);
  }
}
