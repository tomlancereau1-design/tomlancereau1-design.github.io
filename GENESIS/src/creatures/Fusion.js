/**
 * Fusion de gènes : on combine `count` gènes (3 par défaut) pour obtenir UN gène de niveau +1.
 * Le premier gène choisi (la "base") est conservé, les autres sont consommés. Tout gène équipé impliqué est retiré de sa créature.
 * Règles configurables : config.json -> fusion { count, sameLevel, sameSlot, sameGene }.
 */
export class Fusion {
  constructor(game) { this.game = game; }

  get cfg() { return this.game.data.config.fusion; }
  def(inst) { return this.game.data.genes[inst.id]; }

  /** Vérifie une fusion. `ingredientUids` = les (count-1) gènes consommés. */
  canFuse(baseUid, ingredientUids) {
    const { state, genetics } = this.game, cfg = this.cfg;
    const base = state.getGeneInstance(baseUid);
    if (!base) return { ok: false, reason: 'Choisissez un gène de base' };
    if (ingredientUids.length !== cfg.count - 1) return { ok: false, reason: `Sélectionnez ${cfg.count} gènes` };
    if (new Set([baseUid, ...ingredientUids]).size !== cfg.count) return { ok: false, reason: 'Gènes en double dans la sélection' };
    const bdef = this.def(base);
    if (base.level >= genetics.maxLevel(bdef)) return { ok: false, reason: 'Niveau maximum atteint' };
    for (const uid of ingredientUids) {
      const ing = state.getGeneInstance(uid);
      if (!ing) return { ok: false, reason: 'Gène introuvable' };
      if (cfg.sameLevel && ing.level !== base.level) return { ok: false, reason: 'Les gènes doivent avoir le même niveau' };
      if (cfg.sameSlot && this.def(ing).slot !== bdef.slot) return { ok: false, reason: 'Les gènes doivent avoir le même emplacement' };
      if (cfg.sameGene && ing.id !== base.id) return { ok: false, reason: 'Les gènes doivent être identiques' };
    }
    return { ok: true };
  }

  fuse(baseUid, ingredientUids) {
    const check = this.canFuse(baseUid, ingredientUids);
    if (!check.ok) return check;
    const { state, genetics, bus } = this.game;
    const base = state.getGeneInstance(baseUid);
    // Les gènes équipés (base ou ingrédients) sont d'abord retirés de leur créature.
    const removed = [];
    for (const uid of [baseUid, ...ingredientUids]) {
      const owner = genetics.equippedBy(uid);
      if (!owner) continue;
      const slot = Object.keys(owner.genes).find((k) => owner.genes[k] === uid);
      genetics.remove(owner.uid, slot);
      removed.push({ gene: this.def(state.getGeneInstance(uid)).name, creature: owner.name });
    }
    state.geneInventory = state.geneInventory.filter((g) => !ingredientUids.includes(g.uid));
    base.level++;
    bus.emit('genetics:changed', {});
    bus.emit('fusion:done', { gene: base, removed });
    return { ok: true, level: base.level, gene: base, removed };
  }

  /** Groupes de gènes identiques de même niveau fusionnables automatiquement : [{ id, level, count }]. */
  groups() {
    const { state, genetics } = this.game, need = this.cfg.count;
    const map = new Map();
    for (const g of state.geneInventory) { const k = `${g.id}|${g.level}`; (map.get(k) || map.set(k, []).get(k)).push(g); }
    const out = [];
    for (const [k, list] of map) {
      if (list.length >= need && list[0].level < genetics.maxLevel(this.def(list[0]))) out.push({ id: list[0].id, level: list[0].level, count: list.length });
    }
    return out;
  }

  /** Fusionne automatiquement 3 exemplaires identiques (base = un exemplaire installé s'il existe). */
  auto(geneId, level) {
    const { state, genetics } = this.game;
    const list = state.geneInventory.filter((g) => g.id === geneId && g.level === level);
    const base = list.find((g) => !genetics.equippedBy(g.uid)) || list[0];
    if (!base) return { ok: false, reason: 'Gènes introuvables' };
    const ings = list.filter((g) => g !== base).sort((a, b) => !!genetics.equippedBy(a.uid) - !!genetics.equippedBy(b.uid)).slice(0, this.cfg.count - 1).map((g) => g.uid);
    return this.fuse(base.uid, ings);
  }

  // ---------- Hybridation (Séquenceur ADN) : 2 gènes compatibles -> 1 gène hybride ----------
  /** Palier de recettes accessible : 0 de base, +1 / +2 avec recherche ET niveau du Séquenceur. */
  hybridTier() {
    const { research, buildings } = this.game, u = buildings.def('gene_sequencer').effect.unlocks, lv = buildings.level('gene_sequencer');
    return (research.hasFlag('hybrid_tier1') && lv >= u.hybrid_tier1 ? 1 : 0) + (research.hasFlag('hybrid_tier2') && lv >= u.hybrid_tier2 ? 1 : 0);
  }
  hybridUnlocked() { return this.game.research.hasFlag('hybrid_fusion') && this.game.buildings.level('gene_sequencer') > 0; }
  recipes() { return this.game.data.hybrids; }
  hybridChance(r) {
    const { buildings, research, config } = this.game;
    return Math.min(config.hybrid.maxChance, r.chance + buildings.effectValue('gene_sequencer', 'successBonus') + research.bonus('fusionChance'));
  }
  /** Instances candidates pour une recette (non équipées d'abord, niveau le plus bas d'abord). */
  pickIngredients(r) {
    const { state, genetics } = this.game, used = new Set(), out = [];
    for (const id of r.from) {
      const inst = state.geneInventory.filter((g) => g.id === id && !used.has(g.uid)).sort((a, b) => !!genetics.equippedBy(a.uid) - !!genetics.equippedBy(b.uid) || a.level - b.level)[0];
      if (!inst) return null;
      used.add(inst.uid); out.push(inst);
    }
    return out;
  }
  canHybridize(recipeId) {
    const r = this.recipes().find((x) => x.id === recipeId);
    if (!r) return { ok: false, reason: 'Recette inconnue' };
    if (!this.hybridUnlocked()) return { ok: false, reason: 'Recherche « Fusion génétique » et Séquenceur ADN requis' };
    if (r.tier > this.hybridTier()) return { ok: false, reason: 'Recette non débloquée' };
    if (!this.pickIngredients(r)) return { ok: false, reason: 'Gènes manquants' };
    if (!this.game.resources.canAfford(r.cost)) return { ok: false, reason: 'Ressources insuffisantes' };
    return { ok: true, recipe: r };
  }
  /** Tente l'hybridation : succès = gène hybride ; échec = un des deux gènes (au hasard) est perdu. */
  hybridize(recipeId, rng = this.game.loot.rng) {
    const chk = this.canHybridize(recipeId);
    if (!chk.ok) return chk;
    const g = this.game, r = chk.recipe, ings = this.pickIngredients(r), removed = [];
    g.resources.spend(r.cost);
    const success = rng() < this.hybridChance(r);
    const lost = success ? ings : [ings[Math.floor(rng() * ings.length)]];
    for (const inst of lost) {
      const owner = g.genetics.equippedBy(inst.uid);
      if (owner) { g.genetics.remove(owner.uid, Object.keys(owner.genes).find((k) => owner.genes[k] === inst.uid)); removed.push({ gene: this.def(inst).name, creature: owner.name }); }
    }
    g.state.geneInventory = g.state.geneInventory.filter((x) => !lost.includes(x));
    const gene = success ? g.genetics.addGene(r.result) : null;
    g.bus.emit('genetics:changed', {});
    g.bus.emit('hybrid:done', { success, gene });
    return { ok: true, success, gene, lost: lost.map((x) => this.def(x).name), removed };
  }
}
