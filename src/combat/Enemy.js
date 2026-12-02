import { Unit } from './Unit.js';

/** Construit une unité ennemie à partir de enemies.json. `scale` = difficulté (multiplie PV, ATQ, DÉF). */
export function createEnemyUnit(def, scale, game, uidSuffix = 0) {
  const { data } = game;
  const cfg = data.config.combat;
  const stats = { ...def.stats };
  for (const k of ['hp', 'atk', 'def']) if (stats[k] !== undefined) stats[k] = Math.round(stats[k] * scale);
  const unit = new Unit({
    uid: `${def.id}#${uidSuffix}`, team: 'enemy', name: def.name, isBoss: !!def.isBoss, stats,
    attack: { ...(def.attack || { range: 22, cooldown: 1.2, power: 1 }) },
    skills: (def.skills || []).map((id) => data.skills[id]).filter(Boolean),
    ai: def.ai, radius: cfg.unitRadius * (def.isBoss ? cfg.bossRadiusMult : 1),
    aggro: 1, xp: Math.round((def.xp || 0) * Math.max(1, scale * 0.8)), loot: def.loot || [],
    source: { kind: 'enemy', id: def.id }
  });
  return unit;
}
