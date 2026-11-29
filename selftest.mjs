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
  // and the move-list panels.
  await tap(ws, 'KeyD', 'd'); await tap(ws, 'KeyD', 'd'); await tap(ws, 'KeyD', 'd');
  await sleep(350);
  await shot(ws, '5-select-yuki.jpg');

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
    await shot(ws, '7-backward.jpg');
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
    enshin: { qcfP: 'chainF1', dpP: 'flamedp', qcbK: 'flykick', superKind: 'pillarCast' },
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
  await shot(ws, '6-pause.jpg');
  await tap(ws, 'KeyP', 'p', 60);
  const pausedOff = await poll(`window.__game.paused === false`, 1200);
  check('P resumes the fight', !!pausedOff);

  // 6j. BGM: the battle loop is running during a fight.
  const bgm = await poll(`window.__game.sound.bgmTrack === 'battle'`, 1500);
  check('battle BGM loop is playing in fight', !!bgm, `bgmTrack=${await evalJs(ws, `window.__game.sound.bgmTrack`)}`);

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

  // 11. Cover shot: the staged DX frame — P1's projectile in flight while
  // P2 rushes in with a spin kick. A real render of the game's own code.
  await nav('index.html?shot=fight');
  await sleep(600);
  st = await gameState();
  check('fight staging renders the projectile scene', st && st.phase === 'fight', JSON.stringify(st));
  check('fight canvas is drawn', await canvasVaried());
  await shot(ws, '1-fight.jpg');

  console.log(JSON.stringify(results, null, 1));
} finally {
  if (ws) ws.close();
  chrome.kill();
  server.kill();
}
process.exit(results.errors.length ? 1 : 0);
