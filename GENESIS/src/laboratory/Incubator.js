import { evalFormula } from './Building.js';

/**
 * Incubateur : crée de nouvelles créatures (espèces débloquées). Basé sur des horodatages réels :
 * les œufs continuent d'incuber hors ligne. Le niveau du bâtiment donne emplacements et vitesse.
 */
export class Incubator {
  constructor(game) { this.game = game; }

  get eggs() { return this.game.state.incubations; }
  slots() { return Math.floor(this.game.buildings.effectValue('incubator', 'slots')); }
  speed() { return Math.max(0.1, this.game.buildings.effectValue('incubator', 'speed') || 1); }
  duration(speciesId) { return Math.max(1, (this.game.data.species[speciesId].incubation?.duration ?? 30) / this.speed()); }
  cost(speciesId) { return this.game.data.species[speciesId].incubation?.cost || {}; }

  canStart(speciesId) {
    const { data, state, resources } = this.game;
    if (!data.species[speciesId]) return { ok: false, reason: 'Espèce inconnue' };
    if (!state.isSpeciesUnlocked(speciesId)) return { ok: false, reason: 'Espèce non débloquée' };
    if (this.slots() <= 0) return { ok: false, reason: 'Construisez l\'incubateur' };
    if (this.eggs.length >= this.slots()) return { ok: false, reason: 'Aucun emplacement libre' };
    if (!resources.canAfford(this.cost(speciesId))) return { ok: false, reason: 'Ressources insuffisantes' };
    return { ok: true };
  }

  start(speciesId) {
    const check = this.canStart(speciesId);
    if (!check.ok) return check;
    this.game.resources.spend(this.cost(speciesId));
    const now = Date.now();
    this.eggs.push({ species: speciesId, startedAt: now, endsAt: now + this.duration(speciesId) * 1000 });
    this.game.bus.emit('incubator:changed', {});
    return { ok: true };
  }

  /** Fait éclore les œufs terminés. Renvoie les créatures créées. */
  update(now = Date.now()) {
    const hatched = [];
    const remaining = [];
    for (const egg of this.eggs) {
      if (egg.endsAt <= now) { const c = this.game.factory.create(egg.species); if (c) hatched.push(c); }
      else remaining.push(egg);
    }
    if (hatched.length) {
      this.game.state.incubations = remaining;
      this.game.bus.emit('incubator:changed', {});
      this.game.bus.emit('incubator:hatched', { creatures: hatched });
    }
    return hatched;
  }

  /** Débloque une nouvelle espèce (coût = species.unlock.cost, ex: échantillons rares). */
  unlockSpecies(speciesId) {
    const { data, state, resources, bus } = this.game;
    const sp = data.species[speciesId];
    if (!sp) return { ok: false, reason: 'Espèce inconnue' };
    if (state.isSpeciesUnlocked(speciesId)) return { ok: false, reason: 'Déjà débloquée' };
    const cost = sp.unlock?.cost || {};
    if (!resources.canAfford(cost)) return { ok: false, reason: 'Ressources insuffisantes' };
    resources.spend(cost);
    state.unlockedSpecies.push(speciesId);
    bus.emit('incubator:changed', {});
    bus.emit('species:unlocked', { id: speciesId });
    return { ok: true };
  }
}
