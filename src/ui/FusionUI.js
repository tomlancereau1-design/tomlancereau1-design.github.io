import { esc, statsText, geneEffectHtml, geneScale, resultToast, toast, costHtml, modal } from './UIKit.js';
import { passiveLines } from '../creatures/Passives.js';

/** Section Fusion : combiner 3 gènes (même niveau, même emplacement) en un gène de niveau +1. */
export class FusionUI {
  constructor(game, ui) { this.id = 'fusion'; this.game = game; this.ui = ui; this.sel = []; this.mode = 'level'; this.live = false; }

  mount(root) {
    this.root = root;
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]'); if (!t) return;
      const g = this.game, d = t.dataset, count = g.config.fusion.count;
      if (d.act === 'mode') this.mode = d.mode;
      if (d.act === 'hybrid') { const r = g.fusion.hybridize(d.id); if (r.ok) this.hybridResult(r); else resultToast(r); }
      if (d.act === 'pick') this.sel = this.sel.includes(d.uid) ? this.sel.filter((u) => u !== d.uid) : [...this.sel, d.uid].slice(0, count);
      if (d.act === 'clear') this.sel = [];
      if (d.act === 'fuse') { const r = g.fusion.fuse(this.sel[0], this.sel.slice(1)); this.done(r); if (r.ok) this.sel = []; }
      if (d.act === 'auto') { const r = g.fusion.auto(d.id, +d.level); this.done(r); this.sel = []; }
      this.ui.nav.refresh();
    });
  }

  done(r) {
    resultToast(r, `Fusion réussie : ${r.gene ? this.game.data.genes[r.gene.id].name : 'gène'} niveau ${r.level} !`);
    if (r.ok && r.gene) toast(`${this.game.data.genes[r.gene.id].name} Niv ${r.level} : ${geneEffectHtml(this.game, this.game.data.genes[r.gene.id], r.level)}`, 'info');
    if (r.ok) for (const x of r.removed) toast(`« ${x.gene} » a été retiré de ${x.creature} pour la fusion. Réinstallez-le dans Génétique.`, 'info');
  }

  line(inst) {
    const g = this.game, def = g.data.genes[inst.id], owner = g.genetics.equippedBy(inst.uid), i = this.sel.indexOf(inst.uid);
    return `<div class="gene fusable ${def.rarity} ${i >= 0 ? 'selected' : ''}" data-act="pick" data-uid="${inst.uid}"><div><b>${i === 0 ? '⭐ ' : i > 0 ? `${i + 1}. ` : ''}${esc(def.name)}</b> <small>Niv ${inst.level}/${g.genetics.maxLevel(def)}</small>
      <br><small>${geneEffectHtml(g, def, inst.level)}</small></div><div>${owner ? `<small class="tag">Sur ${esc(owner.name)}</small>` : '<small class="dim">libre</small>'}</div></div>`;
  }

  hybridResult(r) {
    const g = this.game, def = r.gene && g.data.genes[r.gene.id];
    const rem = r.removed.map((x) => `<li>« ${esc(x.gene)} » retiré de ${esc(x.creature)}</li>`).join('');
    modal({ title: r.success ? '🧬 Hybridation réussie !' : '✘ Hybridation ratée', html: r.success
      ? `<p>Nouveau gène : <b>${esc(def.name)}</b> (${esc(def.description)}).</p><p class="dim">Les deux gènes d'origine ont été consommés.</p>${rem ? `<ul>${rem}</ul>` : ''}`
      : `<p>La fusion a échoué. Perdu : <b>${esc(r.lost.join(', '))}</b>. L'autre gène est conservé.</p>${rem ? `<ul>${rem}</ul>` : ''}` });
  }

  hybridPanel() {
    const g = this.game, F = g.fusion, tier = F.hybridTier();
    if (!F.hybridUnlocked()) {
      const sq = g.buildings.level('gene_sequencer');
      return `<div class="panel"><h3>🧫 Hybridation génétique</h3><p>Combinez <b>deux gènes compatibles</b> pour tenter d'obtenir un <b>gène hybride</b>.</p>
        <p class="${sq ? 'ok' : 'lack'}">${sq ? '✔' : '✘'} Construire le <b>Séquenceur ADN</b> (Laboratoire)</p>
        <p class="${g.research.hasFlag('hybrid_fusion') ? 'ok' : 'lack'}">${g.research.hasFlag('hybrid_fusion') ? '✔' : '✘'} Rechercher <b>Fusion génétique</b> (Améliorations)</p></div>`;
    }
    const cards = F.recipes().map((r) => {
      const res = g.data.genes[r.result], locked = r.tier > tier, ing = F.pickIngredients(r), chk = F.canHybridize(r.id);
      if (locked) return `<div class="card recipe locked"><h4>🔒 ??? <small>(recette ${r.tier === 1 ? 'avancée' : 'rare'})</small></h4><small class="dim">${r.tier === 1 ? 'Recherche « Compatibilité accrue » + Séquenceur niv. 4' : 'Recherche « Fusions rares » + Séquenceur niv. 7'}</small></div>`;
      const from = r.from.map((id, i) => { const own = g.state.geneInventory.some((x) => x.id === id); return `<span class="tag ${own ? '' : 'lack'}">${esc(g.data.genes[id].name)}${own ? '' : ' (manquant)'}</span>`; }).join(' + ');
      const pl = passiveLines(res.passives, Object.fromEntries(Object.values(g.data.statuses).map((s) => [s.id, s.name])));
      return `<div class="card recipe ${res.rarity}"><h4>${esc(res.name)} <small>${g.config.geneSlots.find((s) => s.id === res.slot).icon}</small></h4>
        <p>${from}</p><small>${statsText(g, res.stats) || '—'}${res.ability ? ' · ✦ ' + esc(g.data.skills[res.ability]?.name) : ''}${pl.length ? '<br>' + pl.map(esc).join(' · ') : ''}</small>
        <p class="dim"><small>${esc(res.description)}</small></p>
        <div class="row">Réussite : <b>${Math.round(F.hybridChance(r) * 100)}%</b> ${costHtml(g, r.cost)}
        <button class="btn primary" data-act="hybrid" data-id="${r.id}" ${chk.ok ? '' : 'disabled'} title="${esc(chk.reason || '')}">Tenter</button></div>
        ${ing?.some((i) => g.genetics.equippedBy(i.uid)) ? '<small class="dim">Un gène équipé sera retiré de sa créature.</small>' : ''}</div>`;
    }).join('');
    return `<div class="panel"><h3>🧫 Hybridation génétique</h3><p class="hint">Deux gènes précis sont consommés pour créer un hybride. <b>En cas d'échec, un des deux gènes (au hasard) est perdu.</b> Le niveau du Séquenceur et les recherches augmentent les chances.</p>
      <div class="grid">${cards}</div></div>`;
  }

  render() {
    const tabs = `<div class="row tabs"><button class="btn ${this.mode === 'level' ? 'primary' : ''}" data-act="mode" data-mode="level">🔀 Niveau (3 gènes)</button><button class="btn ${this.mode === 'hybrid' ? 'primary' : ''}" data-act="mode" data-mode="hybrid">🧫 Hybridation</button></div>`;
    if (this.mode === 'hybrid') { this.root.innerHTML = `<h1>Fusion</h1>${tabs}${this.hybridPanel()}`; return; }
    this.renderLevel(tabs);
  }

  renderLevel(tabs) {
    const g = this.game, cfg = g.config.fusion, ls = g.config.genes.levelScale;
    const groups = g.fusion.groups().map((gr) => `<div class="row"><span><b>${esc(g.data.genes[gr.id].name)}</b> Niv ${gr.level} ×${gr.count}</span><button class="btn sm primary" data-act="auto" data-id="${gr.id}" data-level="${gr.level}">Fusionner ${cfg.count} → Niv ${gr.level + 1}</button></div>`).join('') || `<p class="empty">Aucun groupe de ${cfg.count} gènes identiques de même niveau pour l'instant.</p>`;
    const slots = g.config.geneSlots.map((s) => {
      const items = g.state.geneInventory.filter((i) => g.data.genes[i.id].slot === s.id).sort((a, b) => a.id.localeCompare(b.id) || b.level - a.level);
      return items.length ? `<h4>${s.icon} ${s.name}</h4>${items.map((i) => this.line(i)).join('')}` : '';
    }).join('') || '<p class="empty">Aucun gène.</p>';
    const [base, ...ings] = this.sel, chk = this.sel.length === cfg.count ? g.fusion.canFuse(base, ings) : null;
    const b = base && g.state.getGeneInstance(base), bdef = b && g.data.genes[b.id];
    const pct = (lv) => Math.round(geneScale(g, lv) * 100);
    const summary = b ? `<p>Gène amélioré : <b>${esc(bdef.name)}</b> ${g.genetics.equippedBy(b.uid) ? '(sera retiré de sa créature)' : ''}<br>Niveau ${b.level} → <b>${b.level + 1}</b> · puissance des effets ${pct(b.level)}% → <b>${pct(b.level + 1)}%</b></p>
      <p class="fusion-preview"><small class="dim">Avant</small><br><small>${geneEffectHtml(g, bdef, b.level)}</small><br><small class="ok">Après</small><br><small class="ok">${geneEffectHtml(g, bdef, b.level + 1)}</small></p>` : '<p class="dim">Cliquez sur des gènes : le <b>premier</b> (⭐) est conservé et gagne un niveau, les autres sont consommés. Un gène équipé sera retiré de sa créature.</p>';
    const msg = this.sel.length < cfg.count ? `<small class="dim">${this.sel.length}/${cfg.count} sélectionnés</small>` : chk.ok ? '<small class="ok">✔ Fusion possible</small>' : `<small class="lack">✘ ${esc(chk.reason)}</small>`;
    this.root.innerHTML = `<h1>Fusion</h1>${tabs}<p class="hint">Combinez <b>${cfg.count} gènes</b> ${cfg.sameLevel ? 'de même niveau' : ''}${cfg.sameSlot ? ' et de même emplacement' : ''} pour obtenir <b>un gène de niveau supérieur</b>. Les gènes consommés disparaissent.</p>
      <div class="split fusion"><section class="panel"><h3>⚡ Fusions rapides</h3><p class="hint">${cfg.count} exemplaires identiques de même niveau.</p>${groups}<h3>Mes gènes</h3>${slots}</section>
      <section class="panel"><h3>Fusion manuelle</h3>${summary}${msg}<div class="row"><button class="btn primary" data-act="fuse" ${chk?.ok ? '' : 'disabled'}>🔀 Fusionner</button><button class="btn" data-act="clear" ${this.sel.length ? '' : 'disabled'}>Vider la sélection</button></div></section></div>`;
  }
}
