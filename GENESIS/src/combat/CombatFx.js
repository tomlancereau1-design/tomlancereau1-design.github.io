/**
 * Effets visuels de combat (100% procéduraux : formes + tweens Phaser, aucun fichier requis).
 *  - impacts (coups, critiques, éclats), projectiles avec traînée, lancement de compétence (anneaux, zone d'effet)
 *  - soins, mort (explosion), tremblement d'écran sur critique / boss
 *  - auras de statuts dessinées en continu : poison (bulles), brûlure (flammes), étourdissement (étoiles),
 *    ralentissement (givre), rage (chevrons), bouclier. Le champ "fx" d'un statut (skills.json) choisit l'aura.
 * Désactivable : Paramètres -> Effets visuels (settings.effects).
 */
import { Perf } from '../core/Perf.js';
const hex = (c) => Phaser.Display.Color.HexStringToColor(c).color;
const MAX_OBJECTS = 160;

export class CombatFx {
  constructor(scene) { this.s = scene; this.count = 0; }

  get on() { return this.s.g.state.settings.effects !== false; }
  speed() { return this.s.g.state.settings.combatSpeed || 1; }

  /** Objet temporaire animé puis détruit (plafonné pour garder de bonnes performances à x4). */
  spawn(make, tween, duration) {
    if (this.count >= Perf.maxFx) return null;
    const o = make(); this.count++;
    this.s.tweens.add({ targets: o, ...tween, duration: duration / this.speed(), onComplete: () => { o.destroy(); this.count--; } });
    return o;
  }

  burst(x, y, color, n = 8, dist = 26, size = 3, dur = 420) {
    if (!this.on) return;
    const c = hex(color);
    if (Perf.low) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + Math.random() * 0.6, d = dist * (0.5 + Math.random() * 0.7);
      this.spawn(() => this.s.add.circle(x, y, size * (0.6 + Math.random() * 0.8), c).setDepth(900), { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, alpha: 0, scale: 0.3 }, dur);
    }
  }

  ring(x, y, radius, color, dur = 450, width = 2) {
    if (!this.on) return;
    const r0 = 6;
    this.spawn(() => this.s.add.circle(x, y, r0, hex(color), 0).setStrokeStyle(width, hex(color)).setDepth(850), { scale: radius / r0, alpha: 0 }, dur);
  }

  slash(x, y, color = '#ffffff') {
    if (!this.on) return;
    const o = this.spawn(() => this.s.add.rectangle(x, y, 8, 3, hex(color)).setAngle(-60 + Math.random() * 120).setDepth(900), { scaleX: 4, alpha: 0 }, 220);
    return o;
  }

  shake(intensity = 0.004, ms = 110) { if (this.on) this.s.cameras.main.shake(ms / this.speed(), intensity); }

  // ---------- événements de combat ----------
  hit({ source, target, crit, dot, skill }) {
    if (!this.on) return;
    if (dot) { this.burst(target.x, target.y, target.statuses.some((s) => s.id === 'burn') ? '#ff9f1c' : '#9dff00', 3, 14, 2, 300); return; }
    const color = skill?.color || (source?.team === 'player' ? '#e8ffff' : '#ffb3b3');
    this.slash(target.x, target.y, color);
    this.burst(target.x, target.y, crit ? '#ffd166' : color, crit ? 12 : 5, crit ? 34 : 20, crit ? 3.5 : 2.5, 380);
    if (crit) { this.ring(target.x, target.y, 34, '#ffd166', 350, 3); this.shake(0.005, 120); }
    else if (target.isBoss) this.shake(0.0015, 70);
  }

  skill({ unit, skill, targets }) {
    if (!this.on) return;
    const color = skill.color || '#ff79c6';
    this.ring(unit.x, unit.y, 46, color, 500, 3);
    if (skill.type === 'damage' && skill.aoeRadius && targets[0]) { this.ring(targets[0].x, targets[0].y, skill.aoeRadius, color, 600, 3); this.burst(targets[0].x, targets[0].y, color, 14, skill.aoeRadius * 0.7, 3, 520); this.shake(0.004, 130); }
    if (skill.type === 'buff') for (const t of targets) this.burst(t.x, t.y + 10, color, 6, 18, 2.5, 600);
  }

  heal({ target }) {
    if (!this.on) return;
    for (let i = 0; i < 4; i++) {
      const x = target.x + (Math.random() - 0.5) * 24;
      this.spawn(() => this.s.add.text(x, target.y + 6, '+', { fontFamily: 'monospace', fontSize: '16px', color: '#50fa7b', stroke: '#003b1a', strokeThickness: 3 }).setOrigin(0.5).setDepth(900), { y: target.y - 34, alpha: 0 }, 700 + i * 90);
    }
    this.ring(target.x, target.y, 28, '#50fa7b', 500);
  }

  status({ target, id }) {
    if (!this.on) return;
    const def = this.s.g.data.statuses[id];
    if (!def) return;
    this.burst(target.x, target.y, def.color || '#ffffff', 7, 24, 2.5, 450);
    this.s.floatText(target, def.name, def.color || '#ffffff', 11, -40);
  }

  death({ unit }) {
    if (!this.on) return;
    const c = unit.team === 'player' ? '#00e5ff' : '#ff5555';
    this.burst(unit.x, unit.y, c, unit.isBoss ? 28 : 14, unit.isBoss ? 80 : 44, 3.5, 700);
    this.ring(unit.x, unit.y, unit.isBoss ? 90 : 50, c, 600, 3);
    this.shake(unit.isBoss ? 0.01 : 0.003, unit.isBoss ? 300 : 120);
  }

  /** Arc électrique (mutation conductrice) : ligne brisée éphémère. */
  arc(from, to) {
    if (!this.on) return;
    const g = this.s.add.graphics().setDepth(520); g.lineStyle(2, 0xfff44f, 1).beginPath().moveTo(from.x, from.y);
    for (let i = 1; i < 4; i++) g.lineTo(from.x + (to.x - from.x) * i / 4 + (Math.random() - 0.5) * 16, from.y + (to.y - from.y) * i / 4 + (Math.random() - 0.5) * 16);
    g.lineTo(to.x, to.y).strokePath();
    this.s.tweens.add({ targets: g, alpha: 0, duration: 250 / this.speed(), onComplete: () => g.destroy() });
  }

  projectile(from, to, color) {
    if (!this.on) return this.s.tweens.add({ targets: this.s.add.circle(from.x, from.y, 4, hex(color)).setDepth(500), x: to.x, y: to.y, duration: 180 / this.speed(), onComplete: (t) => t.targets[0].destroy() });
    const p = this.s.add.circle(from.x, from.y, 4, hex(color)).setDepth(500);
    let n = 0;
    this.s.tweens.add({
      targets: p, x: to.x, y: to.y, duration: 200 / this.speed(),
      onUpdate: () => { if (++n % 2 === 0) this.spawn(() => this.s.add.circle(p.x, p.y, 3, hex(color), 0.7).setDepth(490), { alpha: 0, scale: 0.2 }, 250); },
      onComplete: () => { p.destroy(); this.burst(to.x, to.y, color, 4, 12, 2, 250); }
    });
  }

  // ---------- auras de statuts (appelé à chaque frame, g = Graphics effacé à chaque frame) ----------
  auras(g, units, t) {
    if (!this.on) return;
    const defs = this.s.g.data.statuses;
    for (const u of units) {
      if (!u.alive) continue;
      const r = u.radius;
      for (const st of u.statuses) {
        const def = defs[st.id] || {}, col = hex(def.color || '#ffffff'), fx = def.fx;
        if (fx === 'bubbles') {
          for (let i = 0; i < 4; i++) { const ph = (t * 0.9 + i / 4) % 1; g.fillStyle(col, 0.85 * (1 - ph)).fillCircle(u.x + Math.sin(t * 3 + i * 2) * (r * 0.7), u.y + r - ph * (r * 2.4), 2 + (1 - ph) * 1.5); }
        } else if (fx === 'flames') {
          for (let i = 0; i < 5; i++) { const ph = (t * 1.6 + i / 5) % 1, x = u.x + (i - 2) * (r * 0.4) + Math.sin(t * 8 + i) * 2, y = u.y + r * 0.6 - ph * (r * 2.2); g.fillStyle(ph < 0.5 ? 0xff9f1c : 0xff3b1c, 0.9 * (1 - ph)).fillTriangle(x - 3, y + 4, x + 3, y + 4, x, y - 5 * (1 - ph) - 2); }
        } else if (fx === 'stars') {
          for (let i = 0; i < 3; i++) { const a = t * 5 + (i * Math.PI * 2) / 3, x = u.x + Math.cos(a) * (r * 0.9), y = u.y - r - 8 + Math.sin(a) * 4; g.fillStyle(col, 1).fillCircle(x, y, 2.6); g.lineStyle(1, col, 1).lineBetween(x - 4, y, x + 4, y).lineBetween(x, y - 4, x, y + 4); }
        } else if (fx === 'frost') {
          g.lineStyle(1.5, col, 0.8).strokeCircle(u.x, u.y, r + 4 + Math.sin(t * 4) * 1);
          for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + t * 0.8; g.lineStyle(1, col, 0.8).lineBetween(u.x + Math.cos(a) * (r + 3), u.y + Math.sin(a) * (r + 3), u.x + Math.cos(a) * (r + 9), u.y + Math.sin(a) * (r + 9)); }
        } else if (fx === 'rage') {
          for (let i = 0; i < 3; i++) { const ph = (t * 1.4 + i / 3) % 1, x = u.x + (i - 1) * (r * 0.8), y = u.y - ph * (r * 2.2) + r * 0.4; g.lineStyle(2, col, 1 - ph).lineBetween(x - 4, y + 3, x, y - 2).lineBetween(x, y - 2, x + 4, y + 3); }
        } else if (fx === 'shield') {
          g.lineStyle(2, col, 0.55 + Math.sin(t * 5) * 0.2).strokeCircle(u.x, u.y, r + 6);
          g.fillStyle(col, 0.1).fillCircle(u.x, u.y, r + 6);
        } else { g.lineStyle(1.5, col, 0.7).strokeCircle(u.x, u.y, r + 4); }
      }
    }
  }
}
