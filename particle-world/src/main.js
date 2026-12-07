// main.js — chargement des données, interface, boucle de jeu.
import { G, M, T, SIM, FLAGS, PRESETS, WORLD, CAM, applyPreset, initMaterials, resizeWorld, remapWorld, clearWorld, setCell } from './world.js';
import { P, ACTIONS, handleKey, releaseKeys, setKey, updatePlayer, drawPlayer, spawnPlayer, surfaceY } from './player.js';
import { SIZES, generate, randomSeed } from './worldgen.js';
import { initReactions, react } from './reactionEngine.js';
import { step } from './simulation.js';
import { initRenderer, render, view } from './particleRenderer.js';
import { TOOLS, state, applyTool } from './tools.js';
import { clearFx, setFxQuality } from './fx.js';
import { saveSlot, loadSlot, hasSlot, exportFile, importFile, saveSettings, loadSettings } from './storage.js';

const $ = id => document.getElementById(id);
const CATS = [['base', 'Base'], ['construction', 'Construction'], ['liquides', 'Liquides'], ['gaz', 'Gaz'], ['explosif', 'Explosifs'], ['chimie', 'Chimie'], ['naturel', 'Nature'], ['vivant', 'Vivant'], ['special', 'Spécial'], ['sources', 'Sources'], ['derive', 'Dérivés']];
const TOOL_UI = { pinceau: ['🖌️', 'Pinceau'], gomme: ['🧽', 'Gomme'], pipette: ['💧', 'Pipette'], deplacer: ['✋', 'Déplacer'], vue: ['🔍', 'Vue'], chaleur: ['🔥', 'Chaleur'], froid: ['❄️', 'Froid'], vent: ['🌬️', 'Vent'] };

async function loadData() {
  if (window.__PW_DATA__) return window.__PW_DATA__;
  const [materials, reactions] = await Promise.all(['materials', 'reactions'].map(n => fetch(`src/data/${n}.json`).then(r => r.json())));
  return { materials, reactions };
}

let CS = 4, lastCS = 0, paused = false, speed = 1, vwCur = 0, vhCur = 0;
const stage = $('stage'), world = $('world'), cvs = [$('cv'), $('glow'), $('fx')];

// ---- caméra : la grille peut être plus grande que l'écran ; on n'affiche (et ne simule) que la fenêtre utile ----
const stageSize = () => [stage.clientWidth - 12, stage.clientHeight - 12];
function clampCam() {
  CAM.x = Math.max(0, Math.min(G.W - CAM.vw, CAM.x)); CAM.y = Math.max(0, Math.min(G.H - CAM.vh, CAM.y));
}
function setupView(force) { // recalcule la taille de la fenêtre selon le zoom (CAM.cs) et reconfigure le rendu si besoin
  const [cw, ch] = stageSize(); if (cw < 80 || ch < 80) return;
  const minCS = Math.max(cw / G.W, ch / G.H, 0.25, Math.min(CAM.base || 99, Math.sqrt(cw * ch / 280000))); // on ne rend jamais plus de ~280 000 cellules à l'écran
  CAM.cs = Math.max(minCS, Math.min(24, CAM.cs));
  const vw = Math.min(G.W, Math.ceil(cw / CAM.cs)), vh = Math.min(G.H, Math.ceil(ch / CAM.cs));
  if (force || vw !== vwCur || vh !== vhCur || CS !== CAM.cs) {
    vwCur = vw; vhCur = vh; CS = CAM.cs; CAM.vw = vw; CAM.vh = vh;
    initRenderer(cvs, vw, vh, CS);
    world.style.width = vw * CS + 'px'; world.style.height = vh * CS + 'px';
  }
  CAM.vw = vw; CAM.vh = vh; clampCam(); updateZoomLabel();
}
function updateZoomLabel() { const b = $('zreset'); if (b) b.textContent = `🔍 ×${(CAM.cs / CAM.base).toFixed(1).replace('.0', '')}`; }
function layout() {
  const [cw, ch] = stageSize(); if (cw < 80 || ch < 80) return;
  if (!WORLD.on) { // bac à sable : la grille épouse l'écran
    const ncs = Math.max(1.5, Math.round(Math.sqrt(cw * ch / SIM.cells) * 2) / 2);
    const w = Math.floor(cw / ncs), h = Math.floor(ch / ncs);
    if (w !== G.W || h !== G.H || ncs !== lastCS) {
      if (G.type && ncs !== lastCS) remapWorld(w, h); else resizeWorld(w, h);
      lastCS = ncs; CAM.base = CAM.cs = ncs; CAM.x = CAM.y = 0;
    }
  } else if (!CAM.base) CAM.base = CAM.cs;
  setupView(true);
}
function zoomAt(cx, cy, f) { // zoom centré sur un point de l'écran (la cellule sous le doigt reste en place)
  const r = fxc.getBoundingClientRect(), wx = CAM.x + (cx - r.left) / CAM.cs, wy = CAM.y + (cy - r.top) / CAM.cs;
  CAM.cs *= f; setupView(); const cs = CAM.cs; CAM.x = wx - (cx - r.left) / cs; CAM.y = wy - (cy - r.top) / cs; clampCam();
}
function panBy(dxPx, dyPx) { CAM.x -= dxPx / CAM.cs; CAM.y -= dyPx / CAM.cs; clampCam(); }
function centerCam(x, y) { CAM.x = x - CAM.vw / 2; CAM.y = y - CAM.vh / 2; clampCam(); }
// région simulée : en monde, uniquement autour de la caméra (budget de cellules lié au réglage de réalisme)
function simRegion() {
  if (!WORLD.on) return [0, 0, G.W, G.H];
  const m = 20; let x0 = Math.floor(CAM.x) - m, y0 = Math.floor(CAM.y) - m, x1 = x0 + CAM.vw + 2 * m, y1 = y0 + CAM.vh + 2 * m;
  const area = (x1 - x0) * (y1 - y0), budget = Math.max(40000, SIM.cells * 1.3);
  if (area > budget) { const f = Math.sqrt(budget / area), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) * f / 2, hh = (y1 - y0) * f / 2; x0 = Math.floor(cx - hw); x1 = Math.ceil(cx + hw); y0 = Math.floor(cy - hh); y1 = Math.ceil(cy + hh); }
  return [Math.max(0, x0), Math.max(0, y0), Math.min(G.W, x1), Math.min(G.H, y1)];
}

function buildUI() {
  const cats = $('cats'), mats = $('mats'), tools = $('tools');
  let curCat = 'base';
  const swatch = m => `<span class="sw" style="background:rgb(${M.list[m].color.join(',')})"></span>`;
  const showMats = () => {
    mats.innerHTML = '';
    M.list.forEach((d, i) => {
      if (!i || d.cat !== curCat) return;
      const b = document.createElement('button'); b.className = 'chip' + (state.material === i ? ' on' : ''); b.dataset.m = i;
      b.innerHTML = swatch(i) + d.name; b.onclick = () => selectMaterial(i); mats.appendChild(b);
    });
  };
  window.selectMaterial = i => {
    state.material = i; if (state.tool !== 'pinceau') setTool('pinceau');
    const c = M.list[i].cat; if (c !== curCat) { curCat = c; [...cats.children].forEach(b => b.classList.toggle('on', b.dataset.c === c)); }
    showMats();
  };
  CATS.forEach(([c, label]) => {
    const b = document.createElement('button'); b.className = 'tab' + (c === curCat ? ' on' : ''); b.dataset.c = c; b.textContent = label;
    b.onclick = () => { curCat = c; [...cats.children].forEach(x => x.classList.toggle('on', x === b)); showMats(); }; cats.appendChild(b);
  });
  TOOLS.forEach(t => {
    const b = document.createElement('button'); b.className = 'tool' + (t === state.tool ? ' on' : ''); b.dataset.t = t; b.title = TOOL_UI[t][1];
    b.innerHTML = `<span>${TOOL_UI[t][0]}</span><small>${TOOL_UI[t][1]}</small>`; b.onclick = () => setTool(t); tools.appendChild(b);
  });
  showMats();
  $('size').oninput = e => { state.size = +e.target.value; };
  $('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? '▶' : '⏸'; };
  document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => { speed = +b.dataset.speed; document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b)); });
  $('night').onclick = () => { view.night = !view.night; $('night').classList.toggle('on', view.night); };
  $('reset').onclick = () => { clearWorld(); clearFx(); };
  buildPanel();
}

// ---- panneau Réalisme / monde ----
function buildPanel() {
  const panel = $('panel'), msg = t => { $('msg').textContent = t; };
  const refresh = () => {
    document.querySelectorAll('#presets .btn').forEach(b => b.classList.toggle('on', b.dataset.p === SIM.preset));
    $('presetHint').textContent = PRESETS[SIM.preset] ? `Préréglage « ${PRESETS[SIM.preset].label} » : ${PRESETS[SIM.preset].cells.toLocaleString('fr')} cellules.` : 'Réglage personnalisé.';
    FLAGS.forEach(([k]) => { $('f_' + k).checked = !!SIM[k]; });
    $('res').value = SIM.cells; $('resVal').textContent = SIM.cells.toLocaleString('fr') + ' cellules';
    $('vmax').value = SIM.vmax; $('vmaxVal').textContent = SIM.vmax; $('glowChk').checked = SIM.glow;
  };
  const changed = relayout => { SIM.preset = 'perso'; saveSettings(); refresh(); if (relayout) layout(); };
  for (const [k, p] of Object.entries(PRESETS)) {
    const b = document.createElement('button'); b.className = 'btn'; b.dataset.p = k; b.textContent = p.label;
    b.onclick = () => { applyPreset(k); saveSettings(); refresh(); layout(); }; $('presets').appendChild(b);
  }
  FLAGS.forEach(([k, label]) => {
    const l = document.createElement('label'); l.className = 'flag'; l.innerHTML = `<input type="checkbox" id="f_${k}"> ${label}`;
    l.firstChild.onchange = e => { SIM[k] = e.target.checked; changed(false); }; $('flags').appendChild(l);
  });
  $('res').onchange = e => { SIM.cells = +e.target.value; changed(true); };
  $('res').oninput = e => { $('resVal').textContent = (+e.target.value).toLocaleString('fr') + ' cellules'; };
  $('vmax').oninput = e => { SIM.vmax = +e.target.value; changed(false); };
  $('glowChk').onchange = e => { SIM.glow = e.target.checked; changed(false); };
  for (let n = 1; n <= 3; n++) {
    const sv = document.createElement('button'), ld = document.createElement('button'); sv.className = ld.className = 'btn';
    sv.textContent = `💾 Sauver ${n}`; ld.textContent = hasSlot(n) ? `📂 Charger ${n}` : `📂 Charger ${n} (vide)`;
    sv.onclick = () => { msg(saveSlot(n) ? `Monde sauvegardé dans l'emplacement ${n}.` : "Sauvegarde impossible (stockage du navigateur indisponible ou plein)."); ld.textContent = `📂 Charger ${n}`; };
    ld.onclick = () => { if (loadSlot(n)) { clearFx(); msg(`Emplacement ${n} chargé.`); } else msg(`Emplacement ${n} vide.`); };
    $('slots').append(sv, ld);
  }
  $('export').onclick = () => { exportFile(); msg('Fichier exporté.'); };
  $('import').onclick = () => $('file').click();
  $('file').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { await importFile(f); clearFx(); msg('Monde importé.'); } catch { msg("Fichier invalide."); } e.target.value = ''; };
  $('settings').onclick = () => { refresh(); panel.classList.add('open'); };
  $('close').onclick = () => panel.classList.remove('open');
  panel.onclick = e => { if (e.target === panel) panel.classList.remove('open'); };
}
function setTool(t) { state.tool = t; P.use = false; refreshModes(); }
// en mode explorateur : soit le pointeur utilise l'outil du bonhomme (P.use), soit un outil de création (pinceau, gomme…)
function refreshModes() {
  document.querySelectorAll('#tools .tool').forEach(b => b.classList.toggle('on', !(P.on && P.use) && b.dataset.t === state.tool));
  [...$('actions').children].forEach((b, i) => b.classList.toggle('on', P.on && P.use && i === P.tool));
}

// ---- mondes procéduraux, mode explorateur ----
function followCam() { // la caméra suit le bonhomme en douceur
  if (!P.use && state.tool === 'vue') return; // outil Vue : on déplace la caméra soi-même
  CAM.x += (P.x - CAM.vw / 2 - CAM.x) * 0.14; CAM.y += (P.y - 5 - CAM.vh / 2 - CAM.y) * 0.14; clampCam();
}
function setExplore(on) {
  P.on = on; P.firing = false; releaseKeys();
  $('explore').classList.toggle('on', on); $('actions').hidden = !on; $('ctl').hidden = !on || !matchMedia('(pointer:coarse)').matches; $('hp').hidden = !on;
  if (on) { setTool('pinceau'); P.use = true; refreshModes(); const x = Math.floor(CAM.x + CAM.vw / 2); spawnPlayer(x, surfaceY(x)); P.ax = x + 10; P.ay = surfaceY(x) - 6; CAM.x = P.x - CAM.vw / 2; CAM.y = P.y - CAM.vh / 2; clampCam(); }
}
function updateHp() {
  if (!P.on) return;
  $('hp').querySelector('span').textContent = P.burn > 0 ? '🔥 en feu' : P.stun > 0 ? '⚡ électrisé' : P.ragdoll > 0 ? '💫 déséquilibré' : P.air < 500 ? '🫧 manque d\'air' : '';
  refreshModes();
}
function buildWorldUI() {
  let size = 'moyenne', mode = 'nature'; const panel = $('wpanel'), hint = $('wsizeHint'), msg = t => { $('wmsg').textContent = t; };
  const showHint = () => { const s = SIZES[size]; hint.textContent = `${(s.w * s.h).toLocaleString('fr')} cellules au total. Seule la zone proche de la caméra est simulée.`; };
  for (const [k, s] of Object.entries(SIZES)) {
    const b = document.createElement('button'); b.className = 'btn' + (k === size ? ' on' : ''); b.dataset.k = k; b.innerHTML = `${s.label}<br><small>${s.w}×${s.h}</small>`;
    b.onclick = () => { size = k; document.querySelectorAll('#wsizes .btn').forEach(x => x.classList.toggle('on', x === b)); showHint(); }; $('wsizes').appendChild(b);
  }
  const MODES = { nature: ['🌿 Naturelle', 'Terrain réaliste : roches, terre, eau, lave et minerais à leur place. Pas de surprise.'], chaos: ['🎲 Chaotique', 'Comme le naturel, mais avec des poches de tous les matériaux disséminées (acide, nitro, sodium, uranium, trous noirs…) : réactions inattendues garanties.'] };
  for (const [k, [label]] of Object.entries(MODES)) {
    const b = document.createElement('button'); b.className = 'btn' + (k === mode ? ' on' : ''); b.textContent = label;
    b.onclick = () => { mode = k; document.querySelectorAll('#wmodes .btn').forEach(x => x.classList.toggle('on', x === b)); $('wmodeHint').textContent = MODES[k][1]; }; $('wmodes').appendChild(b);
  }
  $('wmodeHint').textContent = MODES[mode][1];
  showHint(); $('seed').value = randomSeed(); $('dice').onclick = () => { $('seed').value = randomSeed(); };
  ACTIONS.forEach(([ic, name], i) => {
    const b = document.createElement('button'); b.className = 'tool'; b.innerHTML = `<span>${ic}</span><small>${name}</small>`; b.onclick = () => { P.tool = i; P.use = true; refreshModes(); }; $('actions').appendChild(b);
  });
  for (const [id, key] of [['kl', 'left'], ['kr', 'right'], ['ku', 'up']]) {
    const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); setKey(key, 1); });
    for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => setKey(key, 0));
  }
  const build = async empty => {
    const seed = parseInt($('seed').value, 10) || randomSeed(); $('seed').value = seed;
    for (const id of ['wgen', 'wempty', 'wsand']) $(id).disabled = true;
    const wasExplore = P.on; if (wasExplore) setExplore(false);
    clearFx(); paused = true;
    try {
      msg('Génération…'); await new Promise(r => setTimeout(r, 30));
      const r = await generate(size, seed, (f, t) => msg(`${t} ${Math.round(f * 100)} %`), empty, mode);
      WORLD.on = true; CAM.base = CAM.cs = matchMedia('(pointer:coarse)').matches ? 3 : 4; CAM.x = CAM.y = 0; setupView(true);
      centerCam(r.x, r.y - 8); panel.classList.remove('open');
      if (!empty) { setExplore(true); spawnPlayer(r.x, r.y); P.ax = r.x + 12; P.ay = r.y - 6; followCam(); }
      msg('');
    } catch (e) { msg('Erreur de génération : ' + e.message); }
    for (const id of ['wgen', 'wempty', 'wsand']) $(id).disabled = false;
    paused = false; $('pause').textContent = '⏸';
  };
  $('wgen').onclick = () => build(false); $('wempty').onclick = () => build(true);
  $('wsand').onclick = () => { if (P.on) setExplore(false); WORLD.on = false; G.type = null; lastCS = 0; layout(); clearFx(); panel.classList.remove('open'); };
  $('worldBtn').onclick = () => panel.classList.add('open'); $('wclose').onclick = () => panel.classList.remove('open');
  panel.onclick = e => { if (e.target === panel) panel.classList.remove('open'); };
  $('explore').onclick = () => setExplore(!P.on);
  WORLD.onLoad = kind => { // après chargement d'une sauvegarde / import
    if (kind === 'sandbox') { lastCS = 0; layout(); }
    else if (kind === 'world') { CAM.base = CAM.cs = CAM.cs || 4; setupView(true); centerCam(G.W / 2, G.H * 0.4); }
    if (P.on) setExplore(true);
  };
}

// ---- entrées pointeur ----
let down = false, px = 0, py = 0, cx = 0, cy = 0;
const fxc = $('fx');
const pos = e => { const r = fxc.getBoundingClientRect(); return [Math.floor(CAM.ix + (e.clientX - r.left) / CAM.cs), Math.floor(CAM.iy + (e.clientY - r.top) / CAM.cs)]; };
const ptrs = new Map(); let panning = false, pinch = null;
const pinchState = () => { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
fxc.addEventListener('pointerdown', e => {
  fxc.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) { down = false; panning = false; P.firing = false; pinch = pinchState(); return; } // deux doigts : pincer pour zoomer / déplacer
  if (P.on) [P.ax, P.ay] = pos(e);
  if (P.on && P.use && e.button === 0) { P.firing = true; return; } // mode explorateur : le pointeur vise et utilise l'outil du bonhomme
  if (e.button === 1 || e.button === 2 || state.tool === 'vue') { panning = true; return; }
  down = true; [cx, cy] = pos(e); px = cx; py = cy; applyTool(cx, cy, px, py, window.selectMaterial); if (state.tool === 'pipette') down = false;
});
fxc.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId), ox = p ? p.x : e.clientX, oy = p ? p.y : e.clientY; if (p) { p.x = e.clientX; p.y = e.clientY; }
  if (pinch && ptrs.size >= 2) { const n = pinchState(); zoomAt(n.x, n.y, n.d / pinch.d); if (!P.on || !P.use) panBy(n.x - pinch.x, n.y - pinch.y); pinch = n; return; }
  if (P.on) { [P.ax, P.ay] = pos(e); if (P.use) return; }
  if (panning) { panBy(e.clientX - ox, e.clientY - oy); return; }
  if (down) [cx, cy] = pos(e);
});
const up = e => { ptrs.delete(e.pointerId); down = false; P.firing = false; if (ptrs.size < 2) pinch = null; if (!ptrs.size) panning = false; };
fxc.addEventListener('pointerup', up); fxc.addEventListener('pointercancel', up);
fxc.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
const stageCenter = () => { const r = stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
$('zin').onclick = () => zoomAt(...stageCenter(), 1.4); $('zout').onclick = () => zoomAt(...stageCenter(), 1 / 1.4); $('zreset').onclick = () => { CAM.cs = CAM.base; setupView(); };
fxc.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (P.on && handleKey(e, true)) { e.preventDefault(); return; }
  if (e.code === 'Space' || e.code === 'KeyP') { e.preventDefault(); $('pause').click(); }
});
addEventListener('keyup', e => { if (P.on) handleKey(e, false); });
addEventListener('blur', () => releaseKeys());

// ---- boucle ----
let last = performance.now(), acc = 0, ema = 16, hudT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const t0 = performance.now(), dt = Math.min(now - last, 50); last = now; acc += dt;
  if (down) { // interpole le pinceau entre deux positions pour des traits continus
    const n = state.tool === 'pinceau' || state.tool === 'gomme' || state.tool === 'chaleur' || state.tool === 'froid' ? Math.max(Math.abs(cx - px), Math.abs(cy - py), 1) : 1;
    for (let k = 1; k <= n; k++) applyTool(Math.round(px + (cx - px) * k / n), Math.round(py + (cy - py) * k / n), px, py, window.selectMaterial);
    px = cx; py = cy;
  }
  let reg = simRegion();
  if (!paused) {
    const ticks = Math.min(2, Math.floor(acc / 16.6)); acc -= ticks * 16.6; if (acc > 33) acc = 0;
    if (P.on) for (let s = 0; s < ticks; s++) updatePlayer(state.material);
    if (P.on) { followCam(); reg = simRegion(); }
    for (let s = 0, tot = ticks * speed; s < tot; s++) { step(reg[0], reg[1], reg[2], reg[3]); if (performance.now() - t0 > 30) break; }
  } else acc = 0;
  render(P.on ? drawPlayer : null);
  ema = ema * 0.95 + (performance.now() - t0) * 0.05; setFxQuality(SIM.fx * (ema > 30 ? 0.4 : ema > 20 ? 0.7 : 1));
  if (now - hudT > 500) {
    hudT = now; let n = 0; const ty = G.type; for (let y = reg[1]; y < reg[3]; y++) for (let x = reg[0], i = y * G.W + reg[0]; x < reg[2]; x++, i++) if (ty[i]) n++;
    $('hud').textContent = `${n} particules · ${ema.toFixed(1)} ms` + (WORLD.on ? ` · monde ${G.W}×${G.H}` : '');
    updateHp();
  }
}

(async () => {
  const data = await loadData();
  initMaterials(data.materials); initReactions(data.reactions);
  loadSettings(matchMedia('(pointer:coarse)').matches ? 'normal' : 'realiste');
  buildUI(); buildWorldUI(); layout();
  new ResizeObserver(() => { clearTimeout(layout.t); layout.t = setTimeout(layout, 150); }).observe(stage);
  window.__pw = { P, CAM, WORLD, generate, setExplore, zoomAt, simRegion, react, G, M, T, SIM, applyPreset, step, state, setTool, setCell, layout }; // accès pour les tests / la console
  requestAnimationFrame(frame);
})();
