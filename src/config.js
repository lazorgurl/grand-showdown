// Central tuning for GRAND SHOWDOWN.

export const TEAMS = [
  { id: 0, name: 'THE OVERDOGS',  color: 0xff8c3b, css: '#ff8c3b' },
  { id: 1, name: 'THE SOCIALITES', color: 0xff5fa2, css: '#ff5fa2' },
  { id: 2, name: 'THE JET SETTERS', color: 0x27c5dd, css: '#27c5dd' },
  { id: 3, name: 'THE BIG SPLASH', color: 0x8b5cff, css: '#8b5cff' },
];
export const PLAYER_TEAM = 0;
export const TEAM_SIZE = 3;

export const CLASSES = {
  light: {
    key: 'light', name: 'LIGHT', tag: 'FAST · FRAGILE · FURIOUS',
    hp: 150, speed: 7.6, sprintMult: 1.32, jumpVel: 8.6,
    weapon: 'smg', nades: 2, scale: 0.92,
    bars: { HP: 0.35, SPEED: 1.0, FIREPOWER: 0.55 },
  },
  medium: {
    key: 'medium', name: 'MEDIUM', tag: 'THE ALL-ROUNDER',
    hp: 250, speed: 6.7, sprintMult: 1.28, jumpVel: 8.2,
    weapon: 'rifle', nades: 2, scale: 1.0,
    bars: { HP: 0.62, SPEED: 0.72, FIREPOWER: 0.7 },
  },
  heavy: {
    key: 'heavy', name: 'HEAVY', tag: 'WALL? WHAT WALL.',
    hp: 350, speed: 5.8, sprintMult: 1.22, jumpVel: 7.8,
    weapon: 'lmg', nades: 3, scale: 1.1,
    bars: { HP: 1.0, SPEED: 0.45, FIREPOWER: 0.9 },
  },
};

export const WEAPONS = {
  smg: {
    name: 'XP-54 SMG', rpm: 800, damage: 15, headshotMult: 1.0, mag: 32, reserve: 128,
    reload: 1.55, spread: 0.028, adsSpread: 0.012, range: 26, falloffEnd: 62, minDmgMult: 0.45,
    auto: true, pellets: 1, tracer: 0xffe08a, kick: 0.011, chunkDamage: 6,
  },
  rifle: {
    name: 'AKM RIFLE', rpm: 600, damage: 22, headshotMult: 1.0, mag: 30, reserve: 120,
    reload: 1.9, spread: 0.02, adsSpread: 0.007, range: 34, falloffEnd: 80, minDmgMult: 0.5,
    auto: true, pellets: 1, tracer: 0x9be7ff, kick: 0.016, chunkDamage: 9,
  },
  lmg: {
    name: 'M60 LMG', rpm: 540, damage: 21, headshotMult: 1.0, mag: 70, reserve: 140,
    reload: 3.1, spread: 0.034, adsSpread: 0.016, range: 30, falloffEnd: 75, minDmgMult: 0.5,
    auto: true, pellets: 1, tracer: 0xffa46a, kick: 0.02, chunkDamage: 12,
  },
};

export const GRENADE = {
  fuse: 2.2, throwVel: 17, upBoost: 4.5,
  damageAgents: 115, agentRadius: 6.5,
  damageChunks: 340, chunkRadius: 6.0,
  impulse: 14,
};
// Explosions from destroyed red barrels etc.
export const BARREL_BOOM = {
  damageAgents: 90, agentRadius: 5.5, damageChunks: 300, chunkRadius: 5.0, impulse: 12,
};

export const MATCH = {
  duration: 8 * 60,          // seconds
  countdown: 3,
  respawnDelay: 7,
  vaultValue: 10000,
  killReward: 200,
  cashoutTime: 75,           // seconds a cashout runs before banking
  firstVaultAt: 12,
  nextVaultDelay: 35,        // after previous vault is deposited/secured
  pickupTime: 1.4,           // channel seconds
  depositTime: 2.0,
  stealTime: 4.0,
  interactRange: 3.0,
};

export const CHUNK = {
  wallHp: 130, floorHp: 170, crateHp: 60, barrelHp: 24,
  bulletChipsMin: 1,         // bullets also chip chunks (weapon.chunkDamage used)
  maxDebris: 170,            // live debris bodies cap
  debrisLife: 5.5,
  collapseDelay: 0.35,       // seconds between destruction and integrity check cascade steps
};

export const ARENA = {
  size: 116,                 // square, meters
  wallHeight: 14,
  cell: 2,                   // nav grid cell size
  floorY: [0, 3.3, 6.6, 9.9],// walkable levels
};

export const BOTS = {
  thinkHz: 6,
  viewDist: 48,
  fov: Math.PI * 0.62,       // ~112 deg
  aimErrBase: 0.055,         // radians
  aimErrMove: 0.05,
  reactionMs: [240, 520],
  burst: [3, 7],
  grenadeChance: 0.35,       // when conditions are right
  separation: 2.2,
};

export const PHYS = {
  gravity: -23,
  agentRadius: 0.46,
  agentEye: 0.62,            // eye offset above body center
  stepRayLen: 1.35,
};
