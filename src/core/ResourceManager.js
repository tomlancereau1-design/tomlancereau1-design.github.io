/**
 * Gestionnaire centralisé des ressources.
 * TOUTE modification de quantité passe par ici (add / spend / tick) afin d'éviter les incohérences.
 */
export class ResourceManager {
  constructor(game) {
    this.game = game;
    this.defs = game.data.config.resources;
    this.rateSources = []; // fonctions () => [{ produce:{res:/s}, consume:{res:/s} }]
  }

  get amounts() { return this.game.state.resources; }
  getDef(id) { return this.defs.find((r) => r.id === id); }
  has(id) { return !!this.getDef(id); }
  get(id) { return this.amounts[id] || 0; }

  /** Ajoute (amount>0) ou retire (amount<0) une quantité. Ne descend jamais sous 0. */
  add(id, amount, { silent = false } = {}) {
    if (!this.has(id) || !Number.isFinite(amount)) return false;
    this.amounts[id] = Math.max(0, this.get(id) + amount);
    if (!silent) this.game.bus.emit('resources:changed', { id });
    return true;
  }

  /** `cost` = { dna: 10, credits: 5 } ; `mult` permet de multiplier le coût. */
  canAfford(cost = {}, mult = 1) {
    return Object.entries(cost).every(([id, n]) => this.get(id) + 1e-9 >= n * mult);
  }

  /** Liste des ressources manquantes : [{ id, missing }]. */
  missing(cost = {}, mult = 1) {
    return Object.entries(cost).filter(([id, n]) => this.get(id) + 1e-9 < n * mult).map(([id, n]) => ({ id, missing: Math.ceil(n * mult - this.get(id)) }));
  }

  /** Dépense atomique : tout ou rien. Renvoie true si le paiement a eu lieu. */
  spend(cost = {}, mult = 1) {
    if (!this.canAfford(cost, mult)) return false;
    for (const [id, n] of Object.entries(cost)) this.amounts[id] = Math.max(0, this.get(id) - n * mult);
    this.game.bus.emit('resources:changed', {});
    return true;
  }

  /** Ajoute plusieurs ressources d'un coup ({ dna: 5, credits: 2 }). */
  addMany(bag = {}, mult = 1) { for (const [id, n] of Object.entries(bag)) this.add(id, n * mult, { silent: true }); this.game.bus.emit('resources:changed', {}); }

  registerRateSource(fn) { this.rateSources.push(fn); }

  /** Taux de production/consommation actuels par seconde : { dna: { produced, consumed, net } }. */
  getRates() {
    const out = {};
    for (const d of this.defs) out[d.id] = { produced: 0, consumed: 0, net: 0 };
    for (const src of this.rateSources) {
      for (const e of src()) {
        for (const [id, r] of Object.entries(e.produce || {})) if (out[id]) out[id].produced += r;
        for (const [id, r] of Object.entries(e.consume || {})) if (out[id]) out[id].consumed += r;
      }
    }
    for (const r of Object.values(out)) r.net = r.produced - r.consumed;
    return out;
  }

  /**
   * Fait avancer la production de `dt` secondes (valable pour un tick de 0.25 s comme pour 8 h hors ligne).
   * Si une consommation manque de stock, la production de ce bâtiment est réduite proportionnellement.
   */
  tick(dt) {
    if (dt <= 0) return;
    const entries = this.rateSources.flatMap((s) => s());
    const producedTotals = {};
    for (const e of entries) for (const [id, r] of Object.entries(e.produce || {})) producedTotals[id] = (producedTotals[id] || 0) + r;
    for (const e of entries) {
      let factor = 1;
      for (const [id, r] of Object.entries(e.consume || {})) {
        const need = r * dt;
        if (need <= 0) continue;
        const avail = this.get(id) + (producedTotals[id] || 0) * dt;
        factor = Math.min(factor, avail / need);
      }
      factor = Math.max(0, Math.min(1, factor));
      for (const [id, r] of Object.entries(e.consume || {})) this.add(id, -r * dt * factor, { silent: true });
      for (const [id, r] of Object.entries(e.produce || {})) this.add(id, r * dt * factor, { silent: true });
    }
    this.game.bus.emit('resources:changed', {});
  }

  snapshot() { return { ...this.amounts }; }
}
