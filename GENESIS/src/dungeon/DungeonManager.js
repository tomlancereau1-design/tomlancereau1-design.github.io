import { CombatManager } from '../combat/CombatManager.js';
import { createCreatureUnit } from '../combat/Unit.js';
import { createEnemyUnit } from '../combat/Enemy.js';
import { DamageCalculator } from '../combat/DamageCalculator.js';
import { generateRooms, roomScale } from './RoomGenerator.js';

/**
 * Orchestration d'une exploration : lancer, enchaîner les salles, combats, événements,
 * récompenses, fin de donjon, déblocage du suivant, progression, et simulation hors ligne.
 * `run` (exploration en cours) n'est PAS sauvegardée : quitter la page abandonne l'exploration.
 */
export class DungeonManager {
  constructor(game) {
    this.game = game;
    this.run = null;
    this.lastResult = null;
    this.advanceT = 0;
    this.lastDriven = 0;
  }

  get cfg() { return this.game.data.config.dungeon; }
  def(id) { return this.game.data.dungeons[id] || null; }
  list() { return Object.values(this.game.data.dungeons); }
  progress(id) { return this.game.state.getDungeonProgress(id); }
  isUnlocked(id) { return !!this.progress(id).unlocked; }
  get active() { return !!this.run; }

  /** Débloque les donjons sans prérequis ou dont le prérequis est terminé (après chargement/nouvelle partie). */
  refreshUnlocks() {
    for (const d of this.list()) {
      const p = this.progress(d.id);
      if (!d.unlockedBy || this.progress(d.unlockedBy).firstCleared) p.unlocked = true;
    }
  }

  canStart(id) {
    if (this.run) return { ok: false, reason: 'Exploration déjà en cours' };
    if (!this.def(id)) return { ok: false, reason: 'Donjon inconnu' };
    if (!this.isUnlocked(id)) return { ok: false, reason: 'Donjon verrouillé' };
    if (!this.game.squad.members().length) return { ok: false, reason: 'Escouade vide' };
    return { ok: true };
  }

  start(id, rng = Math.random) {
    const check = this.canStart(id);
    if (!check.ok) return check;
    const members = this.game.squad.members();
    this.run = {
      dungeonId: id, rooms: generateRooms(this.game, id, rng), roomIndex: 0, phase: 'idle',
      bag: this.game.loot.newBag(), roomBag: null, kills: 0, roomXp: 0,
      hp: Object.fromEntries(members.map((m) => [m.uid, 1])), combat: null, event: null, log: []
    };
    this.lastResult = null;
    this.game.state.stats.runsStarted++;
    this.game.bus.emit('dungeon:started', { run: this.run });
    this.startRoom();
    return { ok: true };
  }

  get room() { return this.run?.rooms[this.run.roomIndex] || null; }

  startRoom() {
    const run = this.run, room = this.room;
    if (!run || !room) return;
    const bp = this.progress(run.dungeonId);
    bp.bestRoom = Math.max(bp.bestRoom, room.index);
    run.roomXp = 0;
    if (room.type === 'event') {
      run.phase = 'event';
      run.event = this.game.data.events[room.eventId];
      this.game.bus.emit('dungeon:event', { run, event: run.event });
      this.game.bus.emit('dungeon:changed', { run });
      return;
    }
    const players = this.game.squad.members().map((m, i) => createCreatureUnit(m, i, this.game, run.hp[m.uid] ?? 1));
    const enemies = room.enemies.map((e, i) => createEnemyUnit(this.game.data.enemies[e.id], e.scale, this.game, i));
    const combat = new CombatManager(this.game);
    combat.bus.on('death', ({ unit }) => this.onDeath(unit));
    combat.bus.on('victory', () => this.onRoomVictory());
    combat.bus.on('defeat', () => this.finish(false, 'defeat'));
    combat.setup(players, enemies);
    run.combat = combat;
    run.phase = 'combat';
    this.game.bus.emit('dungeon:combat', { run, combat, room });
    this.game.bus.emit('dungeon:changed', { run });
  }

  onDeath(unit) {
    const run = this.run;
    if (!run || unit.team !== 'enemy') return;
    run.kills++;
    this.game.state.stats.kills++;
    run.roomXp += unit.xp;
    this.game.loot.addToBag(run.bag, this.game.loot.roll(unit.loot));
    this.game.bus.emit('dungeon:changed', { run });
  }

  onRoomVictory() {
    const run = this.run;
    if (!run) return;
    // PV restants conservés pour la salle suivante ; XP partagée par l'escouade
    for (const u of run.combat.units.filter((x) => x.team === 'player' && !x.temp)) run.hp[u.source.uid] = u.alive ? u.hp / u.maxHp : 0;
    for (const m of this.game.squad.members()) m.addXp(this.game, run.roomXp);
    this.game.bus.emit('creature:changed', {});
    this.afterRoom();
  }

  /** Après une salle (combat gagné ou événement résolu). */
  afterRoom() {
    const run = this.run;
    run.phase = 'roomCleared';
    run.combat = run.combat && run.combat.state === 'victory' ? run.combat : null;
    if (run.roomIndex >= run.rooms.length - 1) { this.finish(true, 'completed'); return; }
    this.advanceT = this.cfg.autoAdvanceDelay;
    this.game.bus.emit('dungeon:roomCleared', { run });
    this.game.bus.emit('dungeon:changed', { run });
  }

  nextRoom() {
    const run = this.run;
    if (!run || run.phase !== 'roomCleared') return { ok: false };
    // repos entre les salles : soigne un pourcentage (ressuscite les créatures tombées à ce pourcentage)
    const heal = this.game.data.config.combat.restHealPct;
    for (const uid of Object.keys(run.hp)) run.hp[uid] = Math.min(1, run.hp[uid] + heal);
    run.roomIndex++;
    run.combat = null;
    this.startRoom();
    return { ok: true };
  }

  /** Résout une salle événement : applique les effets du choix. */
  resolveEvent(choiceIndex) {
    const run = this.run;
    if (!run || run.phase !== 'event') return { ok: false };
    const choice = run.event.choices[choiceIndex];
    if (!choice) return { ok: false };
    const rng = this.game.loot.rng;
    const result = { gains: [], losses: [], notes: [] };
    const g = this.game;
    for (const e of choice.effects || []) {
      if (e.chance !== undefined && rng() > e.chance) { if (e.type === 'damageSquad') result.notes.push('Vous évitez le piège !'); else result.notes.push('Vous ne trouvez rien de plus.'); continue; }
      const amount = e.min !== undefined ? e.min + Math.floor(rng() * ((e.max ?? e.min) - e.min + 1)) : e.amount;
      switch (e.type) {
        case 'resource': g.loot.addToBag(run.bag, [{ type: 'resource', id: e.id, amount }]); { const d = g.resources.getDef(e.id); result.gains.push(`${d?.icon || ''} +${amount} ${d?.name || e.id}`); } break;
        case 'fragment': g.loot.addToBag(run.bag, [{ type: 'fragment', id: e.id, amount }]); result.gains.push(`🧩 +${amount} fragment(s) : ${g.data.genes[e.id]?.name || e.id}`); break;
        case 'gene': g.loot.addToBag(run.bag, [{ type: 'gene', id: e.id, amount: 1 }]); result.gains.push(`🧬 Gène : ${g.data.genes[e.id]?.name || e.id}`); break;
        case 'healSquad': for (const uid of Object.keys(run.hp)) run.hp[uid] = Math.min(1, Math.max(run.hp[uid], 0.1) + e.pct); result.gains.push(`❤️ Escouade soignée de ${Math.round(e.pct * 100)}% PV`); break;
        case 'damageSquad': for (const uid of Object.keys(run.hp)) run.hp[uid] = Math.max(0.05, run.hp[uid] - e.pct); result.losses.push(`💥 Escouade blessée : −${Math.round(e.pct * 100)}% PV`); break;
        default: break;
      }
    }
    if (!result.gains.length && !result.losses.length && !result.notes.length) result.notes.push('Vous passez votre chemin : rien gagné, rien perdu.');
    const messages = [...result.gains, ...result.losses, ...result.notes];
    run.event = null;
    g.bus.emit('dungeon:eventResolved', { messages, result });
    this.afterRoom();
    return { ok: true, messages, result };
  }

  retreat() { return this.run ? (this.finish(false, 'retreat'), { ok: true }) : { ok: false }; }

  /** Fin d'exploration. Succès = tout le butin + récompenses du donjon ; sinon une partie (config.dungeon.retreatKeepPct). */
  finish(success, reason) {
    const run = this.run;
    if (!run) return null;
    const dg = this.def(run.dungeonId);
    const p = this.progress(run.dungeonId);
    const g = this.game;
    let firstClear = false;
    if (success) {
      firstClear = !p.firstCleared;
      const rewards = firstClear ? dg.rewards?.firstClear : dg.rewards?.clear;
      g.loot.mergeBags(run.bag, g.loot.bagFromRewards(rewards));
      p.clears++; p.firstCleared = true; p.bestRoom = run.rooms.length - 1;
      g.state.stats.runsCompleted++;
      this.refreshUnlocks();
    } else g.state.stats.runsFailed++;
    const known = new Set([...g.state.geneInventory.map((x) => x.id), ...Object.entries(g.state.geneFragments).filter(([, n]) => n > 0).map(([id]) => id)]);
    const granted = g.loot.grant(run.bag, success ? 1 : this.cfg.retreatKeepPct);
    granted.newGenes = [...new Set([...granted.genes, ...Object.keys(granted.fragments)])].filter((id) => !known.has(id));
    const result = { success, reason, dungeonId: run.dungeonId, roomsCleared: success ? run.rooms.length : run.roomIndex, total: run.rooms.length, kills: run.kills, granted, firstClear };
    this.lastResult = result;
    this.run = null;
    g.bus.emit('dungeon:finished', result);
    g.bus.emit('dungeon:changed', { run: null });
    g.saves.save();
    return result;
  }

  /** Avance le combat en cours (appelé par la scène Phaser à chaque frame, ou par le tick du jeu en secours). */
  stepCombat(dtSeconds) {
    this.lastDriven = Date.now();
    const c = this.run?.combat;
    if (c && c.state === 'running') c.update(dtSeconds * this.game.state.settings.combatSpeed);
  }

  /** Appelé à chaque tick du jeu : avance auto entre les salles + pilote le combat si aucun rendu ne le fait. */
  update(dt) {
    const run = this.run;
    if (!run) return;
    if (run.phase === 'combat' && Date.now() - this.lastDriven > 1500) this.stepCombat(Math.min(dt, 1));
    if (run.phase === 'roomCleared' && this.game.state.settings.autoAdvance) {
      this.advanceT -= dt;
      if (this.advanceT <= 0) this.nextRoom();
    }
  }

  // ======================================================================
  //   Simulation mathématique (hors ligne / exploration automatique)
  // ======================================================================
  /** Estime une exploration complète sans animation. Renvoie { success, roomsCleared, duration, bag, xp }. */
  simulateRun(dungeonId) {
    const { game } = this;
    const data = game.data, cfg = data.config.combat, dg = this.def(dungeonId);
    const members = game.squad.members();
    const players = members.map((m, i) => createCreatureUnit(m, i, game, 1));
    const sd = data.statuses;
    const names = dg.rooms || data.layouts[dg.layout] || [];
    const avgPool = () => {
      const tot = dg.enemyPool.reduce((s, p) => s + (p.weight ?? 1), 0);
      return dg.enemyPool.map((p) => ({ id: p.id, w: (p.weight ?? 1) / tot }));
    };
    const playerDefAvg = players.reduce((s, u) => s + u.stats.def, 0) / Math.max(1, players.length);
    const unitDps = (u, vsDef) => {
      let dps = DamageCalculator.expected(u.stats, vsDef, u.attack.power, cfg) / ((u.attack.cooldown * cfg.attackRefSpeed) / Math.max(20, u.stats.spd));
      for (const s of u.skills) {
        const sk = s.def;
        if (sk.type === 'damage') dps += DamageCalculator.expected(u.stats, vsDef, sk.power || 1, cfg) * (sk.aoeRadius ? 1.8 : 1) / Math.max(1, sk.cooldown);
      }
      return dps;
    };
    const poolMax = players.reduce((s, u) => s + u.maxHp, 0);
    let pool = poolMax;
    const bag = game.loot.newBag();
    let duration = 0, xp = 0, cleared = 0, success = true;
    const addExpected = (table, n) => {
      const ex = game.loot.expected(table);
      for (const [k, v] of Object.entries(ex.resources)) bag.resources[k] = (bag.resources[k] || 0) + v * n;
      for (const [k, v] of Object.entries(ex.fragments)) bag.fragments[k] = (bag.fragments[k] || 0) + v * n;
      for (const [k, v] of Object.entries(ex.genes)) bag.genes.push({ id: k, p: v * n });
    };
    for (const [ri, name] of names.entries()) {
      const t = data.roomTemplates[name];
      const scale = roomScale(game, dg, t, ri, names.length);
      duration += this.game.data.config.offline.travelSecondsPerRoom;
      if (t.type === 'event') { cleared++; continue; }
      // composition moyenne de la salle
      const foes = [];
      if (t.type === 'boss') {
        foes.push({ def: data.enemies[dg.bosses[t.boss]], n: 1 });
        const esc = t.escort ? (t.escort[0] + t.escort[1]) / 2 : 0;
        if (esc) for (const p of avgPool()) foes.push({ def: data.enemies[p.id], n: esc * p.w });
      } else {
        const n = ((t.count || [2, 3])[0] + (t.count || [2, 3])[1]) / 2;
        for (const p of avgPool()) foes.push({ def: data.enemies[p.id], n: n * p.w });
      }
      let hpTotal = 0, enemyDps = 0, defWeighted = 0, count = 0;
      for (const f of foes) {
        const st = { ...f.def.stats }; for (const k of ['hp', 'atk', 'def']) st[k] *= scale;
        hpTotal += st.hp * f.n; defWeighted += st.def * f.n; count += f.n;
        const u = { stats: st, attack: f.def.attack, skills: (f.def.skills || []).map((s) => ({ def: data.skills[s] })).filter((s) => s.def) };
        enemyDps += unitDps(u, playerDefAvg) * f.n;
      }
      const defAvg = defWeighted / Math.max(1, count);
      const health = Math.max(0.15, pool / poolMax);
      const pDps = players.reduce((s, u) => s + unitDps(u, defAvg), 0) * Math.sqrt(health);
      const ttk = (hpTotal / Math.max(0.01, pDps)) * 1.15 + 3;
      const regen = players.reduce((s, u) => s + u.stats.regen, 0) * ttk;
      const damage = enemyDps * ttk * 0.55;
      duration += ttk;
      if (damage >= pool + regen) { success = false; break; }
      pool = Math.min(poolMax, pool - damage + regen);
      pool = Math.min(poolMax, pool + poolMax * cfg.restHealPct);
      cleared++;
      for (const f of foes) { addExpected(f.def.loot, f.n); xp += (f.def.xp || 0) * Math.max(1, scale * 0.8) * f.n; }
    }
    return { success, roomsCleared: cleared, total: names.length, duration, bag, xp };
  }

  /** Simule plusieurs explorations consécutives pendant `seconds` et attribue butin/XP. Utilisé par IdleManager. */
  simulateOffline(dungeonId, seconds) {
    const { game } = this;
    if (!this.def(dungeonId) || !this.isUnlocked(dungeonId) || !game.squad.members().length) return null;
    const one = this.simulateRun(dungeonId);
    const runs = Math.min(5000, Math.floor(seconds / Math.max(5, one.duration)));
    if (runs <= 0) return { runs: 0, success: one.success, dungeonId };
    const rng = game.loot.rng;
    const ratio = one.success ? 1 : this.cfg.retreatKeepPct;
    const bag = game.loot.newBag();
    const dg = this.def(dungeonId), p = this.progress(dungeonId);
    for (const [k, v] of Object.entries(one.bag.resources)) bag.resources[k] = Math.round(v * runs * ratio);
    for (const [k, v] of Object.entries(one.bag.fragments)) bag.fragments[k] = Math.floor(v * runs * ratio + rng());
    if (one.success) for (const { id, p: prob } of one.bag.genes) { const n = Math.floor(prob * runs + rng()); for (let i = 0; i < n; i++) bag.genes.push(id); }
    if (one.success) {
      const firstClear = !p.firstCleared;
      game.loot.mergeBags(bag, game.loot.bagFromRewards(firstClear ? dg.rewards?.firstClear : {}));
      game.loot.mergeBags(bag, game.loot.bagFromRewards(Object.fromEntries(Object.entries(dg.rewards?.clear || {}).map(([k, v]) => [k, v * (firstClear ? runs - 1 : runs)]))));
      p.clears += runs; p.firstCleared = true; p.bestRoom = one.total - 1;
      game.state.stats.runsCompleted += runs;
      this.refreshUnlocks();
    }
    const granted = game.loot.grant(bag, 1);
    const xp = Math.round(one.xp * runs * ratio);
    for (const m of game.squad.members()) m.addXp(game, xp);
    game.bus.emit('creature:changed', {});
    return { runs, success: one.success, dungeonId, roomsCleared: one.roomsCleared, total: one.total, granted, xp };
  }
}
