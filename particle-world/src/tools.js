// tools.js — outils du joueur : pinceau, gomme, pipette, déplacement, chaleur, froid, vent.
import { G, T, M, EMPTY, POWDER, LIQUID, GAS, ENERGY, SOLID, rnd, rf, setCell, killCell, swap } from './world.js';

export const TOOLS = ['pinceau', 'gomme', 'pipette', 'deplacer', 'vue', 'chaleur', 'froid', 'vent'];
export const state = { tool: 'pinceau', material: 1, size: 3 };
const MAX_BRUSH = 1400; // plafond de cellules posées par appel (limite le nombre de particules)

const density = m => { const s = T.state[m]; return s === SOLID ? 1 : s === POWDER ? 0.55 : s === LIQUID ? 0.6 : s === GAS ? 0.12 : 0.25; };

function each(cx, cy, R, fn) {
  const { W, H } = G, r2 = R * R + R;
  for (let dy = -R; dy <= R; dy++) { const y = cy + dy; if (y < 0 || y >= H) continue;
    for (let dx = -R; dx <= R; dx++) { const x = cx + dx; if (x < 0 || x >= W || dx * dx + dy * dy > r2) continue; fn(y * W + x, x, y, dx, dy); } }
}

export function applyTool(cx, cy, px, py, onPick) {
  const R = state.size, tool = state.tool;
  switch (tool) {
    case 'pinceau': {
      const m = state.material, p = density(m) * 1024; let budget = MAX_BRUSH;
      each(cx, cy, R, i => { if (budget > 0 && G.type[i] === EMPTY && (rnd() & 1023) < p) { setCell(i, m); G.upd[i] = 0; budget--; } });
      break; }
    case 'gomme': each(cx, cy, R, i => { if (G.type[i]) killCell(i); G.temp[i] = 20; }); break;
    case 'pipette': { const i = cy * G.W + cx; if (cx >= 0 && cy >= 0 && cx < G.W && cy < G.H && G.type[i]) onPick(G.type[i]); break; }
    case 'chaleur': each(cx, cy, R, i => { G.temp[i] = Math.min(4000, G.temp[i] + 40); }); break;
    case 'froid': each(cx, cy, R, i => { G.temp[i] = Math.max(-200, G.temp[i] - 40); }); break;
    case 'deplacer': {
      let dx = Math.sign(cx - px) * Math.min(3, Math.abs(cx - px)), dy = Math.sign(cy - py) * Math.min(3, Math.abs(cy - py));
      if (!dx && !dy) break;
      const list = []; each(px, py, R, (i, x, y) => { if (G.type[i]) list.push(i, x, y); });
      // on traite en commençant par les cellules les plus avancées dans le sens du mouvement
      const k = list.length / 3, idx = Array.from({ length: k }, (_, q) => q).sort((a, b) => ((list[b * 3 + 1] * dx + list[b * 3 + 2] * dy) - (list[a * 3 + 1] * dx + list[a * 3 + 2] * dy)));
      for (const q of idx) {
        const i = list[q * 3], x = list[q * 3 + 1] + dx, y = list[q * 3 + 2] + dy;
        if (x < 0 || y < 0 || x >= G.W || y >= G.H) continue;
        const j = y * G.W + x; if (G.type[j] === EMPTY && !T.immune[G.type[i]]) swap(i, j);
      }
      break; }
    case 'vent': {
      const vx = Math.sign(cx - px), vy = Math.sign(cy - py); if (!vx && !vy) break;
      const R2 = R * 2 + 2, W = G.W;
      each(cx, cy, R2, (i, x, y) => {
        const t = G.type[i]; if (t === EMPTY || T.immune[t]) return;
        const s = T.state[t], sens = s === GAS || s === ENERGY ? 1 : s === POWDER ? Math.max(0.15, T.wind[t]) * (T.dens[t] < 8 ? 1 : 0.25) : 0;
        if (!sens || rf() > sens * 0.8) return;
        const nx = x + vx * 2, ny = y + vy * 2; if (nx < 0 || ny < 0 || nx >= W || ny >= G.H) return;
        const j = ny * W + nx; if (G.type[j] === EMPTY) swap(i, j);
      });
      break; }
  }
}
