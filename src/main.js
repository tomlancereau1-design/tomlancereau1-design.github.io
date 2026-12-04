import { loadData } from './core/Data.js';
import { Game } from './core/Game.js';
import { AssetManager } from './creatures/AssetManager.js';
import { CreatureRenderer } from './creatures/CreatureRenderer.js';
import { Navigation } from './ui/Navigation.js';
import { LaboratoryUI } from './ui/LaboratoryUI.js';
import { GeneticsUI } from './ui/GeneticsUI.js';
import { SquadUI } from './ui/SquadUI.js';
import { DungeonUI } from './ui/DungeonUI.js';
import { CollectionUI } from './ui/CollectionUI.js';
import { FusionUI } from './ui/FusionUI.js';
import { AteliersUI } from './ui/AteliersUI.js';
import { ResearchUI } from './ui/ResearchUI.js';
import { SettingsUI } from './ui/SettingsUI.js';
import { TutorialUI } from './ui/TutorialUI.js';
import { setRenderStyle } from './creatures/CreatureRenderer.js';
import { Perf } from './core/Perf.js';
import { modal, esc, fmt, fmtTime, toast } from './ui/UIKit.js';

/** Point d'entrée : charge les données, assemble le jeu, monte l'interface et la scène Phaser. */
async function boot() {
  const status = document.getElementById('boot');
  try {
    const data = await loadData('src/data/');
    if (data.warnings.length) console.warn('[Données] avertissements :\n' + data.warnings.join('\n'));
    const assets = new AssetManager();
    await assets.preloadFromData(data);
    const game = new Game(data);
    const renderer = new CreatureRenderer(game, assets);
    const ui = { views: {}, nav: null };
    const mk = (C) => new C(game, ui);
    for (const C of [LaboratoryUI, GeneticsUI, SquadUI, DungeonUI, CollectionUI, FusionUI, AteliersUI, ResearchUI]) { const v = mk(C); ui.views[v.id] = v; }
    ui.nav = new Navigation(game, ui.views, renderer);
    ui.settings = new SettingsUI(game, ui);
    document.getElementById('btn-settings').onclick = () => ui.settings.open();

    game.bus.on('offline:summary', (s) => {
      const gains = Object.entries(s.gained).filter(([, v]) => v > 0).map(([id, v]) => `<li>${game.resources.getDef(id)?.icon} ${game.resources.getDef(id)?.name} : +${fmt(v)}</li>`).join('');
      modal({ title: 'Bon retour !', html: `<p>Absence : ${fmtTime(s.elapsed)}${s.capped ? ` (comptée ${fmtTime(s.counted)} maximum)` : ''}</p><ul>${gains}</ul>
        ${s.hatched.length ? `<p>🥚 Éclosions : ${s.hatched.map((c) => esc(c.name)).join(', ')}</p>` : ''}${s.researchDone.length ? `<p>🔬 Recherche terminée : ${s.researchDone.map((id) => esc(game.data.research[id].name)).join(', ')}</p>` : ''}
        ${s.explore?.runs ? `<p>🤖 Exploration automatique : ${s.explore.runs} expédition(s), ${s.explore.success ? 'réussies' : 'échouées (butin partiel)'}, +${fmt(s.explore.xp)} XP</p>` : ''}` });
    });
    game.bus.on('incubator:hatched', ({ creatures }) => toast(`🥚 ${creatures.map((c) => c.name).join(', ')} a éclos !`, 'ok'));
    game.bus.on('research:completed', ({ id }) => toast(`🔬 ${data.research[id].name} terminée`, 'ok'));
    game.bus.on('save:error', () => toast('Échec de la sauvegarde (stockage plein ou bloqué)', 'err'));

    setRenderStyle(game.state.settings.renderStyle);
    game.bus.on('state:loaded', () => setRenderStyle(game.state.settings.renderStyle));
    ui.tutorial = new TutorialUI(game, ui);
    document.getElementById('btn-help').onclick = () => ui.tutorial.open();
    const saveBtn = document.getElementById('btn-save');
    saveBtn.onclick = () => { const r = game.saves.save(); toast(r.ok ? '💾 Partie sauvegardée' : 'Échec de la sauvegarde : ' + r.error, r.ok ? 'ok' : 'err'); };
    game.bus.on('save:done', ({ savedAt }) => { saveBtn.title = 'Dernière sauvegarde : ' + new Date(savedAt).toLocaleTimeString(); });
    Perf.init(game.state.settings.quality);
    const started = game.start();
    Perf.init(game.state.settings.quality);
    if (started.warnings?.length) console.warn('[Sauvegarde]', started.warnings);
    if (started.status === 'recovered') toast('Sauvegarde corrompue : copie de secours restaurée', 'err');
    ui.nav.mount();
    renderer.startLoop(() => document.getElementById('view-' + ui.nav.current) || document);

    if (window.Phaser) {
      const { CombatScene } = await import('./combat/CombatScene.js');
      const c = data.config.combat.arena;
      const phaser = new Phaser.Game({ type: Phaser.CANVAS, parent: 'phaser-root', width: c.width, height: c.height, pixelArt: true, backgroundColor: '#0b1320', scale: { mode: Phaser.Scale.NONE }, fps: { target: Perf.fps, limit: Perf.fps }, render: { antialias: false, roundPixels: true, powerPreference: 'low-power' }, scene: [] });
      phaser.scene.add('combat', CombatScene, true, { game, assets });
      window.GENESIS_PHASER = phaser;
      // Le rendu Phaser n'est actif que si l'onglet Donjons est visible : la logique de combat continue sans lui (DungeonManager.update).
      const sync = () => { const on = !document.hidden && ui.nav.current === 'dungeons'; const sc = phaser.scene.getScene('combat'); if (sc) sc.active = on; if (on) phaser.loop.wake(); else phaser.loop.sleep(); };
      game.bus.on('ui:view', sync); document.addEventListener('visibilitychange', sync); sync();
    } else toast('Phaser introuvable (vendor/phaser.min.js) : combats animés indisponibles', 'err');

    if (!game.state.settings.tutorialDone) ui.tutorial.open();
    window.addEventListener('beforeunload', () => game.saves.save());
    document.addEventListener('visibilitychange', () => { if (document.hidden) game.saves.save(); });
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
    window.GENESIS = { game, data, ui, assets }; // console de debug : GENESIS.game.resources.add('dna', 999)
    status.remove();
  } catch (err) {
    console.error(err);
    status.innerHTML = `<h2>Erreur au démarrage</h2><p>${esc(err.message)}</p><p>Le jeu doit être servi par un serveur statique (<code>node server.mjs</code>), pas ouvert via file://.</p>`;
  }
}
boot();
