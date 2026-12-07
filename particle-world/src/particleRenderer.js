// particleRenderer.js — rendu de la grille (ImageData 32 bits), lueurs (canvas basse résolution) et effets.
import { G, T, M, SIM, F_BURN, CAM } from './world.js';
import { drawFx, updateFx } from './fx.js';

const pack = (r, g, b) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const BGC = [16, 18, 24];
const GS = 4; // une cellule de lueur = 4x4 cellules
let ctx, gctx, fctx, cv, gcv, fcv, img, out, gimg, gout, glowBuf, LUT, LUTN, GLOW, GR, GG, GB, W, H, cs, lw, lh;
export const view = { night: false };

function buildLut() {
  const n = M.n; LUT = new Uint32Array(n * 32); LUTN = new Uint32Array(n * 32); GLOW = new Float32Array(n); GR = new Uint8Array(n); GG = new Uint8Array(n); GB = new Uint8Array(n);
  for (let t = 0; t < n; t++) {
    const m = M.list[t], [R, Gc, B] = m.color, a = m.var ?? 0, al = m.alpha ?? 1;
    if (m.glow) { GLOW[t] = m.glow[3]; GR[t] = m.glow[0]; GG[t] = m.glow[1]; GB[t] = m.glow[2]; }
    for (let v = 0; v < 32; v++) {
      let k = t === 0 ? 1 : 1 - a + 2 * a * v / 31, r = R * k, g = Gc * k, b = B * k;
      if (al < 1) { r = r * al + BGC[0] * (1 - al); g = g * al + BGC[1] * (1 - al); b = b * al + BGC[2] * (1 - al); }
      if (m.id === 'feu') { r = 255; g = 60 + v * 5; b = 10 + v; } else if (m.id === 'lave') { r = 205 + v * 1.5; g = 45 + v * 3.5; b = 10; }
      LUT[t * 32 + v] = pack(Math.min(255, r) | 0, Math.min(255, g) | 0, Math.min(255, b) | 0);
      const d = m.glow || m.id === 'feu' ? 1 : 0.38; // nuit : seuls les matériaux lumineux restent éclatants
      LUTN[t * 32 + v] = pack(Math.min(255, r * d) | 0, Math.min(255, g * d) | 0, Math.min(255, b * d) | 0);
    }
  }
}

export function initRenderer(canvases, w, h, cellSize) {
  [cv, gcv, fcv] = canvases; W = w; H = h; cs = cellSize;
  if (!LUT) buildLut();
  ctx = cv.getContext('2d', { alpha: false }); gctx = gcv.getContext('2d'); fctx = fcv.getContext('2d');
  cv.width = W; cv.height = H; img = ctx.createImageData(W, H); out = new Uint32Array(img.data.buffer);
  lw = Math.ceil(W / GS); lh = Math.ceil(H / GS); gcv.width = lw; gcv.height = lh;
  gimg = gctx.createImageData(lw, lh); gout = gimg.data; glowBuf = new Float32Array(lw * lh * 3);
  fcv.width = Math.round(W * cs); fcv.height = Math.round(H * cs);
  for (const c of canvases) { c.style.width = W * cs + 'px'; c.style.height = H * cs + 'px'; }
}

const mix = (a, b, f) => a + (b - a) * f;
// couleur d'une cellule dont la température / l'état demande un traitement particulier
function special(i, t, base, glowAdd) {
  const g = G; let r = base & 255, gr = (base >> 8) & 255, b = (base >> 16) & 255;
  const tp = g.temp[i], m = M.list[t];
  if (m.tcolor) { // gaz lumineux : la couleur suit la température
    const u = Math.max(0, Math.min(1, (tp + 20) / 260));
    if (u < .3) { const f = u / .3; r = mix(70, 70, f); gr = mix(130, 255, f); b = mix(255, 170, f); }
    else if (u < .65) { const f = (u - .3) / .35; r = mix(70, 255, f); gr = mix(255, 235, f); b = mix(170, 80, f); }
    else { const f = (u - .65) / .35; r = 255; gr = mix(235, 70, f); b = mix(80, 140, f); }
  }
  if (tp > 350 && !m.glow && m.id !== 'feu') { // incandescence : rouge -> orange -> jaune
    const h = Math.min(1, (tp - 350) / 900);
    r = mix(r, 255, Math.min(1, h * 1.6)); gr = mix(gr, 60 + 170 * h, h); b = mix(b, 25 + 90 * h * h, h);
    glowAdd[0] = 255; glowAdd[1] = 120 + 100 * h; glowAdd[2] = 40; glowAdd[3] = h * 0.8;
  } else if (tp < 0 && T.state[t] !== 5) { const c = Math.min(.45, -tp / 45); r = mix(r, 205, c); gr = mix(gr, 235, c); b = mix(b, 255, c); }
  if (g.flag[i] & F_BURN) { const f = .35 + Math.random() * .35; r = mix(r, 255, f); gr = mix(gr, 120 + Math.random() * 60, f); b = mix(b, 20, f); glowAdd[0] = 255; glowAdd[1] = 140; glowAdd[2] = 30; glowAdd[3] = .6; }
  const ch = g.charge[i]; if (ch) { const f = ch / 8; r = mix(r, 255, f); gr = mix(gr, 250, f); b = mix(b, 170, f); glowAdd[0] = 255; glowAdd[1] = 240; glowAdd[2] = 120; glowAdd[3] = f * 0.9; }
  const ti = g.tint[i]; if (ti) { const f = ti / 255 * .8; r = mix(r, 60, f); gr = mix(gr, 255, f); b = mix(b, 190, f); glowAdd[0] = 60; glowAdd[1] = 255; glowAdd[2] = 190; glowAdd[3] = Math.max(glowAdd[3], f * .5); }
  if (view.night && glowAdd[3] === 0 && !m.glow) { r *= .38; gr *= .38; b *= .38; }
  return pack(r | 0, gr | 0, b | 0);
}

const ga = [0, 0, 0, 0];
// rend la fenêtre de la caméra (CAM) : W x H cellules du viewport, lues dans la grille à partir de (vx, vy)
export function render(after) {
  const g = G, type = g.type, temp = g.temp, col = g.col, flag = g.flag, charge = g.charge, tint = g.tint, GW = g.W, GH = g.H;
  const vx = Math.max(0, Math.min(GW - W, Math.floor(CAM.x))), vy = Math.max(0, Math.min(GH - H, Math.floor(CAM.y)));
  CAM.ix = vx; CAM.iy = vy;
  const lut = view.night ? LUTN : LUT, bg = lut[0], useGlow = SIM.glow;
  if (useGlow) glowBuf.fill(0);
  for (let y = 0, o = 0; y < H; y++) {
    const gy = vy + y;
    if (gy >= GH) { for (let x = 0; x < W; x++) out[o++] = bg; continue; }
    const cols = Math.min(W, GW - vx); // la fenêtre peut dépasser la grille juste après un changement de monde
    for (let x = cols; x < W; x++) out[o + x] = bg;
    for (let x = 0, i = gy * GW + vx; x < cols; x++, i++, o++) {
      const t = type[i];
      if (t === 0) { const tp0 = temp[i]; if (tp0 > 60 && useGlow) { out[o] = bg; addGlow(x, y, 255, 120, 40, Math.min(.5, (tp0 - 60) / 900)); } else out[o] = bg; continue; }
      const base = lut[(t << 5) | col[i]], tp = temp[i];
      let gl = GLOW[t];
      if (tp > 350 || tp < 0 || flag[i] || charge[i] || tint[i] || M.list[t].tcolor) {
        ga[3] = 0; out[o] = special(i, t, base, ga);
        if (ga[3] > 0) { if (useGlow) addGlow(x, y, ga[0], ga[1], ga[2], ga[3]); gl = 0; }
      } else out[o] = base;
      if (gl > 0 && useGlow) addGlow(x, y, GR[t], GG[t], GB[t], gl);
    }
    o += W - cols;
  }
  ctx.putImageData(img, 0, 0);
  // lueurs : basse résolution, mise à l'échelle lissée par le navigateur
  if (useGlow) for (let j = 0, k = 0; j < lw * lh; j++, k += 4) {
    const a = j * 3; gout[k] = Math.min(255, glowBuf[a]); gout[k + 1] = Math.min(255, glowBuf[a + 1]); gout[k + 2] = Math.min(255, glowBuf[a + 2]); gout[k + 3] = 255;
  }
  gcv.style.display = useGlow ? '' : 'none'; if (useGlow) gctx.putImageData(gimg, 0, 0);
  updateFx(); drawFx(fctx, cs, vx, vy);
  if (after) after(fctx, cs, vx, vy);
}
function addGlow(x, y, r, g, b, k) {
  const a = (((y / GS) | 0) * lw + ((x / GS) | 0)) * 3, f = k * 0.28;
  glowBuf[a] += r * f; glowBuf[a + 1] += g * f; glowBuf[a + 2] += b * f;
}
