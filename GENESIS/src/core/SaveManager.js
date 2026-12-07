/**
 * Sauvegarde centralisée (LocalStorage), avec :
 *  - versionnement + migrations,
 *  - validation/assainissement complet (une donnée invalide est réparée ou ignorée, jamais fatale),
 *  - copie de secours (backup) avant chaque écriture,
 *  - export / import (texte "GENESIS1:<base64>" ou JSON brut).
 */
export const EXPORT_PREFIX = 'GENESIS1:';

/** Migrations : clé = version de départ, fonction(raw) -> raw à la version+1. Ajoutez-en quand vous changez le format. */
const MIGRATIONS = {
  // 1: (raw) => { raw.settings = raw.settings || {}; return raw; },  // exemple : v1 -> v2
};

const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
const num = (v, def, min = -Infinity, max = Infinity) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);
const int = (v, def, min, max) => Math.round(num(v, def, min, max));

export class SaveManager {
  constructor(game, storage = globalThis.localStorage ?? null) {
    this.game = game;
    this.storage = storage;
    this.key = game.data.config.saveKey;
    this.version = game.data.config.saveVersion;
  }

  // ------------------------------------------------------------------
  serialize() {
    const s = this.game.state;
    return {
      version: this.version,
      gameVersion: this.game.data.config.gameVersion,
      savedAt: Date.now(),
      resources: { ...s.resources },
      buildings: { ...s.buildings },
      creatures: s.creatures.map((c) => c.toJSON()),
      geneInventory: s.geneInventory.map((g) => ({ ...g })),
      geneFragments: { ...s.geneFragments },
      squad: [...s.squad],
      unlockedSpecies: [...s.unlockedSpecies],
      research: { done: [...s.research.done], active: s.research.active ? { ...s.research.active } : null },
      incubations: s.incubations.map((e) => ({ ...e })),
      dungeons: JSON.parse(JSON.stringify(s.dungeons)),
      settings: { ...s.settings },
      stats: { ...s.stats },
      idCounter: s.idCounter
    };
  }

  save() {
    if (!this.storage) return { ok: false, error: 'LocalStorage indisponible' };
    try {
      this.game.state.lastSave = Date.now();
      const json = JSON.stringify(this.serialize());
      const previous = this.storage.getItem(this.key);
      if (previous) this.storage.setItem(this.key + '.backup', previous); // garde l'ancienne sauvegarde valide
      this.storage.setItem(this.key, json);
      this.game.bus.emit('save:done', { savedAt: this.game.state.lastSave });
      return { ok: true };
    } catch (err) {
      console.error('[Save] échec', err);
      this.game.bus.emit('save:error', { error: err });
      return { ok: false, error: err.message };
    }
  }

  /** Charge la sauvegarde. Renvoie { status: 'new'|'loaded'|'recovered', warnings }. */
  load() {
    if (!this.storage) return { status: 'new', warnings: [] };
    const tryKey = (k) => {
      const text = this.storage.getItem(k);
      if (!text) return null;
      try { return this.validate(JSON.parse(text)); } catch (e) { return { ok: false, errors: ['JSON illisible : ' + e.message] }; }
    };
    const main = tryKey(this.key);
    if (main?.ok) { this.apply(main.data); return { status: 'loaded', warnings: main.warnings }; }
    if (main && !main.ok) {
      // On ne détruit jamais une sauvegarde illisible : on la met de côté.
      try { this.storage.setItem(this.key + '.corrupt', this.storage.getItem(this.key)); } catch { /* ignore */ }
      console.warn('[Save] sauvegarde principale invalide', main.errors);
      const backup = tryKey(this.key + '.backup');
      if (backup?.ok) { this.apply(backup.data); return { status: 'recovered', warnings: ['Sauvegarde principale invalide : copie de secours restaurée.', ...backup.warnings] }; }
      return { status: 'new', warnings: ['Sauvegarde invalide (conservée sous "' + this.key + '.corrupt").', ...main.errors] };
    }
    return { status: 'new', warnings: [] };
  }

  wipe() { if (this.storage) { this.storage.removeItem(this.key); this.storage.removeItem(this.key + '.backup'); } }

  // ------------------------------------------------------------------
  exportString() { return EXPORT_PREFIX + btoa(unescape(encodeURIComponent(JSON.stringify(this.serialize())))); }

  /** Importe après vérification. En cas d'erreur la partie actuelle n'est PAS touchée. */
  importString(text) {
    try {
      text = String(text || '').trim();
      const json = text.startsWith(EXPORT_PREFIX) ? decodeURIComponent(escape(atob(text.slice(EXPORT_PREFIX.length)))) : text;
      const res = this.validate(JSON.parse(json));
      if (!res.ok) return { ok: false, errors: res.errors, warnings: res.warnings };
      const backup = JSON.stringify(this.serialize());
      try { this.apply(res.data); } catch (err) { this.apply(this.validate(JSON.parse(backup)).data); return { ok: false, errors: ['Erreur à l\'application : ' + err.message] }; }
      this.save();
      return { ok: true, warnings: res.warnings };
    } catch (err) {
      return { ok: false, errors: ['Fichier illisible : ' + err.message] };
    }
  }

  // ------------------------------------------------------------------
  migrate(raw) {
    let v = raw.version;
    while (v < this.version) {
      const fn = MIGRATIONS[v];
      if (!fn) throw new Error(`Pas de migration depuis la version ${v}`);
      raw = fn(raw); v++; raw.version = v;
    }
    return raw;
  }

  /** Vérifie et répare une sauvegarde. Renvoie { ok, data, errors, warnings }. Ne modifie pas le jeu. */
  validate(raw) {
    const warnings = [], errors = [];
    const { data } = this.game;
    const cfg = data.config;
    if (!isObj(raw)) return { ok: false, errors: ['Format invalide (objet attendu)'], warnings };
    if (!Number.isInteger(raw.version) || raw.version < 1) return { ok: false, errors: ['Version de sauvegarde manquante'], warnings };
    if (raw.version > this.version) return { ok: false, errors: [`Sauvegarde d'une version plus récente (${raw.version} > ${this.version})`], warnings };
    try { raw = this.migrate(structuredClone(raw)); } catch (e) { return { ok: false, errors: ['Migration impossible : ' + e.message], warnings }; }

    const out = { version: this.version, savedAt: num(raw.savedAt, Date.now(), 0) };
    // Ressources
    out.resources = {};
    for (const r of cfg.resources) out.resources[r.id] = num(raw.resources?.[r.id], 0, 0);
    // Bâtiments
    out.buildings = {};
    for (const b of Object.values(data.buildings)) out.buildings[b.id] = int(raw.buildings?.[b.id], 0, 0, b.maxLevel);
    // Inventaire de gènes
    const geneUids = new Set();
    out.geneInventory = [];
    for (const g of Array.isArray(raw.geneInventory) ? raw.geneInventory : []) {
      if (!isObj(g) || typeof g.uid !== 'string' || geneUids.has(g.uid) || !data.genes[g.id]) { warnings.push(`Gène ignoré : ${g?.id}`); continue; }
      geneUids.add(g.uid);
      out.geneInventory.push({ uid: g.uid, id: g.id, level: int(g.level, 1, 1, data.genes[g.id].maxLevel ?? cfg.genes.maxLevel) });
    }
    out.geneFragments = {};
    for (const [id, n] of Object.entries(isObj(raw.geneFragments) ? raw.geneFragments : {})) if (data.genes[id] && n > 0) out.geneFragments[id] = int(n, 0, 0);
    // Créatures
    const slotIds = cfg.geneSlots.map((s) => s.id);
    const usedGenes = new Set(), cUids = new Set();
    out.creatures = [];
    for (const c of Array.isArray(raw.creatures) ? raw.creatures : []) {
      const sp = isObj(c) && data.species[c.speciesId];
      if (!sp || typeof c.uid !== 'string' || cUids.has(c.uid)) { warnings.push(`Créature ignorée : ${c?.name ?? '?'}`); continue; }
      cUids.add(c.uid);
      const stage = cfg.stages.find((s) => s.id === c.stage) || cfg.stages[0];
      const genes = {};
      for (const slot of slotIds) {
        const uid = c.genes?.[slot];
        const inst = out.geneInventory.find((g) => g.uid === uid);
        genes[slot] = inst && data.genes[inst.id].slot === slot && !usedGenes.has(uid) ? (usedGenes.add(uid), uid) : null;
        if (uid && !genes[slot]) warnings.push(`Gène invalide retiré de ${c.name}`);
      }
      const variants = Object.keys(sp.visual?.variants || { default: {} });
      out.creatures.push({
        uid: c.uid, speciesId: c.speciesId, name: String(c.name || sp.name).slice(0, 40),
        level: int(c.level, 1, 1, stage.maxLevel), xp: num(c.xp, 0, 0), stage: stage.id, genes,
        bonuses: isObj(c.bonuses) ? c.bonuses : {}, variant: variants.includes(c.variant) ? c.variant : variants[0],
        mutations: (Array.isArray(c.mutations) ? c.mutations : []).filter(isObj).slice(0, 12).map((m) => ({ name: String(m.name || 'Mutation').slice(0, 60), stat: typeof m.stat === 'string' ? m.stat : null, rare: !!m.rare })), createdAt: num(c.createdAt, Date.now())
      });
    }
    out.squad = (Array.isArray(raw.squad) ? raw.squad : []).filter((u, i, a) => cUids.has(u) && a.indexOf(u) === i);
    out.unlockedSpecies = (Array.isArray(raw.unlockedSpecies) ? raw.unlockedSpecies : []).filter((id) => data.species[id]);
    for (const id of cfg.startState.unlockedSpecies) if (!out.unlockedSpecies.includes(id)) out.unlockedSpecies.push(id);
    // Recherches
    const done = (Array.isArray(raw.research?.done) ? raw.research.done : []).filter((id) => data.research[id]);
    const a = raw.research?.active;
    out.research = { done: [...new Set(done)], active: isObj(a) && data.research[a.id] && Number.isFinite(a.endsAt) && !done.includes(a.id) ? { id: a.id, startedAt: num(a.startedAt, Date.now()), endsAt: a.endsAt } : null };
    // Incubations
    out.incubations = (Array.isArray(raw.incubations) ? raw.incubations : []).filter((e) => isObj(e) && data.species[e.species] && Number.isFinite(e.endsAt)).map((e) => ({ species: e.species, startedAt: num(e.startedAt, Date.now()), endsAt: e.endsAt }));
    // Donjons
    out.dungeons = {};
    for (const d of Object.values(data.dungeons)) {
      const p = raw.dungeons?.[d.id] || {};
      out.dungeons[d.id] = { unlocked: !!p.unlocked, clears: int(p.clears, 0, 0), bestRoom: int(p.bestRoom, 0, 0), firstCleared: !!p.firstCleared };
    }
    // Paramètres & stats
    const st = raw.settings || {};
    out.settings = {
      combatSpeed: cfg.combat.speeds.includes(st.combatSpeed) ? st.combatSpeed : 1,
      autoAdvance: st.autoAdvance !== false, autoExplore: !!st.autoExplore,
      autoExploreDungeon: data.dungeons[st.autoExploreDungeon] ? st.autoExploreDungeon : null,
      renderStyle: st.renderStyle === 'solid' ? 'solid' : 'wire', effects: st.effects !== false, quality: ['auto', 'high', 'low'].includes(st.quality) ? st.quality : 'auto', tutorialDone: !!st.tutorialDone
    };
    out.stats = { kills: 0, runsStarted: 0, runsCompleted: 0, runsFailed: 0, playSeconds: 0 };
    for (const k of Object.keys(out.stats)) out.stats[k] = int(raw.stats?.[k], 0, 0);
    out.idCounter = int(raw.idCounter, 1, 1);
    return { ok: true, data: out, errors, warnings };
  }

  /** Applique des données DÉJÀ validées sur le jeu. */
  apply(clean) {
    const g = this.game, s = g.state;
    s.reset();
    s.resources = clean.resources; s.buildings = clean.buildings;
    s.geneInventory = clean.geneInventory; s.geneFragments = clean.geneFragments;
    s.unlockedSpecies = clean.unlockedSpecies; s.research = clean.research; s.incubations = clean.incubations;
    s.dungeons = clean.dungeons; s.settings = clean.settings; s.stats = clean.stats;
    s.idCounter = clean.idCounter; s.lastSave = clean.savedAt;
    g.research.invalidate();
    s.creatures = clean.creatures.map((c) => g.factory.fromSave(c));
    s.squad = clean.squad;
    g.squad.sanitize();
    g.recalcAll();
    g.dungeons.refreshUnlocks();
    g.bus.emit('state:loaded', {});
  }
}
