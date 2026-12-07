// fx.js — effets visuels légers (étincelles, bulles, éclaboussures, fragments, ondes de choc). Réserve fixe : pas d'allocation.
const MAX = 600, MAXR = 10;
const fpx = new Float32Array(MAX), fpy = new Float32Array(MAX), fvx = new Float32Array(MAX), fvy = new Float32Array(MAX);
const life = new Float32Array(MAX), life0 = new Float32Array(MAX), kind = new Uint8Array(MAX), size = new Float32Array(MAX);
const col = new Array(MAX).fill('#fff');
let n = 0, quality = 1;
const rings = []; // ondes de choc : [x, y, rayon courant, rayon max, vie]

export const fxCount = () => n + rings.length;
export const setFxQuality = q => { quality = q; };

// kinds : 0 étincelle, 1 bulle, 2 vapeur, 3 fumée, 4 goutte, 5 fragment, 6 éclat lumineux
function add(k, x, y, vxx, vyy, l, c, s) {
  if (n >= MAX) return;
  fpx[n] = x; fpy[n] = y; fvx[n] = vxx; fvy[n] = vyy; life[n] = life0[n] = l; kind[n] = k; col[n] = c; size[n] = s; n++;
}
const r = (a, b) => a + Math.random() * (b - a);

export function spawnFx(name, x, y, k) {
  if (quality < 1 && Math.random() > quality) return;
  switch (name) {
    case 'spark': for (let i = 0; i < 2 + k; i++) add(0, x + .5, y + .5, r(-1.2, 1.2), r(-1.8, -.2), r(8, 18), Math.random() < .5 ? '#fff3a0' : '#ffc040', 1); break;
    case 'bubble': add(1, x + r(0, 1), y, r(-.05, .05), r(-.25, -.1), r(30, 60), '#cfe8ff', r(1, 1.8)); break;
    case 'steam': add(2, x + r(0, 1), y, r(-.1, .1), r(-.3, -.12), r(30, 55), '#dfe6ee', r(1.5, 2.5)); break;
    case 'smoke': add(3, x + r(0, 1), y, r(-.1, .1), r(-.2, -.08), r(40, 70), '#555a60', r(1.5, 2.5)); break;
    case 'drop': add(4, x + r(0, 1), y, 0, r(.1, .3), r(14, 24), '#6aa8ff', 1); break;
    case 'absorb': add(1, x + r(0, 1), y, 0, -.1, 20, '#e6a0e0', 1.2); break;
    case 'splash': for (let i = 0; i < 3; i++) add(4, x + .5, y, r(-.9, .9), r(-1.4, -.5), r(14, 26), '#6aa8ff', 1); break;
    case 'debris': for (let i = 0; i < 3; i++) add(5, x + .5, y + .5, r(-1.6, 1.6), r(-2, -.3), r(25, 50), Math.random() < .5 ? '#8a8a94' : '#6b5238', 1.2); break;
    case 'annihilate':
      for (let i = 0; i < 14; i++) { const a = Math.random() * 6.28, s = r(.4, 2); add(0, x, y, Math.cos(a) * s, Math.sin(a) * s, r(12, 28), '#ffffff', 1.3); }
      add(6, x, y, 0, 0, 14, '#ffffff', 9); if (rings.length < MAXR) rings.push([x, y, 1, 7, 14]); break;
    case 'shock':
      add(6, x, y, 0, 0, 12, '#fff0b0', k * 2.2);
      if (rings.length < MAXR) rings.push([x, y, 1, k * 1.8, 18]);
      for (let i = 0; i < 10; i++) { const a = Math.random() * 6.28, s = r(.5, 2.4); add(0, x, y, Math.cos(a) * s, Math.sin(a) * s - .3, r(14, 30), '#ffb040', 1.3); }
      break;
  }
}

export function updateFx() {
  for (let i = 0; i < n;) {
    life[i]--;
    if (life[i] <= 0) { n--; fpx[i] = fpx[n]; fpy[i] = fpy[n]; fvx[i] = fvx[n]; fvy[i] = fvy[n]; life[i] = life[n]; life0[i] = life0[n]; kind[i] = kind[n]; col[i] = col[n]; size[i] = size[n]; continue; }
    const k = kind[i];
    if (k === 0 || k === 4 || k === 5) fvy[i] += .09; // gravité
    if (k === 1 || k === 2 || k === 3) fvx[i] += (Math.random() - .5) * .04; // turbulence
    fpx[i] += fvx[i]; fpy[i] += fvy[i]; i++;
  }
  for (let j = rings.length - 1; j >= 0; j--) { const q = rings[j]; q[2] += (q[3] - q[2]) * .25 + .3; if (--q[4] <= 0) rings.splice(j, 1); }
}

export function drawFx(ctx, cs, ox = 0, oy = 0) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = 0; i < n; i++) {
    const a = life[i] / life0[i], k = kind[i];
    ctx.globalAlpha = k === 0 || k === 6 ? Math.min(1, a * 1.5) : k >= 1 && k <= 3 ? a * .6 : Math.min(1, a * 2);
    ctx.fillStyle = col[i];
    if (k === 1) { ctx.strokeStyle = col[i]; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc((fpx[i] - ox) * cs, (fpy[i] - oy) * cs, size[i] * cs * .7, 0, 6.283); ctx.stroke(); }
    else if (k === 6) { ctx.beginPath(); ctx.arc((fpx[i] - ox) * cs, (fpy[i] - oy) * cs, size[i] * cs * (1.4 - a * .5), 0, 6.283); ctx.fill(); }
    else { const s = Math.max(1.5, size[i] * cs * (k === 2 || k === 3 ? 1.2 - a * .2 : .6)); ctx.fillRect((fpx[i] - ox) * cs - s / 2, (fpy[i] - oy) * cs - s / 2, s, s); }
  }
  ctx.strokeStyle = '#ffe9a8';
  for (const q of rings) { ctx.globalAlpha = q[4] / 18; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc((q[0] - ox) * cs, (q[1] - oy) * cs, q[2] * cs, 0, 6.283); ctx.stroke(); }
  ctx.globalAlpha = 1;
}
export const clearFx = () => { n = 0; rings.length = 0; };
