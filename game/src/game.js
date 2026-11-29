// Neon Clash DX — game flow: title, character select, rounds, KO,
// rematch. Owns the two fighters, the projectiles, the timer, hitstop,
// particles, announcements and the CPU opponent used in 1P mode.

import { ATTACKS, BUILD, FIGHTERS, PROJECTILE, ROUND_TIME, ROUNDS_TO_WIN, fighterById } from './config.js';
import { Fighter, resolveHits } from './fighter.js';
import { Renderer } from './render.js';
import { VIEW_H, VIEW_W } from './config.js';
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
    this.shake = 0;
    this.hitstop = 0; // frames the fight freezes on a landed blow
    this.slowmo = 0; // frames of KO slow-motion
    this.flashT = 0;
    this.flashColor = '#ffffff';
    this.endTimer = -1; // frames between a KO and the round banner
    this.banner = null; // { main, sub, color, until, scale }
    this.sel = { p1: 0, p2: 1, p1Locked: false, p2Locked: false };
    this.winner = null;
    this.roundWinner = null;
    this.cpuBrain = { nextThink: 0, plan: 'approach', until: 0, specialAt: 0 };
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
      spawnProjectile: (owner, kind) => this.spawnProjectile(owner, kind),
    };
  }

  spawnProjectile(owner, kind) {
    const isSuper = kind === 'super';
    this.projectiles.push({
      kind,
      owner,
      x: owner.x + owner.facing * 62,
      y: owner.y - 132,
      vx: owner.facing * owner.def.projSpeed * (isSuper ? 0.92 : 1),
      r: isSuper ? PROJECTILE.superR : PROJECTILE.r,
      life: PROJECTILE.life,
      spin: Math.random() * 6,
    });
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

  startMatch(p1Id, p2Id, vsCpu) {
    this.vsCpu = !!vsCpu;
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
    this.hitstop = 0;
    this.slowmo = 0;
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

    if (this.phase === 'title') {
      this._titleT++;
      if (this.input.wasPressed(['Enter', 'Space', 'NumpadEnter'])) {
        this.sound.unlock();
        this.sound.select();
        this.phase = 'select';
        this.phaseT = 0;
        this.sel = { p1: 0, p2: 1, p1Locked: false, p2Locked: false };
      }
      if (this.input.wasPressed(['KeyC'])) {
        this.sound.unlock();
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
      // Hitstop: the whole fight holds its breath for a few frames.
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
      this.updateProjectiles();
      if (this.clashLoop) {
        if (this.p1.state === 'idle' && !this.p1.ko) this.p1.startAttack('lp');
        if (this.p2.state === 'idle' && !this.p2.ko) this.p2.startAttack('hk');
      }
      if (this.shotCycle === 'fight') {
        // Screenshot staging: keep the signature moves cycling forever.
        if (this.p2.x - this.p1.x < 280) { this.p1.x = 470; this.p2.x = 830; }
        if (this.p1.state === 'idle' && !this.p1.ko && this.projectiles.length === 0) this.p1.startAttack('fireball');
        if (this.p2.state === 'idle' && !this.p2.ko) this.p2.startAttack('spin');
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
        // Let the fall play out in slow motion before the banner.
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
      if (this.input.wasPressed(['Enter', 'Space'])) {
        this.sound.select();
        this.startMatch(this.p1.def.id, this.p2.def.id, this.vsCpu);
      }
      if (this.input.wasPressed(['Escape'])) {
        this.sound.select();
        this.phase = 'title';
        this.phaseT = 0;
      }
    }
  }

  updateProjectiles() {
    const alive = [];
    for (const pr of this.projectiles) {
      pr.x += pr.vx;
      pr.life--;
      pr.spin += 0.35;
      // Trail sparks.
      if (Math.random() < 0.7) {
        this.particles.push({
          kind: 'dust', x: pr.x - Math.sign(pr.vx) * pr.r * 0.7, y: pr.y + (Math.random() - 0.5) * 14,
          color: pr.owner.def.main, vx: -pr.vx * 0.12, vy: (Math.random() - 0.5) * 0.8,
          life: 12, maxLife: 12, size: pr.kind === 'super' ? 7 : 4.5,
        });
      }
      let dead = pr.life <= 0 || pr.x < 20 || pr.x > VIEW_W - 20;
      // Projectile clash: opposing shots cancel (supers plough through).
      for (const other of this.projectiles) {
        if (other === pr || other.owner === pr.owner || other.life <= 0) continue;
        if (Math.abs(other.x - pr.x) < pr.r + other.r && Math.abs(other.y - pr.y) < pr.r + other.r) {
          if (pr.kind === 'super' && other.kind !== 'super') { other.life = 0; this.spawnSparks(other.x, other.y, '#ffffff', 10); }
          else if (other.kind === 'super' && pr.kind !== 'super') { dead = true; this.spawnSparks(pr.x, pr.y, '#ffffff', 10); }
          else { dead = true; other.life = 0; this.spawnSparks(pr.x, pr.y, '#ffffff', 14); this.sound.block(); }
        }
      }
      if (!dead) {
        const foe = pr.owner === this.p1 ? this.p2 : this.p1;
        const body = foe.bodyBox();
        const hit = foe.state !== 'down' && foe.state !== 'getup' &&
          pr.x + pr.r > body.x && pr.x - pr.r < body.x + body.w &&
          pr.y + pr.r > body.y && pr.y - pr.r < body.y + body.h;
        if (hit) {
          const base = pr.kind === 'super' ? ATTACKS.super : ATTACKS.fireball;
          const att = { ...base, kind: pr.kind === 'super' ? 'super' : 'fireball' };
          if (pr.kind !== 'super') att.dmg = pr.owner.def.projDmg;
          const result = foe.receiveHit(att, pr.owner, this.fx);
          if (result !== 'whiff') {
            dead = true;
            this.spawnSparks(pr.x, pr.y, pr.owner.def.light, pr.kind === 'super' ? 26 : 14);
            this.fx.shake(pr.kind === 'super' ? 9 : 4);
            this.sound[pr.kind === 'super' ? 'kick' : 'punch']();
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

  // Single-player brain: walk in, strike in range, throw fireballs from
  // afar, anti-air jump-ins, guard lows and highs, spend the super.
  cpuControl() {
    const ctl = this.emptyCtl();
    const me = this.p2;
    const foe = this.p1;
    if (me.busy || me.ko) return ctl;
    const dist = Math.abs(foe.x - me.x);
    const dirToFoe = foe.x > me.x ? 1 : -1;
    const b = this.cpuBrain;
    if (this.time > b.until) {
      const r = Math.random();
      if (dist > 420) b.plan = r < 0.6 ? 'fireball' : 'approach';
      else if (dist > 150) b.plan = r < 0.55 ? 'approach' : r < 0.75 ? 'jump-in' : 'fireball';
      else if (r < 0.5) b.plan = 'attack';
      else if (r < 0.62) b.plan = 'block';
      else if (r < 0.74) b.plan = 'sweep';
      else if (r < 0.84) b.plan = 'retreat';
      else b.plan = 'jump-in';
      if (foe.state === 'jump' && dist < 240 && Math.random() < 0.5) b.plan = 'dragon';
      if (me.meter >= 100 && dist > 200) b.plan = 'super';
      b.until = this.time + 25 + Math.random() * 40;
    }
    const toward = dirToFoe === 1 ? 'right' : 'left';
    const away = dirToFoe === 1 ? 'left' : 'right';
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
    } else if (b.plan === 'fireball') {
      ctl.special = 'fireball';
    } else if (b.plan === 'dragon') {
      ctl.special = 'dragon';
    } else if (b.plan === 'super') {
      ctl.special = 'super';
    }
    return ctl;
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    if (this.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }
    this.renderer.drawArena(this.time);
    if (this.phase === 'title') {
      this.renderTitle();
    } else if (this.phase === 'select') {
      this.renderSelect();
    } else {
      if (this.p1) this.renderer.drawShadow(this.p1);
      if (this.p2) this.renderer.drawShadow(this.p2);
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
      if (this.banner && this.time < this.banner.until) {
        this.renderer.centerBanner(this.banner.main, this.banner.sub, this.banner.color, this.banner.scale || 1);
      }
      if (this.phase === 'matchEnd') {
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        this.renderer.centerBanner(`${this.winner.name} WINS!`, 'Enter — rematch · Esc — title', '#ffd23e', 1.2);
      }
    }
    ctx.restore();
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
    ctx.fillText('Four fighters. Best of three rounds. Quarter-circle your way to glory.', 640, 332);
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
    ctx.fillText('P1: A/D move · W jump · S crouch · J/K light punch/kick · U/I heavy punch/kick', 640, 522);
    ctx.fillText('P2: Arrows move · ,/. light · / heavy punch · RShift heavy kick', 640, 548);
    ctx.fillText('Guard: hold away (down+away guards low) · Throw: light punch + light kick up close', 640, 574);
    ctx.fillText('↓→ + punch: projectile · →↓→ + punch: rising uppercut · ↓← + kick: spin kick · full meter ↓→ + heavy punch: SUPER', 640, 600);
    ctx.font = '13px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillText(BUILD, 640, 640);
  }

  renderSelect() {
    const ctx = this.ctx;
    const s = this.sel;
    ctx.fillStyle = 'rgba(8,4,20,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 50px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 20;
    ctx.fillText('CHOOSE YOUR FIGHTER', 640, 100);
    ctx.shadowBlur = 0;
    const cardW = 250;
    const gap = 26;
    const total = cardW * 4 + gap * 3;
    const x0 = (VIEW_W - total) / 2;
    FIGHTERS.forEach((f, i) => {
      const x = x0 + i * (cardW + gap);
      const y = 138;
      const p1Here = s.p1 === i;
      const p2Here = s.p2 === i;
      ctx.save();
      if (p1Here || p2Here) {
        ctx.shadowColor = p1Here ? '#ff4d2e' : '#19c8ff';
        ctx.shadowBlur = 26;
      }
      ctx.fillStyle = 'rgba(20,12,36,0.9)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, 356, 16);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = p1Here || p2Here ? 5 : 2;
      ctx.strokeStyle = p1Here ? '#ff4d2e' : p2Here ? '#19c8ff' : 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, 356, 16);
      ctx.stroke();
      const pg = ctx.createLinearGradient(x, y, x, y + 200);
      pg.addColorStop(0, f.light);
      pg.addColorStop(0.55, f.main);
      pg.addColorStop(1, f.dark);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.roundRect(x + 12, y + 12, cardW - 24, 188, 10);
      ctx.fill();
      const mini = new Fighter(f, x + cardW / 2, 1);
      mini.y = y + 190;
      mini.state = 'idle';
      this.renderer.drawFighter(mini, f.bulk > 1 ? 0.52 : 0.72);
      ctx.textAlign = 'center';
      ctx.font = 'bold 32px "Arial Black", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(f.name, x + cardW / 2, y + 238);
      ctx.font = 'italic 16px Arial, sans-serif';
      ctx.fillStyle = f.accent;
      ctx.fillText(f.title, x + cardW / 2, y + 264);
      // Stat bars: HP / SPD / POW.
      const stats = [
        ['HP', f.maxHp / 120], ['SPD', f.speed / 5.5], ['POW', f.dmgMul / 1.3],
      ];
      stats.forEach(([label, v], j) => {
        const bx = x + 26;
        const by = y + 282 + j * 20;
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
        ctx.font = 'bold 21px "Arial Black", sans-serif';
        ctx.fillStyle = '#ff4d2e';
        ctx.fillText(s.p1Locked ? 'P1 ✓ LOCKED' : '◀ P1 ▶', x + cardW / 2, y + 348);
      }
      if (p2Here && !this.vsCpu) {
        ctx.font = 'bold 21px "Arial Black", sans-serif';
        ctx.fillStyle = '#19c8ff';
        ctx.fillText(s.p2Locked ? 'P2 ✓ LOCKED' : '◀ P2 ▶', x + cardW / 2, y + (p1Here ? 372 : 348));
      }
      if (p2Here && this.vsCpu) {
        ctx.font = 'bold 21px "Arial Black", sans-serif';
        ctx.fillStyle = '#19c8ff';
        ctx.fillText('CPU', x + cardW / 2, y + (p1Here ? 372 : 348));
      }
    });
    // Move list for the highlighted fighters.
    const f1 = FIGHTERS[s.p1];
    const f2 = FIGHTERS[s.p2];
    ctx.font = '16px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffb3a0';
    ctx.fillText(`P1 ${f1.name}: ↓→+P ${f1.moves.proj} · →↓→+P ${f1.moves.dp} · ↓←+K ${f1.moves.spin} · SUPER ${f1.moves.super}`, 70, 560);
    ctx.fillStyle = '#a5ecff';
    if (!this.vsCpu) ctx.fillText(`P2 ${f2.name}: ↓→+P ${f2.moves.proj} · →↓→+P ${f2.moves.dp} · ↓←+K ${f2.moves.spin} · SUPER ${f2.moves.super}`, 70, 588);
    ctx.textAlign = 'center';
    ctx.font = '17px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText('P1: A/D pick · J lock in      P2: ←/→ pick · , lock in      Enter: quick start      Esc: back', 640, 636);
  }
}
