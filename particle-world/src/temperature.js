// temperature.js — transfert thermique, changements d'état, combustion.
import { G, T, M, SIM, AMBIENT, F_BURN, EMPTY, LIQUID, rnd, rf, setCell, killCell } from './world.js';
import { convert } from './reactionEngine.js';
import { spawnFx } from './fx.js';

// conduction entre deux cellules voisines : échange pondéré par capacité calorifique et conductivité
export function conduct(i, j) {
  const a = G.type[i], b = G.type[j], ti = G.temp[i], tj = G.temp[j];
  if (ti === tj) return;
  const k = Math.min(T.cond[a], T.cond[b]);
  if (rf() >= k) return;
  const ca = T.cap[a], cb = T.cap[b], tm = (ti * ca + tj * cb) / (ca + cb);
  G.temp[i] = Math.floor(ti + (tm - ti) * 0.6 + rf());
  G.temp[j] = Math.floor(tj + (tm - tj) * 0.6 + rf());
}

// refroidissement vers la température ambiante (air : rapide, solides/liquides : lent)
export function drift(i, t) {
  const tp = G.temp[i]; if (tp === AMBIENT) return;
  const rate = t === 0 ? 0.06 : 0.006 / T.cap[t];
  G.temp[i] = Math.floor(tp - (tp - AMBIENT) * rate + rf());
}

function ignite(i, t) { G.flag[i] |= F_BURN; G.life[i] = T.fuelBurn[t]; }

// mise à jour thermique d'une cellule non vide ; renvoie true si la cellule a changé de nature
export function thermalStep(i, x, y, t) {
  const g = G;
  if (T.fire[t] && g.temp[i] < T.temp0[t]) g.temp[i] = T.temp0[t];
  let tp = g.temp[i];
  // changements d'état
  // chaleur latente : la température reste "collée" au seuil pendant que la matière change d'état
  if (tp >= T.hiT[t]) { const to = T.hiTo[t]; if (to >= 0) { if (SIM.latent && T.latent[t] && rf() > 1 / T.latent[t]) g.temp[i] = T.hiT[t]; else { convert(i, to); return true; } } }
  else if (tp <= T.loT[t]) { const to = T.loTo[t]; if (to >= 0) { if (SIM.latent && T.latent[t] && rf() > 1 / T.latent[t]) g.temp[i] = T.loT[t]; else { convert(i, to); return true; } } }
  // évaporation en surface (quadratique en température, très lente à température ambiante)
  if (SIM.evap && T.evap[t] && y > 0 && g.type[i - g.W] === 0) {
    const d = tp - AMBIENT;
    if (rf() < 0.00003 + (d > 0 ? d * d * 0.0000025 : 0)) { convert(i, M.VAPEUR); g.temp[i] = 100; return true; }
  }
  // sources / nuages : émettent un matériau dans une case voisine libre ; cloneur : copie ce qu'il touche
  if (T.emitMat[t] >= 0) { if (rf() < T.emitP[t]) emit(i, x, y, T.emitMat[t], T.emitDir[t]); }
  else if (T.clone[t]) cloneStep(i, x, y);
  // un feu étouffé (sans air autour) s'éteint
  if (SIM.oxygen && T.fire[t] && !hasAir(i, x, y)) g.life[i] = Math.max(0, g.life[i] - 3);
  // fin de vie / disparition
  if (T.lifespan[t]) {
    if (g.life[i] > 0) g.life[i]--;
    else { if (rf() < T.endP[t]) convert(i, T.endTo[t]); else killCell(i); return true; }
  }
  if (T.vanish[t] && rf() < T.vanish[t]) { killCell(i); return true; }
  if (T.spent[t] && g.life[i] === 0) { convert(i, T.spent[t]); return true; }
  // combustion
  if (T.hasFuel[t]) {
    if (g.flag[i] & F_BURN) {
      if (SIM.oxygen && !hasAir(i, x, y) && rf() < 0.06) { g.flag[i] &= ~F_BURN; g.temp[i] = Math.min(g.temp[i], T.fuelT[t] - 40); return false; } // étouffé (et refroidi pour ne pas se rallumer)
      if (g.temp[i] < T.fuelHeat[t]) g.temp[i] = T.fuelHeat[t];
      const W = g.W, up = y > 0 ? i - W : -1;
      if (up >= 0 && g.type[up] === 0 && rf() < T.fuelFlame[t]) { setCell(up, M.FEU); g.life[up] = 10 + (rnd() % 14); }
      else if (up >= 0 && g.type[up] === 0 && rf() < T.fuelSmoke[t]) setCell(up, M.FUMEE);
      if (--g.life[i] <= 0) {
        g.flag[i] &= ~F_BURN;
        if (rf() < T.fuelResP[t]) convert(i, T.fuelRes[t]); else killCell(i);
        if (g.type[i] === 0 && up >= 0 && g.type[up] === 0) setCell(up, M.FUMEE);
        return true;
      }
    } else if (tp >= T.fuelT[t] && rf() < 0.3) ignite(i, t);
  }
  return false;
}

function emit(i, x, y, m, dir) {
  const W = G.W, H = G.H, ty = G.type;
  const opts = dir === 1 ? [y < H - 1 ? i + W : -1] : dir === 2 ? [y > 0 ? i - W : -1] : [y > 0 ? i - W : -1, y < H - 1 ? i + W : -1, x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1];
  const s = rnd() & 3;
  for (let k = 0; k < opts.length; k++) { const j = opts[(k + s) % opts.length]; if (j >= 0 && ty[j] === 0) { setCell(j, m); return; } }
}
function cloneStep(i, x, y) { // la vie du cloneur mémorise (type + 1) du premier matériau touché
  const W = G.W, H = G.H, ty = G.type, nb = [y > 0 ? i - W : -1, y < H - 1 ? i + W : -1, x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1];
  if (G.life[i] === 0) { for (const j of nb) if (j >= 0 && ty[j] && !T.immune[ty[j]]) { G.life[i] = ty[j] + 1; break; } return; }
  if (rf() < 0.3) { const s = rnd() & 3; for (let k = 0; k < 4; k++) { const j = nb[(k + s) & 3]; if (j >= 0 && ty[j] === 0) { setCell(j, G.life[i] - 1); return; } } }
}

// y a-t-il de l'air (vide ou oxygène) au contact de la cellule ?
function hasAir(i, x, y) {
  const W = G.W, ty = G.type, ox = M.OXYGENE;
  const a = j => ty[j] === 0 || ty[j] === ox;
  return (y > 0 && a(i - W)) || (y < G.H - 1 && a(i + W)) || (x > 0 && a(i - 1)) || (x < W - 1 && a(i + 1));
}

// éteint une cellule en feu si un liquide aqueux la touche
export function extinguishCheck(i, n) {
  if (!(G.flag[i] & F_BURN)) return;
  const b = G.type[n];
  if (T.state[b] === LIQUID && T.mix[b] && rf() < 0.35) {
    G.flag[i] &= ~F_BURN; G.temp[i] = Math.max(60, G.temp[i] - 300);
    spawnFx('steam', i % G.W, (i / G.W) | 0, 1);
  }
}
