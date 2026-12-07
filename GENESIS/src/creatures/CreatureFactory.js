import { Creature } from './Creature.js';

/** Création / restauration des créatures. */
export class CreatureFactory {
  constructor(game) { this.game = game; }

  /** Crée une nouvelle créature d'une espèce et l'ajoute à la collection. */
  create(speciesId, { name, level = 1, stage = 'larva', variant } = {}) {
    const { data, state } = this.game;
    const sp = data.species[speciesId];
    if (!sp) return null;
    const variants = Object.keys(sp.visual?.variants || { default: {} });
    const count = state.creatures.filter((c) => c.speciesId === speciesId).length + 1;
    const c = new Creature({
      uid: state.nextId('c'),
      speciesId,
      name: name || `${sp.name} ${count}`,
      level, stage,
      variant: variant && variants.includes(variant) ? variant : variants[Math.floor(Math.random() * variants.length)]
    });
    c.recalculate(this.game);
    state.creatures.push(c);
    this.game.bus.emit('creature:added', { creature: c });
    return c;
  }

  /** Restaure depuis des données déjà validées par SaveManager (ne modifie pas le state). */
  fromSave(obj) {
    const c = new Creature(obj);
    c.recalculate(this.game);
    return c;
  }
}
