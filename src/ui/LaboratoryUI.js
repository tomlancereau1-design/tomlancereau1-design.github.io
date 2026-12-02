import { esc, fmtRate, costHtml, resultToast } from './UIKit.js';

/** Section Laboratoire : bâtiments (niveau, coût, production, amélioration) + aperçu de la production. */
export class LaboratoryUI {
  constructor(game, ui) { this.id = 'lab'; this.game = game; this.ui = ui; this.live = false; }

  mount(root) {
    this.root = root;
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-up]');
      if (b) resultToast(this.game.buildings.upgrade(b.dataset.up), 'Bâtiment amélioré');
      const go = e.target.closest('[data-go]'); if (go) this.ui.nav.go(go.dataset.go);
    });
  }

  effectText(b, level) {
    const g = this.game, e = b.effect;
    if (level <= 0) return 'Non construit';
    if (e.type === 'production') {
      const p = g.buildings.production(b.id, level);
      const out = Object.entries(p.produce).map(([r, v]) => `+${fmtRate(v)} ${g.resources.getDef(r).icon}`).join(' ');
      const inn = Object.entries(p.consume).map(([r, v]) => `-${fmtRate(v)} ${g.resources.getDef(r).icon}`).join(' ');
      return [out, inn].filter(Boolean).join(' · ');
    }
    if (e.type === 'incubator') return `${Math.floor(g.buildings.effectValue(b.id, 'slots', level))} emplacement(s) · vitesse x${g.buildings.effectValue(b.id, 'speed', level).toFixed(2)}`;
    if (e.type === 'research') return `Vitesse de recherche x${g.buildings.effectValue(b.id, 'speed', level).toFixed(2)}`;
    if (e.type === 'sequencer') return `+${Math.round(g.buildings.effectValue(b.id, 'successBonus', level) * 100)}% de réussite des hybridations`;
    if (e.type === 'mutation') return `${Math.floor(g.buildings.effectValue(b.id, 'slots', level))} mutation(s) / créature · +${Math.round(g.buildings.effectValue(b.id, 'rareBonus', level) * 100)}% mutation rare`;
    if (e.type === 'cloning') return `Coût du clonage x${Math.max(g.config.cloning.minMult, g.buildings.effectValue(b.id, 'costMult', level)).toFixed(2)}`;
    return '';
  }

  render() {
    const g = this.game;
    const cards = Object.values(g.data.buildings).map((b) => {
      const lv = g.buildings.level(b.id), cost = g.buildings.cost(b.id), chk = g.buildings.canUpgrade(b.id);
      const next = lv < b.maxLevel ? this.effectText(b, lv + 1) : '';
      return `<article class="card building">
        <header><span class="big">${b.icon}</span><div><h3>${esc(b.name)}</h3><small>Niveau ${lv} / ${b.maxLevel}</small></div></header>
        <p>${esc(b.description)}</p>
        <p class="effect">Actuel : <b>${this.effectText(b, lv)}</b></p>
        ${next ? `<p class="effect dim">Niveau suivant : ${next}</p>` : ''}
        ${b.effect.milestones ? `<ul class="miles">${b.effect.milestones.map((m) => `<li class="${lv >= m.level ? 'ok' : 'dim'}">${lv >= m.level ? '✔' : '🔒'} Niv ${m.level} : ${esc(m.text)}</li>`).join('')}</ul>` : ''}
        <footer>${cost ? costHtml(g, cost) : ''}
          <button class="btn primary" data-up="${b.id}" ${chk.ok ? '' : 'disabled'}>${lv === 0 ? 'Construire' : lv >= b.maxLevel ? 'Max' : 'Améliorer'}</button>
          ${b.effect.type === 'incubator' && lv ? '<button class="btn" data-go="collection">Ouvrir</button>' : ''}
          ${['sequencer'].includes(b.effect.type) && lv ? '<button class="btn" data-go="fusion">Ouvrir</button>' : ''}
          ${['mutation', 'cloning'].includes(b.effect.type) && lv ? '<button class="btn" data-go="ateliers">Ouvrir</button>' : ''}
          ${b.effect.type === 'research' && lv ? '<button class="btn" data-go="upgrades">Ouvrir</button>' : ''}</footer></article>`;
    }).join('');
    const rates = g.resources.getRates();
    const summary = g.config.resources.map((r) => `<div class="stat-pill">${r.icon} ${r.name}<b>${fmtRate(rates[r.id].net)}</b></div>`).join('');
    this.root.innerHTML = `<h1>Laboratoire</h1>
      <div class="panel hint-box"><b>💡 Comment obtenir des ressources ?</b><ul>
        <li><b>ADN / biomasse</b> : produits en continu par vos bâtiments (même hors ligne) — améliorez-les.</li>
        <li><b>Donjons</b> : les ennemis et boss lâchent ressources, <b>fragments de gènes</b> et gènes.</li>
        <li><b>Fusion 🔀</b> : combinez 3 gènes pour en obtenir un de niveau supérieur.</li></ul></div>
      <div class="pills">${summary}</div><div class="grid">${cards}</div>`;
  }
}
