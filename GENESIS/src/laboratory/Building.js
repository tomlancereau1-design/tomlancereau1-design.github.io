/**
 * Bâtiments du laboratoire (buildings.json).
 * Formule de progression : valeur(L) = (base + add*(L-1)) * mult^(L-1)   (0 si L = 0)
 * Coût de L → L+1 : baseCost * costGrowth^L
 */
export function evalFormula(f, level) {
  if (!f || level <= 0) return 0;
  return (f.base + (f.add || 0) * (level - 1)) * Math.pow(f.mult ?? 1, level - 1);
}

export class BuildingManager {
  constructor(game) {
    this.game = game;
    game.resources.registerRateSource(() => this.rateEntries());
  }

  get defs() { return this.game.data.buildings; }
  def(id) { return this.defs[id] || null; }
  level(id) { return this.game.state.buildings[id] || 0; }
  isBuilt(id) { return this.level(id) > 0; }

  /** Coût pour passer au niveau suivant (null si niveau max). */
  cost(id) {
    const d = this.def(id);
    const lv = this.level(id);
    if (!d || lv >= d.maxLevel) return null;
    const cost = {};
    for (const [res, n] of Object.entries(d.baseCost)) cost[res] = Math.round(n * Math.pow(d.costGrowth, lv));
    return cost;
  }

  canUpgrade(id) {
    const cost = this.cost(id);
    if (!cost) return { ok: false, reason: 'Niveau maximum', cost: null };
    if (!this.game.resources.canAfford(cost)) return { ok: false, reason: 'Ressources insuffisantes', cost };
    return { ok: true, cost };
  }

  /** Construit (niveau 0 → 1) ou améliore un bâtiment. */
  upgrade(id) {
    const check = this.canUpgrade(id);
    if (!check.ok) return check;
    this.game.resources.spend(check.cost);
    this.game.state.buildings[id] = this.level(id) + 1;
    this.game.bus.emit('buildings:changed', { id });
    return { ok: true, level: this.level(id) };
  }

  /** Valeur d'un effet à un niveau donné (par défaut le niveau actuel). */
  effectValue(id, key, level = this.level(id)) { return evalFormula(this.def(id)?.effect?.[key], level); }

  /** Production/consommation par seconde au niveau donné, recherches incluses. */
  production(id, level = this.level(id)) {
    const e = this.def(id)?.effect;
    if (!e || e.type !== 'production' || level <= 0) return { produce: {}, consume: {} };
    const produce = {}, consume = {};
    for (const [res, f] of Object.entries(e.produces || {})) produce[res] = evalFormula(f, level) * (1 + this.game.research.bonus('prodMult', res));
    for (const [res, f] of Object.entries(e.consumes || {})) consume[res] = evalFormula(f, level);
    return { produce, consume };
  }

  rateEntries() {
    return Object.keys(this.defs).filter((id) => this.level(id) > 0 && this.def(id).effect?.type === 'production').map((id) => this.production(id));
  }
}
