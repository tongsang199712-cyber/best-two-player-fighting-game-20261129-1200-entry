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
import { matchMotion, matchDpRoll } from './input.js';

export const BODY_W = 96;
export const BODY_H = 198;
export const CROUCH_H = 138;
const DOWN_FRAMES = 52;
const GETUP_FRAMES = 16;

const DRAGON_LIKE = ['dragon', 'flamedp', 'swallow', 'clawrise'];
// BUILD 7: the three classic rising uppercuts the user named —
// Sosuke's Rising Heavens Fist, Enshin's Demon Flame Rise, Genya's
// Yaksha Rise. A connect SLAMS the foe down (hard knockdown) with
// the heaviest impact feedback in the game. (Yukishiro's Swallow
// Return shares the rising mechanics but keeps its own feel.)
const DRAGON_HARD = ['dragon', 'flamedp', 'clawrise'];
const CAST_KINDS = ['fireball', 'groundflame', 'flamewave', 'super', 'pillarCast'];
const DASH_SLASH = { iaidash: 16.5, phantom: 13.5 };
const DASH_CINE = ['dashgrab', 'superrave', 'supercut'];
export const SUPER_KINDS = ['super', 'pillarCast', 'superrave', 'supercut'];
const PUNCH_KINDS = new Set(['lp', 'hp', 'clp', 'chp']);
export const NORMAL_KINDS = ['lp', 'hp', 'lk', 'hk', 'clp', 'clk', 'chp', 'chk'];

// Can this fighter's strike swat an incoming projectile out of the air
// (BUILD 4)? Elemental / weapon strikes can — the swordsman's cuts and
// sword-ki, the flame fists and feet, the violet claws, normals
// included. The bare-fisted wave artist breaks shots with his specials
// only. Super projectiles are never swatted (they plough through).
export function breaksProjectile(attacker, att) {
  if (!att) return false;
  if (att.weapon === 'sword' || att.weapon === 'flame' || att.weapon === 'claw') return true;
  return !NORMAL_KINDS.includes(att.kind);
}

// Scripted cinematic hits for the dash-grab family. `at` is frames after
// the grab connects; the final step releases the foe. `release:
// 'pushfly'` (BUILD 4) ends the hold by shoving the foe flying AWAY
// from the attacker while the attacker steps in behind the shove —
// never toward, never through. A step's `flash` fires a full-screen
// flash of that colour on the finisher.
const CINE = {
  dashgrab: {
    dashSpeed: 11.5, dur: 32, endKb: 11, release: 'pushfly', stepIn: 30,
    steps: [{ at: 4, dmg: 4 }, { at: 12, dmg: 4 }, { at: 20, dmg: 7, burst: true }],
  },
  superrave: {
    dashSpeed: 12.5, dur: 72, endKb: 9,
    steps: [
      { at: 5, dmg: 3 }, { at: 11, dmg: 3 }, { at: 17, dmg: 3 }, { at: 23, dmg: 3 },
      { at: 29, dmg: 3 }, { at: 35, dmg: 3 }, { at: 41, dmg: 3 }, { at: 47, dmg: 3 },
      { at: 62, dmg: 10, burst: true, flash: '#e08cff' },
    ],
  },
  supercut: {
    dashSpeed: 12.5, dur: 58, endKb: 8, air: true,
    steps: [
      { at: 4, dmg: 4 }, { at: 11, dmg: 4 }, { at: 18, dmg: 4 },
      { at: 25, dmg: 4 }, { at: 32, dmg: 4 }, { at: 39, dmg: 4 },
      { at: 50, dmg: 8, burst: true, slam: true, flash: '#d8f4ff' },
    ],
  },
};

function castSound(kind) {
  if (kind === 'fireball') return 'waveCast';
  if (kind === 'flamewave') return 'flameCast';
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
    this.chainGrace = null; // BUILD 4: rekka window that outlives the move by a few frames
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
    this.heldBy = null; // BUILD 9: whoever is holding me in a grab script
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
  // BUILD 5: the phantom ghosts through shots flying at body height,
  // but fire crawling along the FLOOR is ground itself — there is no
  // slipping through a ground flame wave (Enshin's or Genya's).
  // BUILD 6: the Crimson Lotus landing splash is floor fire too — the
  // phantom cannot slip it either (it was the one approach tool that
  // ignored Enshin's new landing coverage entirely).
  phasing(kind) {
    if (kind === 'groundflame' || kind === 'flamewave' || kind === 'splash') return false;
    return this.attack && this.attack.kind === 'phantom' &&
      this.attack.frame < ATTACKS.phantom.startup + ATTACKS.phantom.active + 8;
  }

  // BUILD 5: Genya's afterimage dashes (Nightrunner Seize, Yaksha
  // Rave) are phantoms in motion — projectiles pass through the
  // afterimages while he is actually dashing. Strikes still hit him;
  // this is his designed way in against wave zoners, and BUILD 5's
  // new ground wave had quietly taken it away (the CPU balance gate
  // caught his counter-share vs Enshin collapsing).
  dashSlip() {
    if (!this.attack) return false;
    const k = this.attack.kind;
    if (k !== 'dashgrab' && k !== 'superrave') return false;
    const a = ATTACKS[k];
    return this.attack.frame < a.startup + a.active;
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
    // Yukishiro's iaido is a beat quicker than the rest of the roster:
    // his normal strikes start 1f sooner (BUILD 4 buff).
    if (this.def.fastNormals && NORMAL_KINDS.includes(k)) {
      d.startup = Math.max(2, d.startup - this.def.fastNormals);
    }
    if (k === 'fireball' || k === 'groundflame' || k === 'flamewave') d.dmg = this.def.projDmg;
    else if (DRAGON_LIKE.includes(k)) {
      d.dmg = this.def.dpDmg;
      // BUILD 7: a rising uppercut ALWAYS ends in a hard knockdown —
      // launched, slammed down, lying, then the getup. Guaranteed by
      // construction here, not just by the frame table's hard flag.
      if (DRAGON_HARD.includes(k)) d.hard = true;
    }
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
      // Enshin's flame wreathe his feet as much as his fists (the
      // user's rule: flame punches AND kicks swat projectiles).
      else if (this.def.weapon === 'flame') d.weapon = 'flame';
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
      // BUILD 6: a taller, longer box — the diving flame kick hunts
      // jump-ins now, not just grounded foes.
      reach = 136; yTop = this.y - 148; h = 106;
    } else if (k === 'iaidash' || k === 'phantom') {
      reach = 142; yTop = this.y - 172; h = 112;
    } else if (k === 'snow') {
      reach = 134; yTop = this.y - 166; h = 104;
    } else if (k.startsWith('chainF')) {
      // BUILD 6: Enshin's chain is a FLAME ERUPTION in front of the
      // rushing fist, not a bare punch box — wide and tall, matching
      // the fan of fire the renderer draws (what you see is what
      // hits). Stage 3's burst is the widest.
      reach = this.def.punchRange + (k.endsWith('3') ? 48 : 36);
      yTop = this.y - 200; h = 112;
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
      bufferedPunch: false, // BUILD 4: a rekka follow-up pressed early
      spawnCount: 0,        // BUILD 4: multi-spawn casts (the super)
    };
    this.state = 'attack';
    this.stateT = 0;
    this.isBlocking = false;
    this.chainGrace = null;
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
    // BUILD 4 knockback law: the victim always flies AWAY from the
    // attacker's body, judged by where the victim actually stands —
    // never toward the attacker, never through him. (BUILD 3 derived
    // the direction from the attacker's facing alone, so the cyclone
    // kick's centred hitbox SUCKED a foe standing behind the attacker
    // straight through him.)
    const kbDir = this.x === attacker.x ? attacker.facing : (this.x > attacker.x ? 1 : -1);
    const guarding = this.isBlocking && this.onGround && att.level !== 'throw';
    const guardWorks = guarding && (
      att.level === 'mid' ||
      (att.level === 'low' && this.blockLow) ||
      (att.level === 'high' && !this.blockLow));
    if (guardWorks) {
      this.hp = Math.max(0, this.hp - att.chip);
      this.meter = Math.min(100, this.meter + METER_PER_BLOCK);
      attacker.meter = Math.min(100, attacker.meter + METER_PER_BLOCK);
      this.vx = att.kb * 0.55 * kbDir;
      this.state = 'block';
      this.stateT = 0;
      this.blockstun = att.blockstun;
      this.flash = 3;
      this.attack = null;
      fx.hitstop(Math.max(1, att.hitstop - 2));
      this.cornerPush(att, attacker, true, kbDir);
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
      this.vx = att.kb * kbDir;
      this.onGround = false;
    } else if (att.hard) {
      // A grounded hard hit (a sweep) puts the defender straight down.
      this.state = 'down';
      this.stateT = 0;
      this.vx = att.kb * kbDir;
    } else {
      this.state = 'hit';
      this.stateT = 0;
      this.hitstun = att.hitstun;
      this.landHard = false;
      this.vx = att.kb * kbDir;
    }
    this.cornerPush(att, attacker, false, kbDir);
    return 'hit';
  }

  // Corner push: if this defender is already pinned to the wall in the
  // push direction, the attacker takes the pushback instead.
  cornerPush(att, attacker, blocked, kbDir = attacker.facing) {
    const dir = kbDir;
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
    if (this.chainGrace) { this.chainGrace.t--; if (this.chainGrace.t <= 0) this.chainGrace = null; }

    if (this.state === 'held') {
      // The grab script owns the body — unless the script is gone
      // (the holder was hit out of it by a stray shot): then fall
      // down instead of hanging in the air forever.
      const h = this.heldBy;
      if (!h || !h.attack || !['throw', 'dashgrab', 'superrave', 'supercut'].includes(h.attack.kind)) {
        this.heldBy = null;
        this.setState('down');
        return;
      }
      return;
    }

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

    // Rekka grace (BUILD 4): a follow-up pressed in the first frames
    // after a chain stage ends still chains. Human re-presses land
    // right on that boundary; without this they decay into a plain
    // punch and the rekka "never comes out".
    if (this.chainGrace && (ctl.lpPressed || ctl.hpPressed)) {
      const g = this.chainGrace;
      this.chainGrace = null;
      fx.sound(castSound(g.next));
      this.startAttack(g.next, { strength: g.strength });
      return;
    }
    // Specials first (they consume the button press).
    if (this.trySpecials(ctl, fx)) return;
    // Throw: light punch + light kick together at point blank.
    // (BUILD 9: a same-frame press is only half the story — a press
    // staggered by a frame or two is caught by the conversion check
    // in updateAttack, which turns the just-started light normal
    // into the throw. That stagger is how human fingers actually
    // land on two keys, and it is why the old throw "didn't exist".)
    if (ctl.lpPressed && ctl.lkPressed) {
      this.startThrow(this.throwDirFor(ctl));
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
      // BUILD 4 forgiveness: a motion may end on the diagonal (pressing
      // the button while still holding DF/DB counts — the BUILD 3
      // matcher demanded the final bare direction), and the dragon
      // punch also accepts the keyboard roll →, ↘ (matchDpRoll).
      const qcf = () => matchMotion(h, f, this.facing, ['D', 'DF', 'F']) || matchMotion(h, f, this.facing, ['D', 'F']) || matchMotion(h, f, this.facing, ['D', 'DF']);
      const qcb = () => matchMotion(h, f, this.facing, ['D', 'DB', 'B']) || matchMotion(h, f, this.facing, ['D', 'B']) || matchMotion(h, f, this.facing, ['D', 'DB']);
      const dp = () => matchMotion(h, f, this.facing, ['F', 'D', 'DF']) || matchMotion(h, f, this.facing, ['F', 'D', 'F']) || matchDpRoll(h, f, this.facing);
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

  // Which way the throw goes, from the direction held as it starts:
  // toward the foe (or neutral) slams him forward; holding AWAY
  // swings him overhead and dumps him behind — the two sides swap.
  throwDirFor(ctl) {
    const away = this.facing === 1 ? ctl.left : ctl.right;
    return away ? 'B' : 'F';
  }

  startThrow(dir) {
    this.startAttack('throw');
    this.attack.throwDir = dir || 'F';
  }

  // Can the grab connect with this foe right now? A throw is
  // UNBLOCKABLE — guarding, standing or crouching, makes no
  // difference; that is the entire point of it. It whiffs on a foe
  // who is airborne, down, getting up, already held, in hitstun,
  // or strike-invulnerable — and a foe whose own blow is already
  // ACTIVE cannot be grabbed out of it: his hit resolves first
  // (the arcade priority rule — throws lose to strikes).
  throwConnects(foe) {
    if (!foe.onGround || foe.ko || foe.invulnT > 0) return false;
    if (['down', 'getup', 'held', 'hit', 'ko', 'win'].includes(foe.state)) return false;
    if ((foe.x - this.x) * this.facing < -10) return false; // must be in front
    if (Math.abs(foe.y - this.y) >= 60) return false;
    const gap = Math.abs(foe.x - this.x) - (this.width + foe.width) / 2;
    if (gap > THROW_RANGE) return false;
    if (foe.state === 'attack' && foe.attack) {
      const fa = foe.attackData();
      if (fa && foe.attack.frame >= fa.startup) return false;
    }
    return true;
  }

  // BUILD 9: the universal throw as a staged grab, in three readable
  // acts — GRAB (the foe is seized and held, struggling), LIFT (he
  // is hoisted off the floor; a back throw swings him overhead to
  // behind), SLAM (he is driven into the ground at dragon-hit
  // weight and released into the standard hard-knockdown flow).
  // The old BUILD 3-8 throw resolved the whole thing in the press
  // frame — no startup, no grab, no slam — and its same-frame-only
  // input meant staggered human presses never saw it at all.
  updateThrow(atk, a, foe, fx) {
    const SLAM_AT = 18; // hold frames before the slam lands
    const RECOVER = 12; // the thrower's breath after the release
    if (atk.phase === 'hold') {
      atk.cineT++;
      const back = atk.throwDir === 'B';
      if (atk.cineT < SLAM_AT) {
        // Grip (1-7): pinned where he was caught, struggling.
        // Lift (8-17): hoisted up; a back throw arcs him overhead.
        const liftT = Math.max(0, Math.min(1, (atk.cineT - 7) / 10));
        const arc = Math.sin(liftT * Math.PI * 0.5);
        foe.y = GROUND_Y - arc * 56;
        foe.x = this.x + (back
          ? atk.holdOff * (1 - arc) - this.facing * 54 * arc
          : atk.holdOff * (1 - 0.25 * arc))
          + (atk.cineT < 8 ? Math.sin(atk.cineT * 2.2) * 1.5 : 0);
        foe.facing = -this.facing;
        this.applyPhysics();
        return;
      }
      // SLAM: flat damage through the direct channel (no guard, no
      // scaling — the script owns the body), at full slam weight.
      const att = this.attackData();
      foe.heldBy = null;
      foe.takeDirect(att.dmg, this, fx);
      fx.hitstop(att.hitstop);
      fx.shake(11);
      fx.sound('dragonHit');
      fx.sound('throw');
      fx.dust(foe.x, GROUND_Y, 10);
      fx.ring(foe.x, GROUND_Y - 24, '#ffd23e');
      fx.sparks(foe.x, GROUND_Y - 40, '#ffffff', 16);
      if (!foe.ko) {
        foe.state = 'hit';
        foe.stateT = 0;
        foe.landHard = true;
        foe.onGround = false;
        foe.y = Math.min(foe.y, GROUND_Y - 30);
        foe.vy = att.launch;
        foe.vx = att.kb * this.facing * (back ? -1 : 1);
        if (back) foe.x = this.x - this.facing * 74;
      }
      atk.phase = 'recover';
      atk.landT = 0;
      this.applyPhysics();
      return;
    }
    if (atk.phase === 'recover') {
      this.applyPhysics();
      atk.landT = (atk.landT || 0) + 1;
      if (atk.landT >= RECOVER) {
        this.attack = null;
        this.setState('idle');
      }
      return;
    }
    // phase 'start': a small committed step in during startup, then
    // the grab window. A whiff runs the table's full recovery —
    // long enough for a heavy punch to cash in (the punish law).
    if (atk.frame < a.startup) this.vx = this.facing * 1.3;
    this.applyPhysics();
    if (!atk.hasHit && atk.frame >= a.startup && atk.frame < a.startup + a.active &&
        this.throwConnects(foe)) {
      atk.hasHit = true;
      atk.phase = 'hold';
      atk.cineT = 0;
      atk.holdOff = foe.x - this.x; // pin him exactly where he was caught
      this.vx = 0;
      foe.state = 'held';
      foe.stateT = 0;
      foe.attack = null;
      foe.vx = 0;
      foe.vy = 0;
      foe.isBlocking = false;
      foe.heldBy = this;
      fx.sound('grab');
      fx.shake(4);
      fx.sparks(foe.x, foe.y - 110, this.def.accent, 10);
      return;
    }
    if (atk.frame >= a.startup + a.active + a.recovery) {
      this.attack = null;
      this.setState('idle');
    }
  }

  updateAttack(ctl, foe, fx) {
    const atk = this.attack;
    const a = this.attackData();
    atk.frame++;
    const k = atk.kind;

    // BUILD 9 throw conversion: LP and LK pressed a frame or two
    // apart — the first press already started its light normal, and
    // the partner press converts that normal into the throw while
    // it is still in its first frames. (Pressed together, the pair
    // never reaches here: free control starts the throw directly.)
    if (!atk.air && atk.frame <= 3 &&
        ((k === 'lp' && ctl.lkPressed) || (k === 'lk' && ctl.lpPressed))) {
      this.startThrow(this.throwDirFor(ctl));
      return;
    }

    if (k === 'throw') { this.updateThrow(atk, a, foe, fx); return; }

    // Rekka follow-up (BUILD 4): a punch pressed at ANY point during
    // the current stage is buffered, and the chain fires the moment
    // the follow-up window opens. BUILD 3 only honoured a press inside
    // a 14-frame window late in a 23-frame move, so real players'
    // follow-ups were eaten and the rekka "never came out".
    if (atk.chainNext && (ctl.lpPressed || ctl.hpPressed)) atk.bufferedPunch = true;
    if (atk.chainNext && atk.bufferedPunch && atk.frame >= a.startup + a.active - 2) {
      const next = atk.chainNext;
      fx.sound(castSound(next));
      this.startAttack(next, { strength: atk.strength });
      return;
    }

    if (CAST_KINDS.includes(k)) {
      // The wave super (BUILD 4) is a barrage: three vacuum waves,
      // one every 14 frames, not a single fat shot.
      const spawns = k === 'super' ? 3 : 1;
      if (atk.spawnCount < spawns && atk.frame >= a.startup + atk.spawnCount * 14) {
        atk.spawnCount++;
        atk.spawned = true;
        if (k === 'pillarCast') {
          fx.spawnPillarSeries(this, foe.x);
          fx.sound('flameCast');
        } else {
          fx.spawnProjectile(this, k, atk.strength);
          fx.sound(k === 'super' ? 'superFire' : k === 'flamewave' ? 'flameCast' : 'fireball');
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
        // Swallow Return's rising cut throws a diagonal sword-ki arc.
        if (k === 'swallow') fx.spawnSwordWave(this, -6.5);
      }
      const wasAir = !this.onGround;
      this.applyPhysics();
      if (atk.phase === 'air' && wasAir && this.onGround) atk.phase = 'land';
      if (atk.phase === 'land' && atk.frame > a.startup + a.active + a.recovery + 16 + (a.landLag || 0)) {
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
      // The Crescent Moon's cut throws a sword-ki wave (BUILD 4).
      if (k === 'iaidash' && atk.frame === a.startup && !atk.spawned) {
        atk.spawned = true;
        fx.spawnSwordWave(this, 0);
      }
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
        // The first cut sends a sword-ki wave ahead of the blades.
        if (!atk.spawned) { atk.spawned = true; fx.spawnSwordWave(this, 0); }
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
      if (atk.chainNext) this.chainGrace = { next: atk.chainNext, t: 7, strength: atk.strength };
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
  // an overhead that crosses most of the screen. BUILD 6: the flying
  // foot drags a trail of flame, a guard BOUNCES him back out of
  // punish range instead of dropping him at the foe's feet, and the
  // landing bursts into a fan of flame (a real hitbox — the splash).
  updateFlykick(atk, a, fx) {
    if (atk.phase === 'start' && atk.frame >= a.startup) {
      atk.phase = 'fly';
      // BUILD 7: the dive RUSHES — launch vx 8.6 -> 12.4 px/f (the
      // arc keeps its shape, just flown faster and further).
      this.vy = -9.8;
      this.vx = this.facing * 12.4;
      this.onGround = false;
      fx.dust(this.x, this.y, 6);
    }
    if (atk.phase === 'fly') {
      if (atk.frame % 2 === 0) {
        fx.sparks(this.x - this.facing * 18, this.y - 66, '#ff7a1a', 2);
        fx.sparks(this.x - this.facing * 30, this.y - 44, '#ffc46b', 1);
      }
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
      // The landing splash: a fan of flame where the kick comes down.
      if (!atk.splashSpawned) { atk.splashSpawned = true; fx.spawnFlameSplash(this); }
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
        atk.holdOff = foe.x - this.x; // pin him exactly where he was caught
        this.vx = 0;
        foe.state = 'held';
        foe.stateT = 0;
        foe.attack = null;
        foe.vx = 0;
        foe.vy = 0;
        foe.isBlocking = false;
        foe.heldBy = this;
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
      // Hold the foe where the grab caught him for the whole script.
      // (BUILD 4 fix: pinning at a fixed +58 dragged him ~18px TOWARD
      // the attacker on connect — a grab must never pull the victim
      // inward; the knockback law starts at the catch itself.)
      foe.x = this.x + (atk.holdOff !== undefined ? atk.holdOff : this.facing * 58);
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
          if (step.flash) fx.flash(step.flash); // the finisher's full-screen flash
        }
      }
      if (atk.cineT >= cine.dur) {
        foe.heldBy = null;
        // Release. 'pushfly' (BUILD 4, the Nightrunner Seize): the foe
        // is SHOVED flying away from the attacker, who steps in behind
        // the shove. The air cinematics slam the foe down out of the
        // sky; the rest slam him down where he stands.
        if (!foe.ko) {
          if (cine.release === 'pushfly') {
            foe.state = 'hit';
            foe.stateT = 0;
            foe.vy = -5.5;
            foe.vx = cine.endKb * this.facing;
            foe.onGround = false;
            foe.landHard = true;
            const half = this.width / 2;
            this.x += this.facing * (cine.stepIn || 0);
            this.x = Math.max(ARENA_LEFT + half, Math.min(ARENA_RIGHT - half, this.x));
            // Launch from outside body-contact distance: stepping in
            // first would leave the pair overlapping, and separation
            // would shove the attacker back out, eating the step-in.
            foe.x = this.x + this.facing * 92;
          } else if (cine.air) {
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
    // A cinematic hold owns both positions: the foe is pinned inside
    // minDist on purpose, and splitting the overlap every frame would
    // ratchet the pair backwards across the stage during the hold.
    if (this.state === 'held' || foe.state === 'held') return;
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
    // BUILD 4: a BLOCKED cyclone kick drops straight out of the sky
    // into its long landing recovery — the free punish the BUILD 3
    // version never gave (it just kept spinning through the guard).
    if (kind === 'spin' && result === 'block' && atk.attack.phase === 'travel') {
      atk.attack.phase = 'fall';
    }
    // BUILD 6: a BLOCKED crimson lotus BOUNCES off the guard — the
    // flame kick rebounds away from the foe as it falls, so the
    // defender must walk in to punish instead of collecting a free
    // heavy at point blank (the BUILD 4/5 kick died at his feet).
    if (kind === 'flykick' && result === 'block' && atk.attack.phase === 'fly') {
      atk.vx = -atk.facing * 5.5;
    }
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
      // BUILD 7: a connected rising uppercut is the hardest impact
      // in the game — a fat spark burst, a shockwave ring and a
      // screen shake well past any other special's.
      const dragonSlam = DRAGON_HARD.includes(kind);
      fx.sparks(hx, hy, DRAGON_LIKE.includes(kind) ? '#ffd23e' : atk.def.light,
        dragonSlam ? 36 : (isSpecial ? 24 : (kind === 'hk' ? 20 : 13)));
      if (dragonSlam) fx.ring(hx, hy, '#ffd23e');
      fx.shake(dragonSlam ? 11 : (isSpecial ? 7 : 4));
      fx.floatText(hx, hy - 30, `-${att.dmg}`, '#ffffff', 24);
      if (isSpecial) fx.burst(hx, hy, att.weapon, false);
      // Yaksha Rise connects in an explosion of violet flame (BUILD 4).
      if (kind === 'clawrise') {
        fx.burst(hx, hy, 'claw', true);
        fx.sound('purpleHit');
      }
      if (dragonSlam) {
        // The deep slam thud under everything; the flame rise keeps
        // its fire crackle layered on top.
        fx.sound('dragonHit');
        if (kind === 'flamedp') fx.sound('flameHit');
      } else {
        fx.sound(att.weapon === 'flame' ? 'flameHit'
          : att.weapon === 'claw' ? 'clawHit'
          : att.weapon === 'sword' ? 'swordHit'
          : PUNCH_KINDS.has(kind) ? 'punch' : 'kick');
      }
    }
  }
}
