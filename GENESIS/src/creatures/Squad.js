/**
 * Escouade : liste ordonnée d'uids de créatures. L'index = la position (config.squad.positions),
 * et chaque position influence le combat (stats, point d'apparition, "aggro" = probabilité d'être ciblé).
 */
export class SquadManager {
  constructor(game) { this.game = game; }

  get list() { return this.game.state.squad; }
  positions() { return this.game.data.config.squad.positions; }
  positionDef(index) { return this.positions()[index] || this.positions()[this.positions().length - 1]; }

  /** Taille max = taille de base + bonus de recherche (plafonnée par le nombre de positions définies). */
  maxSize() { return Math.min(this.positions().length, this.game.data.config.squad.baseSize + this.game.research.bonus('squadSize')); }

  members() { return this.list.map((uid) => this.game.state.getCreature(uid)).filter(Boolean); }
  has(uid) { return this.list.includes(uid); }

  add(uid) {
    if (!this.game.state.getCreature(uid)) return { ok: false, reason: 'Créature introuvable' };
    if (this.has(uid)) return { ok: false, reason: 'Déjà dans l\'escouade' };
    if (this.list.length >= this.maxSize()) return { ok: false, reason: 'Escouade pleine' };
    this.list.push(uid);
    this.changed();
    return { ok: true };
  }

  remove(uid) {
    const i = this.list.indexOf(uid);
    if (i < 0) return { ok: false, reason: 'Pas dans l\'escouade' };
    this.list.splice(i, 1);
    this.changed();
    return { ok: true };
  }

  /** Échange la créature à l'index `from` avec celle à l'index `to`. */
  swap(from, to) {
    if (from === to || from < 0 || to < 0 || from >= this.list.length || to >= this.list.length) return { ok: false, reason: 'Position invalide' };
    [this.list[from], this.list[to]] = [this.list[to], this.list[from]];
    this.changed();
    return { ok: true };
  }

  /** Retire du squad les créatures en trop si la taille max a diminué / uids invalides. */
  sanitize() {
    const seen = new Set();
    this.game.state.squad = this.list.filter((uid) => this.game.state.getCreature(uid) && !seen.has(uid) && seen.add(uid)).slice(0, this.maxSize());
  }

  /** Comparaison de deux créatures : [{ stat, a, b, diff }]. */
  compare(uidA, uidB) {
    const a = this.game.state.getCreature(uidA), b = this.game.state.getCreature(uidB);
    if (!a || !b) return [];
    return this.game.data.config.stats.map((s) => ({ stat: s, a: a.stats[s.id], b: b.stats[s.id], diff: Math.round((a.stats[s.id] - b.stats[s.id]) * 10) / 10 }));
  }

  changed() { this.game.bus.emit('squad:changed', {}); }
}
