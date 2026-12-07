/**
 * IA autonome (joueur ET ennemis) :
 *  1. chercher une cible valide  2. se déplacer vers elle  3. se placer à portée
 *  4. attaquer quand le temps de recharge est fini  5. utiliser les compétences selon leurs conditions
 *  6. changer de cible si nécessaire.
 * Les modes de ciblage (ai.targeting) : nearest | lowestHp | highestAtk | random.
 * Le mode peut être surchargé par un gène d'instinct (genes.json -> "ai").
 */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const edgeDist = (a, b) => dist(a, b) - a.radius - b.radius;

export function chooseTarget(unit, combat) {
  const foes = combat.living(unit.team === 'player' ? 'enemy' : 'player');
  if (!foes.length) return null;
  switch (unit.ai?.targeting) {
    case 'lowestHp': return foes.reduce((m, u) => (u.hp < m.hp ? u : m));
    case 'highestAtk': return foes.reduce((m, u) => (u.stats.atk > m.stats.atk ? u : m));
    case 'farthest': return foes.reduce((m, u) => (dist(unit, u) > dist(unit, m) ? u : m));
    case 'random': return foes[Math.floor(combat.rng() * foes.length)];
    default: {
      // "nearest" pondéré par l'aggro (la position dans l'escouade influence qui est ciblé)
      return foes.reduce((best, u) => {
        const score = dist(unit, u) / (u.aggro || 1);
        return !best || score < best.score ? { u, score } : best;
      }, null).u;
    }
  }
}

function skillReady(unit, s, combat) {
  if (s.cdLeft > 0) return null;
  const sk = s.def, cond = sk.cond || {};
  const allies = combat.living(unit.team);
  const foes = combat.living(unit.team === 'player' ? 'enemy' : 'player');
  if (cond.hpBelow !== undefined && unit.hp / unit.maxHp >= cond.hpBelow) return null;
  if (cond.minEnemiesInRange !== undefined) {
    const r = sk.range || 300;
    if (foes.filter((f) => edgeDist(unit, f) <= r).length < cond.minEnemiesInRange) return null;
  }
  if (sk.target === 'self') return [unit];
  if (sk.target === 'allies') return allies;
  if (sk.target === 'ally_lowest') {
    const t = allies.filter((a) => a.hp < a.maxHp && (sk.range ? edgeDist(unit, a) <= sk.range : true)).reduce((m, a) => (!m || a.hp / a.maxHp < m.hp / m.maxHp ? a : m), null);
    if (!t) return null;
    if (cond.allyHpBelow !== undefined && t.hp / t.maxHp >= cond.allyHpBelow) return null;
    return [t];
  }
  // target 'enemy'
  const tgt = unit.target && unit.target.alive && edgeDist(unit, unit.target) <= sk.range ? unit.target
    : foes.filter((f) => edgeDist(unit, f) <= sk.range).sort((a, b) => dist(unit, a) - dist(unit, b))[0];
  return tgt ? [tgt] : null;
}

export function updateUnitAI(unit, combat, dt) {
  const cfg = combat.cfg;
  if (unit.hasStatus('stun')) { unit.anim = 'idle'; return; }

  unit.retargetT -= dt;
  if (!unit.target || !unit.target.alive || unit.retargetT <= 0) {
    unit.target = chooseTarget(unit, combat);
    unit.retargetT = cfg.retargetInterval;
  }
  const target = unit.target;
  if (!target) { unit.anim = 'idle'; return; }

  // Compétences (priorité sur l'attaque de base)
  if (unit.gcd <= 0) {
    for (const s of unit.skills) {
      const targets = skillReady(unit, s, combat);
      if (targets) {
        combat.useSkill(unit, s, targets);
        s.cdLeft = s.def.cooldown;
        unit.gcd = cfg.globalCooldown;
        return;
      }
    }
  }

  const d = edgeDist(unit, target);
  unit.facing = target.x >= unit.x ? 1 : -1;
  if (d <= unit.attack.range) {
    unit.anim = unit.anim === 'attack' && unit.animT < 0.25 ? 'attack' : 'idle';
    if (unit.cd <= 0 && unit.gcd <= 0) {
      combat.basicAttack(unit, target);
      unit.cd = (unit.attack.cooldown * cfg.attackRefSpeed) / Math.max(20, unit.eff('spd', combat.statusDefs));
      unit.anim = 'attack'; unit.animT = 0;
    }
  } else if (d > unit.attack.range * 0.85) {
    // se rapprocher jusqu'à ~85% de la portée
    const speed = unit.eff('spd', combat.statusDefs) * cfg.moveFactor;
    const dx = target.x - unit.x, dy = target.y - unit.y, len = Math.hypot(dx, dy) || 1;
    const step = Math.min(speed * dt, Math.max(0, d - unit.attack.range * 0.85));
    unit.x += (dx / len) * step; unit.y += (dy / len) * step;
    unit.anim = 'walk';
  }
}
