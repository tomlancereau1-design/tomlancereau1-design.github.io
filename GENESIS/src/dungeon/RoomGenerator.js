/**
 * Génération des salles d'un donjon à partir de modèles (dungeons.json -> roomTemplates + layouts).
 * Chaque salle : { index, template, label, type: "combat"|"boss"|"event", isBoss, enemies:[{id, scale}], eventId }
 */
const randInt = (rng, [a, b]) => a + Math.floor(rng() * (b - a + 1));

function pickWeighted(pool, rng) {
  const total = pool.reduce((s, p) => s + (p.weight ?? 1), 0);
  let r = rng() * total;
  for (const p of pool) { r -= p.weight ?? 1; if (r <= 0) return p.id; }
  return pool[pool.length - 1].id;
}

/** Échelle de puissance d'une salle : donjon × modèle × montée progressive (config.dungeon.roomRamp par salle). */
export function roomScale(game, dg, t, index, total) {
  const ramp = game.data.config.dungeon?.roomRamp ?? 0;
  const prog = total > 1 ? index / (total - 1) : 0;
  return (dg.difficultyScale ?? 1) * (t.scale ?? 1) * (1 + ramp * prog);
}

export function generateRooms(game, dungeonId, rng = Math.random) {
  const { data } = game;
  const dg = data.dungeons[dungeonId];
  const names = dg.rooms || data.layouts[dg.layout] || [];
  return names.map((name, index) => {
    const t = data.roomTemplates[name];
    const room = { index, template: name, label: t.label || name, type: t.type, isBoss: false, enemies: [], eventId: null };
    const scale = roomScale(game, dg, t, index, names.length);
    if (t.type === 'event') {
      const pool = dg.events?.length ? dg.events : Object.keys(data.events);
      room.eventId = pool[Math.floor(rng() * pool.length)];
    } else if (t.type === 'boss') {
      room.isBoss = true;
      room.enemies.push({ id: dg.bosses[t.boss], scale });
      const n = t.escort ? randInt(rng, t.escort) : 0;
      for (let i = 0; i < n; i++) room.enemies.push({ id: pickWeighted(dg.enemyPool, rng), scale });
    } else {
      const n = randInt(rng, t.count || [2, 3]);
      for (let i = 0; i < n; i++) room.enemies.push({ id: pickWeighted(dg.enemyPool, rng), scale });
    }
    return room;
  });
}
