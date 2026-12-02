// Chargement et indexation des fichiers de données JSON (src/data/).
// buildContent() est pur : il fonctionne aussi bien dans le navigateur que sous Node (tests).

export const DATA_FILES = {
  config: 'config.json',
  assets: 'assets.json',
  genes: 'genes.json',
  species: 'species.json',
  enemies: 'enemies.json',
  dungeons: 'dungeons.json',
  buildings: 'buildings.json',
  research: 'research.json',
  skills: 'skills.json',
  statuses: 'statuses.json',
  synergies: 'synergies.json',
};

/** Transforme les données brutes (JSON parsés) en registre de contenu indexé. */
export function buildContent(raw) {
  const map = (a) => new Map((Array.isArray(a) ? a : []).map((x) => [x.id, x]));
  const d = raw.dungeons || {};
  return {
    config: raw.config,
    assets: raw.assets || {},
    genes: map(raw.genes),
    species: map(raw.species),
    enemies: map(raw.enemies),
    dungeons: map(d.dungeons),
    roomTemplates: d.roomTemplates || {},
    events: map(d.events),
    buildings: map(raw.buildings),
    research: map(raw.research),
    skills: map(raw.skills),
    statuses: raw.statuses || {},
    synergies: map(raw.synergies),
    raw,
  };
}

/** Charge tous les JSON via fetch (navigateur, serveur statique requis). */
export async function loadContent(base = 'src/data/') {
  const raw = {};
  await Promise.all(Object.entries(DATA_FILES).map(async ([key, file]) => {
    const res = await fetch(base + file, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Impossible de charger ${base}${file} (HTTP ${res.status})`);
    try { raw[key] = await res.json(); }
    catch (e) { throw new Error(`JSON invalide dans ${base}${file} : ${e.message}`); }
  }));
  return buildContent(raw);
}
