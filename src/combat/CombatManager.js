import { EventBus } from '../core/EventBus.js';
import { DamageCalculator } from './DamageCalculator.js';
import { updateUnitAI, edgeDist } from './CombatAI.js';
import { Unit } from './Unit.js';

/**
 * Logique de combat temps réel, SANS dépendance à Phaser (le rendu est dans CombatScene.js).
 * update(dt) fait avancer la simulation ; la scène Phaser (ou un test) l'appelle.
 * Événements émis sur `this.bus` : attack, hit, miss, skill, heal, status, death, victory, defeat.
 */
export class CombatManager {
  constructor(game, rng = Math.random) {
    this.cfg = game.data.config.combat;
    this.statusDefs = game.data.statuses;
    this.rng = rng;
    this.bus = new EventBus();
    this.units = [];
    this.state = 'idle'; // idle | running | victory | defeat
    this.time = 0;
  }

  get width() { return this.cfg.arena.width; }
  get height() { return this.cfg.arena.height; }

  living(team) { return this.units.filter((u) => u.alive && u.team === team); }

  /** Place les unités : le joueur à gauche (selon la position), les ennemis à droite. */
  setup(players, enemies) {
    this.units = [...players, ...enemies];
    this.time = 0;
    for (const p of players) { p.x = p.spawn.x * this.width; p.y = p.spawn.y * this.height; }
    const { xMin, xMax } = this.cfg.enemySpawn;
    enemies.forEach((e, i) => {
      e.x = this.width * (xMin + this.rng() * (xMax - xMin));
      e.y = (this.height * (i + 1)) / (enemies.length + 1) + (this.rng() - 0.5) * 30;
    });
    this.state = this.units.length && players.length && enemies.length ? 'running' : 'idle';
  }

  /** Avance la simulation de `dt` secondes (découpé en sous-pas pour la stabilité). */
  update(dt) {
    if (this.state !== 'running') return;
    const maxStep = this.cfg.maxSubstep;
    while (dt > 1e-6 && this.state === 'running') {
      const step = Math.min(dt, maxStep);
      this.step(step);
      dt -= step;
    }
  }

  step(dt) {
    this.time += dt;
    for (const u of this.units) {
      if (!u.alive) continue;
      u.animT += dt; u.hurtT = Math.max(0, u.hurtT - dt);
      u.cd -= dt; u.gcd -= dt;
      const cdr = 1 + (u.passives.cdr || 0);
      for (const s of u.skills) s.cdLeft -= dt * cdr;
      this.tickStatuses(u, dt);
      if (!u.alive) continue;
      if (u.life !== Infinity && (u.life -= dt) <= 0) { this.kill(u, null); continue; }
      if (u.stats.regen > 0) u.hp = Math.min(u.maxHp, u.hp + u.stats.regen * dt);
      this.tickPassives(u, dt);
      updateUnitAI(u, this, dt);
    }
    this.resolveCollisions();
    this.checkEnd();
  }

  /** Passifs actifs en continu : symbiose (partage de régénération) et croissance (bonus au fil du combat). */
  tickPassives(u, dt) {
    const p = u.passives;
    if (p.symbiosis && u.stats.regen > 0) {
      const ally = this.living(u.team).filter((a) => a !== u && a.hp < a.maxHp).reduce((m, a) => (!m || a.hp / a.maxHp < m.hp / m.maxHp ? a : m), null);
      if (ally) ally.hp = Math.min(ally.maxHp, ally.hp + u.stats.regen * p.symbiosis * dt);
    }
    if (p.growth && u.stacks.growth < p.growth.max && (u.growthT += dt) >= p.growth.every) {
      u.growthT = 0; u.stacks.growth++;
      this.bus.emit('buff', { unit: u, color: '#ffd166' });
    }
  }

  // ---------- Collisions ----------
  resolveCollisions() {
    const alive = this.units.filter((u) => u.alive);
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i], b = alive[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const min = a.radius + b.radius, d = Math.hypot(dx, dy);
        if (d < min) {
          const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0;
          const push = (min - d) / 2;
          a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        }
      }
    }
    for (const u of alive) {
      u.x = Math.max(u.radius, Math.min(this.width - u.radius, u.x));
      u.y = Math.max(u.radius, Math.min(this.height - u.radius, u.y));
    }
  }

  // ---------- Actions ----------
  basicAttack(attacker, target) {
    const ranged = attacker.attack.range > this.cfg.projectileRangeThreshold;
    const p = attacker.passives;
    const strikes = p.doubleStrike && this.rng() < p.doubleStrike ? 2 : 1;
    for (let n = 0; n < strikes && target.alive; n++) {
      const r = DamageCalculator.roll(attacker, target, attacker.attack.power, this.cfg, this.statusDefs, { rng: this.rng });
      this.bus.emit('attack', { attacker, target, ranged, hit: r.hit });
      if (!r.hit) { this.bus.emit('miss', { attacker, target, dodged: r.dodged }); continue; }
      this.applyDamage(attacker, target, r.damage, { crit: r.crit });
      if (!target.alive) continue;
      for (const h of p.onHit || []) this.applyStatus(target, h, attacker);
      if (p.shock && this.rng() < p.shock.chance) this.discharge(attacker, target, p.shock);
    }
  }

  /** Décharge électrique : frappe un autre ennemi proche de la cible. */
  discharge(attacker, from, shock) {
    const foe = this.living(from.team).filter((u) => u !== from && Math.hypot(u.x - from.x, u.y - from.y) <= (shock.radius || 100)).sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
    if (!foe) return;
    this.bus.emit('arc', { from, to: foe });
    this.applyDamage(attacker, foe, attacker.eff('atk', this.statusDefs) * (shock.power || 0.5), { arc: true });
  }

  useSkill(unit, s, targets) {
    const sk = s.def;
    this.bus.emit('skill', { unit, skill: sk, targets });
    unit.anim = 'attack'; unit.animT = 0;
    if (sk.type === 'damage') {
      const main = targets[0];
      const victims = sk.aoeRadius ? this.living(main.team).filter((t) => Math.hypot(t.x - main.x, t.y - main.y) <= sk.aoeRadius + t.radius) : [main];
      for (const v of victims) {
        const r = DamageCalculator.roll(unit, v, sk.power || 1, this.cfg, this.statusDefs, { canMiss: false, rng: this.rng });
        this.applyDamage(unit, v, r.damage, { crit: r.crit, skill: sk });
        if (v.alive && sk.status) this.applyStatus(v, sk.status, unit);
      }
    } else if (sk.type === 'heal') {
      for (const t of targets) {
        const amount = Math.round(unit.eff('atk', this.statusDefs) * (sk.healAtkMult || 0) + t.maxHp * (sk.healPct || 0));
        this.heal(unit, t, amount);
      }
    } else if (sk.type === 'buff') {
      for (const t of targets) if (sk.status) this.applyStatus(t, sk.status, unit);
    } else if (sk.type === 'shield') {
      for (const t of targets) {
        t.shield += Math.round(unit.eff('atk', this.statusDefs) * (sk.shieldAtkMult || 0) + t.maxHp * (sk.shieldPct || 0));
        this.bus.emit('shield', { source: unit, target: t });
      }
    } else if (sk.type === 'blink') {
      const t = targets[0], dir = unit.team === 'player' ? 1 : -1;
      this.bus.emit('blink', { unit, from: { x: unit.x, y: unit.y } });
      unit.x = t.x + dir * (t.radius + unit.radius + 2); unit.y = t.y;
      this.bus.emit('blink', { unit, to: { x: unit.x, y: unit.y } });
    } else if (sk.type === 'summon') {
      this.summon(unit, sk);
    }
  }

  /** Réplique temporaire (mutation duplicatrice) : copie affaiblie qui disparaît au bout de `duration` s. */
  summon(unit, sk) {
    const m = sk.statMult ?? 0.5;
    const stats = { ...unit.stats, hp: Math.round(unit.stats.hp * m), atk: unit.stats.atk * m, def: unit.stats.def * m, regen: 0 };
    const rep = new Unit({ uid: `rep${this.units.length}_${Math.floor(this.time * 10)}`, team: unit.team, name: `${unit.name} (réplique)`, stats, attack: { ...unit.attack }, ai: unit.ai, radius: unit.radius, aggro: 1.5, temp: true, life: sk.duration || 8, cloneOf: unit.cloneOf || unit });
    rep.x = unit.x + (unit.team === 'player' ? -18 : 18); rep.y = unit.y + (this.rng() - 0.5) * 40;
    this.units.push(rep);
    this.bus.emit('spawn', { unit: rep });
  }

  applyDamage(source, target, amount, { crit = false, skill = null, dot = false, arc = false, reflected = false } = {}) {
    if (!target.alive) return 0;
    amount = Math.max(0, Math.round(amount));
    let absorbed = 0;
    if (target.shield > 0 && amount > 0) { absorbed = Math.min(target.shield, amount); target.shield -= absorbed; amount -= absorbed; }
    target.hp -= amount;
    target.hurtT = 0.15;
    this.bus.emit('hit', { source, target, amount, crit, skill, dot, absorbed, arc });
    const tp = target.passives;
    if (amount > 0 && tp.adaptive && target.stacks.adapt < tp.adaptive.max) target.stacks.adapt++;
    if (amount > 0 && source && !dot && !reflected) {
      if (tp.reflect && source.alive) this.applyDamage(target, source, amount * tp.reflect, { reflected: true });
      if (source.passives.lifesteal) this.heal(source, source, amount * source.passives.lifesteal);
    }
    if (target.hp <= 0) this.kill(target, source);
    return amount;
  }

  heal(source, target, amount) {
    if (!target.alive) return;
    const real = Math.min(target.maxHp - target.hp, amount);
    target.hp += real;
    this.bus.emit('heal', { source, target, amount: Math.round(real) });
  }

  applyStatus(target, { id, duration, chance = 1 }, source) {
    if (!this.statusDefs[id] || this.rng() > chance || !target.alive) return;
    const existing = target.statuses.find((s) => s.id === id);
    const power = source ? source.eff('atk', this.statusDefs) : 0;
    if (existing) { existing.remaining = Math.max(existing.remaining, duration); existing.power = power; }
    else target.statuses.push({ id, remaining: duration, power, tickT: 0 });
    this.bus.emit('status', { target, id, source });
  }

  tickStatuses(u, dt) {
    for (const s of u.statuses) {
      s.remaining -= dt;
      const def = this.statusDefs[s.id];
      if (def?.dotAtkMult) {
        s.tickT += dt;
        const iv = def.tickInterval || 1;
        while (s.tickT >= iv && u.alive) { s.tickT -= iv; this.applyDamage(null, u, s.power * def.dotAtkMult, { dot: true }); }
      }
    }
    if (u.alive) u.statuses = u.statuses.filter((s) => s.remaining > 0);
  }

  kill(unit, killer) {
    const ok = killer?.passives?.onKill;
    if (ok && killer.alive && killer !== unit) {
      if (killer.stacks.kill < ok.max) killer.stacks.kill++;
      if (ok.heal) this.heal(killer, killer, killer.maxHp * ok.heal);
      this.bus.emit('buff', { unit: killer, color: '#ff3860' });
    }
    unit.hp = 0; unit.alive = false; unit.statuses = []; unit.anim = 'death'; unit.animT = 0;
    this.bus.emit('death', { unit, killer });
  }

  checkEnd() {
    if (this.state !== 'running') return;
    const p = this.living('player').filter((u) => !u.temp).length, e = this.living('enemy').filter((u) => !u.temp).length;
    if (e === 0) { this.state = 'victory'; this.bus.emit('victory', {}); }
    else if (p === 0) { this.state = 'defeat'; this.bus.emit('defeat', {}); }
  }

  /** Utile pour les tests / l'IA : distance bord à bord. */
  edgeDist(a, b) { return edgeDist(a, b); }
}
