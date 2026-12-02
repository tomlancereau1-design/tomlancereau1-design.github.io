import { evalFormula } from './Building.js';

/**
 * Arbre de recherche (research.json) : prérequis, coût, durée (temps réel, continue hors ligne), effets permanents.
 * Effets : prodMult{resource} | statPct{stat} | flag{flag} | squadSize | offlineHours | xpPct | lootPct
 */
export class ResearchManager {
  constructor(game) { this.game = game; this._cache = null; }

  get defs() { return this.game.data.research; }
  isDone(id) { return this.game.state.research.done.includes(id); }
  get active() { return this.game.state.research.active; }

  invalidate() { this._cache = null; }

  _build() {
    const c = { sums: {}, flags: new Set() };
    for (const id of this.game.state.research.done) {
      for (const e of this.defs[id]?.effects || []) {
        if (e.type === 'flag') { c.flags.add(e.flag); continue; }
        const key = `${e.type}|${e.resource ?? e.stat ?? ''}`;
        c.sums[key] = (c.sums[key] || 0) + (e.value || 0);
      }
    }
    return (this._cache = c);
  }

  /** Somme des bonus d'un type (ex: bonus('prodMult','dna') ; bonus('squadSize')). */
  bonus(type, key = '') { return (this._cache || this._build()).sums[`${type}|${key}`] || 0; }
  hasFlag(flag) { return (this._cache || this._build()).flags.has(flag); }

  /** Vitesse de recherche (Centre de recherche). */
  speed() { return Math.max(0.1, this.game.buildings.effectValue('research_center', 'speed') || 1); }
  duration(id) { return Math.max(1, this.defs[id].time / this.speed()); }

  /** 'done' | 'active' | 'available' | 'locked' + raison éventuelle. */
  status(id) {
    const d = this.defs[id];
    if (!d) return { state: 'locked', reason: 'Inconnue' };
    if (this.isDone(id)) return { state: 'done' };
    if (this.active?.id === id) return { state: 'active' };
    const missing = (d.requires || []).filter((r) => !this.isDone(r));
    if (missing.length) return { state: 'locked', reason: `Prérequis : ${missing.map((m) => this.defs[m]?.name || m).join(', ')}` };
    for (const [b, lv] of Object.entries(d.requiresBuilding || {})) {
      if (this.game.buildings.level(b) < lv) return { state: 'locked', reason: `${this.game.data.buildings[b]?.name || b} niveau ${lv} requis` };
    }
    return { state: 'available' };
  }

  canStart(id) {
    const s = this.status(id);
    if (s.state !== 'available') return { ok: false, reason: s.reason || s.state };
    if (this.active) return { ok: false, reason: 'Une recherche est déjà en cours' };
    if (!this.game.resources.canAfford(this.defs[id].cost)) return { ok: false, reason: 'Ressources insuffisantes' };
    return { ok: true };
  }

  start(id) {
    const check = this.canStart(id);
    if (!check.ok) return check;
    this.game.resources.spend(this.defs[id].cost);
    const now = Date.now();
    this.game.state.research.active = { id, startedAt: now, endsAt: now + this.duration(id) * 1000 };
    this.game.bus.emit('research:changed', { id });
    return { ok: true };
  }

  /** Termine la recherche active si le temps est écoulé. Renvoie les ids terminés. */
  update(now = Date.now()) {
    const a = this.active;
    if (!a || a.endsAt > now) return [];
    const done = this.game.state.research.done;
    if (!done.includes(a.id)) done.push(a.id);
    this.game.state.research.active = null;
    this.invalidate();
    // Les bonus peuvent modifier les stats / la taille d'escouade
    this.game.recalcAll();
    this.game.bus.emit('research:completed', { id: a.id });
    this.game.bus.emit('research:changed', { id: a.id });
    return [a.id];
  }

  progress(now = Date.now()) {
    const a = this.active;
    return a ? Math.min(1, Math.max(0, (now - a.startedAt) / (a.endsAt - a.startedAt))) : 0;
  }
}
