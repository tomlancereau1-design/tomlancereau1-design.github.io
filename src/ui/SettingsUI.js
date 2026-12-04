import { setRenderStyle } from '../creatures/CreatureRenderer.js';
import { Perf } from '../core/Perf.js';
import { esc, fmt, modal, toast } from './UIKit.js';

/** Paramètres : sauvegarde manuelle, export/import, réinitialisation, diagnostic des données, outils de test. */
export class SettingsUI {
  constructor(game, ui) { this.game = game; this.ui = ui; }

  open() {
    const g = this.game;
    const last = new Date(g.state.lastSave).toLocaleTimeString();
    const m = modal({ title: 'Paramètres', wide: true, buttons: [{ label: 'Fermer' }], html: `
      <h3>Sauvegarde</h3><p class="dim">Automatique toutes les ${g.config.autosaveSeconds}s · dernière : ${last} · version ${g.config.saveVersion}</p>
      <div class="row"><button class="btn primary" data-a="save">💾 Sauvegarder</button><button class="btn" data-a="dl">⬇ Exporter (fichier)</button><button class="btn" data-a="copy">📋 Copier l'export</button><label class="btn">⬆ Importer un fichier<input type="file" data-a="file" accept=".json,.txt" hidden></label></div>
      <textarea data-a="text" rows="3" placeholder="Collez ici un export GENESIS1:… puis cliquez sur Importer"></textarea><div class="row"><button class="btn" data-a="imp">Importer le texte</button><button class="btn danger" data-a="reset">🗑 Nouvelle partie</button></div>
      <h3>Affichage</h3><div class="row"><button class="btn" data-a="quality">Performances : <b>${{ auto: 'Auto', high: 'Élevée', low: 'Économe' }[g.state.settings.quality || 'auto']}</b> — cliquer pour changer</button><button class="btn" data-a="style">Style des créatures (placeholders) : <b>${g.state.settings.renderStyle === 'wire' ? 'Fils' : 'Plein'}</b> — cliquer pour changer</button><button class="btn" data-a="fx">Effets visuels de combat : <b>${g.state.settings.effects ? 'Activés' : 'Désactivés'}</b></button><button class="btn" data-a="tuto">Revoir le tutoriel</button></div>
      <h3>Diagnostic des données</h3><button class="btn" data-a="diag">Vérifier les JSON</button><pre data-a="out" class="out"></pre>
      ${g.config.debug ? `<h3>Outils de test</h3><div class="row"><button class="btn" data-a="res">+ Ressources</button><button class="btn" data-a="off1">Simuler 1 h hors ligne</button><button class="btn" data-a="off8">Simuler 8 h</button><button class="btn" data-a="lvl">Niveau max des créatures</button><button class="btn" data-a="rsh">Terminer recherche/incubation</button></div>` : ''}` });
    const out = m.el.querySelector('[data-a=out]');
    const result = (r) => toast(r.ok ? 'Import réussi' + (r.warnings?.length ? ` (${r.warnings.length} avertissement(s))` : '') : 'Import refusé : ' + r.errors[0], r.ok ? 'ok' : 'err');
    const act = {
      save: () => toast(g.saves.save().ok ? 'Sauvegardé' : 'Échec de la sauvegarde', 'ok'),
      dl: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([g.saves.exportString()], { type: 'text/plain' })); a.download = `genesis-save-${Date.now()}.txt`; a.click(); },
      copy: () => navigator.clipboard?.writeText(g.saves.exportString()).then(() => toast('Export copié', 'ok'), () => toast('Copie impossible', 'err')),
      imp: () => { result(g.saves.importString(m.el.querySelector('[data-a=text]').value)); this.ui.nav.refresh(); },
      reset: () => { if (confirm('Effacer la partie actuelle ? (une copie de secours est conservée)')) { g.saves.save(); g.newGame(); g.saves.save(); toast('Nouvelle partie', 'ok'); this.ui.nav.refresh(); } },
      style: () => { const s = g.state.settings; s.renderStyle = s.renderStyle === 'wire' ? 'solid' : 'wire'; setRenderStyle(s.renderStyle); g.saves.save(); toast('Style : ' + (s.renderStyle === 'wire' ? 'Fils' : 'Plein'), 'ok'); m.close(); this.open(); },
      quality: () => { const s = g.state.settings, o = ['auto', 'high', 'low']; s.quality = o[(o.indexOf(s.quality || 'auto') + 1) % 3]; Perf.init(s.quality); g.saves.save(); m.close(); this.open(); toast('Performances : ' + { auto: 'Auto', high: 'Élevée', low: 'Économe' }[s.quality] + (Perf.low ? ' (30 i/s, effets réduits)' : ''), 'ok'); },
      fx: () => { const s = g.state.settings; s.effects = !s.effects; g.saves.save(); m.close(); this.open(); },
      tuto: () => { m.close(); this.ui.tutorial.open(); },
      diag: () => { out.textContent = g.data.warnings.length ? g.data.warnings.join('\n') : '✔ Aucune incohérence détectée.'; },
      res: () => { g.resources.addMany({ dna: 1000, biomass: 500, credits: 2000, rare: 10, evoMaterial: 5 }); },
      off1: () => g.idle.applyOffline(3600), off8: () => g.idle.applyOffline(8 * 3600),
      lvl: () => { for (const c of g.state.creatures) { c.level = c.maxLevel(g.config); c.recalculate(g); } g.bus.emit('creature:changed', {}); },
      rsh: () => { g.research.update(Date.now() + 1e9); g.incubator.update(Date.now() + 1e9); }
    };
    m.el.addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b && act[b.dataset.a]) { act[b.dataset.a](); if (b.dataset.a !== 'diag') this.ui.nav.refresh(); } });
    m.el.querySelector('[data-a=file]').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; f.text().then((t) => { result(g.saves.importString(t)); this.ui.nav.refresh(); }); });
  }
}
