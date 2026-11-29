// Neon Clash — game flow: title, character select, rounds, KO, rematch.
// Owns the two fighters, the timer, particles, announcements and the
// simple CPU opponent used in single-player mode.

import { FIGHTERS, ROUND_TIME, ROUNDS_TO_WIN, fighterById } from './config.js';
import { Fighter, resolveHits } from './fighter.js';
import { Renderer } from './render.js';
import { VIEW_H, VIEW_W } from './config.js';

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
    this.shake = 0;
    this.banner = null; // { main, sub, color, until }
    this.sel = { p1: 0, p2: 1, p1Locked: false, p2Locked: false };
    this.winner = null;
    this.roundWinner = null;
    this.cpuBrain = { nextThink: 0, plan: 'approach', until: 0 };
    this._titleT = 0;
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
    };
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
    this.p1.x = START_X.p1;
    this.p2.x = START_X.p2;
    this.p1.y = this.p2.y = 622;
    this.p1.vx = this.p2.vx = 0;
    this.p1.vy = this.p2.vy = 0;
    this.p1.hp = this.p1.maxHp;
    this.p2.hp = this.p2.maxHp;
    this.p1.ghostHp = this.p1.hp;
    this.p2.ghostHp = this.p2.hp;
    this.p1.meter = this.p2.meter = 0;
    this.p1.state = 'idle'; this.p2.state = 'idle';
    this.p1.attack = null; this.p2.attack = null;
    this.p1.ko = this.p2.ko = false;
    this.p1.facing = 1; this.p2.facing = -1;
    this.timer = ROUND_TIME;
    this.timerAcc = 0;
    this.roundWinner = null;
    this.phase = 'intro';
    this.phaseT = 0;
    this.setBanner(`ROUND ${this.round}`, 'Get ready…', '#ff2e88', 70);
    this.sound.bell();
  }

  setBanner(main, sub, color, frames) {
    this.banner = { main, sub, color, until: this.time + frames };
  }

  endRound(winnerFighter) {
    this.roundWinner = winnerFighter;
    if (winnerFighter) winnerFighter.roundsWon++;
    this.phase = 'roundEnd';
    this.phaseT = 0;
    if (winnerFighter && winnerFighter.roundsWon >= ROUNDS_TO_WIN) {
      this.winner = winnerFighter;
      this.phase = 'matchEnd';
      winnerFighter.state = 'win';
      this.setBanner(`${winnerFighter.name} WINS!`, winnerFighter.def.taunt, '#ffd23e', 240);
      this.sound.win();
    } else if (winnerFighter) {
      winnerFighter.state = 'win';
      this.setBanner('K.O.!', `${winnerFighter.name} takes the round`, '#ff3b30', 130);
    } else {
      this.setBanner('DRAW', 'Nobody takes the round', '#ffffff', 130);
    }
  }

  update() {
    this.time++;
    this.phaseT++;
    if (this.shake > 0) this.shake *= 0.88;
    if (this.shake < 0.3) this.shake = 0;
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
      const ctl1 = this.input.player({
        left: ['KeyA'], right: ['KeyD'], jump: ['KeyW'], crouch: ['KeyS'],
        punch: ['KeyF'], kick: ['KeyG'], block: ['KeyH'],
      });
      const ctl2 = this.vsCpu ? this.cpuControl() : this.input.player({
        left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['ArrowUp'], crouch: ['ArrowDown'],
        punch: ['Numpad1', 'Comma'], kick: ['Numpad2', 'Period'], block: ['Numpad3', 'Slash'],
      });
      // Ghost HP drains toward real HP.
      this.p1.ghostHp = Math.max(this.p1.hp, this.p1.ghostHp - 0.5);
      this.p2.ghostHp = Math.max(this.p2.hp, this.p2.ghostHp - 0.5);
      this.p1.update(ctl1, this.p2, this.fx);
      this.p2.update(ctl2, this.p1, this.fx);
      this.p1.separateFrom(this.p2);
      resolveHits(this.p1, this.p2, this.fx);
      // Staged clash loop (screenshot staging only): keep both fighters
      // trading blows so the frame is always mid-attack.
      if (this.clashLoop) {
        if (this.p1.state === 'idle' && !this.p1.ko) this.p1.startAttack('punch', false);
        if (this.p2.state === 'idle' && !this.p2.ko) this.p2.startAttack('kick', false);
      }

      this.timerAcc++;
      if (this.timerAcc >= 60) {
        this.timerAcc = 0;
        this.timer--;
      }
      if (this.p1.ko || this.p2.ko) {
        const w = this.p1.ko && this.p2.ko ? null : (this.p1.ko ? this.p2 : this.p1);
        this.endRound(w);
        return;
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

  emptyCtl() {
    return { left: false, right: false, jump: false, crouch: false, block: false,
      punchPressed: false, kickPressed: false, jumpPressed: false };
  }

  updateSelect() {
    const s = this.sel;
    if (!s.p1Locked) {
      if (this.input.wasPressed(['KeyA'])) { s.p1 = (s.p1 + FIGHTERS.length - 1) % FIGHTERS.length; this.sound.move(); }
      if (this.input.wasPressed(['KeyD'])) { s.p1 = (s.p1 + 1) % FIGHTERS.length; this.sound.move(); }
      if (this.input.wasPressed(['KeyF'])) { s.p1Locked = true; this.sound.select(); }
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

  // Simple single-player brain: walk in, strike in range, block sometimes.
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
      if (dist > 130) b.plan = r < 0.75 ? 'approach' : 'jump-in';
      else if (r < 0.55) b.plan = 'attack';
      else if (r < 0.7) b.plan = 'block';
      else if (r < 0.85) b.plan = 'retreat';
      else b.plan = 'jump-in';
      b.until = this.time + 25 + Math.random() * 40;
    }
    if (b.plan === 'approach') {
      if (dirToFoe === 1) ctl.right = true; else ctl.left = true;
    } else if (b.plan === 'retreat') {
      if (dirToFoe === 1) ctl.left = true; else ctl.right = true;
    } else if (b.plan === 'jump-in') {
      if (dirToFoe === 1) ctl.right = true; else ctl.left = true;
      if (me.onGround) ctl.jumpPressed = true;
    } else if (b.plan === 'attack') {
      if (dist > 110) {
        if (dirToFoe === 1) ctl.right = true; else ctl.left = true;
      } else if (Math.random() < 0.5) ctl.punchPressed = true;
      else ctl.kickPressed = true;
    } else if (b.plan === 'block') {
      ctl.block = true;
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
      this.renderer.drawParticles(this.particles);
      this.renderer.drawFloatTexts(this.floatTexts);
      if (this.p1 && this.p2) this.renderer.drawHud(this);
      if (this.banner && this.time < this.banner.until) {
        this.renderer.centerBanner(this.banner.main, this.banner.sub, this.banner.color);
      }
      if (this.phase === 'matchEnd') {
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        this.renderer.centerBanner(`${this.winner.name} WINS!`, 'Enter — rematch · Esc — title', '#ffd23e');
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
    ctx.font = 'bold 110px "Arial Black", sans-serif';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText('NEON CLASH', 640, 250);
    const grad = ctx.createLinearGradient(0, 160, 0, 260);
    grad.addColorStop(0, '#ffd23e');
    grad.addColorStop(0.5, '#ff4d2e');
    grad.addColorStop(1, '#ff2e88');
    ctx.fillStyle = grad;
    ctx.fillText('NEON CLASH', 640, 250);
    ctx.restore();
    ctx.font = 'bold 30px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('TWO PLAYERS · ONE ROOFTOP · NO MERCY', 640, 310);
    ctx.font = '20px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('Four fighters. Best of three rounds. First to two round wins takes the night.', 640, 350);
    ctx.globalAlpha = pulse;
    ctx.font = 'bold 28px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffd23e';
    ctx.fillText('PRESS ENTER — 2 PLAYERS', 640, 440);
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillStyle = '#a5ecff';
    ctx.fillText('PRESS C — 1 PLAYER vs CPU', 640, 478);
    ctx.globalAlpha = 1;
    ctx.font = '16px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('P1: A/D move · W jump · S crouch · F punch · G kick · H block', 640, 540);
    ctx.fillText('P2: Arrow keys · 1 punch · 2 kick · 3 block        ·        M mute', 640, 566);
    ctx.fillText('Fill your SUPER meter and your next kick becomes a devastating super strike.', 640, 606);
  }

  renderSelect() {
    const ctx = this.ctx;
    const s = this.sel;
    ctx.fillStyle = 'rgba(8,4,20,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 52px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 20;
    ctx.fillText('CHOOSE YOUR FIGHTER', 640, 110);
    ctx.shadowBlur = 0;
    const cardW = 250;
    const gap = 26;
    const total = cardW * 4 + gap * 3;
    const x0 = (VIEW_W - total) / 2;
    FIGHTERS.forEach((f, i) => {
      const x = x0 + i * (cardW + gap);
      const y = 150;
      const p1Here = s.p1 === i;
      const p2Here = s.p2 === i;
      ctx.save();
      if (p1Here || p2Here) {
        ctx.shadowColor = p1Here ? '#ff4d2e' : '#19c8ff';
        ctx.shadowBlur = 26;
      }
      ctx.fillStyle = 'rgba(20,12,36,0.9)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, 400, 16);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = p1Here || p2Here ? 5 : 2;
      ctx.strokeStyle = p1Here ? '#ff4d2e' : p2Here ? '#19c8ff' : 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, 400, 16);
      ctx.stroke();
      // Portrait: big color field + fighter silhouette.
      const pg = ctx.createLinearGradient(x, y, x, y + 240);
      pg.addColorStop(0, f.light);
      pg.addColorStop(0.55, f.main);
      pg.addColorStop(1, f.dark);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.roundRect(x + 12, y + 12, cardW - 24, 220, 10);
      ctx.fill();
      // Mini fighter drawn with the same renderer on a temp fighter.
      const mini = new Fighter(f, x + cardW / 2, 1);
      mini.y = y + 218;
      mini.state = 'idle';
      this.renderer.drawFighter(mini, 0.85);
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px "Arial Black", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(f.name, x + cardW / 2, y + 280);
      ctx.font = 'italic 17px Arial, sans-serif';
      ctx.fillStyle = f.accent;
      ctx.fillText(f.title, x + cardW / 2, y + 308);
      ctx.font = '15px Arial, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText(`HP ${f.maxHp} · Speed ${f.speed.toFixed(1)} · Power ${f.kickDamage}`, x + cardW / 2, y + 336);
      ctx.fillText(f.taunt, x + cardW / 2, y + 362);
      if (p1Here) {
        ctx.font = 'bold 22px "Arial Black", sans-serif';
        ctx.fillStyle = '#ff4d2e';
        ctx.fillText(s.p1Locked ? 'P1 ✓ LOCKED' : '◀ P1 ▶', x + cardW / 2, y + 392);
      }
      if (p2Here && !this.vsCpu) {
        ctx.font = 'bold 22px "Arial Black", sans-serif';
        ctx.fillStyle = '#19c8ff';
        ctx.fillText(s.p2Locked ? 'P2 ✓ LOCKED' : '◀ P2 ▶', x + cardW / 2, y + (p1Here ? 418 : 392));
      }
      if (p2Here && this.vsCpu) {
        ctx.font = 'bold 22px "Arial Black", sans-serif';
        ctx.fillStyle = '#19c8ff';
        ctx.fillText('CPU', x + cardW / 2, y + (p1Here ? 418 : 392));
      }
    });
    ctx.font = '18px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText('P1: A/D pick · F lock in      P2: ←/→ pick · 1 lock in      Enter: quick start      Esc: back', 640, 620);
  }
}
