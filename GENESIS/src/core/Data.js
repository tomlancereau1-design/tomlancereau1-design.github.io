/**
 * Chargement et indexation des fichiers JSON de contenu (src/data/*.json).
 * Tout le contenu du jeu passe par ici : modifier les JSON suffit à changer le jeu.
 */
const FILES = {
  config: 'config.json', species: 'species.json', genes: 'genes.json', skills: 'skills.json',
  enemies: 'enemies.json', dungeons: 'dungeons.json', buildings: 'buildings.json', research: 'research.json'
};

/** Charge tous les JSON (via fetch par défaut) et renvoie l'objet `data` indexé par id. */
export async function loadData(baseUrl = 'src/data/', fetchFn = (...a) => fetch(...a)) {
  const raw = {};
  await Promise.all(Object.entries(FILES).map(async ([key, file]) => {
    const res = await fetchFn(baseUrl + file);
    if (!res.ok) throw new Error(`Impossible de charger ${file} (HTTP ${res.status})`);
    try { raw[key] = await res.json(); } catch (e) { throw new Error(`JSON invalide dans ${file} : ${e.message}`); }
  }));
  return buildData(raw);
}

/** Transforme les JSON bruts en dictionnaires par id + liste d'avertissements de cohérence. */
export function buildData(raw) {
  const map = (arr) => Object.fromEntries((arr || []).map((x) => [x.id, x]));
  const data = {
    config: raw.config,
    species: map(raw.species.species),
    genes: map(raw.genes.genes),
    synergies: raw.genes.synergies || [],
    hybrids: raw.genes.hybrids || [],
    skills: map(raw.skills.skills),
    statuses: map(raw.skills.statuses),
    enemies: map(raw.enemies.enemies),
    roomTemplates: raw.dungeons.roomTemplates || {},
    layouts: raw.dungeons.layouts || {},
    events: map(raw.dungeons.events),
    dungeons: map(raw.dungeons.dungeons),
    buildings: map(raw.buildings.buildings),
    research: map(raw.research.research),
    researchBranches: raw.research.branches || []
  };
  data.warnings = validateData(data);
  return data;
}

/** Vérifie les références croisées entre fichiers. Utile quand vous ajoutez du contenu. */
export function validateData(d) {
  const w = [];
  const resIds = new Set(d.config.resources.map((r) => r.id));
  const slotIds = new Set(d.config.geneSlots.map((s) => s.id));
  const statIds = new Set(d.config.stats.map((s) => s.id));
  const stageIds = d.config.stages.map((s) => s.id);
  const checkCost = (cost, where) => { for (const k of Object.keys(cost || {})) if (!resIds.has(k)) w.push(`${where} : ressource inconnue "${k}"`); };
  const checkStats = (stats, where) => { for (const k of Object.keys(stats || {})) if (!statIds.has(k)) w.push(`${where} : statistique inconnue "${k}"`); };

  for (const s of Object.values(d.species)) {
    checkStats(s.baseStats, `Espèce ${s.id}`);
    for (const sk of s.skills || []) if (!d.skills[sk]) w.push(`Espèce ${s.id} : compétence inconnue "${sk}"`);
    for (const st of stageIds) if (!s.visual?.stages?.[st]) w.push(`Espèce ${s.id} : visuel manquant pour le stade "${st}" (placeholder utilisé)`);
    checkCost(s.incubation?.cost, `Espèce ${s.id}`); checkCost(s.unlock?.cost, `Espèce ${s.id}`);
  }
  for (const g of Object.values(d.genes)) {
    if (!slotIds.has(g.slot)) w.push(`Gène ${g.id} : emplacement inconnu "${g.slot}"`);
    if (g.ability && !d.skills[g.ability]) w.push(`Gène ${g.id} : compétence inconnue "${g.ability}"`);
    checkStats(g.stats, `Gène ${g.id}`); checkCost(g.installCost, `Gène ${g.id}`); checkCost(g.upgrade?.base, `Gène ${g.id}`);
  }
  for (const h of d.hybrids) {
    for (const id of [h.result, ...(h.from || [])]) if (!d.genes[id]) w.push(`Hybride ${h.id} : gène inconnu "${id}"`);
    checkCost(h.cost, `Hybride ${h.id}`);
  }
  for (const g of Object.values(d.genes)) if (g.obtain === 'mutation' && g.mutationTier === undefined) w.push(`Gène ${g.id} : "mutationTier" manquant`);
  for (const syn of d.synergies) {
    checkStats(syn.stats, `Synergie ${syn.id}`);
    for (const gid of syn.requires?.genes || []) if (!d.genes[gid]) w.push(`Synergie ${syn.id} : gène inconnu "${gid}"`);
  }
  for (const e of Object.values(d.enemies)) {
    for (const sk of e.skills || []) if (!d.skills[sk]) w.push(`Ennemi ${e.id} : compétence inconnue "${sk}"`);
    for (const l of e.loot || []) {
      if (l.type === 'resource' && !resIds.has(l.id)) w.push(`Ennemi ${e.id} : butin ressource inconnue "${l.id}"`);
      if ((l.type === 'gene' || l.type === 'fragment') && !d.genes[l.id]) w.push(`Ennemi ${e.id} : butin gène inconnu "${l.id}"`);
    }
  }
  for (const dg of Object.values(d.dungeons)) {
    const rooms = dg.rooms || d.layouts[dg.layout];
    if (!rooms) w.push(`Donjon ${dg.id} : ni "rooms" ni "layout" valide`);
    for (const t of rooms || []) if (!d.roomTemplates[t]) w.push(`Donjon ${dg.id} : modèle de salle inconnu "${t}"`);
    for (const p of dg.enemyPool || []) if (!d.enemies[p.id]) w.push(`Donjon ${dg.id} : ennemi inconnu "${p.id}"`);
    for (const [k, id] of Object.entries(dg.bosses || {})) if (!d.enemies[id]) w.push(`Donjon ${dg.id} : boss "${k}" inconnu "${id}"`);
    for (const ev of dg.events || []) if (!d.events[ev]) w.push(`Donjon ${dg.id} : événement inconnu "${ev}"`);
    if (dg.unlockedBy && !d.dungeons[dg.unlockedBy]) w.push(`Donjon ${dg.id} : "unlockedBy" inconnu "${dg.unlockedBy}"`);
  }
  for (const r of Object.values(d.research)) {
    for (const q of r.requires || []) if (!d.research[q]) w.push(`Recherche ${r.id} : prérequis inconnu "${q}"`);
    for (const b of Object.keys(r.requiresBuilding || {})) if (!d.buildings[b]) w.push(`Recherche ${r.id} : bâtiment inconnu "${b}"`);
    checkCost(r.cost, `Recherche ${r.id}`);
  }
  for (const id of d.config.startState.unlockedSpecies) if (!d.species[id]) w.push(`startState : espèce inconnue "${id}"`);
  for (const id of d.config.startState.genes) if (!d.genes[id]) w.push(`startState : gène inconnu "${id}"`);
  return w;
}
