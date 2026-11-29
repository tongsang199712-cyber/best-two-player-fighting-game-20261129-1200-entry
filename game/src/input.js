// Neon Clash DX — keyboard input. Two players share one keyboard, and
// every direction change is recorded in a per-player history buffer so
// the fighters can recognise command motions (quarter-circles, dragon
// punches) the way an arcade stick would produce them.
//
// P1: A/D move, W jump, S crouch · J light punch · K light kick ·
//     U heavy punch · I heavy kick. Guard: hold away from the foe.
// P2: Arrow keys move/jump/crouch · , light punch · . light kick ·
//     / heavy punch · Right Shift heavy kick (numpad 1/2/3/0 mirror it).
// Enter confirms, M mutes, Esc goes back to the title.

export const P1_KEYS = {
  left: ['KeyA'],
  right: ['KeyD'],
  jump: ['KeyW'],
  crouch: ['KeyS'],
  lp: ['KeyJ'],
  lk: ['KeyK'],
  hp: ['KeyU'],
  hk: ['KeyI'],
};

export const P2_KEYS = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  jump: ['ArrowUp'],
  crouch: ['ArrowDown'],
  lp: ['Numpad1', 'Comma'],
  lk: ['Numpad2', 'Period'],
  hp: ['Numpad3', 'Slash'],
  hk: ['Numpad0', 'ShiftRight'],
};

const HISTORY_MAX = 48;
const HISTORY_WINDOW = 40; // frames a motion stays recognisable

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set(); // edge-triggered, consumed each frame
    this.hist = { p1: [], p2: [] }; // [{ d: 'S'|'SE'|'E'|..., t: frame }]
    this.lastDir = { p1: '', p2: '' };
    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    };
    this._onKeyUp = (e) => this.down.delete(e.code);
    this._onBlur = () => { this.down.clear(); };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  held(codes) { return codes.some((c) => this.down.has(c)); }
  wasPressed(codes) { return codes.some((c) => this.pressed.has(c)); }
  anyPressed(codes) { return this.wasPressed(codes); }

  // 8-way direction from held keys, in absolute screen terms.
  dir8(map) {
    const dx = (this.held(map.right) ? 1 : 0) - (this.held(map.left) ? 1 : 0);
    const dy = (this.held(map.crouch) ? 1 : 0) - (this.held(map.jump) ? 1 : 0);
    if (dx === 0 && dy === 0) return '';
    const v = dy < 0 ? 'N' : dy > 0 ? 'S' : '';
    const h = dx < 0 ? 'W' : dx > 0 ? 'E' : '';
    return v + h;
  }

  // Per-player view of the shared keyboard, plus the motion history.
  player(id, map, frame) {
    const d = this.dir8(map);
    if (d !== this.lastDir[id]) {
      this.lastDir[id] = d;
      if (d) {
        const h = this.hist[id];
        h.push({ d, t: frame });
        while (h.length > HISTORY_MAX) h.shift();
        while (h.length && frame - h[0].t > HISTORY_WINDOW) h.shift();
      }
    }
    return {
      left: this.held(map.left),
      right: this.held(map.right),
      up: this.held(map.jump),
      down: this.held(map.crouch),
      jumpPressed: this.wasPressed(map.jump),
      lpPressed: this.wasPressed(map.lp),
      lkPressed: this.wasPressed(map.lk),
      hpPressed: this.wasPressed(map.hp),
      hkPressed: this.wasPressed(map.hk),
      history: this.hist[id],
      frame,
      special: null, // the CPU brain may name a special directly
    };
  }

  endFrame() { this.pressed.clear(); }
}

// Does `history` contain the relative motion `seq` (tokens like 'D',
// 'DF', 'F', 'B', 'DB') in order, finished recently? Directions are
// relative to `facing`: F is toward the foe, B away, D down.
//
// BUILD 4 window: a real human quarter-circle on a keyboard takes
// 25–35 frames end to end (BUILD 3's 20-frame scan threw the first
// direction away and the move simply never came out — the "Enshin
// can't do specials" bug). Entries up to 34 frames old count, matched
// elements must sit within 16 frames of each other (a wider gap
// restarts the match, so a direction held long ago cannot complete a
// motion by accident), and the final element must land within 10
// frames of the button press.
export function matchMotion(history, frame, facing, seq) {
  const F = facing === 1 ? 'E' : 'W';
  const B = facing === 1 ? 'W' : 'E';
  const abs = seq.map((tok) => {
    let out = '';
    for (const ch of tok) {
      if (ch === 'D') out += 'S';
      else if (ch === 'U') out += 'N';
      else if (ch === 'F') out += F;
      else if (ch === 'B') out += B;
    }
    // Canonical order in dir8 strings is vertical-then-horizontal.
    if (out.length === 2 && (out[0] === 'E' || out[0] === 'W')) out = out[1] + out[0];
    return out;
  });
  let need = 0;
  let lastT = -999;
  let prevT = -999;
  for (const e of history) {
    if (frame - e.t > 34) continue;
    if (need > 0 && e.t - prevT > 16) need = 0; // stale partial motion: restart here
    if (e.d === abs[need]) {
      need++;
      prevT = e.t;
      lastT = e.t;
      if (need === abs.length) break;
    }
  }
  return need === abs.length && frame - lastT <= 10;
}

// BUILD 4: the keyboard ROLL dragon punch — hold toward, then roll to
// down-toward (→, ↘) and press punch. The strict matcher wants a bare
// ↓ between the two, which a rolling keyboard input never produces, so
// rolled uppercuts never came out. Accept the roll when F and DF are
// the last two direction entries, close together and fresh. (A
// quarter-circle ends in a bare F, so this cannot steal fireballs.)
export function matchDpRoll(history, frame, facing) {
  const F = facing === 1 ? 'E' : 'W';
  const DF = facing === 1 ? 'SE' : 'SW';
  const recent = history.filter((e) => frame - e.t <= 34);
  if (recent.length < 2) return false;
  const last = recent[recent.length - 1];
  const prev = recent[recent.length - 2];
  return prev.d === F && last.d === DF &&
    frame - last.t <= 10 && last.t - prev.t <= 14;
}
