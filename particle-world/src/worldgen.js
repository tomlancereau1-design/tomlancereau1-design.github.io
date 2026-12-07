// worldgen.js — génération procédurale de mondes (bruit de valeur fractal, graine reproductible).
// Relief + biomes (plaine, désert, neige), grottes et tunnels, lacs, lave profonde, minerais, arbres, cactus, champignons.
import { M, T, newWorld, G, setCell, SOLID, POWDER } from './world.js';

export const SIZES = {
  petite: { w: 384, h: 216, label: 'Petite' }, moyenne: { w: 768, h: 432, label: 'Moyenne' },
  grande: { w: 1536, h: 864, label: 'Grande' }, immense: { w: 2688, h: 1512, label: 'Immense' },
};

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const sm = t => t * t * (3 - 2 * t);
function vnoise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = sm(x - ix), fy = sm(y - iy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(x, y, s, oct) { let v = 0, a = 0.5, n = 0; for (let o = 0; o < oct; o++) { v += a * vnoise(x, y, s + o * 31); n += a; x *= 2.03; y *= 2.03; a *= 0.5; } return v / n; }
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const tick = () => new Promise(r => setTimeout(r, 0));

export async function generate(sizeKey, seed, progress = () => {}, empty = false, mode = 'nature') {
  const { w: W, h: H } = SIZES[sizeKey]; newWorld(W, H);
  const id = M.id, rng = mulberry(seed), S = seed | 0;
  if (empty) { for (let x = 0; x < W; x++) for (let y = H - 3; y < H; y++) setCell(y * W + x, id.mur); return { x: W >> 1, y: H - 4, W, H }; }

  // ---- relief ----
  progress(0.02, 'Relief…');
  const base = Math.min(H * 0.38, 230), period = Math.max(120, Math.min(380, W / 2.5));
  const surf = new Int32Array(W), biome = new Uint8Array(W); // 0 désert, 1 plaine, 2 neige
  for (let x = 0; x < W; x++) {
    const b = fbm(x / period, 0.5, S + 77, 3), snow = smooth(0.6, 0.78, b), desert = 1 - smooth(0.3, 0.4, b);
    biome[x] = b < 0.35 ? 0 : b > 0.66 ? 2 : 1;
    let h = base + (fbm(x / 150, 1.5, S + 3, 3) - 0.5) * 70 * (1 - desert * 0.7) + (fbm(x / 45, 2.5, S + 9, 2) - 0.5) * 12;
    h -= snow * Math.pow(fbm(x / 95, 3.5, S + 21, 3), 2) * 190; // montagnes enneigées
    surf[x] = Math.max(8, Math.min(H - 40, Math.round(h)));
  }
  const sorted = Array.from(surf).sort((a, b) => a - b), L = sorted[Math.floor(W * 0.7)]; // niveau de l'eau : environ 30 % des colonnes basses sont inondées

  // ---- remplissage colonne par colonne ----
  const under = H - base, lavaY = Math.floor(H - Math.min(under * 0.14, 90));
  for (let x = 0; x < W; x++) {
    if (x % 64 === 0) { progress(0.05 + 0.6 * x / W, 'Terrain et grottes…'); await tick(); }
    const s0 = surf[x], bm = biome[x], flooded = s0 > L, beach = !flooded && s0 >= L - 3 && bm !== 2;
    for (let y = s0; y < H; y++) {
      const i = y * W + x, d = y - s0;
      if (y >= H - 3) { setCell(i, id.mur); continue; }
      // grottes : blobs + tunnels fins, plus rares près de la surface
      if (d > 6) {
        const near = d < 30 ? 0.14 * (1 - d / 30) : 0, thr = 0.625 + near - Math.min(0.05, (y - base) / H * 0.1);
        const c = fbm(x / 34, y / 27, S + 100, 2);
        if (c > thr || Math.abs(vnoise(x / 80, y / 60, S + 200) - 0.5) < 0.034) {
          if (y > lavaY) setCell(i, id.lave); else if (y > base + 40 && vnoise(x / 22, y / 22, S + 300) > 0.7) setCell(i, id.eau);
          continue;
        }
      }
      let m;
      if (flooded && d < 4) m = d < 2 && bm !== 2 ? id.sable : id.argile;
      else if (beach && d < 6) m = id.sable;
      else if (bm === 0) m = d < 12 + hash(x, 0, S) * 4 ? id.sable : (d < 16 ? id.argile : id.pierre);
      else if (bm === 2) m = d < 3 ? id.neige : d < 8 ? id.terre : id.pierre;
      else m = d < 5 + hash(x, 1, S) * 3 ? id.terre : (d < 28 && vnoise(x / 15, y / 12, S + 400) > 0.7 ? id.argile : id.pierre);
      setCell(i, m);
    }
    if (flooded) for (let y = L; y < s0; y++) setCell(y * W + x, y === L && biome[x] === 2 ? id.glace : id.eau);
  }

  // ---- minerais : poches de forme irrégulière à des profondeurs typiques ----
  progress(0.7, 'Minerais…'); await tick();
  const ORES = [['charbon', 12, 0.6, 5000, 3, 6], ['cuivre', 25, 0.8, 9000, 2, 4], ['magnetite', 0.3, 0.9, 25000, 2, 3], ['soufre', 0.5, 0.95, 14000, 2, 4], ['or', 0.4, 0.95, 20000, 2, 3], ['diamant', 0.6, 0.97, 60000, 1, 2], ['uranium', 0.7, 0.98, 80000, 1, 2]];
  const area = W * under;
  for (const [name, lo, hi, per, r0, r1] of ORES) {
    const n = Math.max(1, Math.floor(area / per)), y0 = lo >= 1 ? base + lo : base + under * lo, y1 = base + under * hi;
    for (let k = 0; k < n; k++) {
      const cx = Math.floor(rng() * W), cy = Math.floor(y0 + rng() * (y1 - y0)), r = r0 + Math.floor(rng() * (r1 - r0 + 1));
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H - 3 || dx * dx + dy * dy > r * r + rng() * r) continue;
        const i = y * W + x; if (G.type[i] === id.pierre) setCell(i, id[name]);
      }
    }
  }

  // ---- surface : herbes, arbres, cactus, pins ----
  progress(0.8, 'Végétation…'); await tick();
  const plant = (x, y, m) => { if (x >= 0 && y >= 0 && x < W && y < H && !G.type[y * W + x]) setCell(y * W + x, m); };
  const disc = (cx, cy, r, m) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) plant(cx + dx, cy + dy, m); };
  for (let x = 4; x < W - 4; x++) {
    const s0 = surf[x]; if (s0 >= L - 1) continue; const top = G.type[s0 * W + x], bm = biome[x];
    if (bm === 1 && top === id.terre) {
      if (rng() < 0.16) { plant(x, s0 - 1, id.plante); if (rng() < 0.4) plant(x, s0 - 2, id.plante); }
      if (rng() < 0.05) { const h = 7 + Math.floor(rng() * 8); for (let k = 1; k <= h; k++) plant(x, s0 - k, id.bois); disc(x, s0 - h - 2, 3 + Math.floor(rng() * 3), id.plante); x += 4; }
    } else if (bm === 0 && top === id.sable && rng() < 0.018) { const h = 4 + Math.floor(rng() * 6); for (let k = 1; k <= h; k++) plant(x, s0 - k, id.plante); if (h > 6) { plant(x - 1, s0 - 4, id.plante); plant(x - 1, s0 - 5, id.plante); } x += 6; }
    else if (bm === 2 && top === id.neige && rng() < 0.035) { const h = 6 + Math.floor(rng() * 5); for (let k = 1; k <= h; k++) plant(x, s0 - k, id.bois); for (let k = 0; k < h - 1; k++) { const w = Math.min(3, 1 + (k >> 1)); for (let dx = -w; dx <= w; dx++) plant(x + dx, s0 - h + 1 + k, id.plante); } x += 5; }
  }
  // champignons au sol des grottes
  const tries = Math.floor(area / 70);
  for (let k = 0; k < tries; k++) {
    const x = Math.floor(rng() * W), y = Math.floor(base + 40 + rng() * (lavaY - base - 40)); if (y < 1 || y >= H - 4) continue;
    const i = y * W + x; if (!G.type[i] && G.type[i + W] && G.type[i + W] !== id.eau && G.type[i + W] !== id.lave) { setCell(i, id.champignon); if (rng() < 0.4 && !G.type[i - W]) setCell(i - W, id.champignon); }
  }

  // ---- mode chaotique : poches de TOUS les matériaux, enfouies ou à la surface (réactions inattendues) ----
  if (mode === 'chaos') {
    progress(0.9, 'Chaos…'); await tick();
    const pool = []; for (let m = 1; m < M.n; m++) if (M.list[m].id !== 'mur') pool.push(m);
    const nUnder = Math.floor(area / 1500) + 8, nSurf = Math.floor(W / 22) + 4;
    const blob = (cx, cy, r, m, onlyEmpty, minY) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < minY || x >= W || y >= H - 3 || dx * dx + dy * dy > r * r + rng() * r) continue;
      const i = y * W + x; if (onlyEmpty ? !G.type[i] : true) setCell(i, m); } };
    for (let k = 0; k < nUnder; k++) {
      const m = pool[Math.floor(rng() * pool.length)], st = T.state[m], r = 2 + Math.floor(rng() * 5);
      if (st === SOLID || st === POWDER) { blob(Math.floor(rng() * W), Math.floor(base + 8 + rng() * (H - base - 14)), r, m, false, 0); continue; }
      for (let t = 0; t < 60; t++) { // gaz / liquides / énergie : posés dans une cavité (case vide posée sur un sol)
        const x = Math.floor(rng() * W), y = Math.floor(base + 10 + rng() * (H - base - 16)), i = y * W + x;
        if (!G.type[i] && G.type[i + W]) { blob(x, y - (st === 3 || st === 4 ? 0 : 1), r, m, true, 0); break; }
      }
    }
    for (let k = 0; k < nSurf; k++) { // poches en surface : poudres et liquides retombent, les gaz s'envolent
      const x = 8 + Math.floor(rng() * (W - 16)), m = pool[Math.floor(rng() * pool.length)], r = 2 + Math.floor(rng() * 4);
      blob(x, surf[x] - r - 1, r, m, true, 0);
    }
  }

  // ---- point d'apparition : colonne dégagée, à sec, près du centre ----
  progress(0.97, 'Apparition…'); await tick();
  let sx = W >> 1;
  for (let dx = 0; dx < W / 2; dx++) for (const x of [(W >> 1) + dx, (W >> 1) - dx]) {
    if (x < 6 || x >= W - 6 || surf[x] > L - 2) continue; let ok = true;
    for (let k = 1; k <= 14 && ok; k++) for (let ox = -2; ox <= 2; ox++) if (G.type[(surf[x] - k) * W + x + ox]) ok = false;
    if (ok && G.type[surf[x] * W + x]) { sx = x; dx = W; break; }
  }
  progress(1, 'Terminé');
  return { x: sx, y: surf[sx], W, H };
}
export const randomSeed = () => (Math.random() * 1e9) | 0;
