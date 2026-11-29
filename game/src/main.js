// Neon Clash DX — bootstrap: fixed-timestep loop, canvas scaling,
// screenshot staging (?shot=title|select|fight|clash|ko) and a test hook.

import { VIEW_H, VIEW_W } from './config.js';
import { SoundBank } from './audio.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { Fighter } from './fighter.js';
import { fighterById } from './config.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const sound = new SoundBank();
const input = new Input();
const game = new Game(canvas, sound, input);

// Exposed for automated self-tests (never used by the game itself).
window.__game = game;

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') sound.toggleMute();
  if (['Enter', 'Space', 'KeyJ', 'KeyC'].includes(e.code)) sound.unlock();
});
// BUILD 6: mouse support for the menus (match-end results, pause) —
// hover highlights, clicks activate. Coordinates are mapped from the
// displayed canvas into the game's 1280x720 view space.
function toViewCoords(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (VIEW_W / r.width),
    y: (e.clientY - r.top) * (VIEW_H / r.height),
  };
}
canvas.addEventListener('pointermove', (e) => {
  const p = toViewCoords(e);
  game.handlePointer(p.x, p.y, false);
});
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  const p = toViewCoords(e);
  game.handlePointer(p.x, p.y, true);
});

// Deterministic staging for screenshots: ?shot=title|select|fight|clash|ko
function stageShot(shot) {
  if (shot === 'title' || !shot) {
    game.phase = 'title';
    return;
  }
  if (shot === 'select') {
    game.phase = 'select';
    game.sel = { p1: 0, p2: 1, p1Locked: false, p2Locked: false };
    return;
  }
  game.startMatch('sosuke', 'enshin', false);
  game.phase = 'fight';
  game.phaseT = 0;
  game.banner = null;
  game.p1.x = 580;
  game.p2.x = 700;
  game.p1.facing = 1;
  game.p2.facing = -1;
  if (shot === 'fight') {
    game.p1.hp = 78;
    game.p2.hp = 64;
    game.p1.ghostHp = 78;
    game.p2.ghostHp = 64;
    game.p1.meter = 62;
    game.p2.meter = 88;
    game.timer = 43;
    // P1 has just thrown a wave; P2 is caught mid diving-kick.
    game.p1.x = 470;
    game.p2.x = 830;
    game.p1.startAttack('fireball');
    game.p1.attack.frame = 14;
    game.p1.attack.spawned = true;
    game.projectiles.push({
      kind: 'fireball', owner: game.p1, x: 600, y: game.p1.y - 132,
      vx: 7.5, r: 17, life: 200, spin: 2,
      att: game.p1.attackData(), hits: 1, hitCount: 0, lastHitAt: -99,
    });
    game.p2.startAttack('flykick');
    game.p2.attack.frame = 11;
    game.p2.attack.phase = 'fly';
    game.p2.y = 548;
    game.p2.onGround = false;
    game.shotCycle = 'fight';
    game.spawnSparks(700, 540, '#ffb347', 12);
  } else if (shot === 'clash') {
    game.p1.hp = 100;
    game.p2.hp = 90;
    game.p1.ghostHp = 100;
    game.p2.ghostHp = 90;
    game.p1.meter = 100;
    game.p2.meter = 100;
    game.timer = 31;
    // Keep trading blows so the frame is always mid-attack.
    game.clashLoop = true;
    game.p1.startAttack('lp');
    game.p1.attack.frame = 5;
    game.p2.startAttack('hk');
    game.p2.attack.frame = 13;
    game.spawnSparks(640, 530, '#ffffff', 16);
  } else if (shot === 'ko') {
    game.p2.hp = 0;
    game.p2.ghostHp = 0;
    game.p2.ko = true;
    game.p2.state = 'ko';
    game.p2.stateT = 5;
    game.p1.hp = 41;
    game.p1.ghostHp = 41;
    game.p1.state = 'win';
    game.p1.roundsWon = 1;
    game.p2.roundsWon = 0;
    game.timer = 22;
    game.setBanner('K.O.!', 'SOSUKE takes the round', '#ff3b30', 100000);
    game.spawnSparks(720, 560, '#ff4d2e', 24);
    game.fx.ring(720, 560, '#ffd23e');
  }
}

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) {
  // Stage after the first frames so fonts and layout settle.
  setTimeout(() => stageShot(shot), 60);
}

// Fixed 60fps timestep with an accumulator.
let last = performance.now();
let acc = 0;
const STEP = 1000 / 60;
function frame(now) {
  acc += Math.min(100, now - last);
  last = now;
  let guard = 0;
  while (acc >= STEP && guard < 5) {
    game.update();
    input.endFrame();
    acc -= STEP;
    guard++;
  }
  if (guard === 5) acc = 0;
  game.render();
  if (game.phase === 'fight' || game.phase === 'matchEnd') {
    const p1 = game.p1;
    const p2 = game.p2;
    statusEl.textContent = p1 && p2
      ? `${p1.name} ${p1.hp} health, ${p2.name} ${p2.hp} health, round ${game.round}, ${Math.ceil(game.timer)} seconds left`
      : '';
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
