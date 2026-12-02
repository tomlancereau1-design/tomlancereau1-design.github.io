/**
 * Chambre de mutation : tente une mutation aléatoire sur une créature (config.mutation).
 * Résultats : échec | mutation de statistique permanente (creature.bonuses) | mutation RARE (gène mutant ajouté à l'inventaire).
 * Nombre de mutations par créature = niveau de la chambre (effect.slots). Coût croissant à chaque mutation de la créature.
 */
export class Mutation {
  constructor(game) { this.game = game; }

  get cfg() { return this.game.data.config.mutation; }
  get lvl() { return this.game.buildings.level('mutation_chamber'); }
  unlocked() { return this.game.research.hasFlag('mutation') && this.lvl > 0; }
  maxMutations() { return Math.floor(this.game.buildings.effectValue('mutation_chamber', 'slots')); }

  /** Palier de mutations rares accessible : 0 (de base), 1, 2 — recherche ET niveau du bâtiment. */
  tier() {
    const { research, buildings } = this.game, u = buildings.def('mutation_chamber').effect.unlocks;
    return 0 + (research.hasFlag('mutation_tier1') && this.lvl >= u.mutation_tier1 ? 1 : 0) + (research.hasFlag('mutation_tier2') && this.lvl >= u.mutation_tier2 ? 1 : 0);
  }
  pool() { return Object.values(this.game.data.genes).filter((g) => g.obtain === 'mutation' && g.mutationTier <= this.tier()); }

  cost(creature) {
    const m = Math.pow(this.cfg.costGrowth, creature.mutations.length), out = {};
    for (const [k, v] of Object.entries(this.cfg.cost)) out[k] = Math.round(v * m);
    return out;
  }
  failChance() { return Math.max(this.cfg.failMin, this.cfg.failChance - 0.01 * (this.lvl - 1)); }
  rareChance() { return Math.min(this.cfg.rareMax, this.cfg.rareBase + this.game.buildings.effectValue('mutation_chamber', 'rareBonus') + this.game.research.bonus('mutRareChance')); }

  canMutate(uid) {
    const c = this.game.state.getCreature(uid);
    if (!c) return { ok: false, reason: 'Créature introuvable' };
    if (!this.unlocked()) return { ok: false, reason: 'Recherche « Mutation aléatoire » et Chambre de mutation requises' };
    if (c.mutations.length >= this.maxMutations()) return { ok: false, reason: `Maximum de mutations atteint (${this.maxMutations()}) : améliorez la Chambre` };
    if (!this.game.resources.canAfford(this.cost(c))) return { ok: false, reason: 'Ressources insuffisantes' };
    return { ok: true };
  }

  /** @returns {{ok, outcome:'fail'|'stat'|'rare', label, gene?}} */
  mutate(uid, rng = this.game.loot.rng) {
    const chk = this.canMutate(uid);
    if (!chk.ok) return chk;
    const g = this.game, c = g.state.getCreature(uid);
    g.resources.spend(this.cost(c));
    const roll = rng();
    let res;
    const rare = this.pool();
    if (roll < this.rareChance() && rare.length) {
      const def = rare[Math.floor(rng() * rare.length)];
      const inst = g.genetics.addGene(def.id);
      c.mutations.push({ name: def.name, stat: null, rare: true });
      res = { ok: true, outcome: 'rare', label: `Mutation rare : « ${def.name} » (ajouté à votre inventaire de gènes)`, gene: inst };
    } else if (rng() < this.failChance() / (1 - this.rareChance() || 1)) {
      res = { ok: true, outcome: 'fail', label: 'La mutation échoue : la créature est indemne, les ressources sont perdues.' };
    } else {
      const m = this.cfg.pool[Math.floor(rng() * this.cfg.pool.length)];
      const b = (c.bonuses[m.stat] ??= { add: 0, pct: 0 });
      b.add = (b.add || 0) + (m.add || 0); b.pct = (b.pct || 0) + (m.pct || 0);
      const st = g.config.stats.find((s) => s.id === m.stat);
      c.mutations.push({ name: m.name, stat: m.stat, rare: false });
      res = { ok: true, outcome: 'stat', label: `${m.name} : ${m.pct ? '+' + Math.round(m.pct * 100) + '%' : '+' + m.add} ${st.short}` };
    }
    c.recalculate(g);
    g.bus.emit('creature:changed', { creature: c });
    g.bus.emit('genetics:changed', {});
    g.bus.emit('mutation:done', { creature: c, result: res });
    return res;
  }
}
