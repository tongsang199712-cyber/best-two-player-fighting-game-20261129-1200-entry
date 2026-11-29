// Neon Clash — configuration: arena, fighters, balance.
// All original characters, art and names for this game.

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const GROUND_Y = 622;
export const ARENA_LEFT = 60;
export const ARENA_RIGHT = VIEW_W - 60;
export const ROUND_TIME = 60;
export const ROUNDS_TO_WIN = 2;
export const GRAVITY = 0.85;
export const WALK_PUSH = 0.6;

// One fighter definition. Stats are tuned so every pick feels different:
// Ember hits hard up close, Volt is quick with a long kick, Terra is a slow
// tank with huge reach, Gale jumps highest and strings fast jabs.
export const FIGHTERS = [
  {
    id: 'ember',
    name: 'EMBER',
    title: 'The Furnace Fist',
    main: '#ff4d2e',
    dark: '#a11f0e',
    light: '#ffb347',
    accent: '#ffd23e',
    skin: '#f2c19b',
    pants: '#2b2b3a',
    hair: 'mohawk',
    bulk: 1.0,
    speed: 4.3,
    jump: 13.5,
    punchDamage: 7,
    kickDamage: 11,
    punchRange: 102,
    kickRange: 140,
    punchSpeed: 1.0,
    maxHp: 100,
    taunt: 'Burn bright!',
  },
  {
    id: 'volt',
    name: 'VOLT',
    title: 'The Live Wire',
    main: '#19c8ff',
    dark: '#0a5ea8',
    light: '#a5ecff',
    accent: '#e8fbff',
    skin: '#e8b98d',
    pants: '#12233a',
    hair: 'spiky',
    bulk: 0.92,
    speed: 5.5,
    jump: 14.5,
    punchDamage: 5,
    kickDamage: 8,
    punchRange: 96,
    kickRange: 158,
    punchSpeed: 1.25,
    maxHp: 90,
    taunt: 'Too fast for you!',
  },
  {
    id: 'terra',
    name: 'TERRA',
    title: 'The Mountain',
    main: '#7ac74f',
    dark: '#2f6b1e',
    light: '#c9f29b',
    accent: '#fff3b0',
    skin: '#c98d5f',
    pants: '#3a2b1c',
    hair: 'topknot',
    bulk: 1.28,
    speed: 3.4,
    jump: 12.0,
    punchDamage: 9,
    kickDamage: 14,
    punchRange: 112,
    kickRange: 150,
    punchSpeed: 0.85,
    maxHp: 120,
    taunt: 'Try and move me.',
  },
  {
    id: 'gale',
    name: 'GALE',
    title: 'The Storm Dancer',
    main: '#c05cff',
    dark: '#5e1fa8',
    light: '#e9b8ff',
    accent: '#ff7ad9',
    skin: '#f0c8a0',
    pants: '#241a33',
    hair: 'ponytail',
    bulk: 0.88,
    speed: 5.1,
    jump: 16.5,
    punchDamage: 6,
    kickDamage: 9,
    punchRange: 100,
    kickRange: 148,
    punchSpeed: 1.15,
    maxHp: 95,
    taunt: 'Catch the wind!',
  },
];

export function fighterById(id) {
  return FIGHTERS.find((f) => f.id === id) || FIGHTERS[0];
}

// Attack definitions, in frames at 60fps. Startup / active / recovery.
export const ATTACKS = {
  punch: { startup: 5, active: 4, recovery: 9, hitstun: 13, blockstun: 8, knockback: 4.5, launch: 0 },
  kick: { startup: 10, active: 5, recovery: 15, hitstun: 19, blockstun: 11, knockback: 8, launch: 0 },
  super: { startup: 12, active: 6, recovery: 22, hitstun: 30, blockstun: 16, knockback: 14, launch: -9 },
};

export const METER_PER_HIT_DEALT = 14;
export const METER_PER_HIT_TAKEN = 9;
export const CHIP_DAMAGE = 1;
export const SUPER_DAMAGE_MULT = 2.2;
