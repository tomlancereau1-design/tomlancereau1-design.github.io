import { cacheHtml, esc, fmt, modal, resultToast, portrait, toast } from './UIKit.js';

/** Section Donjons : liste, lancement, déroulement des salles, vitesse x1/x2/x4, événements, bilan, exploration auto. Le canvas Phaser est créé une seule fois (#phaser-root). */
export class DungeonUI {
  constructor(game, ui) { this.id = 'dungeons'; this.game = game; this.ui = ui; this.live = false; }

  mount(root) {
    const g = this.game;
    this.root = root;
    root.innerHTML = `<h1>Donjons</h1><div class="split dungeons"><aside class="panel" id="dg-list"></aside>
      <section class="panel"><div id="dg-info"></div><div id="phaser-root"></div><div id="dg-controls"></div><div id="dg-log"></div></section></div>`;
    this.$ = (id) => root.querySelector('#' + id);
    ['dg-list', 'dg-info', 'dg-controls', 'dg-log'].forEach((id) => cacheHtml(this.$(id)));
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]'); if (!t) return;
      const d = t.dataset, s = g.state.settings;
      if (d.act === 'start') resultToast(g.dungeons.start(d.id), 'Exploration lancée');
      if (d.act === 'speed') s.combatSpeed = +d.v;
      if (d.act === 'retreat') g.dungeons.retreat();
      if (d.act === 'next') g.dungeons.nextRoom();
      if (d.act === 'auto') s.autoAdvance = t.checked;
      if (d.act === 'autoexp') s.autoExplore = t.checked;
      this.ui.nav.refresh();
    });
    root.addEventListener('change', (e) => { if (e.target.dataset.act === 'autodg') { g.state.settings.autoExploreDungeon = e.target.value; } });
    g.bus.on('dungeon:event', ({ event }) => this.showEvent(event));
    g.bus.on('dungeon:finished', (r) => this.showResult(r));
  }

  showEvent(ev) {
    const g = this.game;
    const m = modal({ title: ev.title, html: `<p>${esc(ev.text)}</p>`, buttons: ev.choices.map((c, i) => ({ label: c.label, cls: 'primary', onClick: (close) => { const r = g.dungeons.resolveEvent(i); close(); if (r.ok) this.showEventResult(ev, ev.choices[i], r.result); } })) });
    return m;
  }

  showEventResult(ev, choice, res) {
    const li = (arr, cls) => arr.map((t) => `<li class="${cls}">${esc(t)}</li>`).join('');
    modal({ title: `Résultat : ${ev.title}`, html: `<p class="dim">Choix : ${esc(choice.label)}</p><ul class="ev-res">${li(res.gains, 'ok')}${li(res.losses, 'lack')}${li(res.notes, 'dim')}</ul>${res.gains.length || res.losses.length ? '<p class="dim"><small>Le butin est ajouté à votre sac (conservé à la fin de l\'exploration).</small></p>' : ''}`, buttons: [{ label: 'Continuer', cls: 'primary', onClick: (close) => close() }] });
  }

  showResult(r) {
    const g = this.game, dg = g.data.dungeons[r.dungeonId];
    const res = Object.entries(r.granted.resources).map(([id, n]) => `<li>${g.resources.getDef(id)?.icon || ''} ${g.resources.getDef(id)?.name || id} : +${fmt(n)}</li>`).join('');
    const fr = Object.entries(r.granted.fragments).map(([id, n]) => `<li>Fragment ${esc(g.data.genes[id]?.name)} ×${n}</li>`).join('');
    const ge = r.granted.genes.map((id) => `<li>🧬 Gène : <b>${esc(g.data.genes[id]?.name)}</b></li>`).join('');
    const nw = (r.granted.newGenes || []).map((id) => `<li class="ok">✨ Nouveau gène découvert : <b>${esc(g.data.genes[id]?.name)}</b></li>`).join('');
    modal({ title: r.success ? `Donjon terminé : ${dg.name}` : r.reason === 'retreat' ? 'Retraite' : 'Défaite', html: `<p>Salles franchies : ${r.roomsCleared}/${r.total} · Ennemis vaincus : ${r.kills}${r.firstClear ? ' · <b>Première victoire !</b>' : ''}</p>${r.success ? '' : '<p class="dim">Seule une partie du butin est conservée.</p>'}${nw ? `<h4>Découvertes</h4><ul>${nw}</ul>` : ''}<ul>${res}${fr}${ge}</ul>` });
  }

  render() {
    const g = this.game, dm = g.dungeons, run = dm.run, s = g.state.settings;
    this.$('dg-list').innerHTML = dm.list().map((d) => {
      const p = dm.progress(d.id), locked = !p.unlocked;
      return `<div class="card dungeon ${locked ? 'locked' : ''}"><h3>${locked ? '🔒' : '🗺️'} ${esc(d.name)}</h3><small>Difficulté ${'★'.repeat(d.difficulty)} · ${(d.rooms || g.data.layouts[d.layout]).length} salles</small><p>${esc(d.description)}</p><small class="dim">Ennemis : ${d.enemyPool.map((p) => esc(g.data.enemies[p.id].name)).join(', ')}<br>Boss : ${esc(g.data.enemies[d.bosses.final].name)}</small><br>
        <small>Victoires : ${p.clears} · Meilleure salle : ${p.bestRoom + (p.bestRoom || p.clears ? 1 : 0)}</small><br>
        ${locked ? `<small class="dim">Terminez « ${esc(g.data.dungeons[d.unlockedBy]?.name)} »</small>` : `<button class="btn primary" data-act="start" data-id="${d.id}" ${dm.canStart(d.id).ok ? '' : 'disabled'}>Lancer l'exploration</button>`}</div>`;
    }).join('');

    this.$('dg-info').innerHTML = run ? `<div class="rooms">${run.rooms.map((r, i) => `<span class="room ${i < run.roomIndex ? 'done' : i === run.roomIndex ? 'cur' : ''} ${r.type}" title="${esc(r.label)}">${r.type === 'event' ? '❓' : r.isBoss ? '👑' : i + 1}</span>`).join('')}</div>
      <p>Salle ${run.roomIndex + 1}/${run.rooms.length} — ${esc(dm.room.label)} · ${run.phase === 'roomCleared' ? 'Salle terminée' : run.phase === 'event' ? 'Événement' : 'Combat'}</p>` : '<p class="dim">Sélectionnez un donjon pour lancer une exploration.</p>';

    const speeds = g.config.combat.speeds.map((v) => `<button class="btn sm ${s.combatSpeed === v ? 'primary' : ''}" data-act="speed" data-v="${v}">x${v}</button>`).join('');
    let auto = '';
    if (g.research.hasFlag('autoExplore')) auto = `<div class="auto">🤖 <label class="chk"><input type="checkbox" data-act="autoexp" ${s.autoExplore ? 'checked' : ''}> Exploration automatique hors ligne</label> <select data-act="autodg">${dm.list().filter((d) => dm.isUnlocked(d.id)).map((d) => `<option value="${d.id}" ${s.autoExploreDungeon === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>`;
    this.$('dg-controls').innerHTML = `<div class="row">Vitesse : ${speeds}
      <label class="chk"><input type="checkbox" data-act="auto" ${s.autoAdvance ? 'checked' : ''}> Salle suivante automatique</label>
      <button class="btn" data-act="next" ${run?.phase === 'roomCleared' ? '' : 'disabled'}>Salle suivante</button>
      <button class="btn danger" data-act="retreat" ${run ? '' : 'disabled'}>Retraite</button></div>${auto}`;

    if (run) {
      const sq = g.squad.members().map((m) => `<span class="tag">${esc(m.name)} ${Math.round((run.hp[m.uid] ?? 1) * 100)}%</span>`).join('');
      const loot = [...Object.entries(run.bag.resources).map(([id, n]) => `${g.resources.getDef(id)?.icon} ${n}`), ...Object.entries(run.bag.fragments).map(([id, n]) => `🧩×${n}`), ...run.bag.genes.map(() => '🧬')].join('  ');
      this.$('dg-log').innerHTML = `<p>Escouade : ${sq}</p><p>Butin en cours : ${loot || '—'} · Vaincus : ${run.kills}</p>`;
    } else this.$('dg-log').innerHTML = '';
  }
}
