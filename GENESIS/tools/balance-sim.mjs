/** Simulation d'équilibrage : node tools/balance-sim.mjs [runs]  — taux de victoire par donjon selon le niveau de l'escouade. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildData } from '../src/core/Data.js';
import { Game } from '../src/core/Game.js';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/data');
const raw = Object.fromEntries(['config','species','genes','skills','enemies','dungeons','buildings','research'].map(k=>[k,JSON.parse(readFileSync(path.join(dir,k+'.json'),'utf8'))]));
class Mem{constructor(){this.m=new Map()}getItem(k){return this.m.get(k)??null}setItem(k,v){this.m.set(k,String(v))}removeItem(k){this.m.delete(k)}}
const N = +process.argv[2] || 6;
const tiers = [[ 'larva',10],['young',15],['young',25],['mature',30],['mature',40],['alpha',50],['alpha',60]];
const stageOf = (l)=>l;
function setup(stage, level) {
  const g = new Game(buildData(structuredClone(raw)), { storage: new Mem() });
  g.start({ loop: false });
  const base = g.state.creatures[0];
  const spec = ['sp_crawler','sp_brute','sp_crawler'];
  const cs = [base, g.creatureFactory?.create?.(spec[1]) ?? null];
  return g;
}
export function build(stage, level) {
  const g = new Game(buildData(structuredClone(raw)), { storage: new Mem() });
  g.start({ loop: false });
  const fac = g.creatures || g.factory || g.creatureFactory;
  const ids = Object.keys(g.data.species).slice(0, 3);
  const cs = [g.state.creatures[0]];
  for (const id of ids.slice(1)) cs.push(fac.create(id));
  const GL = +process.env.GENE_LEVEL || 4;
  const starters = g.state.geneInventory.map((i) => i.id);
  cs.forEach((c) => {
    c.stage = stage; c.level = level;
    for (const id of starters) { const d = g.data.genes[id]; if (c.genes[d.slot] || !g.genetics.checkCompat(c, d).ok) continue; c.genes[d.slot] = g.genetics.addGene(id, GL).uid; }
    c.recalculate(g);
  });
  g.state.squad = []; g.state.squad.push(...cs.map(c => c.uid));
  return g;
}
function runDungeon(g, id) {
  g.state.getDungeonProgress(id).unlocked = true;
  const r = g.dungeons.start(id); if (!r.ok) return { err: r.reason };
  let t = 0;
  while (g.dungeons.run && t < 900) {
    const run = g.dungeons.run;
    if (run.phase === 'combat') { g.dungeons.stepCombat(0.05); t += 0.05; }
    else if (run.phase === 'event') g.dungeons.resolveEvent(0);
    else if (run.phase === 'roomCleared') g.dungeons.nextRoom();
    else break;
  }
  return { res: g.dungeons.lastResult, t };
}
if (process.argv[1].endsWith('balance-sim.mjs')) {
  const ids = Object.keys(raw.dungeons.dungeons ?? raw.dungeons).length ? (raw.dungeons.dungeons ?? raw.dungeons).map(d => d.id) : [];
  console.log('Taux de victoire (%) et salles franchies moy. — N=' + N);
  console.log('niveau'.padEnd(11) + ids.map(i => i.replace('dg_','').padEnd(9)).join(''));
  for (const [stage, lvl] of tiers) {
    let line = `${stage[0]}${lvl}`.padEnd(11);
    for (const id of ids) {
      let w = 0, rooms = 0, tot = 0;
      for (let i = 0; i < N; i++) { const g = build(stage, lvl); const o = runDungeon(g, id); if (o.res) { w += o.res.success ? 1 : 0; rooms += o.res.roomsCleared; tot = o.res.total; } }
      line += `${Math.round(100 * w / N)}%/${(rooms / N).toFixed(0)}`.padEnd(9);
    }
    console.log(line);
  }
}
