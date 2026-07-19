import { G } from './state.js';
import { CLASSES, TEAMS } from './config.js';
import { el } from './utils.js';
import { standings } from './core/scoring.js';
import { formatCash } from './utils.js';

export class Menus {
  constructor() {
    this.selectedClass = 'medium';
    this.buildClassCards();
    this.buildTicker();
    this.bind();
  }

  buildTicker() {
    const items = TEAMS.map(t => t.name).join(' ★ ');
    el('ticker-inner').textContent = '☆ ' + items + ' ☆ ' + items + ' ☆ ' + items + ' ☆ ' + items;
  }

  buildClassCards() {
    const wrap = el('classcards');
    wrap.innerHTML = '';
    for (const key of ['light', 'medium', 'heavy']) {
      const c = CLASSES[key];
      const card = document.createElement('div');
      card.className = 'classcard' + (key === this.selectedClass ? ' sel' : '');
      card.dataset.class = key;
      card.innerHTML = `
        <h3>${c.name}</h3>
        <div class="cc-tag">${c.tag}</div>
        ${Object.entries(c.bars).map(([k, v]) => `
          <div class="cc-row"><span>${k}</span></div>
          <div class="cc-bar"><i style="width:${v * 100}%"></i></div>`).join('')}
        <div class="cc-wep">🔫 ${({ smg: 'XP-54 SMG', rifle: 'AKM RIFLE', lmg: 'M60 LMG' })[c.weapon]}</div>
        <div class="cc-wep" style="color:#8f7bd8">${c.nades}× FRAG GRENADE</div>`;
      card.onclick = () => {
        this.selectedClass = key;
        wrap.querySelectorAll('.classcard').forEach(x => x.classList.toggle('sel', x.dataset.class === key));
      };
      wrap.appendChild(card);
    }
  }

  bind() {
    el('btn-play').onclick = () => {
      // first user gesture: create the AudioContext and start loading voice lines
      G.audio.init();
      G.audio.resume();
      G.voice?.load();
      el('menu-home').classList.add('hidden');
      el('menu-class').classList.remove('hidden');
    };
    el('btn-back').onclick = () => {
      el('menu-class').classList.add('hidden');
      el('menu-home').classList.remove('hidden');
    };
    el('btn-deploy').onclick = () => G.game.startMatch(this.selectedClass);
    el('btn-resume').onclick = () => G.game.resume();
    el('btn-quit').onclick = () => G.game.quitToMenu();
    el('btn-again').onclick = () => {
      el('endscreen').classList.add('hidden');
      el('menu').classList.remove('hidden');
      el('menu-class').classList.remove('hidden');
      el('menu-home').classList.add('hidden');
    };
    el('opt-sound').onchange = (e) => { G.options.sound = e.target.checked; };
    el('opt-voice').onchange = (e) => { G.options.voice = e.target.checked; if (!e.target.checked) window.speechSynthesis?.cancel(); };
  }

  showMenu() {
    el('menu').classList.remove('hidden');
    el('menu-home').classList.remove('hidden');
    el('menu-class').classList.add('hidden');
    el('endscreen').classList.add('hidden');
    el('pause').classList.add('hidden');
  }

  hideAll() {
    el('menu').classList.add('hidden');
    el('pause').classList.add('hidden');
    el('endscreen').classList.add('hidden');
  }

  showPause(on) { el('pause').classList.toggle('hidden', !on); }

  showEnd() {
    const list = standings(G.match.scoring);
    const winner = list[0];
    el('endscreen').classList.remove('hidden');
    el('end-title').textContent = winner.id === G.player.team ? 'VICTORY!' : 'MATCH OVER';
    el('end-sub').textContent = `${G.teams[winner.id].name} TAKE THE GRAND PRIZE`;
    el('end-sub').style.color = G.teams[winner.id].css;
    const pod = el('podium');
    pod.innerHTML = '';
    list.forEach((t, i) => {
      const row = document.createElement('div');
      row.className = 'podium-row' + (i === 0 ? ' first' : '') + (t.id === G.player.team ? ' me' : '');
      row.style.borderLeftColor = G.teams[t.id].css;
      const medal = ['🥇', '🥈', '🥉', '4th'][i];
      row.innerHTML = `<span>${medal}</span><span>${G.teams[t.id].name}</span><span class="pr-cash">${formatCash(t.cash)}</span>`;
      pod.appendChild(row);
    });
  }
}
