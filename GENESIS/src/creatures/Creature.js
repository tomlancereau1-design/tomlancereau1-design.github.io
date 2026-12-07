import { mergePassives } from './Passives.js';
/**
 * Une créature = un objet indépendant avec ses propres données.
 * Les statistiques finales sont toujours recalculées par `recalculate(game)`
 * (stats de base de l'espèce + niveau + stade + gènes + synergies + recherches + bonus).
 */
export function xpToNext(config, level) {
  return Math.round(config.xp.base * Math.pow(config.xp.growth, level - 1));
}

export class Creature {
  constructor({ uid, speciesId, name, level = 1, xp = 0, stage = 'larva', genes = {}, bonuses = {}, variant = 'default', mutations = [], createdAt = Date.now() }) {
    this.uid = uid;
    this.speciesId = speciesId;
    this.name = name;
    this.level = level;
    this.xp = xp;
    this.stage = stage;                 // id de stade (larva / young / mature / alpha)
    this.genes = { ...genes };          // { slotId: geneUid | null }
    this.bonuses = bonuses;             // { stat: { add, pct } } bonus permanents éventuels
    this.variant = variant;             // variante visuelle de l'espèce
    this.mutations = mutations;         // [{ name, stat?, rare? }] mutations subies (Chambre de mutation)
    this.createdAt = createdAt;
    // --- champs calculés (non sauvegardés) ---
    this.baseStats = {};
    this.stats = {};
    this.skills = [];                   // ids de compétences (espèce + gènes)
    this.ai = {};
    this.synergies = [];                // synergies actives
    this.passives = {};                 // passifs de combat (espèce + gènes + synergies)
  }

  toJSON() {
    const { uid, speciesId, name, level, xp, stage, genes, bonuses, variant, mutations, createdAt } = this;
    return { uid, speciesId, name, level, xp, stage, genes, bonuses, variant, mutations, createdAt };
  }

  stageIndex(config) { return Math.max(0, config.stages.findIndex((s) => s.id === this.stage)); }
  stageDef(config) { return config.stages[this.stageIndex(config)]; }
  maxLevel(config) { return this.stageDef(config).maxLevel; }
  xpNeeded(config) { return xpToNext(config, this.level); }

  /** Recalcule stats finales, compétences et IA. Appelé après tout changement (gène, niveau, évolution, recherche). */
  recalculate(game) {
    const { data } = game;
    const cfg = data.config;
    const sp = data.species[this.speciesId];
    if (!sp) return;
    const stageMult = this.stageDef(cfg).statMult;
    const g = game.genetics.collectModifiers(this);
    this.baseStats = { ...sp.baseStats };
    const stats = {};
    for (const def of cfg.stats) {
      const base = sp.baseStats[def.id] ?? 0;
      const levelled = base * (1 + (def.levelGrowth || 0) * (this.level - 1));
      const staged = levelled * (def.stageScale === false ? 1 : stageMult);
      const gm = g.mods[def.id] || { add: 0, pct: 0 };
      const bn = this.bonuses[def.id] || { add: 0, pct: 0 };
      const pct = gm.pct + (bn.pct || 0) + game.research.bonus('statPct', def.id);
      let v = (staged + gm.add + (bn.add || 0)) * (1 + pct);
      if (def.min !== undefined) v = Math.max(def.min, v);
      if (def.max !== undefined) v = Math.min(def.max, v);
      const k = Math.pow(10, def.decimals ?? 0);
      stats[def.id] = Math.round(v * k) / k;
    }
    this.stats = stats;
    this.skills = [...new Set([...(sp.skills || []), ...g.skills])];
    this.ai = { ...(sp.ai || {}), ...g.ai };
    this.synergies = g.synergies;
    this.passives = mergePassives(mergePassives({}, sp.passives), g.passives);
  }

  /** Ajoute de l'expérience. Retourne le nombre de niveaux gagnés. */
  addXp(game, amount) {
    const cfg = game.data.config;
    amount = Math.round(amount * (1 + game.research.bonus('xpPct')));
    if (amount <= 0) return 0;
    this.xp += amount;
    let gained = 0;
    while (this.level < this.maxLevel(cfg) && this.xp >= this.xpNeeded(cfg)) {
      this.xp -= this.xpNeeded(cfg);
      this.level++;
      gained++;
    }
    if (this.level >= this.maxLevel(cfg)) this.xp = Math.min(this.xp, this.xpNeeded(cfg)); // plafonné jusqu'à l'évolution
    if (gained) this.recalculate(game);
    return gained;
  }
}
