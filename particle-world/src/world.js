// world.js — grille, tables de matériaux compilées depuis materials.json, limites du monde.
export const EMPTY = 0, SOLID = 1, POWDER = 2, LIQUID = 3, GAS = 4, ENERGY = 5;
const STATES = { empty: EMPTY, solid: SOLID, powder: POWDER, liquid: LIQUID, gas: GAS, energy: ENERGY };
export const AMBIENT = 20;
export const F_BURN = 1; // drapeau : la cellule brûle

// ---- réglages de réalisme (modifiables en jeu) ----
export const SIM = {};
export const FLAGS = [
  ['gravity', 'Chute accélérée (gravité réaliste)'], ['repose', 'Angle de talus des poudres'], ['tvisc', 'Viscosité selon la température'],
  ['pressure', 'Pression hydrostatique (vases communicants)'], ['convection', "Convection de l'air chaud"], ['thermalGas', 'Flottabilité des gaz selon la température'],
  ['latent', 'Chaleur latente (ébullition, gel, fusion)'], ['evap', "Évaporation de l'eau chaude"], ['oxygen', "Le feu a besoin d'air"],
  ['blastPush', 'Souffle des explosions'], ['elec', 'Électricité réaliste (résistance, électrolyse)']];
const ALL = FLAGS.map(f => f[0]);
export const PRESETS = {
  eco: { label: 'Léger', cells: 40000, vmax: 1, fx: 0.5, glow: false, on: [] },
  normal: { label: 'Normal', cells: 65000, vmax: 3, fx: 1, glow: true, on: ['gravity', 'repose', 'tvisc', 'convection', 'thermalGas', 'blastPush'] },
  realiste: { label: 'Réaliste', cells: 110000, vmax: 5, fx: 1, glow: true, on: ALL },
  ultra: { label: 'Ultra', cells: 200000, vmax: 8, fx: 1, glow: true, on: ALL },
};
export function applyPreset(name) {
  const p = PRESETS[name] || PRESETS.normal;
  for (const k of ALL) SIM[k] = p.on.includes(k);
  Object.assign(SIM, { vmax: p.vmax, cells: p.cells, fx: p.fx, glow: p.glow, preset: name });
}
applyPreset('normal');

// ---- générateur aléatoire rapide (xorshift32) ----
let s = 2463534242;
export const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s >>> 0; };
export const rf = () => (rnd() & 0xffff) / 65536; // flottant [0,1[

// ---- tables des matériaux (remplies par initMaterials) ----
export const M = { list: [], id: {}, n: 0 };
export const T = {}; // tableaux typés par propriété

export function initMaterials(list) {
  M.list = list; M.n = list.length; M.id = {};
  list.forEach((m, i) => { M.id[m.id] = i; m.index = i; });
  const n = M.n, mk = (C, f) => { const a = new C(n); list.forEach((m, i) => a[i] = f(m)); return a; };
  const st = m => STATES[m.state] ?? EMPTY;
  T.state = mk(Uint8Array, st);
  T.dens = mk(Float32Array, m => m.dens ?? 0);
  T.visc = mk(Float32Array, m => m.visc ?? 0);
  T.flow = mk(Uint8Array, m => m.flow ?? 1);
  T.fall = mk(Float32Array, m => m.fall ?? 1);
  T.cond = mk(Float32Array, m => m.cond ?? 0.1);
  T.cap = mk(Float32Array, m => m.cap ?? 1);
  T.temp0 = mk(Int16Array, m => m.temp ?? AMBIENT);
  T.econd = mk(Float32Array, m => m.econd === true ? 1 : (m.econd || 0));
  T.blast = mk(Float32Array, m => m.blast ?? 0.3);
  T.buoy = mk(Uint8Array, m => m.buoy ? 1 : 0);
  T.slip = mk(Float32Array, m => m.slip ?? 0);
  T.mag = mk(Uint8Array, m => m.mag ? 1 : 0);
  T.magnet = mk(Uint8Array, m => m.magnet ? 1 : 0);
  T.cohesion = mk(Uint8Array, m => m.cohesion ? 1 : 0);
  T.mix = mk(Uint8Array, m => m.mix ? 1 : 0);
  T.wind = mk(Float32Array, m => m.wind ?? 0);
  T.life0 = mk(Uint8Array, m => m.life ?? 0);
  T.lifespan = mk(Uint8Array, m => m.lifespan ? 1 : 0);
  T.vanish = mk(Float32Array, m => m.vanish ?? 0);
  T.grow = mk(Float32Array, m => m.grow ?? 0);
  T.immune = mk(Uint8Array, m => m.immune ? 1 : 0);
  T.sparkIgnite = mk(Uint8Array, m => m.sparkIgnite ? 1 : 0);
  T.fire = mk(Uint8Array, m => m.fire ? 1 : 0);
  T.electric = mk(Uint8Array, m => m.electric ? 1 : 0);
  T.hasFuel = mk(Uint8Array, m => m.fuel ? 1 : 0);
  T.var = mk(Float32Array, m => m.var ?? 0);
  T.repose = mk(Float32Array, m => m.repose ?? 1);
  T.tvisc = mk(Uint8Array, m => m.tvisc ? 1 : 0);
  T.latent = mk(Float32Array, m => m.latent ?? 0);
  T.evap = mk(Uint8Array, m => m.evap ? 1 : 0);
  T.electro = mk(Uint8Array, m => m.electro ? 1 : 0);
  T.emitMat = mk(Int16Array, m => m.emit ? M.id[m.emit.mat] : -1);
  T.emitP = mk(Float32Array, m => m.emit ? m.emit.chance : 0);
  T.emitDir = mk(Uint8Array, m => m.emit ? ({ around: 0, down: 1, up: 2 }[m.emit.dir || 'around']) : 0);
  T.clone = mk(Uint8Array, m => m.clone ? 1 : 0);
  T.swim = mk(Uint8Array, m => m.swim ? 1 : 0);
  // transitions : cible = index matériau, ou code spécial (>=1000 : explosion de rayon code-1000)
  const tgt = k => { if (k == null) return -1; if (k[0] === '@') return 1000 + parseInt(k.split(':')[1] || '5', 10); return M.id[k]; };
  T.hiT = mk(Int16Array, m => m.hi ? m.hi.t : 32000); T.hiTo = mk(Int16Array, m => m.hi ? tgt(m.hi.to) : -1);
  T.loT = mk(Int16Array, m => m.lo ? m.lo.t : -32000); T.loTo = mk(Int16Array, m => m.lo ? tgt(m.lo.to) : -1);
  T.endTo = mk(Int16Array, m => m.to ? tgt(m.to) : 0); T.endP = mk(Float32Array, m => m.toP ?? 1);
  T.spent = mk(Int16Array, m => m.spent ? M.id[m.spent] : 0);
  T.fuelT = mk(Int16Array, m => m.fuel ? m.fuel.t : 32000);
  T.fuelBurn = mk(Uint8Array, m => m.fuel ? m.fuel.burn : 0);
  T.fuelHeat = mk(Int16Array, m => m.fuel ? m.fuel.heat : 0);
  T.fuelRes = mk(Int16Array, m => m.fuel ? M.id[m.fuel.res] : 0);
  T.fuelResP = mk(Float32Array, m => m.fuel ? m.fuel.resP ?? 0 : 0);
  T.fuelSmoke = mk(Float32Array, m => m.fuel ? m.fuel.smoke : 0);
  T.fuelFlame = mk(Float32Array, m => m.fuel ? m.fuel.flame : 0);
  M.VAPEUR = M.id.vapeur; M.HYDROGENE = M.id.hydrogene; M.OXYGENE = M.id.oxygene; M.FEU = M.id.feu; M.FUMEE = M.id.fumee; M.CENDRE_ID = M.id.cendre; M.CENDRE = M.id.cendre; M.PLANTE = M.id.plante;
}

// ---- grille ----
export const G = { W: 0, H: 0, tick: 0, vel: null, pres: null, type: null, temp: null, life: null, flag: null, col: null, upd: null, charge: null, tint: null, count: 0 };
const mkArrays = (n) => ({ vel: new Uint8Array(n), pres: new Uint8Array(n), type: new Uint8Array(n), temp: new Int16Array(n).fill(AMBIENT), life: new Uint8Array(n), flag: new Uint8Array(n), col: new Uint8Array(n), upd: new Uint8Array(n), charge: new Uint8Array(n), tint: new Uint8Array(n) });

export function resizeWorld(w, h) {
  const old = { ...G }, a = mkArrays(w * h);
  if (old.type) { // conserve le contenu, ancré en bas à gauche
    const dy = h - old.H, mw = Math.min(old.W, w);
    for (let y = 0; y < old.H; y++) {
      const ny = y + dy; if (ny < 0 || ny >= h) continue;
      for (const k in a) a[k].set(old[k].subarray(y * old.W, y * old.W + mw), ny * w);
    }
  }
  Object.assign(G, a, { W: w, H: h });
  addWalls();
}
export function remapWorld(w, h) { // nouvelle résolution : le contenu est rééchantillonné (plus proche voisin)
  if (!G.type) return resizeWorld(w, h);
  const old = { ...G }, a = mkArrays(w * h);
  for (let y = 0; y < h; y++) { const sy = Math.min(old.H - 1, Math.floor(y * old.H / h)); for (let x = 0; x < w; x++) { const sx = Math.min(old.W - 1, Math.floor(x * old.W / w)), d = y * w + x, s = sy * old.W + sx; for (const k of ['type', 'temp', 'life', 'flag', 'col', 'charge', 'tint']) a[k][d] = old[k][s]; } }
  Object.assign(G, a, { W: w, H: h });
}
// mode « monde » : la grille est indépendante de l'écran (grande carte) ; la caméra n'en montre qu'une fenêtre
export const WORLD = { on: false, onLoad: null };
export const CAM = { x: 0, y: 0, cs: 4, base: 4, vw: 0, vh: 0 };
export function newWorld(w, h) { Object.assign(G, mkArrays(w * h), { W: w, H: h, tick: 0 }); G.count = 0; }
export function clearWorld() { const a = mkArrays(G.W * G.H); Object.assign(G, a); G.count = 0; addWalls(); }
function addWalls() { /* le monde est borné par ses limites : aucune particule ne sort de la grille */ }

export const inb = (x, y) => x >= 0 && y >= 0 && x < G.W && y < G.H;

// place un matériau dans la cellule i (initialise température, vie, couleur)
export function setCell(i, m) {
  G.type[i] = m; G.temp[i] = T.temp0[m]; G.life[i] = T.life0[m] ? T.life0[m] : (T.lifespan[m] ? 20 + (rnd() % 25) : 0);
  G.flag[i] = 0; G.col[i] = rnd() & 31; G.charge[i] = 0; G.tint[i] = 0; G.vel[i] = 0; G.upd[i] = G.tick;
}
export function killCell(i) { G.type[i] = 0; G.vel[i] = 0; G.flag[i] = 0; G.life[i] = 0; G.charge[i] = 0; G.tint[i] = 0; }

// échange deux cellules (toutes les couches)
export function swap(i, j) {
  const g = G; let t;
  t = g.type[i]; g.type[i] = g.type[j]; g.type[j] = t;
  t = g.temp[i]; g.temp[i] = g.temp[j]; g.temp[j] = t;
  t = g.life[i]; g.life[i] = g.life[j]; g.life[j] = t;
  t = g.flag[i]; g.flag[i] = g.flag[j]; g.flag[j] = t;
  t = g.col[i]; g.col[i] = g.col[j]; g.col[j] = t;
  t = g.charge[i]; g.charge[i] = g.charge[j]; g.charge[j] = t;
  t = g.tint[i]; g.tint[i] = g.tint[j]; g.tint[j] = t;
  t = g.vel[i]; g.vel[i] = g.vel[j]; g.vel[j] = t;
  g.upd[i] = g.upd[j] = g.tick;
}
// déplace i vers j vide (j perd son contenu)
export function moveTo(i, j) { swap(i, j); }
