// Neon Clash DX — configuration: arena, fighters, frame data.
// All original characters, art and names for this game. The move set is a
// homage to classic 2D arcade fighters: quarter-circle projectiles, a
// rising anti-air uppercut, a rushing spin kick and a full-meter super,
// all performed with real command motions and an input buffer.

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const GROUND_Y = 622;
export const ARENA_LEFT = 60;
export const ARENA_RIGHT = VIEW_W - 60;
export const ROUND_TIME = 60;
export const ROUNDS_TO_WIN = 2;
export const GRAVITY = 0.85;
export const WALK_PUSH = 0.6;
export const BUILD = 'BUILD 2 · NEON CLASH DX';

// One fighter definition. Stats are tuned so every pick feels different:
// Ember hits hard up close, Volt is quick with a fast fireball, Terra is a
// slow tank whose specials crush, Gale jumps highest and strings fast jabs.
// Special-move damage/speed live here so the roster plays differently,
// while the motions themselves are shared (classic arcade layout).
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
    punchRange: 104,
    kickRange: 142,
    dmgMul: 1.15,
    maxHp: 100,
    projSpeed: 7.5,
    projDmg: 9,
    dpDmg: 12,
    spinDmg: 12,
    moves: { proj: 'PYRE SHOT', dp: 'RISING FURNACE', spin: 'CYCLONE HEEL', super: 'INFERNO NOVA' },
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
    punchRange: 98,
    kickRange: 160,
    dmgMul: 0.9,
    maxHp: 90,
    projSpeed: 9.5,
    projDmg: 7,
    dpDmg: 13,
    spinDmg: 9,
    moves: { proj: 'ARC BOLT', dp: 'THUNDER RISING', spin: 'STATIC CYCLONE', super: 'GIGAVOLT NOVA' },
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
    punchRange: 114,
    kickRange: 152,
    dmgMul: 1.3,
    maxHp: 120,
    projSpeed: 6.5,
    projDmg: 11,
    dpDmg: 15,
    spinDmg: 15,
    moves: { proj: 'BOULDER WAVE', dp: 'MOUNTAIN RISING', spin: 'SEISMIC CYCLONE', super: 'CONTINENT NOVA' },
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
    punchRange: 102,
    kickRange: 150,
    dmgMul: 0.95,
    maxHp: 95,
    projSpeed: 8.5,
    projDmg: 8,
    dpDmg: 11,
    spinDmg: 10,
    moves: { proj: 'GALE SHARD', dp: 'CYCLONE RISING', spin: 'TEMPEST HEEL', super: 'HURRICANE NOVA' },
    taunt: 'Catch the wind!',
  },
];

export function fighterById(id) {
  return FIGHTERS.find((f) => f.id === id) || FIGHTERS[0];
}

// Attack frame data, in frames at 60fps: startup / active / recovery.
// level: 'mid' (any guard), 'low' (must guard crouching), 'high'
// (overhead — must guard standing). hard: causes a hard knockdown.
// hitstop: frames the whole game freezes on contact (the "thud").
export const ATTACKS = {
  lp:  { startup: 4,  active: 3, recovery: 8,  dmg: 5,  hitstun: 11, blockstun: 7,  kb: 3,   launch: 0,    level: 'mid', hard: false, hitstop: 3, chip: 0 },
  hp:  { startup: 8,  active: 4, recovery: 16, dmg: 9,  hitstun: 16, blockstun: 10, kb: 6,   launch: 0,    level: 'mid', hard: false, hitstop: 5, chip: 1 },
  lk:  { startup: 6,  active: 3, recovery: 10, dmg: 6,  hitstun: 12, blockstun: 8,  kb: 4,   launch: 0,    level: 'mid', hard: false, hitstop: 3, chip: 0 },
  hk:  { startup: 12, active: 4, recovery: 20, dmg: 11, hitstun: 20, blockstun: 12, kb: 9,   launch: -4,   level: 'mid', hard: false, hitstop: 6, chip: 1 },
  clp: { startup: 4,  active: 3, recovery: 9,  dmg: 4,  hitstun: 10, blockstun: 7,  kb: 2.5, launch: 0,    level: 'low', hard: false, hitstop: 3, chip: 0 },
  clk: { startup: 7,  active: 3, recovery: 12, dmg: 5,  hitstun: 12, blockstun: 8,  kb: 4,   launch: 0,    level: 'low', hard: false, hitstop: 3, chip: 0 },
  chp: { startup: 9,  active: 4, recovery: 17, dmg: 8,  hitstun: 16, blockstun: 10, kb: 6,   launch: 0,    level: 'mid', hard: false, hitstop: 5, chip: 1 },
  chk: { startup: 11, active: 4, recovery: 22, dmg: 9,  hitstun: 18, blockstun: 11, kb: 7,   launch: 0,    level: 'low', hard: true,  hitstop: 6, chip: 1 },
  fireball: { startup: 13, active: 1, recovery: 26, dmg: 0, hitstun: 14, blockstun: 9, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 1 },
  dragon:   { startup: 5,  active: 12, recovery: 14, dmg: 0, hitstun: 22, blockstun: 12, kb: 6, launch: -12.5, level: 'mid', hard: true, hitstop: 6, chip: 2 },
  spin:     { startup: 10, active: 14, recovery: 12, dmg: 0, hitstun: 13, blockstun: 9, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 1 },
  super:    { startup: 16, active: 1, recovery: 30, dmg: 28, hitstun: 26, blockstun: 14, kb: 12, launch: -6, level: 'mid', hard: true, hitstop: 9, chip: 4 },
  throw:    { startup: 3,  active: 2, recovery: 16, dmg: 11, hitstun: 24, blockstun: 0, kb: 11, launch: -5, level: 'throw', hard: true, hitstop: 6, chip: 0 },
};

export const PROJECTILE = { r: 17, superR: 30, life: 240 };
export const THROW_RANGE = 96;
export const METER_PER_HIT_DEALT = 12;
export const METER_PER_HIT_TAKEN = 8;
export const METER_PER_BLOCK = 5;
