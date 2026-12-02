/**
 * Progression hors ligne : production passive (plafonnée à config.offline.maxHours + bonus de recherche),
 * minuteries (incubation, recherche : basées sur des horodatages réels), exploration automatique simulée
 * mathématiquement (si la recherche « autoExplore » est faite et activée), puis résumé au retour.
 */
export class IdleManager {
  constructor(game) { this.game = game; }

  maxSeconds() { return (this.game.data.config.offline.maxHours + this.game.research.bonus('offlineHours')) * 3600; }

  /**
   * Applique `elapsed` secondes d'absence. Renvoie le résumé :
   * { elapsed, counted, capped, gained:{res:delta}, hatched:[], researchDone:[], explore:{...}|null }
   */
  applyOffline(elapsed) {
    const g = this.game;
    const counted = Math.max(0, Math.min(elapsed, this.maxSeconds()));
    const before = g.resources.snapshot();
    g.resources.tick(counted);
    const researchDone = g.research.update();
    const hatched = g.incubator.update();
    let explore = null;
    const s = g.state.settings;
    if (g.research.hasFlag('autoExplore') && s.autoExplore && s.autoExploreDungeon) {
      explore = g.dungeons.simulateOffline(s.autoExploreDungeon, counted);
    }
    const after = g.resources.snapshot();
    const gained = {};
    for (const id of Object.keys(after)) { const d = after[id] - (before[id] || 0); if (Math.abs(d) >= 0.01) gained[id] = d; }
    const summary = { elapsed, counted, capped: elapsed > counted, gained, hatched, researchDone, explore };
    g.bus.emit('offline:applied', summary);
    if (elapsed >= g.data.config.offline.summaryMinSeconds) g.bus.emit('offline:summary', summary);
    return summary;
  }
}
