/**
 * Passifs de combat (champ "passives" des espèces, gènes et synergies — voir ASSET_GUIDE / README).
 * Valeurs numériques : additionnées. Objets (onKill, growth, shock, adaptive) : champs numériques additionnés.
 * Listes (onHit) : concaténées. La puissance d'un gène augmente avec son niveau (scale).
 */
const SCALED_NESTED = new Set(['atkPct', 'defPct', 'power', 'heal']);

export function mergePassives(target, src, scale = 1) {
  for (const [k, v] of Object.entries(src || {})) {
    if (Array.isArray(v)) (target[k] ??= []).push(...v.map((x) => ({ ...x })));
    else if (v && typeof v === 'object') {
      const t = (target[k] ??= {});
      for (const [kk, vv] of Object.entries(v)) t[kk] = (t[kk] || 0) + (typeof vv === 'number' && SCALED_NESTED.has(kk) ? vv * scale : vv);
    } else if (typeof v === 'number') target[k] = (target[k] || 0) + v * scale;
  }
  return target;
}

const pct = (x) => `${Math.round(x * 100)}%`;
/** Description lisible (UI) d'un ensemble de passifs. */
export function passiveLines(p = {}, statusNames = {}) {
  const o = [];
  if (p.reflect) o.push(`Renvoie ${pct(p.reflect)} des dégâts subis`);
  if (p.dodge) o.push(`Esquive ${pct(p.dodge)}`);
  if (p.pierce) o.push(`Ignore ${pct(p.pierce)} de la défense`);
  if (p.critDmg) o.push(`Dégâts critiques +${pct(p.critDmg)}`);
  if (p.execute) o.push(`+${pct(p.execute)} dégâts sur cibles < 35% PV`);
  if (p.lifesteal) o.push(`Vol de vie ${pct(p.lifesteal)}`);
  if (p.doubleStrike) o.push(`${pct(p.doubleStrike)} de frapper deux fois`);
  if (p.cdr) o.push(`Compétences rechargées ${pct(p.cdr)} plus vite`);
  if (p.range) o.push(`Portée +${Math.round(p.range)}`);
  for (const h of p.onHit || []) o.push(`${pct(h.chance)} d'appliquer ${statusNames[h.id] || h.id} au toucher`);
  if (p.onKill) o.push(`Chaque élimination : ATQ +${pct(p.onKill.atkPct || 0)}${p.onKill.heal ? `, soin ${pct(p.onKill.heal)}` : ''} (max ${p.onKill.max} cumuls)`);
  if (p.growth) o.push(`Toutes les ${p.growth.every}s : ATQ +${pct(p.growth.atkPct || 0)}, DÉF +${pct(p.growth.defPct || 0)} (max ${p.growth.max})`);
  if (p.adaptive) o.push(`Chaque coup subi : DÉF +${pct(p.adaptive.defPct)} (max ${p.adaptive.max})`);
  if (p.shock) o.push(`${pct(p.shock.chance)} de décharge électrique (${pct(p.shock.power)} ATQ) sur un ennemi proche`);
  if (p.symbiosis) o.push(`Partage ${pct(p.symbiosis)} de sa régénération avec l'allié le plus blessé`);
  return o;
}
