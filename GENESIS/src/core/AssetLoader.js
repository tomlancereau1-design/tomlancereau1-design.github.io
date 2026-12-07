// Chargeur de ressources graphiques / audio piloté par assets.json.
// Principe : un id de sprite absent du manifeste, ou dont le fichier est introuvable,
// renvoie null -> le moteur de rendu dessine alors un placeholder. Rien ne bloque jamais le jeu.

export class AssetLoader {
  constructor() {
    this.images = new Map();   // id -> { img, def, fw, fh }
    this.audio = new Map();    // id -> { el, def }
    this.missing = [];         // ids déclarés mais fichier introuvable
    this.declared = 0;
    this.base = 'assets/';
  }

  async load(manifest = {}) {
    if (typeof Image === 'undefined') return this.stats(); // environnement sans DOM (tests Node)
    this.base = manifest.basePath ?? 'assets/';
    const sprites = manifest.sprites || {};
    const audio = manifest.audio || {};
    const jobs = [];

    for (const [id, def] of Object.entries(sprites)) {
      this.declared++;
      jobs.push(new Promise((resolve) => {
        const img = new Image();
        const timer = setTimeout(() => { this.missing.push(id); resolve(); }, 8000);
        img.onload = () => {
          clearTimeout(timer);
          this.images.set(id, { img, def, fw: def.frameWidth || img.naturalWidth, fh: def.frameHeight || img.naturalHeight });
          resolve();
        };
        img.onerror = () => { clearTimeout(timer); this.missing.push(id); resolve(); };
        img.src = this.base + def.file;
      }));
    }

    for (const [id, def] of Object.entries(audio)) {
      this.declared++;
      try {
        const el = new Audio(this.base + def.file);
        el.preload = 'auto';
        el.addEventListener('canplaythrough', () => this.audio.set(id, { el, def }), { once: true });
        el.addEventListener('error', () => this.missing.push(id), { once: true });
      } catch { this.missing.push(id); }
    }

    await Promise.all(jobs);
    if (this.missing.length) console.info(`[assets] ${this.missing.length} ressource(s) déclarée(s) mais introuvable(s) -> placeholders :`, this.missing);
    return this.stats();
  }

  stats() { return { declared: this.declared, loaded: this.images.size + this.audio.size, missing: this.missing.length }; }

  /** Renvoie l'entrée chargée pour un id de sprite, ou null (=> placeholder). */
  get(id) { return id ? this.images.get(id) || null : null; }

  /** Rectangle source (frame) pour l'animation demandée à l'instant t (secondes). */
  frame(id, anim = 'idle', t = 0) {
    const a = this.images.get(id);
    if (!a) return null;
    const { def, fw, fh } = a;
    const an = def.animations?.[anim] || def.animations?.idle || { row: 0, frames: def.frames || 1, fps: def.fps || 8, loop: true };
    const frames = Math.max(1, an.frames || 1);
    const idx = an.loop === false ? Math.min(frames - 1, Math.floor(t * (an.fps || 8))) : Math.floor(t * (an.fps || 8)) % frames;
    return { sx: idx * fw, sy: (an.row || 0) * fh, sw: fw, sh: fh };
  }

  playSfx(id) {
    const a = this.audio.get(id);
    if (!a) return;
    try { const el = a.el.cloneNode(); el.volume = a.def.volume ?? 0.6; el.play().catch(() => {}); } catch { /* son optionnel */ }
  }
}
