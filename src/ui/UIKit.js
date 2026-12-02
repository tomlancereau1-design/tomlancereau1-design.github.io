/** Petits utilitaires d'interface partagés (échappement HTML, formats, modales, toasts, portraits). */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(n) {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.floor(n + 1e-9));
}
export const fmtRate = (n) => (Math.abs(n) < 10 ? n.toFixed(2) : fmt(n)) + '/s';
export function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : m ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

/** HTML d'un coût { dna: 10 } avec mise en rouge des ressources manquantes. */
export function costHtml(game, cost = {}, mult = 1) {
  const parts = Object.entries(cost).map(([id, n]) => {
    const d = game.resources.getDef(id);
    const lack = game.resources.get(id) + 1e-9 < n * mult;
    return `<span class="cost ${lack ? 'lack' : ''}" title="${esc(d?.name || id)}">${d?.icon || ''} ${fmt(n * mult)}</span>`;
  });
  return parts.join(' ') || '<span class="cost">Gratuit</span>';
}

export const portrait = (kind, id, { stage = '', size = 96 } = {}) =>
  `<canvas class="portrait" data-portrait="${kind}" data-id="${esc(id)}" ${stage ? `data-stage="${stage}"` : ''} width="${size}" height="${size}"></canvas>`;

export function statsText(game, stats = {}) {
  return Object.entries(stats).map(([k, m]) => {
    const name = game.data.config.stats.find((s) => s.id === k)?.short || k;
    return [m.add ? `${m.add > 0 ? '+' : ''}${m.add} ${name}` : '', m.pct ? `${m.pct > 0 ? '+' : ''}${Math.round(m.pct * 100)}% ${name}` : ''].filter(Boolean).join(' ');
  }).join(', ');
}

export function statsTable(game, c) {
  return `<table class="stats">${game.data.config.stats.map((s) => `<tr><td>${s.name}</td><td>${c.stats[s.id]}</td></tr>`).join('')}</table>`;
}

export function toast(msg, type = 'info') {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast ' + type; t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

/** Ouvre une modale. `buttons` : [{ label, cls, onClick(close) }]. Renvoie { el, close }. */
export function modal({ title, html, buttons = [{ label: 'Fermer' }], wide = false }) {
  const el = document.createElement('div');
  el.className = 'modal-overlay';
  el.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><h2>${esc(title)}</h2><div class="modal-body">${html}</div><div class="modal-actions"></div></div>`;
  const close = () => el.remove();
  const actions = el.querySelector('.modal-actions');
  buttons.forEach((b) => {
    const btn = document.createElement('button');
    btn.className = 'btn ' + (b.cls || ''); btn.textContent = b.label;
    btn.onclick = () => (b.onClick ? b.onClick(close, el) : close());
    actions.appendChild(btn);
  });
  document.body.appendChild(el);
  return { el, close };
}

export const resultToast = (r, okMsg) => toast(r.ok ? okMsg : r.reason || 'Action impossible', r.ok ? 'ok' : 'err');

/**
 * Évite de reconstruire le DOM quand le HTML est identique : sans cela, un bouton remplacé entre
 * l'appui et le relâchement de la souris ne reçoit pas le clic (bug "il faut cliquer plusieurs fois").
 */
export function cacheHtml(el) {
  const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  let last;
  Object.defineProperty(el, 'innerHTML', { configurable: true, get() { return d.get.call(this); }, set(v) { if (v === last) return; last = v; d.set.call(this, v); } });
  return el;
}
