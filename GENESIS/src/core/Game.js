import { EventBus } from './EventBus.js';
import { GameState } from './GameState.js';
import { ResourceManager } from './ResourceManager.js';
import { SaveManager } from './SaveManager.js';
import { IdleManager } from './IdleManager.js';
import { BuildingManager } from '../laboratory/Building.js';
import { ResearchManager } from '../laboratory/Research.js';
import { Incubator } from '../laboratory/Incubator.js';
import { Fusion } from '../creatures/Fusion.js';
import { Mutation } from '../laboratory/Mutation.js';
import { Cloning } from '../laboratory/Cloning.js';
import { GeneticsManager } from '../creatures/Genetics.js';
import { EvolutionManager } from '../creatures/Evolution.js';
import { CreatureFactory } from '../creatures/CreatureFactory.js';
import { SquadManager } from '../creatures/Squad.js';
import { LootManager } from '../dungeon/LootManager.js';
import { DungeonManager } from '../dungeon/DungeonManager.js';

/**
 * Point central : assemble tous les systèmes et fait tourner la boucle de jeu (tick 4x/s, indépendante du rendu).
 * Aucun accès au DOM ici : le jeu est testable sous Node (voir tests/).
 */
export class Game {
  constructor(data, { storage } = {}) {
    this.data = data;
    this.config = data.config;
    this.bus = new EventBus();
    this.state = new GameState();
    this.resources = new ResourceManager(this);
    this.research = new ResearchManager(this);
    this.buildings = new BuildingManager(this);
    this.genetics = new GeneticsManager(this);
    this.factory = new CreatureFactory(this);
    this.evolution = new EvolutionManager(this);
    this.squad = new SquadManager(this);
    this.incubator = new Incubator(this);
    this.fusion = new Fusion(this);
    this.mutation = new Mutation(this);
    this.cloning = new Cloning(this);
    this.loot = new LootManager(this);
    this.dungeons = new DungeonManager(this);
    this.idle = new IdleManager(this);
    this.saves = new SaveManager(this, storage);
    this.lastTick = Date.now();
    this.sinceSave = 0;
    this.timer = null;
  }

  /** Nouvelle partie à partir de config.startState. */
  newGame() {
    const s = this.state, start = this.config.startState;
    s.reset();
    for (const r of this.config.resources) s.resources[r.id] = start.resources[r.id] || 0;
    for (const b of Object.keys(this.data.buildings)) s.buildings[b] = start.buildings[b] || 0;
    s.unlockedSpecies = [...start.unlockedSpecies];
    this.research.invalidate();
    for (const id of start.genes) this.genetics.addGene(id);
    for (const c of start.creatures) { const cr = this.factory.create(c.species, { name: c.name }); if (cr && s.squad.length < this.squad.maxSize()) s.squad.push(cr.uid); }
    this.dungeons.refreshUnlocks();
    for (const id of start.unlockedDungeons) this.state.getDungeonProgress(id).unlocked = true;
    s.settings.autoExploreDungeon = start.unlockedDungeons[0] || null;
    this.recalcAll();
  }

  /** Charge la sauvegarde (ou crée une partie), applique la progression hors ligne, démarre la boucle. */
  start({ loop = true } = {}) {
    const result = this.saves.load();
    if (result.status === 'new') this.newGame();
    const elapsed = (Date.now() - this.state.lastSave) / 1000;
    let offline = null;
    if (result.status !== 'new' && elapsed > 1) offline = this.idle.applyOffline(elapsed);
    this.lastTick = Date.now();
    this.saves.save();
    if (loop) this.timer = setInterval(() => this.tick(), 250);
    this.bus.emit('game:started', { result, offline });
    return { ...result, offline };
  }

  stop() { clearInterval(this.timer); this.timer = null; }

  recalcAll() {
    this.squad.sanitize();
    for (const c of this.state.creatures) c.recalculate(this);
    this.bus.emit('creature:changed', {});
  }

  /** Un pas de la boucle de jeu. Si l'onglet a dormi longtemps (> 5 s), on traite l'écart comme du hors-ligne. */
  tick(now = Date.now()) {
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (dt <= 0) return;
    if (dt > 5) { this.idle.applyOffline(dt); this.state.stats.playSeconds += dt; return; }
    this.state.stats.playSeconds += dt;
    this.resources.tick(dt);
    this.research.update(now);
    this.incubator.update(now);
    this.dungeons.update(dt);
    this.bus.emit('tick', { dt });
    this.sinceSave += dt;
    if (this.sinceSave >= this.config.autosaveSeconds) { this.sinceSave = 0; this.saves.save(); }
  }
}
