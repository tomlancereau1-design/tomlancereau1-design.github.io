// player.js — le bonhomme « wire » : déplacement physique (capsule), poupée de chiffon (Verlet) lors des chutes
// et explosions, dégâts (feu, lave, acide, électricité, noyade, écrasement) et outils (étincelle, éclair, flamme, jet, pioche).
import { G, T, M, EMPTY, SOLID, POWDER, LIQUID, GAS, rnd, rf, setCell, killCell } from './world.js';
import { hooks } from './reactionEngine.js';
import { spawnFx } from './fx.js';

const BW = 1.5, BH = 11; // demi-largeur et hauteur de la boîte de collision (en cellules)
export const ACTIONS = [['✨', 'Étincelle'], ['⚡', 'Éclair'], ['🔥', 'Flamme'], ['🧪', 'Jet'], ['⛏️', 'Pioche']];
export const P = {
  on: false, x: 0, y: 0, vx: 0, vy: 0, face: 1, ground: false, hp: 100, dead: false, deadT: 0, ragdoll: 0, burn: 0, stun: 0, air: 700,
  use: true, phase: 0, ax: 0, ay: 0, firing: false, tool: 0, spawnX: 0, spawnY: 0, using: 0, msg: '', cool: 0, inLiquid: false,
};
const keys = { left: 0, right: 0, up: 0, use: 0 };
const CODES = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', Space: 'up', KeyE: 'use', KeyF: 'use' };
export function handleKey(e, down) {
  const k = CODES[e.code]; if (k) { keys[k] = down ? 1 : 0; return true; }
  const m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code); if (m) { if (down) { P.tool = +m[1] - 1; P.use = true; } return true; }
  return false;
}
export const releaseKeys = () => { keys.left = keys.right = keys.up = keys.use = 0; };
export const setKey = (k, v) => { keys[k] = v ? 1 : 0; };

// ---- squelette : 0 tête, 1 cou, 2 hanche, 3/4 coude+main gauche, 5/6 coude+main droite (outil), 7/8 genou+pied gauche, 9/10 genou+pied droit ----
const pts = new Float32Array(22), prv = new Float32Array(22);
const LINKS = [[0, 1, 1.9], [1, 2, 3.8], [1, 3, 2.6], [3, 4, 2.6], [1, 5, 2.6], [5, 6, 2.6], [2, 7, 2.9], [7, 8, 2.9], [2, 9, 2.9], [9, 10, 2.9]];
const set = (k, x, y) => { pts[2 * k] = x; pts[2 * k + 1] = y; };

// ---- collisions avec la grille ----
const blocks = (x, y) => {
  if (x < 0 || x >= G.W || y >= G.H) return true; if (y < 0) return false;
  const s = T.state[G.type[y * G.W + x]]; return s === SOLID || s === POWDER;
};
function boxBlocked(x, y) {
  const x0 = Math.floor(x - BW), x1 = Math.floor(x + BW - 0.001), r0 = Math.floor(y - BH + 0.001), r1 = Math.ceil(y - 0.001) - 1;
  for (let cy = r0; cy <= r1; cy++) for (let cx = x0; cx <= x1; cx++) if (blocks(cx, cy)) return true;
  return false;
}
const stateAt = (x, y) => { x = Math.floor(x); y = Math.floor(y); return x < 0 || y < 0 || x >= G.W || y >= G.H ? EMPTY : T.state[G.type[y * G.W + x]]; };
const typeAt = (x, y) => { x = Math.floor(x); y = Math.floor(y); return x < 0 || y < 0 || x >= G.W || y >= G.H ? 0 : G.type[y * G.W + x]; };

function moveX(d) {
  let rem = d;
  while (Math.abs(rem) > 1e-4) {
    const s = Math.max(-0.5, Math.min(0.5, rem)); rem -= s;
    if (!boxBlocked(P.x + s, P.y)) { P.x += s; continue; }
    let done = false;
    if (P.ground || P.inLiquid) for (let k = 1; k <= 4; k++) if (!boxBlocked(P.x + s, P.y - k) && !boxBlocked(P.x, P.y - k)) { P.y -= k; P.x += s; done = true; break; } // petite marche
    if (!done) { P.vx = 0; return; }
  }
}
function moveY(d) {
  let rem = d;
  while (Math.abs(rem) > 1e-4) {
    const s = Math.max(-1, Math.min(1, rem)); rem -= s;
    if (!boxBlocked(P.x, P.y + s)) { P.y += s; continue; }
    if (s > 0) { P.y = Math.floor(P.y + s); landed(P.vy); } else P.y = Math.floor(P.y + s - BH) + 1 + BH;
    P.vy = 0; return;
  }
}
function landed(v) {
  if (v > 4.2) startRagdoll(60 + v * 8, 0, 0); // chute violente : le bonhomme s'effondre
  else if (v > 1.5) spawnFx('debris', P.x, P.y, 1);
}

// ---- santé ----
export function hurt(n, why) { // le bonhomme est invulnérable : on ne garde que les réactions physiques (poupée, feu, étourdissement)
  return;
  if (P.dead || n <= 0) return; P.hp -= n;
  if (P.hp <= 0) { P.hp = 0; P.dead = true; P.deadT = 0; P.msg = why === 'feu' ? '🔥 Brûlé' : why === 'chute' ? '💥 Chute fatale' : why === 'noyade' ? '🌊 Noyé' : why === 'choc' ? '⚡ Électrocuté' : why === 'souffle' ? '💣 Explosion' : '💀 Mort'; if (!P.ragdoll) startRagdoll(1e9, 0, -0.5); else P.ragdoll = 1e9; }
}
export function spawnPlayer(x, y) {
  P.x = P.spawnX = x; P.y = P.spawnY = y; P.vx = P.vy = 0; P.hp = 100; P.dead = false; P.ragdoll = 0; P.burn = 0; P.stun = 0; P.air = 700; P.msg = ''; P.ground = false;
  if (boxBlocked(P.x, P.y)) for (let k = 1; k < 40; k++) if (!boxBlocked(P.x, P.y - k)) { P.y -= k; break; }
  pose(); for (let i = 0; i < 22; i++) prv[i] = pts[i];
}
// première cellule non aérienne en descendant depuis le haut (pour poser le bonhomme sur le sol ou à la surface de l'eau)
export function surfaceY(x) {
  x = Math.max(0, Math.min(G.W - 1, Math.floor(x)));
  for (let y = 0; y < G.H; y++) { const s = T.state[G.type[y * G.W + x]]; if (s === SOLID || s === POWDER || s === LIQUID) return y; }
  return G.H - 1;
}

// ---- pose procédurale (marche, saut, outil) ----
function ik(ax, ay, bx, by, l1, l2, wantY, wantX) { // genou/coude : deux os, on choisit le côté voulu
  let dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1e-3; const dm = l1 + l2 - 0.02; if (d > dm) { dx *= dm / d; dy *= dm / d; d = dm; bx = ax + dx; by = ay + dy; }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), mx = ax + dx * a / d, my = ay + dy * a / d, nx = -dy / d, ny = dx / d;
  const c1 = [mx + nx * h, my + ny * h], c2 = [mx - nx * h, my - ny * h];
  const s1 = wantY ? c1[1] * wantY : c1[0] * wantX, s2 = wantY ? c2[1] * wantY : c2[0] * wantX;
  return s1 >= s2 ? c1 : c2;
}
function pose() {
  const f = P.face, x = P.x, y = P.y, ph = P.phase, moving = Math.abs(P.vx) > 0.08 && P.ground;
  const bob = moving ? Math.abs(Math.sin(ph)) * 0.6 : 0, lean = Math.max(-1.2, Math.min(1.2, P.vx * 1.4));
  const hx = x, hy = y - 5.35 - bob + (P.ground ? 0 : -0.4), nx = hx + lean, ny = hy - 3.7;
  set(2, hx, hy); set(1, nx, ny); set(0, nx + lean * 0.4 + f * 0.25, ny - 1.9);
  const foot = (s, k) => {
    if (!P.ground) return [x + s * 1.1 + f * 0.4 * k, y - 1.2 - (P.vy < 0 ? 0.8 : 0)];
    if (!moving) return [x + s * 1.1, y];
    const a = ph + (s > 0 ? Math.PI : 0); return [x + f * Math.sin(a) * 2.6, y - Math.max(0, Math.cos(a)) * 1.9];
  };
  const fl = foot(-1, 1), fr = foot(1, -1); set(8, fl[0], fl[1]); set(10, fr[0], fr[1]);
  let k = ik(hx, hy, fl[0], fl[1], 2.9, 2.9, 0, f); set(7, k[0], k[1]); k = ik(hx, hy, fr[0], fr[1], 2.9, 2.9, 0, f); set(9, k[0], k[1]);
  // bras gauche : balancement ; bras droit : outil (vise le pointeur)
  const sw = moving ? Math.sin(ph) * 2.2 : 0, shy = ny + 0.3;
  let hl = [nx - f * sw * 0.6, shy + 5.0 - (moving ? Math.abs(Math.cos(ph)) * 0.6 : 0)]; k = ik(nx, shy, hl[0], hl[1], 2.6, 2.6, 1, 0); set(3, k[0], k[1]); set(4, hl[0], hl[1]);
  let hr;
  if (P.using > 0) { const dx = P.ax - nx, dy = P.ay - shy, d = Math.hypot(dx, dy) || 1; hr = [nx + dx / d * 5.1, shy + dy / d * 5.1]; k = ik(nx, shy, hr[0], hr[1], 2.6, 2.6, 1, 0); }
  else { hr = [nx + f * sw * 0.6, shy + 5.0 - (moving ? Math.abs(Math.sin(ph)) * 0.6 : 0)]; k = ik(nx, shy, hr[0], hr[1], 2.6, 2.6, 1, 0); }
  set(5, k[0], k[1]); set(6, hr[0], hr[1]);
}

// ---- poupée de chiffon (Verlet) ----
function startRagdoll(ticks, ix, iy) {
  if (P.ragdoll <= 0) { pose(); for (let i = 0; i < 22; i += 2) { prv[i] = pts[i] - P.vx; prv[i + 1] = pts[i + 1] - P.vy; } }
  P.ragdoll = Math.max(P.ragdoll, ticks); P.using = 0;
  for (let i = 0; i < 22; i += 2) { prv[i] -= ix * (0.9 + (i % 5) * 0.06); prv[i + 1] -= iy * (0.9 + (i % 3) * 0.08); }
}
function ragdollStep() {
  const liq = stateAt(pts[4], pts[5]) === LIQUID, g = liq ? 0.04 : 0.14, damp = liq ? 0.9 : 0.995;
  for (let i = 0; i < 22; i += 2) {
    const ox = pts[i], oy = pts[i + 1]; let vx = (ox - prv[i]) * damp, vy = (oy - prv[i + 1]) * damp + g;
    vx = Math.max(-2.6, Math.min(2.6, vx)); vy = Math.max(-3.5, Math.min(4.5, vy));
    prv[i] = ox; prv[i + 1] = oy; pts[i] = ox + vx; pts[i + 1] = oy + vy;
  }
  for (let it = 0; it < 6; it++) {
    for (const [a, b, l] of LINKS) {
      const dx = pts[2 * b] - pts[2 * a], dy = pts[2 * b + 1] - pts[2 * a + 1], d = Math.hypot(dx, dy) || 1e-3, k = (d - l) / d * 0.5;
      pts[2 * a] += dx * k; pts[2 * a + 1] += dy * k; pts[2 * b] -= dx * k; pts[2 * b + 1] -= dy * k;
    }
    for (let i = 0; i < 22; i += 2) collidePoint(i);
  }
}
function collidePoint(i) {
  let x = pts[i], y = pts[i + 1]; const bx = Math.floor(x), by = Math.floor(y);
  if (!blocks(bx, by)) return;
  const ox = prv[i], oy = prv[i + 1];
  if (!blocks(bx, Math.floor(oy))) { pts[i + 1] = oy; prv[i + 1] = oy + (y - oy) * 0.25; prv[i] = pts[i] - (pts[i] - prv[i]) * 0.85; }
  else if (!blocks(Math.floor(ox), by)) { pts[i] = ox; prv[i] = ox + (x - ox) * 0.25; }
  else { // coincé (enseveli) : on remonte doucement
    for (let k = 1; k < 14; k++) if (!blocks(bx, by - k)) { pts[i + 1] = by - k + 0.5; prv[i + 1] = pts[i + 1]; break; }
  }
}
function tryRecover() {
  const hx = pts[4], foot = Math.max(pts[17], pts[21], pts[5] + 5.4); let sp = 0; for (let i = 0; i < 22; i++) sp += Math.abs(pts[i] - prv[i]); sp /= 22;
  if (sp > 0.35 || stateAt(hx, foot + 1) === EMPTY && !blocks(Math.floor(hx), Math.floor(foot + 1)) && sp > 0.1) { P.ragdoll = 8; return; }
  let y = Math.floor(foot + 0.4);
  for (let k = 0; k < 14 && boxBlocked(hx, y); k++) y--;
  if (boxBlocked(hx, y)) { P.ragdoll = 20; return; } // pas la place de se relever : on attend
  P.x = hx; P.y = y; P.vx = P.vy = 0; P.ragdoll = 0; P.ground = true; P.face = pts[0] >= pts[2] ? 1 : -1;
}

// ---- environnement : dégâts de chaleur, acide, électricité, noyade ----
function env() {
  const x0 = Math.floor(P.x - BW - 0.5), x1 = Math.floor(P.x + BW + 0.5), y0 = Math.floor(P.y - BH), y1 = Math.floor(P.y);
  let dmg = 0, fire = false, shock = false, liquidWater = false, acid = false;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || y < 0 || x >= G.W || y >= G.H) continue;
    const i = y * G.W + x, t = G.type[i], tp = G.temp[i];
    if (tp > 150) { dmg += Math.min(3, (tp - 120) / 300) * 0.07; if (tp > 300) fire = true; }
    else if (tp < -40) dmg += Math.min(2, (-tp - 30) / 80) * 0.04;
    if (!t) continue;
    if (T.fire[t]) fire = true;
    if (G.charge[i] || T.electric[t]) shock = true;
    if (t === M.id.acide) acid = true;
    if (T.state[t] === LIQUID && tp < 100 && t !== M.id.lave && t !== M.id.acide && t !== M.id.metal_fondu) liquidWater = true;
  }
  if (acid) dmg += 0.5;
  if (fire && !liquidWater) P.burn = Math.max(P.burn, 150);
  if (liquidWater) P.burn = 0;
  if (P.burn > 0) { // en feu : il enflamme ce qu'il touche (plantes, bois…)
    if ((G.tick & 3) === 0) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if (x < 0 || y < 0 || x >= G.W || y >= G.H) continue; const j = y * G.W + x; if (G.type[j]) G.temp[j] = Math.min(4000, G.temp[j] + 30); }
    P.burn--; dmg += 0.1; if (rf() < 0.4) spawnFx(rf() < 0.5 ? 'smoke' : 'spark', P.x + (rf() - 0.5) * 3, P.y - 3 - rf() * 6, 1); }
  if (dmg > 0) hurt(dmg, fire || P.burn > 0 ? 'feu' : 'chaleur');
  if (shock && P.stun <= 0) { hurt(7, 'choc'); P.stun = 45; startRagdoll(60, (rf() - 0.5) * 3, -1.5); spawnFx('spark', P.x, P.y - 5, 3); }
  // respiration : tête dans un liquide ou enterrée
  const hs = stateAt(pts[0], pts[1]);
  if (hs === LIQUID || hs === SOLID || hs === POWDER) { if (--P.air <= 0) { P.air = 0; hurt(0.4, 'noyade'); } } else P.air = Math.min(700, P.air + 6);
}

hooks.explosion = (cx, cy, r) => {
  if (!P.on) return;
  const dx = P.x - cx, dy = P.y - 5.5 - cy, d = Math.hypot(dx, dy) || 1, R = r * 2.6 + 2; if (d > R) return;
  const f = 1 - d / R, imp = 1.2 + f * 4.2;
  hurt(f * f * (r * 6 + 25), 'souffle'); if (d < r * 1.3) P.burn = Math.max(P.burn, 120);
  startRagdoll(60 + f * 90, dx / d * imp, dy / d * imp - 1.2);
};

// ---- outils ----
const bolts = []; // éclairs / arcs visibles : { pts:[[x,y]...], life, col }
function bolt(x0, y0, x1, y1, col, wig, life = 4) {
  const n = Math.max(3, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2.2)), p = [[x0, y0]];
  for (let k = 1; k < n; k++) { const t = k / n; p.push([x0 + (x1 - x0) * t + (rf() - 0.5) * wig, y0 + (y1 - y0) * t + (rf() - 0.5) * wig]); }
  p.push([x1, y1]); bolts.push({ pts: p, life, col }); if (bolts.length > 24) bolts.shift();
}
// lance un rayon : renvoie { hit: index de la première cellule non vide (ou -1), last: dernière cellule vide, ex, ey: point d'arrivée }
function ray(x0, y0, dx, dy, range) {
  let last = -1, hit = -1, ex = x0, ey = y0;
  for (let k = 1; k <= range; k++) {
    const x = Math.floor(x0 + dx * k), y = Math.floor(y0 + dy * k); if (x < 0 || y < 0 || x >= G.W || y >= G.H) break;
    const i = y * G.W + x; ex = x + 0.5; ey = y + 0.5;
    if (G.type[i]) { hit = i; break; } last = i;
  }
  return { hit, last, ex, ey };
}
function useTool(mat) {
  const nx = pts[2], ny = pts[3] + 0.3; let dx = P.ax - nx, dy = P.ay - ny; const d = Math.hypot(dx, dy);
  if (d < 1) { dx = P.face; dy = 0; } else { dx /= d; dy /= d; }
  if (Math.abs(dx) > 0.15) P.face = dx > 0 ? 1 : -1;
  const hx = nx + dx * 5.1, hy = ny + dy * 5.1, W = G.W; P.using = 6;
  switch (P.tool) {
    case 0: { // étincelle : petit arc chaud qui enflamme les matières inflammables
      if (P.cool > 0) break; P.cool = 2;
      const r = ray(hx, hy, dx, dy, 14);
      bolt(hx, hy, r.ex, r.ey, rf() < 0.5 ? '#ffe08a' : '#ffb347', 2.2, 3); spawnFx('spark', r.ex, r.ey, 2);
      if (r.hit >= 0) { const t = G.type[r.hit]; G.temp[r.hit] = Math.min(4000, Math.max(G.temp[r.hit] + 70, T.sparkIgnite[t] ? 560 : 0)); if (T.hasFuel[t]) G.temp[r.hit] = Math.max(G.temp[r.hit], T.fuelT[t] + 5); }
      else if (r.last >= 0 && rf() < 0.12) { setCell(r.last, M.FEU); G.life[r.last] = 5 + (rnd() % 8); }
      break; }
    case 1: { // éclair : décharge électrique propagée aux conducteurs
      if (P.cool > 0) break; P.cool = 4;
      const r = ray(hx, hy, dx, dy, 32);
      bolt(hx, hy, r.ex, r.ey, rf() < 0.5 ? '#ffffff' : '#9fd8ff', 4.5, 5); spawnFx('spark', r.ex, r.ey, 3);
      if (r.hit >= 0) {
        const t = G.type[r.hit];
        if (T.econd[t] > 0) G.charge[r.hit] = 8; else if (T.sparkIgnite[t]) G.temp[r.hit] = Math.max(G.temp[r.hit], 600); else G.temp[r.hit] = Math.min(4000, G.temp[r.hit] + 90);
      }
      if (r.last >= 0 && rf() < 0.5) { setCell(r.last, M.id.electricite); G.upd[r.last] = 0; }
      break; }
    case 2: { // flamme : jet de feu court
      for (let k = 2; k <= 8; k++) {
        const sp = (k * 0.22) * (rf() - 0.5) * 2, x = Math.floor(hx + dx * k - dy * sp), y = Math.floor(hy + dy * k + dx * sp);
        if (x < 0 || y < 0 || x >= G.W || y >= G.H) break; const i = y * W + x;
        if (G.type[i]) { G.temp[i] = Math.min(4000, G.temp[i] + 45); break; }
        if (rf() < 0.4) { setCell(i, M.FEU); G.life[i] = 6 + (rnd() % 9); G.upd[i] = 0; }
      }
      break; }
    case 3: { // jet : projette le matériau sélectionné
      if (!mat) break;
      if (T.state[mat] === SOLID) { // solide : on bâtit en posant une cellule au bout du rayon
        if (P.cool > 0) break; P.cool = 2; const r = ray(hx, hy, dx, dy, 10); if (r.last >= 0) { setCell(r.last, mat); G.upd[r.last] = 0; }
        break; }
      for (let n = 0; n < 2; n++) {
        const k = 3 + rf() * 3, sp = (rf() - 0.5) * 1.4, x = Math.floor(hx + dx * k - dy * sp), y = Math.floor(hy + dy * k + dx * sp);
        if (x < 0 || y < 0 || x >= G.W || y >= G.H) continue; const i = y * W + x; if (!G.type[i]) { setCell(i, mat); G.upd[i] = 0; }
      }
      break; }
    case 4: { // pioche : creuse la matière (sauf murs)
      if (P.cool > 0) break; P.cool = 3;
      const r = ray(hx, hy, dx, dy, 10); bolt(hx, hy, r.ex, r.ey, '#c9d2e6', 0.6, 2);
      if (r.hit >= 0) {
        const cx = r.hit % W, cy = (r.hit / W) | 0;
        for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) {
          if (xx * xx + yy * yy > 5) continue; const x = cx + xx, y = cy + yy; if (x < 0 || y < 0 || x >= G.W || y >= G.H) continue;
          const i = y * W + x, t = G.type[i]; if (t && !T.immune[t]) { killCell(i); G.upd[i] = 0; if (rf() < 0.3) spawnFx('debris', x, y, 1); }
        }
      }
      break; }
  }
}

// ---- un pas de simulation du bonhomme (60 par seconde) ----
export function updatePlayer(mat) {
  P.cool--; if (P.stun > 0) P.stun--; if (P.using > 0) P.using--;
  for (let i = bolts.length - 1; i >= 0; i--) if (--bolts[i].life <= 0) bolts.splice(i, 1);
  if (P.dead) { if (++P.deadT > 190) { spawnPlayer(P.spawnX, P.spawnY); } else { ragdollStep(); syncFromRag(); } return; }
  env();
  if (P.ragdoll > 0) {
    ragdollStep(); syncFromRag(); P.ragdoll--;
    if (P.ragdoll <= 0 && !P.dead) tryRecover();
  } else {
    const liq = stateAt(P.x, P.y - 4) === LIQUID; P.inLiquid = liq;
    const dir = (keys.right - keys.left) * (P.stun > 0 ? 0 : 1), maxV = liq ? 0.34 : 0.62;
    if (dir) { P.vx += dir * (P.ground ? 0.2 : 0.07); P.vx = Math.max(-maxV, Math.min(maxV, P.vx)); P.face = dir; } else P.vx *= P.ground ? 0.7 : 0.98;
    if (liq) { P.vy = P.vy * 0.88 + 0.025; if (keys.up) P.vy -= 0.12; }
    else { P.vy += 0.17; if (keys.up && P.ground) { P.vy = -2.3; P.ground = false; } }
    P.vy = Math.max(-4, Math.min(6, P.vy));
    moveX(P.vx); moveY(P.vy);
    if (boxBlocked(P.x, P.y)) { // enseveli (sable tombé dessus…) : on remonte, sinon écrasement
      let ok = false; for (let k = 1; k <= 8; k++) if (!boxBlocked(P.x, P.y - k)) { P.y -= k; ok = true; break; }
      if (!ok) { hurt(0.9, 'écrasé'); P.vy = 0; }
    }
    P.ground = P.vy >= 0 && boxBlocked(P.x, P.y + 0.12);
    if (P.ground && Math.abs(P.vx) > 0.05) P.phase += Math.abs(P.vx) * 0.62;
    pose();
  }
  if (P.stun <= 0 && !P.dead && P.ragdoll <= 0 && (P.firing || keys.use)) useTool(mat);
}
function syncFromRag() { P.x = pts[4]; P.y = Math.max(pts[17], pts[21], pts[5] + 5.4); P.vx = pts[4] - prv[4]; P.vy = pts[5] - prv[5]; }

// ---- dessin (style fil de fer) ----
const TOOL_COL = ['#ffd27a', '#bfe6ff', '#ff9a40', '#9be7a8', '#d0d6e6'];
export function drawPlayer(ctx, cs, vx, vy) {
  const X = k => (pts[2 * k] - vx) * cs, Y = k => (pts[2 * k + 1] - vy) * cs, t = performance.now();
  let col = '#eaf6ff'; if (P.dead) col = '#8a8f9c'; else if (P.stun > 0) col = Math.floor(t / 60) % 2 ? '#ffffff' : '#ffe56b'; else if (P.burn > 0) col = Math.floor(t / 80) % 2 ? '#ffb060' : '#ff7a30';
  ctx.save(); ctx.globalAlpha = 1; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.6, cs * 0.5); ctx.shadowColor = col; ctx.shadowBlur = cs * 1.8;
  ctx.beginPath();
  const seg = (a, b, c) => { ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); if (c !== undefined) ctx.lineTo(X(c), Y(c)); };
  seg(1, 2); seg(1, 3, 4); seg(1, 5, 6); seg(2, 7, 8); seg(2, 9, 10); seg(0, 1);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(X(0), Y(0), 1.7 * cs, 0, 6.2832); ctx.stroke();
  ctx.shadowBlur = 0; ctx.fillStyle = col; const ex = X(0) + P.face * 0.7 * cs, ey = Y(0) - 0.2 * cs, er = Math.max(1, cs * 0.28); ctx.beginPath(); ctx.arc(ex, ey, er, 0, 6.2832); ctx.fill();
  if (P.using > 0 && !P.dead) { ctx.shadowColor = TOOL_COL[P.tool]; ctx.shadowBlur = cs * 3; ctx.fillStyle = TOOL_COL[P.tool]; ctx.beginPath(); ctx.arc(X(6), Y(6), cs * 0.9, 0, 6.2832); ctx.fill(); }
  for (const b of bolts) {
    ctx.globalAlpha = Math.min(1, b.life / 3); ctx.strokeStyle = b.col; ctx.shadowColor = b.col; ctx.shadowBlur = cs * 2.5; ctx.lineWidth = Math.max(1.2, cs * 0.45);
    ctx.beginPath(); b.pts.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, (p[0] - vx) * cs, (p[1] - vy) * cs)); ctx.stroke();
  }
  ctx.restore();
  if (!P.dead) { ctx.save(); ctx.globalAlpha = 0.55; ctx.strokeStyle = TOOL_COL[P.tool]; ctx.lineWidth = 1; const mx = (P.ax - vx + 0.5) * cs, my = (P.ay - vy + 0.5) * cs, r = Math.max(4, cs * 1.2); ctx.beginPath(); ctx.arc(mx, my, r, 0, 6.2832); ctx.moveTo(mx - r * 1.6, my); ctx.lineTo(mx - r * 0.6, my); ctx.moveTo(mx + r * 0.6, my); ctx.lineTo(mx + r * 1.6, my); ctx.stroke(); ctx.restore(); }
}
