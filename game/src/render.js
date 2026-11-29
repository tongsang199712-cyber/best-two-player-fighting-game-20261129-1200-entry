// Neon Clash DX — all drawing: the neon dojo street arena, the fighters
// (with a full pose set for every move), projectiles, the HUD, particles
// and announcements. Canvas 2D, no image assets — everything is code.

import { ATTACKS, GROUND_Y, VIEW_H, VIEW_W } from './config.js';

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

    // Skyline behind the dojo.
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

    // The dojo front: two posts, a hanging sign and paper lanterns.
    ctx.fillStyle = '#3a2418';
    ctx.fillRect(86, GROUND_Y - 300, 26, 300);
    ctx.fillRect(VIEW_W - 112, GROUND_Y - 300, 26, 300);
    ctx.fillStyle = '#4a2e1e';
    ctx.fillRect(60, GROUND_Y - 316, VIEW_W - 120, 22);
    // Sign board.
    ctx.save();
    ctx.fillStyle = '#1d1226';
    roundRect(ctx, 490, 128, 300, 74, 10);
    ctx.fill();
    ctx.strokeStyle = '#ffb347';
    ctx.lineWidth = 3;
    roundRect(ctx, 490, 128, 300, 74, 10);
    ctx.stroke();
    ctx.font = 'bold 40px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffd23e';
    ctx.fillText('NEON DOJO', 640, 180);
    ctx.restore();
    // Lanterns swaying from the beam.
    for (const lx of [170, 1110]) {
      const sway = Math.sin(t / 40 + lx) * 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(lx, GROUND_Y - 294); ctx.lineTo(lx + sway, GROUND_Y - 252); ctx.stroke();
      const glow = ctx.createRadialGradient(lx + sway, GROUND_Y - 226, 4, lx + sway, GROUND_Y - 226, 56);
      glow.addColorStop(0, 'rgba(255,170,80,0.5)');
      glow.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(lx + sway - 56, GROUND_Y - 282, 112, 112);
      ctx.fillStyle = '#ffca7a';
      ctx.beginPath();
      ctx.ellipse(lx + sway, GROUND_Y - 226, 17, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a11f0e';
      ctx.fillRect(lx + sway - 17, GROUND_Y - 232, 34, 4);
      ctx.fillRect(lx + sway - 17, GROUND_Y - 218, 34, 4);
    }

    // Wooden dojo floor: planks with grain and a warm sheen.
    const floor = ctx.createLinearGradient(0, GROUND_Y, 0, VIEW_H);
    floor.addColorStop(0, '#5a4030');
    floor.addColorStop(0.3, '#463122');
    floor.addColorStop(1, '#241811');
    ctx.fillStyle = floor;
    ctx.fillRect(0, GROUND_Y, VIEW_W, VIEW_H - GROUND_Y);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const y = GROUND_Y + 12 + i * 20;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(VIEW_W, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,210,150,0.10)';
    for (let i = 0; i < 9; i++) {
      const x = (i * 173 + 60) % VIEW_W;
      ctx.beginPath(); ctx.moveTo(x, GROUND_Y + 4); ctx.lineTo(x - 30, VIEW_H); ctx.stroke();
    }
    // Neon edge strip along the front of the floor.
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

  // How far a striking limb is extended, 0..52 eased across the attack.
  attackExtend(atk) {
    const a = ATTACKS[atk.kind];
    if (!a) return 0;
    const f = atk.frame;
    if (f < a.startup) return (f / a.startup) * 26;
    if (f < a.startup + a.active) return 52;
    const r = Math.min(1, (f - a.startup - a.active) / Math.max(1, a.recovery));
    return 52 * (1 - r);
  }

  // A fighter drawn from code: head, torso, limbs, gloves, boots, hair,
  // with a pose for every state and move. `scaleMul` shrinks the figure
  // for the small select-screen portraits.
  drawFighter(f, scaleMul = 1) {
    const ctx = this.ctx;
    const d = f.def;
    const dir = f.facing;
    const atk = f.attack;
    const bob = f.state === 'idle' ? Math.sin(this.time / 22) * 2 : 0;
    const lying = f.state === 'ko' || f.state === 'down';
    ctx.save();
    ctx.translate(f.x, f.y);
    if (f.flash > 0) {
      ctx.globalAlpha = 0.75;
      ctx.filter = 'brightness(2.2)';
    }
    if (f.invulnT > 0 && (f.state === 'getup')) {
      ctx.globalAlpha = 0.55 + 0.3 * Math.sin(this.time / 3);
    }
    if (lying) {
      ctx.rotate(dir * Math.PI / 2 * 0.92);
      ctx.translate(0, 6);
    } else if (atk && (atk.kind === 'dragon' || atk.kind === 'flamedp' || atk.kind === 'clawrise')) {
      ctx.rotate(dir * -0.42); // leaning into the rise
    } else if (atk && atk.kind === 'swallow') {
      ctx.rotate(dir * -0.3); // the leaping arc slash
    } else if (atk && atk.kind === 'flykick') {
      ctx.rotate(dir * 0.42); // the diving kick's diagonal
    } else if (atk && atk.kind === 'spin') {
      ctx.rotate(Math.sin(atk.frame * 0.9) * 0.16);
    } else if (f.state === 'held') {
      ctx.rotate(Math.sin(this.time / 3) * 0.05); // struggling in the grab
    } else if (f.state === 'jump' || (atk && atk.air)) {
      ctx.rotate(dir * -0.08);
    } else if (f.state === 'hit') {
      ctx.rotate(dir * -0.14);
    } else if (f.state === 'win') {
      ctx.translate(0, -Math.abs(Math.sin(this.time / 9)) * 7);
    } else if (f.crouching || f.state === 'getup') {
      ctx.scale(1, 0.82);
    }
    const s = d.bulk * 1.5 * scaleMul;
    ctx.scale(dir * s, s);
    const legSwing = f.state === 'walk' ? Math.sin(f.walkPhase) * 16 : 0;
    const crouchY = f.crouching ? 14 : 0;
    const hipY = -72 + bob + crouchY * 0.4;
    const shoulderY = -108 + bob + crouchY * 0.3;

    // Yaksha Rise: violet flame claw arcs around the rising claw.
    if (atk && atk.kind === 'clawrise' && atk.frame >= ATTACKS.clawrise.startup - 2) {
      ctx.globalAlpha *= 0.9;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = i === 1 ? '#e08cff' : '#9b30ff';
        ctx.lineWidth = i === 1 ? 4 : 6;
        ctx.beginPath();
        ctx.arc(24, shoulderY - 26, 30 + i * 13, -1.0 + i * 0.38 + atk.frame * 0.06, 0.55 + i * 0.38 + atk.frame * 0.06);
        ctx.stroke();
      }
      ctx.globalAlpha /= 0.9;
    }

    // Demon Flame Rise (BUILD 6): the same rising arcs in orange —
    // a thicker column of fire around the climbing fist, matching
    // the wider flame trail the rise now drags behind it.
    if (atk && atk.kind === 'flamedp' && atk.frame >= ATTACKS.flamedp.startup - 2) {
      ctx.globalAlpha *= 0.9;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = i === 1 ? '#ffc46b' : '#ff7a1a';
        ctx.lineWidth = i === 1 ? 5 : 8;
        ctx.beginPath();
        ctx.arc(24, shoulderY - 26, 36 + i * 16, -1.0 + i * 0.38 + atk.frame * 0.06, 0.55 + i * 0.38 + atk.frame * 0.06);
        ctx.stroke();
      }
      ctx.globalAlpha /= 0.9;
    }

    // Wild Flame Chain (BUILD 6): the rekka fist is wreathed in an
    // ERUPTION of fire — a fan of flame tongues bursting forward and
    // up from the striking fist, as wide and tall as the hitbox the
    // chain now carries (the '02 burst: seen and felt at mid range).
    if (atk && atk.kind.startsWith('chainF') && atk.frame >= ATTACKS[atk.kind].startup - 1 &&
        atk.frame < ATTACKS[atk.kind].startup + ATTACKS[atk.kind].active + 3) {
      const ext = this.attackExtend(atk);
      const gx = 26 + ext * 0.75;
      const gy = shoulderY - 2;
      ctx.save();
      ctx.globalAlpha *= 0.92;
      const gg = ctx.createRadialGradient(gx, gy, 2, gx, gy, 62);
      gg.addColorStop(0, '#ffffff');
      gg.addColorStop(0.3, '#ffc46b');
      gg.addColorStop(0.65, '#ff7a1a');
      gg.addColorStop(1, 'rgba(255,61,0,0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.ellipse(gx, gy, 58, 44, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = -2; i <= 2; i++) {
        const th = 40 + Math.sin(this.time / 2.6 + i * 1.8 + atk.frame) * 9;
        ctx.fillStyle = i % 2 === 0 ? '#ff3d00' : '#ff7a1a';
        ctx.beginPath();
        ctx.ellipse(gx + 16 + i * 13, gy - th / 2 + 12, 8, th / 2, 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Spin kick: whirlwind arcs around the extended leg.
    if (atk && atk.kind === 'spin' && atk.frame >= ATTACKS.spin.startup) {
      ctx.strokeStyle = d.accent;
      ctx.globalAlpha *= 0.75;
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(20, hipY - 30, 44 + i * 13, atk.frame * 0.7 + i * 2.1, atk.frame * 0.7 + i * 2.1 + 1.7);
        ctx.stroke();
      }
      ctx.globalAlpha /= 0.75;
    }

    // Back leg.
    ctx.strokeStyle = d.pants;
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (atk && atk.kind === 'spin') {
      ctx.moveTo(0, hipY);
      ctx.lineTo(-30, hipY + 26);
      ctx.lineTo(-44, -4);
    } else if (atk && (atk.kind === 'dragon' || atk.kind === 'flamedp' || atk.kind === 'clawrise' || atk.kind === 'swallow')) {
      ctx.moveTo(0, hipY);
      ctx.lineTo(-14, hipY + 30);
      ctx.lineTo(-20, hipY + 52);
    } else {
      ctx.moveTo(0, hipY);
      ctx.lineTo(-8 - legSwing * 0.5, -34 + Math.abs(legSwing) * 0.3);
      ctx.lineTo(-14 - legSwing, -2);
    }
    ctx.stroke();
    // Back arm.
    ctx.strokeStyle = d.skin;
    ctx.lineWidth = 10;
    ctx.beginPath();
    if (atk && (atk.kind === 'fireball' || atk.kind === 'super')) {
      // Gathering energy at the hip.
      ctx.moveTo(0, shoulderY + 4);
      ctx.lineTo(16, shoulderY + 26);
    } else if (f.state === 'win') {
      ctx.moveTo(0, shoulderY + 4);
      ctx.lineTo(-14, shoulderY - 26);
    } else {
      ctx.moveTo(0, shoulderY + 4);
      ctx.lineTo(-16, shoulderY + 26);
    }
    ctx.stroke();

    // Torso: the fighter's own costume colours (gi, jacket, gi…),
    // falling back to the theme palette.
    const torso = ctx.createLinearGradient(-16, shoulderY, 16, hipY);
    torso.addColorStop(0, d.topLight || d.light);
    torso.addColorStop(0.45, d.top || d.main);
    torso.addColorStop(1, d.topDark || d.dark);
    ctx.fillStyle = torso;
    roundRect(ctx, -19, shoulderY - 4, 38, hipY - shoulderY + 10, 12);
    ctx.fill();
    ctx.fillStyle = d.accent;
    ctx.fillRect(-19, shoulderY + 12, 38, 5);
    ctx.fillStyle = d.belt || '#14101f';
    ctx.fillRect(-19, hipY - 2, 38, 7);

    // Head with hair and headband.
    const headY = shoulderY - 22 + bob * 0.4;
    ctx.fillStyle = d.skin;
    ctx.beginPath();
    ctx.arc(6, headY, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = d.hairColor || d.main;
    if (d.hair === 'mohawk') {
      ctx.beginPath();
      ctx.moveTo(-6, headY - 8);
      ctx.lineTo(2, headY - 32);
      ctx.lineTo(10, headY - 26);
      ctx.lineTo(16, headY - 14);
      ctx.lineTo(18, headY - 8);
      ctx.closePath();
      ctx.fill();
    } else if (d.hair === 'spiky' || d.hair === 'wild') {
      // Enshin's wild flame-licked spikes (taller for 'wild').
      const tall = d.hair === 'wild' ? 12 : 0;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(-8 + i * 6, headY - 6);
        ctx.lineTo(-4 + i * 6, headY - 24 - tall - (i % 2) * 6);
        ctx.lineTo(0 + i * 6, headY - 6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (d.hair === 'long') {
      // Genya's long hair pouring down his back.
      ctx.beginPath();
      ctx.roundRect(-16, headY - 14, 15, 62, 6);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(2, headY - 12, 12, Math.PI, 0);
      ctx.fill();
    } else if (d.hair === 'tied') {
      // Yukishiro's topknot and ponytail.
      ctx.beginPath();
      ctx.arc(6, headY - 16, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-8, headY - 14, 28, 7);
      ctx.strokeStyle = d.hairColor || d.main;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-4, headY - 10);
      ctx.quadraticCurveTo(-20, headY + 6 + Math.sin(this.time / 16) * 3, -18, headY + 30);
      ctx.stroke();
    } else if (d.hair === 'topknot') {
      ctx.beginPath();
      ctx.arc(6, headY - 16, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-8, headY - 14, 28, 7);
    } else {
      ctx.beginPath();
      ctx.arc(2, headY - 12, 12, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = d.main;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-8, headY - 12);
      ctx.quadraticCurveTo(-26, headY - 4 + Math.sin(this.time / 15) * 4, -30, headY + 14);
      ctx.stroke();
    }
    ctx.fillStyle = d.accent;
    ctx.fillRect(-9, headY - 13, 30, 5);
    ctx.strokeStyle = d.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-9, headY - 11);
    ctx.quadraticCurveTo(-24, headY - 8 + Math.sin(this.time / 12) * 3, -30, headY + 2);
    ctx.stroke();
    ctx.fillStyle = '#14101f';
    ctx.beginPath();
    ctx.arc(13, headY - 2, 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Front arm poses.
    ctx.strokeStyle = d.skin;
    ctx.lineWidth = 11;
    const glove = (gx, gy, r = 9) => {
      ctx.fillStyle = d.main;
      ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2); ctx.fill();
    };
    if (f.state === 'blockstand' || f.state === 'block') {
      ctx.beginPath();
      ctx.moveTo(2, shoulderY + 4);
      ctx.lineTo(26, shoulderY - 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(2, shoulderY + 4);
      ctx.lineTo(24, shoulderY + 2);
      ctx.stroke();
      glove(27, shoulderY - 16, 8);
      glove(25, shoulderY + 2, 8);
    } else if (atk && (atk.kind === 'fireball' || atk.kind === 'super')) {
      // Both palms thrust forward, energy orb between them at release.
      const ext = this.attackExtend(atk);
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 2);
      ctx.lineTo(18 + ext, shoulderY - 4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 8);
      ctx.lineTo(18 + ext, shoulderY + 12);
      ctx.stroke();
      glove(20 + ext, shoulderY - 4, 8);
      glove(20 + ext, shoulderY + 12, 8);
      if (atk.frame >= ATTACKS[atk.kind].startup - 5 && atk.frame <= ATTACKS[atk.kind].startup + 2) {
        const orb = ctx.createRadialGradient(30 + ext, shoulderY + 4, 2, 30 + ext, shoulderY + 4, atk.kind === 'super' ? 26 : 16);
        orb.addColorStop(0, '#ffffff');
        orb.addColorStop(0.4, d.accent);
        orb.addColorStop(1, d.main + '00');
        ctx.fillStyle = orb;
        ctx.beginPath();
        ctx.arc(30 + ext, shoulderY + 4, atk.kind === 'super' ? 26 : 16, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (atk && (atk.kind === 'groundflame' || atk.kind === 'flamewave')) {
      // One palm pressed low, driving the fire along the floor.
      const ext = this.attackExtend(atk);
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 6);
      ctx.lineTo(16 + ext * 0.7, shoulderY + 34);
      ctx.stroke();
      glove(18 + ext * 0.7, shoulderY + 34, 8);
    } else if (atk && atk.kind === 'pillarCast') {
      // Both palms raised to call the pillar down.
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 2);
      ctx.lineTo(14, shoulderY - 34);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(2, shoulderY + 6);
      ctx.lineTo(-8, shoulderY - 28);
      ctx.stroke();
      glove(15, shoulderY - 38, 8);
      glove(-9, shoulderY - 32, 8);
    } else if (atk && (atk.kind === 'dragon' || atk.kind === 'flamedp' || atk.kind === 'clawrise')) {
      // Rising fist / claw straight up.
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(16, shoulderY - 42);
      ctx.stroke();
      glove(17, shoulderY - 46, 10);
    } else if (atk && atk.kind === 'throw') {
      if (atk.phase === 'hold') {
        // BUILD 9: GOT HIM — both arms forward, gripping the foe
        // for the whole grab/lift script (the old single reaching
        // arm retracted mid-throw and read as a punch whiff).
        ctx.beginPath();
        ctx.moveTo(4, shoulderY + 4);
        ctx.lineTo(38, shoulderY - 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(2, shoulderY + 8);
        ctx.lineTo(34, shoulderY + 16);
        ctx.stroke();
        glove(40, shoulderY - 2, 9);
        glove(36, shoulderY + 17, 9);
      } else {
        const ext = this.attackExtend(atk);
        ctx.beginPath();
        ctx.moveTo(4, shoulderY + 4);
        ctx.lineTo(16 + ext * 0.8, shoulderY + 6);
        ctx.stroke();
        glove(18 + ext * 0.8, shoulderY + 6, 9);
      }
    } else if (atk && (atk.kind === 'lp' || atk.kind === 'hp' || atk.kind === 'clp' || atk.kind === 'chp' || atk.kind.startsWith('chain'))) {
      const ext = this.attackExtend(atk);
      const low = atk.kind === 'clp' || atk.kind === 'chp';
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(14 + ext, shoulderY + (low ? 22 : 2));
      ctx.stroke();
      glove(16 + ext, shoulderY + (low ? 22 : 2), atk.kind === 'hp' || atk.kind === 'chp' ? 10 : 9);
    } else if (atk && (atk.kind === 'iaidash' || atk.kind === 'phantom' || atk.kind === 'snow')) {
      // Horizontal draw-slash, arm fully committed.
      const ext = this.attackExtend(atk);
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(18 + ext, shoulderY - 2);
      ctx.stroke();
      glove(20 + ext, shoulderY - 2, 8);
    } else if (atk && atk.kind === 'swallow') {
      // Upward arc slash against jump-ins.
      const ext = this.attackExtend(atk);
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(12 + ext * 0.6, shoulderY - 34);
      ctx.stroke();
      glove(13 + ext * 0.6, shoulderY - 38, 8);
    } else if (atk && (atk.kind === 'dashgrab' || atk.kind === 'superrave' || atk.kind === 'supercut')) {
      if (atk.phase === 'cine') {
        // The cinematic: alternating tearing strikes.
        const ext = 30 + Math.sin((atk.cineT || 0) * 1.4) * 16;
        ctx.beginPath();
        ctx.moveTo(4, shoulderY + 4);
        ctx.lineTo(14 + ext, shoulderY - 4);
        ctx.stroke();
        glove(16 + ext, shoulderY - 4, 9);
      } else {
        // Surging forward, arm reaching for the grab.
        ctx.beginPath();
        ctx.moveTo(4, shoulderY + 4);
        ctx.lineTo(30, shoulderY + 2);
        ctx.stroke();
        glove(32, shoulderY + 2, 9);
      }
    } else if (f.state === 'held') {
      // Caught: both arms thrown up, struggling.
      const wob = Math.sin(this.time / 3) * 4;
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(16 + wob, shoulderY - 30);
      ctx.stroke();
      glove(17 + wob, shoulderY - 34, 8);
    } else if (atk) {
      // Kick family: front arm swings back for balance.
      ctx.beginPath();
      ctx.moveTo(0, shoulderY + 4);
      ctx.lineTo(-20, shoulderY + 22);
      ctx.stroke();
    } else if (f.state === 'win') {
      // Fist pump.
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(14, shoulderY - 38);
      ctx.stroke();
      glove(15, shoulderY - 42, 9);
    } else if (d.id === 'yukishiro' && f.state === 'idle' && (this.time % 460) >= 300 && (this.time % 460) < 336) {
      // The frail swordsman coughs into his sleeve.
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(18, shoulderY - 12);
      ctx.lineTo(10, headY + 8);
      ctx.stroke();
      glove(10, headY + 10, 7);
    } else {
      const guardBob = Math.sin(this.time / 18) * 2;
      ctx.beginPath();
      ctx.moveTo(4, shoulderY + 4);
      ctx.lineTo(20, shoulderY - 2 + guardBob);
      ctx.stroke();
      glove(22, shoulderY - 2 + guardBob, 8);
    }

    // Front leg poses.
    ctx.strokeStyle = d.pants;
    ctx.lineWidth = 14;
    if (atk && (atk.kind === 'lk' || atk.kind === 'hk' || atk.kind === 'spin')) {
      const ext = this.attackExtend(atk);
      ctx.beginPath();
      ctx.moveTo(0, hipY);
      ctx.lineTo(26 + ext * 0.55, hipY - 18);
      ctx.lineTo(52 + ext, hipY - 30);
      ctx.stroke();
      ctx.fillStyle = d.dark;
      ctx.beginPath();
      ctx.arc(54 + ext, hipY - 30, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (atk && atk.kind === 'flykick') {
      // The diving kick: front leg spears down-forward, back leg trails.
      ctx.beginPath();
      ctx.moveTo(0, hipY);
      ctx.lineTo(30, hipY + 16);
      ctx.lineTo(58, hipY + 34);
      ctx.stroke();
      ctx.fillStyle = d.dark;
      ctx.beginPath();
      ctx.arc(60, hipY + 35, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (atk && (atk.kind === 'clk' || atk.kind === 'chk')) {
      // Low sweep along the floor.
      const ext = this.attackExtend(atk);
      ctx.beginPath();
      ctx.moveTo(0, hipY + 8);
      ctx.lineTo(30 + ext * 0.5, -16);
      ctx.lineTo(56 + ext, -4);
      ctx.stroke();
      ctx.fillStyle = d.dark;
      ctx.beginPath();
      ctx.arc(58 + ext, -4, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (atk && (atk.kind === 'dragon' || atk.kind === 'flamedp' || atk.kind === 'clawrise' || atk.kind === 'swallow')) {
      // Knee tucked up under the rising body.
      ctx.beginPath();
      ctx.moveTo(0, hipY);
      ctx.lineTo(20, hipY + 6);
      ctx.lineTo(14, hipY + 34);
      ctx.stroke();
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

    // Yukishiro's blade — the roster's only weapon. Drawn long on the
    // slash arts, short on his normal cuts, sheathed at the hip else.
    if (d.weapon === 'sword' && !lying) {
      const slashKinds = ['iaidash', 'phantom', 'snow', 'swallow', 'supercut'];
      ctx.lineCap = 'round';
      if (atk && slashKinds.includes(atk.kind)) {
        const ext = this.attackExtend(atk);
        ctx.strokeStyle = '#dfeeff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(20 + ext, shoulderY - 2);
        ctx.lineTo(74 + ext, shoulderY - 10);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(20 + ext, shoulderY - 2);
        ctx.lineTo(74 + ext, shoulderY - 10);
        ctx.stroke();
        // Slash arc whoosh.
        ctx.strokeStyle = 'rgba(190,233,255,0.5)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(30, shoulderY - 4, 62 + ext * 0.5, -0.5, 0.45);
        ctx.stroke();
      } else if (atk && (atk.kind === 'lp' || atk.kind === 'hp' || atk.kind === 'clp' || atk.kind === 'chp')) {
        const ext = this.attackExtend(atk);
        ctx.strokeStyle = '#dfeeff';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(16 + ext, shoulderY + 2);
        ctx.lineTo(52 + ext, shoulderY - 2);
        ctx.stroke();
      } else if (!atk) {
        // Sheathed katana riding the hip.
        ctx.strokeStyle = '#1d2b4a';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(-8, hipY + 2);
        ctx.lineTo(-30, hipY + 18);
        ctx.stroke();
        ctx.strokeStyle = '#f4f1e8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-8, hipY + 2);
        ctx.lineTo(-15, hipY + 8);
        ctx.stroke();
      }
    }

    // Full-meter aura.
    if (f.meter >= 100 && !lying) {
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

  drawProjectiles(game) {
    const ctx = this.ctx;
    for (const pr of game.projectiles) {
      const d = pr.owner.def;
      if (pr.kind === 'flamewave') {
        // Enshin's dark harrow: a straight orange-red flame FRONT racing
        // along the floor — taller tongues than Genya's violet crawl,
        // all leaning into the run, white-hot at the leading edge.
        // BUILD 6: grown a full size — the visible front now spans
        // ~110px wide and ~95px tall, matching the r-30 hitbox.
        ctx.save();
        ctx.translate(pr.x, GROUND_Y);
        const dir = Math.sign(pr.vx) || 1;
        const flick = Math.sin(this.time / 2.6 + pr.x * 0.06) * 6;
        const gg = ctx.createRadialGradient(dir * 12, -20, 2, 0, -20, 70);
        gg.addColorStop(0, '#ffffff');
        gg.addColorStop(0.3, '#ffc46b');
        gg.addColorStop(0.65, '#ff7a1a');
        gg.addColorStop(1, 'rgba(255,61,0,0)');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.ellipse(0, -20, 54, 44 + flick, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let i = -2; i <= 2; i++) {
          const th = 50 + Math.sin(this.time / 3.4 + i * 1.9) * 13 + (i === 2 ? 10 : 0);
          ctx.fillStyle = i % 2 === 0 ? '#ff3d00' : '#ff7a1a';
          ctx.beginPath();
          ctx.ellipse(i * 16 + dir * 9, -th / 2, 9.5, th / 2, dir * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#fff3c4';
        ctx.beginPath();
        ctx.ellipse(dir * 22, -15, 17, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      if (pr.kind === 'splash') {
        // The Crimson Lotus landing splash: a low, wide fan of flame
        // bursting across the floor where the diving kick came down,
        // fading over its short life. BUILD 7: drawn ~228px wide —
        // the r-110 hitbox it carries (visual == hitbox).
        ctx.save();
        ctx.translate(pr.x, GROUND_Y);
        const fade = Math.min(1, pr.life / 6);
        ctx.globalAlpha = fade;
        const flick = Math.sin(this.time / 2.2 + pr.x * 0.05) * 6;
        const gg = ctx.createRadialGradient(0, -14, 2, 0, -14, 118);
        gg.addColorStop(0, '#ffffff');
        gg.addColorStop(0.3, '#ffc46b');
        gg.addColorStop(0.65, '#ff7a1a');
        gg.addColorStop(1, 'rgba(255,61,0,0)');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.ellipse(0, -14, 114, 42 + flick, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let i = -3; i <= 3; i++) {
          const th = 44 + Math.sin(this.time / 3 + i * 1.7) * 11;
          ctx.fillStyle = i % 2 === 0 ? '#ff3d00' : '#ff7a1a';
          ctx.beginPath();
          ctx.ellipse(i * 26, -th / 2, 10, th / 2, i * 0.09, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }
      if (pr.kind === 'groundflame') {
        // Violet fire crawling along the floor.
        ctx.save();
        ctx.translate(pr.x, GROUND_Y);
        const flick = Math.sin(this.time / 3 + pr.x * 0.05) * 4;
        const gg = ctx.createRadialGradient(0, -14, 2, 0, -14, 46);
        gg.addColorStop(0, '#ffffff');
        gg.addColorStop(0.3, d.accent);
        gg.addColorStop(0.7, d.main);
        gg.addColorStop(1, d.main + '00');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.ellipse(0, -14, 34, 26 + flick, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = d.main;
        for (let i = -2; i <= 2; i++) {
          const th = 22 + Math.sin(this.time / 4 + i * 1.7) * 8;
          ctx.beginPath();
          ctx.ellipse(i * 11, -th / 2, 6, th / 2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }
      if (pr.kind === 'swordwave') {
        // Yukishiro's sword-ki: a pale crescent of force, edge first.
        ctx.save();
        ctx.translate(pr.x, pr.y);
        ctx.scale(Math.sign(pr.vx) || 1, 1);
        const fade = Math.min(1, pr.life / 8);
        ctx.globalAlpha = fade;
        const g = ctx.createRadialGradient(0, 0, 2, 0, 0, pr.r * 1.9);
        g.addColorStop(0, 'rgba(234,247,255,0.5)');
        g.addColorStop(0.6, 'rgba(122,215,255,0.28)');
        g.addColorStop(1, 'rgba(122,215,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, pr.r * 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, pr.r, -1.15, 1.15);
        ctx.stroke();
        ctx.strokeStyle = '#7ad7ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(-4, 0, pr.r * 0.66, -1.05, 1.05);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      if (pr.kind === 'pillar') {
        // Enshin's flame pillar: a roaring column where the foe stood.
        ctx.save();
        const wob = Math.sin(this.time / 2.3) * 7;
        const w = pr.boxW / 2 + wob;
        const grad = ctx.createLinearGradient(pr.x - w, 0, pr.x + w, 0);
        grad.addColorStop(0, 'rgba(255,61,0,0)');
        grad.addColorStop(0.25, 'rgba(255,61,0,0.55)');
        grad.addColorStop(0.5, 'rgba(255,196,107,0.95)');
        grad.addColorStop(0.75, 'rgba(255,122,26,0.55)');
        grad.addColorStop(1, 'rgba(255,61,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(pr.x - w, GROUND_Y - pr.boxH, w * 2, pr.boxH);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillRect(pr.x - 10 + wob * 0.3, GROUND_Y - pr.boxH + 16, 20, pr.boxH - 16);
        ctx.restore();
        continue;
      }
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.rotate(pr.spin);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, pr.r * 1.9);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, d.accent);
      g.addColorStop(0.7, d.main);
      g.addColorStop(1, d.main + '00');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, pr.r * 1.9, 0, Math.PI * 2);
      ctx.fill();
      // Swirling arcs so the shot reads as spinning energy.
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, pr.r * 0.75, i * 2.1, i * 2.1 + 1.6);
        ctx.stroke();
      }
      ctx.restore();
    }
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
    // BUILD 8: a flipped bar anchors on its RIGHT edge (x + w) so the
    // mirror lands inside the caller's slot and drains toward centre;
    // anchoring at x used to draw P2's bar leftward over mid-screen.
    if (flip) { ctx.translate(x + w, y); ctx.scale(-1, 1); }
    else ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, -4, -4, w + 8, 30, 6);
    ctx.fill();
    ctx.fillStyle = '#ffb347';
    const gw = w * Math.max(0, ghost / maxHp);
    ctx.fillRect(2, 2, gw, 18);
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, color);
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.fillRect(2, 2, w * Math.max(0, hp / maxHp), 18);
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
    ctx.fillStyle = 'rgba(10,6,24,0.72)';
    ctx.fillRect(0, 0, VIEW_W, 96);

    this.healthBar(150, 22, 420, p1.hp, p1.maxHp, p1.ghostHp, false, p1.def.main);
    this.healthBar(710, 22, 420, p2.hp, p2.maxHp, p2.ghostHp, true, p2.def.main);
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

    this.meterBar(40, VIEW_H - 34, p1, false);
    this.meterBar(VIEW_W - 40, VIEW_H - 34, p2, true);

    if (p1.combo >= 2) this.comboText(300, 190, p1.combo, p1.def.accent, 'P1');
    if (p2.combo >= 2) this.comboText(980, 190, p2.combo, p2.def.accent, 'P2');

    ctx.font = '13px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.textAlign = 'center';
    ctx.fillText('P1: A/D move · W jump · S crouch · J/K/U/I attacks · hold away to walk back + guard      P2: Arrows · , . / RShift      P pause + move lists      M mute', 640, VIEW_H - 8);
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
    ctx.save();
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = full ? '#ffd23e' : 'rgba(255,255,255,0.65)';
    ctx.textAlign = flip ? 'right' : 'left';
    ctx.fillText(full ? 'SUPER READY — ↓→ + heavy punch!' : 'SUPER', x, y - 8);
    ctx.restore();
  }

  comboText(x, y, n, color, who) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    const pop = 1 + Math.max(0, (10 - (this.time % 12)) / 40);
    ctx.scale(pop, pop);
    ctx.textAlign = 'center';
    ctx.font = 'bold 28px "Arial Black", sans-serif';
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

  centerBanner(main, sub, color, scale = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(640, 330);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.shadowColor = color || '#ff2e88';
    ctx.shadowBlur = 26;
    ctx.font = 'bold 84px "Arial Black", sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.strokeText(main, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(main, 0, 0);
    if (sub) {
      ctx.shadowBlur = 10;
      ctx.font = 'bold 30px "Arial Black", sans-serif';
      ctx.strokeText(sub, 0, 54);
      ctx.fillStyle = '#ffd23e';
      ctx.fillText(sub, 0, 54);
    }
    ctx.restore();
  }
}
