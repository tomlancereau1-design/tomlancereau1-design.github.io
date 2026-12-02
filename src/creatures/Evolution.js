/**
 * Évolution : Larve → Jeune → Mature → Alpha.
 * Conditions et coûts : config.json (stages[].evolution), surchargeables par espèce (species.evolution[stageId]).
 * Les gènes installés sont conservés (seuls les stats/visuels changent).
 */
export class EvolutionManager {
  constructor(game) { this.game = game; }

  requirement(creature) {
    const cfg = this.game.data.config;
    const sp = this.game.data.species[creature.speciesId];
    const stage = creature.stageDef(cfg);
    return sp?.evolution?.[stage.id] ?? stage.evolution; // null = stade final
  }

  nextStage(creature) { return this.game.data.config.stages[creature.stageIndex(this.game.data.config) + 1] || null; }

  canEvolve(creature) {
    const req = this.requirement(creature);
    const next = this.nextStage(creature);
    if (!req || !next) return { ok: false, reason: 'Stade maximal', req: null, next: null };
    if (creature.level < req.minLevel) return { ok: false, reason: `Niveau ${req.minLevel} requis`, req, next };
    if (!this.game.resources.canAfford(req.cost)) return { ok: false, reason: 'Ressources insuffisantes', req, next };
    return { ok: true, req, next };
  }

  evolve(creatureUid) {
    const c = this.game.state.getCreature(creatureUid);
    if (!c) return { ok: false, reason: 'Introuvable' };
    const check = this.canEvolve(c);
    if (!check.ok) return check;
    this.game.resources.spend(check.req.cost);
    c.stage = check.next.id;
    c.recalculate(this.game);
    this.game.bus.emit('creature:changed', { creature: c });
    this.game.bus.emit('creature:evolved', { creature: c });
    return { ok: true, stage: c.stage };
  }

  /** Nourrir avec de la biomasse (config.feed) pour gagner de l'XP. */
  feed(creatureUid, times = 1) {
    const { state, resources, data, bus } = this.game;
    const c = state.getCreature(creatureUid);
    if (!c) return { ok: false, reason: 'Introuvable' };
    const f = data.config.feed;
    if (c.level >= c.maxLevel(data.config) && c.xp >= c.xpNeeded(data.config)) return { ok: false, reason: 'Évolution nécessaire' };
    if (!resources.spend({ biomass: f.biomassCost }, times)) return { ok: false, reason: 'Biomasse insuffisante' };
    const gained = c.addXp(this.game, f.xpGain * times);
    bus.emit('creature:changed', { creature: c });
    return { ok: true, levelsGained: gained };
  }
}
