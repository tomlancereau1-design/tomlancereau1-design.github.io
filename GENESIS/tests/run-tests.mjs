/**
 * Tests automatisés de la logique du jeu (sans navigateur) :  node tests/run-tests.mjs
 * Couvre : ressources, bâtiments, gènes, stats, sprites (couches), escouade, combat, donjons, récompenses,
 * sauvegarde/import, hors ligne, incubateur, recherche, évolution.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildData } from '../src/core/Data.js';
import { Game } from '../src/core/Game.js';
import { resolveCreatureLayers } from '../src/creatures/CreatureRenderer.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/data');
const read = (f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
const raw = Object.fromEntries(['config', 'species', 'genes', 'skills', 'enemies', 'dungeons', 'buildings', 'research'].map((k) => [k, read(k + '.json')]));

class MemStorage { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✔', name); } catch (e) { failed++; failures.push(name); console.log('  ✘', name, '\n     ', e.message); }
}
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion échouée'); };
const eq = (a, b, msg) => ok(a === b, `${msg || ''} attendu ${b}, obtenu ${a}`);
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg || ''} attendu ≈${b}, obtenu ${a}`);

function newGame(storage = new MemStorage()) {
  const game = new Game(buildData(structuredClone(raw)), { storage });
  game.start({ loop: false });
  return game;
}
/** Boucle de combat accélérée : fait avancer jusqu'à ce que la phase change. */
function runToEnd(game, maxSeconds = 600) {
  let t = 0;
  while (game.dungeons.run && t < maxSeconds) {
    const run = game.dungeons.run;
    if (run.phase === 'combat') { game.dungeons.stepCombat(0.05); t += 0.05 / game.state.settings.combatSpeed; }
    else if (run.phase === 'event') game.dungeons.resolveEvent(0);
    else if (run.phase === 'roomCleared') game.dungeons.nextRoom();
    else break;
  }
}
const strongen = (game) => { for (const c of game.state.creatures) { c.bonuses = { hp: { add: 4000 }, atk: { add: 150 }, def: { add: 50 } }; c.recalculate(game); } };

console.log('\nGENESIS — tests\n');

await test('Données JSON cohérentes (aucun avertissement de validation)', () => {
  const d = buildData(structuredClone(raw));
  ok(d.warnings.length === 0, d.warnings.join(' | '));
  eq(Object.keys(d.species).length, 8, 'espèces'); eq(Object.keys(d.genes).length, 46, 'gènes');
  eq(Object.keys(d.enemies).length >= 4, true, 'ennemis'); eq(Object.keys(d.buildings).length, 7, 'bâtiments');
});

await test('Ressources : gain, dépense, dépense atomique refusée', () => {
  const g = newGame();
  const before = g.resources.get('dna');
  g.resources.add('dna', 50); eq(g.resources.get('dna'), before + 50);
  ok(g.resources.spend({ dna: 30 }), 'dépense'); eq(g.resources.get('dna'), before + 20);
  const c0 = g.resources.get('credits');
  ok(!g.resources.spend({ dna: 1, credits: 1e9 }), 'doit refuser'); eq(g.resources.get('credits'), c0, 'rien débité'); eq(g.resources.get('dna'), before + 20, 'dna intact');
  g.resources.add('dna', -1e9); eq(g.resources.get('dna'), 0, 'jamais négatif');
});

await test('Bâtiments : production par tick, amélioration, coût, consommation', () => {
  const g = newGame();
  const r = g.resources.getRates();
  near(r.dna.produced, 1, 0.001, 'taux ADN niveau 1');
  const d0 = g.resources.get('dna');
  g.resources.tick(10); near(g.resources.get('dna') - d0, 10, 0.01, 'ADN produit en 10s');
  g.resources.add('credits', 1000);
  eq(g.buildings.level('biomass_center'), 0); ok(g.buildings.upgrade('biomass_center').ok, 'construction');
  eq(g.buildings.level('biomass_center'), 1);
  const b0 = g.resources.get('biomass'); g.resources.tick(10);
  ok(g.resources.get('biomass') > b0, 'biomasse produite');
  const cost = g.buildings.cost('gene_extractor'); ok(cost.credits > 60, 'coût croissant');
  ok(g.buildings.upgrade('gene_extractor').ok); ok(g.resources.getRates().dna.produced > 1, 'production augmente');
  g.resources.add('credits', -1e9); ok(!g.buildings.upgrade('gene_extractor').ok, 'refus si pauvre');
  // consommation limitée par le stock
  g.resources.add('dna', -1e9); g.resources.tick(1000); ok(g.resources.get('biomass') > 0);
});

await test('Fusion : 3 gènes -> niveau +1 (identiques ou différents), règles, base installée conservée', () => {
  const g = newGame(); const c = g.state.creatures[0]; g.resources.add('dna', 500);
  const a = g.genetics.addGene('g_sharp_claws'), b = g.genetics.addGene('g_sharp_claws'), d = g.genetics.addGene('g_sharp_claws');
  const n0 = g.state.geneInventory.length;
  ok(!g.fusion.fuse(a.uid, [b.uid]).ok, 'il faut 3 gènes');
  const r = g.fusion.fuse(a.uid, [b.uid, d.uid]); ok(r.ok && r.level === 2, 'niveau 2'); eq(g.state.geneInventory.length, n0 - 2, 'ingrédients consommés');
  // gènes différents, même emplacement (limbs) et même niveau
  const x = g.genetics.addGene('g_swift_legs'), y = g.genetics.addGene('g_blade_arms');
  ok(!g.fusion.fuse(a.uid, [x.uid, y.uid]).ok, 'niveaux différents refusés');
  const base = g.genetics.addGene('g_swift_legs'); const r2 = g.fusion.fuse(base.uid, [x.uid, y.uid]); ok(r2.ok, 'gènes différents même emplacement'); eq(base.level, 2);
  const other = [g.genetics.addGene('g_compound_eyes'), g.genetics.addGene('g_compound_eyes')];
  ok(!g.fusion.fuse(g.genetics.addGene('g_sharp_claws').uid, other.map((o) => o.uid)).ok, 'emplacement différent refusé');
  // base installée : reste installée, stats augmentées
  const inst = g.state.geneInventory.find((q) => q.id === 'g_sharp_claws' && q.level === 1);
  const e1 = g.genetics.addGene('g_sharp_claws'), e2 = g.genetics.addGene('g_sharp_claws');
  g.genetics.install(c.uid, inst.uid); const atk = c.stats.atk;
  ok(g.fusion.fuse(inst.uid, [e1.uid, e2.uid]).ok); eq(c.genes.limbs, null, 'retiré de la créature'); ok(c.stats.atk < atk, 'stats recalculées');
  const f1 = g.genetics.addGene('g_swift_legs'), f2 = g.genetics.addGene('g_swift_legs'), f3 = g.genetics.addGene('g_swift_legs'); g.genetics.install(c.uid, f1.uid);
  { const r = g.fusion.fuse(f2.uid, [f1.uid, f3.uid]); ok(r.ok && r.removed.length === 1 && c.genes.limbs !== f1.uid, 'ingrédient équipé retiré + notifié'); }
  
  inst.level = 10; ok(!g.fusion.fuse(inst.uid, [g.genetics.addGene('g_sharp_claws').uid, g.genetics.addGene('g_sharp_claws').uid]).ok, 'niveau max');
});

await test('Nouveau contenu : 8 espèces, passifs, rendu des nouveaux gènes', async () => {
  const g = newGame(); const c = g.state.creatures[0];
  for (const id of Object.keys(g.data.species)) { const cr = g.factory.create(id); ok(cr.stats.hp > 0, id); }
  const { passiveLines } = await import('../src/creatures/Passives.js');
  const gm = g.genetics.addGene('g_reactive_armor'); g.genetics.install(c.uid, gm.uid) ; c.recalculate(g);
  eq(c.passives.reflect, 0.12, 'reflect du gène'); ok(passiveLines(c.passives).length > 0);
  const mir = g.factory.create('sp_mirror'); eq(mir.passives.reflect, 0.2, 'reflect espèce');
  const sp = g.genetics.addGene('g_m_spectral'); g.state.creatures[0].genes.instinct = sp.uid; c.recalculate(g);
  const L = resolveCreatureLayers(g, c); ok(L.layers.some((l) => l.id === 'body' && l.alpha < 1), 'transparence spectrale');
  ok(L.layers.some((l) => l.placeholder?.shape === 'spikes'), 'forme du gène visible');
});

await test('Combat : réflexion, bouclier, onKill, réplique, esquive, décharge', async () => {
  const { CombatManager } = await import('../src/combat/CombatManager.js');
  const { Unit } = await import('../src/combat/Unit.js');
  const g = newGame();
  const mk = (team, o = {}) => new Unit({ uid: o.uid || Math.random().toString(36), team, name: team, stats: { hp: 200, atk: 20, def: 0, spd: 100, acc: 100, crit: 0, regen: 0, ...o.stats }, attack: { range: 30, cooldown: 1, power: 1 }, radius: 14, skills: o.skills, passives: o.passives, source: { kind: 'x', uid: 'u' } });
  const cm = new CombatManager(g, () => 0.5);
  const a = mk('player'), b = mk('enemy', { passives: { reflect: 0.5 } });
  cm.setup([Object.assign(a, { spawn: { x: .1, y: .5 } })], [b]);
  const hp0 = a.hp; cm.applyDamage(a, b, 100); near(a.hp, hp0 - 50, 0.5, 'dégâts renvoyés');
  b.shield = 30; const h1 = b.hp; cm.applyDamage(a, b, 40); eq(b.hp, h1 - 10, 'bouclier absorbe');
  const k = mk('player', { passives: { onKill: { atkPct: 0.1, max: 2, heal: 0 } } }); const v = mk('enemy');
  cm.units.push(k, v); const atk0 = k.eff('atk', g.data.statuses); cm.kill(v, k); cm.kill(mk('enemy'), k);
  near(k.eff('atk', g.data.statuses), atk0 * 1.2, 0.01, 'cumuls onKill (max 2)');
  const d = mk('enemy', { passives: { dodge: 1 } }); let missed = 0; cm.bus.on('miss', () => missed++); cm.units.push(d); cm.basicAttack(a, d); eq(missed, 1, 'esquive');
  const before = cm.units.length; cm.summon(a, { duration: 8, statMult: 0.5 }); eq(cm.units.length, before + 1, 'réplique'); ok(cm.units.at(-1).temp);
  cm.units.at(-1).life = 0.01; cm.step(0.05); ok(!cm.units.at(-1).alive, 'réplique expire');
  const e1 = mk('enemy'), e2 = mk('enemy'); e1.x = 300; e1.y = 200; e2.x = 340; e2.y = 200; cm.units.push(e1, e2);
  const hpb = e2.hp; cm.discharge(a, e1, { chance: 1, power: 0.5, radius: 100 }); ok(e2.hp < hpb, 'décharge sur voisin');
});

await test('Hybridation : conditions, succès, échec, gènes équipés', () => {
  const g = newGame(); const c = g.state.creatures[0]; g.resources.add('dna', 5000); g.resources.add('credits', 5000); g.resources.add('rare', 10);
  ok(!g.fusion.canHybridize('hy_venom_claws').ok, 'bloqué sans recherche');
  g.state.buildings.gene_sequencer = 1; g.state.research.done.push('r_fusion1'); g.research.invalidate();
  ok(g.fusion.hybridUnlocked());
  ok(!g.fusion.canHybridize('hy_storm_legs').ok, 'palier 1 verrouillé');
  const claws = g.state.geneInventory.find((x) => x.id === 'g_sharp_claws'); g.genetics.install(c.uid, claws.uid);
  g.genetics.addGene('g_acid_gland');
  const rr = g.fusion.hybridize('hy_venom_claws', () => 0.01);
  ok(rr.ok && rr.success && rr.gene.id === 'g_h_venom_claws', 'succès'); ok(rr.removed.length >= 1, 'notification gène équipé'); eq(c.genes.limbs, null);
  g.genetics.addGene('g_chitin_plates'); g.genetics.addGene('g_regen_node');
  const n = g.state.geneInventory.length, f = g.fusion.hybridize('hy_living_chitin', () => 0.99);
  ok(f.ok && !f.success && g.state.geneInventory.length === n - 1, 'échec : un seul gène perdu');
  g.state.buildings.gene_sequencer = 4; g.state.research.done.push('r_fusion2', 'r_fusion3'); g.research.invalidate(); eq(g.fusion.hybridTier(), 1);
  ok(g.fusion.hybridChance(g.data.hybrids[0]) > 0.6 + 0.15, 'bonus bâtiment + recherche');
});

await test('Mutation : verrous, coût croissant, mutation de stats, mutation rare', () => {
  const g = newGame(); const c = g.state.creatures[0]; g.resources.add('dna', 99999); g.resources.add('biomass', 99999);
  ok(!g.mutation.canMutate(c.uid).ok, 'verrouillée');
  g.state.buildings.mutation_chamber = 3; g.state.research.done.push('r_mut1'); g.research.invalidate();
  eq(g.mutation.maxMutations(), 2); eq(g.mutation.tier(), 0);
  const hp = c.stats.hp, c0 = g.mutation.cost(c).dna;
  const seq = [0.9, 0.99, 0]; let i = 0; const r = g.mutation.mutate(c.uid, () => seq[i++] ?? 0.5);
  ok(r.ok && r.outcome === 'stat' && c.mutations.length === 1, 'stat'); ok(g.mutation.cost(c).dna > c0, 'coût croissant');
  const r2 = g.mutation.mutate(c.uid, () => 0.0); eq(r2.outcome, 'rare'); ok(g.state.geneInventory.some((x) => g.data.genes[x.id].obtain === 'mutation'), 'gène mutant');
  ok(!g.mutation.canMutate(c.uid).ok, 'max atteint');
  ok(g.mutation.pool().every((d) => d.mutationTier === 0), 'palier 0 seulement');
  const sv = g.saves.exportString(); const g2 = newGame(); ok(g2.saves.importString(sv).ok); eq(g2.state.creatures[0].mutations.length, 2, 'mutations sauvegardées');
});

await test('Clonage : verrous, coût, gènes copiés, stade évolué, réduction', () => {
  const g = newGame(); const c = g.state.creatures[0]; for (const r of ['dna', 'biomass', 'credits', 'rare', 'evoMaterial']) g.resources.add(r, 99999);
  ok(!g.cloning.canClone(c.uid).ok, 'verrouillé');
  g.state.buildings.cloning_chamber = 1; g.state.research.done.push('r_clone1'); g.research.invalidate();
  const claws = g.state.geneInventory.find((x) => x.id === 'g_sharp_claws'); g.genetics.install(c.uid, claws.uid);
  const base = g.cloning.plan(c.uid).cost.credits; const n = g.state.creatures.length;
  const r = g.cloning.clone(c.uid, { genes: true, evolved: true }); ok(r.ok); eq(g.state.creatures.length, n + 1); eq(r.creature.stage, 'larva'); eq(r.genes, 0, 'options verrouillées');
  g.state.buildings.cloning_chamber = 7; g.state.research.done.push('r_clone3', 'r_clone4', 'r_clone2'); g.research.invalidate();
  c.stage = 'young'; c.level = 20; c.recalculate(g);
  const r2 = g.cloning.clone(c.uid, { genes: true, evolved: true }); ok(r2.ok && r2.creature.stage === 'young' && r2.creature.level === 10, 'évolué'); eq(r2.genes, 1);
  ok(r2.creature.genes.limbs && r2.creature.genes.limbs !== claws.uid, 'copie distincte');
  ok(g.cloning.costMult() < 1, 'réduction de coût'); ok(base > 0);
});

await test('Gènes : fragments seulement pour les gènes fabricables, loot valide', () => {
  const g = newGame();
  ok(!g.genetics.craftGene('g_m_spectral').ok, 'mutant non fabricable'); ok(!g.genetics.craftGene('g_h_venom_claws').ok, 'hybride non fabricable');
  const craftable = Object.values(g.data.genes).filter((d) => !d.obtain);
  for (const d of craftable) ok(Object.values(g.data.enemies).some((e) => e.loot.some((l) => l.id === d.id)), `aucune source pour ${d.id}`);
});

await test('Gènes : installer, retirer, remplacer, compatibilité, coût', () => {
  const g = newGame();
  const c = g.state.creatures[0];
  g.resources.add('dna', 500); g.resources.add('credits', 500);
  const claws = g.state.geneInventory.find((x) => x.id === 'g_sharp_claws');
  const atk0 = c.stats.atk;
  const dna0 = g.resources.get('dna');
  ok(g.genetics.install(c.uid, claws.uid).ok, 'install');
  eq(g.resources.get('dna'), dna0 - 15, 'coût d\'installation');
  ok(c.stats.atk > atk0, 'ATQ augmente'); eq(c.genes.limbs, claws.uid);
  const legs = g.state.geneInventory.find((x) => x.id === 'g_swift_legs');
  const r = g.genetics.install(c.uid, legs.uid); ok(r.ok && r.replaced === claws.uid, 'remplacement');
  eq(c.genes.limbs, legs.uid); ok(!g.genetics.equippedBy(claws.uid), 'ancien gène retourné à l\'inventaire');
  ok(g.genetics.remove(c.uid, 'limbs').ok); eq(c.genes.limbs, null); eq(c.stats.atk, atk0, 'stats revenues');
  const crystal = g.genetics.addGene('g_crystal_shell');
  const res = g.genetics.install(c.uid, crystal.uid); ok(!res.ok && /Recherche/.test(res.reason), 'gène verrouillé par recherche');
  g.resources.add('dna', -1e9);
  ok(!g.genetics.install(c.uid, claws.uid).ok, 'refus si ADN insuffisant');
});

await test('Gènes : niveau, synergies, compétences, IA, fragments', () => {
  const g = newGame();
  const c = g.state.creatures[0];
  g.resources.add('dna', 2000); g.resources.add('credits', 2000);
  const inst = (id) => g.state.geneInventory.find((x) => x.id === id) || g.genetics.addGene(id);
  g.genetics.install(c.uid, inst('g_sharp_claws').uid);
  const atkLv1 = c.stats.atk;
  ok(g.genetics.upgrade(inst('g_sharp_claws').uid).ok); ok(c.stats.atk > atkLv1, 'niveau de gène augmente l\'effet');
  g.genetics.install(c.uid, inst('g_hunter_instinct').uid);     // 2 predators -> synergie
  ok(c.synergies.includes('syn_predator'), 'synergie Prédateur'); eq(c.ai.targeting, 'lowestHp', 'IA surchargée par instinct');
  g.genetics.install(c.uid, inst('g_acid_gland').uid); ok(c.skills.includes('sk_acid_spit'), 'compétence du gène');
  g.genetics.addFragments('g_swift_legs', 1);
  ok(!g.genetics.craftGene('g_bone_exo').ok, 'fragments insuffisants');
  g.genetics.addFragments('g_bone_exo', 6); const cr = g.genetics.craftGene('g_bone_exo'); ok(cr.ok && cr.gene, 'fabrication via fragments');
});

await test('Sprites : les gènes modifient les couches visuelles; évolution modifie l\'échelle', () => {
  const g = newGame();
  const c = g.state.creatures[0];
  const ids = () => resolveCreatureLayers(g, c).layers.map((l) => l.id);
  eq(ids().join(','), 'body', 'corps seul');
  g.resources.add('dna', 500);
  g.genetics.install(c.uid, g.state.geneInventory.find((x) => x.id === 'g_sharp_claws').uid);
  g.genetics.install(c.uid, g.state.geneInventory.find((x) => x.id === 'g_compound_eyes').uid);
  eq(ids().join(','), 'body,limbs,senses', 'couches dans l\'ordre configuré');
  const spec = resolveCreatureLayers(g, c); ok(spec.layers.every((l) => l.placeholder || l.sprite), 'placeholder ou sprite');
  const s1 = spec.scale; c.stage = 'young'; ok(resolveCreatureLayers(g, c).scale > s1, 'échelle par stade');
  // sprite déclaré avec jetons {species}/{stage}
  g.data.species.sp_crawler.visual.stages.young.layers.body.sprite = 'assets/creatures/{species}_{stage}.png';
  eq(resolveCreatureLayers(g, c).layers[0].sprite.src, 'assets/creatures/sp_crawler_young.png', 'jetons de chemin');
});

await test('Escouade : ajout, retrait, position, taille max, recherche +1', () => {
  const g = newGame();
  eq(g.squad.maxSize(), 3); eq(g.squad.list.length, 1);
  const a = g.factory.create('sp_crawler'), b = g.factory.create('sp_crawler'), c = g.factory.create('sp_crawler');
  ok(g.squad.add(a.uid).ok); ok(g.squad.add(b.uid).ok); ok(!g.squad.add(c.uid).ok, 'escouade pleine');
  ok(!g.squad.add(a.uid).ok, 'doublon refusé');
  ok(g.squad.swap(0, 2).ok); eq(g.squad.list[0], b.uid, 'position changée');
  ok(g.squad.remove(b.uid).ok); eq(g.squad.list.length, 2);
  ok(g.squad.compare(a.uid, c.uid).length === 7, 'comparaison');
  g.state.research.done.push('r_squad'); g.research.invalidate(); eq(g.squad.maxSize(), 4, 'taille +1');
  ok(g.squad.add(c.uid).ok);
});

await test('Positions : influence sur les stats de combat (avant-garde > arrière)', async () => {
  const g = newGame();
  const { createCreatureUnit } = await import('../src/combat/Unit.js');
  const c = g.state.creatures[0];
  const front = createCreatureUnit(c, 0, g), back = createCreatureUnit(c, 2, g);
  ok(front.stats.def > back.stats.def && front.stats.hp > back.stats.hp, 'DÉF/PV avant');
  ok(back.stats.acc > front.stats.acc, 'PRÉ arrière'); ok(front.aggro > back.aggro, 'aggro');
});

await test('Combat : une salle se joue en entier (victoire OU défaite) avec IA, dégâts, mort', () => {
  const g = newGame();
  ok(g.dungeons.start('dg_lab_ruins').ok);
  const combat = g.dungeons.run.combat; ok(combat && combat.state === 'running');
  const events = { hit: 0, death: 0, attack: 0 };
  for (const k of Object.keys(events)) combat.bus.on(k, () => events[k]++);
  const maxHp = combat.living('enemy').reduce((s, u) => s + u.hp, 0);
  for (let i = 0; i < 4000 && combat.state === 'running'; i++) combat.update(0.05);
  ok(combat.state !== 'running', 'combat terminé'); ok(events.hit > 0 && events.attack > 0 && events.death > 0, JSON.stringify(events));
  ok(maxHp > 0);
  g.dungeons.retreat();
});

await test('Combat : x2 / x4 accélèrent la simulation', () => {
  const g = newGame(); g.state.settings.combatSpeed = 4;
  g.dungeons.start('dg_lab_ruins');
  g.dungeons.stepCombat(1); near(g.dungeons.run.combat.time, 4, 0.1, 'temps simulé');
  g.dungeons.retreat();
});

await test('Donjon : 10 salles dans la structure demandée', () => {
  const g = newGame(); g.dungeons.start('dg_lab_ruins');
  const t = g.dungeons.run.rooms.map((r) => r.template).join(',');
  eq(t, 'easy,easy,event,reinforced,miniboss,strong,strong,strong,strong,boss');
  ok(g.dungeons.run.rooms[4].isBoss && g.dungeons.run.rooms[9].isBoss);
  g.dungeons.retreat();
});

await test('Donjons : 10 donjons chaînés, difficulté croissante, compositions variées, tous simulables', () => {
  const g = newGame(); const list = g.dungeons.list(); eq(list.length, 10, 'nombre de donjons');
  let prevScale = 0; const lens = new Set(); const sigs = new Set();
  list.forEach((d, i) => {
    ok(d.difficultyScale > prevScale, `échelle croissante ${d.id}`); prevScale = d.difficultyScale;
    eq(d.unlockedBy, i ? list[i - 1].id : null, 'chaîne de déblocage');
    const rooms = g.dungeons.start && (g.dungeons.progress(d.id).unlocked = true, null);
    g.state.getDungeonProgress(d.id).unlocked = true;
    const r = g.dungeons.start(d.id); ok(r.ok, d.id + ' démarre'); const run = g.dungeons.run;
    const layout = d.rooms || g.data.layouts[d.layout]; eq(run.rooms.length, layout.length, 'salles ' + d.id);
    ok(run.rooms[run.rooms.length - 1].isBoss, 'boss final ' + d.id);
    lens.add(layout.length); sigs.add(layout.join()); g.dungeons.retreat();
    const sim = g.dungeons.simulateRun(d.id); ok(Number.isFinite(sim.duration) && sim.total === layout.length, 'simulation ' + d.id);
  });
  ok(lens.size >= 4, 'longueurs variées'); ok(sigs.size >= 6, 'structures variées');
});

await test('Donjon : exploration complète, récompenses, XP, déblocage du suivant, progression', () => {
  const g = newGame(); strongen(g);
  ok(!g.dungeons.isUnlocked('dg_depths'), 'verrouillé au départ');
  const before = g.resources.snapshot(); const xp0 = g.state.creatures[0].level;
  ok(g.dungeons.start('dg_lab_ruins').ok); runToEnd(g);
  const res = g.dungeons.lastResult;
  ok(res && res.success, 'victoire : ' + JSON.stringify(res)); eq(res.roomsCleared, 10);
  ok(res.firstClear, 'premier clear');
  ok(g.resources.get('credits') > before.credits + 300, 'crédits + récompense'); ok(g.resources.get('biomass') > before.biomass, 'biomasse des ennemis');
  ok(g.resources.get('rare') >= before.rare + 2, 'échantillons rares (récompense 1er clear)');
  ok(g.state.creatures[0].level > xp0 || g.state.creatures[0].xp > 0, 'XP gagnée');
  ok(g.dungeons.isUnlocked('dg_depths'), 'donjon suivant débloqué'); eq(g.dungeons.progress('dg_lab_ruins').clears, 1);
  ok(Object.keys(res.granted.fragments).length + Object.keys(res.granted.resources).length > 0, 'butin distribué');
  eq(g.dungeons.run, null, 'exploration terminée');
});

await test('Donjon : défaite/retraite ne garde qu\'une partie du butin, ne débloque pas la suite', () => {
  const g = newGame();
  g.dungeons.start('dg_lab_ruins');
  g.dungeons.run.bag.resources.credits = 100;
  const c0 = g.resources.get('credits'); g.dungeons.retreat();
  eq(g.resources.get('credits'), c0 + 50, '50% conservé'); ok(!g.dungeons.isUnlocked('dg_depths'));
  ok(!g.dungeons.lastResult.success);
});

await test('Donjon : événement résolu (choix + effets)', () => {
  const g = newGame(); strongen(g); g.dungeons.start('dg_lab_ruins');
  let guard = 0;
  while (g.dungeons.run && g.dungeons.run.phase !== 'event' && guard++ < 5000) {
    const r = g.dungeons.run;
    if (r.phase === 'combat') g.dungeons.stepCombat(0.05); else if (r.phase === 'roomCleared') g.dungeons.nextRoom();
  }
  eq(g.dungeons.run.phase, 'event'); ok(g.dungeons.run.event.choices.length >= 2);
  ok(g.dungeons.resolveEvent(0).ok); eq(g.dungeons.run.phase, 'roomCleared'); g.dungeons.retreat();
});

await test('Sauvegarde : aller-retour complet', () => {
  const st = new MemStorage(); const g = newGame(st);
  g.resources.add('dna', 777); g.buildings.upgrade('gene_extractor');
  const c = g.state.creatures[0]; g.resources.add('credits', 500);
  g.genetics.install(c.uid, g.state.geneInventory.find((x) => x.id === 'g_sharp_claws').uid);
  c.addXp(g, 100); g.saves.save();
  const g2 = new Game(buildData(structuredClone(raw)), { storage: st }); const r = g2.start({ loop: false });
  eq(r.status, 'loaded'); const c2 = g2.state.creatures[0];
  eq(c2.level, c.level); eq(c2.genes.limbs, c.genes.limbs); eq(c2.stats.atk, c.stats.atk, 'stats recalculées');
  near(g2.resources.get('dna'), g.resources.get('dna'), 5); eq(g2.buildings.level('gene_extractor'), 2); eq(g2.squad.list.length, 1);
});

await test('Sauvegarde : corruption → copie de secours, jamais de perte totale', () => {
  const st = new MemStorage(); const g = newGame(st); g.resources.add('credits', 999); g.saves.save(); g.saves.save();
  st.setItem('genesis.save', '{ pas du json');
  const g2 = new Game(buildData(structuredClone(raw)), { storage: st }); const r = g2.start({ loop: false });
  eq(r.status, 'recovered'); ok(g2.resources.get('credits') >= 999, 'ressources restaurées'); ok(st.getItem('genesis.save.corrupt'), 'copie corrompue conservée');
});

await test('Sauvegarde : données partiellement invalides réparées sans tout perdre', () => {
  const st = new MemStorage(); const g = newGame(st);
  const data = g.saves.serialize();
  data.creatures.push({ uid: 'bad', speciesId: 'inconnu', name: 'x' });
  data.creatures[0].level = 'abc'; data.creatures[0].genes.limbs = 'g_fantome'; data.resources.dna = -50; data.geneInventory.push({ uid: 'z', id: 'nope', level: 1 });
  const res = g.saves.importString(JSON.stringify(data));
  ok(res.ok, 'import accepté'); ok(res.warnings.length >= 2, 'avertissements'); eq(g.state.creatures.length, 1); eq(g.state.creatures[0].level, 1); eq(g.resources.get('dna'), 0);
});

await test('Import : refus propre (version future / illisible) sans toucher la partie', () => {
  const g = newGame(); g.resources.add('credits', 123); const c = g.resources.get('credits');
  const d = g.saves.serialize(); d.version = 99;
  ok(!g.saves.importString(JSON.stringify(d)).ok, 'version future'); ok(!g.saves.importString('n\'importe quoi').ok, 'illisible'); ok(!g.saves.importString('GENESIS1:@@@').ok, 'base64 invalide');
  eq(g.resources.get('credits'), c, 'partie intacte');
  const exp = g.saves.exportString(); ok(exp.startsWith('GENESIS1:')); g.resources.add('credits', 5000); ok(g.saves.importString(exp).ok); eq(g.resources.get('credits'), c, 'restauré');
});

await test('Hors ligne : production, plafond de 8 h, résumé', () => {
  const g = newGame(); let summary = null; g.bus.on('offline:summary', (s) => (summary = s));
  const dna0 = g.resources.get('dna');
  const s = g.idle.applyOffline(3600); near(g.resources.get('dna') - dna0, 3600, 5, 'ADN 1h'); ok(summary && !summary.capped);
  const s2 = g.idle.applyOffline(20 * 3600); ok(s2.capped, 'plafonné'); eq(s2.counted, 8 * 3600);
  near(s2.gained.dna, 8 * 3600, 20, 'pas plus de 8h');
  g.state.research.done.push('r_storage'); g.research.invalidate(); eq(g.idle.maxSeconds(), 10 * 3600, 'bonus recherche');
});

await test('Hors ligne : chargement d\'une sauvegarde ancienne applique la progression', () => {
  const st = new MemStorage(); const g = newGame(st);
  const d = g.saves.serialize(); d.savedAt = Date.now() - 2 * 3600 * 1000; d.resources.dna = 0; st.setItem('genesis.save', JSON.stringify(d));
  const g2 = new Game(buildData(structuredClone(raw)), { storage: st }); const r = g2.start({ loop: false });
  ok(r.offline && r.offline.counted >= 7190, 'temps hors ligne détecté'); near(g2.resources.get('dna'), 7200, 20, 'ADN gagné');
});

await test('Exploration automatique hors ligne (simulation mathématique)', () => {
  const g = newGame(); strongen(g);
  const off = g.idle.applyOffline(3600); eq(off.explore, null, 'inactive sans recherche');
  g.state.research.done.push('r_auto'); g.research.invalidate(); g.state.settings.autoExplore = true; g.state.settings.autoExploreDungeon = 'dg_lab_ruins';
  const c0 = g.resources.get('credits'); const o = g.idle.applyOffline(4 * 3600);
  ok(o.explore && o.explore.runs > 0 && o.explore.success, JSON.stringify(o.explore)); ok(g.resources.get('credits') > c0 + 500, 'butin simulé');
  ok(g.dungeons.isUnlocked('dg_depths'), 'progression mise à jour');
});

await test('Incubateur : œuf, éclosion différée (hors ligne), emplacements, déblocage d\'espèce', () => {
  const g = newGame(); g.resources.add('dna', 500); g.resources.add('biomass', 500);
  ok(!g.incubator.start('sp_spitter').ok, 'espèce verrouillée');
  ok(g.incubator.unlockSpecies('sp_spitter').ok, 'débloquée avec 2 rares'); eq(g.resources.get('rare'), 0);
  ok(g.incubator.start('sp_spitter').ok); ok(!g.incubator.start('sp_crawler').ok, 'un seul emplacement');
  const n = g.state.creatures.length; g.incubator.update(Date.now() + 1000); eq(g.state.creatures.length, n, 'pas encore');
  const h = g.incubator.update(Date.now() + 60000); eq(h.length, 1); eq(g.state.creatures.length, n + 1); eq(h[0].speciesId, 'sp_spitter');
});

await test('Recherche : prérequis, coût, durée, effets (prodMult, statPct)', () => {
  const g = newGame(); g.resources.add('credits', 5000); g.resources.add('dna', 1000);
  ok(!g.research.start('r_extraction1').ok, 'centre de recherche requis'); g.buildings.upgrade('research_center');
  ok(!g.research.start('r_combat1').ok, 'prérequis manquant');
  const rate0 = g.resources.getRates().dna.produced;
  ok(g.research.start('r_extraction1').ok); ok(!g.research.start('r_biomass1').ok, 'une seule à la fois');
  eq(g.research.update(Date.now() + 1000).length, 0); eq(g.research.update(Date.now() + 60000).length, 1);
  near(g.resources.getRates().dna.produced, rate0 * 1.25, 0.001, '+25% ADN');
  const atk0 = g.state.creatures[0].stats.atk; ok(g.research.start('r_combat1').ok); g.research.update(Date.now() + 120000);
  ok(g.state.creatures[0].stats.atk > atk0, '+5% ATQ appliqué aux créatures');
});

await test('Évolution : conditions, coût, conservation des gènes, stats', () => {
  const g = newGame(); const c = g.state.creatures[0];
  g.resources.add('dna', 100); g.genetics.install(c.uid, g.state.geneInventory.find((x) => x.id === 'g_sharp_claws').uid);
  ok(!g.evolution.evolve(c.uid).ok, 'niveau insuffisant');
  c.level = 10; g.resources.add('rare', 5); g.resources.add('credits', 500); const hp0 = c.stats.hp; const gene = c.genes.limbs;
  ok(g.evolution.evolve(c.uid).ok); eq(c.stage, 'young'); eq(c.genes.limbs, gene, 'gène conservé'); ok(c.stats.hp > hp0, 'stats augmentées');
  eq(c.maxLevel(g.config), 25);
  g.resources.add('biomass', 100); const xp0 = c.xp; ok(g.evolution.feed(c.uid).ok); ok(c.xp > xp0 || c.level > 10, 'nourrir donne de l\'XP');
});

await test('Boucle de jeu : tick, minuteries, auto-avance, autosauvegarde', () => {
  const st = new MemStorage(); const g = newGame(st); strongen(g);
  const t0 = g.lastTick; const dna0 = g.resources.get('dna'); g.tick(t0 + 250); ok(g.resources.get('dna') > dna0, 'tick produit');
  g.dungeons.start('dg_lab_ruins'); g.dungeons.stepCombat(50);   // finit la salle 1
  g.state.settings.combatSpeed = 4;
  let guard = 0; let now = g.lastTick; while (g.dungeons.run && g.dungeons.run.phase !== 'event' && guard++ < 4000) { now += 250; g.tick(now); if (g.dungeons.run?.phase === 'combat') g.dungeons.stepCombat(0.25); }
  ok(g.dungeons.run && g.dungeons.run.roomIndex >= 2, 'auto-avance entre salles');
  g.dungeons.retreat(); ok(st.getItem('genesis.save'), 'sauvegarde écrite');
});

await test('Équipement auto, fabrication en lot, recyclage', () => {
  const g = newGame(); const c = g.state.creatures[0]; g.resources.add('dna', 5000); g.resources.add('credits', 5000);
  for (const s of g.genetics.slotIds()) c.genes[s] = null;
  const r = g.genetics.autoEquip(c.uid); ok(r.ok && Object.values(c.genes).some(Boolean), 'gènes équipés');
  const id = Object.values(g.data.genes).find((d) => !d.obtain && g.genetics.isUnlocked(d)).id;
  g.state.geneFragments[id] = g.genetics.fragmentsNeeded(g.data.genes[id]) * 2;
  const n0 = g.state.geneInventory.length; const cr = g.genetics.craftAll(); ok(cr.ok && g.state.geneInventory.length === n0 + 2, 'craftAll');
  ok(!g.evolution.recycle([c.uid]).ok, 'garde au moins une créature');
  const c2 = g.factory.create('sp_brute');
  ok(c2, 'créature créée'); if (c2) { c2.level = 10; const b = g.resources.get('dna'); const rr = g.evolution.recycle([c2.uid]); ok(rr.ok && g.resources.get('dna') > b && !g.state.getCreature(c2.uid), 'recyclage'); }
});

console.log(`\n${passed} réussis, ${failed} échoués${failed ? ' : ' + failures.join(', ') : ''}\n`);
process.exit(failed ? 1 : 0);
