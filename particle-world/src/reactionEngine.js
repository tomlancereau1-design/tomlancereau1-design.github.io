// reactionEngine.js — détection et exécution des réactions (données : reactions.json), explosions, électricité.
import { G, T, M, SIM, AMBIENT, SOLID, POWDER, LIQUID, GAS, rnd, rf, setCell, killCell, swap } from './world.js';
import { spawnFx } from './fx.js';

let TABLE = [], N = 0;
const DIRBIT = { up: 1, down: 2, side: 4 };
const FLIP = { 1: 2, 2: 1, 4: 4 };

function expand(sel) {
  const out = [];
  for (let m = 1; m < M.n; m++) {
    const d = M.list[m]; let ok;
    if (sel === '*') ok = !d.immune && d.id !== 'antimatiere';
    else if (sel === '@solid') ok = T.state[m] === SOLID && !d.immune;
    else if (sel === '@powder') ok = T.state[m] === POWDER;
    else if (sel === '@liquid') ok = T.state[m] === LIQUID;
    else if (sel === '@gas') ok = T.state[m] === GAS;
    else if (sel === '@fuel') ok = !!d.fuel;
    else if (sel === '@igniter') ok = !!d.igniter;
    else ok = d.id === sel;
    if (ok) out.push(m);
  }
  if (!out.length && !sel.startsWith('@') && sel !== '*') console.warn('réaction : matériau inconnu', sel);
  return out;
}
const result = k => k === '=' ? -1 : k === 'vide' ? 0 : k[0] === '@' ? 1000 + parseInt(k.split(':')[1] || '5', 10) : M.id[k];

export function initReactions(def) {
  N = M.n; TABLE = new Array(N * N);
  for (const r of def.reactions) {
    const A = expand(r.a), B = expand(r.b);
    const base = { chance: r.chance ?? 1, prio: r.prio ?? 0, heat: r.heat || [0, 0], cost: r.cost || [0, 0], fx: r.fx || null,
      minT: r.minT ?? null, maxT: r.maxT ?? null, req: r.req ? M.id[r.req] : -1, dir: r.dir ? DIRBIT[r.dir] : 0 };
    const to = r.to.map(result);
    for (const a of A) for (const b of B) {
      if (a === b && (r.a === '*' || r.b === '*')) continue;
      (TABLE[a * N + b] ||= []).push({ ...base, to });
      if (r.sym !== false && a !== b) (TABLE[b * N + a] ||= []).push({ ...base, to: [to[1], to[0]], heat: [base.heat[1], base.heat[0]], cost: [base.cost[1], base.cost[0]], dir: base.dir ? FLIP[base.dir] : 0 });
    }
  }
  for (const l of TABLE) if (l) l.sort((p, q) => q.prio - p.prio);
}

// transforme la cellule i en matériau m (garde une température cohérente)
export function convert(i, m) {
  if (m < 0) return;
  const g = G, cur = g.temp[i];
  if (m === 0) { killCell(i); g.upd[i] = g.tick; return; }
  if (m >= 1000) { queueExplosion(i, m - 1000); killCell(i); return; }
  const t0 = T.temp0[m], keepTint = g.tint[i];
  setCell(i, m);
  g.temp[i] = t0 > AMBIENT ? Math.max(cur, t0) : t0 < AMBIENT ? Math.min(cur, t0) : cur;
  g.tint[i] = keepTint;
}

const neigh4 = (i, id) => { const W = G.W, x = i % W, ty = G.type; return (i >= W && ty[i - W] === id) || (i < G.W * (G.H - 1) && ty[i + W] === id) || (x > 0 && ty[i - 1] === id) || (x < W - 1 && ty[i + 1] === id); };

// tente une réaction entre la cellule i et son voisin n (dn : 0 haut, 1 bas, 2/3 côtés)
export function react(i, n, dn) {
  const a = G.type[i], b = G.type[n], list = TABLE[a * N + b];
  if (!list) return false;
  const db = dn === 0 ? 1 : dn === 1 ? 2 : 4;
  for (let k = 0; k < list.length; k++) {
    const r = list[k];
    if (r.dir && !(r.dir & db)) continue;
    if (r.minT !== null && G.temp[i] < r.minT) continue;
    if (r.maxT !== null && G.temp[i] > r.maxT) continue;
    if (r.req >= 0 && !neigh4(i, r.req)) continue;
    if (rf() >= r.chance) continue;
    apply(r, i, n); return true;
  }
  return false;
}

function apply(r, i, n) {
  const g = G, W = g.W, x = i % W, y = (i / W) | 0;
  if (r.cost[0]) g.life[i] = Math.max(0, g.life[i] - r.cost[0]);
  if (r.cost[1]) g.life[n] = Math.max(0, g.life[n] - r.cost[1]);
  if (r.heat[0]) g.temp[i] = Math.max(-300, Math.min(4000, g.temp[i] + r.heat[0]));
  if (r.heat[1]) g.temp[n] = Math.max(-300, Math.min(4000, g.temp[n] + r.heat[1]));
  const fx = r.fx;
  if (fx === '@refill') { const p = g.type[i] === M.PLANTE ? i : n; g.life[p] = T.life0[M.PLANTE]; }
  else if (fx === '@tint') g.tint[n] = 230;
  else if (fx === 'annihilate') annihilate(x, y);
  else if (fx && rf() < 0.35) spawnFx(fx, x, y, 1);
  convert(i, r.to[0]); convert(n, r.to[1]);
  g.upd[i] = g.upd[n] = g.tick;
}

// ---- antimatière : efface tout autour dans un petit rayon ----
function annihilate(x, y) {
  const R = 3, W = G.W, H = G.H;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H || dx * dx + dy * dy > R * R + 1) continue;
    const j = ny * W + nx, t = G.type[j]; if (t && !T.immune[t] && M.list[t].id !== 'antimatiere' && rf() < 0.75) { killCell(j); G.upd[j] = G.tick; }
  }
  spawnFx('annihilate', x, y, 1);
}

// ---- explosions (mises en file puis exécutées une fois par pas, plafonnées) ----
const queue = [];
export const hooks = { explosion: null }; // le bonhomme s'abonne ici pour subir le souffle
export function queueExplosion(i, r) { if (queue.length < 24) queue.push(i, r); }
export function runExplosions() {
  let done = 0;
  while (queue.length && done < 8) {
    const i = queue.shift(), r = queue.shift(); done++;
    const W = G.W, H = G.H, cx = i % W, cy = (i / W) | 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dy * dy; if (d2 > r * r) continue;
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx, t = G.type[j], p = 1 - Math.sqrt(d2) / r;
      if (t === 0) { if (rf() < 0.45 * p + 0.08) { setCell(j, M.FEU); G.life[j] = 8 + (rnd() % 14); } continue; }
      if (T.immune[t]) continue;
      if (M.list[t].id === 'gaz_explosif') { setCell(j, M.FEU); G.life[j] = 6 + (rnd() % 10); continue; }
      const soft = SIM.blastPush && (T.state[t] === POWDER || T.state[t] === LIQUID) ? 0.35 : 1; // projeté plutôt que détruit
      if (rf() < p * (1.15 - T.blast[t]) * soft) {
        if (T.state[t] === SOLID && rf() < 0.5) spawnFx('debris', nx, ny, 1);
        if (rf() < 0.4) { setCell(j, M.FEU); G.life[j] = 6 + (rnd() % 12); } else killCell(j);
        G.upd[j] = G.tick;
      } else G.temp[j] = Math.min(4000, G.temp[j] + 450 * p);
    }
    if (SIM.blastPush) { // le souffle projette poudres, liquides et gaz vers l'extérieur
      const R2 = Math.ceil(r * 1.6);
      for (let dy = -R2; dy <= R2; dy++) for (let dx = -R2; dx <= R2; dx++) {
        const d2 = dx * dx + dy * dy; if (!d2 || d2 > R2 * R2) continue;
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx, st = T.state[G.type[j]];
        if ((st !== POWDER && st !== LIQUID && st !== GAS) || G.upd[j] === G.tick) continue;
        const p = 1 - Math.sqrt(d2) / R2; if (rf() > 0.8 * p + 0.1) continue;
        const sx = Math.sign(dx), sy = Math.sign(dy); let cur = j;
        for (let k = 0, n = 1 + ((p * 5) | 0); k < n; k++) {
          const cx2 = cur % W + sx, cy2 = ((cur / W) | 0) + sy; if (cx2 < 0 || cy2 < 0 || cx2 >= W || cy2 >= H) break;
          const q = cy2 * W + cx2; if (G.type[q] !== 0) break; swap(cur, q); cur = q;
        }
      }
    }
    spawnFx('shock', cx, cy, r);
    if (hooks.explosion) hooks.explosion(cx, cy, r);
  }
}

// ---- électricité : onde de charge dans les conducteurs ----
const CH = 8;
function activate(j) { G.charge[j] = CH; G.upd[j] = G.tick; }
export function electricStep(i, x, y, t) {
  const W = G.W, H = G.H, ty = G.type, c = G.charge[i];
  const spark = T.electric[t];
  if (!spark && c !== CH) { if (c) G.charge[i] = c - 1; return; }
  const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
  for (let k = 0; k < 4; k++) {
    const j = nb[k]; if (j < 0) continue; const tj = ty[j];
    const ec = SIM.elec ? T.econd[tj] : (T.econd[tj] > 0 ? 1 : 0); // conducteur parfait, ou probabiliste (eau pure...)
    if (ec > 0 && G.charge[j] === 0 && (ec >= 1 || rf() < ec)) activate(j);
    else if (T.sparkIgnite[tj]) G.temp[j] = Math.max(G.temp[j], 550);
  }
  if (!spark) {
    G.temp[i] = Math.min(4000, G.temp[i] + (SIM.elec ? 1 + (1 - T.econd[t]) * 8 : 3)); G.charge[i] = c - 1; // effet Joule : un mauvais conducteur chauffe plus
    if (SIM.elec && T.electro[t] && rf() < 0.05) { // électrolyse : l'eau se décompose en hydrogène et oxygène
      convert(i, M.HYDROGENE); if (y > 0 && ty[i - W] === 0) setCell(i - W, M.OXYGENE); return;
    }
    if (rf() < 0.04) spawnFx(T.mix[t] ? 'bubble' : 'spark', x, y, 1);
  }
}
