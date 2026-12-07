import { esc, fmtTime, costHtml, resultToast } from './UIKit.js';

/** Section Études (laboratoire de recherche) : branches repliables, cartes compactes, filtre « disponibles », recherche en cours toujours visible. */
export class ResearchUI {
  constructor(game, ui) { this.id = 'upgrades'; this.game = game; this.ui = ui; this.live = true; this.filter = 'all'; this.closed = new Set(); }

  mount(root) {
    this.root = root;
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-start]');
      if (t) { resultToast(this.game.research.start(t.dataset.start), 'Recherche lancée'); this.ui.nav.refresh(); return; }
      const f = e.target.closest('[data-filter]');
      if (f) { this.filter = f.dataset.filter; this.ui.nav.refresh(); return; }
      const sum = e.target.closest('summary[data-branch]');
      if (sum) { const id = sum.dataset.branch; this.closed.has(id) ? this.closed.delete(id) : this.closed.add(id); }
    });
  }

  card(d) {
    const g = this.game, R = g.research, st = R.status(d.id), can = R.canStart(d.id);
    const label = { done: '✔ Terminé', active: '⏳ En cours', locked: '🔒 ' + (st.reason || 'Verrouillé'), available: '' }[st.state];
    return `<div class="node ${st.state}"><h4>${d.icon} ${esc(d.name)}</h4><small>${esc(d.description)}</small>
      ${st.state === 'done' ? '' : `<div class="nmeta">${costHtml(g, d.cost)} <span>⏱ ${fmtTime(R.duration(d.id))}</span></div>`}
      ${label ? `<small class="dim">${label}</small>` : ''}
      ${st.state === 'available' ? `<button class="btn sm primary" data-start="${d.id}" ${can.ok ? '' : 'disabled'} title="${can.reason || ''}">Rechercher</button>` : ''}</div>`;
  }

  render() {
    const g = this.game, R = g.research, all = Object.values(g.data.research);
    const active = R.active;
    const banner = active ? `<div class="panel research-now">🔬 <b>${esc(g.data.research[active.id].name)}</b> <span class="bar"><i style="width:${R.progress() * 100}%"></i></span> <small>${fmtTime((active.endsAt ? Math.max(0, (active.endsAt - Date.now()) / 1000) : 0))}</small></div>` : '';
    const chips = [['all', 'Tout'], ['available', 'Disponibles'], ['todo', 'À faire']].map(([id, n]) => `<button class="btn sm ${this.filter === id ? 'primary' : ''}" data-filter="${id}">${n}</button>`).join('');
    const branches = g.data.researchBranches || [{ id: 'base', name: 'Recherches', icon: '🧬' }];
    const sections = branches.map((b) => {
      const list = all.filter((d) => (d.branch || 'base') === b.id).sort((x, y) => (x.pos?.col ?? 0) - (y.pos?.col ?? 0) || (x.pos?.row ?? 0) - (y.pos?.row ?? 0));
      if (!list.length) return '';
      const done = list.filter((d) => R.status(d.id).state === 'done').length;
      const shown = list.filter((d) => { const s = R.status(d.id).state; return this.filter === 'all' || (this.filter === 'available' ? s === 'available' : s !== 'done'); });
      if (!shown.length) return '';
      return `<details class="branch" ${this.closed.has(b.id) ? '' : 'open'}><summary data-branch="${b.id}"><b>${b.icon} ${esc(b.name)}</b> <small>${done}/${list.length}</small><span class="bar"><i style="width:${(100 * done) / list.length}%"></i></span></summary><div class="tree">${shown.map((d) => this.card(d)).join('')}</div></details>`;
    }).join('');
    this.root.innerHTML = `<h1>Laboratoire de recherche</h1>${banner}<div class="row filters">${chips}</div>${sections || '<p class="hint">Rien à afficher.</p>'}`;
  }
}
