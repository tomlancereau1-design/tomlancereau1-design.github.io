import { esc, costHtml, portrait, resultToast, modal } from './UIKit.js';

/** Section Ateliers : Chambre de mutation (mutations aléatoires) et Chambre de clonage. */
export class AteliersUI {
  constructor(game, ui) { this.id = 'ateliers'; this.game = game; this.ui = ui; this.sel = null; this.opt = { genes: false, evolved: false }; this.live = false; }

  mount(root) {
    this.root = root;
    root.addEventListener('change', (e) => { if (e.target.dataset.opt) { this.opt[e.target.dataset.opt] = e.target.checked; this.ui.nav.refresh(); } });
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]'); if (!t) return;
      const g = this.game, d = t.dataset;
      if (d.act === 'pick') this.sel = d.id;
      if (d.act === 'mutate') {
        const r = g.mutation.mutate(d.id);
        if (!r.ok) resultToast(r);
        else modal({ title: { rare: '✨ Mutation rare !', stat: '🧬 Mutation réussie', fail: '✘ Mutation ratée' }[r.outcome], html: `<p>${esc(r.label)}</p>` });
      }
      if (d.act === 'clone') {
        const r = g.cloning.clone(d.id, this.opt);
        resultToast(r, r.ok ? `Clone créé : ${r.creature.name}${r.genes ? ` (${r.genes} gène(s) copié(s))` : ''}` : '');
      }
      this.ui.nav.refresh();
    });
  }

  lock(title, steps) {
    return `<section class="panel"><h3>${title}</h3>${steps.map(([ok, txt]) => `<p class="${ok ? 'ok' : 'lack'}">${ok ? '✔' : '✘'} ${txt}</p>`).join('')}</section>`;
  }

  mutationPanel(c) {
    const g = this.game, M = g.mutation;
    if (!M.unlocked()) return this.lock('☣️ Chambre de mutation', [[g.buildings.level('mutation_chamber') > 0, 'Construire la <b>Chambre de mutation</b> (Laboratoire)'], [g.research.hasFlag('mutation'), 'Rechercher <b>Mutation aléatoire</b> (Améliorations)']]);
    const chk = M.canMutate(c.uid), max = M.maxMutations();
    const rare = M.pool().map((d) => esc(d.name)).join(', ') || '—';
    const muts = c.mutations.map((m) => `<li class="${m.rare ? 'ok' : ''}">${m.rare ? '✨ ' : ''}${esc(m.name)}</li>`).join('') || '<li class="dim">Aucune mutation</li>';
    return `<section class="panel"><h3>☣️ Chambre de mutation <small>niv ${M.lvl}</small></h3>
      <p>Créature : <b>${esc(c.name)}</b> — mutations <b>${c.mutations.length}/${max}</b></p><ul class="mut-list">${muts}</ul>
      <p class="dim"><small>Échec ${Math.round(M.failChance() * 100)}% · mutation rare ${Math.round(M.rareChance() * 100)}% (gène mutant ajouté à l'inventaire) · sinon bonus de statistique permanent.<br>Mutations rares possibles : ${rare}.</small></p>
      <div class="row">${costHtml(g, M.cost(c))}<button class="btn primary" data-act="mutate" data-id="${c.uid}" ${chk.ok ? '' : 'disabled'} title="${esc(chk.reason || '')}">Tenter une mutation</button></div>
      ${!chk.ok ? `<small class="lack">${esc(chk.reason)}</small>` : ''}</section>`;
  }

  clonePanel(c) {
    const g = this.game, C = g.cloning;
    if (!C.unlocked()) return this.lock('🫧 Chambre de clonage', [[g.buildings.level('cloning_chamber') > 0, 'Construire la <b>Chambre de clonage</b> (Laboratoire)'], [g.research.hasFlag('cloning'), 'Rechercher <b>Clonage</b> (Améliorations)']]);
    const opt = { genes: C.can('clone_genes') && this.opt.genes, evolved: C.can('clone_evolved') && this.opt.evolved };
    const chk = C.canClone(c.uid, opt), p = C.plan(c.uid, opt);
    const box = (key, ok, label, lockTxt) => `<label class="${ok ? '' : 'dim'}"><input type="checkbox" data-opt="${key}" ${this.opt[key] && ok ? 'checked' : ''} ${ok ? '' : 'disabled'}> ${label}${ok ? '' : ` <small>(🔒 ${lockTxt})</small>`}</label>`;
    return `<section class="panel"><h3>🫧 Chambre de clonage <small>niv ${C.lvl}</small></h3>
      <p>Original : <b>${esc(c.name)}</b> (${esc(g.data.species[c.speciesId].name)}, ${esc(c.stageDef(g.config).name)} niv ${c.level})</p>
      <div>${box('genes', C.can('clone_genes'), `Copier les gènes de base (${C.copyable(c).length})`, 'recherche « Conservation génétique » + chambre niv. 4')}</div>
      <div>${box('evolved', C.can('clone_evolved'), 'Cloner le stade évolué', 'recherche « Clonage évolutif » + chambre niv. 7')}</div>
      <p class="dim"><small>Résultat : ${esc(g.config.stages.find((s) => s.id === p.stage).name)} niv ${p.level}${p.genes.length ? ` avec ${p.genes.length} gène(s) niv 1` : ' sans gène'} · mutations non copiées · gènes mutants/hybrides non copiables.</small></p>
      <div class="row">${costHtml(g, p.cost)}<button class="btn primary" data-act="clone" data-id="${c.uid}" ${chk.ok ? '' : 'disabled'} title="${esc(chk.reason || '')}">Cloner</button></div></section>`;
  }

  render() {
    const g = this.game;
    if (!g.state.getCreature(this.sel)) this.sel = g.state.squad[0] || g.state.creatures[0]?.uid;
    const c = g.state.getCreature(this.sel);
    if (!c) { this.root.innerHTML = '<h1>Ateliers</h1><p class="empty">Aucune créature.</p>'; return; }
    const list = g.state.creatures.map((x) => `<button class="mini ${x.uid === c.uid ? 'active' : ''}" data-act="pick" data-id="${x.uid}">${portrait('creature', x.uid, { size: 48 })}<span>${esc(x.name)}<small>Niv ${x.level} · ${x.mutations.length} mut.</small></span></button>`).join('');
    this.root.innerHTML = `<h1>Ateliers</h1><p class="hint">Mutations et clonage : choisissez une créature, puis utilisez les chambres (à construire dans le Laboratoire après recherche).</p>
      <div class="creature-list">${list}</div><div class="ateliers-grid">${this.mutationPanel(c)}${this.clonePanel(c)}</div>`;
  }
}
