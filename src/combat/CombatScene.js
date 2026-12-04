import { Perf } from '../core/Perf.js';
import { CombatFx } from './CombatFx.js';
import { resolveCreatureLayers, resolveEnemyLayers, drawLayers } from '../creatures/CreatureRenderer.js';

/**
 * Scène Phaser 3 : AFFICHE le combat (la logique est dans CombatManager).
 * Chaque unité est dessinée par CreatureRenderer sur une CanvasTexture => mêmes couches/placeholders/animations
 * que dans les portraits de l'interface. Phaser sert ici de moteur de scène 2D (caméra, tweens, effets, boucle).
 * `Phaser` est une variable globale (vendor/phaser.min.js chargé dans index.html).
 */
export class CombatScene extends Phaser.Scene {
  constructor() { super('combat'); }

  init(data) { this.g = data.game; this.assets = data.assets; }

  create() {
    const cfg = this.g.data.config.combat;
    this.W = cfg.arena.width; this.H = cfg.arena.height;
    this.views = new Map();
    this.arenaObjs = [];
    this.texCounter = 0;
    this.active = true; this.floats = 0;
    this.hud = this.add.graphics().setDepth(1000);
    this.auraGfx = this.add.graphics().setDepth(900);
    this.fx = new CombatFx(this);
    this.idleText = this.add.text(this.W / 2, this.H / 2, 'Aucune exploration en cours\nChoisissez un donjon et lancez l\'exploration', { fontFamily: 'monospace', fontSize: '16px', color: '#5f7a99', align: 'center' }).setOrigin(0.5).setDepth(5);
    this.drawArena(null);
    this.g.bus.on('dungeon:combat', ({ combat }) => this.bindCombat(combat));
    this.g.bus.on('dungeon:finished', () => this.showIdle());
    this.g.bus.on('dungeon:event', () => this.showIdle(true));
    if (this.g.dungeons.run?.combat) this.bindCombat(this.g.dungeons.run.combat);
  }

  // ---------- Arène ----------
  ensureTexture(src) {
    const a = this.assets.get(src);
    if (!a) return null;
    const key = 'asset:' + src;
    if (!this.textures.exists(key)) this.textures.addImage(key, a.img);
    return key;
  }

  drawArena(dungeon) {
    this.arenaObjs.forEach((o) => o.destroy());
    this.arenaObjs = [];
    const r = this.g.data.config.render.arena, v = dungeon?.visual || {};
    const floor = this.add.graphics().setDepth(0);
    floor.fillStyle(Phaser.Display.Color.HexStringToColor(v.floorColor || r.floorColor).color, 1).fillRect(0, 0, this.W, this.H);
    const tileKey = v.tile?.src && this.ensureTexture(v.tile.src);
    const bgKey = v.background && this.ensureTexture(v.background);
    if (tileKey) this.arenaObjs.push(this.add.tileSprite(0, 0, this.W, this.H, tileKey).setOrigin(0).setDepth(0.1));
    else if (!bgKey) {
      floor.lineStyle(1, Phaser.Display.Color.HexStringToColor(v.gridColor || r.gridColor).color, 1);
      for (let x = 0; x <= this.W; x += r.tileSize) floor.lineBetween(x, 0, x, this.H);
      for (let y = 0; y <= this.H; y += r.tileSize) floor.lineBetween(0, y, this.W, y);
    }
    if (bgKey) this.arenaObjs.push(this.add.image(0, 0, bgKey).setOrigin(0).setDisplaySize(this.W, this.H).setDepth(0.1));
    this.arenaObjs.push(floor);
  }

  showIdle(event = false) {
    this.idleText.setText(event ? 'Événement…' : 'Exploration terminée').setVisible(true);
    this.clearViews();
  }

  clearViews() {
    for (const v of this.views.values()) { v.img.destroy(); v.label.destroy(); this.textures.remove(v.key); }
    this.views.clear();
  }

  // ---------- Liaison avec un combat ----------
  bindCombat(combat) {
    this.clearViews();
    this.combat = combat;
    this.idleText.setVisible(false);
    const run = this.g.dungeons.run;
    this.drawArena(run ? this.g.dungeons.def(run.dungeonId) : null);
    for (const u of combat.units) this.createView(u);
    const b = combat.bus;
    const raw = b.on.bind(b);
    b.on = (ev, fn) => raw(ev, (e) => { if (this.active || ev === 'spawn') fn(e); });
    b.on('hit', (e) => { this.floatText(e.target, `${e.amount}`, e.dot ? '#9dff00' : e.crit ? '#ffd166' : '#ffffff', e.crit ? 20 : 14); this.fx.hit(e); });
    b.on('miss', ({ target, dodged }) => this.floatText(target, dodged ? 'Esquive' : 'Raté', '#8a94a6', 12));
    b.on('heal', (e) => { this.floatText(e.target, `+${e.amount}`, '#50fa7b', 14); this.fx.heal(e); });
    b.on('skill', (e) => { this.floatText(e.unit, e.skill.name, e.skill.color || '#ff79c6', 12, -34); this.fx.skill(e); });
    b.on('status', (e) => this.fx.status(e));
    b.on('spawn', ({ unit }) => { this.createView(unit); this.fx.burst(unit.x, unit.y, '#c792ea', 10, 30); });
    b.on('shield', (e) => this.fx.ring(e.target.x, e.target.y, 34, '#00e5ff', 500, 3));
    b.on('buff', (e) => this.fx.burst(e.unit.x, e.unit.y - 10, e.color || '#ffd166', 5, 18, 2, 380));
    b.on('arc', ({ from, to }) => this.fx.arc?.(from, to));
    b.on('blink', (e) => { const p = e.to || e.from; this.fx.burst(p.x, p.y, '#e0e0ff', 8, 22); });
    b.on('attack', ({ attacker, target, ranged }) => { if (ranged) this.projectile(attacker, target); });
    b.on('death', (e) => { const v = this.views.get(e.unit.uid); if (v) { v.img.setAlpha(0.25); v.label.setAlpha(0.25); } this.fx.death(e); });
  }

  createView(unit) {
    const src = unit.cloneOf || unit;
    const spec = unit.team === 'player'
      ? resolveCreatureLayers(this.g, this.g.state.getCreature(src.source.uid))
      : resolveEnemyLayers(this.g, this.g.data.enemies[unit.source.id]);
    const body = Math.max(spec.size.width, spec.size.height) * spec.scale * (unit.isBoss ? 1 : 1);
    const size = Math.ceil(body * 2.4);
    const key = `unit${this.texCounter++}`;
    const tex = this.textures.createCanvas(key, size, size);
    const img = this.add.image(unit.x, unit.y, key).setDepth(10);
    const label = this.add.text(unit.x, unit.y, unit.name, { fontFamily: 'monospace', fontSize: '10px', color: unit.team === 'player' ? '#8be9fd' : '#ff9aa2' }).setOrigin(0.5).setDepth(11);
    this.views.set(unit.uid, { unit, spec, tex, img, label, key, size, lastDraw: -1 });
  }

  // ---------- Effets ----------
  speed() { return this.g.state.settings.combatSpeed; }

  floatText(unit, text, color, size = 14, dy = -24) {
    if (!this.active || this.floats >= (Perf.low ? 14 : 30)) return;
    this.floats++;
    const t = this.add.text(unit.x + (Math.random() - 0.5) * 14, unit.y + dy, text, { fontFamily: 'monospace', fontSize: size + 'px', color, stroke: '#000', strokeThickness: 3 }).setOrigin(0.5).setDepth(2000);
    this.tweens.add({ targets: t, y: t.y - 26, alpha: 0, duration: 800 / this.speed(), onComplete: () => { t.destroy(); this.floats--; } });
  }

  projectile(from, to) {
    this.fx.projectile(from, to, from.team === 'player' ? '#00e5ff' : '#ff6b6b');
  }

  // ---------- Boucle ----------
  /** Caméra dynamique (petits écrans) : zoome et suit le groupe d'unités vivantes pour que le combat reste lisible. */
  updateCamera(delta) {
    const cam = this.cameras.main;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700 || window.innerWidth < 700;
    const alive = this.combat ? this.combat.units.filter((u) => u.alive && !u.temp) : [];
    let tz = 1, cx = this.W / 2, cy = this.H / 2;
    if (small && alive.length) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const u of alive) { x0 = Math.min(x0, u.x); x1 = Math.max(x1, u.x); y0 = Math.min(y0, u.y); y1 = Math.max(y1, u.y); }
      const pad = 110, bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2;
      tz = Math.max(1, Math.min(2.1, this.W / bw, this.H / bh));
      cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
    }
    const k = 1 - Math.exp(-delta / 220);
    const z = cam.zoom + (tz - cam.zoom) * k;
    cam.setZoom(z);
    const hw = this.W / (2 * z), hh = this.H / (2 * z);
    cx = Math.max(hw, Math.min(this.W - hw, cx)); cy = Math.max(hh, Math.min(this.H - hh, cy));
    const px = cam.midPoint.x, py = cam.midPoint.y;
    cam.centerOn(px + (cx - px) * k, py + (cy - py) * k);
  }

  update(time, delta) {
    this.updateCamera(delta);
    this.g.dungeons.stepCombat(Math.min(delta, 100) / 1000);
    const t = time / 1000;
    this.hud.clear(); this.auraGfx.clear();
    if (this.combat) this.fx.auras(this.auraGfx, this.combat.units, t);
    for (const v of this.views.values()) {
      const u = v.unit;
      v.img.setPosition(u.x, u.y);
      v.img.setFlipX(false);
      v.img.setAlpha(!u.alive ? 0.25 : u.temp ? 0.55 : 1);
      const tintOf = (id) => (u.hasStatus(id));
      v.img.setTint(u.hurtT > 0 ? 0xff7777 : tintOf('poison') ? 0xb6ffb0 : tintOf('burn') ? 0xffc27a : tintOf('slow') ? 0xaedcff : tintOf('stun') ? 0xfff2a8 : 0xffffff);
      if (!u.alive) v.img.setDepth(5); else v.img.setDepth(10 + u.y / 1000);
      if (t - v.lastDraw > Perf.unitRedrawS) {
        v.lastDraw = t;
        const ctx = v.tex.getContext();
        ctx.clearRect(0, 0, v.size, v.size);
        const anim = u.hurtT > 0 && u.alive ? 'hurt' : (u.anim === 'attack' && u.animT > 0.3 ? 'idle' : u.anim);
        drawLayers(ctx, v.spec, v.size / 2, v.size / 2, { assets: this.assets, time: t, animT: u.animT, anim, flip: u.facing < 0, fps: this.g.data.config.render.animFps });
        v.tex.refresh();
      }
      const bodyH = Math.max(v.spec.size.height * v.spec.scale, u.radius * 2);
      v.label.setPosition(u.x, u.y - bodyH / 2 - 16);
      if (u.alive) {
        const w = Math.max(30, u.radius * 2.2), x = u.x - w / 2, y = u.y - bodyH / 2 - 9;
        this.hud.fillStyle(0x000000, 0.7).fillRect(x - 1, y - 1, w + 2, 6);
        this.hud.fillStyle(u.team === 'player' ? 0x39ff14 : 0xff3860, 1).fillRect(x, y, w * Math.max(0, u.hp / u.maxHp), 4);
        u.statuses.forEach((s, i) => this.hud.fillStyle(Phaser.Display.Color.HexStringToColor(this.g.data.statuses[s.id]?.color || '#ffffff').color, 1).fillCircle(x + 3 + i * 8, y + 9, 3));
      }
    }
  }
}
