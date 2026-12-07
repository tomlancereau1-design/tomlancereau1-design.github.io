// Moteur de combat en temps réel, PUREMENT LOGIQUE (aucune dépendance à Phaser ni au DOM).
// Phaser (CombatManager.js) ne fait que l'afficher ; le même moteur sert à la simulation hors ligne et aux tests.

import { clamp } from '../core/utils.js';
import { effStat, hasFlag, rollAttack } from './DamageCalculator.js';
import { updateUnit } from './CombatAI.js';

let UNIT_ID = 0;

/** Spec d'unité alliée à partir d'une créature (bonus de position inclus). */
export function allySpecFromCreature(game, creature, positionIndex, hpRatio = 1) {
  const cfg = game.content.config;
  const pos = game.squad.position(positionIndex);
  const stats = { ...creature.stats };
  for (const [stat, m] of Object.entries(pos.statMul || {})) if (stats[stat] !== undefined) stats[stat] *= m;
  const sp = game.content.species.get(creature.speciesId);
  const stage = cfg.stages[clamp(creature.stage, 0, cfg.stages.length - 1)];
  return {
    key: creature.uid,
    side: 'ally',
    name: creature.name,
    stats,
    skillIds: creature.skills,
    range: sp?.attackRange ?? 34,
    scale: stage.scale * (sp?.visual?.scale ?? 1),
    level: creature.level,
    position: positionIndex,
    threat: pos.threat ?? 1,
    hpRatio,
    visual: { kind: 'creature', creature },
  };
}

export class Battle {
  /**
   * @param {object} o { config, content, allies:[spec], enemies:[spec], rng, speed, headless }
   */
  constructor(o) {
    this.config = o.config;
    this.cc = o.config.combat;
    this.content = o.content;
    this.rng = o.rng || Math.random;
    this.speed = o.speed || 1;
    this.headless = !!o.headless;
    this.time = 0;
    this.over = false;
    this.result = null;       // 'victory' | 'defeat' | 'timeout'
    this.events = [];         // consommés par le rendu
    this.units = [];

    const W = this.cc.arena.width, H = this.cc.arena.height;
    o.allies.forEach((s) => {
      const pos = o.config.squad.positions[s.position] || o.config.squad.positions[0];
      this.units.push(this.createUnit(s, pos.spawn.x * W, pos.spawn.y * H));
    });
    const n = o.enemies.length;
    o.enemies.forEach((s, i) => {
      const x = W * (0.68 + (i % 2) * 0.1 + (s.boss ? 0.04 : 0));
      const y = H * (0.14 + 0.72 * (i + 0.5) / n);
      this.units.push(this.createUnit(s, x, y));
    });
  }

  createUnit(spec, x, y) {
    const maxHp = Math.max(1, spec.stats.hp);
    const skills = (spec.skillIds || []).map((id) => this.content.skills.get(id)).filter(Boolean)
      .map((def) => ({ id: def.id, def, timer: this.rng() * def.cooldown * 0.5 }));
    return {
      id: ++UNIT_ID, key: spec.key, side: spec.side, name: spec.name, spec,
      stats: spec.stats, maxHp, hp: clamp(maxHp * (spec.hpRatio ?? 1), 1, maxHp),
      x, y, r: this.cc.unitRadius * (spec.scale ?? 1),
      range: spec.range ?? 34,
      moveSpeed: this.cc.moveSpeedBase + spec.stats.spd * this.cc.moveSpeedPerSpd,
      atkTimer: 0.3 + this.rng() * 0.5, retarget: 0, target: null,
      skills, statuses: [], alive: true, deadAt: 0,
      threat: spec.threat ?? 1, facing: spec.side === 'ally' ? 1 : -1,
      moving: false, animUntil: 0, animName: null, hitUntil: 0,
      boss: !!spec.boss, elite: !!spec.elite, kills: 0, damageDealt: 0,
    };
  }

  // ----- Accès -----
  alive(side) { return this.units.filter((u) => u.alive && (!side || u.side === side)); }
  allies() { return this.units.filter((u) => u.side === 'ally'); }
  enemyUnits() { return this.units.filter((u) => u.side === 'enemy'); }
  foesOf(u) { return this.units.filter((x) => x.alive && x.side !== u.side); }
  alliesOf(u) { return this.units.filter((x) => x.alive && x.side === u.side); }
  emit(type, data) { if (!this.headless) this.events.push({ type, ...data }); }
  clamp(u) {
    u.x = clamp(u.x, u.r, this.cc.arena.width - u.r);
    u.y = clamp(u.y, u.r, this.cc.arena.height - u.r);
  }
  /** État d'animation courant d'une unité : idle / move / attack / hit. */
  animState(u) {
    if (this.time < u.animUntil) return u.animName;
    if (this.time < u.hitUntil) return 'hit';
    return u.moving ? 'move' : 'idle';
  }

  // ----- Boucle -----
  /** Avance la simulation de dt secondes réelles (multipliées par la vitesse x1/x2/x4). */
  update(dt) {
    if (this.over) return;
    const total = dt * this.speed;
    const steps = Math.max(1, Math.ceil(total / 0.05));
    for (let i = 0; i < steps && !this.over; i++) this.step(total / steps);
  }

  step(dt) {
    this.time += dt;
    for (const u of this.units) {
      if (!u.alive) continue;
      this.tickStatuses(u, dt);
      if (!u.alive) continue;
      const regen = effStat(u, 'regen');
      if (regen > 0 && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + regen * dt);
      u.atkTimer -= dt;
      for (const s of u.skills) s.timer -= dt;
    }
    for (const u of this.units) if (u.alive) updateUnit(u, this, dt);
    this.separate();
    this.checkEnd();
  }

  /** Collisions : repousse les unités qui se chevauchent. */
  separate() {
    const L = this.units.filter((u) => u.alive);
    for (let i = 0; i < L.length; i++) {
      for (let j = i + 1; j < L.length; j++) {
        const a = L[i], b = L[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const min = (a.r + b.r) * 0.9;
        if (d < min) {
          const push = (min - d) / 2;
          const nx = dx / d, ny = dy / d;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          this.clamp(a); this.clamp(b);
        }
      }
    }
  }

  checkEnd() {
    if (!this.alive('enemy').length) { this.finish('victory'); return; }
    if (!this.alive('ally').length) { this.finish('defeat'); return; }
    if (this.time > this.cc.roomTimeLimit) this.finish('timeout');
  }

  finish(result) {
    this.over = true;
    this.result = result === 'victory' ? 'victory' : result;
    this.emit('end', { result: this.result });
  }

  // ----- Actions -----
  attack(a, t) {
    const interval = this.cc.baseAttackInterval * 100 / (100 + Math.max(0, effStat(a, 'spd')));
    a.atkTimer = interval;
    a.animName = 'attack'; a.animUntil = this.time + 0.3;
    const res = rollAttack(a, t, 1, this.cc, this.rng);
    const ranged = a.range > 80;
    this.emit('attack', { from: a, to: t, ranged, hit: res.hit, dmg: res.dmg, crit: res.crit });
    if (res.hit) this.damage(t, res.dmg, a, res.crit);
  }

  damage(t, dmg, source, crit = false) {
    if (!t.alive) return;
    t.hp -= dmg;
    t.hitUntil = this.time + 0.2;
    if (source) source.damageDealt += dmg;
    if (t.hp <= 0) {
      t.hp = 0; t.alive = false; t.deadAt = this.time;
      if (source) source.kills++;
      this.emit('death', { unit: t });
    }
  }

  heal(t, amount, source) {
    if (!t.alive || amount <= 0) return;
    const before = t.hp;
    t.hp = Math.min(t.maxHp, t.hp + amount);
    this.emit('heal', { unit: t, amount: Math.round(t.hp - before), source });
  }

  applyStatus(t, id, duration, source) {
    const def = this.content.statuses[id];
    if (!def || !t.alive) return;
    const ex = t.statuses.find((s) => s.id === id);
    const srcAtk = source ? effStat(source, 'atk') : 0;
    if (ex) { ex.remaining = Math.max(ex.remaining, duration); ex.srcAtk = Math.max(ex.srcAtk, srcAtk); }
    else t.statuses.push({ id, def, remaining: duration, tick: def.tickInterval || 0, srcAtk });
    this.emit('status', { unit: t, id, name: def.name, color: def.color });
  }

  tickStatuses(u, dt) {
    for (const s of [...u.statuses]) {
      s.remaining -= dt;
      if (s.def.tickInterval) {
        s.tick -= dt;
        while (s.tick <= 0 && s.remaining > -s.def.tickInterval) {
          s.tick += s.def.tickInterval;
          if (s.def.type === 'dot') {
            const d = Math.max(1, Math.round((s.def.damage?.atkRatio || 0) * s.srcAtk + (s.def.damage?.maxHpRatio || 0) * u.maxHp));
            this.emit('dot', { unit: u, amount: d, color: s.def.color });
            this.damage(u, d, null);
          } else if (s.def.type === 'hot') {
            this.heal(u, (s.def.heal?.maxHpRatio || 0) * u.maxHp, null);
          }
          if (!u.alive) return;
        }
      }
      if (s.remaining <= 0) u.statuses.splice(u.statuses.indexOf(s), 1);
    }
  }

  /** Exécute une compétence (types : damage, aoe, heal, buff). */
  castSkill(u, skill, target) {
    const d = skill.def;
    skill.timer = d.cooldown;
    u.animName = 'attack'; u.animUntil = this.time + 0.35;
    const targets = [];
    const maybeStatus = (t) => {
      if (d.status && this.rng() < (d.status.chance ?? 1)) this.applyStatus(t, d.status.id, d.status.duration, u);
    };

    if (d.type === 'damage') {
      targets.push(target);
      const r = rollAttack(u, target, d.power ?? 1, this.cc, this.rng, { cantMiss: d.cantMiss });
      this.emit('attack', { from: u, to: target, ranged: (d.range ?? u.range) > 80, hit: r.hit, dmg: r.dmg, crit: r.crit, skill: d });
      if (r.hit) { this.damage(target, r.dmg, u, r.crit); if (target.alive) maybeStatus(target); }
    } else if (d.type === 'aoe') {
      const center = d.target === 'self_area' ? u : target;
      const radius = d.radius ?? 70;
      for (const f of this.foesOf(u)) {
        if (Math.hypot(f.x - center.x, f.y - center.y) > radius + f.r) continue;
        targets.push(f);
        const r = rollAttack(u, f, d.power ?? 1, this.cc, this.rng, { cantMiss: d.cantMiss ?? true });
        this.emit('attack', { from: u, to: f, ranged: false, hit: r.hit, dmg: r.dmg, crit: r.crit, skill: d, silent: true });
        if (r.hit) { this.damage(f, r.dmg, u, r.crit); if (f.alive) maybeStatus(f); }
      }
    } else if (d.type === 'heal') {
      targets.push(target);
      this.heal(target, (d.healPct || 0) * target.maxHp + (d.power || 0) * effStat(u, 'atk'), u);
    } else if (d.type === 'buff') {
      const list = d.target === 'allies' ? this.alliesOf(u) : [u];
      for (const t of list) { targets.push(t); maybeStatus(t); }
    }
    this.emit('skill', { unit: u, skill: d, targets, center: d.target === 'self_area' ? u : target });
  }
}
