import { Perf } from '../core/Perf.js';
/**
 * Rendu visuel modulaire des créatures par COUCHES superposées automatiquement :
 *   effects_back → body → structure → limbs → organs → senses → instinct → effects_front
 * (ordre : config.render.layerOrder). Le corps vient de l'espèce (par stade + variante),
 * chaque couche d'emplacement vient du gène installé (genes.json -> render), les effets de gènes/stades s'ajoutent.
 * Sans sprite (ou sprite introuvable) => placeholder géométrique, sans erreur.
 *
 * Deux étapes :
 *   1. resolveCreatureLayers / resolveEnemyLayers : données -> liste de couches (pure, testable sous Node)
 *   2. drawLayers : dessine la liste sur un contexte Canvas 2D (portraits DOM ET textures Phaser)
 */

// ---------- Utilitaires ----------
function normSprite(s, tokens) {
  if (!s) return null;
  const o = typeof s === 'string' ? { src: s } : { ...s };
  if (!o.src) return null;
  o.src = o.src.replace(/\{(\w+)\}/g, (m, k) => tokens[k] ?? m);
  return o;
}

const merge = (...objs) => Object.assign({}, ...objs.filter(Boolean));

function makeLayer(id, desc, { tokens, size, placeholder, offset = { x: 0, y: 0 }, bodySize }) {
  desc = desc || {};
  const off = desc.offset || { x: 0, y: 0 };
  return {
    id,
    sprite: normSprite(desc.sprite, tokens),
    w: desc.width ?? size.width, h: desc.height ?? size.height,
    ax: desc.anchor?.x ?? 0.5, ay: desc.anchor?.y ?? 0.5,
    ox: (offset.x || 0) + (off.x || 0), oy: (offset.y || 0) + (off.y || 0),
    placeholder: placeholder ? { ...placeholder } : null,
    bodySize,
    animated: desc.effect?.type || null,
    alpha: desc.alpha ?? 1
  };
}

/** Couches d'une créature (corps + gènes + effets), triées par config.render.layerOrder. */
export function resolveCreatureLayers(game, creature, { stage = creature.stage, genesOverride = null } = {}) {
  const { data, state } = game;
  const cfg = data.config, rcfg = cfg.render;
  const sp = data.species[creature.speciesId];
  const vis = sp.visual || {};
  const stageVis = vis.stages?.[stage] || vis.stages?.larva || {};
  const scale = stageVis.scale ?? 1;
  const size = merge(rcfg.defaultSize, vis.size);
  const tokens = { species: sp.id, stage, variant: creature.variant };
  const variant = vis.variants?.[creature.variant] || {};
  const slotOffsets = merge(vis.slotOffsets, stageVis.slotOffsets);
  const layers = [];

  const bodyDesc = merge(stageVis.layers?.body, variant.body);
  const bodyPh = merge({ shape: 'circle', color: '#00e5ff' }, vis.placeholder, stageVis.layers?.body?.placeholder);
  layers.push(makeLayer('body', merge(bodyDesc, { anchor: bodyDesc.anchor ?? vis.anchor }), { tokens, size, placeholder: bodyPh, bodySize: size }));

  for (const lid of ['effects_back', 'effects_front']) {
    const d = stageVis.layers?.[lid];
    if (d) layers.push(makeLayer(lid, d, { tokens, size, placeholder: d.placeholder, bodySize: size }));
  }

  const genes = genesOverride || creature.genes;
  for (const slot of cfg.geneSlots) {
    const inst = state.getGeneInstance(genes[slot.id]);
    const def = inst && data.genes[inst.id];
    if (!def) continue;
    const r = merge(def.render, def.render?.perSpecies?.[sp.id]);
    const gTokens = { ...tokens, gene: def.id, id: def.id };
    const ph = merge(rcfg.slotPlaceholders[slot.id], r.placeholder);
    const phOffset = ph.offset ? { x: ph.offset.x * size.width, y: ph.offset.y * size.height } : { x: 0, y: 0 };
    const so = slotOffsets[slot.id] || { x: 0, y: 0 };
    layers.push(makeLayer(slot.id, r, { tokens: gTokens, size, placeholder: ph, offset: { x: so.x + phOffset.x, y: so.y + phOffset.y }, bodySize: size }));
    if (r.bodyAlpha) for (const L of layers) if (L.id === 'body') { L.alpha = r.bodyAlpha; if (L.placeholder) L.placeholder.alpha = r.bodyAlpha; }
    if (r.effect) {
      layers.push(makeLayer('effects_back', { sprite: r.effect.sprite, effect: r.effect, width: r.effect.width, height: r.effect.height }, {
        tokens: gTokens, size, bodySize: size,
        placeholder: { shape: 'glow', color: r.effect.color || ph.color, scale: 1.4, alpha: 0.55, pulse: r.effect.type === 'pulse' }
      }));
    }
  }

  const nMut = creature.mutations?.length || 0;
  if (nMut) layers.push(makeLayer('effects_back', {}, { tokens, size, bodySize: size, placeholder: { shape: 'glow', color: '#ff2d95', scale: 1.1 + nMut * 0.12, alpha: Math.min(0.5, 0.15 + nMut * 0.08), pulse: true } }));
  const order = rcfg.layerOrder;
  layers.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return { scale, size, layers };
}

/** Couches d'un ennemi (corps seulement par défaut ; `visual.layers` accepte aussi des couches d'effets). */
export function resolveEnemyLayers(game, enemyDef) {
  const rcfg = game.data.config.render;
  const vis = enemyDef.visual || {};
  const size = merge(rcfg.defaultSize, vis.size);
  const tokens = { enemy: enemyDef.id, id: enemyDef.id };
  const layers = [];
  for (const [id, desc] of Object.entries(vis.layers || { body: {} })) {
    layers.push(makeLayer(id, desc, { tokens, size, bodySize: size, placeholder: id === 'body' ? merge({ shape: 'circle', color: '#ff5555' }, vis.placeholder, desc?.placeholder) : desc?.placeholder }));
  }
  layers.sort((a, b) => rcfg.layerOrder.indexOf(a.id) - rcfg.layerOrder.indexOf(b.id));
  return { scale: vis.scale ?? 1, size, layers };
}

/** Aperçu d'une espèce (sans gènes) pour la collection. */
export function resolveSpeciesLayers(game, speciesId, stage = 'larva') {
  return resolveCreatureLayers(game, { speciesId, stage, variant: 'default', genes: {} }, { stage });
}

// ---------- Dessin Canvas 2D ----------
function frameIndex(sprite, anim, t, defaultFps) {
  const a = sprite.anims?.[anim] || sprite.anims?.idle;
  if (!a) return 0;
  const frames = Array.isArray(a.frames) ? a.frames : Array.from({ length: a.frames.to - a.frames.from + 1 }, (_, i) => a.frames.from + i);
  const i = Math.floor(t * (a.fps || defaultFps));
  return frames[a.loop === false ? Math.min(i, frames.length - 1) : i % frames.length];
}

let STYLE = 'wire';
/** 'wire' = style fils (contours néon + filaments) ; 'solid' = formes pleines. Ne concerne que les placeholders. */
export const setRenderStyle = (m) => { STYLE = m === 'solid' ? 'solid' : 'wire'; };
export const getRenderStyle = () => STYLE;

function drawWire(ctx, shape, cx, cy, w, h, color, alpha, extra) {
  ctx.save();
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, Math.min(2.2, w * 0.05)); ctx.lineJoin = 'round';
  if (!Perf.low) { ctx.shadowColor = color; ctx.shadowBlur = 6; }
  const line = (a, b, c, d) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); };
  const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.globalAlpha = alpha * 0.12; ctx.fill(); ctx.globalAlpha = alpha; ctx.stroke(); };
  const bw = extra.bodyW ?? w;
  switch (shape) {
    case 'square': poly([[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]]); line(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2); line(cx + w / 2, cy - h / 2, cx - w / 2, cy + h / 2); ctx.strokeRect(cx - w / 4, cy - h / 4, w / 2, h / 2); break;
    case 'diamond': poly([[cx, cy - h / 2], [cx + w / 2, cy], [cx, cy + h / 2], [cx - w / 2, cy]]); line(cx, cy - h / 2, cx, cy + h / 2); line(cx - w / 2, cy, cx + w / 2, cy); break;
    case 'triangle': poly([[cx, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]]); line(cx, cy - h / 2, cx, cy + h / 2); break;
    case 'ring': ctx.beginPath(); ctx.arc(cx, cy, w / 2, 0, Math.PI * 2); ctx.stroke(); break;
    case 'pair': { const d = (extra.spread ?? 0.6) * bw; for (const s of [-1, 1]) { line(cx, cy, cx + s * d, cy); ctx.strokeRect(cx + s * d - w / 2, cy - h / 2, w, h); } break; }
    case 'eyes': { const d = (extra.spread ?? 0.22) * bw; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + s * d, cy, w / 2, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(cx + s * d, cy, Math.max(1, w / 6), 0, Math.PI * 2); ctx.fill(); } break; }
    default: // cercle "globe" en fils : contour + méridiens
      ctx.beginPath(); ctx.arc(cx, cy, w / 2, 0, Math.PI * 2); ctx.globalAlpha = alpha * 0.12; ctx.fill(); ctx.globalAlpha = alpha; ctx.stroke();
      for (const rot of [0, Math.PI / 3, -Math.PI / 3]) { ctx.beginPath(); ctx.ellipse(cx, cy, w / 2, w / 5, rot, 0, Math.PI * 2); ctx.stroke(); }
  }
  ctx.restore();
}

/** Formes supplémentaires (hex, spikes, web, cluster, legs, antennae, bolt) : tracé commun aux styles fils / plein. */
const EXTRA_SHAPES = new Set(['hex', 'spikes', 'web', 'cluster', 'legs', 'antennae', 'bolt']);
function drawExtra(ctx, shape, cx, cy, w, h, color, alpha, extra, wire) {
  ctx.save();
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, Math.min(2.2, w * 0.05)); ctx.lineJoin = 'round';
  if (wire && !Perf.low) { ctx.shadowColor = color; ctx.shadowBlur = 6; }
  const bw = extra.bodyW ?? w, r = w / 2;
  const path = (pts, close = true) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (close) ctx.closePath(); };
  const fillStroke = () => { ctx.globalAlpha = alpha * (wire ? 0.12 : 0.85); ctx.fill(); ctx.globalAlpha = alpha; ctx.stroke(); };
  const poly = (n, rad, rot = 0) => Array.from({ length: n }, (_, i) => [cx + Math.cos(rot + (i * Math.PI * 2) / n) * rad, cy + Math.sin(rot + (i * Math.PI * 2) / n) * rad]);
  const dot = (x, y, rr) => { ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill(); };
  switch (shape) {
    case 'hex': { const p = poly(6, r); path(p); fillStroke(); for (let i = 0; i < 3; i++) { path([p[i], p[i + 3]], false); ctx.stroke(); } break; }
    case 'spikes': { const pts = []; for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8 - Math.PI / 2, rad = i % 2 ? r * 0.6 : r * 1.05; pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]); } path(pts); fillStroke(); break; }
    case 'web': { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } ctx.stroke(); for (const k of [0.35, 0.68, 1]) { path(poly(8, r * k)); ctx.stroke(); } break; }
    case 'cluster': { const rr = r * 0.42; for (const [dx, dy, k] of [[0, -0.45, 1], [-0.5, 0.35, 0.9], [0.5, 0.35, 0.9], [0, 0.05, 0.6]]) { ctx.beginPath(); ctx.arc(cx + dx * r, cy + dy * r, rr * k, 0, Math.PI * 2); ctx.globalAlpha = alpha * (wire ? 0.15 : 0.85); ctx.fill(); ctx.globalAlpha = alpha; ctx.stroke(); } break; }
    case 'legs': { const d = (extra.spread ?? 0.55) * bw; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const y = (i - 1.5) * h * 0.28; path([[cx + s * d * 0.4, cy + y * 0.4], [cx + s * d * 0.9, cy + y - h * 0.15], [cx + s * d * 1.15, cy + y + h * 0.35]], false); ctx.stroke(); } break; }
    case 'antennae': { const d = (extra.spread ?? 0.22) * bw; for (const s of [-1, 1]) { path([[cx + s * d * 0.4, cy], [cx + s * d * 1.4, cy - h * 1.6]], false); ctx.stroke(); dot(cx + s * d * 1.4, cy - h * 1.6, Math.max(1.5, w * 0.3)); } break; }
    case 'bolt': path([[cx + r * 0.2, cy - r], [cx - r * 0.5, cy + r * 0.1], [cx, cy + r * 0.1], [cx - r * 0.2, cy + r], [cx + r * 0.5, cy - r * 0.15], [cx, cy - r * 0.15]]); fillStroke(); break;
    default: break;
  }
  ctx.restore();
}

export function drawShape(ctx, shape, cx, cy, w, h, color, alpha = 1, extra = {}) {
  if (EXTRA_SHAPES.has(shape)) return drawExtra(ctx, shape, cx, cy, w, h, color, alpha, extra, STYLE === 'wire');
  if (STYLE === 'wire' && shape !== 'glow') return drawWire(ctx, shape, cx, cy, w, h, color, alpha, extra);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color; ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, w * 0.08);
  const bw = extra.bodyW ?? w;
  switch (shape) {
    case 'square': ctx.fillRect(cx - w / 2, cy - h / 2, w, h); ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.strokeRect(cx - w / 2, cy - h / 2, w, h); break;
    case 'diamond': ctx.beginPath(); ctx.moveTo(cx, cy - h / 2); ctx.lineTo(cx + w / 2, cy); ctx.lineTo(cx, cy + h / 2); ctx.lineTo(cx - w / 2, cy); ctx.closePath(); ctx.fill(); break;
    case 'triangle': ctx.beginPath(); ctx.moveTo(cx, cy - h / 2); ctx.lineTo(cx + w / 2, cy + h / 2); ctx.lineTo(cx - w / 2, cy + h / 2); ctx.closePath(); ctx.fill(); break;
    case 'ring': ctx.beginPath(); ctx.arc(cx, cy, w / 2, 0, Math.PI * 2); ctx.stroke(); break;
    case 'pair': { const d = (extra.spread ?? 0.6) * bw; for (const s of [-1, 1]) ctx.fillRect(cx + s * d - w / 2, cy - h / 2, w, h); break; }
    case 'eyes': { const d = (extra.spread ?? 0.22) * bw; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + s * d, cy, w / 2, 0, Math.PI * 2); ctx.fill(); } break; }
    case 'glow': { const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w / 2); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, w / 2, 0, Math.PI * 2); ctx.fill(); break; }
    default: ctx.beginPath(); ctx.arc(cx, cy, w / 2, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
  }
  ctx.restore();
}

/**
 * Dessine une liste de couches centrée en (cx, cy).
 * opts : { assets, time (s, animations en boucle), animT (s, depuis le début de l'animation courante), anim, flip, mul, fps }
 */
export function drawLayers(ctx, spec, cx, cy, opts = {}) {
  const { assets, time = 0, animT = time, anim = 'idle', flip = false, mul = 1, fps = 8 } = opts;
  const S = spec.scale * mul;
  ctx.imageSmoothingEnabled = false;
  for (const L of spec.layers) {
    const w = L.w * S, h = L.h * S;
    const px = cx + (flip ? -L.ox : L.ox) * S, py = cy + L.oy * S;
    const asset = L.sprite && assets ? assets.get(L.sprite.src) : null;
    if (asset) {
      const img = asset.img, sp = L.sprite;
      ctx.globalAlpha = L.alpha ?? 1;
      const x = px - L.ax * w, y = py - L.ay * h;
      ctx.save();
      if (flip) { ctx.translate(px, 0); ctx.scale(-1, 1); ctx.translate(-px, 0); }
      if (sp.frameWidth) {
        const cols = Math.max(1, Math.floor(img.width / sp.frameWidth));
        const f = frameIndex(sp, anim, anim === 'idle' || anim === 'walk' ? time : animT, fps);
        ctx.drawImage(img, (f % cols) * sp.frameWidth, Math.floor(f / cols) * (sp.frameHeight || img.height), sp.frameWidth, sp.frameHeight || img.height, x, y, w, h);
      } else ctx.drawImage(img, x, y, w, h);
      ctx.restore(); ctx.globalAlpha = 1;
    } else if (L.placeholder) {
      const ph = L.placeholder;
      const bw = L.bodySize.width * S, bh = L.bodySize.height * S;
      const pw = L.id === 'body' ? w : bw * (ph.scale ?? 1);
      const phh = L.id === 'body' ? h : bh * (ph.scale ?? 1);
      const alpha = (ph.alpha ?? 1) * (ph.pulse ? 0.6 + 0.4 * Math.sin(time * 4) : 1);
      drawShape(ctx, ph.shape || 'circle', px, py, pw, phh, ph.color || '#fff', alpha, { spread: ph.spread, bodyW: bw });
    }
  }
}

// ---------- Portraits DOM (canvas.portrait[data-portrait]) ----------
export class CreatureRenderer {
  constructor(game, assets) { this.game = game; this.assets = assets; this.timer = null; }

  /** Dessine un canvas selon ses attributs data-portrait ("creature"|"species"|"enemy") et data-id. */
  renderCanvas(canvas, t = performance.now() / 1000) {
    const { game } = this;
    const kind = canvas.dataset.portrait, id = canvas.dataset.id;
    let spec = null;
    try {
      if (kind === 'creature') { const c = game.state.getCreature(id); if (c) spec = resolveCreatureLayers(game, c); }
      else if (kind === 'species') spec = resolveSpeciesLayers(game, id, canvas.dataset.stage || 'larva');
      else if (kind === 'enemy') { const e = game.data.enemies[id]; if (e) spec = resolveEnemyLayers(game, e); }
    } catch (err) { console.warn('[Renderer]', err); }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!spec) return;
    const body = Math.max(spec.size.width, spec.size.height);
    const mul = canvas.width / (body * 1.4 * 2.2);
    drawLayers(ctx, spec, canvas.width / 2, canvas.height / 2, { assets: this.assets, time: t, mul, fps: game.data.config.render.animFps });
  }

  /** Ne dessine que les portraits réellement visibles (vue active, dans l'écran) : les onglets cachés ne coûtent rien. */
  renderAll(root = document) {
    const vh = window.innerHeight;
    root.querySelectorAll('canvas[data-portrait]').forEach((c) => {
      if (!c.isConnected || c.offsetParent === null) return;
      const r = c.getBoundingClientRect();
      if (r.bottom < -40 || r.top > vh + 40) return;
      this.renderCanvas(c);
    });
  }

  /** Anime les portraits visibles (sprites animés, effets pulsants) ; cadence réduite en mode économe. */
  startLoop(getRoot = () => document) {
    if (this.timer) return;
    const loop = () => { this.timer = setTimeout(loop, Perf.portraitMs); if (!document.hidden) this.renderAll(getRoot()); };
    loop();
  }
}
