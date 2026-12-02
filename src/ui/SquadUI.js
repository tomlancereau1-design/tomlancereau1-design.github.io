import { esc, portrait, statsTable, statsText, resultToast } from './UIKit.js';

/** Section Escouade : composition, positions (influent sur le combat), stats, gènes, comparaison. */
export class SquadUI {
  constructor(game, ui) { this.id = 'squad'; this.game = game; this.ui = ui; this.cmp = []; this.live = false; }

  mount(root) {
    this.root = root;
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]'); if (!t) return;
      const g = this.game, d = t.dataset;
      if (d.act === 'add') resultToast(g.squad.add(d.id), 'Ajoutée à l\'escouade');
      if (d.act === 'remove') resultToast(g.squad.remove(d.id), 'Retirée');
      if (d.act === 'swap') resultToast(g.squad.swap(+d.from, +d.to), 'Position changée');
      if (d.act === 'genes') { this.ui.views.genetics.sel = d.id; this.ui.nav.go('genetics'); return; }
      if (d.act === 'cmp') { this.cmp = this.cmp.includes(d.id) ? this.cmp.filter((x) => x !== d.id) : [...this.cmp, d.id].slice(-2); }
      if (d.act === 'save') resultToast({ ok: g.saves.save().ok }, 'Composition sauvegardée');
      this.ui.nav.refresh();
    });
  }

  card(c, i) {
    const g = this.game, cfg = g.config;
    const genes = cfg.geneSlots.map((s) => { const inst = g.state.getGeneInstance(c.genes[s.id]); const def = inst && g.data.genes[inst.id]; return `<li>${s.icon} ${def ? esc(def.name) : '<span class="dim">vide</span>'}</li>`; }).join('');
    return `<div class="card member"><header>${portrait('creature', c.uid, { size: 96 })}<div><h3>${esc(c.name)}</h3><small>Niv ${c.level} · ${cfg.stages[c.stageIndex(cfg)].name}</small></div></header>
      ${statsTable(g, c)}<ul class="genes-list">${genes}</ul>
      <footer><button class="btn sm" data-act="swap" data-from="${i}" data-to="${i - 1}" ${i === 0 ? 'disabled' : ''}>◀</button><button class="btn sm" data-act="swap" data-from="${i}" data-to="${i + 1}" ${i >= g.state.squad.length - 1 ? 'disabled' : ''}>▶</button>
      <button class="btn sm" data-act="genes" data-id="${c.uid}">Gènes</button><label class="chk"><input type="checkbox" data-act="cmp" data-id="${c.uid}" ${this.cmp.includes(c.uid) ? 'checked' : ''}>Comparer</label><button class="btn sm danger" data-act="remove" data-id="${c.uid}">Retirer</button></footer></div>`;
  }

  render() {
    const g = this.game, max = g.squad.maxSize(), members = g.squad.members();
    const slots = [];
    for (let i = 0; i < max; i++) {
      const pos = g.squad.positionDef(i), c = members[i];
      slots.push(`<div class="squad-slot"><div class="pos"><b>${i + 1}. ${esc(pos.name)}</b><small>${esc(pos.description)}</small></div>${c ? this.card(c, i) : '<div class="card empty">Emplacement libre</div>'}</div>`);
    }
    const free = g.state.creatures.filter((c) => !g.squad.has(c.uid));
    const pool = free.map((c) => `<div class="mini static">${portrait('creature', c.uid, { size: 48 })}<span>${esc(c.name)}<small>Niv ${c.level} · ${esc(g.data.species[c.speciesId].name)}</small></span><button class="btn sm" data-act="add" data-id="${c.uid}" ${members.length >= max ? 'disabled' : ''}>Ajouter</button> <label class="chk"><input type="checkbox" data-act="cmp" data-id="${c.uid}" ${this.cmp.includes(c.uid) ? 'checked' : ''}>Comparer</label></div>`).join('') || '<p class="empty">Toutes vos créatures sont dans l\'escouade.</p>';
    let cmp = '';
    if (this.cmp.length === 2 && this.cmp.every((u) => g.state.getCreature(u))) {
      const [a, b] = this.cmp.map((u) => g.state.getCreature(u));
      cmp = `<section class="panel"><h3>Comparaison</h3><table class="stats cmp"><tr><th></th><th>${esc(a.name)}</th><th>${esc(b.name)}</th></tr>${g.squad.compare(a.uid, b.uid).map((r) => `<tr><td>${r.stat.name}</td><td class="${r.diff > 0 ? 'better' : ''}">${r.a}</td><td class="${r.diff < 0 ? 'better' : ''}">${r.b}</td></tr>`).join('')}</table></section>`;
    }
    this.root.innerHTML = `<h1>Escouade <small>${members.length}/${max}</small> <button class="btn" data-act="save">💾 Sauvegarder la composition</button></h1>
      <p class="hint">La position (1 = avant-garde) change les statistiques en combat, le point d'apparition et la probabilité d'être ciblé.</p>
      <div class="squad">${slots.join('')}</div>${cmp}<section class="panel"><h3>Créatures disponibles</h3>${pool}</section>`;
  }
}
