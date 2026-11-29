// Neon Clash DX — the Fighter: physics, states, command motions, hit
// resolution. A fighter is a state machine: idle, walk, jump, crouch,
// blockstand, attack, block, hit, down, getup, ko, win.
//
// Street-fighter rules implemented here:
//  - Guard by holding away from the foe; crouch-guard (down+away) beats
//    lows, stand-guard beats overheads, the wrong guard eats the hit.
//  - Command motions with an input buffer: quarter-circle-forward +
//    punch throws a projectile, forward-down-down-forward + punch is a
//    rising anti-air uppercut (strike-invulnerable at startup),
//    quarter-circle-back + kick is a rushing multi-hit spin kick, and a
//    full meter turns quarter-circle-forward + heavy punch into a super.
//  - Light + light (punch and kick together) at point blank is a throw.
//  - Launchers and heavy hits juggle; sweeps, throws, the uppercut and
//    the super cause hard knockdowns with a timed wake-up.
//  - Combo damage scales down as a string grows, and every clean hit
//    freezes the game for a few frames (hitstop) so blows land with weight.

import {
  ARENA_LEFT, ARENA_RIGHT, ATTACKS, GRAVITY, GROUND_Y,
  METER_PER_BLOCK, METER_PER_HIT_DEALT, METER_PER_HIT_TAKEN, THROW_RANGE,
} from './config.js';
import { matchMotion } from './input.js';

export const BODY_W = 96;
export const BODY_H = 198;
export const CROUCH_H = 138;
const DOWN_FRAMES = 52;
const GETUP_FRAMES = 16;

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
    this.attack = null; // { kind, frame, hasHit, hitCount, lastHitF, air, phase }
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
  get crouching() { return this.state === 'crouch' || (this.state === 'blockstand' && this.blockLow); }
  get height() { return this.crouching ? CROUCH_H : BODY_H; }
  get bodyTop() { return this.y - this.height; }
  get busy() { return ['attack', 'hit', 'block', 'down', 'getup', 'ko', 'win'].includes(this.state); }

  bodyBox() {
    return { x: this.x - this.width / 2, y: this.bodyTop, w: this.width, h: this.height };
  }

  // Frame data for the current attack, with this fighter's damage folded in.
  attackData() {
    if (!this.attack) return null;
    const base = ATTACKS[this.attack.kind];
    const d = { ...base };
    const k = this.attack.kind;
    if (k === 'fireball') d.dmg = this.def.projDmg;
    else if (k === 'dragon') d.dmg = this.def.dpDmg;
    else if (k === 'spin') d.dmg = Math.max(3, Math.round(this.def.spinDmg / 3));
    else if (k === 'super') d.dmg = base.dmg;
    else if (k === 'throw') d.dmg = base.dmg;
    else d.dmg = Math.max(1, Math.round(base.dmg * this.def.dmgMul));
    if (this.attack.air) d.level = 'high'; // jumping attacks are overheads
    return d;
  }

  // The strike's hitbox while its active frames run.
  attackBox() {
    if (!this.attack) return null;
    const a = ATTACKS[this.attack.kind];
    const f = this.attack.frame;
    if (f < a.startup || f >= a.startup + a.active) return null;
    const k = this.attack.kind;
    let reach; let yTop; let h;
    if (k === 'dragon') {
      reach = 96; yTop = this.y - 218; h = 190;
    } else if (k === 'spin') {
      reach = this.def.kickRange + 16; yTop = this.y - 128; h = 62;
    } else if (k === 'clp' || k === 'clk' || k === 'chk') {
      reach = k === 'chk' ? this.def.kickRange + 8 : this.def.punchRange - 6;
      yTop = this.y - 74; h = 42;
    } else if (k === 'lp' || k === 'hp' || k === 'chp') {
      reach = this.def.punchRange + (k === 'hp' || k === 'chp' ? 8 : 0);
      yTop = this.crouching || k === 'chp' ? this.y - 128 : this.y - 168;
      h = 48;
    } else { // lk / hk
      reach = this.def.kickRange;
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
    this.attack = {
      kind,
      frame: 0,
      hasHit: false,
      hitCount: 0,
      lastHitF: -99,
      air: !!opts.air,
      phase: 'start',
      spawned: false,
    };
    this.state = 'attack';
    this.stateT = 0;
    this.isBlocking = false;
    if (!opts.air) this.vx = 0;
    if (kind === 'dragon') this.invulnT = Math.max(this.invulnT, 9);
    if (kind === 'super') this.meter = 0;
  }

  // Receive one hit. `att` is resolved frame data, `attacker` the foe,
  // `fx` the effects sink. Returns 'hit' | 'block' | 'whiff'.
  receiveHit(att, attacker, fx) {
    if (this.ko || this.state === 'down' || this.state === 'getup' || this.invulnT > 0) return 'whiff';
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
      if (this.hp <= 0) this.doKo(attacker, fx);
      return 'block';
    }
    // Clean hit: combo damage scaling on the attacker's string.
    const scale = attacker.combo <= 0 ? 1 : Math.max(0.55, 1 - 0.09 * attacker.combo);
    const dmg = Math.max(1, Math.round(att.dmg * scale));
    this.hp = Math.max(0, this.hp - dmg);
    this.meter = Math.min(100, this.meter + METER_PER_HIT_TAKEN);
    attacker.meter = Math.min(100, attacker.meter + (att.kind === 'super' ? 0 : METER_PER_HIT_DEALT));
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
    return 'hit';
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

    if (this.onGround && !this.busy) {
      this.facing = foe.x >= this.x ? 1 : -1;
    }

    if (this.state === 'ko') { this.applyPhysics(true); return; }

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
    const heldToward = toward === 1 ? ctl.right : ctl.left;
    const heldAway = toward === 1 ? ctl.left : ctl.right;
    void heldToward;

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

    // Guard stance: hold away (stand) or down+away (crouch). Jumping out
    // of guard (back-jump) skips the stance for this frame.
    this.isBlocking = false;
    if (heldAway && !ctl.jumpPressed && !ctl.lpPressed && !ctl.lkPressed && !ctl.hpPressed && !ctl.hkPressed) {
      this.isBlocking = true;
      this.blockLow = !!ctl.down;
      if (this.state !== 'blockstand') this.setState('blockstand');
      this.vx = 0;
      this.applyPhysics();
      return;
    }
    if (this.state === 'blockstand') this.setState('idle');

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
      const now = this.stateT + performance.now();
      if (this.lastTap.dir === dir && now - this.lastTap.t < 260 && this.dashT <= 0) {
        this.dashT = 12;
        this.dashDir = dir;
        fx.sound('dash');
        fx.dust(this.x, this.y, this.facing);
      }
      if (dir !== this.lastTap.dir || now - this.lastTap.t > 260) {
        this.lastTap = { dir, t: now };
      }
      this.vx = dir * this.def.speed * (this.dashT > 0 ? 2.1 : 1);
      this.walkPhase += this.dashT > 0 ? 0.55 : 0.32;
      this.setState('walk');
    } else {
      this.vx *= 0.6;
      if (Math.abs(this.vx) < 0.2) this.vx = 0;
      this.setState('idle');
    }
    this.applyPhysics();
  }

  // Command motions. Returns true when a special consumed the input.
  trySpecials(ctl, fx) {
    const punch = ctl.lpPressed || ctl.hpPressed;
    const kick = ctl.lkPressed || ctl.hkPressed;
    if (!punch && !kick && !ctl.special) return false;
    const h = ctl.history || [];
    const f = ctl.frame || 0;
    const qcf = () => matchMotion(h, f, this.facing, ['D', 'DF', 'F']) || matchMotion(h, f, this.facing, ['D', 'F']);
    const qcb = () => matchMotion(h, f, this.facing, ['D', 'DB', 'B']) || matchMotion(h, f, this.facing, ['D', 'B']);
    const dp = () => matchMotion(h, f, this.facing, ['F', 'D', 'DF']) || matchMotion(h, f, this.facing, ['F', 'D', 'F']);
    let kind = null;
    if (ctl.special) kind = ctl.special;
    else if (punch && this.meter >= 100 && ctl.hpPressed && qcf()) kind = 'super';
    else if (punch && dp()) kind = 'dragon';
    else if (punch && qcf()) kind = 'fireball';
    else if (kick && qcb()) kind = 'spin';
    if (!kind) return false;
    if (kind === 'super' && this.meter < 100) kind = 'fireball';
    fx.sound(kind === 'fireball' || kind === 'super' ? 'charge' : kind === 'dragon' ? 'dragon' : 'spin');
    this.startAttack(kind);
    return true;
  }

  tryThrow(foe, fx) {
    this.startAttack('throw');
    const close = Math.abs(foe.x - this.x) <= THROW_RANGE && Math.abs(foe.y - this.y) < 60;
    if (close && foe.onGround && !foe.ko && foe.state !== 'down' && foe.state !== 'getup' && foe.invulnT <= 0) {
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
    if (atk.kind === 'fireball' || atk.kind === 'super') {
      if (atk.frame === a.startup && !atk.spawned) {
        atk.spawned = true;
        fx.spawnProjectile(this, atk.kind);
        fx.sound(atk.kind === 'super' ? 'superFire' : 'fireball');
        if (atk.kind === 'super') { fx.flash(this.def.accent); fx.shake(7); }
      }
      this.applyPhysics();
    } else if (atk.kind === 'dragon') {
      if (atk.phase === 'start' && atk.frame >= a.startup) {
        atk.phase = 'air';
        this.vy = -14.2;
        this.vx = this.facing * 2.3;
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
    } else if (atk.kind === 'spin') {
      if (atk.frame >= a.startup && atk.frame < a.startup + a.active) {
        this.vx = this.facing * 6.1;
      }
      this.applyPhysics();
    } else {
      if (atk.frame === a.startup && !atk.air) this.vx = this.facing * 1.6;
      this.applyPhysics();
      if (atk.air && this.onGround && atk.frame > a.startup + a.active) {
        this.attack = null;
        this.setState('idle');
        return;
      }
    }
    const total = a.startup + a.active + a.recovery;
    if (atk.kind !== 'dragon' && atk.frame >= total) {
      this.attack = null;
      this.setState(this.onGround ? 'idle' : 'jump');
    }
  }

  setState(s) {
    if (this.state !== s) { this.state = s; this.stateT = 0; }
  }

  applyPhysics(koFall = false) {
    this.x += this.vx;
    this.y += this.vy;
    if (!this.onGround) this.vy += GRAVITY;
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

  // Keep fighters from walking through each other.
  separateFrom(foe) {
    const minDist = (this.width + foe.width) / 2 - 6;
    const dx = foe.x - this.x;
    if (Math.abs(dx) < minDist && Math.abs(this.y - foe.y) < 120) {
      const push = (minDist - Math.abs(dx)) / 2;
      const dir = dx >= 0 ? 1 : -1;
      this.x -= push * dir;
      foe.x += push * dir;
      this.x = Math.max(ARENA_LEFT + this.width / 2, Math.min(ARENA_RIGHT - this.width / 2, this.x));
      foe.x = Math.max(ARENA_LEFT + foe.width / 2, Math.min(ARENA_RIGHT - foe.width / 2, foe.x));
    }
  }
}

// Resolve one frame of strikes between the two fighters.
export function resolveHits(a, b, fx) {
  for (const [atk, def] of [[a, b], [b, a]]) {
    if (!atk.attack || atk.state !== 'attack') continue;
    const kind = atk.attack.kind;
    if (kind === 'fireball' || kind === 'super' || kind === 'throw') continue;
    const box = atk.attackBox();
    if (!box) continue;
    // The spin kick may connect up to three times, spaced out.
    if (atk.attack.hasHit) {
      const canAgain = kind === 'spin' && atk.attack.hitCount < 3 &&
        atk.attack.frame - atk.attack.lastHitF >= 6;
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
    if (result === 'block') {
      fx.sparks(hx, hy, '#7ad7ff', 8);
      fx.sound('block');
    } else {
      fx.sparks(hx, hy, kind === 'dragon' ? '#ffd23e' : atk.def.light, kind === 'dragon' || kind === 'hk' ? 22 : 13);
      fx.shake(kind === 'dragon' || kind === 'hk' || kind === 'spin' ? 7 : 4);
      fx.floatText(hx, hy - 30, `-${att.dmg}`, '#ffffff', 24);
      fx.sound(kind === 'lp' || kind === 'lk' || kind === 'clp' || kind === 'clk' ? 'punch' : 'kick');
    }
  }
}
