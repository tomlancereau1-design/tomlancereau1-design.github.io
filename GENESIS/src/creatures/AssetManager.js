/**
 * Chargement paresseux et tolérant des images (sprites). Une image absente ou en erreur n'est JAMAIS bloquante :
 * get() renvoie null et le rendu utilise le placeholder. Chaque échec n'est signalé qu'une fois dans la console.
 */
export class AssetManager {
  constructor() { this.cache = new Map(); } // src -> { status: 'loading'|'ok'|'error', img }

  /** Renvoie { img } si l'image est prête, sinon null (et lance le chargement si besoin). */
  get(src) {
    if (!src || typeof Image === 'undefined') return null;
    const e = this.cache.get(src);
    if (!e) { this.load(src); return null; }
    return e.status === 'ok' ? e : null;
  }

  load(src) {
    if (this.cache.has(src)) return this.cache.get(src).promise;
    const entry = { status: 'loading', img: new Image() };
    entry.promise = new Promise((resolve) => {
      entry.img.onload = () => { entry.status = 'ok'; resolve(true); };
      entry.img.onerror = () => { entry.status = 'error'; console.warn(`[Assets] image introuvable : ${src} (placeholder utilisé)`); resolve(false); };
    });
    this.cache.set(src, entry);
    entry.img.src = src;
    return entry.promise;
  }

  /** Parcourt récursivement les données et précharge toutes les valeurs "src" sans jeton {…}. */
  async preloadFromData(data, timeoutMs = 4000) {
    const srcs = new Set();
    const walk = (o) => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if ((k === 'src' || k === 'sprite' || k === 'background') && typeof v === 'string' && !v.includes('{')) srcs.add(v);
        else walk(v);
      }
    };
    walk([data.species, data.genes, data.enemies, data.dungeons]);
    await Promise.race([Promise.all([...srcs].map((s) => this.load(s))), new Promise((r) => setTimeout(r, timeoutMs))]);
    return srcs.size;
  }
}
