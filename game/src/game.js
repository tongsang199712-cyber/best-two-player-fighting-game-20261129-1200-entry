// Neon Clash DX — game flow: title, character select, rounds, KO,
// and (BUILD 6) a real match-end results screen — winner, score and
// time big on a panel with clickable / keyboard-selectable REMATCH,
// CHARACTER SELECT and TITLE buttons — plus the same exits on the
// pause menu, so a finished match never needs a page reload. Owns the
// two fighters, the projectiles (waves, ground flames, flame
// pillars), the timer, hitstop, particles, afterimage trails, the
// super-art freeze, pause with both move lists, announcements and
// the CPU opponent used in 1P mode.

import { ATTACKS, BUILD, CHAINS, FIGHTERS, GROUND_Y, NORMAL_NOTES, PROJECTILE, ROUND_TIME, ROUNDS_TO_WIN, VIEW_H, VIEW_W, fighterById } from './config.js';
import { Fighter, resolveHits, breaksProjectile } from './fighter.js';
import { Renderer } from './render.js';
import { P1_KEYS, P2_KEYS } from './input.js';

const START_X = { p1: 420, p2: 860 };

export class Game {
  constructor(canvas, sound, input) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sound = sound;
    this.input = input;
    this.renderer = new Renderer(this.ctx);
    this.phase = 'title'; // title | select | intro | fight | roundEnd | matchEnd
    this.phaseT = 0;
    this.time = 0;
    this.p1 = null;
    this.p2 = null;
    this.round = 1;
    this.timer = ROUND_TIME;
    this.timerAcc = 0;
    this.vsCpu = false;
    this.particles = [];
    this.floatTexts = [];
    this.projectiles = [];
    this.pendingPillars = []; // BUILD 4: the flame-pillar super's schedule
    this.ghosts = []; // afterimage snapshots of dash-arts poses
    this.shake = 0;
    this.hitstop = 0; // frames the fight freezes on a landed blow
    this.slowmo = 0; // frames of KO slow-motion
    this.flashT = 0;
    this.flashColor = '#ffffff';
    this.freezeT = 0; // super-art / KO full freeze frames
    this.zoomT = 0; // camera push-in envelope for the freeze
    this.zoomF = null; // the fighter the camera pushes in on
    this.koFreezeDone = false;
    this.paused = false;
    this._pauseAt = -99;
    this.endTimer = -1; // frames between a KO and the round banner
    this.banner = null; // { main, sub, color, until, scale }
    this.sel = { p1: 0, p2: 1, p1Locked: false, p2Locked: false };
    this.winner = null;
    this.roundWinner = null;
    // BUILD 6 flow: menu state shared by the match-end results screen
    // and the pause menu. menuRects is rebuilt by every render of the
    // active menu so mouse clicks hit-test against what is on screen.
    this.menuSel = 0;
    this.menuRects = [];
    this.pointer = null; // last pointer position in view coords (hover)
    this.click = null; // queued pointer click in view coords
    this._hoverSeen = null; // pointer position the hover highlight last used
    this.matchStartAt = 0; // this.time when the current match began
    this.matchSeconds = 0; // frozen match duration, shown at match end
    this.cpuBrain = { nextThink: 0, plan: 'approach', until: 0, specialAt: 0, chain: 0 };
    this._titleT = 0;
    this._slowAcc = 0;
  }

  // Effects sink handed to fighters.
  get fx() {
    return {
      sound: (name) => { if (this.sound[name]) this.sound[name](); },
      sparks: (x, y, color, n) => this.spawnSparks(x, y, color, n),
      shake: (n) => { this.shake = Math.max(this.shake, n); },
      floatText: (x, y, text, color, size) => this.floatTexts.push({ x, y, text, color, size, life: 45, maxLife: 45 }),
      ring: (x, y, color) => this.particles.push({ kind: 'ring', x, y, color, size: 20, life: 22, maxLife: 22, vx: 0, vy: 0 }),
      dust: (x, y) => this.spawnDust(x, y, 6),
      hitstop: (n) => { this.hitstop = Math.max(this.hitstop, n); },
      flash: (color) => { this.flashT = 6; this.flashColor = color; },
      spawnProjectile: (owner, kind, strength) => this.spawnProjectile(owner, kind, strength),
      spawnFlameSplash: (owner) => this.spawnFlameSplash(owner),
      spawnPillar: (owner, targetX) => this.spawnPillar(owner, targetX),
      spawnPillarSeries: (owner, targetX) => this.spawnPillarSeries(owner, targetX),
      spawnSwordWave: (owner, vy) => this.spawnSwordWave(owner, vy),
      burst: (x, y, weapon, big) => this.spawnBurst(x, y, weapon, big),
      superFreeze: (fighter) => this.superFreeze(fighter),
    };
  }

  spawnProjectile(owner, kind, strength) {
    const att = owner.attackData();
    if (kind === 'groundflame') {
      this.projectiles.push({
        kind, owner, att, hits: 1, hitCount: 0, lastHitAt: -99,
        x: owner.x + owner.facing * 56, y: GROUND_Y - 26,
        vx: owner.facing * 7.4, r: 22, life: 150, spin: Math.random() * 6,
      });
      return;
    }
    if (kind === 'flamewave') {
      // BUILD 5: Enshin's dark harrow — an orange-red flame front that
      // races along the floor. Light crawls, heavy tears (the wave
      // artist's light/heavy speed split, on the ground).
      // BUILD 6: a bigger fire — the front stands taller and wider
      // (r 30), and the renderer grew to match: what you see is what
      // hits. (On QCB+P now; the chain took QCF+P back.)
      const speed = strength === 'H' ? owner.def.projSpeedH : owner.def.projSpeedL;
      this.projectiles.push({
        kind, owner, att, hits: 1, hitCount: 0, lastHitAt: -99,
        x: owner.x + owner.facing * 58, y: GROUND_Y - 27,
        vx: owner.facing * speed, r: 30, life: 170, spin: Math.random() * 6,
      });
      return;
    }
    const isSuper = kind === 'super';
    const speed = isSuper ? 8.4
      : (strength === 'H' ? owner.def.projSpeedH : owner.def.projSpeedL);
    this.projectiles.push({
      kind, owner, att, hits: isSuper ? 2 : 1, hitCount: 0, lastHitAt: -99,
      x: owner.x + owner.facing * 62,
      y: owner.y - 132,
      vx: owner.facing * speed,
      r: isSuper ? PROJECTILE.superR : PROJECTILE.r,
      life: PROJECTILE.life,
      spin: Math.random() * 6,
    });
  }

  // BUILD 6: the Crimson Lotus Kick's landing splash — a fan of
  // flame bursting where the diving kick comes down. A real, short-
  // lived hitbox that covers the landing: it catches a foe standing
  // in the landing zone even when the kick itself flew past.
  // BUILD 7: the fan is BIGGER — r 70 -> 110, and the renderer draws
  // the same radius (what you see is what burns).
  spawnFlameSplash(owner) {
    const x = owner.x + owner.facing * 44;
    this.projectiles.push({
      kind: 'splash', owner, x, y: GROUND_Y - 18, vx: 0, r: 110,
      hits: 1, hitCount: 0, lastHitAt: -99, life: 13, spin: 0,
      att: { dmg: 5, hitstun: 12, blockstun: 8, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 1, kind: 'splash', weapon: 'flame' },
    });
    this.spawnBurst(x, GROUND_Y - 26, 'flame', false);
  }

  // Enshin's super: a pillar of fire erupting where the foe stands.
  // BUILD 6: a fatter, taller column (boxW 132, boxH 368) — the
  // renderer reads the same numbers, so the visible fire IS the hitbox.
  spawnPillar(owner, targetX, opts = {}) {
    const x = Math.max(120, Math.min(VIEW_W - 120, targetX));
    this.projectiles.push({
      kind: 'pillar', owner, x, y: GROUND_Y, vx: 0, r: 64,
      boxW: 132, boxH: 368, life: 46, spin: 0,
      hits: opts.hits ?? 4, hitCount: 0, lastHitAt: -99,
      att: { dmg: opts.dmg ?? 8, hitstun: 14, blockstun: 9, kb: 6, launch: 0, level: 'mid', hard: false, hitstop: 6, chip: 2, kind: 'pillar' },
    });
    this.spawnBurst(x, GROUND_Y - 50, 'flame', true);
    this.shake = Math.max(this.shake, 6);
  }

  // BUILD 4: the Serpent Flame Pillar is a CHAIN of eruptions — one
  // where the foe stands, then one ahead of him, then one behind,
  // twelve frames apart, marching across the stage.
  spawnPillarSeries(owner, foeX) {
    const dir = owner.facing;
    const offsets = [0, 175 * dir, -175 * dir];
    offsets.forEach((off, i) => {
      this.pendingPillars.push({ owner, x: foeX + off, at: this.time + i * 12 });
    });
  }

  // BUILD 4: Yukishiro's sword-ki — a short-lived crescent of force
  // thrown by his cuts. Flies a few hundred pixels and fades; clashes
  // with ordinary waves, loses to supers, and can itself be swatted.
  spawnSwordWave(owner, vy = 0) {
    this.projectiles.push({
      kind: 'swordwave', owner, hits: 1, hitCount: 0, lastHitAt: -99,
      x: owner.x + owner.facing * 80, y: owner.y - 128,
      vx: owner.facing * 14.5, vy, r: 21, life: 20, spin: 0,
      att: { dmg: 4, hitstun: 12, blockstun: 8, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 1, kind: 'swordwave', weapon: 'sword' },
    });
    this.sound.swordCast();
  }

  spawnSparks(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 7;
      this.particles.push({
        kind: 'spark', x, y, color,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5,
        life: 14 + Math.random() * 10, maxLife: 24, size: 2,
      });
    }
  }

  spawnDust(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind: 'dust', x: x + (Math.random() - 0.5) * 40, y: y - 2,
        color: 'rgba(200,190,220,0.5)',
        vx: (Math.random() - 0.5) * 2.4, vy: -Math.random() * 1.6,
        life: 18 + Math.random() * 10, maxLife: 28, size: 4 + Math.random() * 4,
      });
    }
  }

  // Elemental burst for special-move hits — embers for flame, violet
  // wisps for claw, blade streaks and a ring for sword, a ki ring for
  // the wave arts. All procedural particles.
  spawnBurst(x, y, weapon, big) {
    const palettes = {
      flame: ['#ff7a1a', '#ffc46b', '#ff3d00', '#ffe95e'],
      claw: ['#9b30ff', '#d9a5ff', '#e08cff', '#7ad7ff'],
      sword: ['#eaf7ff', '#bfe9ff', '#ffffff'],
      fist: ['#9fc2ff', '#cfe4ff', '#ffd23e'],
    };
    const cols = palettes[weapon] || palettes.fist;
    const n = big ? 26 : 15;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * (big ? 8 : 5.5);
      this.particles.push({
        kind: 'spark', x, y, color: cols[i % cols.length],
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (weapon === 'flame' ? 2.4 : 1.2),
        life: 14 + Math.random() * 12, maxLife: 26, size: 2,
      });
    }
    if (weapon === 'sword' || weapon === 'fist' || big) {
      this.particles.push({
        kind: 'ring', x, y, color: cols[0], size: big ? 30 : 20,
        life: 20, maxLife: 20, vx: 0, vy: 0,
      });
    }
  }

  // The super-art freeze (SF-style): the world stops for ~0.4s, the
  // stage darkens, the camera pushes in on the activator — then the
  // art releases. Also used, shorter, on the round-ending hit.
  superFreeze(fighter) {
    this.freezeT = 24;
    this.zoomT = 36;
    this.zoomF = fighter;
    this.sound.superCast(fighter.def.weapon);
    this.shake = Math.max(this.shake, 3);
  }

  zoomEnv() {
    if (this.zoomT <= 0 || !this.zoomF) return 0;
    const total = 36;
    const elapsed = total - this.zoomT;
    return Math.min(Math.min(1, elapsed / 4), this.zoomT < 9 ? this.zoomT / 9 : 1);
  }

  startMatch(p1Id, p2Id, vsCpu) {
    this.vsCpu = !!vsCpu;
    this.matchStartAt = this.time;
    this.matchSeconds = 0;
    this.menuSel = 0;
    this.p1 = new Fighter(fighterById(p1Id), START_X.p1, 1);
    this.p2 = new Fighter(fighterById(p2Id), START_X.p2, -1);
    this.p1.ghostHp = this.p1.hp;
    this.p2.ghostHp = this.p2.hp;
    this.round = 1;
    this.winner = null;
    this.startRound();
  }

  startRound() {
    for (const p of [this.p1, this.p2]) {
      p.x = p === this.p1 ? START_X.p1 : START_X.p2;
      p.y = 622;
      p.vx = 0; p.vy = 0;
      p.hp = p.maxHp;
      p.ghostHp = p.hp;
      p.meter = 0;
      p.state = 'idle'; p.stateT = 0;
      p.attack = null;
      p.ko = false;
      p.combo = 0; p.comboT = 0;
      p.invulnT = 0;
      p.onGround = true;
    }
    this.p1.facing = 1; this.p2.facing = -1;
    this.projectiles = [];
    this.pendingPillars = [];
    this.ghosts = [];
    this.hitstop = 0;
    this.slowmo = 0;
    this.freezeT = 0;
    this.zoomT = 0;
    this.zoomF = null;
    this.koFreezeDone = false;
    this.paused = false;
    this.endTimer = -1;
    this.timer = ROUND_TIME;
    this.timerAcc = 0;
    this.roundWinner = null;
    this.phase = 'intro';
    this.phaseT = 0;
    this.setBanner(`ROUND ${this.round}`, 'Get ready…', '#ff2e88', 70);
    this.sound.bell();
  }

  setBanner(main, sub, color, frames, scale = 1) {
    this.banner = { main, sub, color, until: this.time + frames, scale };
  }

  endRound(winnerFighter) {
    this.roundWinner = winnerFighter;
    if (winnerFighter) winnerFighter.roundsWon++;
    this.phase = 'roundEnd';
    this.phaseT = 0;
    if (winnerFighter && winnerFighter.roundsWon >= ROUNDS_TO_WIN) {
      this.winner = winnerFighter;
      this.phase = 'matchEnd';
      // BUILD 6: freeze the match clock for the results screen and
      // start the results menu on REMATCH.
      this.matchSeconds = Math.max(1, Math.round((this.time - this.matchStartAt) / 60));
      this.menuSel = 0;
      this.click = null;
      this._hoverSeen = this.pointer ? { x: this.pointer.x, y: this.pointer.y } : null;
      if (!winnerFighter.ko) winnerFighter.state = 'win';
      this.setBanner(`${winnerFighter.name} WINS!`, winnerFighter.def.taunt, '#ffd23e', 240);
      this.sound.win();
    } else if (winnerFighter) {
      if (!winnerFighter.ko) winnerFighter.state = 'win';
      this.setBanner('K.O.!', `${winnerFighter.name} takes the round`, '#ff3b30', 130, 1.5);
    } else {
      this.setBanner('DRAW', 'Nobody takes the round', '#ffffff', 130);
    }
  }

  update() {
    this.time++;
    this.phaseT++;

    // Pause (fight phase): P or Esc freezes the match and shows both
    // move lists. Latched so one key press toggles exactly once even
    // when the fixed-step loop runs several updates per frame.
    if (this.phase === 'fight') {
      if (this.input.wasPressed(['KeyP', 'Escape']) && this.time - this._pauseAt > 8) {
        this.paused = !this.paused;
        this._pauseAt = this.time;
        if (this.paused) {
          this.menuSel = 0;
          this._hoverSeen = this.pointer ? { x: this.pointer.x, y: this.pointer.y } : null;
        }
        this.sound.select();
      }
      if (this.paused) {
        // BUILD 6: the pause screen is a menu too — resume, back to
        // character select, or back to title, by keyboard or mouse.
        // (Esc/P resume is the toggle above; Enter/click confirms.)
        if (!this.input.wasPressed(['KeyP', 'Escape'])) {
          const id = this.menuInput(this.pauseMenuItems());
          if (id) this.activateMenuItem(id);
        } else {
          this.click = null;
        }
        return;
      }
    }

    // BGM follows the phase: menu loop off the fight, battle loop in it.
    this.sound.musicFor(
      this.phase === 'fight' || this.phase === 'roundEnd' || this.phase === 'intro'
        ? 'fight' : 'select');

    if (this.shake > 0) this.shake *= 0.88;
    if (this.shake < 0.3) this.shake = 0;
    if (this.flashT > 0) this.flashT--;
    for (const p of this.particles) {
      p.life--;
      p.x += p.vx || 0;
      p.y += p.vy || 0;
      if (p.vy !== undefined) p.vy += 0.25;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.floatTexts) { t.life--; t.y -= 1.2; }
    this.floatTexts = this.floatTexts.filter((t) => t.life > 0);
    for (const g of this.ghosts) g.life--;
    this.ghosts = this.ghosts.filter((g) => g.life > 0);

    if (this.phase === 'title') {
      this._titleT++;
      if (this.input.wasPressed(['Enter', 'Space', 'NumpadEnter'])) {
        this.sound.unlock();
        this.sound.select();
        this.phase = 'select';
        this.phaseT = 0;
        this.vsCpu = false;
        this.sel = { p1: 0, p2: 1, p1Locked: false, p2Locked: false };
      }
      if (this.input.wasPressed(['KeyC'])) {
        this.sound.unlock();
        this.sound.select();
        this.vsCpu = true;
        this.phase = 'select';
        this.phaseT = 0;
        this.sel = { p1: 0, p2: 1, p1Locked: false, p2Locked: true };
      }
      return;
    }

    if (this.phase === 'select') {
      this.updateSelect();
      return;
    }

    if (this.phase === 'intro') {
      if (this.phaseT === 60) {
        this.setBanner('FIGHT!', '', '#ffd23e', 40);
        this.sound.bell();
      }
      if (this.phaseT >= 100) {
        this.phase = 'fight';
        this.phaseT = 0;
      }
      return;
    }

    if (this.phase === 'fight') {
      // Super-art freeze: the whole fight holds its breath.
      if (this.freezeT > 0) {
        this.freezeT--;
        if (this.zoomT > 0) this.zoomT--;
        return;
      }
      if (this.zoomT > 0) this.zoomT--;
      // Hitstop: the whole fight freezes for a few frames on a blow.
      if (this.hitstop > 0) { this.hitstop--; return; }
      // KO slow-motion: run the fight at a third of the speed.
      if (this.slowmo > 0) {
        this.slowmo--;
        this._slowAcc++;
        if (this._slowAcc % 3 !== 0) return;
      }
      const ctl1 = this.input.player('p1', P1_KEYS, this.time);
      const ctl2 = this.vsCpu ? this.cpuControl() : this.input.player('p2', P2_KEYS, this.time);
      this.p1.ghostHp = Math.max(this.p1.hp, this.p1.ghostHp - 0.5);
      this.p2.ghostHp = Math.max(this.p2.hp, this.p2.ghostHp - 0.5);
      const dead = this.endTimer >= 0;
      this.p1.update(dead ? this.emptyCtl() : ctl1, this.p2, this.fx);
      this.p2.update(dead ? this.emptyCtl() : ctl2, this.p1, this.fx);
      this.p1.separateFrom(this.p2);
      resolveHits(this.p1, this.p2, this.fx);
      // BUILD 4: scheduled flame pillars erupt on their frames.
      for (const p of this.pendingPillars) {
        if (p.at <= this.time) this.spawnPillar(p.owner, p.x, { hits: 3, dmg: 7 });
      }
      this.pendingPillars = this.pendingPillars.filter((p) => p.at > this.time);
      // BUILD 4: Yaksha Rise drags a tail of violet flame as it climbs.
      // BUILD 6: Demon Flame Rise drags a tail of ORANGE flame the
      // same way — the whole column of the rise burns.
      for (const f of [this.p1, this.p2]) {
        const riseKind = f.attack && (f.attack.kind === 'clawrise' || f.attack.kind === 'flamedp') && !f.onGround
          ? f.attack.kind : null;
        if (riseKind) {
          const cols = riseKind === 'flamedp' ? ['#ff7a1a', '#ffc46b', '#ff3d00'] : ['#9b30ff', '#d9a5ff', '#e08cff'];
          for (let i = 0; i < 2; i++) {
            this.particles.push({
              kind: 'spark',
              x: f.x - f.facing * 8 + (Math.random() - 0.5) * 34,
              y: f.y - 118 + (Math.random() - 0.5) * 76,
              color: cols[Math.floor(Math.random() * 3)],
              vx: -f.facing * (1 + Math.random() * 2), vy: 2.4 + Math.random() * 1.6,
              life: 13 + Math.random() * 8, maxLife: 21, size: 2.6,
            });
          }
        }
      }
      this.updateProjectiles();
      // Afterimage snapshots for the dash arts.
      if (this.time % 2 === 0) {
        for (const f of [this.p1, this.p2]) {
          if (f.trailOn() && this.ghosts.length < 44) {
            const snap = Object.assign(Object.create(Object.getPrototypeOf(f)), f);
            snap.attack = f.attack ? { ...f.attack } : null;
            snap.meter = 0;
            snap.flash = 0;
            snap.invulnT = 0;
            snap.life = 13;
            this.ghosts.push(snap);
          }
        }
      }
      if (this.clashLoop) {
        if (this.p1.state === 'idle' && !this.p1.ko) this.p1.startAttack('lp');
        if (this.p2.state === 'idle' && !this.p2.ko) this.p2.startAttack('hk');
      }
      if (this.shotCycle === 'fight') {
        // Screenshot staging: keep the signature moves cycling forever.
        if (this.p2.x - this.p1.x < 280) { this.p1.x = 470; this.p2.x = 830; }
        if (this.p1.state === 'idle' && !this.p1.ko && this.projectiles.length === 0) this.p1.startAttack('fireball');
        if (this.p2.state === 'idle' && !this.p2.ko) this.p2.startAttack(this.p2.def.slots.qcbK || 'flykick');
      }

      if (this.endTimer >= 0) {
        this.endTimer--;
        if (this.endTimer < 0) {
          const w = this.p1.ko && this.p2.ko ? null : (this.p1.ko ? this.p2 : this.p1);
          this.endRound(w);
        }
        return;
      }
      if (this.p1.ko || this.p2.ko) {
        // Round-ending hit: freeze on the winner, then slow motion.
        if (!this.koFreezeDone) {
          this.koFreezeDone = true;
          this.freezeT = 12;
          this.zoomT = 22;
          this.zoomF = this.p1.ko ? this.p2 : this.p1;
        }
        this.endTimer = 52;
        this.slowmo = 46;
        this.hitstop = Math.max(this.hitstop, 8);
        this.setBanner('K.O.!', '', '#ff3b30', 58, 1.6);
        return;
      }

      this.timerAcc++;
      if (this.timerAcc >= 60) {
        this.timerAcc = 0;
        this.timer--;
      }
      if (this.timer <= 0) {
        const w = this.p1.hp === this.p2.hp ? null
          : (this.p1.hp > this.p2.hp ? this.p1 : this.p2);
        this.endRound(w);
      }
      return;
    }

    if (this.phase === 'roundEnd') {
      this.p1.update(this.emptyCtl(), this.p2, this.fx);
      this.p2.update(this.emptyCtl(), this.p1, this.fx);
      this.p1.separateFrom(this.p2);
      this.updateProjectiles();
      if (this.phaseT > 150) {
        this.round++;
        this.startRound();
      }
      return;
    }

    if (this.phase === 'matchEnd') {
      // BUILD 6: the results menu (see renderMatchEnd). A short input
      // lock keeps the winning player's last attack presses from
      // blowing straight past the screen; after it, Enter confirms
      // the highlighted button (REMATCH by default), Esc goes to the
      // title, and every button is clickable.
      if (this.phaseT > 40) {
        if (this.input.wasPressed(['Escape'])) {
          this.activateMenuItem('title');
        } else {
          const id = this.menuInput(this.endMenuItems());
          if (id) this.activateMenuItem(id);
        }
      } else {
        this.click = null;
      }
    }
  }

  updateProjectiles() {
    // BUILD 4: clashes resolve BEFORE anything touches a body. A wave
    // meeting an opposing wave head-on dies in the clash even if it
    // would reach the foe's body in the same frame — the iaido dash
    // carries Yukishiro right behind his own crescent, and the enemy
    // fireball must not slip past the crescent and hit him first.
    // (Predicted positions: the per-projectile loop below moves and
    // hit-tests one shot at a time, which let the older shot win the
    // race by half a step.)
    const CLASH_KINDS_PRE = ['fireball', 'super', 'swordwave'];
    for (const a of this.projectiles) {
      if (!CLASH_KINDS_PRE.includes(a.kind) || a.life <= 0) continue;
      for (const b of this.projectiles) {
        if (b === a || b.owner === a.owner || !CLASH_KINDS_PRE.includes(b.kind) || b.life <= 0) continue;
        const dx = Math.abs((b.x + b.vx) - (a.x + a.vx));
        const dy = Math.abs((b.y + (b.vy || 0)) - (a.y + (a.vy || 0)));
        if (dx < a.r + b.r && dy < a.r + b.r) {
          if (a.kind === 'super' && b.kind !== 'super') { b.life = 0; this.spawnSparks(b.x, b.y, '#ffffff', 10); }
          else if (b.kind === 'super' && a.kind !== 'super') { a.life = 0; this.spawnSparks(a.x, a.y, '#ffffff', 10); }
          else { a.life = 0; b.life = 0; this.spawnSparks(a.x, a.y, '#ffffff', 14); this.sound.block(); }
        }
      }
    }
    if (this.projectiles.some((p) => p.life <= 0)) this.projectiles = this.projectiles.filter((p) => p.life > 0);
    const alive = [];
    for (const pr of this.projectiles) {
      pr.life--;
      if (pr.kind === 'pillar') {
        // A stationary column of fire: rhythmic multi-hits, the last
        // one launches. Yukishiro's phantom advance slips through it.
        const foe = pr.owner === this.p1 ? this.p2 : this.p1;
        if (this.time % 3 === 0) {
          this.particles.push({
            kind: 'spark', x: pr.x + (Math.random() - 0.5) * 96, y: GROUND_Y - Math.random() * 330,
            color: ['#ff7a1a', '#ffc46b', '#ff3d00'][Math.floor(Math.random() * 3)],
            vx: (Math.random() - 0.5) * 1.5, vy: -2 - Math.random() * 2,
            life: 12 + Math.random() * 8, maxLife: 20, size: 2,
          });
        }
        const body = foe.bodyBox();
        const overlap = pr.x - pr.boxW / 2 < body.x + body.w && pr.x + pr.boxW / 2 > body.x &&
          GROUND_Y - pr.boxH < body.y + body.h && GROUND_Y > body.y;
        if (overlap && pr.hitCount < pr.hits && this.time - pr.lastHitAt >= 8 &&
            !(foe.phasing && foe.phasing())) {
          const att = { ...pr.att };
          if (pr.hitCount === pr.hits - 1) { att.hard = true; att.launch = -7; }
          const res = foe.receiveHit(att, pr.owner, this.fx);
          if (res !== 'whiff') {
            pr.hitCount++;
            pr.lastHitAt = this.time;
            this.spawnBurst(foe.x, foe.y - 120, 'flame', true);
            this.sound.flameHit();
            this.shake = Math.max(this.shake, 5);
          }
        }
        if (pr.life > 0) alive.push(pr);
        continue;
      }
      pr.x += pr.vx;
      pr.y += pr.vy || 0; // sword-ki arcs rise (Swallow Return)
      pr.spin += 0.35;
      // BUILD 5: the dark harrow sheds licking flame as it runs.
      if (pr.kind === 'flamewave') {
        this.particles.push({
          kind: 'spark', x: pr.x + (Math.random() - 0.5) * 34, y: GROUND_Y - 6 - Math.random() * 20,
          color: ['#ff7a1a', '#ffc46b', '#ff3d00'][Math.floor(Math.random() * 3)],
          vx: -pr.vx * 0.1 + (Math.random() - 0.5), vy: -1.6 - Math.random() * 1.8,
          life: 10 + Math.random() * 6, maxLife: 16, size: 2.5,
        });
      }
      // Trail sparks.
      if (Math.random() < 0.7) {
        this.particles.push({
          kind: 'dust', x: pr.x - Math.sign(pr.vx) * pr.r * 0.7, y: pr.y + (Math.random() - 0.5) * 14,
          color: pr.owner.def.main, vx: -pr.vx * 0.12, vy: (Math.random() - 0.5) * 0.8,
          life: 12, maxLife: 12, size: pr.kind === 'super' ? 7 : 4.5,
        });
      }
      let dead = pr.life <= 0 || pr.x < 20 || pr.x > VIEW_W - 20 || pr.y < -60;
      // Projectile clash: opposing waves cancel (supers plough through).
      // BUILD 4: sword-ki crescents clash like ordinary waves.
      const CLASH_KINDS = ['fireball', 'super', 'swordwave'];
      if (CLASH_KINDS.includes(pr.kind)) {
        for (const other of this.projectiles) {
          if (other === pr || other.owner === pr.owner || other.life <= 0) continue;
          if (!CLASH_KINDS.includes(other.kind)) continue;
          if (Math.abs(other.x - pr.x) < pr.r + other.r && Math.abs(other.y - pr.y) < pr.r + other.r) {
            if (pr.kind === 'super' && other.kind !== 'super') { other.life = 0; this.spawnSparks(other.x, other.y, '#ffffff', 10); }
            else if (other.kind === 'super' && pr.kind !== 'super') { dead = true; this.spawnSparks(pr.x, pr.y, '#ffffff', 10); }
            else { dead = true; other.life = 0; this.spawnSparks(pr.x, pr.y, '#ffffff', 14); this.sound.block(); }
          }
        }
      }
      if (!dead) {
        const foe = pr.owner === this.p1 ? this.p2 : this.p1;
        // BUILD 4: a strike can swat the shot out of the air. Weapon
        // and elemental strikes (sword cuts and sword-ki, flame fists
        // and feet, violet claws — normals included) destroy ordinary
        // projectiles on contact; the wave artist needs a special.
        // Supers are never swatted.
        if (pr.kind !== 'super' && foe.state === 'attack' && foe.attack) {
          const box = foe.attackBox();
          if (box && pr.x + pr.r > box.x && pr.x - pr.r < box.x + box.w &&
              pr.y + pr.r > box.y && pr.y - pr.r < box.y + box.h) {
            const att = foe.attackData();
            if (att) {
              att.kind = foe.attack.kind;
              if (breaksProjectile(foe, att)) {
                dead = true;
                this.spawnSparks(pr.x, pr.y, '#ffffff', 12);
                this.spawnBurst(pr.x, pr.y, att.weapon, false);
                this.sound[att.weapon === 'sword' ? 'swordHit'
                  : att.weapon === 'flame' ? 'flameHit'
                  : att.weapon === 'claw' ? 'clawHit' : 'block']();
              }
            }
          }
        }
        const body = foe.bodyBox();
        const hit = !dead && !(foe.phasing && foe.phasing(pr.kind)) &&
          !(foe.dashSlip && foe.dashSlip()) &&
          foe.state !== 'down' && foe.state !== 'getup' &&
          pr.x + pr.r > body.x && pr.x - pr.r < body.x + body.w &&
          pr.y + pr.r > body.y && pr.y - pr.r < body.y + body.h;
        if (hit && pr.hitCount < (pr.hits || 1) && this.time - pr.lastHitAt >= 8) {
          const result = foe.receiveHit({ ...pr.att, kind: pr.kind }, pr.owner, this.fx);
          if (result !== 'whiff') {
            pr.hitCount++;
            pr.lastHitAt = this.time;
            this.spawnSparks(pr.x, pr.y, pr.owner.def.light, pr.kind === 'super' ? 22 : 14);
            if (pr.kind === 'groundflame') this.spawnBurst(pr.x, pr.y, 'claw', false);
            if (pr.kind === 'flamewave' || pr.kind === 'splash') this.spawnBurst(pr.x, pr.y, 'flame', false);
            this.shake = Math.max(this.shake, pr.kind === 'super' ? 7 : 4);
            this.sound[pr.kind === 'groundflame' || pr.kind === 'flamewave' || pr.kind === 'splash' ? 'flameHit' : pr.kind === 'super' ? 'burst' : 'punch']();
            if (pr.hitCount >= (pr.hits || 1)) dead = true;
          } else if (foe.invulnT > 0) {
            dead = true; // the uppercut bats the shot away
            this.spawnSparks(pr.x, pr.y, '#ffffff', 10);
          }
        }
      }
      if (!dead) alive.push(pr);
    }
    this.projectiles = alive.filter((p) => p.life > 0);
  }

  emptyCtl() {
    return { left: false, right: false, up: false, down: false, jumpPressed: false,
      lpPressed: false, lkPressed: false, hpPressed: false, hkPressed: false,
      history: [], frame: this.time, special: null };
  }

  // ---- BUILD 6 flow: menus (match-end results + pause exits) ----

  // Pointer feed from main.js, in view coordinates. Hover highlights,
  // a click activates the button under the cursor.
  handlePointer(x, y, isClick) {
    this.pointer = { x, y };
    if (isClick) this.click = { x, y };
  }

  endMenuItems() {
    return [
      { id: 'rematch', label: '再来一局 · REMATCH', hint: 'Enter' },
      { id: 'select', label: '重新选人 · CHARACTER SELECT', hint: '' },
      { id: 'title', label: '回标题 · TITLE', hint: 'Esc' },
    ];
  }

  pauseMenuItems() {
    return [
      { id: 'resume', label: '继续战斗 · RESUME', hint: 'Esc' },
      { id: 'select', label: '重新选人 · SELECT', hint: '' },
      { id: 'title', label: '回标题 · TITLE', hint: '' },
    ];
  }

  activateMenuItem(id) {
    this.sound.select();
    if (id === 'rematch') {
      this.startMatch(this.p1.def.id, this.p2.def.id, this.vsCpu);
    } else if (id === 'resume') {
      this.paused = false;
      this._pauseAt = this.time;
    } else if (id === 'select') {
      // Back to character select, cursors pre-set on the fighters
      // just used; in 1P mode the CPU side stays locked as before.
      this.paused = false;
      this.phase = 'select';
      this.phaseT = 0;
      this.sel = {
        p1: Math.max(0, FIGHTERS.findIndex((f) => f.id === this.p1.def.id)),
        p2: Math.max(0, FIGHTERS.findIndex((f) => f.id === this.p2.def.id)),
        p1Locked: false,
        p2Locked: this.vsCpu,
      };
    } else if (id === 'title') {
      this.paused = false;
      this.phase = 'title';
      this.phaseT = 0;
    }
    this.click = null;
  }

  // One frame of menu input for the given item list. Returns the
  // activated item id, or null. Keyboard: up/down (W/S or arrows)
  // moves the highlight, Enter/Space/J confirms. Mouse: hover moves
  // the highlight, click activates the button under the cursor.
  menuInput(items) {
    if (this.input.wasPressed(['ArrowUp', 'KeyW'])) {
      this.menuSel = (this.menuSel + items.length - 1) % items.length;
      this.sound.move();
    }
    if (this.input.wasPressed(['ArrowDown', 'KeyS'])) {
      this.menuSel = (this.menuSel + 1) % items.length;
      this.sound.move();
    }
    const hit = (pt) => this.menuRects.findIndex((r) =>
      pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h);
    // Hover moves the highlight only when the mouse actually MOVES:
    // a cursor left resting over a button must not hijack the
    // keyboard selection (found by the flow test — Enter confirmed
    // the button under a long-parked cursor instead of REMATCH).
    if (this.pointer && (!this._hoverSeen
      || this._hoverSeen.x !== this.pointer.x || this._hoverSeen.y !== this.pointer.y)) {
      this._hoverSeen = { x: this.pointer.x, y: this.pointer.y };
      const i = hit(this.pointer);
      if (i >= 0) this.menuSel = i;
    }
    if (this.click) {
      const c = this.click;
      this.click = null;
      const i = hit(c);
      if (i >= 0) {
        this.menuSel = i;
        return items[i].id;
      }
    }
    if (this.input.wasPressed(['Enter', 'Space', 'NumpadEnter', 'KeyJ'])) {
      return items[this.menuSel].id;
    }
    return null;
  }

  updateSelect() {
    const s = this.sel;
    if (!s.p1Locked) {
      if (this.input.wasPressed(['KeyA'])) { s.p1 = (s.p1 + FIGHTERS.length - 1) % FIGHTERS.length; this.sound.move(); }
      if (this.input.wasPressed(['KeyD'])) { s.p1 = (s.p1 + 1) % FIGHTERS.length; this.sound.move(); }
      if (this.input.wasPressed(['KeyJ', 'KeyF'])) { s.p1Locked = true; this.sound.select(); }
    }
    if (!this.vsCpu && !s.p2Locked) {
      if (this.input.wasPressed(['ArrowLeft'])) { s.p2 = (s.p2 + FIGHTERS.length - 1) % FIGHTERS.length; this.sound.move(); }
      if (this.input.wasPressed(['ArrowRight'])) { s.p2 = (s.p2 + 1) % FIGHTERS.length; this.sound.move(); }
      if (this.input.wasPressed(['Numpad1', 'Comma'])) { s.p2Locked = true; this.sound.select(); }
    }
    if (this.input.wasPressed(['Enter'])) {
      s.p1Locked = true;
      s.p2Locked = true;
      this.sound.select();
    }
    if (this.input.wasPressed(['Escape'])) {
      this.phase = 'title';
      this.phaseT = 0;
      return;
    }
    if (s.p1Locked && s.p2Locked) {
      this.startMatch(FIGHTERS[s.p1].id, FIGHTERS[s.p2].id, this.vsCpu);
    }
  }

  // Single-player brain: walk in, strike in range, use each fighter's
  // own arts through the move slots (chains included), anti-air
  // jump-ins, guard lows and highs, spend the super.
  cpuControl() {
    const ctl = this.emptyCtl();
    const me = this.p2;
    const foe = this.p1;
    if (me.busy || me.ko) return ctl;
    const b = this.cpuBrain;
    // Rekka follow-through: keep pressing punch to chase the chain.
    if (me.attack && CHAINS[me.attack.kind] && b.chain > 0) {
      ctl.lpPressed = true;
      b.chain--;
      return ctl;
    }
    const dist = Math.abs(foe.x - me.x);
    const dirToFoe = foe.x > me.x ? 1 : -1;
    const slots = me.def.slots;
    // BUILD 9: stay on the throw plan while the foe keeps turtling —
    // re-rolling mid-approach kept abandoning the walk-in.
    if (b.plan === 'throw' && foe.isBlocking && dist < 340) {
      b.until = this.time + 20;
    } else if (this.time > b.until) {
      const r = Math.random();
      // BUILD 9: a foe who holds guard all day gets THROWN. The
      // throw is unblockable — it is the answer to the turtle.
      if (foe.isBlocking && dist <= 300 && r < 0.75) b.plan = 'throw';
      else if (dist > 420) b.plan = r < 0.55 ? 'qcfP' : r < 0.8 ? 'approach' : 'qcbK';
      else if (dist > 170) b.plan = r < 0.45 ? 'approach' : r < 0.65 ? 'jump-in' : r < 0.85 ? 'qcfP' : 'qcbK';
      else if (r < 0.42) b.plan = 'attack';
      else if (r < 0.54) b.plan = 'block';
      else if (r < 0.64) b.plan = 'sweep';
      else if (r < 0.74) b.plan = 'retreat';
      else if (r < 0.86 && slots.qcfK) b.plan = 'qcfK';
      else b.plan = 'jump-in';
      if (foe.state === 'jump' && dist < 240 && Math.random() < 0.55 && slots.dpP) b.plan = 'dpP';
      if (me.meter >= 100 && dist > 200) b.plan = 'superKind';
      b.until = this.time + 25 + Math.random() * 40;
    }
    const toward = dirToFoe === 1 ? 'right' : 'left';
    const away = dirToFoe === 1 ? 'left' : 'right';
    const useSlot = (slot) => {
      if (!slots[slot]) { ctl[toward] = true; return; }
      ctl.special = slot;
      const kind = slots[slot];
      if (CHAINS[kind]) b.chain = 2;
    };
    if (b.plan === 'approach') {
      ctl[toward] = true;
    } else if (b.plan === 'retreat' || b.plan === 'block') {
      ctl[away] = true;
      if (b.plan === 'block' && foe.crouching) ctl.down = true;
    } else if (b.plan === 'jump-in') {
      ctl[toward] = true;
      if (me.onGround) ctl.jumpPressed = true;
      if (!me.onGround && dist < 170) ctl.hkPressed = true;
    } else if (b.plan === 'attack') {
      if (dist > 120) ctl[toward] = true;
      else {
        const r = Math.random();
        if (r < 0.35) ctl.lpPressed = true;
        else if (r < 0.6) ctl.hpPressed = true;
        else if (r < 0.8) ctl.lkPressed = true;
        else ctl.hkPressed = true;
      }
    } else if (b.plan === 'sweep') {
      if (dist > 130) ctl[toward] = true;
      else { ctl.down = true; ctl.hkPressed = true; }
    } else if (b.plan === 'throw') {
      // BUILD 9: walk in and throw the turtle — guarding forever
      // stopped being safe the day the throw landed.
      if (dist > 132) ctl[toward] = true;
      else { ctl.lpPressed = true; ctl.lkPressed = true; }
    } else {
      useSlot(b.plan); // qcfP / dpP / qcbK / qcfK / superKind
    }
    return ctl;
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    if (this.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }
    // Super-art camera push-in, centred on the activator.
    const env = this.zoomEnv();
    if (env > 0 && this.zoomF && this.phase !== 'title' && this.phase !== 'select') {
      const z = 1 + 0.26 * env;
      const cx = this.zoomF.x;
      const cy = this.zoomF.y - 110;
      ctx.translate(cx, cy);
      ctx.scale(z, z);
      ctx.translate(-cx, -cy);
    }
    this.renderer.drawArena(this.time);
    if (this.phase === 'title') {
      this.renderTitle();
    } else if (this.phase === 'select') {
      this.renderSelect();
    } else {
      // Under a super art the stage darkens and the activator glows.
      if (env > 0) {
        ctx.fillStyle = `rgba(4,4,18,${0.52 * env})`;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        if (this.zoomF) {
          const g = ctx.createRadialGradient(this.zoomF.x, this.zoomF.y - 100, 20, this.zoomF.x, this.zoomF.y - 100, 215);
          g.addColorStop(0, this.zoomF.def.accent + 'aa');
          g.addColorStop(1, this.zoomF.def.accent + '00');
          ctx.fillStyle = g;
          ctx.fillRect(this.zoomF.x - 225, this.zoomF.y - 325, 450, 450);
        }
      }
      if (this.p1) this.renderer.drawShadow(this.p1);
      if (this.p2) this.renderer.drawShadow(this.p2);
      for (const g of this.ghosts) {
        ctx.save();
        ctx.globalAlpha = 0.30 * (g.life / 13);
        this.renderer.drawFighter(g);
        ctx.globalAlpha = 0.16 * (g.life / 13);
        ctx.fillStyle = g.def.main;
        const b = g.bodyBox();
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.restore();
      }
      if (this.p1) this.renderer.drawFighter(this.p1);
      if (this.p2) this.renderer.drawFighter(this.p2);
      this.renderer.drawProjectiles(this);
      this.renderer.drawParticles(this.particles);
      this.renderer.drawFloatTexts(this.floatTexts);
      if (this.p1 && this.p2) this.renderer.drawHud(this);
      if (this.flashT > 0) {
        ctx.fillStyle = this.flashColor;
        ctx.globalAlpha = Math.min(0.35, this.flashT / 18);
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        ctx.globalAlpha = 1;
      }
      if (this.banner && this.time < this.banner.until && this.phase !== 'matchEnd') {
        this.renderer.centerBanner(this.banner.main, this.banner.sub, this.banner.color, this.banner.scale || 1);
      }
      if (this.phase === 'matchEnd') this.renderMatchEnd();
      if (this.paused) this.renderPause();
    }
    ctx.restore();
  }

  // One fighter's full move list panel (select screen + pause overlay).
  drawMovePanel(x, y, w, def, tag, tagColor, keysLine) {
    const ctx = this.ctx;
    const h = 208;
    ctx.fillStyle = 'rgba(8,10,26,0.9)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = tagColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = tagColor;
    ctx.font = '900 14px Arial, sans-serif';
    ctx.fillText(tag, x + 14, y + 23);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 22px "Arial Black", "Noto Sans CJK SC", Arial, sans-serif';
    ctx.fillText(`${def.kanji} ${def.name}`, x + 66, y + 25);
    ctx.fillStyle = def.accent;
    ctx.font = '700 12px Arial, sans-serif';
    ctx.fillText(def.title.toUpperCase(), x + 240, y + 23);
    ctx.fillStyle = '#aebedd';
    ctx.font = '12.5px Arial, sans-serif';
    ctx.fillText(def.bio, x + 14, y + 43);
    ctx.fillStyle = '#7e90b8';
    ctx.font = '11.5px Arial, sans-serif';
    ctx.fillText(keysLine, x + 14, y + 59);
    const rows = [
      ...def.movesList,
      { motion: 'LP+LK · close', name: 'THROW', note: 'unblockable slam' },
      NORMAL_NOTES[0], NORMAL_NOTES[1],
    ];
    rows.forEach((r, i) => {
      const ry = y + 80 + i * 18.5;
      ctx.fillStyle = def.light;
      ctx.font = '700 12.5px Arial, sans-serif';
      ctx.fillText(r.motion, x + 14, ry);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 12.5px Arial, sans-serif';
      ctx.fillText(r.name, x + 178, ry);
      ctx.fillStyle = '#93a5c9';
      ctx.font = '11px Arial, sans-serif';
      ctx.fillText(r.note, x + 344, ry);
    });
  }

  // One menu button (match-end results + pause menu). The selected
  // button is filled pink with a gold frame and a caret; the key hint
  // sits at its right edge.
  drawButton(r, label, hint, selected) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, 10);
    ctx.fillStyle = selected ? 'rgba(255,46,136,0.94)' : 'rgba(10,13,32,0.94)';
    ctx.fill();
    ctx.lineWidth = selected ? 3 : 2;
    ctx.strokeStyle = selected ? '#ffd23e' : 'rgba(140,160,200,0.55)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 21px "Arial Black", "Noto Sans CJK SC", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 8);
    if (selected) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffd23e';
      ctx.font = '900 20px Arial, sans-serif';
      ctx.fillText('▶', r.x + 16, r.y + r.h / 2 + 7);
    }
    if (hint) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = '600 12px Arial, sans-serif';
      ctx.fillText(hint, r.x + r.w - 14, r.y + r.h / 2 + 4);
    }
    ctx.textAlign = 'center';
  }

  // BUILD 6: the match-end results screen. Winner, final score and
  // match time big and unmissable, then the three exits as real
  // buttons — no page reload is ever needed after a match.
  renderMatchEnd() {
    const ctx = this.ctx;
    const w = this.winner;
    ctx.fillStyle = 'rgba(2,3,10,0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.save();
    ctx.shadowColor = '#ffd23e';
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#ffd23e';
    ctx.font = '900 64px "Arial Black", "Noto Sans CJK SC", Arial, sans-serif';
    ctx.fillText(`${w.def.kanji} ${w.name} WINS!`, VIEW_W / 2, 148);
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 21px Arial, sans-serif';
    ctx.fillText(w.def.taunt, VIEW_W / 2, 184);
    // Final score, winner's rounds first, both names flanking it.
    ctx.font = '900 58px "Arial Black", Arial, sans-serif';
    ctx.fillStyle = w === this.p1 ? '#ffd23e' : '#ffffff';
    ctx.fillText(`${this.p1.name}  ${this.p1.roundsWon}`, VIEW_W / 2 - 218, 262);
    ctx.fillStyle = '#ff2e88';
    ctx.fillText('—', VIEW_W / 2, 262);
    ctx.fillStyle = w === this.p2 ? '#ffd23e' : '#ffffff';
    ctx.fillText(`${this.p2.roundsWon}  ${this.p2.name}`, VIEW_W / 2 + 218, 262);
    const mm = String(Math.floor(this.matchSeconds / 60));
    const ss = String(this.matchSeconds % 60).padStart(2, '0');
    ctx.fillStyle = '#a5ecff';
    ctx.font = '700 24px Arial, sans-serif';
    ctx.fillText(`TIME ${mm}:${ss} · BEST OF 3 ROUNDS`, VIEW_W / 2, 300);
    // The three exits.
    const items = this.endMenuItems();
    const bw = 460;
    const bh = 56;
    const gap = 14;
    const y0 = 336;
    this.menuRects = items.map((it, i) => ({ id: it.id, x: VIEW_W / 2 - bw / 2, y: y0 + i * (bh + gap), w: bw, h: bh }));
    items.forEach((it, i) => this.drawButton(this.menuRects[i], it.label, it.hint, i === this.menuSel));
    ctx.fillStyle = 'rgba(255,255,255,0.66)';
    ctx.font = '15px Arial, sans-serif';
    ctx.fillText('↑↓ / W S 选择 · Enter 确认 · 鼠标点击也可以 · Enter = 再来一局 · Esc = 回标题', VIEW_W / 2, y0 + 3 * (bh + gap) + 26);
  }

  renderPause() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(3,5,14,0.84)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 42px "Arial Black", sans-serif';
    ctx.fillText('PAUSED', VIEW_W / 2, 84);
    ctx.font = '600 15px Arial, sans-serif';
    ctx.fillStyle = '#9fb4d8';
    ctx.fillText('P / Esc — resume · M — sound on/off', VIEW_W / 2, 112);
    this.drawMovePanel(30, 140, 595, this.p1.def, 'P1', '#ff5d7a',
      'A/D move · W jump · S crouch · J light punch · K light kick · U heavy punch · I heavy kick');
    this.drawMovePanel(655, 140, 595, this.p2.def, this.vsCpu ? 'CPU' : 'P2', '#39c2ff',
      this.vsCpu ? 'controlled by the CPU brain'
        : '←/→ move · ↑ jump · ↓ crouch · , light punch · . light kick · / heavy punch · RShift heavy kick');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7e90b8';
    ctx.font = '13px Arial, sans-serif';
    ctx.fillText('Hold away to walk back and guard · down+away guards low · jump-ins must be guarded standing · LP+LK throws', VIEW_W / 2, 386);
    // BUILD 6: pause exits — resume / character select / title as a
    // button row under the move lists (keyboard or mouse).
    const items = this.pauseMenuItems();
    const bw = 300;
    const bh = 52;
    const gap = 20;
    const total = bw * items.length + gap * (items.length - 1);
    const x0 = VIEW_W / 2 - total / 2;
    const y0 = 428;
    this.menuRects = items.map((it, i) => ({ id: it.id, x: x0 + i * (bw + gap), y: y0, w: bw, h: bh }));
    items.forEach((it, i) => this.drawButton(this.menuRects[i], it.label, it.hint, i === this.menuSel));
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '14px Arial, sans-serif';
    ctx.fillText('↑↓ 选择 · Enter 确认 · 鼠标点击也可以', VIEW_W / 2, y0 + bh + 34);
  }

  renderTitle() {
    const ctx = this.ctx;
    const pulse = 0.75 + 0.25 * Math.sin(this.time / 18);
    ctx.textAlign = 'center';
    ctx.save();
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 34;
    ctx.font = 'bold 104px "Arial Black", sans-serif';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText('NEON CLASH DX', 640, 240);
    const grad = ctx.createLinearGradient(0, 150, 0, 250);
    grad.addColorStop(0, '#ffd23e');
    grad.addColorStop(0.5, '#ff4d2e');
    grad.addColorStop(1, '#ff2e88');
    ctx.fillStyle = grad;
    ctx.fillText('NEON CLASH DX', 640, 240);
    ctx.restore();
    ctx.font = 'bold 28px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('COMMAND MOTIONS · PROJECTILES · SUPERS', 640, 296);
    ctx.font = '19px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('苍介 SOSUKE · 炎真 ENSHIN · 玄夜 GENYA · 雪代 YUKISHIRO — four original fighters. Best of three rounds.', 640, 332);
    ctx.globalAlpha = pulse;
    ctx.font = 'bold 28px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffd23e';
    ctx.fillText('PRESS ENTER — 2 PLAYERS', 640, 420);
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillStyle = '#a5ecff';
    ctx.fillText('PRESS C — 1 PLAYER vs CPU', 640, 458);
    ctx.globalAlpha = 1;
    ctx.font = '16px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.fillText('P1: A/D move · W jump · S crouch · J light punch · K light kick · U/I heavy', 640, 522);
    ctx.fillText('P2: Arrows move · , light punch · . light kick · / heavy punch · RShift heavy kick', 640, 548);
    ctx.fillText('Guard: hold away to walk back and guard (down+away guards low) · Throw: light punch + light kick up close', 640, 574);
    ctx.fillText('↓→+P · →↓→+P · ↓←+K/P — the same motions, a different art for every fighter · full meter ↓→ + heavy punch: SUPER', 640, 600);
    ctx.fillText('Full move lists on the select screen · P pauses in battle with both lists · M — music & sound', 640, 626);
    ctx.font = '13px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillText(BUILD, 640, 656);
  }

  renderSelect() {
    const ctx = this.ctx;
    const s = this.sel;
    ctx.fillStyle = 'rgba(8,4,20,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 20;
    ctx.fillText('CHOOSE YOUR FIGHTER', 640, 74);
    ctx.shadowBlur = 0;
    ctx.font = '15px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(this.vsCpu
      ? 'P1: A/D pick · J lock in — the CPU chooses its own fighter'
      : 'P1: A/D pick · J lock in      P2: ←/→ pick · , lock in      Enter: quick start      Esc: back', 640, 102);
    const cardW = 250;
    const gap = 26;
    const total = cardW * 4 + gap * 3;
    const x0 = (VIEW_W - total) / 2;
    FIGHTERS.forEach((f, i) => {
      const x = x0 + i * (cardW + gap);
      const y = 118;
      const cardH = 330;
      const p1Here = s.p1 === i;
      const p2Here = s.p2 === i;
      ctx.save();
      if (p1Here || p2Here) {
        ctx.shadowColor = p1Here ? '#ff4d2e' : '#19c8ff';
        ctx.shadowBlur = 26;
      }
      ctx.fillStyle = 'rgba(20,12,36,0.9)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 16);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = p1Here || p2Here ? 5 : 2;
      ctx.strokeStyle = p1Here ? '#ff4d2e' : p2Here ? '#19c8ff' : 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 16);
      ctx.stroke();
      const pg = ctx.createLinearGradient(x, y, x, y + 200);
      pg.addColorStop(0, f.light);
      pg.addColorStop(0.55, f.main);
      pg.addColorStop(1, f.dark);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.roundRect(x + 12, y + 12, cardW - 24, 172, 10);
      ctx.fill();
      const mini = new Fighter(f, x + cardW / 2, 1);
      mini.y = y + 180;
      mini.state = 'idle';
      this.renderer.drawFighter(mini, f.bulk > 1 ? 0.48 : 0.64);
      ctx.textAlign = 'center';
      ctx.font = 'bold 27px "Arial Black", "Noto Sans CJK SC", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${f.kanji} ${f.name}`, x + cardW / 2, y + 222);
      ctx.font = 'italic 15px Arial, sans-serif';
      ctx.fillStyle = f.accent;
      ctx.fillText(f.title, x + cardW / 2, y + 246);
      // Stat bars: HP / SPD / POW.
      const stats = [
        ['HP', f.maxHp / 120], ['SPD', f.speed / 5.5], ['POW', f.dmgMul / 1.3],
      ];
      stats.forEach(([label, v], j) => {
        const bx = x + 26;
        const by = y + 256 + j * 19;
        ctx.font = 'bold 12px Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(label, bx, by + 10);
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.fillRect(bx + 36, by, 150, 10);
        ctx.fillStyle = f.main;
        ctx.fillRect(bx + 36, by, 150 * Math.min(1, v), 10);
        ctx.textAlign = 'center';
      });
      if (p1Here) {
        ctx.font = 'bold 20px "Arial Black", sans-serif';
        ctx.fillStyle = '#ff4d2e';
        ctx.fillText(s.p1Locked ? 'P1 ✓ LOCKED' : '◀ P1 ▶', x + cardW / 2, y + cardH - 8);
      }
      if (p2Here && !this.vsCpu) {
        ctx.font = 'bold 20px "Arial Black", sans-serif';
        ctx.fillStyle = '#19c8ff';
        ctx.fillText(s.p2Locked ? 'P2 ✓ LOCKED' : '◀ P2 ▶', x + cardW / 2, y + (p1Here ? cardH + 16 : cardH - 8));
      }
      if (p2Here && this.vsCpu) {
        ctx.font = 'bold 20px "Arial Black", sans-serif';
        ctx.fillStyle = '#19c8ff';
        ctx.fillText('CPU', x + cardW / 2, y + (p1Here ? cardH + 16 : cardH - 8));
      }
    });
    // Full move lists for the fighters under each cursor.
    const f1 = FIGHTERS[s.p1];
    const f2 = FIGHTERS[s.p2];
    this.drawMovePanel(30, 470, 595, f1, 'P1', '#ff5d7a',
      'A/D move · W jump · S crouch · J light punch · K light kick · U heavy punch · I heavy kick');
    this.drawMovePanel(655, 470, 595, f2, this.vsCpu ? 'CPU' : 'P2', '#39c2ff',
      this.vsCpu ? 'controlled by the CPU brain'
        : '←/→ move · ↑ jump · ↓ crouch · , light punch · . light kick · / heavy punch · RShift heavy kick');
  }
}
