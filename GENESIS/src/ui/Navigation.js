/** Navigation permanente (6 sections) + barre de ressources toujours visible + rafraîchissement des vues. */
import { fmt, fmtRate, cacheHtml } from './UIKit.js';

export const SECTIONS = [
  { id: 'lab', label: 'Laboratoire', short: 'Labo', icon: '🧪' }, { id: 'genetics', label: 'Génétique', icon: '🧬' },
  { id: 'squad', label: 'Escouade', icon: '👥' }, { id: 'dungeons', label: 'Donjons', icon: '🗺️' },
  { id: 'collection', label: 'Collection', icon: '📚' }, { id: 'fusion', label: 'Fusion', icon: '🔀' }, { id: 'ateliers', label: 'Ateliers', icon: '☣️' }, { id: 'upgrades', label: 'Améliorations', short: 'Études', icon: '🔬' }
];

export class Navigation {
  constructor(game, views, renderer) {
    this.game = game; this.views = views; this.renderer = renderer;
    this.current = 'lab'; this.pending = null; this.liveT = 0;
  }

  mount() {
    const g = this.game;
    document.getElementById('nav').innerHTML = SECTIONS.map((s) => `<button class="nav-btn" data-section="${s.id}"><span>${s.icon}</span><b><i class="full">${s.label}</i><i class="short">${s.short || s.label}</i></b></button>`).join('');
    document.getElementById('nav').addEventListener('click', (e) => { const b = e.target.closest('[data-section]'); if (b) this.go(b.dataset.section); });
    document.getElementById('resources').innerHTML = g.config.resources.filter((r) => r.header).map((r) =>
      `<div class="res" data-res="${r.id}" title="${r.name}"><span class="ico">${r.icon}</span><div><b class="amt">0</b><small class="rate"></small></div><em>${r.name}</em></div>`).join('');
    // Ne jamais redessiner pendant qu'un bouton de souris/doigt est enfoncé (sinon le clic est perdu)
    this.pressed = false;
    document.addEventListener('pointerdown', () => { this.pressed = true; this.pressedAt = Date.now(); }, true);
    const release = () => { setTimeout(() => { this.pressed = false; }, 0); };
    for (const t of ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'mouseup', 'dragend', 'contextmenu']) document.addEventListener(t, release, true);
    window.addEventListener('blur', release); document.addEventListener('visibilitychange', release);
    for (const v of Object.values(this.views)) { const r = document.getElementById('view-' + v.id); cacheHtml(r); v.mount(r); }
    const ev = ['resources:changed', 'buildings:changed', 'genetics:changed', 'creature:changed', 'squad:changed', 'research:changed', 'incubator:changed', 'dungeon:changed', 'state:loaded', 'species:unlocked'];
    ev.forEach((e) => g.bus.on(e, () => this.schedule()));
    g.bus.on('tick', () => { this.updateHeader(); this.liveT += 0.25; if (this.liveT >= 1) { this.liveT = 0; if (this.views[this.current].live) this.schedule(); } });
    this.go(this.current);
  }

  go(id) {
    this.current = id;
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + id));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.section === id));
    this.refresh();
    this.game.bus.emit('ui:view', { id });
  }

  schedule() { if (this.pending) return; this.pending = setTimeout(() => { this.pending = null; if (this.pressed && Date.now() - this.pressedAt < 700) return this.schedule(); this.refresh(); }, 150); }

  refresh() {
    this.updateHeader();
    const v = this.views[this.current];
    if (v.busy?.()) return;   // ex. maintien « Nourrir » : ne pas remplacer le bouton tenu
    try { v.render(); } catch (err) { console.error(`[UI] ${v.id}`, err); }
    this.renderer?.renderAll(document.getElementById('view-' + this.current));
  }

  updateHeader() {
    const rates = this.game.resources.getRates();
    document.querySelectorAll('#resources .res').forEach((el) => {
      const id = el.dataset.res;
      el.querySelector('.amt').textContent = fmt(this.game.resources.get(id));
      const n = rates[id]?.net || 0;
      el.querySelector('.rate').textContent = n ? (n > 0 ? '+' : '') + fmtRate(n) : '';
    });
  }
}
