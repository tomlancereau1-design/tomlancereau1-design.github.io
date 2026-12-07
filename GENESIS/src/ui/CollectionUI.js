import { esc, fmt, fmtTime, costHtml, portrait, resultToast, modal } from './UIKit.js';

/** Section Collection : espèces (déblocage, incubateur / œufs) et créatures possédées (renommer, nourrir, évoluer). */
export class CollectionUI {
  constructor(game, ui) { this.id = 'collection'; this.game = game; this.ui = ui; this.live = true; this.sub = 'creatures'; this.sel = new Set(); }

  busy() { return !!this.feed; }

  mount(root) {
    this.root = root;
    root.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-act=feed]'); if (!b || e.button !== 0) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch { /* ignoré */ }   // garantit le pointerup sur le bouton (tactile)
      this.startFeed(b.dataset.id);
    });
    root.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-act=feed]')) e.preventDefault(); });
    for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'mouseup', 'lostpointercapture']) document.addEventListener(ev, () => this.stopFeed(), true);
    window.addEventListener('blur', () => this.stopFeed()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.stopFeed(); });
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]'); if (!t) return;
      const g = this.game, d = t.dataset;
      if (d.act === 'sub') { this.sub = d.v; this.sel.clear(); }
      if (d.act === 'pickrec') { this.sel.has(d.id) ? this.sel.delete(d.id) : this.sel.add(d.id); }
      if (d.act === 'recycle' || d.act === 'recycleSel') {
        const ids = d.act === 'recycle' ? [d.id] : [...this.sel];
        if (!ids.length) { resultToast({ ok: false, reason: 'Aucune créature sélectionnée' }); return; }
        const gain = {}; for (const u of ids) { const c = g.state.getCreature(u); if (c) for (const [k, v] of Object.entries(g.evolution.recycleValue(c))) gain[k] = (gain[k] || 0) + v; }
        const txt = Object.entries(gain).map(([k, v]) => `${v} ${g.resources.getDef(k)?.name || k}`).join(', ');
        if (!confirm(`Recycler ${ids.length} créature(s) ? Vous récupérez : ${txt}. Action définitive (les gènes équipés sont conservés).`)) return;
        const r = g.evolution.recycle(ids); resultToast(r, r.ok ? `${r.count} créature(s) recyclée(s)` : ''); this.sel.clear();
      }
      if (d.act === 'unlock') resultToast(g.incubator.unlockSpecies(d.id), 'Espèce débloquée');
      if (d.act === 'incubate') resultToast(g.incubator.start(d.id), 'Incubation lancée');
      if (d.act === 'feed') { if (e.detail === 0) resultToast(g.evolution.feed(d.id), 'Créature nourrie'); else return; }
      if (d.act === 'evolve') resultToast(g.evolution.evolve(d.id), 'Évolution !');
      if (d.act === 'genes') { this.ui.views.genetics.sel = d.id; this.ui.nav.go('genetics'); return; }
      if (d.act === 'rename') {
        const c = g.state.getCreature(d.id); const n = prompt('Nouveau nom :', c.name);
        if (n && n.trim()) { c.name = n.trim().slice(0, 30); g.bus.emit('creature:changed', {}); }
      }
      this.ui.nav.refresh();
    });
  }

  /** Maintien du bouton Nourrir : nourrit en continu (de plus en plus vite), s'arrête au relâchement ou à court de biomasse. */
  startFeed(uid) {
    const g = this.game; this.stopFeed(true);
    const sum = { n: 0, levels: 0, reason: '' };
    const once = (times) => { const r = g.evolution.feed(uid, times); if (r.ok) { sum.n += times; sum.levels += r.levelsGained || 0; } else if (times > 1 && r.reason === 'Biomasse insuffisante') return once(1); else sum.reason = r.reason; return r.ok; };
    let ticks = 0, lastRefresh = 0; const started = Date.now();
    const step = () => {
      const times = Math.min(5, 1 + Math.floor(ticks / 6)); ticks++;
      if (!once(times)) return this.stopFeed();
      const now = Date.now(); if (now - lastRefresh > 200) { lastRefresh = now; this.liveCard(uid); }
      if (now - started > 20000) this.stopFeed();
    };
    step();
    this.feed = { timer: setInterval(step, 110), sum };
  }

  /** Met à jour la carte d'une créature sans la redessiner (le bouton enfoncé doit rester le même élément DOM). */
  liveCard(uid) {
    const g = this.game, c = g.state.getCreature(uid), cfg = g.config, el = this.root.querySelector(`[data-live="${uid}"]`);
    if (!c || !el) return;
    const st = c.stageDef(cfg), q = (k) => el.querySelector(`[data-k=${k}]`);
    q('lvl').textContent = `${g.data.species[c.speciesId].name} · ${st.name} · Niv ${c.level}/${st.maxLevel}`;
    q('bar').style.width = `${Math.min(100, c.xp / c.xpNeeded(cfg) * 100)}%`;
    q('xp').textContent = `XP ${fmt(c.xp)}/${fmt(c.xpNeeded(cfg))} · PV ${c.stats.hp} · ATQ ${c.stats.atk} · DÉF ${c.stats.def}`;
    this.ui.nav.updateHeader();
  }

  stopFeed(silent) {
    const f = this.feed; if (!f) return; this.feed = null; clearInterval(f.timer);
    this.ui.nav.refresh();
    if (silent || !f.sum.n) { if (!silent && f.sum.reason) resultToast({ ok: false, reason: f.sum.reason }); return; }
    resultToast({ ok: true }, `Nourri ×${f.sum.n}${f.sum.levels ? ` · +${f.sum.levels} niveau(x) !` : ''}${f.sum.reason ? ` (${f.sum.reason})` : ''}`);
  }

  render() {
    const g = this.game, cfg = g.config, inc = g.incubator;
    const eggs = g.state.incubations.map((e) => `<div class="egg">🥚 ${esc(g.data.species[e.species].name)} <span class="bar"><i style="width:${Math.min(100, (Date.now() - e.startedAt) / (e.endsAt - e.startedAt) * 100)}%"></i></span> ${fmtTime((e.endsAt - Date.now()) / 1000)}</div>`).join('');
    const species = Object.values(g.data.species).map((s) => {
      const un = g.state.isSpeciesUnlocked(s.id);
      return `<div class="card species ${un ? '' : 'locked'}">${portrait('species', s.id, { size: 80 })}<div><h3>${esc(s.name)}</h3><small>${esc(s.description)}</small><br>
        ${un ? `Incubation : ${costHtml(g, inc.cost(s.id))} · ${fmtTime(inc.duration(s.id))}<br><button class="btn primary" data-act="incubate" data-id="${s.id}" ${inc.canStart(s.id).ok ? '' : 'disabled'} title="${inc.canStart(s.id).reason || ''}">Incuber</button>`
          : `${costHtml(g, s.unlock?.cost)} <button class="btn primary" data-act="unlock" data-id="${s.id}" ${g.resources.canAfford(s.unlock?.cost) ? '' : 'disabled'}>Débloquer</button>`}</div></div>`;
    }).join('');
    const crs = g.state.creatures.map((c) => {
      const ev = g.evolution.canEvolve(c), st = c.stageDef(cfg), cap = c.level >= c.maxLevel(cfg);
      return `<div class="card creature" data-live="${c.uid}">${portrait('creature', c.uid, { size: 96 })}<div><h3>${esc(c.name)} ${g.squad.has(c.uid) ? '<span class="tag">Escouade</span>' : ''}</h3>
        <small data-k="lvl">${esc(g.data.species[c.speciesId].name)} · ${st.name} · Niv ${c.level}/${st.maxLevel}</small>
        <div class="bar"><i data-k="bar" style="width:${Math.min(100, c.xp / c.xpNeeded(cfg) * 100)}%"></i></div><small data-k="xp">XP ${fmt(c.xp)}/${fmt(c.xpNeeded(cfg))} · PV ${c.stats.hp} · ATQ ${c.stats.atk} · DÉF ${c.stats.def}</small>
        <div class="row"><button class="btn sm" data-act="feed" data-id="${c.uid}">Nourrir ${costHtml(g, { biomass: cfg.feed.biomassCost })}</button>
        ${ev.req ? `<button class="btn sm primary" data-act="evolve" data-id="${c.uid}" ${ev.ok ? '' : 'disabled'} title="${ev.reason || ''}">Évoluer → ${ev.next.name} ${costHtml(g, ev.req.cost)}${cap || ev.ok ? '' : ' (niv ' + ev.req.minLevel + ')'}</button>` : '<span class="tag">Stade max</span>'}
        <button class="btn sm" data-act="genes" data-id="${c.uid}">Gènes</button><button class="btn sm danger" data-act="recycle" data-id="${c.uid}" title="Recycler cette créature">♻ Recycler</button>
        <label class="chk"><input type="checkbox" data-act="pickrec" data-id="${c.uid}" ${this.sel.has(c.uid) ? 'checked' : ''}> sél.</label><button class="btn sm" data-act="rename" data-id="${c.uid}">Renommer</button></div></div></div>`;
    }).join('');
    const tabs = `<div class="row subtabs"><button class="btn ${this.sub === 'creatures' ? 'primary' : ''}" data-act="sub" data-v="creatures">🧬 Nos créatures (${g.state.creatures.length})</button><button class="btn ${this.sub === 'species' ? 'primary' : ''}" data-act="sub" data-v="species">📖 Espèces</button></div>`;
    const incub = `<section class="panel"><h3>Incubateur (${g.state.incubations.length}/${inc.slots()})</h3>${eggs || '<p class="dim">Aucun œuf en cours.</p>'}</section>`;
    const bulk = `<div class="row"><button class="btn sm" data-act="recycleSel" ${this.sel.size ? '' : 'disabled'}>♻ Recycler la sélection (${this.sel.size})</button></div>`;
    this.root.innerHTML = `<h1>Collection</h1>${tabs}${this.sub === 'species' ? `${incub}<div class="grid">${species}</div>` : `${bulk}<div class="grid">${crs}</div>`}`;
  }
}
