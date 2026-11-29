// Neon Clash — keyboard input. Two players share one keyboard.
// P1: A/D move, W jump, S crouch, F punch, G kick, H block.
// P2: Arrow keys move/jump/crouch, Numpad1 (or ,) punch, Numpad2 (or .) kick,
//     Numpad3 (or /) block. Enter confirms, M mutes, Esc goes to the title.

export const P1_KEYS = {
  left: ['KeyA'],
  right: ['KeyD'],
  jump: ['KeyW'],
  crouch: ['KeyS'],
  punch: ['KeyF'],
  kick: ['KeyG'],
  block: ['KeyH'],
};

export const P2_KEYS = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  jump: ['ArrowUp'],
  crouch: ['ArrowDown'],
  punch: ['Numpad1', 'Comma'],
  kick: ['Numpad2', 'Period'],
  block: ['Numpad3', 'Slash'],
};

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set(); // edge-triggered, consumed each frame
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

  // Per-player view of the shared keyboard.
  player(map) {
    return {
      left: this.held(map.left),
      right: this.held(map.right),
      jump: this.held(map.jump),
      crouch: this.held(map.crouch),
      block: this.held(map.block),
      punchPressed: this.wasPressed(map.punch),
      kickPressed: this.wasPressed(map.kick),
      jumpPressed: this.wasPressed(map.jump),
    };
  }

  endFrame() { this.pressed.clear(); }
}
