// simulation.js — un pas de simulation : thermique -> réactions -> électricité -> mouvement.
import { G, T, SIM, LIQUID, EMPTY, AMBIENT, rnd } from './world.js';
import { conduct, drift, thermalStep, extinguishCheck } from './temperature.js';
import { react, electricStep, runExplosions } from './reactionEngine.js';
import { moveCell, growPlant } from './physics.js';
import { levelLiquids } from './fluid.js';

export function step(rx0 = 0, ry0 = 0, rx1 = G.W, ry1 = G.H) { // la simulation peut être limitée à une région (grands mondes)
  const g = G, W = g.W, H = g.H, type = g.type, temp = g.temp, upd = g.upd, charge = g.charge;
  const tick = g.tick = g.tick % 255 + 1;
  if (SIM.pressure) { // pression hydrostatique : nombre de cellules de liquide au-dessus
    const pres = g.pres, st = T.state;
    for (let y = ry0; y < ry1; y++) for (let x = rx0, i = y * W + rx0; x < rx1; x++, i++) pres[i] = y > ry0 && st[type[i]] === LIQUID && st[type[i - W]] === LIQUID ? Math.min(255, pres[i - W] + 1) : 0;
  }
  const rw = rx1 - rx0;
  for (let y = ry1 - 1; y >= ry0; y--) {
    const rev = (tick + y) & 1, row = y * W;
    for (let k = 0; k < rw; k++) {
      const x = rev ? rx1 - 1 - k : rx0 + k, i = row + x, t = type[i];
      // voisin aléatoire (haut, bas, gauche, droite) partagé par conduction et réactions
      const r = rnd() & 3; let n = -1;
      if (r === 0) { if (y > 0) n = i - W; } else if (r === 1) { if (y < H - 1) n = i + W; } else if (r === 2) { if (x > 0) n = i - 1; } else if (x < W - 1) n = i + 1;
      if (t === EMPTY) { // l'air garde une température (chaleur diffuse), rien d'autre
        if (temp[i] !== AMBIENT && upd[i] !== tick) {
          if (n >= 0) conduct(i, n); drift(i, 0);
          if (SIM.convection && y > 0 && temp[i] > AMBIENT + 6) { // l'air chaud monte
            const u = i - W;
            if (type[u] === EMPTY && temp[u] < temp[i] && (rnd() & 1)) { const tt = temp[u]; temp[u] = temp[i]; temp[i] = tt; upd[u] = tick; }
          }
        }
        continue;
      }
      if (upd[i] === tick) continue;
      if (n >= 0) { conduct(i, n); drift(i, t); extinguishCheck(i, n); }
      else drift(i, t);
      if (thermalStep(i, x, y, t)) continue;
      if (n >= 0 && type[n] !== EMPTY && react(i, n, r)) continue;
      if (charge[i] || T.electric[t]) electricStep(i, x, y, t);
      if (T.grow[t] > 0) growPlant(i, x, y, t);
      if (upd[i] !== tick) moveCell(i, x, y);
    }
  }
  runExplosions();
  if (SIM.pressure && tick % 3 === 0) levelLiquids(rx0, ry0, rx1, ry1);
}
