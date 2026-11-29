// Neon Clash — the Fighter: physics, states, attacks, hit resolution.
// A fighter is a state machine: idle, walk, jump, crouch, attack, block,
// hit, ko, win. Attacks carry startup/active/recovery frames and a hitbox
// that only lands while the attack is active.

import {
  ARENA_LEFT, ARENA_RIGHT, ATTACKS, CHIP_DAMAGE, GRAVITY, GROUND_Y,
  METER_PER_HIT_DEALT, METER_PER_HIT_TAKEN, SUPER_DAMAGE_MULT, WALK_PUSH,
} from './config.js';

export const BODY_W = 96;
export const BODY_H = 198;
export const CROUCH_H = 138;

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
    this.attack = null; // { kind, frame, hasHit, damage, super }
    this.walkPhase = 0;
    this.isBlocking = false;
    this.onGround = true;
    this.ko = false;
    this.flash = 0; // white hit flash frames
    this.dashT = 0; // dash timer
    this.dashDir = 0;
    this.lastTap = { dir: 0, t: -999 };
    this.combo = 0;
    this.comboT = 0;
  }

  get width() { return BODY_W * this.def.bulk; }
  get height() { return this.state === 'crouch' ? CROUCH_H : BODY_H; }
  get bodyTop() { return this.y - this.height; }
  get busy() { return ['attack', 'hit', 'ko', 'win'].includes(this.state); }

  bodyBox() {
    return { x: this.x - this.width / 2, y: this.bodyTop, w: this.width, h: this.height };
  }

  // The strike's hitbox while its active frames run.
  attackBox() {
    if (!this.attack) return null;
    const a = ATTACKS[this.attack.kind];
    const f = this.attack.frame;
    if (f < a.startup || f >= a.startup + a.active) return null;
    const range = this.attack.kind === 'punch'
      ? this.def.punchRange
      : this.attack.kind === 'kick' ? this.def.kickRange : this.def.kickRange + 30;
    const reach = range;
    const yTop = this.attack.kind === 'kick' ? this.y - 122 : this.y - 168;
    const h = this.attack.kind === 'kick' ? 56 : 48;
    return {
      x: this.facing === 1 ? this.x : this.x - reach,
      y: yTop,
      w: reach,
      h,
    };
  }

  startAttack(kind, isSuper) {
    const a = ATTACKS[kind];
    this.attack = {
      kind,
      frame: 0,
      hasHit: false,
      super: !!isSuper,
      damage: Math.round(
        (kind === 'punch' ? this.def.punchDamage : this.def.kickDamage) *
        (isSuper ? SUPER_DAMAGE_MULT : 1),
      ),
    };
    this.state = 'attack';
    this.stateT = 0;
    this.vx = 0;
    if (isSuper) this.meter = 0;
  }

  takeHit(damage, knockback, launch, hitstun, attacker) {
    if (this.ko) return;
    this.hp = Math.max(0, this.hp - damage);
    this.meter = Math.min(100, this.meter + METER_PER_HIT_TAKEN);
    this.vx = knockback * (attacker.facing);
    if (launch) { this.vy = launch; this.onGround = false; }
    this.state = 'hit';
    this.stateT = 0;
    this.hitstun = hitstun;
    this.flash = 5;
    this.attack = null;
    if (this.hp <= 0) {
      this.ko = true;
      this.state = 'ko';
      this.stateT = 0;
      this.vy = -7;
      this.onGround = false;
    }
  }

  blockHit(knockback, blockstun) {
    this.hp = Math.max(0, this.hp - CHIP_DAMAGE);
    this.meter = Math.min(100, this.meter + METER_PER_HIT_TAKEN);
    this.vx = knockback * 0.6;
    this.state = 'block';
    this.stateT = 0;
    this.blockstun = blockstun;
    this.flash = 3;
    if (this.hp <= 0) { this.ko = true; this.state = 'ko'; this.stateT = 0; }
  }

  // One frame of control. `ctl` is the player's input view (or a CPU brain),
  // `foe` the opponent, `fx` the effects sink { sparks, shake, sound }.
  update(ctl, foe, fx) {
    this.stateT++;
    if (this.flash > 0) this.flash--;
    if (this.comboT > 0) { this.comboT--; if (this.comboT === 0) this.combo = 0; }
    if (this.dashT > 0) this.dashT--;

    // Face the opponent while standing on the ground.
    if (this.onGround && !this.busy) {
      this.facing = foe.x >= this.x ? 1 : -1;
    }

    if (this.state === 'ko') {
      this.applyPhysics();
      return;
    }
    if (this.state === 'hit') {
      this.applyPhysics();
      if (this.stateT >= (this.hitstun || 12) && this.onGround) this.setState('idle');
      return;
    }
    if (this.state === 'block') {
      this.applyPhysics();
      if (this.stateT >= (this.blockstun || 8)) this.setState('idle');
      return;
    }
    if (this.state === 'attack' && this.attack) {
      const a = ATTACKS[this.attack.kind];
      this.attack.frame++;
      // Lunge a little on the strike's startup.
      if (this.attack.frame === a.startup) this.vx = this.facing * 1.6;
      this.applyPhysics();
      if (this.attack.frame >= a.startup + a.active + a.recovery) {
        this.attack = null;
        this.setState('idle');
      }
      return;
    }
    if (this.state === 'win') { this.applyPhysics(); return; }

    // --- free control ---
    this.isBlocking = false;
    const wantBlock = ctl.block && this.onGround;
    if (wantBlock) {
      this.isBlocking = true;
      if (this.state !== 'block-stand') this.setState('block-stand');
      this.vx = 0;
      this.applyPhysics();
      return;
    }
    if (this.state === 'block-stand' && !wantBlock) this.setState('idle');

    if (ctl.punchPressed) {
      fx.sound('whiff');
      this.startAttack('punch', false);
      return;
    }
    if (ctl.kickPressed) {
      const isSuper = this.meter >= 100;
      if (isSuper) fx.sound('super');
      else fx.sound('whiff');
      this.startAttack('super', isSuper);
      if (!isSuper) this.attack.kind = 'kick';
      return;
    }

    if (!this.onGround) {
      const dir = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
      this.vx += dir * 0.25;
      this.vx = Math.max(-this.def.speed, Math.min(this.def.speed, this.vx));
      this.setState('jump');
      this.applyPhysics();
      return;
    }

    if (ctl.jumpPressed) {
      this.vy = -this.def.jump;
      this.onGround = false;
      this.setState('jump');
      fx.sound('jump');
      this.applyPhysics();
      return;
    }

    if (ctl.crouch) {
      this.setState('crouch');
      this.vx = 0;
      this.applyPhysics();
      return;
    }

    const dir = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
    if (dir !== 0) {
      // Double-tap a direction to dash.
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

  setState(s) {
    if (this.state !== s) { this.state = s; this.stateT = 0; }
  }

  applyPhysics() {
    this.x += this.vx;
    this.y += this.vy;
    if (!this.onGround) this.vy += GRAVITY;
    if (this.y >= GROUND_Y) {
      if (!this.onGround && this.vy > 6) {
        // Hard landing dust handled by caller through fx? keep it simple.
      }
      this.y = GROUND_Y;
      this.vy = 0;
      this.onGround = true;
      if (this.state === 'jump') this.setState('idle');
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
    const box = atk.attackBox();
    if (!box || !atk.attack || atk.attack.hasHit) continue;
    const body = def.bodyBox();
    const overlap = box.x < body.x + body.w && box.x + box.w > body.x &&
      box.y < body.y + body.h && box.y + box.h > body.y;
    if (!overlap) continue;
    atk.attack.hasHit = true;
    const att = ATTACKS[atk.attack.kind];
    const dmg = atk.attack.damage;
    const blocking = def.isBlocking && def.onGround && def.facing === -atk.facing;
    if (blocking) {
      def.blockHit(att.knockback, att.blockstun);
      fx.sparks(box.x + (atk.facing === 1 ? box.w : 0), box.y + box.h / 2, '#7ad7ff', 8);
      fx.sound('block');
      atk.meter = Math.min(100, atk.meter + METER_PER_HIT_DEALT * 0.5);
    } else {
      def.takeHit(dmg, att.knockback, att.launch, att.hitstun, atk);
      atk.combo++;
      atk.comboT = 90;
      atk.meter = Math.min(100, atk.meter + METER_PER_HIT_DEALT);
      const hx = box.x + (atk.facing === 1 ? box.w : 0);
      const hy = box.y + box.h / 2;
      fx.sparks(hx, hy, atk.attack.super ? '#ffd23e' : atk.def.light, atk.attack.super ? 26 : 14);
      fx.shake(atk.attack.super ? 10 : 5);
      fx.floatText(hx, hy - 30, `-${dmg}`, atk.attack.super ? '#ffd23e' : '#ffffff', atk.attack.super ? 34 : 24);
      if (atk.attack.super) fx.ring(atk.x, atk.y - 70, atk.def.accent);
      fx.sound(atk.attack.kind === 'punch' ? 'punch' : 'kick');
      if (def.ko) fx.sound('ko');
    }
  }
}
