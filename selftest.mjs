// Neon Clash self-test: drives the real game in headless Chromium over CDP
// (Node stdlib only), plays both players with real key events, asserts the
// combat/round flow, and captures the four entry screenshots.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const ENTRY = new URL('.', import.meta.url).pathname;
const SHELL = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const HTTP_PORT = 8137;
const CDP_PORT = 9224;
const SHOTS = `${ENTRY}screenshots/`;

const results = { checks: [], errors: [] };
function check(name, ok, detail) {
  results.checks.push({ name, ok: !!ok, detail: detail ?? '' });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) results.errors.push(name);
}

// ---------- minimal WebSocket client ----------
class Ws {
  constructor(url) {
    const m = url.match(/^ws:\/\/([^:/]+):(\d+)(\/.*)$/);
    this.host = m[1]; this.port = Number(m[2]); this.path = m[3];
    this.buf = Buffer.alloc(0);
    this.pending = new Map();
    this.nextId = 1;
    this.events = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      const key = randomBytes(16).toString('base64');
      this.sock = connect(this.port, this.host, () => {
        this.sock.write(
          `GET ${this.path} HTTP/1.1\r\nHost: ${this.host}:${this.port}\r\n` +
          `Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
      });
      let upgraded = false;
      this.sock.on('data', (chunk) => {
        if (!upgraded) {
          const idx = chunk.indexOf('\r\n\r\n');
          if (idx === -1) return;
          upgraded = true;
          resolve();
          chunk = chunk.slice(idx + 4);
          if (chunk.length === 0) return;
        }
        this.buf = Buffer.concat([this.buf, chunk]);
        this.drain();
      });
      this.sock.on('error', reject);
    });
  }
  drain() {
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (this.buf.length < off + len) return;
      const payload = this.buf.slice(off, off + len);
      this.buf = this.buf.slice(off + len);
      if ((b0 & 0x0f) === 1) {
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            resolve(msg);
          } else if (msg.method) this.events.push(msg);
        } catch { /* ignore */ }
      }
    }
  }
  send(method, params = {}) {
    const id = this.nextId++;
    const data = Buffer.from(JSON.stringify({ id, method, params }), 'utf8');
    const mask = randomBytes(4);
    let header;
    if (data.length < 126) header = Buffer.from([0x81, 0x80 | data.length]);
    else if (data.length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81; header[1] = 0x80 | 126; header.writeUInt16BE(data.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81; header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(data.length), 2);
    }
    const masked = Buffer.from(data);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
    this.sock.write(Buffer.concat([header, mask, masked]));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`CDP timeout ${method}`)); } }, 30000);
    });
  }
  close() { try { this.sock.destroy(); } catch { /* ignore */ } }
}

// ---------- helpers ----------
async function httpJson(url) {
  const r = await fetch(url);
  return r.json();
}
async function evalJs(ws, expr) {
  const r = await ws.send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(`eval failed: ${expr} — ${JSON.stringify(r.result.exceptionDetails).slice(0, 300)}`);
  return r.result?.result?.value;
}
async function shot(ws, name) {
  const r = await ws.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  const buf = Buffer.from(r.result.data, 'base64');
  writeFileSync(`${SHOTS}${name}`, buf);
  console.log(`shot ${name} (${(buf.length / 1024).toFixed(0)} KiB)`);
  return buf.length;
}
async function key(ws, type, code, keyName) {
  await ws.send('Input.dispatchKeyEvent', { type, code, key: keyName, windowsVirtualKeyCode: 0 });
}
async function tap(ws, code, keyName, holdMs = 70) {
  await key(ws, 'keyDown', code, keyName);
  await sleep(holdMs);
  await key(ws, 'keyUp', code, keyName);
  await sleep(40);
}
async function hold(ws, code, keyName, ms) {
  await key(ws, 'keyDown', code, keyName);
  await sleep(ms);
  await key(ws, 'keyUp', code, keyName);
}

// ---------- main ----------
const server = spawn('python3', ['-m', 'http.server', String(HTTP_PORT), '--directory', `${ENTRY}game`], { stdio: 'ignore' });
const chrome = spawn(SHELL, [
  `--remote-debugging-port=${CDP_PORT}`, '--headless', '--no-sandbox',
  '--window-size=1280,720', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

let ws;
try {
  await sleep(1500);
  let targets;
  for (let i = 0; i < 20; i++) {
    try { targets = await httpJson(`http://127.0.0.1:${CDP_PORT}/json/list`); break; }
    catch { await sleep(500); }
  }
  const page = targets.find((t) => t.type === 'page');
  ws = new Ws(page.webSocketDebuggerUrl);
  await ws.connect();
  await ws.send('Page.enable');
  await ws.send('Runtime.enable');
  const consoleErrors = [];
  const origPush = ws.events.push.bind(ws.events);
  // Poll collected events for console errors after each step instead.

  const nav = async (path) => {
    await ws.send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/${path}` });
    await sleep(1800);
  };
  const gameState = async () => evalJs(ws, `(() => { const g = window.__game; if (!g) return null; return { phase: g.phase, round: g.round, timer: Math.ceil(g.timer), p1hp: g.p1 ? g.p1.hp : null, p2hp: g.p2 ? g.p2.hp : null, p1x: g.p1 ? Math.round(g.p1.x) : null, p2x: g.p2 ? Math.round(g.p2.x) : null }; })()`);
  const canvasVaried = async () => evalJs(ws, `(() => { const c = document.getElementById('game'); const x = c.getContext('2d'); const d = x.getImageData(0, 0, 1280, 720).data; const seen = new Set(); for (let i = 0; i < d.length; i += 4013 * 4) { seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); if (seen.size > 40) return true; } return false; })()`);

  // 1. Title screen renders, no errors.
  await nav('index.html?shot=title');
  let st = await gameState();
  check('title phase', st && st.phase === 'title', JSON.stringify(st));
  check('title canvas is drawn (not blank)', await canvasVaried());
  await shot(ws, '4-title.jpg');

  // 2. Character select renders.
  await nav('index.html?shot=select');
  st = await gameState();
  check('select phase', st && st.phase === 'select', JSON.stringify(st));
  check('select canvas is drawn', await canvasVaried());
  await shot(ws, '3-select.jpg');
  // Move P1's cursor to the fourth fighter to eyeball the full roster
  // and the move-list panels. (BUILD 4: no file is written — the entry
  // may hold exactly 4 screenshots, see shots.json.)
  await tap(ws, 'KeyD', 'd'); await tap(ws, 'KeyD', 'd'); await tap(ws, 'KeyD', 'd');
  await sleep(350);

  // 3. Real play: Enter -> select -> lock both -> fight.
  await nav('index.html');
  await tap(ws, 'Enter', 'Enter');
  await sleep(400);
  st = await gameState();
  check('Enter opens select', st && st.phase === 'select', JSON.stringify(st));
  await tap(ws, 'KeyJ', 'j'); // P1 locks Sosuke (light punch)
  await sleep(200);
  await tap(ws, 'Numpad1', '1'); // P2 locks Enshin
  await sleep(2600); // intro runs ~100 frames
  st = await gameState();
  check('fight phase starts', st && st.phase === 'fight', JSON.stringify(st));
  check('timer counts down from 60', st && st.timer <= 60 && st.timer >= 55, `timer=${st?.timer}`);

  // 3b. BUILD 8 HUD geometry: both fighters at the same hp/ghost
  // FRACTIONS of their maxHp, so the bars' bright pixels (fill + ghost
  // trail) must mirror about the screen centre (640). Regression guard
  // for the flipped-bar anchor bug: healthBar used to do
  // translate(x)+scale(-1,1) for P2, drawing the bar leftward from 710
  // across the middle of the screen (290-710) while P2's real slot
  // (710-1130) sat empty — the asymmetry the user caught from a
  // screenshot after seven builds of numeric-only tests.
  {
    await evalJs(ws, `(() => { const g = window.__game; g.p1.hp = g.p1.maxHp * 0.6; g.p1.ghostHp = g.p1.maxHp * 0.85; g.p2.hp = g.p2.maxHp * 0.6; g.p2.ghostHp = g.p2.maxHp * 0.85; return true; })()`);
    await sleep(150);
    const geo = await evalJs(ws, `(() => {
      const x2 = document.getElementById('game').getContext('2d');
      const d = x2.getImageData(0, 20, 1280, 26).data;
      const bright = new Set();
      for (let row = 0; row < 26; row++) {
        for (let px = 100; px < 1180; px++) {
          const i = (row * 1280 + px) * 4;
          if (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] > 100) bright.add(px);
        }
      }
      const span = (a, b) => { const v = [...bright].filter((n) => n >= a && n <= b); return v.length ? [Math.min(...v), Math.max(...v)] : null; };
      const gap = [...bright].filter((n) => (n >= 578 && n < 600) || (n > 680 && n <= 704)).length;
      return { left: span(146, 574), right: span(706, 1134), gap };
    })()`);
    check('B8 HUD: both bars render bright fill at equal hp/ghost fractions', !!(geo && geo.left && geo.right), JSON.stringify(geo));
    check('B8 HUD: P2 bar sits in its own slot (reaches the right edge, starts left of 800)',
      !!(geo && geo.right && geo.right[1] >= 1100 && geo.right[0] <= 800), JSON.stringify(geo && geo.right));
    check('B8 HUD: bars mirror about screen centre, zero bright pixels in the gap',
      !!(geo && geo.left && geo.right && geo.gap === 0
        && Math.abs(geo.left[0] - (1279 - geo.right[1])) <= 3
        && Math.abs(geo.left[1] - (1279 - geo.right[0])) <= 3),
      JSON.stringify(geo));
    await evalJs(ws, `(() => { const g = window.__game; g.p1.hp = g.p1.maxHp; g.p1.ghostHp = g.p1.maxHp; g.p2.hp = g.p2.maxHp; g.p2.ghostHp = g.p2.maxHp; return true; })()`);
  }

  // 4. Movement: P1 walks right toward P2.
  const xBefore = (await gameState()).p1x;
  await hold(ws, 'KeyD', 'd', 900);
  const xAfter = (await gameState()).p1x;
  check('P1 walks right (WASD)', xAfter > xBefore + 50, `${xBefore} -> ${xAfter}`);

  // 4b. BUILD 3 backward fix: holding away must WALK backward (BUILD 2
  // froze the fighter in a guard stance). Both players, full course.
  {
    await evalJs(ws, `(() => { const g = window.__game; g.p1.x = 500; g.p2.x = 760; return true; })()`);
    const bx1 = (await gameState()).p1x;
    await key(ws, 'keyDown', 'KeyA', 'a');
    await sleep(300);
    const p1StateMid = await evalJs(ws, `window.__game.p1.state`);
    await sleep(450);
    await key(ws, 'keyUp', 'KeyA', 'a');
    const bx2 = (await gameState()).p1x;
    check('P1 walks backward while holding away (no freeze)', bx2 < bx1 - 70 && p1StateMid === 'walk', `${bx1} -> ${bx2}, state=${p1StateMid}`);
    const bx3 = (await gameState()).p2x;
    await key(ws, 'keyDown', 'ArrowRight', 'ArrowRight');
    await sleep(300);
    const p2StateMid = await evalJs(ws, `window.__game.p2.state`);
    await sleep(450);
    await key(ws, 'keyUp', 'ArrowRight', 'ArrowRight');
    const bx4 = (await gameState()).p2x;
    check('P2 walks backward while holding away (no freeze)', bx4 > bx3 + 70 && p2StateMid === 'walk', `${bx3} -> ${bx4}, state=${p2StateMid}`);
  }

  // 5. Combat: close in and punch until P2 loses health.
  let hpBefore = (await gameState()).p2hp;
  for (let i = 0; i < 14; i++) {
    const s = await gameState();
    if (s.p2hp < hpBefore) break;
    // Step closer if out of range, then punch.
    if (Math.abs(s.p2x - s.p1x) > 130) await hold(ws, 'KeyD', 'd', 250);
    await tap(ws, 'KeyJ', 'j', 60);
    await sleep(450);
  }
  const hpAfter = (await gameState()).p2hp;
  check('punch lands and damages P2', hpAfter < hpBefore, `${hpBefore} -> ${hpAfter}`);
  await shot(ws, '1-fight.jpg');

  // 6. Guard: P2 holds away from P1 (walking back AND guarding, the
  // BUILD 3 model), P1 keeps stepping in and punching with light punch
  // (zero chip) — P2 must not lose health.
  await evalJs(ws, `(() => { const g = window.__game; g.p2.x = Math.min(1180, g.p1.x + 128); g.p2.state = 'idle'; g.p2.attack = null; return true; })()`);
  const blockBefore = (await gameState()).p2hp;
  await key(ws, 'keyDown', 'ArrowRight', 'ArrowRight');
  for (let i = 0; i < 3; i++) {
    await hold(ws, 'KeyD', 'd', 150);
    await tap(ws, 'KeyJ', 'j', 60);
    await sleep(400);
  }
  await key(ws, 'keyUp', 'ArrowRight', 'ArrowRight');
  const blockAfter = (await gameState()).p2hp;
  check('guard (hold away) absorbs light punches', blockBefore - blockAfter <= 1, `${blockBefore} -> ${blockAfter}`);

  // --- DX mechanics: command motions, specials, throw, super, hitstop ---
  const poll = async (expr, ms = 2000, step = 55) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = await evalJs(ws, expr);
      if (v) return v;
      await sleep(step);
    }
    return null;
  };
  const waitIdle = async (who) => poll(`window.__game.${who}.state === 'idle'`, 4000);
  const setP2 = async (dx) => evalJs(ws, `(() => { const g = window.__game; g.p2.x = Math.min(1180, g.p1.x + ${dx}); g.p2.state = 'idle'; g.p2.attack = null; g.p2.vx = 0; return true; })()`);
  const qcfKeys = async () => {
    await key(ws, 'keyDown', 'KeyS', 's'); await sleep(95);
    await key(ws, 'keyDown', 'KeyD', 'd'); await sleep(95);
    await key(ws, 'keyUp', 'KeyS', 's'); await sleep(55);
  };

  // 6a. Quarter-circle-forward + punch throws a projectile that hits.
  await waitIdle('p1');
  await setP2(340);
  const fbHp0 = (await gameState()).p2hp;
  await qcfKeys();
  await tap(ws, 'KeyJ', 'j', 55);
  await key(ws, 'keyUp', 'KeyD', 'd');
  const fbSpawn = await poll(`window.__game.projectiles.length > 0 || (window.__game.p1.attack && window.__game.p1.attack.kind === 'fireball')`, 1600);
  check('QCF + punch throws a projectile (command motion)', !!fbSpawn);
  const fbHit = await poll(`window.__game.p2.hp < ${fbHp0}`, 2600);
  check('projectile travels and damages P2', !!fbHit, `${fbHp0} -> ${(await gameState()).p2hp}`);

  // 6b. Forward-down-down-forward + punch is the rising uppercut.
  await waitIdle('p1');
  await tap(ws, 'KeyD', 'd', 55);
  await key(ws, 'keyDown', 'KeyS', 's'); await sleep(85);
  await key(ws, 'keyDown', 'KeyD', 'd'); await sleep(85);
  await tap(ws, 'KeyJ', 'j', 55);
  await key(ws, 'keyUp', 'KeyD', 'd');
  await key(ws, 'keyUp', 'KeyS', 's');
  const dpSeen = await poll(`window.__game.p1.attack && window.__game.p1.attack.kind === 'dragon'`, 1400);
  check('F,D,DF + punch performs the rising uppercut', !!dpSeen);

  // 6c. Crouching heavy kick is a sweep that knocks P2 down hard.
  await waitIdle('p1');
  await waitIdle('p2');
  await setP2(128);
  const swHp0 = (await gameState()).p2hp;
  await key(ws, 'keyDown', 'KeyS', 's');
  await tap(ws, 'KeyI', 'i', 60);
  await key(ws, 'keyUp', 'KeyS', 's');
  const swept = await poll(`window.__game.p2.state === 'down'`, 1800);
  check('crouch heavy kick sweeps P2 into a hard knockdown', !!swept && (await gameState()).p2hp < swHp0, `hp ${swHp0} -> ${(await gameState()).p2hp}`);

  // 6d. Light punch + light kick together at point blank throws.
  await waitIdle('p1');
  await waitIdle('p2');
  let thrown = false;
  for (let attempt = 0; attempt < 3 && !thrown; attempt++) {
    await setP2(84);
    const thHp0 = (await gameState()).p2hp;
    await key(ws, 'keyDown', 'KeyJ', 'j');
    await key(ws, 'keyDown', 'KeyK', 'k');
    await sleep(75);
    await key(ws, 'keyUp', 'KeyJ', 'j');
    await key(ws, 'keyUp', 'KeyK', 'k');
    thrown = !!(await poll(`window.__game.p2.hp <= ${thHp0} - 8`, 1300));
    if (!thrown) await waitIdle('p1');
  }
  check('LP + LK at point blank throws P2', thrown);

  // 6e. Full meter: QCF + heavy punch fires the super projectile.
  await waitIdle('p1');
  await waitIdle('p2');
  await evalJs(ws, `window.__game.p1.meter = 100;`);
  await setP2(360);
  await qcfKeys();
  await tap(ws, 'KeyU', 'u', 55);
  await key(ws, 'keyUp', 'KeyD', 'd');
  const supSeen = await poll(`(window.__game.p1.attack && window.__game.p1.attack.kind === 'super') || window.__game.projectiles.some((p) => p.kind === 'super')`, 1600);
  check('full meter QCF + heavy punch fires the SUPER', !!supSeen);
  check('super consumes the meter', await poll(`window.__game.p1.meter < 100`, 800) !== null);

  // 6f. Hitstop: a landed heavy punch freezes the fight for a few frames.
  await waitIdle('p1');
  await waitIdle('p2');
  await evalJs(ws, `(() => { const g = window.__game; g.p2.hp = 90; g.p2.ghostHp = 90; return true; })()`);
  await setP2(122);
  await tap(ws, 'KeyU', 'u', 55);
  let froze = false;
  for (let i = 0; i < 30 && !froze; i++) {
    froze = (await evalJs(ws, `window.__game.hitstop`)) > 0;
    if (!froze) await sleep(12);
  }
  check('landed blows trigger hitstop freeze frames', froze);

  // --- BUILD 3: cyclone travel, the full roster's arts, pause, BGM ---
  // 6g. Cyclone kick (QCB + light kick): the whole body must leave the
  // ground and TRAVEL — measure start/end x and the airborne dip.
  await waitIdle('p1');
  await waitIdle('p2');
  await evalJs(ws, `(() => { const g = window.__game; g.p1.x = 320; g.p2.x = 1100; g.p1.state = 'idle'; g.p2.state = 'idle'; return true; })()`);
  await sleep(120);
  const spinX0 = (await gameState()).p1x;
  await key(ws, 'keyDown', 'KeyS', 's'); await sleep(95);
  await key(ws, 'keyDown', 'KeyA', 'a'); await sleep(95);
  await key(ws, 'keyUp', 'KeyS', 's'); await sleep(55);
  await tap(ws, 'KeyK', 'k', 55);
  await key(ws, 'keyUp', 'KeyA', 'a');
  const spinSeen = await poll(`window.__game.p1.attack && window.__game.p1.attack.kind === 'spin'`, 1500);
  check('QCB + kick performs the cyclone kick', !!spinSeen);
  let spinMinY = 622;
  let spinMaxX = spinX0;
  for (let i = 0; i < 60; i++) {
    const s = await evalJs(ws, `(() => { const p = window.__game.p1; return { x: Math.round(p.x), y: Math.round(p.y), atk: p.attack ? p.attack.kind : null }; })()`);
    if (s.atk !== 'spin' && i > 4) break;
    if (s.y < spinMinY) spinMinY = s.y;
    if (s.x > spinMaxX) spinMaxX = s.x;
    await sleep(40);
  }
  check('cyclone kick travels with the whole body (>=200px)', spinMaxX - spinX0 >= 200, `${spinX0} -> ${spinMaxX} (${spinMaxX - spinX0}px)`);
  check('cyclone kick leaves the ground while travelling', spinMinY <= 622 - 30, `minY=${spinMinY}`);

  // 6h. Every fighter's own arts through the move slots, driven
  // through the real trySpecials path; supers must fire the freeze.
  const ROSTER = {
    sosuke: { qcfP: 'fireball', dpP: 'dragon', qcbK: 'spin', superKind: 'super' },
    enshin: { qcfP: 'chainF1', dpP: 'flamedp', qcbK: 'flykick', qcbP: 'flamewave', superKind: 'pillarCast' },
    genya: { qcfP: 'groundflame', dpP: 'clawrise', qcbP: 'chainC1', qcfK: 'dashgrab', superKind: 'superrave' },
    yukishiro: { qcfP: 'iaidash', dpP: 'swallow', qcbK: 'phantom', qcbP: 'snow', superKind: 'supercut' },
  };
  for (const [fid, slots] of Object.entries(ROSTER)) {
    await evalJs(ws, `(() => { const g = window.__game; g.startMatch('${fid}', 'sosuke', false); g.phase = 'fight'; g.phaseT = 0; g.banner = null; return true; })()`);
    await sleep(150);
    for (const [slot, kind] of Object.entries(slots)) {
      const got = await evalJs(ws, `(() => { const g = window.__game; const p = g.p1; p.attack = null; p.state = 'idle'; p.meter = 100; p.x = 400; const ctl = { left: false, right: false, up: false, down: false, jumpPressed: false, lpPressed: false, lkPressed: false, hpPressed: false, hkPressed: false, history: [], frame: g.time, special: '${slot}' }; const ok = p.trySpecials(ctl, g.fx); return { ok, kind: p.attack ? p.attack.kind : null, freeze: g.freezeT }; })()`);
      check(`${fid} slot ${slot} -> ${kind}`, got && got.ok && got.kind === kind, JSON.stringify(got));
      if (slot === 'superKind') {
        check(`${fid} super triggers the freeze演出`, got && got.freeze > 0, `freezeT=${got?.freeze}`);
      }
    }
  }

  // 6i. Pause: P freezes the fight and shows both move lists.
  await evalJs(ws, `(() => { const g = window.__game; g.startMatch('sosuke', 'enshin', false); g.phase = 'fight'; g.phaseT = 0; g.banner = null; return true; })()`);
  await sleep(200);
  await tap(ws, 'KeyP', 'p', 60);
  const pausedOn = await poll(`window.__game.paused === true`, 1200);
  check('P pauses the fight', !!pausedOn);
  await sleep(300); // the resume tap must clear the 8-frame toggle latch
  await tap(ws, 'KeyP', 'p', 60);
  const pausedOff = await poll(`window.__game.paused === false`, 1200);
  check('P resumes the fight', !!pausedOff);

  // 6j. BGM: the battle loop is running during a fight.
  const bgm = await poll(`window.__game.sound.bgmTrack === 'battle'`, 1500);
  check('battle BGM loop is playing in fight', !!bgm, `bgmTrack=${await evalJs(ws, `window.__game.sound.bgmTrack`)}`);

  // --- BUILD 4: input forgiveness, knockback law, sword-ki, projectile
  // swats, reworked supers, the punish law, Yukishiro's buffs ---
  const freshMatch = async (a, b, ax = 420, bx = 900) => {
    await evalJs(ws, `(() => { const g = window.__game; g.startMatch('${a}', '${b}', false); g.phase = 'fight'; g.phaseT = 0; g.banner = null; g.p1.x = ${ax}; g.p2.x = ${bx}; return true; })()`);
    await sleep(200);
    await waitIdle('p1');
  };
  const watchKinds = async (ms) => {
    const seen = []; const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const k = await evalJs(ws, `window.__game.p1.attack ? window.__game.p1.attack.kind : null`);
      if (k && seen[seen.length - 1] !== k) seen.push(k);
      await sleep(24);
    }
    return seen;
  };
  const releaseP1Dirs = async () => { for (const [c, k] of [['KeyS', 's'], ['KeyD', 'd'], ['KeyA', 'a']]) await key(ws, 'keyUp', c, k); };
  const qcfKeysB4 = async (legMs, gapMs) => { await key(ws, 'keyDown', 'KeyS', 's'); await sleep(legMs); await key(ws, 'keyDown', 'KeyD', 'd'); await sleep(legMs); await key(ws, 'keyUp', 'KeyS', 's'); await sleep(gapMs); };
  const qcbKeysB4 = async (legMs, gapMs) => { await key(ws, 'keyDown', 'KeyS', 's'); await sleep(legMs); await key(ws, 'keyDown', 'KeyA', 'a'); await sleep(legMs); await key(ws, 'keyUp', 'KeyS', 's'); await sleep(gapMs); };

  // B4-1. Enshin's arts with REAL keys at human speeds — the exact
  // inputs that failed on BUILD 3 (slow rolls, the rolled dragon
  // punch, a late rekka re-press).
  await freshMatch('enshin', 'sosuke', 420, 900);
  { const wp = watchKinds(1800); await qcfKeysB4(170, 90); await tap(ws, 'KeyJ', 'j'); await releaseP1Dirs(); const seen = await wp;
    check('B6 enshin QCF+P at human (slow) speed -> flame chain (the 02 layout: the rekka is home)', seen.includes('chainF1'), JSON.stringify(seen)); }
  await freshMatch('enshin', 'sosuke', 420, 900);
  { const wp = watchKinds(1800); await qcbKeysB4(170, 90); await tap(ws, 'KeyJ', 'j'); await releaseP1Dirs(); const seen = await wp;
    check('B6 enshin QCB+P at human (slow) speed -> dark flame wave (moved, feel intact)', seen.includes('flamewave'), JSON.stringify(seen)); }
  await freshMatch('enshin', 'sosuke', 420, 900);
  { const wp = watchKinds(1800); await key(ws, 'keyDown', 'KeyD', 'd'); await sleep(110); await key(ws, 'keyDown', 'KeyS', 's'); await sleep(130); await tap(ws, 'KeyJ', 'j'); await releaseP1Dirs(); const seen = await wp;
    check('B4 enshin DP+P keyboard ROLL (hold F, roll to DF) -> flame rise', seen.includes('flamedp'), JSON.stringify(seen)); }
  await freshMatch('enshin', 'sosuke', 420, 900);
  { const wp = watchKinds(1800); await qcbKeysB4(170, 90); await tap(ws, 'KeyK', 'k'); await releaseP1Dirs(); const seen = await wp;
    check('B4 enshin QCB+K at human (slow) speed -> crimson lotus', seen.includes('flykick'), JSON.stringify(seen)); }
  await freshMatch('enshin', 'sosuke', 420, 560);
  { const wp = watchKinds(2600); await qcfKeysB4(95, 55); await tap(ws, 'KeyJ', 'j'); await releaseP1Dirs();
    await poll(`window.__game.p1.attack && window.__game.p1.attack.kind === 'chainF1'`, 1200);
    await sleep(300); await tap(ws, 'KeyJ', 'j'); await sleep(280); await tap(ws, 'KeyJ', 'j'); const seen = await wp;
    check('B6 enshin rekka (back on QCF+P) chains on a LATE re-press (input buffer)', seen.includes('chainF2') && seen.includes('chainF3'), JSON.stringify(seen)); }

  // B6-0. The same two motions from the P2 seat, at human speed:
  // Enshin on the right faces LEFT, so his quarter-circle forward is
  // down-then-LEFT and his quarter-circle back is down-then-RIGHT.
  // (The BUILD 5 complaint was filed from real two-player inputs —
  // both seats get verified, not just P1's.)
  const watchKindsP2 = async (ms) => {
    const seen = []; const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const k = await evalJs(ws, `window.__game.p2.attack ? window.__game.p2.attack.kind : null`);
      if (k && seen[seen.length - 1] !== k) seen.push(k);
      await sleep(24);
    }
    return seen;
  };
  const releaseP2Dirs = async () => { for (const c of ['ArrowDown', 'ArrowLeft', 'ArrowRight']) await key(ws, 'keyUp', c, c); };
  await freshMatch('sosuke', 'enshin', 300, 880);
  { const wp = watchKindsP2(1800);
    await key(ws, 'keyDown', 'ArrowDown', 'ArrowDown'); await sleep(170);
    await key(ws, 'keyDown', 'ArrowLeft', 'ArrowLeft'); await sleep(170);
    await key(ws, 'keyUp', 'ArrowDown', 'ArrowDown'); await sleep(90);
    await tap(ws, 'Comma', ',', 55); await releaseP2Dirs(); const seen = await wp;
    check('B6 enshin P2-seat slow QCF+P (down, toward) -> flame chain', seen.includes('chainF1'), JSON.stringify(seen)); }
  await freshMatch('sosuke', 'enshin', 300, 880);
  { const wp = watchKindsP2(1800);
    await key(ws, 'keyDown', 'ArrowDown', 'ArrowDown'); await sleep(170);
    await key(ws, 'keyDown', 'ArrowRight', 'ArrowRight'); await sleep(170);
    await key(ws, 'keyUp', 'ArrowDown', 'ArrowDown'); await sleep(90);
    await tap(ws, 'Comma', ',', 55); await releaseP2Dirs(); const seen = await wp;
    check('B6 enshin P2-seat slow QCB+P (down, away) -> dark flame wave', seen.includes('flamewave'), JSON.stringify(seen)); }

  // B5-1. The dark flame wave itself, with REAL keys at long range:
  // the light wave crawls, the heavy wave tears, both visibly cross
  // the stage (the BUILD 4 complaint: QCF+P at range was an empty
  // punch swinging at air). BUILD 6: the wave rides QCB+P now.
  const castWaveB5 = async (heavy) => {
    await freshMatch('enshin', 'sosuke', 300, 1150);
    await qcbKeysB4(95, 55);
    await tap(ws, heavy ? 'KeyU' : 'KeyJ', heavy ? 'u' : 'j');
    await releaseP1Dirs();
    let w0 = null;
    { const t0 = Date.now();
      while (Date.now() - t0 < 1500 && !w0) {
        const s = await evalJs(ws, `(() => { const p = window.__game.projectiles.find((q) => q.kind === 'flamewave'); return p ? { x: Math.round(p.x), vx: Math.round(p.vx * 10) / 10 } : null; })()`);
        if (s) w0 = s; else await sleep(20);
      } }
    let maxX = w0 ? w0.x : 0;
    { const t0 = Date.now();
      while (Date.now() - t0 < 1700) {
        const s = await evalJs(ws, `(() => { const p = window.__game.projectiles.find((q) => q.kind === 'flamewave'); return p ? Math.round(p.x) : null; })()`);
        if (s === null) break;
        if (s > maxX) maxX = s;
        await sleep(20);
      } }
    return { w0, travel: w0 ? maxX - w0.x : 0 };
  };
  const waveL = await castWaveB5(false);
  check('B6 enshin QCB+LP (real keys, long range) sends a ground flame wave >= 300px', !!waveL.w0 && waveL.travel >= 300, JSON.stringify(waveL));
  const waveH = await castWaveB5(true);
  check('B6 enshin QCB+HP wave flies FASTER than the light wave', !!waveH.w0 && !!waveL.w0 && Math.abs(waveH.w0.vx) > Math.abs(waveL.w0.vx), `L vx=${waveL.w0?.vx} H vx=${waveH.w0?.vx}`);
  { const rNow = await evalJs(ws, `(() => { const g = window.__game; g.p1.x = 300; g.p2.x = 1150; g.p1.startAttack('flamewave'); return true; })()`);
    const rSeen = await poll(`window.__game.projectiles.some((p) => p.kind === 'flamewave' && p.r === 30)`, 1200);
    check('B6 flame wave hitbox radius is 30', !!rSeen, `started=${rNow}`); }

  // B5-2. The flame wave is an ordinary shot: a weapon strike swats
  // it (regression guard for the BUILD 4 swat law). It crawls on the
  // floor, so the swat is a CROUCHING cut — a standing slash passes
  // over it (checked: the standing box spans y 454-502, the wave
  // y 565-625 (BUILD 6: r 30); the crouch cut spans 548-590 and connects).
  await freshMatch('yukishiro', 'enshin', 560, 320);
  await evalJs(ws, `window.__game.p2.startAttack('flamewave');`);
  await key(ws, 'keyDown', 'KeyS', 's');
  { let triggered = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 2600) {
      const s = await evalJs(ws, `(() => { const g = window.__game; const p = g.projectiles.find((q) => q.kind === 'flamewave'); return { x: p ? Math.round(p.x) : null, hp: g.p1.hp }; })()`);
      if (!triggered && s.x !== null && s.x >= 385) { await tap(ws, 'KeyJ', 'j', 50); triggered = true; }
      if (triggered && s.x === null) break;
      if (s.hp < 93) break;
      await sleep(16);
    } }
  await key(ws, 'keyUp', 'KeyS', 's');
  const waveSwat = await evalJs(ws, `(() => { const g = window.__game; return { hp: g.p1.hp, n: g.projectiles.length }; })()`);
  check('B5 the dark flame wave can be swatted away by a crouching sword cut', waveSwat.hp === 93 && waveSwat.n === 0, JSON.stringify(waveSwat));

  // B4-2. Yaksha Rise wears violet flame; the Nightrunner Seize ends
  // by shoving the foe flying while Genya steps in.
  await freshMatch('genya', 'sosuke', 420, 900);
  await evalJs(ws, `window.__game.p1.startAttack('clawrise');`);
  let purpleTrail = false;
  { const t0 = Date.now();
    while (Date.now() - t0 < 1500 && !purpleTrail) {
      purpleTrail = !!(await evalJs(ws, `window.__game.particles.some((p) => p.color === '#9b30ff')`));
      if (!purpleTrail) await sleep(30);
    } }
  check('B4 Yaksha Rise drags a tail of violet flame', purpleTrail);

  await freshMatch('genya', 'sosuke', 420, 640);
  await evalJs(ws, `window.__game.p1.startAttack('dashgrab');`);
  const grabHeld = await poll(`window.__game.p2.state === 'held'`, 1500);
  check('B4 nightrunner seize connects and holds', !!grabHeld);
  const grabInfo = await evalJs(ws, `(() => { const g = window.__game; return { ax: Math.round(g.p1.x), dx: Math.round(g.p2.x) }; })()`);
  let grabRelease = null;
  { const t0 = Date.now();
    while (Date.now() - t0 < 1600 && !grabRelease) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return { st: g.p2.state, air: !g.p2.onGround, vx: Math.round(g.p2.vx * 10) / 10 }; })()`);
      if (s.st === 'hit' && s.air && s.vx > 0) grabRelease = s;
      if (!grabRelease) await sleep(25);
    } }
  check('B4 seize release SHOVES the foe flying away (airborne, +vx)', !!grabRelease, JSON.stringify(grabRelease));
  await sleep(700);
  const grabAfter = await evalJs(ws, `(() => { const g = window.__game; return { dx: Math.round(g.p2.x), ax: Math.round(g.p1.x), hp: g.p2.hp }; })()`);
  check('B4 seize: foe lands far ahead, Genya stepped in, 15 damage', grabAfter.dx > grabInfo.dx + 55 && grabAfter.ax >= grabInfo.ax + 20 && grabAfter.hp === 85, JSON.stringify({ grabInfo, grabAfter }));

  // B4-3. Sword-ki: the iaido cut, the first snow cut and the swallow
  // all throw a visible wave; the iaido wave travels.
  await freshMatch('yukishiro', 'sosuke', 420, 1150);
  await evalJs(ws, `window.__game.p1.startAttack('iaidash');`);
  let wave0 = null;
  { const t0 = Date.now();
    while (Date.now() - t0 < 1200 && !wave0) {
      const s = await evalJs(ws, `(() => { const p = window.__game.projectiles.find((q) => q.kind === 'swordwave'); return p ? { x: Math.round(p.x) } : null; })()`);
      if (s) wave0 = s; else await sleep(20);
    } }
  check('B4 crescent moon throws a sword-ki wave', !!wave0, JSON.stringify(wave0));
  let waveMaxX = wave0 ? wave0.x : 0;
  { const t0 = Date.now();
    while (Date.now() - t0 < 900) {
      const s = await evalJs(ws, `(() => { const p = window.__game.projectiles.find((q) => q.kind === 'swordwave'); return p ? Math.round(p.x) : null; })()`);
      if (s === null) break;
      if (s > waveMaxX) waveMaxX = s;
      await sleep(20);
    } }
  check('B4 sword-ki wave flies >= 150px before fading', !!wave0 && waveMaxX - wave0.x >= 150, `${wave0?.x} -> ${waveMaxX}`);
  await freshMatch('yukishiro', 'sosuke', 420, 1150);
  await evalJs(ws, `window.__game.p1.startAttack('snow');`);
  check('B4 fine snow: first cut throws a sword-ki wave', !!(await poll(`window.__game.projectiles.some((p) => p.kind === 'swordwave')`, 1200)));
  await freshMatch('yukishiro', 'sosuke', 420, 1150);
  await evalJs(ws, `window.__game.p1.startAttack('swallow');`);
  check('B4 swallow return throws a RISING sword-ki arc', !!(await poll(`window.__game.projectiles.some((p) => p.kind === 'swordwave' && p.vy < 0)`, 1200)));

  // B4-4. Projectile swats: weapon/element strikes knock shots out of
  // the air; a bare fist (light punch) cannot.
  const swatSetup = async (defId) => {
    await freshMatch(defId, 'sosuke', 760, 320);
    await evalJs(ws, `window.__game.p2.startAttack('fireball');`);
    await poll(`window.__game.projectiles.length > 0`, 1200);
  };
  const swatRun = async (defId, triggerDist, code, keyName, maxHp) => {
    await swatSetup(defId);
    let triggered = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 2600) {
      const s = await evalJs(ws, `(() => { const g = window.__game; const p = g.projectiles.find((q) => q.kind === 'fireball'); return { x: p ? Math.round(p.x) : null, hp: g.p1.hp }; })()`);
      if (!triggered && s.x !== null && s.x >= 760 - triggerDist) { await tap(ws, code, keyName, 50); triggered = true; }
      if (triggered && s.x === null) break;
      if (s.hp < maxHp) break;
      await sleep(20);
    }
    return evalJs(ws, `(() => { const g = window.__game; return { hp: g.p1.hp, n: g.projectiles.length, triggered: ${triggered} }; })()`);
  };
  const swatYuki = await swatRun('yukishiro', 150, 'KeyU', 'u', 93);
  check('B4 yukishiro sword strike swats the fireball mid-flight, unharmed', swatYuki.hp === 93 && swatYuki.n === 0, JSON.stringify(swatYuki));
  const swatEnshin = await swatRun('enshin', 130, 'KeyJ', 'j', 95);
  check('B4 enshin flame punch swats the fireball mid-flight, unharmed', swatEnshin.hp === 95 && swatEnshin.n === 0, JSON.stringify(swatEnshin));
  const swatEnshinKick = await swatRun('enshin', 150, 'KeyK', 'k', 95);
  check('B4 enshin flame KICK swats the fireball too (flame fists and feet)', swatEnshinKick.hp === 95 && swatEnshinKick.n === 0, JSON.stringify(swatEnshinKick));
  const swatCtrl = await swatRun('sosuke', 95, 'KeyJ', 'j', 100);
  check('B4 control: a bare light punch does NOT swat — the wave hits home', swatCtrl.hp < 100, JSON.stringify(swatCtrl));
  // Sword-ki vs fireball: the two waves cancel head-on.
  await freshMatch('yukishiro', 'sosuke', 820, 300);
  await evalJs(ws, `window.__game.p2.startAttack('fireball');`);
  await sleep(300);
  await evalJs(ws, `window.__game.p1.startAttack('iaidash');`);
  let clashOk = false;
  { const t0 = Date.now();
    while (Date.now() - t0 < 2600) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return { n: g.projectiles.length, hp1: g.p1.hp, hp2: g.p2.hp }; })()`);
      if (s.n === 0 && s.hp1 === 93 && s.hp2 === 100) { clashOk = true; break; }
      if (s.hp1 < 93 || s.hp2 < 100) break;
      await sleep(25);
    } }
  check('B4 sword-ki wave and fireball cancel each other mid-flight', clashOk);

  // B4-5. The reworked supers: a three-wave barrage, a chain of three
  // pillars, a longer rave (34), a requiem of cuts (32).
  await freshMatch('sosuke', 'enshin', 300, 1180);
  await evalJs(ws, `(() => { const g = window.__game; g.p1.meter = 100; g.p1.startAttack('super'); return true; })()`);
  let maxSuperWaves = 0;
  { const t0 = Date.now();
    while (Date.now() - t0 < 2200 && maxSuperWaves < 3) {
      const n = await evalJs(ws, `window.__game.projectiles.filter((p) => p.kind === 'super').length`);
      if (n > maxSuperWaves) maxSuperWaves = n;
      await sleep(20);
    } }
  check('B4 vacuum hado barrage: three super waves in flight at once', maxSuperWaves === 3, `max=${maxSuperWaves}`);
  await freshMatch('enshin', 'sosuke', 300, 900);
  await evalJs(ws, `(() => { const g = window.__game; g.p1.meter = 100; g.p1.startAttack('pillarCast'); return true; })()`);
  let maxPillars = 0;
  { const t0 = Date.now();
    while (Date.now() - t0 < 2200 && maxPillars < 3) {
      const n = await evalJs(ws, `window.__game.projectiles.filter((p) => p.kind === 'pillar').length`);
      if (n > maxPillars) maxPillars = n;
      await sleep(20);
    } }
  check('B4 serpent pillar: three pillars erupt in chain across the stage', maxPillars === 3, `max=${maxPillars}`);
  await freshMatch('genya', 'sosuke', 420, 640);
  await evalJs(ws, `(() => { const g = window.__game; g.p1.meter = 100; g.p1.startAttack('superrave'); return true; })()`);
  const raveHeld = await poll(`window.__game.p2.state === 'held'`, 1500);
  const raveT0 = Date.now();
  await poll(`window.__game.p2.state !== 'held'`, 3000);
  const raveMs = Date.now() - raveT0;
  const raveHp = await evalJs(ws, `window.__game.p2.hp`);
  check('B4 yaksha rave: a longer frenzy (held >= 950ms) totalling 34 damage', !!raveHeld && raveMs >= 950 && raveHp === 66, `held=${raveMs}ms hp=${raveHp}`);
  await freshMatch('yukishiro', 'sosuke', 420, 640);
  await evalJs(ws, `(() => { const g = window.__game; g.p1.meter = 100; g.p1.startAttack('supercut'); return true; })()`);
  const cutHeld = await poll(`window.__game.p2.state === 'held'`, 1500);
  await poll(`window.__game.p2.state !== 'held'`, 3000);
  const cutHp = await evalJs(ws, `window.__game.p2.hp`);
  check('B4 swallow requiem: afterimage cuts totalling 32 damage', !!cutHeld && cutHp === 68, `hp=${cutHp}`);

  // B4-6. The knockback law, audited move by move: with the dummy in
  // front, his x must NEVER move toward the attacker (no suck-in), the
  // move must connect, and a foe standing BEHIND a cyclone kick is
  // knocked away backward — not dragged through the attacker.
  const auditFront = async (fid, kind, label, dummyDist = 140) => {
    await freshMatch(fid, fid === 'sosuke' ? 'enshin' : 'sosuke', 420, 420 + dummyDist);
    const x0 = await evalJs(ws, `window.__game.p2.x`);
    await evalJs(ws, `window.__game.p1.startAttack('${kind}');`);
    let minX = Infinity;
    { const t0 = Date.now();
      while (Date.now() - t0 < 2800) {
        const s = await evalJs(ws, `(() => { const g = window.__game; return { x: g.p2.x, atk: !!g.p1.attack, st: g.p1.state }; })()`);
        if (s.x < minX) minX = s.x;
        if (!s.atk && s.st === 'idle' && Date.now() - t0 > 600) break;
        await sleep(25);
      } }
    const end = await evalJs(ws, `(() => { const g = window.__game; return { x: Math.round(g.p2.x), hp: g.p2.hp, max: g.p2.maxHp }; })()`);
    check(`B4 knockback law: ${label}`, minX >= x0 - 8 && end.hp < end.max, `dummy ${Math.round(x0)} -> ${end.x} (min ${Math.round(minX)}), hp ${end.hp}/${end.max}`);
  };
  await auditFront('sosuke', 'hp', 'sosuke heavy punch');
  await auditFront('sosuke', 'fireball', 'sosuke hado surge');
  await auditFront('sosuke', 'dragon', 'sosuke skybreaker', 130);
  await auditFront('sosuke', 'spin', 'sosuke cyclone kick');
  await auditFront('sosuke', 'super', 'sosuke vacuum barrage');
  await auditFront('enshin', 'hp', 'enshin heavy punch');
  await auditFront('enshin', 'flamewave', 'B6 enshin dark flame wave');
  await auditFront('enshin', 'chainF1', 'enshin flame chain');
  // BUILD 6: the chain's rushing step + flame-eruption box must
  // CONNECT at mid range — the '02 burst is not a fist swung at air.
  await auditFront('enshin', 'chainF1', 'B6 enshin flame chain CONNECTS at mid range (200px)', 200);
  await auditFront('enshin', 'flamedp', 'enshin flame rise', 130);
  await auditFront('enshin', 'flykick', 'enshin crimson lotus');
  await auditFront('enshin', 'pillarCast', 'enshin pillar chain');
  await auditFront('genya', 'hp', 'genya heavy punch');
  await auditFront('genya', 'groundflame', 'genya dark flame wave');
  await auditFront('genya', 'chainC1', 'genya nightbloom claws');
  await auditFront('genya', 'clawrise', 'genya yaksha rise', 130);
  await auditFront('genya', 'dashgrab', 'genya nightrunner seize');
  await auditFront('genya', 'superrave', 'genya yaksha rave');
  await auditFront('yukishiro', 'hp', 'yukishiro heavy cut');
  await auditFront('yukishiro', 'iaidash', 'yukishiro crescent moon');
  await auditFront('yukishiro', 'swallow', 'yukishiro swallow return');
  await auditFront('yukishiro', 'snow', 'yukishiro fine snow');
  await auditFront('yukishiro', 'phantom', 'yukishiro phantom advance');
  await auditFront('yukishiro', 'supercut', 'yukishiro swallow requiem');
  // The throw, at point blank with real keys.
  await freshMatch('sosuke', 'enshin', 420, 504);
  { const x0 = await evalJs(ws, `window.__game.p2.x`);
    await key(ws, 'keyDown', 'KeyJ', 'j'); await key(ws, 'keyDown', 'KeyK', 'k'); await sleep(75);
    await key(ws, 'keyUp', 'KeyJ', 'j'); await key(ws, 'keyUp', 'KeyK', 'k');
    await sleep(700);
    const end = await evalJs(ws, `(() => { const g = window.__game; return { x: Math.round(g.p2.x), hp: g.p2.hp }; })()`);
    check('B4 knockback law: the throw slams the foe AWAY', end.x >= x0 - 8 && end.hp < 95, JSON.stringify(end)); }
  // The BUILD 3 suck-in, reproduced as a test: dummy BEHIND the cyclone.
  await freshMatch('sosuke', 'enshin', 700, 590);
  { const x0 = await evalJs(ws, `window.__game.p2.x`);
    await evalJs(ws, `window.__game.p1.startAttack('spin', { strength: 'L' });`);
    await sleep(1700);
    const endX = await evalJs(ws, `window.__game.p2.x`);
    check('B4 knockback law: cyclone catching a foe BEHIND knocks him away backward (no suck-through)', endX <= x0 - 15, `${Math.round(x0)} -> ${Math.round(endX)}`); }

  // B4-7. A blocked cyclone kick drops out of the sky at once.
  await freshMatch('sosuke', 'enshin', 400, 530);
  await key(ws, 'keyDown', 'ArrowRight', 'ArrowRight');
  await evalJs(ws, `window.__game.p1.startAttack('spin', { strength: 'L' });`);
  const spinDropped = await poll(`window.__game.p1.attack && window.__game.p1.attack.phase === 'fall'`, 1600);
  await key(ws, 'keyUp', 'ArrowRight', 'ArrowRight');
  check('B4 blocked cyclone kick drops out of the sky', !!spinDropped);

  // B4-8. The punish law: after every special (whiffed or blocked), a
  // scripted foe walks in and throws a heavy punch — it must connect
  // while the attacker is still in recovery (hitFrame <= atkEndFrame,
  // with a 10-frame grace for the wave super only).
  const installPunisher = async (mode, waitFrames = 0, crouchBlock = false) => {
    await evalJs(ws, `(() => { const g = window.__game;
      if (!window.__origPlayer) window.__origPlayer = g.input.player.bind(g.input);
      window.__punish = { mode: '${mode}', waitFrames: ${waitFrames}, crouchBlock: ${crouchBlock}, started: false, pressed: false, blocked: false, hitFrame: -1, atkEndFrame: -1, hp0: null };
      g.input.player = (id, map, frame) => {
        if (id !== 'p2' || g.phase !== 'fight' || !g.p2 || !g.p1) return window.__origPlayer(id, map, frame);
        const ctl = { left: false, right: false, up: false, down: false, jumpPressed: false, lpPressed: false, lkPressed: false, hpPressed: false, hkPressed: false, history: [], frame, special: null };
        const me = g.p2, foe = g.p1, P = window.__punish;
        if (P.hp0 === null) P.hp0 = foe.hp;
        if (foe.attack) P.started = true;
        if (P.started && !foe.attack && P.atkEndFrame < 0) P.atkEndFrame = frame;
        if (P.pressed && foe.hp < P.hp0 && P.hitFrame < 0) P.hitFrame = frame;
        if (!P.started || P.pressed) return ctl;
        const dist = Math.abs(foe.x - me.x);
        const toward = foe.x > me.x ? 'right' : 'left';
        const away = toward === 'right' ? 'left' : 'right';
        if (P.mode === 'block') {
          if (me.state === 'block') P.blocked = true;
          // Keep guarding while any of the foe's shots are still in
          // flight: the barrage's waves land ~14 frames apart with
          // blockstun gaps between them, and walking into the gap
          // eats the next wave (a real defender holds block until
          // the last wave has passed, THEN punishes).
          const wavesOut = g.projectiles.some((p) => p.owner === foe && (p.kind === 'pillar'
            ? Math.abs(p.x - me.x) < 110 && p.hitCount < p.hits // a spent pillar is scenery
            : Math.abs(p.x - me.x) < 300));
          const stillBusy = me.state === 'block' || wavesOut || (!P.blocked && foe.attack && foe.attack.frame < 26);
          if (stillBusy) { ctl[away] = true; if (P.crouchBlock) ctl.down = true; return ctl; }
        }
        if (P.mode === 'wait') {
          const foeFrame = foe.attack ? foe.attack.frame : 999;
          const foePhase = foe.attack ? foe.attack.phase : '';
          if (foe.attack && foeFrame <= P.waitFrames && foePhase !== 'land' && foePhase !== 'recover') return ctl;
        }
        if (dist > 148) ctl[toward] = true;
        else { ctl.hpPressed = true; P.pressed = true; }
        return ctl;
      };
      return true; })()`);
  };
  const restorePlayer = async () => { await evalJs(ws, `(() => { const g = window.__game; if (window.__origPlayer) g.input.player = window.__origPlayer; return true; })()`); };
  const punishCase = async (fid, kind, mode, dist, waitFrames, allowance, label, crouchBlock = false) => {
    await freshMatch(fid, 'sosuke', 400, 400 + dist);
    await installPunisher(mode, waitFrames, crouchBlock);
    await evalJs(ws, `window.__game.p1.startAttack('${kind}');`);
    let P = null;
    { const t0 = Date.now();
      while (Date.now() - t0 < 5000) {
        P = await evalJs(ws, `window.__punish`);
        if (P && P.hitFrame >= 0) break;
        if (P && P.atkEndFrame >= 0 && P.pressed && Date.now() - t0 > 2500) break;
        await sleep(60);
      } }
    await restorePlayer();
    const ok = P && P.hitFrame >= 0 && P.atkEndFrame >= 0 && (P.hitFrame - P.atkEndFrame) <= allowance;
    check(`B4 punish law: ${label}`, !!ok, JSON.stringify(P));
  };
  await punishCase('sosuke', 'dragon', 'block', 130, 0, 0, 'skybreaker blocked -> heavy punish', true);
  await punishCase('sosuke', 'dragon', 'wait', 230, 16, 0, 'skybreaker whiffed -> heavy punish on the way down');
  await punishCase('sosuke', 'fireball', 'block', 130, 0, 0, 'hado surge blocked point-blank -> punish the cast', true);
  await punishCase('sosuke', 'spin', 'block', 130, 0, 0, 'cyclone blocked -> drops, heavy punish', true);
  await punishCase('sosuke', 'super', 'block', 130, 0, 10, 'vacuum barrage blocked -> punish (small window)', true);
  await punishCase('enshin', 'chainF1', 'wait', 275, 10, 0, 'flame chain 1 whiffed -> punish (dist widened: the B6 eruption reaches further)');
  await punishCase('enshin', 'chainF3', 'wait', 260, 12, 0, 'flame chain 3 whiffed -> punish');
  await punishCase('enshin', 'flamedp', 'wait', 230, 16, 0, 'flame rise whiffed -> heavy punish');
  await punishCase('enshin', 'pillarCast', 'block', 130, 0, 0, 'pillar cast blocked -> punish the cast', true);
  await punishCase('genya', 'groundflame', 'block', 130, 0, 0, 'dark flame blocked point-blank -> punish', true);
  await punishCase('enshin', 'flamewave', 'block', 130, 0, 0, 'B6 dark flame wave blocked point-blank -> punish the cast', true);
  await punishCase('genya', 'chainC1', 'wait', 220, 9, 0, 'nightbloom 1 whiffed -> punish');
  await punishCase('genya', 'chainC3', 'wait', 230, 11, 0, 'nightbloom 3 whiffed -> punish');
  await punishCase('genya', 'clawrise', 'wait', 230, 16, 0, 'yaksha rise whiffed -> heavy punish');
  await punishCase('genya', 'dashgrab', 'wait', 430, 31, 0, 'nightrunner whiffed -> punish the skid');
  await punishCase('genya', 'superrave', 'wait', 520, 36, 0, 'yaksha rave whiffed -> punish');
  await punishCase('yukishiro', 'iaidash', 'block', 130, 0, 0, 'crescent moon blocked -> punish', true);
  await punishCase('yukishiro', 'phantom', 'block', 130, 0, 0, 'phantom advance blocked -> punish', true);
  await punishCase('yukishiro', 'swallow', 'wait', 230, 14, 0, 'swallow whiffed -> heavy punish');
  await punishCase('yukishiro', 'snow', 'wait', 300, 20, 0, 'fine snow whiffed -> punish');
  await punishCase('yukishiro', 'supercut', 'wait', 520, 36, 0, 'swallow requiem whiffed -> punish');

  // --- BUILD 6: the Crimson Lotus, rebuilt as a real dive kick ---
  // Numbers, before -> after: startup 9 -> 7, damage 10 -> 14 (after
  // Enshin's 0.95 multiplier), blockstun 10 -> 14, landing recovery
  // 20 -> 12. Plus a flame trail, a guard bounce, and a landing
  // splash with its own hitbox.
  await freshMatch('enshin', 'sosuke', 420, 900);
  const lotusStats = await evalJs(ws, `(() => { const g = window.__game; g.p1.startAttack('flykick'); const d = g.p1.attackData(); return { startup: d.startup, dmg: d.dmg, blockstun: d.blockstun, recovery: d.recovery }; })()`);
  check('B7 crimson lotus numbers: startup 6 (B6: 7, B5: 9), dmg 14, blockstun 14, landing recovery 12 — BUILD 7 changed ONLY the speed',
    lotusStats.startup === 6 && lotusStats.dmg === 14 && lotusStats.blockstun === 14 && lotusStats.recovery === 12, JSON.stringify(lotusStats));

  // A BLOCKED lotus is no longer a free punish: the kick bounces off
  // the guard and the landing is 12f behind a flame splash, so the
  // scripted heavy that cashed in on BUILD 5 arrives LATE (or the
  // window closes entirely). The move's risk now lives in its long
  // flight — see the anti-air case below.
  await freshMatch('enshin', 'sosuke', 400, 530);
  await installPunisher('block', 0, false);
  await evalJs(ws, `window.__game.p1.startAttack('flykick');`);
  let PB = null;
  { const t0 = Date.now();
    while (Date.now() - t0 < 5000) {
      PB = await evalJs(ws, `window.__punish`);
      if (PB && PB.blocked && PB.atkEndFrame >= 0 && PB.hitFrame >= 0) break;
      if (PB && PB.blocked && PB.atkEndFrame >= 0 && Date.now() - t0 > 3200) break;
      await sleep(60);
    } }
  await restorePlayer();
  check('B6 blocked crimson lotus is NOT a free punish anymore (heavy arrives >= 4f late, or never)',
    !!PB && PB.blocked && (PB.hitFrame < 0 || (PB.hitFrame - PB.atkEndFrame) >= 4), JSON.stringify(PB));

  // The flight is the commitment: a rising uppercut beats the dive
  // clean out of the air. That is the punish route BUILD 6 intends.
  // Timing (frame-traced): the dive's box out-ranges the uppercut's
  // (182 vs 142 centre-gap), so an uppercut started from far out is
  // stuffed on the exact frame its invulnerability ends. Started at
  // true anti-air range — the diver ~190px out — the kick's first
  // contact whiffs through the invulnerable startup and the rise
  // connects first. That is how a player times it, so that is what
  // the test plays.
  await freshMatch('enshin', 'sosuke', 420, 680);
  await evalJs(ws, `window.__game.p1.startAttack('flykick');`);
  await poll(`window.__game.p1.x > 485 && !window.__game.p1.onGround`, 1500);
  await evalJs(ws, `window.__game.p2.startAttack('dragon');`);
  const lotusBeaten = await poll(`window.__game.p1.hp < 95`, 1800);
  check('B6 the diving lotus can be anti-aired: a rising uppercut beats it mid-flight', !!lotusBeaten);

  // The landing splash is a real hitbox: first find where the kick
  // lands, then stand a dummy just past the kick's own reach and let
  // the splash — not the kick — do the damage.
  await freshMatch('enshin', 'sosuke', 300, 1180);
  await evalJs(ws, `window.__game.p1.startAttack('flykick');`);
  const splashSeen = await poll(`window.__game.projectiles.some((p) => p.kind === 'splash')`, 2200);
  check('B6 the lotus landing bursts into a flame splash', !!splashSeen);
  let landX = 0;
  { const t0 = Date.now();
    while (Date.now() - t0 < 2200 && !landX) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return g.p1.onGround && !g.p1.attack ? Math.round(g.p1.x) : 0; })()`);
      if (s) landX = s; else await sleep(30);
    } }
  // Dummy stands just past the kick's own reach (its box dies ~14
  // frames before touchdown) but inside the splash fan (landing +44
  // ± 70): the kick must NOT connect — the splash alone does 5.
  await freshMatch('enshin', 'sosuke', 300, Math.min(1150, landX + 145));
  await evalJs(ws, `window.__game.p1.startAttack('flykick');`);
  let kickConnected = false;
  let splashHp = 100;
  { const t0 = Date.now();
    while (Date.now() - t0 < 2600) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return { hp: g.p2.hp, kh: g.p1.attack ? g.p1.attack.hasHit : false }; })()`);
      if (s.kh) kickConnected = true;
      splashHp = s.hp;
      if (s.hp < 100 && !kickConnected) break;
      await sleep(25);
    } }
  check('B6 the landing splash DAMAGES a foe standing in the landing zone (kick flew past, splash caught him)',
    landX > 0 && !kickConnected && splashHp === 95, `landX=${landX} kickConnected=${kickConnected} hp=${splashHp}`);

  // BUILD 6: the Serpent Pillars are fatter and taller — and the
  // hitbox numbers are the render numbers.
  await freshMatch('enshin', 'sosuke', 300, 900);
  await evalJs(ws, `(() => { const g = window.__game; g.p1.meter = 100; g.p1.startAttack('pillarCast'); return true; })()`);
  const pillarSize = await poll(`(() => { const p = window.__game.projectiles.find((q) => q.kind === 'pillar'); return p ? (p.boxW === 132 && p.boxH === 368 ? 'ok' : p.boxW + 'x' + p.boxH) : null; })()`, 1500);
  check('B6 serpent pillars erupt at 132x368 (was 100x320)', pillarSize === 'ok', JSON.stringify(pillarSize));

  // --- BUILD 7: the lotus dive is FAST, its landing fire is WIDE,
  // and a rising uppercut SLAMS (hard knockdown + heavy impact) ---
  // Flykick speed, measured live: frames from startAttack to first
  // damage on a dummy 400px away, plus peak flight velocity.
  // BUILD 6 baseline (startup 7, launch vx 8.6): 56 frames, vx 8.6.
  await freshMatch('enshin', 'sosuke', 300, 700);
  const fkT0 = await evalJs(ws, `(() => { const g = window.__game; const t0 = g.time; g.p1.startAttack('flykick'); window.__fk7 = { maxVx: 0, hitT: -1 }; return t0; })()`);
  let fkFrames = -1, fkMaxVx = 0;
  { const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      const s = await evalJs(ws, `(() => { const g = window.__game; const f = window.__fk7; if (g.p1.attack && g.p1.attack.kind === 'flykick') f.maxVx = Math.max(f.maxVx, Math.abs(g.p1.vx)); if (f.hitT < 0 && g.p2.hp < 100) f.hitT = g.time; return { hitT: f.hitT, maxVx: Math.round(f.maxVx * 10) / 10 }; })()`);
      fkMaxVx = s.maxVx;
      if (s.hitT > 0) { fkFrames = s.hitT - fkT0; break; }
      await sleep(16);
    } }
  check('B7 crimson lotus dive is FAST: startup->hit <= 40f at 400px (BUILD 6: 56f), flight vx >= 11.5 (was 8.6)',
    fkFrames > 0 && fkFrames <= 40 && fkMaxVx >= 11.5, `frames=${fkFrames} maxVx=${fkMaxVx}`);

  // The landing splash is r110 now (was r70): read the live radius,
  // then prove the wider fan burns — a dummy whose near edge sits
  // OUTSIDE the old fan (centre distance 95 from the splash centre;
  // the old r70 reach ended at 114 from the landing point, his near
  // edge is at 117) but inside the new one.
  await freshMatch('enshin', 'sosuke', 300, 1180);
  await evalJs(ws, `window.__game.p1.startAttack('flykick');`);
  const splashR = await poll(`(() => { const p = window.__game.projectiles.find((q) => q.kind === 'splash'); return p ? p.r : null; })()`, 2200);
  check('B7 the landing splash radius is 110 (was 70)', splashR === 110, `r=${splashR}`);
  let landX7 = 0;
  { const t0 = Date.now();
    while (Date.now() - t0 < 2200 && !landX7) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return g.p1.onGround && !g.p1.attack ? Math.round(g.p1.x) : 0; })()`);
      if (s) landX7 = s; else await sleep(30);
    } }
  await freshMatch('enshin', 'sosuke', 300, Math.min(1150, landX7 + 139));
  await evalJs(ws, `window.__game.p1.startAttack('flykick');`);
  let kickHit7 = false, hp7 = 100;
  { const t0 = Date.now();
    while (Date.now() - t0 < 2600) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return { hp: g.p2.hp, kh: g.p1.attack ? g.p1.attack.hasHit : false }; })()`);
      if (s.kh) kickHit7 = true;
      hp7 = s.hp;
      if (s.hp < 100 && !kickHit7) break;
      await sleep(25);
    } }
  check('B7 the WIDER splash burns a foe outside the old r-70 fan (kick flew past, splash did 5)',
    landX7 > 0 && !kickHit7 && hp7 === 95, `landX=${landX7} kickHit=${kickHit7} hp=${hp7}`);

  // Rising uppercuts SLAM: all three, vs a standing foe and vs a
  // jump-in — the victim must be launched, hit the floor into DOWN,
  // then GETUP, then idle. And the family's hitstop must beat a
  // heavy punch's.
  await freshMatch('sosuke', 'enshin', 420, 900);
  const hpStop = await evalJs(ws, `(() => { const g = window.__game; g.p1.startAttack('hp'); return g.p1.attackData().hitstop; })()`);
  const dpTrace = async (atkId, vicId, kind, jump) => {
    await freshMatch(atkId, vicId, 420, 545);
    if (jump) await evalJs(ws, `(() => { const g = window.__game; g.p2.vy = -10.5; g.p2.onGround = false; g.p2.state = 'jump'; return true; })()`);
    await evalJs(ws, `window.__game.p1.startAttack('${kind}');`);
    const seen = [];
    let last = '';
    const t0 = Date.now();
    while (Date.now() - t0 < 3500) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return { st: g.p2.state, air: !g.p2.onGround }; })()`);
      const tag = s.st + (s.air ? '/air' : '');
      if (tag !== last) { seen.push(tag); last = tag; }
      if (s.st === 'idle' && seen.includes('down') && seen.includes('getup')) break;
      await sleep(14);
    }
    return seen;
  };
  for (const [atkId, vicId, kind, label] of [
    ['sosuke', 'enshin', 'dragon', 'Rising Heavens Fist'],
    ['enshin', 'sosuke', 'flamedp', 'Demon Flame Rise'],
    ['genya', 'sosuke', 'clawrise', 'Yaksha Rise'],
  ]) {
    const stand = await dpTrace(atkId, vicId, kind, false);
    check(`B7 ${label} knocks a STANDING foe down (launched -> down -> getup)`,
      stand.includes('hit/air') && stand.includes('down') && stand.includes('getup'), stand.join(' -> '));
    const jumpT = await dpTrace(atkId, vicId, kind, true);
    check(`B7 ${label} slams a JUMP-IN out of the air (hit/air -> down -> getup)`,
      jumpT.includes('hit/air') && jumpT.includes('down') && jumpT.includes('getup'), jumpT.join(' -> '));
    await freshMatch(atkId, vicId, 420, 900);
    const dpStop = await evalJs(ws, `(() => { const g = window.__game; g.p1.startAttack('${kind}'); return g.p1.attackData().hitstop; })()`);
    check(`B7 ${label} hitstop beats a heavy punch's`, dpStop >= hpStop, `dp=${dpStop} hp=${hpStop}`);
  }

  // --- BUILD 9: the universal throw — a staged, unblockable grab ---
  // The old throw resolved in the press frame and only on a
  // same-frame LP+LK press, so in human hands it effectively did
  // not exist. Now: 5f startup (a same-frame light punch beats it),
  // a grip -> lift -> slam script, forward/back by held direction,
  // and a whiff recovery a heavy punch cashes in.
  const installB9 = async (mode) => {
    await evalJs(ws, `(() => { const g = window.__game;
      if (!window.__origPlayer) window.__origPlayer = g.input.player.bind(g.input);
      window.__b9 = { mode: '${mode}', pressed: false };
      g.input.player = (id, map, frame) => {
        const ctl = { left: false, right: false, up: false, down: false, jumpPressed: false, lpPressed: false, lkPressed: false, hpPressed: false, hkPressed: false, history: [], frame, special: null };
        if (g.phase !== 'fight' || !g.p1 || !g.p2) return ctl;
        const me = id === 'p1' ? g.p1 : g.p2;
        const foe = id === 'p1' ? g.p2 : g.p1;
        const toward = foe.x > me.x ? 'right' : 'left';
        const away = toward === 'right' ? 'left' : 'right';
        const B = window.__b9;
        if (B.mode === 'turtle' || B.mode === 'crouchturtle') {
          if (id === 'p2') { ctl[away] = true; if (B.mode === 'crouchturtle') ctl.down = true; return ctl; }
          if (!me.busy) {
            const gap = Math.abs(foe.x - me.x) - (me.width + foe.width) / 2;
            if (gap > 26) ctl[toward] = true;
            else { ctl.lpPressed = true; ctl.lkPressed = true; }
          }
          return ctl;
        }
        if (B.mode === 'backthrow' && id === 'p1') {
          ctl[away] = true;
          if (!B.pressed) { B.pressed = true; ctl.lpPressed = true; ctl.lkPressed = true; }
          return ctl;
        }
        return ctl;
      };
      return true; })()`);
  };
  const throwVsGuard = async (fid, mode) => {
    await freshMatch(fid, 'sosuke', 420, 700);
    await installB9(mode);
    const maxHp = await evalJs(ws, `window.__game.p2.maxHp`);
    let sawDown = false, hp = maxHp;
    { const t0 = Date.now();
      while (Date.now() - t0 < 7000) {
        const s = await evalJs(ws, `(() => { const g = window.__game; return { hp: g.p2.hp, st: g.p2.state }; })()`);
        hp = s.hp;
        if (s.st === 'down') sawDown = true;
        if (hp <= maxHp - 12 && sawDown) break;
        await sleep(30);
      } }
    await restorePlayer();
    return { hp, sawDown, maxHp };
  };
  for (const fid of ['sosuke', 'enshin', 'genya', 'yukishiro']) {
    const r = await throwVsGuard(fid, 'turtle');
    check(`B9 ${fid}: walks in and THROWS a foe who guards all day (unblockable, 12 dmg, hard knockdown)`,
      r.hp <= r.maxHp - 12 && r.sawDown, JSON.stringify(r));
  }
  { const r = await throwVsGuard('sosuke', 'crouchturtle');
    check('B9 a CROUCH-guarding foe is thrown just the same (a throw ignores the guard, high or low)',
      r.hp <= r.maxHp - 12 && r.sawDown, JSON.stringify(r)); }

  // Whiff: out of range the throw still commits — measure the whole
  // startup+active+recovery the attacker is stuck in.
  await freshMatch('sosuke', 'enshin', 400, 900);
  await evalJs(ws, `window.__game.p1.startAttack('throw');`);
  let whiffSpan = 0, whiffKind = false;
  { let first = -1, last = -1;
    const t0 = Date.now();
    while (Date.now() - t0 < 2500) {
      const s = await evalJs(ws, `(() => { const g = window.__game; return { t: g.time, k: g.p1.attack ? g.p1.attack.kind : null }; })()`);
      if (s.k === 'throw') { whiffKind = true; if (first < 0) first = s.t; last = s.t; }
      if (first >= 0 && s.k !== 'throw') break;
      await sleep(18);
    }
    whiffSpan = first >= 0 ? last - first : 0; }
  check('B9 a whiffed throw commits the attacker (>= 24f of startup+active+recovery)',
    whiffKind && whiffSpan >= 24, `span=${whiffSpan}`);
  await punishCase('sosuke', 'throw', 'wait', 170, 8, 0, 'B9 throw whiffed -> heavy punish lands inside the recovery');

  // Strike priority: both start on the same frame — the light punch
  // (4f startup) lands inside the throw's startup (5f) and the
  // throw dies with its attacker, its damage never dealt.
  await freshMatch('sosuke', 'enshin', 500, 596);
  await evalJs(ws, `(() => { const g = window.__game; g.p1.startAttack('throw'); g.p2.startAttack('lp'); return true; })()`);
  const clashHit = await poll(`window.__game.p1.state === 'hit' && window.__game.p1.hp < 100`, 1800);
  const clashP2Hp = await evalJs(ws, `window.__game.p2.hp`);
  check('B9 a strike started the same frame BEATS the throw (throws lose to strikes)',
    !!clashHit && clashP2Hp === 95, `p1hit=${!!clashHit} p2hp=${clashP2Hp}`);

  // Back throw: hold away as the grab starts and the foe is swung
  // overhead and dumped BEHIND — the two sides swap.
  await freshMatch('sosuke', 'enshin', 500, 592);
  await installB9('backthrow');
  await sleep(150);
  await restorePlayer();
  const swapped = await poll(`window.__game.p2.hp <= 83 && window.__game.p2.x < window.__game.p1.x`, 2600);
  const swapInfo = await evalJs(ws, `(() => { const g = window.__game; return { x1: Math.round(g.p1.x), x2: Math.round(g.p2.x), hp2: g.p2.hp }; })()`);
  check('B9 back throw (hold away + LP+LK) swings the foe BEHIND: the sides swap, 12 damage',
    !!swapped, JSON.stringify(swapInfo));

  // B4-9. Yukishiro's buffs, as numbers.
  await freshMatch('yukishiro', 'sosuke', 420, 900);
  const yukiStats = await evalJs(ws, `(() => { const g = window.__game; const d = g.p1.def; g.p1.startAttack('lp'); const lpStartup = g.p1.attackData().startup; return { hp: d.maxHp, speed: d.speed, dpDmg: d.dpDmg, lpStartup }; })()`);
  check('B4 yukishiro buffs: HP 93, walk 4.85, swallow 12 dmg, normals 1f faster', yukiStats.hp === 93 && yukiStats.speed === 4.85 && yukiStats.dpDmg === 12 && yukiStats.lpStartup === 3, JSON.stringify(yukiStats));

  // B4-10. CPU-vs-CPU balance: the same brain drives both sides;
  // Yukishiro must no longer be the roster's punching bag — and must
  // not have been buffed into the top dog either.
  const runCpuMatches = async (aId, bId, n) => {
    await evalJs(ws, `(() => { const g = window.__game;
      if (!window.__brainOrig) window.__brainOrig = g.input.player.bind(g.input);
      window.__brain = (me, foe) => { const ctl = { left: false, right: false, up: false, down: false, jumpPressed: false, lpPressed: false, lkPressed: false, hpPressed: false, hkPressed: false, history: [], frame: g.time, special: null };
        if (!me || !foe || me.busy || me.ko) return ctl;
        const dist = Math.abs(foe.x - me.x); const dir = foe.x > me.x ? 'right' : 'left'; const away = dir === 'right' ? 'left' : 'right';
        if (me.attack && me.attack.chainNext) { if (me.attack.hasHit || Math.random() < 0.5) ctl.lpPressed = true; return ctl; }
        const r = Math.random();
        // Defence (BUILD 4 fix): respect an attacking foe and incoming
        // shots. The first brain walked into active hitboxes 78% of
        // frames, which measured nothing but who has the longest
        // active frames — Yukishiro "won" 20-0 without being hit.
        const shotComing = g.projectiles.some((p) => p.owner === foe && Math.abs(p.x - me.x) < 280 && Math.sign(p.vx) === (me.x > foe.x ? 1 : -1));
        if ((foe.state === 'attack' && dist < 300) || shotComing) {
          if (r < 0.55) { ctl[away] = true; if (foe.crouching || shotComing) ctl.down = true; return ctl; }
        }
        if (me.meter >= 100 && dist > 180 && r < 0.35) { ctl.special = 'superKind'; return ctl; }
        if (foe.state === 'jump' && dist < 230 && r < 0.4 && me.def.slots.dpP) { ctl.special = 'dpP'; return ctl; }
        if (dist > 320) { if (r < 0.22) ctl.special = 'qcfP'; else ctl[dir] = true; return ctl; }
        if (dist > 160) { if (r < 0.18) ctl.special = 'qcbK'; else if (r < 0.3) ctl.special = 'qcfP'; else if (r < 0.36 && me.def.slots.qcfK) ctl.special = 'qcfK'; else ctl[dir] = true; return ctl; }
        if (r < 0.22) { ctl[away] = true; if (foe.crouching) ctl.down = true; }
        else if (r < 0.34 && me.def.slots.qcbP) ctl.special = 'qcbP';
        else if (r < 0.42 && foe.isBlocking && dist <= 150) { ctl.lpPressed = true; ctl.lkPressed = true; }
        else if (r < 0.52) ctl.lpPressed = true;
        else if (r < 0.7) ctl.hpPressed = true;
        else if (r < 0.85) ctl.lkPressed = true;
        else ctl.hkPressed = true;
        return ctl; };
      g.input.player = (id) => id === 'p1' ? window.__brain(g.p1, g.p2) : window.__brain(g.p2, g.p1);
      return true; })()`);
    let aWins = 0, bWins = 0, rounds = 0;
    for (let i = 0; i < n; i++) {
      const res = await evalJs(ws, `(() => { const g = window.__game; g.startMatch('${aId}', '${bId}', false); g.phase = 'fight'; g.phaseT = 0; g.banner = null;
        let frames = 0;
        while (g.phase !== 'matchEnd' && frames < 20000) { g.update(); frames++; }
        return { r1: g.p1.roundsWon, r2: g.p2.roundsWon, frames }; })()`);
      if (res) { rounds += res.r1 + res.r2; aWins += res.r1; bWins += res.r2; }
    }
    await evalJs(ws, `(() => { const g = window.__game; if (window.__brainOrig) g.input.player = window.__brainOrig; return true; })()`);
    return { aWins, bWins, rounds };
  };
  // Balance verdict, measured honestly. Under one shared brain the
  // roster is NOT symmetric, and the P1 seat itself is worth ~+0.10
  // (mirror matches: Sosuke 0.69, Yukishiro 0.58), so every share
  // below is seat-averaged. Yukishiro must be nobody's punching bag
  // (>= 0.30 everywhere), go roughly even with Genya head-to-head,
  // and stay within the roster's own counter-matchup ceiling.
  const seatAvg = async (xId, foeId) => {
    const a = await runCpuMatches(xId, foeId, 8);
    const b = await runCpuMatches(foeId, xId, 8);
    const rounds = a.rounds + b.rounds;
    const xWins = a.aWins + b.bWins;
    return { share: rounds ? xWins / rounds : 0, rounds, xWins };
  };
  // The ceiling for a counter matchup is set by the roster itself:
  // Genya farms Enshin at ~0.85 seat-averaged (his ground flame goes
  // under everything Enshin owns) — a pre-existing hard counter that
  // has nothing to do with Yukishiro. Yukishiro, whose sword-ki is a
  // designed hard counter to wave zoning, must not exceed that
  // ceiling by more than 0.05 against anyone.
  const counterCeiling = (await seatAvg('genya', 'enshin')).share;
  for (const foeId of ['sosuke', 'enshin']) {
    const y = await seatAvg('yukishiro', foeId);
    check(`B4 balance: yukishiro vs ${foeId} — not bottom, within the roster's counter ceiling`,
      y.rounds >= 15 && y.share >= 0.30 && y.share <= counterCeiling + 0.05,
      `yuki ${y.share.toFixed(2)} vs ${foeId} (seat-averaged, ${y.rounds} rounds); roster counter ceiling genya-vs-enshin ${counterCeiling.toFixed(2)}`);
  }
  { const hh = await seatAvg('yukishiro', 'genya');
    check('B4 balance: yukishiro vs genya head-to-head is competitive', hh.rounds >= 15 && hh.share >= 0.30 && hh.share <= 0.70,
      `yuki share ${hh.share.toFixed(2)} seat-averaged over ${hh.rounds} rounds`); }

  // Restore the Sosuke-vs-Enshin match the KO flow below expects.
  await freshMatch('sosuke', 'enshin', 420, 860);

  // 7. KO + round flow: drop P2 to 6 HP through the test hook, land one real punch.
  await evalJs(ws, `window.__game.p2.hp = 6; window.__game.p2.ghostHp = 6;`);
  for (let i = 0; i < 10; i++) {
    const s = await gameState();
    if (s.phase !== 'fight') break;
    if (Math.abs(s.p2x - s.p1x) > 130) await hold(ws, 'KeyD', 'd', 250);
    await tap(ws, 'KeyJ', 'j', 60);
    await sleep(450);
  }
  st = await gameState();
  check('KO ends the round', st && (st.phase === 'roundEnd' || st.phase === 'matchEnd'), JSON.stringify(st));
  await sleep(600);
  await shot(ws, '2-ko.jpg');

  // 8. Next round starts automatically.
  await sleep(9000);
  st = await gameState();
  check('round 2 starts after KO', st && st.phase === 'fight' && st.round === 2, JSON.stringify(st));
  check('round 2 restores health', st && st.p1hp === 100 && st.p2hp === 95, `p1=${st?.p1hp} p2=${st?.p2hp}`);

  // 9. Console errors collected during the run.
  const errs = ws.events.filter((e) =>
    (e.method === 'Runtime.exceptionThrown') ||
    (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error'));
  check('no console errors / exceptions', errs.length === 0, errs.slice(0, 3).map((e) => JSON.stringify(e.params || e).slice(0, 200)).join(' | '));

  // 10. Jump works (P1 leaves the ground).
  const yBefore = await evalJs(ws, `window.__game.p1.y`);
  await tap(ws, 'KeyW', 'w', 60);
  await sleep(120);
  const yMid = await evalJs(ws, `window.__game.p1.y`);
  check('P1 jumps (leaves ground)', yMid < yBefore - 10, `${yBefore} -> ${yMid}`);

  // 10b. BUILD 6 flow: whole matches played on ONE page load, then
  // every exit of the results menu and the pause menu exercised —
  // keyboard and mouse — with no reload anywhere. A marker planted
  // on window proves the page never reloaded.
  await nav('index.html');
  await evalJs(ws, `window.__flowMark = 20261130; true`);
  const flowPhase = async () => evalJs(ws, `window.__game.phase`);
  const menuCenter = async (id) => evalJs(ws, `(() => { const r = (window.__game.menuRects || []).find((q) => q.id === '${id}'); return r ? { x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) } : null; })()`);
  const clickView = async (pt) => {
    const rect = await evalJs(ws, `(() => { const b = document.getElementById('game').getBoundingClientRect(); return { left: b.left, top: b.top, width: b.width, height: b.height }; })()`);
    const x = rect.left + (pt.x * rect.width) / 1280;
    const y = rect.top + (pt.y * rect.height) / 720;
    await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(60);
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(300);
  };
  const lockBothAndFight = async () => {
    await tap(ws, 'KeyJ', 'j');
    await sleep(200);
    await tap(ws, 'Numpad1', '1');
    return poll(`window.__game.phase === 'fight'`, 6000);
  };
  // Play rounds with real punch keys until the match ends. The
  // loser's health is drained through the hook so rounds end fast;
  // the KO blow itself is always a real key-driven punch.
  const playToMatchEnd = async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const ph = await flowPhase();
      if (ph === 'matchEnd') { await sleep(900); return true; }
      if (ph === 'fight') {
        await evalJs(ws, `(() => { const g = window.__game; g.p2.hp = Math.min(g.p2.hp, 4); g.p1.x = g.p2.x - 70; g.p1.y = 622; return true; })()`);
        await tap(ws, 'KeyJ', 'j', 60);
      }
      await sleep(350);
    }
    return false;
  };
  await tap(ws, 'Enter', 'Enter');
  await sleep(400);
  check('B6 flow: title Enter opens select', (await flowPhase()) === 'select');
  check('B6 flow: select locks in and the fight starts', !!(await lockBothAndFight()));
  check('B6 flow: a full match reaches the results screen', await playToMatchEnd());
  const endInfo = await evalJs(ws, `(() => { const g = window.__game; return { winner: g.winner ? g.winner.def.id : null, w1: g.p1.roundsWon, w2: g.p2.roundsWon, secs: g.matchSeconds, rects: g.menuRects.map((r) => r.id) }; })()`);
  check('B6 flow: results show the winner, a 2-round score and a match time',
    endInfo.winner === 'sosuke' && endInfo.w1 === 2 && endInfo.w2 === 0 && endInfo.secs >= 1, JSON.stringify(endInfo));
  check('B6 flow: results menu offers rematch / select / title buttons',
    JSON.stringify(endInfo.rects) === JSON.stringify(['rematch', 'select', 'title']), JSON.stringify(endInfo.rects));
  await tap(ws, 'ArrowDown', 'ArrowDown');
  await sleep(200);
  const selAfterDown = await evalJs(ws, `window.__game.menuSel`);
  await tap(ws, 'ArrowUp', 'ArrowUp');
  await sleep(200);
  const selAfterUp = await evalJs(ws, `window.__game.menuSel`);
  check('B6 flow: results menu navigates with the arrow keys', selAfterDown === 1 && selAfterUp === 0, `down=${selAfterDown} up=${selAfterUp}`);
  // Results exit 1 (mouse): CHARACTER SELECT.
  await clickView(await menuCenter('select'));
  check('B6 flow: clicking CHARACTER SELECT returns to the select screen', (await flowPhase()) === 'select');
  // Select screen Esc backs out to the title.
  await tap(ws, 'Escape', 'Escape');
  await sleep(300);
  check('B6 flow: Esc on the select screen returns to the title', (await flowPhase()) === 'title');
  // Pause exits: TITLE by mouse, then SELECT by mouse, then Esc resume.
  await tap(ws, 'Enter', 'Enter');
  await sleep(400);
  await lockBothAndFight();
  await tap(ws, 'KeyP', 'p');
  await sleep(300);
  check('B6 flow: P pauses the fight', (await evalJs(ws, `window.__game.paused`)) === true);
  await clickView(await menuCenter('title'));
  const afterPauseTitle = await evalJs(ws, `({ phase: window.__game.phase, paused: window.__game.paused })`);
  check('B6 flow: pause menu TITLE exit returns to the title screen',
    afterPauseTitle.phase === 'title' && afterPauseTitle.paused === false, JSON.stringify(afterPauseTitle));
  await tap(ws, 'Enter', 'Enter');
  await sleep(400);
  await lockBothAndFight();
  await tap(ws, 'KeyP', 'p');
  await sleep(300);
  await clickView(await menuCenter('select'));
  check('B6 flow: pause menu SELECT exit returns to character select', (await flowPhase()) === 'select');
  await lockBothAndFight();
  await tap(ws, 'KeyP', 'p');
  await sleep(300);
  await tap(ws, 'Escape', 'Escape');
  await sleep(300);
  const resumed = await evalJs(ws, `({ phase: window.__game.phase, paused: window.__game.paused })`);
  check('B6 flow: Esc resumes from pause', resumed.phase === 'fight' && resumed.paused === false, JSON.stringify(resumed));
  // Results exit 2 (keyboard): Enter rematches the same fighters.
  check('B6 flow: second full match reaches the results screen', await playToMatchEnd());
  await tap(ws, 'Enter', 'Enter');
  await sleep(600);
  const rematch = await evalJs(ws, `(() => { const g = window.__game; return { phase: g.phase, a: g.p1.def.id, b: g.p2.def.id, round: g.round, w1: g.p1.roundsWon, w2: g.p2.roundsWon }; })()`);
  check('B6 flow: Enter on the results screen rematches the same fighters at round 1',
    (rematch.phase === 'intro' || rematch.phase === 'fight') && rematch.a === 'sosuke' && rematch.b === 'enshin'
      && rematch.round === 1 && rematch.w1 === 0 && rematch.w2 === 0, JSON.stringify(rematch));
  // Results exit 3 (mouse): the REMATCH button.
  await poll(`window.__game.phase === 'fight'`, 6000);
  check('B6 flow: third full match reaches the results screen', await playToMatchEnd());
  await clickView(await menuCenter('rematch'));
  await sleep(600);
  const rematch2 = await evalJs(ws, `(() => { const g = window.__game; return { phase: g.phase, a: g.p1.def.id, b: g.p2.def.id, round: g.round }; })()`);
  check('B6 flow: clicking REMATCH restarts the same match-up',
    (rematch2.phase === 'intro' || rematch2.phase === 'fight') && rematch2.a === 'sosuke' && rematch2.b === 'enshin' && rematch2.round === 1,
    JSON.stringify(rematch2));
  // Results exit 4 (keyboard): Esc returns to the title.
  await poll(`window.__game.phase === 'fight'`, 6000);
  check('B6 flow: fourth full match reaches the results screen', await playToMatchEnd());
  await tap(ws, 'Escape', 'Escape');
  await sleep(400);
  check('B6 flow: Esc on the results screen returns to the title', (await flowPhase()) === 'title');
  const flowMark = await evalJs(ws, `window.__flowMark`);
  check('B6 flow: the whole flow ran on one page load (no reload)', flowMark === 20261130, `mark=${flowMark}`);
  const flowErrs = ws.events.filter((e) =>
    (e.method === 'Runtime.exceptionThrown') ||
    (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error'));
  check('B6 flow: no console errors during the flow run', flowErrs.length === 0,
    flowErrs.slice(0, 3).map((e) => JSON.stringify(e.params || e).slice(0, 200)).join(' | '));

  // 11. Cover shot: the staged DX frame — P1's projectile in flight while
  // P2 rushes in with a spin kick. A real render of the game's own code.
  await nav('index.html?shot=fight');
  await sleep(600);
  st = await gameState();
  check('fight staging renders the projectile scene', st && st.phase === 'fight', JSON.stringify(st));
  check('fight canvas is drawn', await canvasVaried());
  // BUILD 8: pin a both-damaged state with visible ghost trails on BOTH
  // bars right before the cover capture (ghost decays in ~1s, so the
  // staged values alone never survive to the shutter).
  await evalJs(ws, `(() => { const g = window.__game; g.p1.hp = 72; g.p1.ghostHp = 93; g.p2.hp = 57; g.p2.ghostHp = 84; return true; })()`);
  await sleep(120);
  await shot(ws, '1-fight.jpg');

  console.log(JSON.stringify(results, null, 1));
} finally {
  if (ws) ws.close();
  chrome.kill();
  server.kill();
}
process.exit(results.errors.length ? 1 : 0);
