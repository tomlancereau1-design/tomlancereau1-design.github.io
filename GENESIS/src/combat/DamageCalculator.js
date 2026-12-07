/**
 * Formules de dégâts (toutes les constantes viennent de config.combat).
 *   dégâts = ATQ * puissance * K/(K+DÉF) * variance   (x critMultiplier si critique)
 *   chance de toucher = PRÉ / 100 (bornée)
 */
export const DamageCalculator = {
  hitChance(attacker, cfg, statusDefs) {
    return Math.max(cfg.hitChanceMin, Math.min(1, attacker.eff('acc', statusDefs) / 100));
  },

  /** Tire un résultat d'attaque : { hit, crit, damage }. */
  roll(attacker, defender, power, cfg, statusDefs, { canMiss = true, rng = Math.random } = {}) {
    if (canMiss && rng() > this.hitChance(attacker, cfg, statusDefs)) return { hit: false, crit: false, damage: 0 };
    if (canMiss && defender.passives?.dodge && rng() < defender.passives.dodge) return { hit: false, crit: false, damage: 0, dodged: true };
    const ap = attacker.passives || {};
    const atk = attacker.eff('atk', statusDefs);
    const def = defender.eff('def', statusDefs) * (1 - Math.min(0.8, ap.pierce || 0));
    let dmg = atk * power * (cfg.defenseConstant / (cfg.defenseConstant + Math.max(0, def)));
    dmg *= 1 + (rng() * 2 - 1) * cfg.damageVariance;
    if (ap.execute && defender.hp < defender.maxHp * 0.35) dmg *= 1 + ap.execute;
    const crit = rng() * 100 < attacker.stats.crit;
    if (crit) dmg *= cfg.critMultiplier + (ap.critDmg || 0);
    return { hit: true, crit, damage: Math.max(1, Math.round(dmg)) };
  },

  /** Dégâts moyens par attaque (sans variance) — utilisé par la simulation hors ligne. */
  expected(attackerStats, defenderDef, power, cfg) {
    const base = attackerStats.atk * power * (cfg.defenseConstant / (cfg.defenseConstant + Math.max(0, defenderDef)));
    const hit = Math.max(cfg.hitChanceMin, Math.min(1, attackerStats.acc / 100));
    const crit = 1 + (attackerStats.crit / 100) * (cfg.critMultiplier - 1);
    return Math.max(1, base) * hit * crit;
  }
};
