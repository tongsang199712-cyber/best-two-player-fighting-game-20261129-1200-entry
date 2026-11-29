// Neon Clash — all drawing: the rooftop arena, the fighters, the HUD,
// particles and announcements. Canvas 2D, no image assets.

import { GROUND_Y, VIEW_H, VIEW_W } from './config.js';

// Precomputed skyline so the city is stable frame to frame.
const BUILDINGS = [];
{
  let x = -20;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  while (x < VIEW_W + 40) {
    const w = 60 + rnd() * 90;
    const h = 130 + rnd() * 190;
    const windows = [];
    const cols = Math.floor(w / 22);
    const rows = Math.floor(h / 30);
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        if (rnd() < 0.42) windows.push({ dx: 8 + c * 22, dy: 12 + r * 30, lit: rnd() });
      }
    }
    BUILDINGS.push({ x, w, h, windows, antenna: rnd() < 0.5 });
    x += w + 6 + rnd() * 22;
  }
}
const CLOUDS = [
  { x: 120, y: 90, s: 1.2, v: 0.12 },
  { x: 520, y: 60, s: 0.9, v: 0.08 },
  { x: 900, y: 110, s: 1.4, v: 0.1 },
  { x: 1120, y: 70, s: 0.8, v: 0.14 },
];

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(ctx) {
    this.ctx = ctx;
    this.time = 0;
  }

  drawArena(t) {
    const ctx = this.ctx;
    this.time = t;
    // Dusk sky.
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, '#1b1038');
    sky.addColorStop(0.45, '#57204e');
    sky.addColorStop(0.75, '#c94b4b');
    sky.addColorStop(1, '#ff8a4c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, GROUND_Y + 2);

    // Low sun and drifting clouds.
    ctx.save();
    ctx.globalAlpha = 0.9;
    const sun = ctx.createRadialGradient(980, 430, 10, 980, 430, 130);
    sun.addColorStop(0, 'rgba(255,214,120,0.95)');
    sun.addColorStop(0.35, 'rgba(255,150,80,0.55)');
    sun.addColorStop(1, 'rgba(255,120,60,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(820, 270, 320, 320);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,236,190,0.10)';
    for (const c of CLOUDS) {
      const cx = ((c.x + t * c.v) % (VIEW_W + 260)) - 130;
      ctx.beginPath();
      ctx.ellipse(cx, c.y, 90 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 50 * c.s, c.y + 8, 60 * c.s, 13 * c.s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Skyline.
    for (const b of BUILDINGS) {
      ctx.fillStyle = '#241636';
      ctx.fillRect(b.x, GROUND_Y - b.h, b.w, b.h);
      ctx.fillStyle = '#2e1d47';
      ctx.fillRect(b.x, GROUND_Y - b.h, b.w, 4);
      if (b.antenna) {
        ctx.fillStyle = '#241636';
        ctx.fillRect(b.x + b.w / 2 - 2, GROUND_Y - b.h - 34, 4, 34);
        ctx.fillStyle = Math.floor(t / 30) % 2 ? '#ff4d4d' : '#ff9d9d';
        ctx.beginPath();
        ctx.arc(b.x + b.w / 2, GROUND_Y - b.h - 38, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const win of b.windows) {
        const tw = 0.55 + 0.45 * Math.sin(t / 47 + win.lit * 40);
        ctx.fillStyle = `rgba(255,${190 + Math.floor(40 * win.lit)},110,${0.35 + 0.5 * tw})`;
        ctx.fillRect(b.x + win.dx, GROUND_Y - b.h + win.dy, 10, 14);
      }
    }

    // Rooftop floor with perspective seams and a wet sheen.
    const floor = ctx.createLinearGradient(0, GROUND_Y, 0, VIEW_H);
    floor.addColorStop(0, '#3a2f52');
    floor.addColorStop(0.25, '#2c2340');
    floor.addColorStop(1, '#171226');
    ctx.fillStyle = floor;
    ctx.fillRect(0, GROUND_Y, VIEW_W, VIEW_H - GROUND_Y);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const x = 640 + (i - 3) * 190;
      ctx.beginPath();
      ctx.moveTo(640 + (i - 3) * 26, GROUND_Y);
      ctx.lineTo(x, VIEW_H);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath(); ctx.moveTo(0, GROUND_Y + 34); ctx.lineTo(VIEW_W, GROUND_Y + 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, GROUND_Y + 66); ctx.lineTo(VIEW_W, GROUND_Y + 66); ctx.stroke();
    // Neon edge strip.
    ctx.fillStyle = '#ff2e88';
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 12;
    ctx.fillRect(0, GROUND_Y - 3, VIEW_W, 3);
    ctx.shadowBlur = 0;
  }

  drawShadow(f) {
    const ctx = this.ctx;
    const h = Math.max(0.25, 1 - (GROUND_Y - f.y) / 400);
    ctx.fillStyle = `rgba(0,0,0,${0.35 * h})`;
    ctx.beginPath();
    ctx.ellipse(f.x, GROUND_Y + 8, 46 * f.def.bulk * h, 9 * h, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // A fighter drawn from code: head, torso, limbs, gloves, boots, hair.
  // `scaleMul` shrinks the figure for the small select-screen portraits.
  drawFighter(f, scaleMul = 1) {
    const ctx = this.ctx;
    const d = f.def;
    const dir = f.facing;
    const bob = f.state === 'idle' ? Math.sin(this.time / 22) * 2 : 0;
    const koDown = f.state === 'ko';
    ctx.save();
    ctx.translate(f.x, f.y);
    if (f.flash > 0) {
      ctx.globalAlpha = 0.75;
      ctx.filter = 'brightness(2.2)';
    }
    if (koDown) {
      // Lying flat, face up.
      ctx.rotate(dir * Math.PI / 2 * 0.92);
      ctx.translate(0, 6);
    } else if (f.state === 'jump') {
      ctx.rotate(dir * -0.08);
    } else if (f.state === 'hit') {
      ctx.rotate(dir * -0.14);
    } else if (f.state === 'crouch' || f.state === 'block-stand') {
      ctx.scale(1, 0.82);
    }
    const s = d.bulk * 1.5 * scaleMul;
    ctx.scale(dir * s, s);
    const legSwing = f.state === 'walk' ? Math.sin(f.walkPhase) * 16 : 0;
    const crouchY = f.state === 'crouch' ? 14 : 0;
    const hipY = -72 + bob + crouchY * 0.4;
    const shoulderY = -108 + bob + crouchY * 0.3;

    // Back leg / arm first.
    ctx.strokeStyle = d.pants;
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(-8 - legSwing * 0.5, -34 + Math.abs(legSwing) * 0.3);
    ctx.lineTo(-14 - legSwing, -2);
    ctx.stroke();
    // Back arm.
    ctx.strokeStyle = d.skin;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, shoulderY + 4);
    ctx.lineTo(-16, shoulderY + 26);
    ctx.stroke();

    // Torso: jacket with a bright chest stripe.
    const torso = ctx.createLinearGradient(-16, shoulderY, 16, hipY);
    torso.addColorStop(0, d.light);
    torso.addColorStop(0.45, d.main);
    torso.addColorStop(1, d.dark);
    ctx.fillStyle = torso;
    roundRect(ctx, -19, shoulderY - 4, 38, hipY - shoulderY + 10, 12);
    ctx.fill();
    ctx.fillStyle = d.accent;
    ctx.fillRect(-19, shoulderY + 12, 38, 5);
    // Belt.
    ctx.fillStyle = '#14101f';
    ctx.fillRect(-19, hipY - 2, 38, 7);

    // Head with hair and headband.
    const headY = shoulderY - 22 + bob * 0.4;
    ctx.fillStyle = d.skin;
    ctx.beginPath();
    ctx.arc(6, headY, 15, 0, Math.PI * 2);
    ctx.fill();
    // Hair by style.
    ctx.fillStyle = d.main;
    if (d.hair === 'mohawk') {
      ctx.beginPath();
      ctx.moveTo(-6, headY - 8);
      ctx.lineTo(2, headY - 32);
      ctx.lineTo(10, headY - 26);
      ctx.lineTo(16, headY - 14);
      ctx.lineTo(18, headY - 8);
      ctx.closePath();
      ctx.fill();
    } else if (d.hair === 'spiky') {
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(-8 + i * 6, headY - 6);
        ctx.lineTo(-4 + i * 6, headY - 24 - (i % 2) * 6);
        ctx.lineTo(0 + i * 6, headY - 6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (d.hair === 'topknot') {
      ctx.beginPath();
      ctx.arc(6, headY - 16, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-8, headY - 14, 28, 7);
    } else {
      ctx.beginPath();
      ctx.arc(2, headY - 12, 12, Math.PI, 0);
      ctx.fill();
      // Ponytail trailing behind.
      ctx.strokeStyle = d.main;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-8, headY - 12);
      ctx.quadraticCurveTo(-26, headY - 4 + Math.sin(this.time / 15) * 4, -30, headY + 14);
      ctx.stroke();
    }
    // Headband.
    ctx.fillStyle = d.accent;
    ctx.fillRect(-9, headY - 13, 30, 5);
    ctx.strokeStyle = d.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-9, headY - 11);
    ctx.quadraticCurveTo(-24, headY - 8 + Math.sin(this.time / 12) * 3, -30, headY + 2);
    ctx.stroke();
    // Eye.
    ctx.fillStyle = '#14101f';
    ctx.beginPath();
    ctx.arc(13, headY - 2, 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Front arm: punch / kick / block poses.
    const atk = f.attack;
    ctx.strokeStyle = d.skin;
    ctx.lineWidth = 11;
    if (f.state === 'block-stand' || f.state === 'block') {
      // Both forearms up in front of the face.
      ctx.beginPath();
      ctx.moveTo(2, shoulderY + 4);
      ctx.lineTo(26, shoulderY - 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(2, shoulderY + 4);
      ctx.lineTo(24, shoulderY + 2);
      ctx.stroke();
      ctx.fillStyle = d.main;
      ctx.beginPath(); ctx.arc(27, shoulderY - 16, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(25, shoulderY + 2, 8, 0, Math.PI * 2); ctx.fill();
    } else if (atk && atk.kind === 'punch') {
      const ext = this.attackExtend(atk);
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(14 + ext, shoulderY + 2);
      ctx.stroke();
      ctx.fillStyle = d.main;
      ctx.beginPath();
      ctx.arc(16 + ext, shoulderY + 2, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (atk) {
      // Kick or super: front leg extended, arms back for balance.
      ctx.beginPath();
      ctx.moveTo(0, shoulderY + 4);
      ctx.lineTo(-20, shoulderY + 22);
      ctx.stroke();
    } else {
      // Guard pose: front fist up.
      const guardBob = Math.sin(this.time / 18) * 2;
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(20, shoulderY - 2 + guardBob);
      ctx.stroke();
      ctx.fillStyle = d.main;
      ctx.beginPath();
      ctx.arc(22, shoulderY - 2 + guardBob, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Front leg: walk swing, kick extension, crouch bend.
    ctx.strokeStyle = d.pants;
    ctx.lineWidth = 14;
    if (atk && atk.kind !== 'punch') {
      const ext = this.attackExtend(atk);
      const lift = atk.kind === 'super' ? -66 : -52;
      ctx.beginPath();
      ctx.moveTo(0, hipY);
      ctx.lineTo(26 + ext * 0.55, hipY + lift * 0.6 + 14);
      ctx.lineTo(52 + ext, hipY + lift + 22);
      ctx.stroke();
      // Boot.
      ctx.fillStyle = d.dark;
      ctx.beginPath();
      ctx.arc(54 + ext, hipY + lift + 22, 9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(0, hipY);
      ctx.lineTo(10 + legSwing * 0.5, -34 + Math.abs(legSwing) * 0.3);
      ctx.lineTo(16 + legSwing, -2);
      ctx.stroke();
      ctx.fillStyle = d.dark;
      ctx.beginPath();
      ctx.arc(18 + legSwing, -2, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Super aura: a soft glow behind the fighter, not a hard ring.
    if (f.meter >= 100 && !koDown) {
      const glow = ctx.createRadialGradient(4, -62, 8, 4, -62, 95);
      glow.addColorStop(0, d.accent + '55');
      glow.addColorStop(1, d.accent + '00');
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(this.time / 9);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(4, -62, 62, 84, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // How far the striking limb is extended, 0..1 eased across the attack.
  attackExtend(atk) {
    const a = { punch: { startup: 5, active: 4, recovery: 9 }, kick: { startup: 10, active: 5, recovery: 15 }, super: { startup: 12, active: 6, recovery: 22 } }[atk.kind];
    const f = atk.frame;
    if (f < a.startup) return (f / a.startup) * 26;
    if (f < a.startup + a.active) return 52;
    const r = (f - a.startup - a.active) / a.recovery;
    return 52 * (1 - r);
  }

  drawParticles(particles) {
    const ctx = this.ctx;
    for (const p of particles) {
      const life = p.life / p.maxLife;
      ctx.globalAlpha = Math.max(0, life);
      if (p.kind === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.25, p.y - p.vy * 0.25);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5 * life + 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'dust') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * life + 1, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 5 * life + 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - life) + 8, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawFloatTexts(texts) {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    for (const t of texts) {
      const life = t.life / t.maxLife;
      ctx.globalAlpha = Math.min(1, life * 1.6);
      ctx.font = `bold ${t.size}px "Arial Black", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  // ---- HUD ----
  healthBar(x, y, w, hp, maxHp, ghost, flip, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, -4, -4, w + 8, 30, 6);
    ctx.fill();
    // Ghost (recent damage) drains behind the live bar.
    ctx.fillStyle = '#ffb347';
    const gw = w * Math.max(0, ghost / maxHp);
    ctx.fillRect(2, 2, gw, 18);
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, color);
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.fillRect(2, 2, w * Math.max(0, hp / maxHp), 18);
    // Low-health pulse.
    if (hp / maxHp < 0.25 && Math.floor(this.time / 20) % 2 === 0) {
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 3;
      roundRect(ctx, -4, -4, w + 8, 30, 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawHud(game) {
    const ctx = this.ctx;
    const { p1, p2, timer, round } = game;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // Top bar backing.
    ctx.fillStyle = 'rgba(10,6,24,0.72)';
    ctx.fillRect(0, 0, VIEW_W, 96);

    // P1 (left) and P2 (right) health bars.
    this.healthBar(150, 22, 420, p1.hp, p1.maxHp, p1.ghostHp, false, p1.def.main);
    this.healthBar(710, 22, 420, p2.hp, p2.maxHp, p2.ghostHp, true, p2.def.main);
    // Names + round pips.
    ctx.font = 'bold 24px "Arial Black", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(p1.name, 150, 76);
    ctx.textAlign = 'right';
    ctx.fillText(p2.name, 1130, 76);
    ctx.textAlign = 'left';
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = i < p1.roundsWon ? p1.def.accent : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(160 + i * 24, 88, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = i < p2.roundsWon ? p2.def.accent : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(1120 - i * 24, 88, 7, 0, Math.PI * 2); ctx.fill();
    }

    // Timer in the middle.
    ctx.save();
    ctx.translate(640, 46);
    ctx.fillStyle = '#14101f';
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = timer <= 10 && Math.floor(this.time / 20) % 2 === 0 ? '#ff3b30' : '#ffd23e';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = timer <= 10 ? '#ff6b5e' : '#ffffff';
    ctx.font = 'bold 34px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.max(0, Math.ceil(timer))), 0, 2);
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.textAlign = 'center';
    ctx.fillText(`ROUND ${round}`, 640, 92);

    // Meters (bottom corners) with SUPER label when full.
    this.meterBar(40, VIEW_H - 34, p1, false);
    this.meterBar(VIEW_W - 40, VIEW_H - 34, p2, true);

    // Combo counter.
    if (p1.combo >= 2) this.comboText(300, 190, p1.combo, p1.def.accent, 'P1');
    if (p2.combo >= 2) this.comboText(980, 190, p2.combo, p2.def.accent, 'P2');

    // Controls hint, small and out of the way.
    ctx.font = '13px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.textAlign = 'center';
    ctx.fillText('P1: A/D move · W jump · S crouch · F punch · G kick · H block      P2: ←/→ move · ↑ jump · ↓ crouch · 1 punch · 2 kick · 3 block      M mute', 640, VIEW_H - 8);
  }

  meterBar(x, y, f, flip) {
    const ctx = this.ctx;
    const w = 240;
    const full = f.meter >= 100;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, -3, -3, w + 6, 16, 5);
    ctx.fill();
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, full ? '#ffd23e' : f.def.main);
    grad.addColorStop(1, full ? '#ffffff' : f.def.light);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w * (f.meter / 100), 10);
    ctx.restore();
    // Label drawn unflipped so the text reads correctly on both sides.
    ctx.save();
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = full ? '#ffd23e' : 'rgba(255,255,255,0.65)';
    ctx.textAlign = flip ? 'right' : 'left';
    ctx.fillText(full ? 'SUPER READY — kick unleashes it!' : 'SUPER', x, y - 8);
    ctx.restore();
  }

  comboText(x, y, n, color, who) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.textAlign = 'center';
    ctx.font = 'bold 26px "Arial Black", sans-serif';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeText(`${n} HITS`, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(`${n} HITS`, 0, 0);
    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(who, 0, 20);
    ctx.restore();
  }

  centerBanner(main, sub, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.shadowColor = color || '#ff2e88';
    ctx.shadowBlur = 26;
    ctx.font = 'bold 84px "Arial Black", sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.strokeText(main, 640, 330);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(main, 640, 330);
    if (sub) {
      ctx.shadowBlur = 10;
      ctx.font = 'bold 30px "Arial Black", sans-serif';
      ctx.strokeText(sub, 640, 384);
      ctx.fillStyle = '#ffd23e';
      ctx.fillText(sub, 640, 384);
    }
    ctx.restore();
  }
}
