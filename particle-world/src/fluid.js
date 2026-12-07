// fluid.js — vases communicants : les surfaces d'un même volume de liquide se mettent de niveau.
// On repère chaque volume connecté (BFS), on cherche sa surface la plus haute et la plus basse,
// et on transfère des cellules de l'une à l'autre (la masse est conservée).
import { G, T, LIQUID, rnd, swap } from './world.js';

let seen = null, bfsQ = null, stamp = 0;

export function levelLiquids(rx0 = 0, ry0 = 0, rx1 = G.W, ry1 = G.H) {
  const { W, H, type } = G, size = W * H;
  if (!seen || seen.length !== size) { seen = new Int32Array(size); bfsQ = new Int32Array(size); stamp = 0; }
  stamp++;
  const st = T.state;
  for (let sy = ry0; sy < ry1; sy++) for (let sx = rx0; sx < rx1; sx++) {
    const s = sy * W + sx; if (st[type[s]] !== LIQUID || seen[s] === stamp) continue;
    let head = 0, tail = 0, minY = H, maxY = -1, donor = -1, recv = -1, nMin = 0, nMax = 0;
    bfsQ[tail++] = s; seen[s] = stamp;
    while (head < tail) {
      const i = bfsQ[head++], x = i % W, y = (i / W) | 0;
      if (y > 0 && type[i - W] === 0) { // cellule de surface (rien au-dessus)
        if (y < minY) { minY = y; donor = i; nMin = 1; } else if (y === minY && rnd() % ++nMin === 0) donor = i;
        if (y > maxY) { maxY = y; recv = i; nMax = 1; } else if (y === maxY && rnd() % ++nMax === 0) recv = i;
      }
      let j;
      if (y > ry0 && !(seen[j = i - W] === stamp) && st[type[j]] === LIQUID) { seen[j] = stamp; bfsQ[tail++] = j; }
      if (y < ry1 - 1 && !(seen[j = i + W] === stamp) && st[type[j]] === LIQUID) { seen[j] = stamp; bfsQ[tail++] = j; }
      if (x > rx0 && !(seen[j = i - 1] === stamp) && st[type[j]] === LIQUID) { seen[j] = stamp; bfsQ[tail++] = j; }
      if (x < rx1 - 1 && !(seen[j = i + 1] === stamp) && st[type[j]] === LIQUID) { seen[j] = stamp; bfsQ[tail++] = j; }
    }
    const diff = maxY - minY;
    if (diff >= 2 && donor >= 0 && recv >= 0 && tail > 8) {
      let dy = minY, ry = maxY;
      for (let k = 0, n = Math.min(6, 1 + (diff >> 1)); k < n; k++) {
        const dst = recv - W;
        if (type[dst] !== 0 || st[type[donor]] !== LIQUID || donor === dst) break;
        swap(donor, dst); // une cellule passe de la surface la plus haute à la plus basse
        dy++; ry--; recv = dst; donor += W;
        if (ry - dy < 2 || st[type[donor]] !== LIQUID) break;
      }
    }
  }
}
