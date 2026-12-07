import { passiveLines } from '../creatures/Passives.js';
import { esc, fmt, costHtml, portrait, statsTable, statsText, geneEffectHtml, geneScale, resultToast } from './UIKit.js';

/** Section Génétique : 5 emplacements par créature, inventaire, installation / retrait / remplacement, niveaux, fragments, synergies. */
export class GeneticsUI {
  constructor(game, ui) { this.id = 'genetics'; this.game = game; this.ui = ui; this.sel = null; this.slot = 'structure'; this.live = false; }

  mount(root) {
    this.root = root;
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]'); if (!t) return;
      const g = this.game, d = t.dataset;
      switch (d.act) {
        case 'pick': this.sel = d.id; break;
        case 'slot': this.slot = d.slot; break;
        case 'install': resultToast(g.genetics.install(this.sel, d.uid), 'Gène installé'); break;
        case 'remove': resultToast(g.genetics.remove(this.sel, d.slot), 'Gène retiré'); break;
        case 'upgrade': resultToast(g.genetics.upgrade(d.uid), 'Gène amélioré'); break;
        case 'fusion': this.ui.nav.go('fusion'); return;
        case 'auto': { const r = g.genetics.autoEquip(this.sel); resultToast(r, r.ok ? `${r.changed} gène(s) équipé(s)${r.skipped ? ' · ' + r.skipped + ' non installé(s) (ressources)' : ''}` : ''); break; }
        case 'craftall': { const r = g.genetics.craftAll(); resultToast(r, r.ok ? `${r.total} gène(s) fabriqué(s)` : ''); break; }
        case 'evolve': resultToast(g.evolution.evolve(this.sel), 'Évolution !'); break;
        case 'craft': resultToast(g.genetics.craftGene(d.id), 'Gène fabriqué'); break;
      }
      this.ui.nav.refresh();
    });
  }

  geneLine(inst, c) {
    const g = this.game, def = g.data.genes[inst.id];
    const owner = g.genetics.equippedBy(inst.uid);
    const compat = g.genetics.checkCompat(c, def);
    const can = compat.ok && !owner && g.resources.canAfford(def.installCost);
    const reason = !compat.ok ? compat.reason : owner ? `Sur ${esc(owner.name)}` : '';
    return `<div class="gene ${def.rarity}"><div><b>${esc(def.name)}</b> <small>Niv ${inst.level} · effets ×${geneScale(g, inst.level).toFixed(2)}</small><br><small>${geneEffectHtml(g, def, inst.level)}</small>
      <br><small class="dim">${esc(def.description)}</small></div>
      <div class="gene-actions">${costHtml(g, def.installCost)}<button class="btn primary" data-act="install" data-uid="${inst.uid}" ${can ? '' : 'disabled'} title="${reason}">${c.genes[def.slot] ? 'Remplacer' : 'Installer'}</button>${reason ? `<small class="dim">${reason}</small>` : ''}</div></div>`;
  }

  /** Où obtenir ce gène : ennemis dont la table de butin le contient + boutique. */
  sources(def) {
    const en = Object.values(this.game.data.enemies).filter((e) => (e.loot || []).some((l) => l.id === def.id && (l.type === 'fragment' || l.type === 'gene')));
    const src = en.map((e) => `${e.name} (${e.loot.find((l) => l.id === def.id).type === 'gene' ? 'gène' : 'fragments'})`);
    return src.join(' · ') || '—';
  }

  render() {
    const g = this.game, cfg = g.config;
    if (!g.state.getCreature(this.sel)) this.sel = g.state.squad[0] || g.state.creatures[0]?.uid;
    const c = g.state.getCreature(this.sel);
    if (!c) { this.root.innerHTML = '<h1>Génétique</h1><p class="empty">Aucune créature.</p>'; return; }
    const list = g.state.creatures.map((x) => `<button class="mini ${x.uid === c.uid ? 'active' : ''}" data-act="pick" data-id="${x.uid}">${portrait('creature', x.uid, { size: 48 })}<span>${esc(x.name)}<small>Niv ${x.level}</small></span></button>`).join('');
    const slots = cfg.geneSlots.map((s) => {
      const inst = g.state.getGeneInstance(c.genes[s.id]), def = inst && g.data.genes[inst.id];
      return `<div class="slot ${this.slot === s.id ? 'active' : ''} ${def ? def.rarity : ''}" data-act="slot" data-slot="${s.id}">
        <small>${s.icon} ${s.name}</small><b>${def ? esc(def.name) + ' <small>Niv ' + inst.level + '</small>' : '<span class="dim">— vide —</span>'}</b>
        ${def ? `<small>${geneEffectHtml(g, def, inst.level)}</small><div class="row">${costHtml(g, g.genetics.upgradeCost(inst))}<button class="btn sm" data-act="upgrade" data-uid="${inst.uid}" ${inst.level >= g.genetics.maxLevel(def) || !g.resources.canAfford(g.genetics.upgradeCost(inst)) ? 'disabled' : ''}>Améliorer</button><button class="btn sm danger" data-act="remove" data-slot="${s.id}">Retirer</button></div>` : ''}</div>`;
    }).join('');
    const candidates = g.state.geneInventory.filter((i) => g.data.genes[i.id].slot === this.slot).map((i) => this.geneLine(i, c)).join('') || '<p class="empty">Aucun gène pour cet emplacement. Fabriquez-en avec des fragments (ci-dessous) ou <button class="btn sm primary" data-act="fusion">🔀 fusionnez</button> vos gènes.</p>';
    const syn = c.synergies.map((id) => g.data.synergies.find((s) => s.id === id)).filter(Boolean).map((s) => `<span class="tag syn" title="${esc(s.description)}">⚡ ${esc(s.name)} : ${statsText(g, s.stats)}</span>`).join('') || '<span class="dim">Aucune synergie active</span>';
    const frags = Object.values(g.data.genes).map((def) => {
      const n = g.state.geneFragments[def.id] || 0, need = g.genetics.fragmentsNeeded(def);
      if (def.obtain || (!n && !g.genetics.isUnlocked(def))) return '';
      return `<div class="frag"><span>${esc(def.name)}<br><small class="dim">Où : ${esc(this.sources(def))}</small></span><span class="bar"><i style="width:${Math.min(100, n / need * 100)}%"></i></span><small>${n}/${need}</small><button class="btn sm" data-act="craft" data-id="${def.id}" ${n >= need && g.genetics.isUnlocked(def) ? '' : 'disabled'}>Fabriquer</button></div>`;
    }).join('') || '<p class="empty">Aucun fragment. Les ennemis en lâchent.</p>';
    const spec = g.data.species[c.speciesId], ev = g.evolution.canEvolve(c);
    this.root.innerHTML = `<h1>Génétique</h1><div class="split genetics">
      <aside class="panel list">${list}</aside>
      <section class="panel"><div class="hero">${portrait('creature', c.uid, { size: 160 })}<div><h2>${esc(c.name)}</h2><small>${esc(spec.name)} · ${cfg.stages[c.stageIndex(cfg)].name} · Niv ${c.level}</small>${statsTable(g, c)}</div></div>
        <div class="row"><button class="btn primary" data-act="auto">✨ Équiper automatiquement</button>${ev.req ? `<button class="btn" data-act="evolve" ${ev.ok ? '' : 'disabled'} title="${ev.reason || ''}">Évoluer → ${ev.next.name}</button>` : ''}</div><div class="synergies">${syn}</div><div class="slots">${slots}</div></section>
      <section class="panel"><h3>Inventaire — ${cfg.geneSlots.find((s) => s.id === this.slot).name}</h3>${candidates}<h3>Fragments de gènes</h3><button class="btn primary" data-act="craftall">🧪 Tout fabriquer</button><p class="hint">Gagnés sur les ennemis des donjons. Une fois assez de fragments, <b>Fabriquer</b> crée le gène.</p>${frags}<button class="btn" data-act="fusion">🔀 Fusion : combiner 3 gènes pour monter leur niveau</button></section></div>`;
  }
}
