import { esc, fmtTime, costHtml, resultToast } from './UIKit.js';

/** Section Améliorations : arbre de recherche (prérequis, coût, durée, effets). */
export class ResearchUI {
  constructor(game, ui) { this.id = 'upgrades'; this.game = game; this.ui = ui; this.live = true; }

  mount(root) {
    this.root = root;
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-start]');
      if (t) { resultToast(this.game.research.start(t.dataset.start), 'Recherche lancée'); this.ui.nav.refresh(); }
    });
  }

  render() {
    const g = this.game, R = g.research, defs = Object.values(g.data.research);
    const active = R.active;
    const banner = active ? `<div class="panel">🔬 En cours : <b>${esc(g.data.research[active.id].name)}</b> <span class="bar"><i style="width:${R.progress() * 100}%"></i></span> ${fmtTime((active.endsAt - Date.now()) / 1000)}</div>` : '<div class="panel dim">Aucune recherche en cours.</div>';
    const cols = Math.max(...defs.map((d) => d.pos?.col ?? 0)) + 1;
    const nodes = defs.map((d) => {
      const st = R.status(d.id), can = R.canStart(d.id);
      const label = { done: '✔ Terminé', active: '⏳ En cours', locked: '🔒 ' + (st.reason || ''), available: '' }[st.state];
      return `<div class="node ${st.state}" style="grid-column:${(d.pos?.col ?? 0) + 1};grid-row:${(d.pos?.row ?? 0) + 1}"><h4>${d.icon} ${esc(d.name)}</h4><small>${esc(d.description)}</small>
        ${st.state === 'done' ? '' : `<div>${costHtml(g, d.cost)} · ⏱ ${fmtTime(R.duration(d.id))}</div>`}<small class="dim">${label}</small>
        ${st.state === 'available' ? `<button class="btn sm primary" data-start="${d.id}" ${can.ok ? '' : 'disabled'} title="${can.reason || ''}">Rechercher</button>` : ''}</div>`;
    }).join('');
    this.root.innerHTML = `<h1>Améliorations</h1>${banner}<div class="tree" style="grid-template-columns:repeat(${cols},minmax(190px,1fr))">${nodes}</div>`;
  }
}
