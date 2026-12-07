// physics.js — gravité (avec accélération), collisions, écoulement, viscosité, pression, flottaison, magnétisme, pousse.
import { G, T, M, SIM, AMBIENT, EMPTY, SOLID, POWDER, LIQUID, GAS, ENERGY, rnd, rf, swap, setCell } from './world.js';
import { spawnFx } from './fx.js';

const maxV = () => SIM.gravity ? SIM.vmax : 1;

// Une particule i s'enfonce dans le liquide d : le liquide est repoussé sur le côté (ou jaillit
// en surface) au lieu d'être téléporté à la place du grain.
function sink(i, d) {
  const W = G.W, type = G.type, x = d % W;
  let sd = rnd() & 1 ? 1 : -1;
  for (let p = 0; p < 2; p++) {
    for (let k = 1; k <= 10; k++) {
      const nx = x + sd * k; if (nx < 0 || nx >= W) break;
      const j = d + sd * k, tj = type[j];
      if (tj === 0) { swap(d, j); swap(i, d); return; }
      if (T.state[tj] !== LIQUID) break;
    }
    sd = -sd;
  }
  if (d >= W) {
    for (let p = 0; p < 2; p++) {
      const nx = x + sd;
      if (nx >= 0 && nx < W && type[d - W + sd] === 0) { swap(d, d - W + sd); swap(i, d); return; }
      sd = -sd;
    }
  }
  swap(i, d);
}

// Après une chute verticale : la particule accélère et poursuit sa chute à travers le vide.
function settle(j) {
  const W = G.W, size = W * G.H, mv = maxV(), tp = G.type;
  if (j + W < size && T.state[tp[j + W]] === LIQUID) { G.vel[j] >>= 1; return; } // freinage dans un liquide
  let v = G.vel[j];
  for (let k = 0; k < v; k++) { const b = j + W; if (b >= size || tp[b] !== 0) break; swap(j, b); j = b; }
  G.vel[j] = v + 1 < mv ? v + 1 : mv - 1;
}

// tente de faire tomber la poudre i vers j ; renvoie la nouvelle position, i si "ralentie", ou -1
function tryDown(i, j, t) {
  const b = G.type[j];
  if (b === 0) { swap(i, j); return j; }
  const bs = T.state[b];
  if (bs === LIQUID && T.dens[b] < T.dens[t]) {
    if (rf() < 0.15 + T.visc[b] * 0.8) return i; // freinage visqueux
    const v = G.vel[i], x = j % G.W, y = (j / G.W) | 0;
    if (G.type[j - G.W] === 0) for (let k = 0, n = Math.min(3, 1 + (v >> 1)); k < n; k++) if (rf() < 0.5) spawnFx('splash', x, y, 1);
    sink(i, j); return j;
  }
  if ((bs === GAS || bs === ENERGY) && T.dens[b] < T.dens[t]) { swap(i, j); return j; }
  return -1;
}

const deeper = (j, k) => { for (let q = 1; q <= k; q++) { const b = j + q * G.W; if (b >= G.W * G.H || G.type[b] !== 0) return false; } return true; };

function powder(i, x, y, t) {
  const W = G.W;
  if (T.fall[t] < 1 && rf() > T.fall[t]) return false;
  if (T.mag[t] && magnetPull(i, x, y)) return true;
  if (y >= G.H - 1) { G.vel[i] = 0; return false; }
  const d = i + W;
  let r = tryDown(i, d, t);
  if (r >= 0) { if (r !== i) settle(r); return true; }
  G.vel[i] = 0;
  // éboulement en diagonale ; l'angle de talus dépend du matériau : une poudre "collante" (terre, sable humide, neige)
  // ne glisse que si la colonne voisine est 1 ou 2 cellules plus basse (talus plus raide)
  const rep = SIM.repose ? T.repose[t] : 1, need = rep >= 0.45 ? 0 : rep >= 0.2 ? 1 : 2;
  const sd = rnd() & 1 ? 1 : -1;
  if (x + sd >= 0 && x + sd < W && deeper(d + sd, need) && tryDown(i, d + sd, t) >= 0) return true;
  if (x - sd >= 0 && x - sd < W && deeper(d - sd, need) && tryDown(i, d - sd, t) >= 0) return true;
  const sl = T.slip[G.type[d]];
  if (sl > 0 && rf() < sl) {
    const sd = rnd() & 1 ? 1 : -1;
    if (x + sd >= 0 && x + sd < W && G.type[i + sd] === 0) { swap(i, i + sd); return true; }
  }
  return false;
}

function fallLiquid(i, j, t) {
  const b = G.type[j];
  if (b === 0) { swap(i, j); return j; }
  const bs = T.state[b];
  if ((bs === LIQUID || bs === GAS || bs === ENERGY) && T.dens[b] < T.dens[t]) { swap(i, j); return j; }
  return -1;
}

function liquid(i, x, y, t) {
  const W = G.W, type = G.type;
  let v = T.visc[t];
  if (SIM.tvisc && T.tvisc[t]) { // plus froid = plus visqueux (lave, verre, métal fondus)
    const lo = T.loT[t], hot = T.temp0[t], k = Math.max(0, Math.min(1, (G.temp[i] - lo) / (hot - lo)));
    v = Math.min(0.985, 1 - (1 - v) * k);
  }
  if (v > 0 && rf() < v) return false;
  if (y < G.H - 1) {
    const d = i + W;
    let r = fallLiquid(i, d, t); if (r >= 0) { settle(r); return true; }
    G.vel[i] = 0;
    const sd = rnd() & 1 ? 1 : -1;
    if (x + sd >= 0 && x + sd < W && type[i + sd] === 0 && fallLiquid(i, d + sd, t) >= 0) return true;
    if (x - sd >= 0 && x - sd < W && type[i - sd] === 0 && fallLiquid(i, d - sd, t) >= 0) return true;
  }
  const p = SIM.pressure ? G.pres[i] : 0;
  const flow = T.flow[t] + (p ? Math.min(p, 8) * 2 : 0);
  let sd = rnd() & 1 ? 1 : -1;
  if (T.cohesion[t]) { // tension de surface : les gouttes restent groupées
    let n = 0; if (x > 0 && type[i - 1] === t) n++; if (x < W - 1 && type[i + 1] === t) n++;
    if (n >= 1 && rf() < 0.85) return false;
  }
  if (T.mix[t] && x + sd >= 0 && x + sd < W) { // diffusion entre liquides miscibles
    const b = type[i + sd]; if (b !== t && T.mix[b] && rf() < 0.05) { swap(i, i + sd); return true; }
  }
  for (let q = 0; q < 2; q++) {
    let far = -1;
    for (let k = 1; k <= flow; k++) { const nx = x + sd * k; if (nx < 0 || nx >= W || type[i + sd * k] !== 0) break; far = i + sd * k; }
    if (far >= 0) { swap(i, far); return true; }
    sd = -sd;
  }
  return false;
}

function gas(i, x, y, t) {
  const W = G.W, H = G.H, type = G.type, d0 = T.dens[t];
  let dn = d0;
  if (SIM.thermalGas && d0 !== 0) dn += (AMBIENT - G.temp[i]) * 0.012; // gaz chaud = plus léger
  if (d0 === 0 || rnd() % 4 === 0) { // agitation / diffusion latérale
    const dx = (rnd() % 3) - 1, dy = d0 === 0 ? (rnd() % 3) - 1 : 0, nx = x + dx, ny = y + dy;
    if ((dx || dy) && nx >= 0 && nx < W && ny >= 0 && ny < H) { const j = ny * W + nx; if (type[j] === 0) { swap(i, j); return true; } }
    if (d0 === 0) return false;
  }
  const dir = dn < 0 ? -1 : 1, ny = y + dir; if (ny < 0 || ny >= H) return false;
  const sd = rnd() & 1 ? 1 : -1;
  for (let k = 0; k < 3; k++) {
    const dx = k === 0 ? 0 : (k === 1 ? sd : -sd), nx = x + dx; if (nx < 0 || nx >= W) continue;
    const j = ny * W + nx, b = type[j], bs = T.state[b];
    if (b === 0 || ((bs === LIQUID || bs === GAS) && (dir < 0 ? T.dens[b] > dn : T.dens[b] < dn))) { swap(i, j); return true; }
  }
  return false;
}

function energy(i, x, y, t) {
  const W = G.W, H = G.H, dn = T.dens[t];
  if (T.fire[t] && dn > -5 && y < H - 1) { // la flamme s'accroche aux combustibles
    const b = G.type[i + W]; if ((T.hasFuel[b] || T.sparkIgnite[b]) && rf() < 0.95) return true;
  }
  const n = dn <= -5 ? 2 : 1;
  for (let s = 0; s < n; s++) {
    const dx = (rnd() % 3) - 1, dy = dn < 0 ? ((rnd() & 3) ? -1 : 0) : (rnd() % 3) - 1, nx = x + dx, ny = y + dy;
    if (nx < 0 || nx >= W || ny < 0 || ny >= H || (!dx && !dy)) continue;
    const j = ny * W + nx; if (G.type[j] === 0) { swap(i, j); i = j; x = nx; y = ny; }
  }
  return true;
}

// Poisson : nage au hasard dans un liquide ; hors de l'eau il tombe et finit par mourir.
function swim(i, x, y, t) {
  const W = G.W, H = G.H, type = G.type;
  const nb = [y > 0 ? i - W : -1, y < H - 1 ? i + W : -1, x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1];
  let wet = false; for (const j of nb) if (j >= 0 && T.state[type[j]] === LIQUID) { wet = true; break; }
  if (wet) {
    G.life[i] = T.life0[t];
    if (rnd() % 3 === 0) {
      const dx = (rnd() % 3) - 1, dy = (rnd() & 3) === 0 ? (rnd() % 3) - 1 : 0, nx = x + dx, ny = y + dy;
      if ((dx || dy) && nx >= 0 && nx < W && ny >= 0 && ny < H) { const j = ny * W + nx; if (T.state[type[j]] === LIQUID) { swap(i, j); return true; } }
    }
    return false;
  }
  if (G.life[i] > 0) G.life[i]--; else { setCell(i, M.CENDRE_ID); return true; }
  if (y < H - 1 && type[i + W] === 0) { swap(i, i + W); return true; }
  return false;
}

function solid(i, x, y, t) {
  if (T.swim[t]) return swim(i, x, y, t);
  if (!T.buoy[t]) return false;
  const W = G.W, H = G.H, type = G.type;
  let n = 0;
  if (x > 0 && T.state[type[i - 1]] === SOLID) n++;
  if (x < W - 1 && T.state[type[i + 1]] === SOLID) n++;
  if (y > 0 && T.state[type[i - W]] === SOLID) n++;
  if (y < H - 1 && T.state[type[i + W]] === SOLID) n++;
  if (n > 0) return false;
  if (y > 0) { const a = type[i - W]; if (T.state[a] === LIQUID && T.dens[a] > T.dens[t] && rf() < 0.35) { swap(i, i - W); return true; } }
  if (y < H - 1) {
    const b = type[i + W], bs = T.state[b];
    if (b === 0 || ((bs === LIQUID || bs === GAS) && T.dens[b] < T.dens[t])) { swap(i, i + W); return true; }
    if (bs === LIQUID && rf() < 0.04) { const sd = rnd() & 1 ? 1 : -1; if (x + sd >= 0 && x + sd < W && type[i + sd] === 0) { swap(i, i + sd); return true; } }
  }
  return false;
}

// Magnétisme : cherche la magnétite la plus proche (rayon 7) et s'en rapproche ; collée, la poudre ne tombe plus.
const MAGR = 7;
function magnetPull(i, x, y) {
  const W = G.W, H = G.H, type = G.type; let best = 999, bx = 0, by = 0;
  for (let dy = -MAGR; dy <= MAGR; dy++) { const ny = y + dy; if (ny < 0 || ny >= H) continue;
    for (let dx = -MAGR; dx <= MAGR; dx++) { const nx = x + dx; if (nx < 0 || nx >= W) continue;
      if (T.magnet[type[ny * W + nx]]) { const d = dx * dx + dy * dy; if (d < best) { best = d; bx = dx; by = dy; } } } }
  if (best === 999) return false;
  if (best <= 2) return true;
  const sx = Math.sign(bx), sy = Math.sign(by);
  for (const [dx, dy] of [[sx, sy], [sx, 0], [0, sy]]) {
    if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx, b = type[j];
    if (b === 0 || T.state[b] === LIQUID || T.state[b] === GAS) { swap(i, j); return true; }
  }
  return false;
}

// Pousse des plantes : seules les pointes poussent, vers le haut avec un peu de dispersion.
export function growPlant(i, x, y, t) {
  const l = G.life[i]; if (l < 2 || rf() > T.grow[t]) return;
  const dx = (rnd() % 3) - 1, nx = x + dx, ny = y - 1; if (nx < 0 || nx >= G.W || ny < 0) return;
  const j = ny * G.W + nx; if (G.type[j] !== 0) return;
  setCell(j, t); G.life[j] = l - 1;
  G.life[i] = (rnd() % 6 === 0) ? l - 2 : 0;
}

export function moveCell(i, x, y) {
  const t = G.type[i];
  switch (T.state[t]) {
    case POWDER: return powder(i, x, y, t);
    case LIQUID: return liquid(i, x, y, t);
    case GAS: return gas(i, x, y, t);
    case ENERGY: return energy(i, x, y, t);
    case SOLID: return solid(i, x, y, t);
  }
  return false;
}
