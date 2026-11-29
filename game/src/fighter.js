// Neon Clash DX — BUILD 3 Fighter: physics, states, command motions,
// hit resolution. A fighter is a state machine: idle, walk, jump,
// crouch, attack, block, hit, held, down, getup, ko, win.
//
// Rules of the game, after the arcade originals:
//  - Walking backward is REAL walking (BUILD 2 froze you in a guard
//    stance the instant you held away — the "backward bug"). Holding
//    away walks back at ~70% of forward speed and sets the guard flag;
//    the guard itself is resolved when a blow lands, exactly like the
//    arcade: stand-guard beats overheads, crouch-guard beats lows, the
//    wrong guard eats the hit. Double-tapping away back-dashes.
//  - When a cornered defender cannot be pushed back any further, the
//    pushback transfers to the attacker (corner push), and body
//    separation resolves two-pass so nobody sticks inside a wall.
//  - Every fighter's specials resolve through its own move slots:
//    quarter-circle-forward + punch, dragon motion + punch,
//    quarter-circle-back + kick or punch, quarter-circle-forward +
//    kick — the same motions, a different art for every fighter.
//  - The cyclone kick leaves the ground, hovers and TRAVELS: light
//    hops ~260px, heavy crosses ~480px, hitting all the way, the last
//    hit knocking down (T.Akiba's hurricane data, scaled to our stage).
//  - Rekka chains (flame fists / violet claws) advance stage by stage
//    when punch is pressed again inside the follow-up window.
//  - Dash grabs and the two dash-in supers hold the foe in a 'held'
//    state and play out a scripted cinematic of timed hits.

import {
  ARENA_LEFT, ARENA_RIGHT, ATTACKS, CHAINS, GRAVITY, GROUND_Y,
  METER_PER_BLOCK, METER_PER_HIT_DEALT, METER_PER_HIT_TAKEN,
  SPIN_HOVER, SPIN_RISE_VY, SPIN_TRAVEL, THROW_RANGE,
} from './config.js';
import { matchMotion } from './input.js';

export const BODY_W = 96;
export const BODY_H = 198;
export const CROUCH_H = 138;
const DOWN_FRAMES = 52;
const GETUP_FRAMES = 16;

const DRAGON_LIKE = ['dragon', 'flamedp', 'swallow', 'clawrise'];
const CAST_KINDS = ['fireball', 'groundflame', 'super', 'pillarCast'];
const DASH_SLASH = { iaidash: 15.0, phantom: 13.5 };
const DASH_CINE = ['dashgrab', 'superrave', 'supercut'];
export const SUPER_KINDS = ['super', 'pillarCast', 'superrave', 'supercut'];
const PUNCH_KINDS = new Set(['lp', 'hp', 'clp', 'chp']);

// Scripted cinematic hits for the dash-grab family. `at` is frames after
// the grab connects; the final step releases the foe.
const CINE = {
  dashgrab: {
    dashSpeed: 11.5, dur: 32, endKb: 7,
    steps: [{ at: 4, dmg: 4 }, { at: 12, dmg: 4 }, { at: 20, dmg: 7, burst: true }],
  },
  superrave: {
    dashSpeed: 12.5, dur: 58, endKb: 9,
    steps: [
      { at: 5, dmg: 3 }, { at: 11, dmg: 3 }, { at: 17, dmg: 3 }, { at: 23, dmg: 3 },
      { at: 29, dmg: 3 }, { at: 35, dmg: 3 }, { at: 41, dmg: 3 },
      { at: 50, dmg: 13, burst: true },
    ],
  },
  supercut: {
    dashSpeed: 12.5, dur: 52, endKb: 8, air: true,
    steps: [
      { at: 4, dmg: 5 }, { at: 12, dmg: 5 }, { at: 19, dmg: 5 },
      { at: 26, dmg: 5 }, { at: 33, dmg: 5 }, { at: 44, dmg: 12, burst: true, slam: true },
    ],
  },
};

function castSound(kind) {
  if (kind === 'fireball') return 'waveCast';
  if (kind === 'groundflame' || kind === 'clawrise') return 'purpleCast';
  if (kind === 'flamedp' || kind === 'flykick' || kind.startsWith('chainF')) return 'flameCast';
  if (kind.startsWith('chainC') || kind === 'dashgrab') return 'clawCast';
  if (kind === 'iaidash' || kind === 'phantom' || kind === 'snow' || kind === 'swallow') return 'swordCast';
  if (kind === 'dragon') return 'dragon';
  if (kind === 'spin') return 'spin';
  return 'charge';
}

export class Fighter {
  constructor(def, x, facing) {
    this.def = def;
    this.name = def.name;
    this.x = x;
    this.y = GROUND_Y;
    this.vx = 0;
    this.vy = 0;
    this.facing = facing; // 1 = faces right, -1 = faces left
    this.state = 'idle';
    this.stateT = 0; // frames in current state
    this.hp = def.maxHp;
    this.maxHp = def.maxHp;
    this.meter = 0;
    this.roundsWon = 0;
    this.attack = null; // { kind, frame, hasHit, hitCount, lastHitF, air, phase, strength, chainNext, cineT }
    this.walkPhase = 0;
    this.isBlocking = false;
    this.blockLow = false;
    this.onGround = true;
    this.ko = false;
    this.flash = 0; // white hit flash frames
    this.dashT = 0;
    this.dashDir = 0;
    this.lastTap = { dir: 0, t: -999 };
    this.combo = 0;
    this.comboT = 0;
    this.hitstun = 0;
    this.blockstun = 0;
    this.invulnT = 0; // strike invulnerability (uppercut startup, wake-up)
    this.airAttackUsed = false;
    this.landHard = false; // the current air hit ends in a hard knockdown
    this.bounced = false;
  }

  get width() { return BODY_W * this.def.bulk; }
  get crouching() { return this.state === 'crouch' || (this.state === 'block' && this.blockLow); }
  get height() { return this.crouching ? CROUCH_H : BODY_H; }
  get bodyTop() { return this.y - this.height; }
  get busy() { return ['attack', 'hit', 'block', 'down', 'getup', 'ko', 'win', 'held'].includes(this.state); }

  bodyBox() {
    return { x: this.x - this.width / 2, y: this.bodyTop, w: this.width, h: this.height };
  }

  // True while Yukishiro's phantom advance slips through projectiles.
  phasing() {
    return this.attack && this.attack.kind === 'phantom' &&
      this.attack.frame < ATTACKS.phantom.startup + ATTACKS.phantom.active + 8;
  }

  // Afterimage trails burn during Genya's dashes and Yukishiro's
  // phantom/iaido advances; the game snapshots these poses.
  trailOn() {
    if (!this.attack) return false;
    const k = this.attack.kind;
    if (this.def.id === 'genya') return ['dashgrab', 'superrave', 'chainC1', 'chainC2', 'chainC3'].includes(k);
    if (this.def.id === 'yukishiro') return ['phantom', 'iaidash', 'supercut'].includes(k);
    return false;
  }

  // Frame data for the current attack, with this fighter's damage and
  // weapon folded in.
  attackData() {
    if (!this.attack) return null;
    const base = ATTACKS[this.attack.kind];
    const d = { ...base };
    const k = this.attack.kind;
    if (k === 'fireball' || k === 'groundflame') d.dmg = this.def.projDmg;
    else if (DRAGON_LIKE.includes(k)) d.dmg = this.def.dpDmg;
    else if (k === 'spin') {
      const maxHits = (SPIN_TRAVEL[this.attack.strength] || SPIN_TRAVEL.L).maxHits;
      d.dmg = Math.max(3, Math.round(this.def.spinDmg / maxHits));
      if (this.attack.hitCount >= maxHits - 1) d.hard = true; // last hit knocks down
    } else if (k === 'snow') {
      if (this.attack.hitCount >= 4) { d.hard = true; d.kb = 8; d.launch = -4; }
    } else if (k === 'super' || k === 'throw' || DASH_CINE.includes(k)) {
      // fixed damage from the table / cinematic script
    } else {
      d.dmg = Math.max(1, Math.round(base.dmg * this.def.dmgMul));
    }
    if (!d.weapon) {
      if (this.def.weapon === 'sword') d.weapon = 'sword';
      else if (PUNCH_KINDS.has(k)) d.weapon = this.def.weapon;
      else d.weapon = 'fist';
    }
    if (this.attack.air) d.level = 'high'; // jumping attacks are overheads
    return d;
  }

  // The strike's hitbox while its active frames run.
  attackBox() {
    if (!this.attack) return null;
    const a = this.attackData();
    const f = this.attack.frame;
    const k = this.attack.kind;
    if (CAST_KINDS.includes(k) || DASH_CINE.includes(k)) return null;
    if (k === 'spin') {
      if (this.attack.phase !== 'travel' && this.attack.phase !== 'fall') return null;
      const w = this.def.kickRange + 64;
      return { x: this.x - w / 2, y: this.y - 158, w, h: 120 };
    }
    if (f < a.startup || f >= a.startup + a.active) return null;
    let reach; let yTop; let h;
    if (DRAGON_LIKE.includes(k)) {
      reach = k === 'swallow' ? 122 : 96; yTop = this.y - 218; h = 190;
    } else if (k === 'flykick') {
      reach = 126; yTop = this.y - 122; h = 86;
    } else if (k === 'iaidash' || k === 'phantom') {
      reach = 152; yTop = this.y - 172; h = 112;
    } else if (k === 'snow') {
      reach = 134; yTop = this.y - 166; h = 104;
    } else if (k.startsWith('chain')) {
      reach = this.def.punchRange + (k.endsWith('3') ? 22 : 14);
      yTop = this.y - 162; h = 54;
    } else if (k === 'clp' || k === 'clk' || k === 'chk') {
      reach = this.def.weapon === 'sword' ? this.def.swordRange - 10
        : (k === 'chk' ? this.def.kickRange + 8 : this.def.punchRange - 6);
      yTop = this.y - 74; h = 42;
    } else if (k === 'lp' || k === 'hp' || k === 'chp') {
      reach = this.def.weapon === 'sword' ? this.def.swordRange
        : this.def.punchRange + (k === 'hp' || k === 'chp' ? 8 : 0);
      yTop = this.crouching || k === 'chp' ? this.y - 128 : this.y - 168;
      h = 48;
    } else { // lk / hk
      reach = this.def.weapon === 'sword' ? this.def.swordRange - 6 : this.def.kickRange;
      yTop = this.y - 124; h = 56;
    }
    if (this.attack.air) { yTop = this.y - 140; h = 70; }
    return {
      x: this.facing === 1 ? this.x : this.x - reach,
      y: yTop,
      w: reach,
      h,
    };
  }

  startAttack(kind, opts = {}) {
    const a = ATTACKS[kind];
    this.attack = {
      kind,
      frame: 0,
      hasHit: false,
      hitCount: 0,
      lastHitF: -99,
      air: !!opts.air,
      phase: 'start',
      spawned: false,
      strength: opts.strength || 'L',
      chainNext: CHAINS[kind] || null,
      cineT: 0,
    };
    this.state = 'attack';
    this.stateT = 0;
    this.isBlocking = false;
    if (!opts.air) this.vx = 0;
    if (a && a.invuln) this.invulnT = Math.max(this.invulnT, a.invuln);
    if (SUPER_KINDS.includes(kind)) this.meter = 0;
  }

  // Direct damage from a grab / cinematic step: no guard, no launch —
  // the script owns the foe's body until it releases it.
  takeDirect(dmg, attacker, fx) {
    if (this.ko) return;
    this.hp = Math.max(0, this.hp - dmg);
    this.meter = Math.min(100, this.meter + METER_PER_HIT_TAKEN);
    attacker.meter = Math.min(100, attacker.meter + METER_PER_HIT_DEALT);
    attacker.combo++;
    attacker.comboT = 100;
    this.flash = 5;
    fx.hitstop(3);
    if (this.hp <= 0) this.doKo(attacker, fx);
  }

  // Receive one hit. `att` is resolved frame data, `attacker` the foe,
  // `fx` the effects sink. Returns 'hit' | 'block' | 'whiff'.
  receiveHit(att, attacker, fx) {
    if (this.ko || this.state === 'down' || this.state === 'getup' ||
        this.state === 'held' || this.invulnT > 0) return 'whiff';
    const guarding = this.isBlocking && this.onGround && att.level !== 'throw';
    const guardWorks = guarding && (
      att.level === 'mid' ||
      (att.level === 'low' && this.blockLow) ||
      (att.level === 'high' && !this.blockLow));
    if (guardWorks) {
      this.hp = Math.max(0, this.hp - att.chip);
      this.meter = Math.min(100, this.meter + METER_PER_BLOCK);
      attacker.meter = Math.min(100, attacker.meter + METER_PER_BLOCK);
      this.vx = att.kb * 0.55 * attacker.facing;
      this.state = 'block';
      this.stateT = 0;
      this.blockstun = att.blockstun;
      this.flash = 3;
      this.attack = null;
      fx.hitstop(Math.max(1, att.hitstop - 2));
      this.cornerPush(att, attacker, true);
      if (this.hp <= 0) this.doKo(attacker, fx);
      return 'block';
    }
    // Clean hit: combo damage scaling on the attacker's string.
    const scale = attacker.combo <= 0 ? 1 : Math.max(0.55, 1 - 0.09 * attacker.combo);
    const dmg = Math.max(1, Math.round(att.dmg * scale));
    this.hp = Math.max(0, this.hp - dmg);
    this.meter = Math.min(100, this.meter + METER_PER_HIT_TAKEN);
    attacker.meter = Math.min(100, attacker.meter + (SUPER_KINDS.includes(att.kind) ? 0 : METER_PER_HIT_DEALT));
    attacker.combo++;
    attacker.comboT = 100;
    this.flash = 5;
    this.attack = null;
    this.isBlocking = false;
    fx.hitstop(att.hitstop);
    const airborne = !this.onGround;
    if (this.hp <= 0) {
      this.doKo(attacker, fx);
      return 'hit';
    }
    if (airborne || att.launch) {
      this.state = 'hit';
      this.stateT = 0;
      this.hitstun = att.hitstun;
      this.landHard = !!att.hard;
      this.vy = att.launch || -6.5;
      this.vx = att.kb * attacker.facing;
      this.onGround = false;
    } else if (att.hard) {
      // A grounded hard hit (a sweep) puts the defender straight down.
      this.state = 'down';
      this.stateT = 0;
      this.vx = att.kb * attacker.facing;
    } else {
      this.state = 'hit';
      this.stateT = 0;
      this.hitstun = att.hitstun;
      this.landHard = false;
      this.vx = att.kb * attacker.facing;
    }
    this.cornerPush(att, attacker, false);
    return 'hit';
  }

  // Corner push: if this defender is already pinned to the wall in the
  // push direction, the attacker takes the pushback instead.
  cornerPush(att, attacker, blocked) {
    const dir = attacker.facing;
    const half = this.width / 2;
    const pinned = dir === 1
      ? this.x + half >= ARENA_RIGHT - 1.5
      : this.x - half <= ARENA_LEFT + 1.5;
    if (!pinned) return;
    const amount = att.kb * (blocked ? 0.55 : 1);
    attacker.x -= amount * dir;
    const ah = attacker.width / 2;
    attacker.x = Math.max(ARENA_LEFT + ah, Math.min(ARENA_RIGHT - ah, attacker.x));
  }

  doKo(attacker, fx) {
    this.ko = true;
    this.state = 'ko';
    this.stateT = 0;
    this.vy = -8;
    this.vx = 5 * attacker.facing;
    this.onGround = false;
    this.bounced = false;
    fx.sound('ko');
  }

  // One frame of control. `ctl` is the player's input view (or a CPU
  // brain), `foe` the opponent, `fx` the effects sink.
  update(ctl, foe, fx) {
    this.stateT++;
    if (this.flash > 0) this.flash--;
    if (this.invulnT > 0) this.invulnT--;
    if (this.comboT > 0) { this.comboT--; if (this.comboT === 0) this.combo = 0; }
    if (this.dashT > 0) this.dashT--;

    if (this.state === 'held') return; // the cinematic script owns the body

    if (this.onGround && !this.busy) {
      this.facing = foe.x >= this.x ? 1 : -1;
    }

    if (this.state === 'ko') { this.applyPhysics(1, true); return; }

    if (this.state === 'down') {
      this.applyPhysics();
      if (this.onGround && this.stateT >= DOWN_FRAMES) {
        this.setState('getup');
        this.invulnT = GETUP_FRAMES + 6;
      }
      return;
    }
    if (this.state === 'getup') {
      this.applyPhysics();
      if (this.stateT >= GETUP_FRAMES) this.setState('idle');
      return;
    }
    if (this.state === 'hit') {
      const wasAir = !this.onGround;
      this.applyPhysics();
      if (wasAir && this.onGround) {
        if (this.landHard) { this.setState('down'); this.landHard = false; fx.dust(this.x, this.y, 8); }
        else this.setState('idle');
      } else if (!wasAir && this.stateT >= (this.hitstun || 12)) {
        this.setState('idle');
      }
      return;
    }
    if (this.state === 'block') {
      this.applyPhysics();
      if (this.stateT >= (this.blockstun || 8) && this.onGround) this.setState('idle');
      return;
    }
    if (this.state === 'attack' && this.attack) { this.updateAttack(ctl, foe, fx); return; }
    if (this.state === 'win') { this.applyPhysics(); return; }

    // --- free control ---
    const toward = this.facing;
    const heldAway = toward === 1 ? ctl.left : ctl.right;

    if (!this.onGround) {
      const dir = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
      this.vx += dir * 0.25;
      this.vx = Math.max(-this.def.speed, Math.min(this.def.speed, this.vx));
      if (!this.airAttackUsed) {
        const kind = ctl.lpPressed ? 'lp' : ctl.hpPressed ? 'hp' : ctl.lkPressed ? 'lk' : ctl.hkPressed ? 'hk' : null;
        if (kind) {
          this.airAttackUsed = true;
          fx.sound('whiff');
          this.startAttack(kind, { air: true });
          return;
        }
      }
      this.setState('jump');
      this.applyPhysics();
      return;
    }

    // Guard flag — holding away guards, but it never freezes you: the
    // walk code below still moves you backward at backMul speed. This
    // is the BUILD 3 fix for the "can't walk backward" bug.
    this.isBlocking = heldAway && !ctl.jumpPressed;
    this.blockLow = this.isBlocking && !!ctl.down;

    // Specials first (they consume the button press).
    if (this.trySpecials(ctl, fx)) return;
    // Throw: light punch + light kick together at point blank.
    if ((ctl.lpPressed && ctl.lkPressed) || (ctl.hpPressed && ctl.hkPressed)) {
      this.tryThrow(foe, fx);
      return;
    }
    // Normals.
    const crouch = !!ctl.down;
    const kind = ctl.lpPressed ? (crouch ? 'clp' : 'lp')
      : ctl.hpPressed ? (crouch ? 'chp' : 'hp')
      : ctl.lkPressed ? (crouch ? 'clk' : 'lk')
      : ctl.hkPressed ? (crouch ? 'chk' : 'hk') : null;
    if (kind) {
      if (crouch) this.setState('crouch');
      fx.sound('whiff');
      this.startAttack(kind);
      return;
    }

    if (ctl.jumpPressed) {
      const dir = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
      this.vy = -this.def.jump;
      this.vx = dir * this.def.speed * 0.92;
      this.onGround = false;
      this.airAttackUsed = false;
      this.setState('jump');
      fx.sound('jump');
      this.applyPhysics();
      return;
    }

    if (ctl.down) {
      this.setState('crouch');
      this.vx = 0;
      this.applyPhysics();
      return;
    }

    const dir = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
    if (dir !== 0) {
      const now = performance.now();
      if (this.lastTap.dir === dir && now - this.lastTap.t < 260 && this.dashT <= 0) {
        this.dashT = 12;
        this.dashDir = dir;
        fx.sound('dash');
        fx.dust(this.x, this.y, this.facing);
      }
      if (dir !== this.lastTap.dir || now - this.lastTap.t > 260) {
        this.lastTap = { dir, t: now };
      }
      const spd = dir === this.facing ? this.def.speed : this.def.speed * this.def.backMul;
      this.vx = dir * spd * (this.dashT > 0 ? 2.1 : 1);
      this.walkPhase += this.dashT > 0 ? 0.55 : 0.32;
      this.setState('walk');
    } else {
      this.vx *= 0.6;
      if (Math.abs(this.vx) < 0.2) this.vx = 0;
      this.setState('idle');
    }
    this.applyPhysics();
  }

  // Command motions, resolved through this fighter's own move slots.
  // Returns true when a special consumed the input.
  trySpecials(ctl, fx) {
    const punch = ctl.lpPressed || ctl.hpPressed;
    const kick = ctl.lkPressed || ctl.hkPressed;
    if (!punch && !kick && !ctl.special) return false;
    const slots = this.def.slots;
    const strength = (ctl.hpPressed || ctl.hkPressed) ? 'H' : 'L';
    let kind = null;
    if (ctl.special) {
      kind = slots[ctl.special] || null;
      if (ctl.special === 'superKind' && this.meter < 100) kind = null;
    } else {
      const h = ctl.history || [];
      const f = ctl.frame || 0;
      const qcf = () => matchMotion(h, f, this.facing, ['D', 'DF', 'F']) || matchMotion(h, f, this.facing, ['D', 'F']);
      const qcb = () => matchMotion(h, f, this.facing, ['D', 'DB', 'B']) || matchMotion(h, f, this.facing, ['D', 'B']);
      const dp = () => matchMotion(h, f, this.facing, ['F', 'D', 'DF']) || matchMotion(h, f, this.facing, ['F', 'D', 'F']);
      if (punch && ctl.hpPressed && this.meter >= 100 && qcf()) kind = slots.superKind;
      else if (punch && dp()) kind = slots.dpP;
      else if (punch && qcf()) kind = slots.qcfP;
      else if (punch && qcb()) kind = slots.qcbP;
      else if (kick && qcb()) kind = slots.qcbK;
      else if (kick && qcf()) kind = slots.qcfK;
    }
    if (!kind) return false;
    if (SUPER_KINDS.includes(kind) && this.meter < 100) return false;
    this.startAttack(kind, { strength });
    if (SUPER_KINDS.includes(kind)) fx.superFreeze(this);
    else fx.sound(castSound(kind));
    return true;
  }

  tryThrow(foe, fx) {
    this.startAttack('throw');
    const close = Math.abs(foe.x - this.x) <= THROW_RANGE && Math.abs(foe.y - this.y) < 60;
    if (close && foe.onGround && !foe.ko && foe.state !== 'down' && foe.state !== 'getup' &&
        foe.state !== 'held' && foe.invulnT <= 0) {
      const att = this.attackData();
      foe.receiveHit(att, this, fx);
      fx.sparks(foe.x, foe.y - 120, '#ffffff', 12);
      fx.shake(6);
      fx.sound('throw');
    }
  }

  updateAttack(ctl, foe, fx) {
    const atk = this.attack;
    const a = ATTACKS[atk.kind];
    atk.frame++;
    const k = atk.kind;

    // Rekka follow-up: punch pressed again after the strike's active
    // frames chains into the next stage.
    if (atk.chainNext && atk.frame >= a.startup + a.active - 1 &&
        (ctl.lpPressed || ctl.hpPressed)) {
      const next = atk.chainNext;
      fx.sound(castSound(next));
      this.startAttack(next, { strength: atk.strength });
      return;
    }

    if (CAST_KINDS.includes(k)) {
      if (atk.frame === a.startup && !atk.spawned) {
        atk.spawned = true;
        if (k === 'pillarCast') {
          fx.spawnPillar(this, foe.x);
          fx.sound('flameCast');
        } else {
          fx.spawnProjectile(this, k, atk.strength);
          fx.sound(k === 'super' ? 'superFire' : 'fireball');
        }
        if (k === 'super') fx.shake(7);
      }
      this.applyPhysics();
    } else if (DRAGON_LIKE.includes(k)) {
      if (atk.phase === 'start' && atk.frame >= a.startup) {
        atk.phase = 'air';
        this.vy = a.riseVy;
        this.vx = this.facing * a.riseVx;
        this.onGround = false;
      }
      const wasAir = !this.onGround;
      this.applyPhysics();
      if (atk.phase === 'air' && wasAir && this.onGround) atk.phase = 'land';
      if (atk.phase === 'land' && atk.frame > a.startup + a.active + a.recovery + 16) {
        this.attack = null;
        this.setState('idle');
      }
      return;
    } else if (k === 'spin') {
      this.updateSpin(atk, a);
      return;
    } else if (k === 'flykick') {
      this.updateFlykick(atk, a, fx);
      return;
    } else if (DASH_CINE.includes(k)) {
      this.updateDashCine(atk, a, foe, fx);
      return;
    } else if (DASH_SLASH[k]) {
      // Iaido / phantom dash: crouch, surge, slash, glide out.
      if (atk.frame >= a.startup - 3 && atk.frame <= a.startup + a.active + 8) {
        this.vx = this.facing * DASH_SLASH[k];
      } else if (atk.frame > a.startup + a.active + 8) {
        this.vx *= 0.78;
      }
      this.applyPhysics();
      if (atk.frame >= a.startup + a.active + a.recovery + 8) {
        this.attack = null;
        this.setState('idle');
      }
      return;
    } else {
      if (a.step && atk.frame <= a.startup) this.vx = this.facing * a.step;
      if (k === 'snow' && atk.frame >= a.startup && atk.frame < a.startup + a.active) {
        this.vx = this.facing * 1.8; // the cuts advance
      }
      if (atk.frame === a.startup && !atk.air && !a.step) this.vx = this.facing * 1.6;
      this.applyPhysics();
      if (atk.air && this.onGround && atk.frame > a.startup + a.active) {
        this.attack = null;
        this.setState('idle');
        return;
      }
    }
    const total = a.startup + a.active + a.recovery;
    if (atk.frame >= total) {
      this.attack = null;
      this.setState(this.onGround ? 'idle' : 'jump');
    }
  }

  // The cyclone kick, arcade style: a small hop, then the whole body
  // hovers and travels — light ~260px, heavy ~480px — striking all the
  // way, before dropping into a short landing recovery.
  updateSpin(atk, a) {
    const sp = SPIN_TRAVEL[atk.strength] || SPIN_TRAVEL.L;
    if (atk.phase === 'start' && atk.frame >= a.startup) {
      atk.phase = 'travel';
      atk.travelLeft = sp.travel;
      this.vy = SPIN_RISE_VY;
      this.onGround = false;
    }
    if (atk.phase === 'travel') {
      this.vx = this.facing * sp.vx;
      const targetY = GROUND_Y - SPIN_HOVER;
      if (this.y > targetY + 3) this.vy = Math.max(-3.4, this.vy - 0.55);
      else if (this.y < targetY - 3) this.vy = Math.min(3.4, this.vy + 0.55);
      else this.vy *= 0.6;
      this.applyPhysics(0);
      atk.travelLeft--;
      if (atk.travelLeft <= 0) atk.phase = 'fall';
      return;
    }
    if (atk.phase === 'fall') {
      this.vx *= 0.92;
      const wasAir = !this.onGround;
      this.applyPhysics();
      if (wasAir && this.onGround) { atk.phase = 'land'; atk.landT = 0; }
      return;
    }
    if (atk.phase === 'land') {
      this.applyPhysics();
      atk.landT = (atk.landT || 0) + 1;
      if (atk.landT >= a.recovery) {
        this.attack = null;
        this.setState('idle');
      }
      return;
    }
    this.applyPhysics();
  }

  // Enshin's diving kick: crouch, leap, then a long diagonal flight —
  // an overhead that crosses most of the screen.
  updateFlykick(atk, a, fx) {
    if (atk.phase === 'start' && atk.frame >= a.startup) {
      atk.phase = 'fly';
      this.vy = -9.5;
      this.vx = this.facing * 8.6;
      this.onGround = false;
      fx.dust(this.x, this.y, 6);
    }
    if (atk.phase === 'fly') {
      const wasAir = !this.onGround;
      this.applyPhysics(0.5);
      if (atk.hasHit) atk.phase = 'fall';
      else if (wasAir && this.onGround) { atk.phase = 'land'; atk.landT = 0; }
      return;
    }
    if (atk.phase === 'fall') {
      const wasAir = !this.onGround;
      this.applyPhysics();
      if (wasAir && this.onGround) { atk.phase = 'land'; atk.landT = 0; }
      return;
    }
    if (atk.phase === 'land') {
      this.applyPhysics();
      atk.landT = (atk.landT || 0) + 1;
      if (atk.landT >= a.recovery) {
        this.attack = null;
        this.setState('idle');
      }
      return;
    }
    this.applyPhysics();
  }

  // Dash grabs and dash-in supers: surge forward; on contact, hold the
  // foe and play the cinematic script; on whiff, skid into recovery.
  updateDashCine(atk, a, foe, fx) {
    const cine = CINE[atk.kind];
    if (atk.phase === 'start' && atk.frame >= a.startup) atk.phase = 'dash';
    if (atk.phase === 'dash') {
      this.vx = this.facing * cine.dashSpeed;
      this.applyPhysics();
      const contact = Math.abs(foe.x - this.x) <= 76 && foe.onGround && !foe.ko &&
        foe.invulnT <= 0 &&
        !['down', 'getup', 'held', 'hit', 'ko', 'win'].includes(foe.state);
      if (contact) {
        atk.phase = 'cine';
        atk.cineT = 0;
        this.vx = 0;
        foe.state = 'held';
        foe.stateT = 0;
        foe.attack = null;
        foe.vx = 0;
        foe.vy = 0;
        foe.isBlocking = false;
        fx.sound('grab');
        fx.shake(5);
        fx.sparks(foe.x, foe.y - 110, this.def.accent, 14);
      } else if (atk.frame - a.startup > a.active) {
        atk.phase = 'recover';
        atk.landT = 0;
        this.vx = 0;
      }
      return;
    }
    if (atk.phase === 'cine') {
      atk.cineT++;
      // Hold the foe in front of the attacker for the whole script.
      foe.x = this.x + this.facing * 58;
      foe.y = cine.air ? GROUND_Y - 96 : GROUND_Y;
      foe.facing = -this.facing;
      for (const step of cine.steps) {
        if (atk.cineT === step.at) {
          foe.takeDirect(step.dmg, this, fx);
          fx.sparks(foe.x, foe.y - 110, this.def.light, step.burst ? 30 : 14);
          if (step.burst) {
            fx.burst(foe.x, foe.y - 110, this.def.weapon, true);
            fx.shake(9);
            fx.sound(this.def.weapon === 'sword' ? 'swordHit' : 'burst');
          } else {
            fx.sound(this.def.weapon === 'sword' ? 'swordHit'
              : this.def.weapon === 'claw' ? 'clawHit' : 'punch');
          }
        }
      }
      if (atk.cineT >= cine.dur) {
        // Release: the foe slams down into a hard knockdown.
        if (!foe.ko) {
          if (cine.air) {
            foe.state = 'hit';
            foe.stateT = 0;
            foe.vy = 6.5;
            foe.vx = cine.endKb * this.facing;
            foe.onGround = false;
            foe.landHard = true;
          } else {
            foe.state = 'down';
            foe.stateT = 0;
            foe.vx = cine.endKb * this.facing;
            foe.y = GROUND_Y;
            foe.onGround = true;
          }
        }
        this.attack = null;
        this.setState('idle');
      }
      return;
    }
    // recover
    this.applyPhysics();
    atk.landT = (atk.landT || 0) + 1;
    if (atk.landT >= a.recovery) {
      this.attack = null;
      this.setState('idle');
    }
  }

  setState(s) {
    if (this.state !== s) { this.state = s; this.stateT = 0; }
  }

  applyPhysics(gravMul = 1, koFall = false) {
    this.x += this.vx;
    this.y += this.vy;
    if (!this.onGround) this.vy += GRAVITY * gravMul;
    if (this.y >= GROUND_Y) {
      const fellHard = !this.onGround && this.vy > 9;
      this.y = GROUND_Y;
      this.vy = 0;
      if (!this.onGround) {
        this.onGround = true;
        if (koFall && fellHard && !this.bounced) {
          // One dead bounce, then stillness.
          this.vy = -3.2;
          this.onGround = false;
          this.bounced = true;
        }
        if (this.state === 'jump') this.setState('idle');
      }
    }
    const half = this.width / 2;
    if (this.x < ARENA_LEFT + half) { this.x = ARENA_LEFT + half; this.vx = Math.max(0, this.vx); }
    if (this.x > ARENA_RIGHT - half) { this.x = ARENA_RIGHT - half; this.vx = Math.min(0, this.vx); }
    this.vx *= this.onGround ? 0.82 : 0.98;
  }

  // Keep fighters from walking through each other. Two-pass: split the
  // overlap, clamp, then whoever is not pinned to a wall takes the rest
  // — corner push for body contact.
  separateFrom(foe) {
    const minDist = (this.width + foe.width) / 2 - 6;
    if (Math.abs(foe.x - this.x) >= minDist || Math.abs(this.y - foe.y) >= 120) return;
    const dir = foe.x >= this.x ? 1 : -1;
    const clampX = (f) => {
      f.x = Math.max(ARENA_LEFT + f.width / 2, Math.min(ARENA_RIGHT - f.width / 2, f.x));
    };
    const push = (minDist - Math.abs(foe.x - this.x)) / 2;
    this.x -= push * dir;
    foe.x += push * dir;
    clampX(this);
    clampX(foe);
    const rest = minDist - Math.abs(foe.x - this.x);
    if (rest > 0) {
      const thisPinned = dir === 1
        ? this.x - this.width / 2 <= ARENA_LEFT + 0.5
        : this.x + this.width / 2 >= ARENA_RIGHT - 0.5;
      const foePinned = dir === 1
        ? foe.x + foe.width / 2 >= ARENA_RIGHT - 0.5
        : foe.x - foe.width / 2 <= ARENA_LEFT + 0.5;
      if (foePinned && !thisPinned) this.x -= rest * dir;
      else if (thisPinned && !foePinned) foe.x += rest * dir;
      clampX(this);
      clampX(foe);
    }
  }
}

// Resolve one frame of strikes between the two fighters.
export function resolveHits(a, b, fx) {
  for (const [atk, def] of [[a, b], [b, a]]) {
    if (!atk.attack || atk.state !== 'attack') continue;
    const kind = atk.attack.kind;
    if (CAST_KINDS.includes(kind) || DASH_CINE.includes(kind) || kind === 'throw') continue;
    const box = atk.attackBox();
    if (!box) continue;
    if (atk.attack.hasHit) {
      // Multi-hit moves may connect again after their spacing gap.
      let canAgain = false;
      if (kind === 'spin') {
        const sp = SPIN_TRAVEL[atk.attack.strength] || SPIN_TRAVEL.L;
        canAgain = atk.attack.hitCount < sp.maxHits &&
          atk.attack.frame - atk.attack.lastHitF >= sp.gap;
      } else if (kind === 'snow') {
        canAgain = atk.attack.hitCount < 5 &&
          atk.attack.frame - atk.attack.lastHitF >= 6;
      }
      if (!canAgain) continue;
    }
    const body = def.bodyBox();
    const overlap = box.x < body.x + body.w && box.x + box.w > body.x &&
      box.y < body.y + body.h && box.y + box.h > body.y;
    if (!overlap) continue;
    const att = atk.attackData();
    att.kind = kind;
    const result = def.receiveHit(att, atk, fx);
    if (result === 'whiff') continue;
    atk.attack.hasHit = true;
    atk.attack.hitCount++;
    atk.attack.lastHitF = atk.attack.frame;
    const hx = atk.facing === 1 ? box.x + box.w : box.x;
    const hy = box.y + box.h / 2;
    const isSpecial = !['lp', 'hp', 'lk', 'hk', 'clp', 'clk', 'chp', 'chk'].includes(kind);
    if (result === 'block') {
      fx.sparks(hx, hy, '#7ad7ff', isSpecial ? 12 : 8);
      fx.sound('block');
    } else {
      fx.sparks(hx, hy, DRAGON_LIKE.includes(kind) ? '#ffd23e' : atk.def.light,
        isSpecial ? 24 : (kind === 'hk' ? 20 : 13));
      fx.shake(isSpecial ? 7 : 4);
      fx.floatText(hx, hy - 30, `-${att.dmg}`, '#ffffff', 24);
      if (isSpecial) fx.burst(hx, hy, att.weapon, false);
      fx.sound(att.weapon === 'flame' ? 'flameHit'
        : att.weapon === 'claw' ? 'clawHit'
        : att.weapon === 'sword' ? 'swordHit'
        : PUNCH_KINDS.has(kind) ? 'punch' : 'kick');
    }
  }
}
