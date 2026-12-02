/**
 * Chambre de clonage : reproduit une créature possédée (config.cloning).
 *  - base : un clone au stade Larve, niveau 1, sans gènes.
 *  - « Conservation génétique » (recherche + Chambre niv. 4) : copie de niveau 1 des gènes de base de l'original (coût en ADN par gène).
 *  - « Clonage évolutif » (recherche + Chambre niv. 7) : le clone reprend le stade de l'original (coûts en échantillons / matériaux d'évolution).
 * Les mutations de l'original ne sont jamais copiées ; les gènes mutants/hybrides ne peuvent pas être clonés.
 */
export class Cloning {
  constructor(game) { this.game = game; }

  get cfg() { return this.game.data.config.cloning; }
  get lvl() { return this.game.buildings.level('cloning_chamber'); }
  unlocked() { return this.game.research.hasFlag('cloning') && this.lvl > 0; }
  can(key) {
    const need = this.game.data.buildings.cloning_chamber.effect.unlocks[key];
    return this.game.research.hasFlag(key) && this.lvl >= need;
  }
  costMult() { return Math.max(this.cfg.minMult, this.game.buildings.effectValue('cloning_chamber', 'costMult') + this.game.research.bonus('cloneCost')); }

  /** Gènes copiables de l'original (instances installées, hors mutants/hybrides). */
  copyable(creature) {
    const { state, data } = this.game;
    return Object.values(creature.genes).map((uid) => state.getGeneInstance(uid)).filter((i) => i && !data.genes[i.id].obtain);
  }

  /** options : { genes: bool, evolved: bool } — ignorées si non débloquées. */
  plan(uid, opt = {}) {
    const { state, data } = this.game, c = state.getCreature(uid);
    if (!c) return null;
    const keepGenes = !!opt.genes && this.can('clone_genes'), evolved = !!opt.evolved && this.can('clone_evolved');
    const sp = data.species[c.speciesId], si = evolved ? c.stageIndex(data.config) : 0;
    const raw = {};
    const add = (k, n) => { raw[k] = (raw[k] || 0) + n; };
    for (const [k, v] of Object.entries(sp.incubation?.cost || {})) add(k, v * this.cfg.costMult * (1 + si * 1.5));
    for (const [k, v] of Object.entries(this.cfg.baseCost)) add(k, v * (1 + si));
    if (si) { add('rare', si); add('evoMaterial', si * 2); }
    const genes = keepGenes ? this.copyable(c) : [];
    for (const inst of genes) { for (const [k, v] of Object.entries(this.cfg.geneCopyCost)) add(k, v); if (data.genes[inst.id].rarity === 'rare') add('rare', 1); }
    const mult = this.costMult(), cost = {};
    for (const [k, v] of Object.entries(raw)) cost[k] = Math.max(1, Math.round(v * (k === 'rare' || k === 'evoMaterial' ? Math.max(mult, 0.6) : mult)));
    return { creature: c, cost, genes, stage: evolved ? c.stage : 'larva', level: evolved ? Math.max(1, Math.floor(c.level * this.cfg.evolvedLevelPct)) : 1 };
  }

  canClone(uid, opt) {
    if (!this.unlocked()) return { ok: false, reason: 'Recherche « Clonage » et Chambre de clonage requises' };
    const p = this.plan(uid, opt);
    if (!p) return { ok: false, reason: 'Créature introuvable' };
    if (!this.game.resources.canAfford(p.cost)) return { ok: false, reason: 'Ressources insuffisantes' };
    return { ok: true, plan: p };
  }

  clone(uid, opt = {}) {
    const chk = this.canClone(uid, opt);
    if (!chk.ok) return chk;
    const g = this.game, p = chk.plan, o = p.creature;
    g.resources.spend(p.cost);
    const c = g.factory.create(o.speciesId, { name: `${o.name} (clone)`, level: p.level, stage: p.stage, variant: o.variant });
    for (const inst of p.genes) { const ni = g.genetics.addGene(inst.id); c.genes[g.data.genes[inst.id].slot] = ni.uid; }
    c.recalculate(g);
    g.bus.emit('creature:changed', { creature: c });
    g.bus.emit('cloning:done', { creature: c });
    return { ok: true, creature: c, genes: p.genes.length };
  }
}
