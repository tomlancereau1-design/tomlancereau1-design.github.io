/**
 * Unité de combat (créature du joueur OU ennemi) : état purement logique, indépendant de Phaser.
 */
export class Unit {
  constructor(o) {
    Object.assign(this, {
      uid: o.uid, team: o.team, name: o.name, isBoss: !!o.isBoss,
      stats: o.stats, attack: o.attack, ai: o.ai || { targeting: 'nearest' },
      radius: o.radius, aggro: o.aggro ?? 1, xp: o.xp || 0, loot: o.loot || [],
      source: o.source || null,            // { kind:'creature', uid } | { kind:'enemy', id }
      positionIndex: o.positionIndex ?? 0,
      x: 0, y: 0, facing: o.team === 'player' ? 1 : -1,
      maxHp: o.stats.hp, hp: o.hp ?? o.stats.hp, alive: true,
      cd: Math.random() * 0.5, gcd: 0, retargetT: 0, target: null,
      skills: (o.skills || []).map((def) => ({ def, cdLeft: def.cooldown * 0.4 })),
      statuses: [], anim: 'idle', animT: 0, hurtT: 0,
      passives: o.passives || {}, shield: 0, temp: !!o.temp, life: o.life ?? Infinity, cloneOf: o.cloneOf || null,
      stacks: { kill: 0, growth: 0, adapt: 0 }, growthT: 0
    });
  }

  hasStatus(id) { return this.statuses.some((s) => s.id === id); }

  /** Statistique effective avec modificateurs de statuts (atkMult, defMult, speedMult). */
  eff(stat, statusDefs) {
    let v = this.stats[stat] ?? 0;
    const key = stat === 'spd' ? 'speedMult' : `${stat}Mult`;
    for (const s of this.statuses) { const m = statusDefs[s.id]?.[key]; if (m) v *= m; }
    const p = this.passives, k = this.stacks;
    if (stat === 'atk') v *= 1 + k.kill * (p.onKill?.atkPct || 0) + k.growth * (p.growth?.atkPct || 0);
    if (stat === 'def') v *= 1 + k.growth * (p.growth?.defPct || 0) + k.adapt * (p.adaptive?.defPct || 0);
    return v;
  }
}

/** Construit l'unité de combat d'une créature du joueur (position = index dans l'escouade). */
export function createCreatureUnit(creature, positionIndex, game, hpFraction = 1) {
  const { data } = game;
  const pos = game.squad.positionDef(positionIndex);
  const stats = { ...creature.stats };
  for (const [stat, m] of Object.entries(pos.statMult || {})) if (stats[stat] !== undefined) stats[stat] *= m;
  const sp = data.species[creature.speciesId];
  const unit = new Unit({
    uid: creature.uid, team: 'player', name: creature.name, stats,
    attack: (() => { const a = { ...(sp.attack || { range: 22, cooldown: 1, power: 1 }) }; a.range += creature.passives?.range || 0; return a; })(),
    skills: creature.skills.map((id) => data.skills[id]).filter(Boolean),
    ai: creature.ai, passives: creature.passives, radius: data.config.combat.unitRadius, aggro: pos.aggro,
    source: { kind: 'creature', uid: creature.uid }, positionIndex
  });
  unit.hp = Math.max(1, Math.min(unit.maxHp, unit.maxHp * hpFraction));
  unit.spawn = pos.spawn;
  return unit;
}
