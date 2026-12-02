/**
 * Gestionnaire de récompenses et de butin.
 * Tables de butin (enemies.json) : { type: "resource"|"fragment"|"gene", id, min, max, chance }
 * Un "sac" (bag) accumule le butin d'une exploration : { resources:{}, fragments:{}, genes:[] }.
 */
export class LootManager {
  constructor(game, rng = Math.random) { this.game = game; this.rng = rng; }

  newBag() { return { resources: {}, fragments: {}, genes: [] }; }

  /** Tire les drops d'une table. Renvoie [{ type, id, amount }]. */
  roll(table = []) {
    const drops = [];
    const lootPct = this.game.research.bonus('lootPct');
    for (const e of table) {
      if (this.rng() > (e.chance ?? 1)) continue;
      const min = e.min ?? 1, max = e.max ?? min;
      let amount = min + Math.floor(this.rng() * (max - min + 1));
      if (e.type === 'resource') amount = Math.max(1, Math.round(amount * (1 + lootPct)));
      if (e.type === 'gene') amount = 1;
      drops.push({ type: e.type, id: e.id, amount });
    }
    return drops;
  }

  addToBag(bag, drops) {
    for (const d of drops) {
      if (d.type === 'resource') bag.resources[d.id] = (bag.resources[d.id] || 0) + d.amount;
      else if (d.type === 'fragment') bag.fragments[d.id] = (bag.fragments[d.id] || 0) + d.amount;
      else if (d.type === 'gene') for (let i = 0; i < d.amount; i++) bag.genes.push(d.id);
    }
    return bag;
  }

  mergeBags(a, b) {
    for (const [k, v] of Object.entries(b.resources)) a.resources[k] = (a.resources[k] || 0) + v;
    for (const [k, v] of Object.entries(b.fragments)) a.fragments[k] = (a.fragments[k] || 0) + v;
    a.genes.push(...b.genes);
    return a;
  }

  /** Distribue un sac au joueur. `ratio` < 1 (retraite/défaite) réduit ressources et fragments ; les gènes ne sont gardés que si ratio >= 1. */
  grant(bag, ratio = 1) {
    const g = this.game;
    const granted = this.newBag();
    for (const [id, n] of Object.entries(bag.resources)) {
      const v = Math.floor(n * ratio);
      if (v > 0) { g.resources.add(id, v, { silent: true }); granted.resources[id] = v; }
    }
    for (const [id, n] of Object.entries(bag.fragments)) {
      const v = Math.floor(n * ratio);
      if (v > 0) { g.genetics.addFragments(id, v); granted.fragments[id] = v; }
    }
    if (ratio >= 1) for (const id of bag.genes) { if (g.genetics.addGene(id)) granted.genes.push(id); }
    g.bus.emit('resources:changed', {});
    return granted;
  }

  /** Espérance d'une table (pour la simulation hors ligne) : { resources:{id:qty}, fragments:{id:qty}, genes:{id:proba} }. */
  expected(table = []) {
    const out = { resources: {}, fragments: {}, genes: {} };
    const lootPct = this.game.research.bonus('lootPct');
    for (const e of table) {
      const c = e.chance ?? 1, avg = ((e.min ?? 1) + (e.max ?? e.min ?? 1)) / 2;
      if (e.type === 'resource') out.resources[e.id] = (out.resources[e.id] || 0) + c * avg * (1 + lootPct);
      else if (e.type === 'fragment') out.fragments[e.id] = (out.fragments[e.id] || 0) + c * avg;
      else if (e.type === 'gene') out.genes[e.id] = (out.genes[e.id] || 0) + c;
    }
    return out;
  }

  /** Convertit un bag de récompenses fixes ({credits: 300, rare: 2}) en sac. */
  bagFromRewards(rewards = {}) {
    const bag = this.newBag();
    for (const [id, n] of Object.entries(rewards)) bag.resources[id] = n;
    return bag;
  }
}
