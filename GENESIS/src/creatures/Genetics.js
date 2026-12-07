import { mergePassives } from './Passives.js';
/**
 * Système génétique : inventaire de gènes, installation / retrait / remplacement,
 * compatibilité, coûts, niveaux, fragments, synergies.
 * Un "gène" (définition) vit dans genes.json ; une "instance" { uid, id, level } vit dans l'inventaire.
 */
export class GeneticsManager {
  constructor(game) { this.game = game; }

  get cfg() { return this.game.data.config; }
  def(geneId) { return this.game.data.genes[geneId] || null; }
  slotIds() { return this.cfg.geneSlots.map((s) => s.id); }

  // ---------- Inventaire ----------
  addGene(geneId, level = 1) {
    if (!this.def(geneId)) return null;
    const inst = { uid: this.game.state.nextId('g'), id: geneId, level };
    this.game.state.geneInventory.push(inst);
    this.game.bus.emit('genetics:changed', {});
    return inst;
  }

  equippedBy(geneUid) { return this.game.state.creatures.find((c) => Object.values(c.genes).includes(geneUid)) || null; }

  isUnlocked(geneDef) { return !geneDef.requiresFlag || this.game.research.hasFlag(geneDef.requiresFlag); }

  maxLevel(geneDef) { return geneDef.maxLevel ?? this.cfg.genes.maxLevel; }

  // ---------- Compatibilité & coûts ----------
  checkCompat(creature, geneDef) {
    if (!geneDef) return { ok: false, reason: 'Gène inconnu' };
    if (!this.slotIds().includes(geneDef.slot)) return { ok: false, reason: 'Emplacement invalide' };
    if (!this.isUnlocked(geneDef)) return { ok: false, reason: 'Recherche requise' };
    if (geneDef.compatibleSpecies?.length && !geneDef.compatibleSpecies.includes(creature.speciesId)) return { ok: false, reason: 'Espèce incompatible' };
    if (geneDef.incompatibleSpecies?.includes(creature.speciesId)) return { ok: false, reason: 'Espèce incompatible' };
    if (geneDef.minStage && creature.stageIndex(this.cfg) < this.cfg.stages.findIndex((s) => s.id === geneDef.minStage)) return { ok: false, reason: `Stade ${geneDef.minStage} requis` };
    return { ok: true };
  }

  installCost(geneDef) { return geneDef.installCost || {}; }

  upgradeCost(inst) {
    const def = this.def(inst.id);
    const u = def.upgrade || this.cfg.genes.defaultUpgrade;
    const cost = {};
    for (const [res, n] of Object.entries(u.base)) cost[res] = Math.round(n * Math.pow(u.growth, inst.level - 1));
    return cost;
  }

  // ---------- Actions ----------
  /** Installe (ou remplace) un gène sur une créature. Renvoie { ok, reason?, replaced? }. */
  install(creatureUid, geneUid) {
    const { state, resources, bus } = this.game;
    const c = state.getCreature(creatureUid);
    const inst = state.getGeneInstance(geneUid);
    if (!c || !inst) return { ok: false, reason: 'Introuvable' };
    const def = this.def(inst.id);
    const compat = this.checkCompat(c, def);
    if (!compat.ok) return compat;
    const owner = this.equippedBy(geneUid);
    if (owner) return { ok: false, reason: `Déjà installé sur ${owner.name}` };
    if (c.genes[def.slot] === geneUid) return { ok: false, reason: 'Déjà installé' };
    const cost = this.installCost(def);
    if (!resources.canAfford(cost)) return { ok: false, reason: 'Ressources insuffisantes' };
    resources.spend(cost);
    const replaced = c.genes[def.slot] || null;   // l'ancien gène retourne simplement dans l'inventaire
    c.genes[def.slot] = geneUid;
    c.recalculate(this.game);
    bus.emit('genetics:changed', { creature: c });
    bus.emit('creature:changed', { creature: c });
    return { ok: true, replaced };
  }

  /** Retire le gène d'un emplacement (gratuit). Le gène retourne dans l'inventaire. */
  remove(creatureUid, slotId) {
    const c = this.game.state.getCreature(creatureUid);
    if (!c || !c.genes[slotId]) return { ok: false, reason: 'Emplacement vide' };
    c.genes[slotId] = null;
    c.recalculate(this.game);
    this.game.bus.emit('genetics:changed', { creature: c });
    this.game.bus.emit('creature:changed', { creature: c });
    return { ok: true };
  }

  upgrade(geneUid) {
    const { state, resources, bus } = this.game;
    const inst = state.getGeneInstance(geneUid);
    if (!inst) return { ok: false, reason: 'Introuvable' };
    const def = this.def(inst.id);
    if (inst.level >= this.maxLevel(def)) return { ok: false, reason: 'Niveau maximum' };
    const cost = this.upgradeCost(inst);
    if (!resources.canAfford(cost)) return { ok: false, reason: 'Ressources insuffisantes' };
    resources.spend(cost);
    inst.level++;
    const owner = this.equippedBy(geneUid);
    if (owner) owner.recalculate(this.game);
    bus.emit('genetics:changed', { creature: owner });
    if (owner) bus.emit('creature:changed', { creature: owner });
    return { ok: true, level: inst.level };
  }

  // ---------- Fragments ----------
  fragmentsNeeded(geneDef) { return geneDef.fragmentsToCraft ?? this.cfg.genes.fragmentsToCraft; }

  addFragments(geneId, n) {
    if (!this.def(geneId) || n <= 0) return;
    const f = this.game.state.geneFragments;
    f[geneId] = (f[geneId] || 0) + Math.floor(n);
    this.game.bus.emit('genetics:changed', {});
  }

  craftGene(geneId) {
    const def = this.def(geneId);
    const f = this.game.state.geneFragments;
    if (!def) return { ok: false, reason: 'Gène inconnu' };
    if (def.obtain) return { ok: false, reason: def.obtain === 'mutation' ? 'Obtenu uniquement par mutation' : 'Obtenu uniquement par hybridation' };
    if (!this.isUnlocked(def)) return { ok: false, reason: 'Recherche requise' };
    const need = this.fragmentsNeeded(def);
    if ((f[geneId] || 0) < need) return { ok: false, reason: 'Fragments insuffisants' };
    f[geneId] -= need;
    if (f[geneId] <= 0) delete f[geneId];
    return { ok: true, gene: this.addGene(geneId) };
  }

  /** Puissance indicative d'une créature (sert à comparer deux gènes). */
  power(c) { const t = c.stats; return t.hp * 0.2 + t.atk * 2 + t.def * 1.5 + (t.spd || 0) * 0.5 + (c.skills?.length || 0) * 8 + (c.synergies?.length || 0) * 15; }

  /**
   * Équipe automatiquement les gènes les plus adaptés (essai de chaque candidat libre, on garde le plus puissant ;
   * à égalité ou sans effet mesurable : le plus récent). Ne vole jamais un gène d'une autre créature.
   */
  autoEquip(creatureUid) {
    const g = this.game, c = g.state.getCreature(creatureUid);
    if (!c) return { ok: false, reason: 'Introuvable' };
    let changed = 0, skipped = 0;
    for (const slot of this.slotIds()) {
      const cur = c.genes[slot] || null;
      const cands = g.state.geneInventory.map((inst, order) => ({ inst, order, def: this.def(inst.id) }))
        .filter((x) => x.def && x.def.slot === slot && x.inst.uid !== cur && this.checkCompat(c, x.def).ok && !this.equippedBy(x.inst.uid));
      if (!cands.length) continue;
      c.recalculate(g); const base = cur ? this.power(c) : -1;
      for (const x of cands) { c.genes[slot] = x.inst.uid; c.recalculate(g); x.score = this.power(c); }
      c.genes[slot] = cur; c.recalculate(g);
      cands.sort((a, b) => b.score - a.score || b.order - a.order);
      let done = false;
      for (const x of cands) {
        if (cur && x.score <= base) break;
        if (this.install(c.uid, x.inst.uid).ok) { changed++; done = true; break; }
      }
      if (!done && (!cur || cands.some((x) => x.score > base))) skipped++;
    }
    c.recalculate(g);
    if (!changed) return { ok: false, reason: skipped ? 'Ressources insuffisantes pour installer' : 'Aucun gène libre mieux adapté' };
    return { ok: true, changed, skipped };
  }

  /** Fabrique tous les gènes possibles avec les fragments disponibles. */
  craftAll() {
    const made = {}; let total = 0;
    for (const def of Object.values(this.game.data.genes)) {
      while (this.craftGene(def.id).ok) { made[def.id] = (made[def.id] || 0) + 1; total++; }
    }
    if (!total) return { ok: false, reason: 'Pas assez de fragments' };
    this.game.bus.emit('genetics:changed', {});
    return { ok: true, total, made };
  }

  // ---------- Calcul des modificateurs ----------
  /**
   * Agrège les effets de tous les gènes installés + synergies actives.
   * @returns {{mods:Object, skills:string[], ai:Object, synergies:string[], genes:string[]}}
   */
  collectModifiers(creature) {
    const { state, data } = this.game;
    const mods = {}, skills = [], tags = {}, installed = [], passives = {};
    let ai = {};
    const addMods = (stats, scale = 1) => {
      for (const [stat, m] of Object.entries(stats || {})) {
        const t = (mods[stat] ??= { add: 0, pct: 0 });
        t.add += (m.add || 0) * scale; t.pct += (m.pct || 0) * scale;
      }
    };
    for (const slot of data.config.geneSlots) {
      const inst = state.getGeneInstance(creature.genes[slot.id]);
      const def = inst && data.genes[inst.id];
      if (!def) continue;
      const scale = 1 + data.config.genes.levelScale * (inst.level - 1);
      addMods(def.stats, scale);
      mergePassives(passives, def.passives, scale);
      if (def.ability && data.skills[def.ability]) skills.push(def.ability);
      if (def.ai) ai = { ...ai, ...def.ai };
      for (const t of def.tags || []) tags[t] = (tags[t] || 0) + 1;
      installed.push(def.id);
    }
    const synergies = [];
    for (const syn of data.synergies) {
      const r = syn.requires || {};
      const okGenes = (r.genes || []).every((id) => installed.includes(id));
      const okTags = Object.entries(r.tags || {}).every(([t, n]) => (tags[t] || 0) >= n);
      if (okGenes && okTags) { synergies.push(syn.id); addMods(syn.stats); mergePassives(passives, syn.passives); }
    }
    return { mods, skills, ai, synergies, genes: installed, passives };
  }
}
