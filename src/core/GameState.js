/**
 * État mutable du jeu. Contient uniquement des données (pas de logique de gameplay).
 * La sérialisation / validation est gérée par SaveManager.
 */
export class GameState {
  constructor() { this.reset(); }

  reset() {
    this.resources = {};       // { dna: 12.5, ... }
    this.buildings = {};       // { gene_extractor: 3, ... } niveau (0 = non construit)
    this.creatures = [];       // instances de Creature
    this.geneInventory = [];   // [{ uid, id, level }] instances de gènes possédées
    this.geneFragments = {};   // { geneId: nombre }
    this.squad = [];           // uids de créatures ; l'index = la position
    this.unlockedSpecies = [];
    this.research = { done: [], active: null }; // active: { id, endsAt, startedAt }
    this.incubations = [];     // [{ species, startedAt, endsAt }]
    this.dungeons = {};        // { id: { unlocked, clears, bestRoom, firstCleared } }
    this.settings = { combatSpeed: 1, autoAdvance: true, autoExplore: false, autoExploreDungeon: null, renderStyle: 'wire', effects: true, quality: 'auto', tutorialDone: false };
    this.stats = { kills: 0, runsStarted: 0, runsCompleted: 0, runsFailed: 0, playSeconds: 0 };
    this.idCounter = 1;
    this.lastSave = Date.now();
  }

  /** Génère un identifiant unique persistant (ex: "c_1a"). */
  nextId(prefix) { return `${prefix}_${(this.idCounter++).toString(36)}`; }

  getCreature(uid) { return this.creatures.find((c) => c.uid === uid) || null; }
  getGeneInstance(uid) { return this.geneInventory.find((g) => g.uid === uid) || null; }
  isSpeciesUnlocked(id) { return this.unlockedSpecies.includes(id); }
  getDungeonProgress(id) {
    return (this.dungeons[id] ??= { unlocked: false, clears: 0, bestRoom: 0, firstCleared: false });
  }
}
