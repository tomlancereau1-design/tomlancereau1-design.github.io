// storage.js — sauvegarde locale (3 emplacements), export / import de fichier, réglages persistants.
import { G, M, SIM, WORLD, applyPreset, newWorld } from './world.js';

const LAYERS = ['type', 'temp', 'life', 'flag', 'col', 'charge', 'tint'];
const bytes = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
function rle(u) { // [valeur, répétitions<=255]*
  const out = []; for (let i = 0; i < u.length;) { let n = 1; while (n < 255 && i + n < u.length && u[i + n] === u[i]) n++; out.push(u[i], n); i += n; } return out;
}
const unrle = (a, len) => { const u = new Uint8Array(len); let p = 0; for (let i = 0; i < a.length; i += 2) { u.fill(a[i], p, p + a[i + 1]); p += a[i + 1]; } return u; };
const b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray ? a.subarray(i, i + 8192) : a.slice(i, i + 8192)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export function serialize() {
  const layers = {};
  for (const k of LAYERS) layers[k] = b64(Uint8Array.from(rle(bytes(G[k]))));
  return { app: 'particle-world', v: 1, world: WORLD.on, W: G.W, H: G.H, palette: M.list.map(m => m.id), layers };
}

// charge un monde sauvegardé ; il est posé en bas à gauche de la grille actuelle (rogné si plus grand)
export function deserialize(o) {
  if (!o || o.app !== 'particle-world' || !o.layers) throw new Error('fichier invalide');
  const { W: sw, H: sh } = o;
  if (o.world) { newWorld(sw, sh); WORLD.on = true; } // grand monde : la grille prend la taille de la sauvegarde
  else if (WORLD.on) { WORLD.on = false; G.type = null; if (WORLD.onLoad) WORLD.onLoad('sandbox'); } // retour au bac à sable plein écran
  const map = o.palette.map(id => M.id[id] ?? 0), size = sw * sh;
  const dst = { type: G.type, temp: G.temp, life: G.life, flag: G.flag, col: G.col, charge: G.charge, tint: G.tint };
  for (const k of LAYERS) { dst[k].fill(k === 'temp' ? 20 : 0); }
  const src = {};
  for (const k of LAYERS) { const u = unrle(Array.from(unb64(o.layers[k])), size * (k === 'temp' ? 2 : 1)); src[k] = k === 'temp' ? new Int16Array(u.buffer) : u; }
  const mw = Math.min(sw, G.W), mh = Math.min(sh, G.H);
  for (let y = 0; y < mh; y++) {
    const sy = sh - 1 - y, dy = G.H - 1 - y; // ancrage en bas
    for (let x = 0; x < mw; x++) {
      const s = sy * sw + x, d = dy * G.W + x;
      for (const k of LAYERS) dst[k][d] = k === 'type' ? map[src[k][s]] : src[k][s];
    }
  }
  if (WORLD.onLoad) WORLD.onLoad(o.world ? 'world' : 'same');
}

const safe = (f, dflt) => { try { return f(); } catch { return dflt; } };
export const saveSlot = n => safe(() => { localStorage.setItem('pw_slot_' + n, JSON.stringify(serialize())); return true; }, false);
export const hasSlot = n => safe(() => !!localStorage.getItem('pw_slot_' + n), false);
export const loadSlot = n => safe(() => { deserialize(JSON.parse(localStorage.getItem('pw_slot_' + n))); return true; }, false);

export function exportFile() {
  const blob = new Blob([JSON.stringify(serialize())], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mon-monde.particleworld.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const importFile = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => { try { deserialize(JSON.parse(r.result)); res(); } catch (e) { rej(e); } }; r.onerror = rej; r.readAsText(file); });

// réglages persistants
export function saveSettings() { safe(() => localStorage.setItem('pw_settings', JSON.stringify(SIM))); }
export function loadSettings(defaultPreset) {
  const o = safe(() => JSON.parse(localStorage.getItem('pw_settings')), null);
  applyPreset(o && o.preset ? o.preset : defaultPreset);
  if (o) for (const k in o) if (k in SIM) SIM[k] = o[k];
}
