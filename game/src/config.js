// Neon Clash DX — BUILD 9 configuration: arena, fighters, frame data.
//
// Four original fighters, each an homage to a classic arcade archetype
// with its own identity, move set and super — no names, art or assets
// from any existing game:
//   SOSUKE    — the all-round karateka: wave, rising fist, cyclone kick.
//   ENSHIN    — the flame prodigy: a three-stage rushing flame chain
//               (the '02 layout: the chain lives on quarter-circle
//               forward), a ground-racing dark flame wave on
//               quarter-circle back, and a diving kick that lands in
//               a burst of flame.
//   GENYA     — the violet claw: ground flame, claw rekka, dash grab.
//   YUKISHIRO — the frail iaido swordsman: the roster's only weapon, the
//               longest reach, dash slashes and afterimage advances.
//
// Frame data is tuned from published Street Fighter II data (T.Akiba's
// tables): light normals start in 3–4f, heavies in 8–12f, a fireball
// takes ~13f to leave the hands, the rising uppercut is strike-
// invulnerable for its first frames, and backward walking runs at
// roughly two thirds of forward speed (Ryu 48 fwd / 32 back).

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const GROUND_Y = 622;
export const ARENA_LEFT = 60;
export const ARENA_RIGHT = VIEW_W - 60;
export const ROUND_TIME = 60;
export const ROUNDS_TO_WIN = 2;
export const GRAVITY = 0.8;
export const BUILD = 'BUILD 9 · NEON CLASH DX';

// Move slots resolve through each fighter's `slots`: the same motions
// (quarter-circle forward + punch, dragon-punch motion + punch,
// quarter-circle back + kick / punch, quarter-circle forward + kick)
// produce a different special for every fighter.
export const FIGHTERS = [
  {
    id: 'sosuke',
    kanji: '苍介',
    name: 'SOSUKE',
    title: 'The Azure Seeker',
    bio: 'A wandering karateka chasing the summit of the fist.',
    main: '#2e6bff', dark: '#122f6e', light: '#9fc2ff', accent: '#ffd23e',
    skin: '#f2c19b', hair: 'band', hairColor: '#20242e',
    outfit: 'gi', top: '#f4f1e8', topLight: '#ffffff', topDark: '#cfc9ba',
    pants: '#ece8db', belt: '#2456c8',
    weapon: 'fist',
    bulk: 1.0, speed: 4.4, backMul: 0.7, jump: 14.5,
    punchRange: 104, kickRange: 142, dmgMul: 1.05, maxHp: 100,
    projSpeedL: 6.5, projSpeedH: 9.2, projDmg: 9, dpDmg: 12, spinDmg: 13,
    slots: { qcfP: 'fireball', dpP: 'dragon', qcbK: 'spin', qcbP: null, qcfK: null, superKind: 'super' },
    moves: { qcfP: 'HADO SURGE', dpP: 'SKYBREAKER', qcbK: 'CYCLONE KICK', superKind: 'VACUUM HADO SURGE' },
    movesList: [
      { motion: '↓→ + P', name: 'HADO SURGE', note: 'energy wave — light slow, heavy fast' },
      { motion: '→↓→ + P', name: 'SKYBREAKER', note: 'rising anti-air, invincible at start' },
      { motion: '↓← + K', name: 'CYCLONE KICK', note: 'airborne rush — L short, H far · UNSAFE if blocked: it drops from the sky' },
      { motion: '↓→ + HP · full meter', name: 'VACUUM HADO SURGE', note: 'three vacuum waves in a row — six hits of pressure' },
    ],
    taunt: 'My fist seeks the summit.',
  },
  {
    id: 'enshin',
    kanji: '炎真',
    name: 'ENSHIN',
    title: 'The Flame Fist Prodigy',
    bio: 'A kung-fu prodigy whose fists carry an undying flame.',
    main: '#ff7a1a', dark: '#8a2b06', light: '#ffc46b', accent: '#ffe95e',
    skin: '#eec39c', hair: 'wild', hairColor: '#5a3a1e',
    outfit: 'jacket', top: '#a31621', topLight: '#d43a2e', topDark: '#5e0d14',
    inner: '#f2ede2', pants: '#2c3550', belt: '#1c1c22',
    weapon: 'flame',
    bulk: 0.95, speed: 4.9, backMul: 0.72, jump: 15.0,
    punchRange: 100, kickRange: 138, dmgMul: 0.95, maxHp: 95,
    projSpeedL: 6.0, projSpeedH: 9.8, projDmg: 9, dpDmg: 13,
    slots: { qcfP: 'chainF1', dpP: 'flamedp', qcbK: 'flykick', qcbP: 'flamewave', qcfK: null, superKind: 'pillarCast' },
    moves: { qcfP: 'WILD FLAME CHAIN', qcbP: 'WILD DARK WAVE', dpP: 'DEMON FLAME RISE', qcbK: 'CRIMSON LOTUS KICK', superKind: 'SERPENT FLAME PILLAR' },
    movesList: [
      { motion: '↓→ + P, then P, P', name: 'WILD FLAME CHAIN', note: 'three-stage rekka — a rushing flame fist wreathed in fire, press P to chase' },
      { motion: '↓← + P', name: 'WILD DARK WAVE', note: 'a flame that races along the ground — light slow, heavy fast' },
      { motion: '→↓→ + P', name: 'DEMON FLAME RISE', note: 'flaming uppercut, huge damage' },
      { motion: '↓← + K', name: 'CRIMSON LOTUS KICK', note: 'diving overhead kick — faster, heavier, and it lands in a burst of flame' },
      { motion: '↓→ + HP · full meter', name: 'SERPENT FLAME PILLAR', note: 'a chain of flame pillars erupts across the stage, one after another' },
    ],
    taunt: 'Burning up — coming through!',
  },
  {
    id: 'genya',
    kanji: '玄夜',
    name: 'GENYA',
    title: 'The Violet Yaksha',
    bio: 'A clawed phantom cursed by violet flame, laughing as he tears in.',
    main: '#9b30ff', dark: '#3c1166', light: '#d9a5ff', accent: '#e08cff',
    skin: '#e8d5c4', hair: 'long', hairColor: '#241a33',
    outfit: 'claw', top: '#33244a', topLight: '#4a3570', topDark: '#1c1130',
    pants: '#1e1830', belt: '#0f0b1c',
    weapon: 'claw',
    bulk: 0.94, speed: 4.6, backMul: 0.7, jump: 15.5,
    punchRange: 106, kickRange: 140, dmgMul: 1.0, maxHp: 98,
    projDmg: 9, dpDmg: 12,
    slots: { qcfP: 'groundflame', dpP: 'clawrise', qcbK: null, qcbP: 'chainC1', qcfK: 'dashgrab', superKind: 'superrave' },
    moves: { qcfP: 'DARK FLAME WAVE', dpP: 'YAKSHA RISE', qcbP: 'NIGHTBLOOM CLAWS', qcfK: 'NIGHTRUNNER SEIZE', superKind: 'YAKSHA RAVE' },
    movesList: [
      { motion: '↓→ + P', name: 'DARK FLAME WAVE', note: 'violet fire that crawls along the ground' },
      { motion: '↓← + P, then P, P', name: 'NIGHTBLOOM CLAWS', note: 'three-stage claw rekka, ends in a slam' },
      { motion: '↓→ + K', name: 'NIGHTRUNNER SEIZE', note: 'afterimage dash grab — ends by shoving the foe flying' },
      { motion: '→↓→ + P', name: 'YAKSHA RISE', note: 'rising claw anti-air' },
      { motion: '↓→ + HP · full meter', name: 'YAKSHA RAVE', note: 'dash-in claw frenzy, ends in a violet burst' },
    ],
    taunt: 'Heh… bleed for the flames.',
  },
  {
    id: 'yukishiro',
    kanji: '雪代',
    name: 'YUKISHIRO',
    title: 'The Frail Sword Saint',
    bio: 'A sickly iaido master. When his blade leaves the sheath, snow falls.',
    main: '#7ad7ff', dark: '#1d4e6e', light: '#d8f4ff', accent: '#ffffff',
    skin: '#f4ddc4', hair: 'tied', hairColor: '#1d2b4a',
    outfit: 'keikogi', top: '#dfe9f5', topLight: '#ffffff', topDark: '#aebfd6',
    pants: '#274a73', belt: '#f4f1e8',
    weapon: 'sword',
    bulk: 0.92, speed: 4.85, backMul: 0.72, jump: 14.0,
    punchRange: 118, kickRange: 150, swordRange: 132, dmgMul: 0.85, maxHp: 93,
    dpDmg: 12, fastNormals: 1,
    slots: { qcfP: 'iaidash', dpP: 'swallow', qcbK: 'phantom', qcbP: 'snow', qcfK: null, superKind: 'supercut' },
    moves: { qcfP: 'IAI: CRESCENT MOON', dpP: 'SWALLOW RETURN', qcbK: 'PHANTOM ADVANCE', qcbP: 'FINE SNOW SLASHES', superKind: 'SWALLOW REQUIEM' },
    movesList: [
      { motion: '↓→ + P', name: 'IAI: CRESCENT MOON', note: 'dash draw-slash — longest reach, and the cut sends a sword-ki wave flying' },
      { motion: '→↓→ + P', name: 'SWALLOW RETURN', note: 'leaping arc slash, hunts jump-ins · briefly invincible on the rise, with a rising sword-ki arc' },
      { motion: '↓← + K', name: 'PHANTOM ADVANCE', note: 'afterimage dash slash, slips shots' },
      { motion: '↓← + P', name: 'FINE SNOW SLASHES', note: 'five advancing cuts, the last knocks down · the first cut sends a sword-ki wave' },
      { motion: '↓→ + HP · full meter', name: 'SWALLOW REQUIEM', note: 'a requiem of afterimage cuts, ending in one blinding flash' },
    ],
    taunt: 'Forgive me… the snow must fall.',
  },
];

export function fighterById(id) {
  return FIGHTERS.find((f) => f.id === id) || FIGHTERS[0];
}

// Rekka chains: pressing punch during the follow-up window of a chain
// stage starts the next stage.
export const CHAINS = { chainF1: 'chainF2', chainF2: 'chainF3', chainC1: 'chainC2', chainC2: 'chainC3' };

// Attack frame data, in frames at 60fps: startup / active / recovery.
// level: 'mid' (any guard), 'low' (must guard crouching), 'high'
// (overhead — must guard standing), 'throw' (unblockable).
// hard: hard knockdown. hitstop: freeze frames on contact.
// step: forward glide (px/frame) during startup — rekka stages advance.
// invuln: strike-invulnerable frames granted at move start — BUILD 4
// keeps these inside the rising family's startup segment only, so the
// fall and the landing stay fully punishable.
// landLag: extra landing recovery for the rising anti-air family
// (BUILD 4: a whiffed uppercut is a free heavy punish, arcade-hard).
// riseVy / riseVx: launch velocity of the rising anti-air family.
//
// BUILD 4 punish rule: every special's recovery is tuned so a blocked
// or whiffed special leaves the attacker in recovery long enough for
// the foe's heavy punch (8f startup) to connect — on-block frame
// difference (hitstop-2 + blockstun - active - recovery) is -10 or
// worse for every strike special; the dash/cast family is checked by
// total duration instead (see the self-test's whiff-punish cases).
export const ATTACKS = {
  lp:  { startup: 4,  active: 3, recovery: 8,  dmg: 5,  hitstun: 11, blockstun: 7,  kb: 3,   launch: 0,     level: 'mid', hard: false, hitstop: 3, chip: 0 },
  hp:  { startup: 8,  active: 4, recovery: 16, dmg: 9,  hitstun: 16, blockstun: 10, kb: 6,   launch: 0,     level: 'mid', hard: false, hitstop: 5, chip: 1 },
  lk:  { startup: 6,  active: 3, recovery: 10, dmg: 6,  hitstun: 12, blockstun: 8,  kb: 4,   launch: 0,     level: 'mid', hard: false, hitstop: 3, chip: 0 },
  hk:  { startup: 12, active: 4, recovery: 20, dmg: 11, hitstun: 20, blockstun: 12, kb: 9,   launch: -4,    level: 'mid', hard: false, hitstop: 6, chip: 1 },
  clp: { startup: 4,  active: 3, recovery: 9,  dmg: 4,  hitstun: 10, blockstun: 7,  kb: 2.5, launch: 0,     level: 'low', hard: false, hitstop: 3, chip: 0 },
  clk: { startup: 7,  active: 3, recovery: 12, dmg: 5,  hitstun: 12, blockstun: 8,  kb: 4,   launch: 0,     level: 'low', hard: false, hitstop: 3, chip: 0 },
  chp: { startup: 9,  active: 4, recovery: 17, dmg: 8,  hitstun: 16, blockstun: 10, kb: 6,   launch: 0,     level: 'mid', hard: false, hitstop: 5, chip: 1 },
  chk: { startup: 11, active: 4, recovery: 22, dmg: 9,  hitstun: 18, blockstun: 11, kb: 7,   launch: 0,     level: 'low', hard: true,  hitstop: 6, chip: 1 },
  // Sosuke — wave / rising fist / cyclone.
  fireball: { startup: 13, active: 1, recovery: 26, dmg: 0, hitstun: 14, blockstun: 9, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 1, weapon: 'fist' },
  // BUILD 7: the whole rising family hits like a truck — hitstop 10
  // (a heavy punch is 5) and a taller launch, so a connected rise
  // reads as SLAMMED down, not floated: launch + hard knockdown.
  dragon:   { startup: 5,  active: 12, recovery: 14, dmg: 0, hitstun: 22, blockstun: 12, kb: 6, launch: -13.5, level: 'mid', hard: true, hitstop: 10, chip: 2, invuln: 7, landLag: 10, riseVy: -14.2, riseVx: 2.3, weapon: 'fist' },
  spin:     { startup: 8,  active: 60, recovery: 26, dmg: 0, hitstun: 13, blockstun: 9, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 5, chip: 1, weapon: 'fist' },
  super:    { startup: 16, active: 1, recovery: 56, dmg: 6, hitstun: 20, blockstun: 12, kb: 8, launch: -5, level: 'mid', hard: true, hitstop: 9, chip: 2, weapon: 'fist' },
  // Enshin — flame rekka / dark flame wave / flame rise / diving kick / pillar cast.
  // BUILD 6 (the '02 layout the user asked for): the three-stage
  // flame chain is back on QCF+P where it belongs, with a bigger
  // rushing step and a flame-eruption hitbox — at mid range it is
  // SEEN and it CONNECTS, it is not a fist swung at empty air. The
  // dark flame wave moved to QCB+P (BUILD 5's flamewave, untouched
  // input feel, light slow / heavy fast).
  flamewave: { startup: 13, active: 1, recovery: 25, dmg: 0, hitstun: 14, blockstun: 9, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 1, weapon: 'flame' },
  chainF1: { startup: 7, active: 3, recovery: 17, dmg: 7, hitstun: 13, blockstun: 8, kb: 3, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 0, step: 9.5, weapon: 'flame' },
  chainF2: { startup: 6, active: 3, recovery: 17, dmg: 7, hitstun: 13, blockstun: 8, kb: 3, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 0, step: 5.0, weapon: 'flame' },
  chainF3: { startup: 8, active: 4, recovery: 21, dmg: 9, hitstun: 18, blockstun: 10, kb: 6, launch: -7, level: 'mid', hard: true, hitstop: 6, chip: 1, step: 4.0, weapon: 'flame' },
  flamedp: { startup: 5, active: 12, recovery: 15, dmg: 0, hitstun: 22, blockstun: 12, kb: 6, launch: -13, level: 'mid', hard: true, hitstop: 10, chip: 2, invuln: 7, landLag: 10, riseVy: -13.6, riseVx: 2.0, weapon: 'flame' },
  // BUILD 6 buff (was startup 9 / dmg 11 / blockstun 10 / landing
  // recovery 20 — all risk, no reward): it leaves the ground 2f
  // sooner, hits for 15, holds the guard 4f longer, lands in 12f,
  // bounces off a guard instead of dying at the foe's feet, and its
  // landing bursts into a fan of flame (see spawnFlameSplash).
  // BUILD 7: SPEED — one more frame off the startup and the dive
  // itself launches far faster (see updateFlykick: vx 8.6 -> 12.4).
  // Damage / guard bounce / landing recovery stay at BUILD 6 values.
  flykick: { startup: 6, active: 34, recovery: 12, dmg: 15, hitstun: 18, blockstun: 14, kb: 7, launch: -5, level: 'high', hard: false, hitstop: 7, chip: 1, weapon: 'flame' },
  pillarCast: { startup: 18, active: 1, recovery: 40, dmg: 0, hitstun: 14, blockstun: 9, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 5, chip: 1, weapon: 'flame' },
  // Genya — ground flame / claw rekka / rising claw / dash grab / rave.
  groundflame: { startup: 12, active: 1, recovery: 24, dmg: 0, hitstun: 14, blockstun: 9, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 1, weapon: 'claw' },
  chainC1: { startup: 6, active: 3, recovery: 16, dmg: 6, hitstun: 12, blockstun: 7, kb: 3, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 0, step: 5.0, weapon: 'claw' },
  chainC2: { startup: 6, active: 3, recovery: 16, dmg: 6, hitstun: 12, blockstun: 7, kb: 3, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 0, step: 5.0, weapon: 'claw' },
  chainC3: { startup: 7, active: 4, recovery: 19, dmg: 8, hitstun: 16, blockstun: 9, kb: 6, launch: 0, level: 'mid', hard: true, hitstop: 6, chip: 1, step: 4.0, weapon: 'claw' },
  clawrise: { startup: 5, active: 11, recovery: 15, dmg: 0, hitstun: 20, blockstun: 11, kb: 6, launch: -12.5, level: 'mid', hard: true, hitstop: 10, chip: 2, invuln: 7, landLag: 10, riseVy: -13.8, riseVx: 2.2, weapon: 'claw' },
  dashgrab: { startup: 5, active: 26, recovery: 18, dmg: 0, hitstun: 0, blockstun: 0, kb: 0, launch: 0, level: 'throw', hard: true, hitstop: 4, chip: 0, weapon: 'claw' },
  superrave: { startup: 6, active: 30, recovery: 20, dmg: 0, hitstun: 0, blockstun: 0, kb: 0, launch: 0, level: 'throw', hard: true, hitstop: 5, chip: 0, weapon: 'claw' },
  // Yukishiro — iaido dash slash / swallow / phantom / fine snow / requiem.
  iaidash: { startup: 6, active: 5, recovery: 14, dmg: 11, hitstun: 15, blockstun: 9, kb: 6, launch: 0, level: 'mid', hard: false, hitstop: 6, chip: 1, weapon: 'sword' },
  swallow: { startup: 5, active: 12, recovery: 15, dmg: 0, hitstun: 20, blockstun: 11, kb: 6, launch: -12, level: 'mid', hard: true, hitstop: 7, chip: 2, invuln: 10, landLag: 10, riseVy: -12.8, riseVx: 3.6, weapon: 'sword' },
  phantom: { startup: 8, active: 5, recovery: 13, dmg: 10, hitstun: 14, blockstun: 8, kb: 5, launch: 0, level: 'mid', hard: false, hitstop: 6, chip: 1, weapon: 'sword' },
  // BUILD 6 balance trim: snow 4 -> 3 per cut. Enshin's BUILD 6 buffs
  // lowered the roster's counter ceiling (Genya farms him less), so
  // Yukishiro pays damage — never range — to stay under it.
  snow:    { startup: 9, active: 30, recovery: 18, dmg: 3, hitstun: 10, blockstun: 6, kb: 2, launch: 0, level: 'mid', hard: false, hitstop: 4, chip: 0, weapon: 'sword' },
  supercut: { startup: 6, active: 30, recovery: 20, dmg: 0, hitstun: 0, blockstun: 0, kb: 0, launch: 0, level: 'throw', hard: true, hitstop: 5, chip: 0, weapon: 'sword' },
  // BUILD 9: the universal throw, rebuilt as a real staged grab
  // (see Fighter.updateThrow): 5f startup — one frame SLOWER than a
  // light punch, so a strike thrown out on the same frame beats it
  // (the arcade priority rule) — 2 active grab frames, and a long,
  // honestly punishable whiff recovery. Damage is flat 12 for the
  // whole roster (attackData keeps the table value for 'throw').
  // The slam itself plays out over the hold script, not these frames.
  throw:   { startup: 5, active: 2, recovery: 20, dmg: 12, hitstun: 24, blockstun: 0, kb: 11, launch: -5, level: 'throw', hard: true, hitstop: 9, chip: 0 },
};

// Cyclone kick travel, per button strength (SF2: the heavy button flies
// roughly twice as far as the light one). vx is px/frame while hovering.
export const SPIN_TRAVEL = {
  L: { travel: 34, vx: 7.6, maxHits: 3, gap: 9 },
  H: { travel: 52, vx: 9.2, maxHits: 4, gap: 9 },
};
export const SPIN_HOVER = 54; // px above the floor while travelling
export const SPIN_RISE_VY = -4.4;

export const PROJECTILE = { r: 17, superR: 30, life: 240 };
// BUILD 9: the throw's reach, measured as the GAP between the two
// bodies' edges (centre distance minus both half-widths). Bodies in
// contact sit at a gap of about -6, so 48 buys a step-in throw —
// point blank, but not pixel-perfect.
export const THROW_RANGE = 48;
export const METER_PER_HIT_DEALT = 12;
export const METER_PER_HIT_TAKEN = 8;
export const METER_PER_BLOCK = 5;

// Shared normal-move notes shown under every move list.
export const NORMAL_NOTES = [
  { motion: 'P / K', name: 'LIGHT & HEAVY STRIKES', note: 'crouch + HK sweeps into a hard knockdown' },
  { motion: 'jump + P/K', name: 'AIR ATTACK', note: 'an overhead — must be guarded standing' },
  { motion: 'LP + LK · close', name: 'THROW', note: 'unblockable, slams the foe down' },
  { motion: 'hold ←', name: 'WALK BACK / GUARD', note: 'hold away to walk back; you guard while holding it' },
];
