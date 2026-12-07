// Utilitaires partagés (aucune dépendance DOM : utilisable aussi sous Node pour les tests).

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Évalue une formule de progression selon le niveau (niveau >= 1).
 *  - nombre                         -> constante
 *  - { base, growth }               -> base * growth^(niveau-1)   (exponentielle)
 *  - { base, perLevel }             -> base + perLevel*(niveau-1) (linéaire)
 *  - { base }                       -> base
 */
export function scale(spec, level = 1) {
  if (typeof spec === 'number') return spec;
  if (!isObj(spec)) return 0;
  const l = Math.max(1, level) - 1;
  const base = Number(spec.base) || 0;
  if (typeof spec.growth === 'number') return base * Math.pow(spec.growth, l);
  if (typeof spec.perLevel === 'number') return base + spec.perLevel * l;
  return base;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function makeRng(seed = Date.now()) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const rand = (a, b, rng = Math.random) => a + (b - a) * rng();
export const randInt = (a, b, rng = Math.random) => a + Math.floor(rng() * (b - a + 1));
export const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

/** Bus d'événements minimal. */
export class Emitter {
  constructor() { this.h = new Map(); }
  on(evt, fn) {
    if (!this.h.has(evt)) this.h.set(evt, new Set());
    this.h.get(evt).add(fn);
    return () => this.off(evt, fn);
  }
  off(evt, fn) { this.h.get(evt)?.delete(fn); }
  emit(evt, ...args) {
    for (const fn of [...(this.h.get(evt) || [])]) {
      try { fn(...args); } catch (e) { console.error(`[événement ${evt}]`, e); }
    }
  }
}

/** Formate un nombre de façon compacte (1.2K, 3.4M...). */
export function fmtNum(n, decimals = 0) {
  n = Number(n) || 0;
  const abs = Math.abs(n);
  if (abs < 1000) {
    if (decimals > 0) return (Math.round(n * 10 ** decimals) / 10 ** decimals).toString();
    return abs < 10 && !Number.isInteger(n) ? (Math.round(n * 10) / 10).toString() : Math.floor(n).toString();
  }
  const units = ['K', 'M', 'B', 'T', 'Qa'];
  let u = -1, v = abs;
  while (v >= 1000 && u < units.length - 1) { v /= 1000; u++; }
  return (n < 0 ? '-' : '') + (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + units[u];
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}
