export const Config = {
  TILE: 40,
  COLS: 18,
  ROWS: 32,
  WORLD_W: 720,   // 18 * 40 (Mansion)
  WORLD_H: 1280,  // 32 * 40 (Mansion)
  // 3-Sided Cursed Forest wrapping North (Top), West (Left), and East (Right) of the 6-Room Mansion
  // South (y = 1280..1680) remains exclusively anchored to the Hell Zone.
  WOODS_MIN_X: -520,
  WOODS_MAX_X: 1240,
  WOODS_MIN_Y: -520,
  WOODS_MAX_Y: 0,
  WOODS_FLANK_MAX_Y: 1240,
  WOODS_GATE_X: 360,
  WOODS_GATE_Y: 20,
  WOODS_GATE_HALF_W: 76,
  WEST_GATE_X: 0,
  WEST_GATE_Y: 820,
  EAST_GATE_X: 720,
  EAST_GATE_Y: 820,
  SIDE_GATE_HALF_H: 58,
  TOTAL_MIN_X: -520,
  TOTAL_MAX_X: 1240,
  TOTAL_MIN_Y: -520,
  TOTAL_MAX_Y: 1280,
  VIEW_W: 450,    // Logical 9:16 portrait viewport
  VIEW_H: 800,
  CAM_ZOOM: 1.0,  // 450x800 over 720x1280 = 1.6x natural zoom-in
  SCOUT_ZOOM_MIN: 0.25,
  SCOUT_ZOOM_MAX: 1.35,
  SCOUT_ZOOM_FIT: 0.27,
  MAX_DPR: 2,
  MAX_DT: 0.05,
  MAX_PARTICLES: 120,
  MAX_FLOATING_TEXTS: 25,
  HUD_SYNC_INTERVAL: 0.15,

  MATCHMAKING_TIME: 3.5,
  PREP_TIME: 16,
  NIGHT_TIME: 45,
  DAY_TIME: 25,
  TOTAL_TIME: 210, // 3:30

  CENTER_X: 360,
  CENTER_Y: 640,
  CIRCLE_R: 54,

  // 3-Sided Cursed Forest gameplay tuning
  WOODS_SPEED_MULT: 1.12,
  WOODS_MAX_ZOMBIES: 9,
  WOODS_MAX_SIMULTANEOUS_AGGRO: 2,
  WOODS_AGGRO_CAP_RADIUS: 420,
  WOODS_ZOMBIE_HP: 105,
  WOODS_ZOMBIE_SPD: 54,
  WOODS_ZOMBIE_DMG: 14,
  WOODS_ZOMBIE_ATK_CD: 1.05,
  WOODS_ZOMBIE_KILL_CASH: 18,
  ZOMBIE_ARCHETYPES: {
    stalker: {
      baseHp: 105,
      patrolSpd: 64,
      sprintSpd: 116,
      dmg: 14,
      atkCd: 1.05,
      windupDur: 0.30,
      radius: 11,
      aggroRange: 195,
      sightRange: 195,
      visionHalfAngle: 0.66,
      bodyBumpRange: 34,
      armorDr: 0,
    },
    brute: {
      baseHp: 260,
      spd: 58,
      maxSpd: 78,
      dmg: 28,
      doorDmg: 34,
      atkCd: 1.42,
      windupDur: 0.64,
      radius: 16.5,
      hearRange: 345,
      armorDr: 0.45,
      playerGunBonusMult: 1.3,
    },
  },
  WOODS_SHOTGUN_AUTO_RANGE: 175,
  EXTRACTION_PANIC_SEC: 10,
  CLOSE_CALL_SEC: 3,
  CLOSE_CALL_BONUS: 25,
  BLACK_MARKET_REPAIR_COST: 120,
  EMERALD_SELL_CASH: 100,
  WOODS_EMERALD_MIN_COUNT: 3,
  WOODS_EMERALD_MAX_COUNT: 4,
  WOODS_EMERALD_MAX_Y: -220,
  BLOOD_BAIT_BASE_COST: 110,
  BLOOD_BAIT_COST_STEP: 40,
  BLOOD_BAIT_CD: 25,
  BLOOD_BAIT_DURATION: 16,
  BLOOD_BAIT_ORB_FLIGHT: 0.72,
  MUTATION_EMERALD_COST: 1,
  SLOT_UNLOCK_EMERALD_COST: 1,
  MUTATION_TOAST_DUR: 1.6,
  MUTATION_INFERNO_DPS: 10,
  MUTATION_INFERNO_DUR: 4.0,
  MUTATION_CRYO_SLOW: 0.3,
  MUTATION_CRYO_DUR: 2.0,
  MUTATION_VOLT_EVERY: 4,
  MUTATION_VOLT_DMG: 45,
  MUTATION_VOLT_STUN: 0.35,
  MUTATION_SIPHON_CASH: 3,
  MUTATION_SIPHON_OUTPUT_BOOST: 0.45,
  MUTATION_EXEC_CHANCE: 0.25,
  MUTATION_EXEC_MULT: 2.2,

  START_CASH: 45,
  BEDS: [
    { inc: 4, cost: 0 },
    { inc: 6, cost: 25 },
    { inc: 10, cost: 60 },
    { inc: 15, cost: 130 },
    { inc: 22, cost: 260 },
    { inc: 32, cost: 500 },
  ],
  DOORS: [
    { hp: 220, cost: 0, emeraldCost: 0, name: 'Wooden Door' },
    { hp: 420, cost: 20, emeraldCost: 0, name: 'Iron-Bound Door' },
    { hp: 720, cost: 50, emeraldCost: 0, name: 'Steel Door' },
    { hp: 1150, cost: 110, emeraldCost: 0, name: 'Blast Vault' },
    { hp: 1650, cost: 220, emeraldCost: 1, name: 'Cyber Vault' },
    { hp: 2350, cost: 420, emeraldCost: 2, name: 'Omega Vault' },
  ],
  PRINTERS: [
    { inc: 3, cost: 35, emeraldCost: 0, name: 'Money Printer' },
    { inc: 7, cost: 50, emeraldCost: 0, name: 'Fast Printer' },
    { inc: 14, cost: 95, emeraldCost: 0, name: 'Turbo Press' },
    { inc: 26, cost: 190, emeraldCost: 1, name: 'Gold Mint' },
    { inc: 45, cost: 360, emeraldCost: 2, name: 'Mega Mint' },
  ],
  TURRETS: [
    { dps: 14, cd: 0.42, rng: 250, cost: 45, emeraldCost: 0, name: 'Auto Turret', laser: false },
    { dps: 22, cd: 0.36, rng: 270, cost: 65, emeraldCost: 0, name: 'Heavy Turret', laser: false },
    { dps: 35, cd: 0.3, rng: 290, cost: 125, emeraldCost: 0, name: 'Twin Laser', laser: true },
    { dps: 52, cd: 0.26, rng: 310, cost: 240, emeraldCost: 1, name: 'Plasma Twin', laser: true },
    { dps: 78, cd: 0.22, rng: 330, cost: 450, emeraldCost: 2, name: 'Omega Laser', laser: true },
  ],
  FROST_COILS: [
    { slow: 0.35, dur: 2.5, dps: 4, cd: 0.72, rng: 255, cost: 65, emeraldCost: 0, name: 'Frost Coil' },
    { slow: 0.42, dur: 2.8, dps: 7, cd: 0.64, rng: 275, cost: 95, emeraldCost: 0, name: 'Cryo Spire' },
    { slow: 0.47, dur: 3.0, dps: 11, cd: 0.56, rng: 295, cost: 165, emeraldCost: 0, name: 'Glacier Pylon' },
    { slow: 0.5, dur: 3.2, dps: 16, cd: 0.5, rng: 315, cost: 280, emeraldCost: 1, name: 'Absolute Zero' },
  ],
  REPAIR_DRONES: [
    { hps: 12, cost: 75, emeraldCost: 0, name: 'Repair Drone' },
    { hps: 20, cost: 110, emeraldCost: 0, name: 'Med-Bot Mk2' },
    { hps: 32, cost: 185, emeraldCost: 0, name: 'Aegis Drone' },
    { hps: 48, cost: 310, emeraldCost: 1, name: 'Nano Swarm' },
  ],
  OVERCLOCK_NODES: [
    { boost: 0.35, cost: 90, emeraldCost: 0, name: 'Overclock Node' },
    { boost: 0.55, cost: 135, emeraldCost: 0, name: 'Hyper Node' },
    { boost: 0.75, cost: 220, emeraldCost: 0, name: 'Quantum Core' },
  ],
  SELL_REFUND_RATIO: 0.7,
  FROST_MAX_SLOW: 0.35,
  GUNS: [
    { dmg: 0, cost: 0, emeraldCost: 0 },
    { dmg: 28, cost: 35, emeraldCost: 0 },
    { dmg: 40, cost: 80, emeraldCost: 0 },
    { dmg: 56, cost: 160, emeraldCost: 1 },
    { dmg: 76, cost: 300, emeraldCost: 2 },
  ],
  MONSTERS: [
    { hp: 520, dmg: 20, atkCd: 1.18, spd: 136, xp: 160 },
    { hp: 880, dmg: 34, atkCd: 1.06, spd: 144, xp: 240 },
    { hp: 1380, dmg: 52, atkCd: 0.96, spd: 152, xp: 300 },
    { hp: 2000, dmg: 75, atkCd: 0.88, spd: 160, xp: 420 },
    { hp: 2750, dmg: 102, atkCd: 0.82, spd: 168, xp: 9999 },
  ],
  MONSTER_DOOR_XP: 8, // Measured XP per door hit
  MONSTER_NIGHT_PASSIVE_XP_PER_SEC: 2.2, // Capped NIGHT Threat XP -> ~Lv.3-4 late game at Account Lv.1
  MONSTER_KILL_XP: 45,
  MONSTER_BOT_KILL_XP: 95, // Controlled XP surge when Monster eliminates a Survivor bot
  MONSTER_BOT_KILL_DMG_BONUS_PCT: 0.14, // +14% permanent attack growth per Survivor kill
  MONSTER_BOT_KILL_HP_BONUS_PCT: 0.05, // +5% permanent max HP growth per Survivor kill
  MONSTER_BOT_KILL_HEAL_PCT: 0.12, // Modest +12% bloodlust heal on kill (never full heal)
  BOT_MONSTER_DMG_MULT: 0.30, // Strong bot-vs-boss damage mitigation so bot turrets repel, never melt Monster off-screen
  BOT_MONSTER_NONLETHAL_FLOOR_PCT: 0.36, // Bot damage can NEVER drop AI Monster below 36% HP (Human Player is always decisive killer)
  MONSTER_EVOLVE_HEAL_PCT: 0.18, // +18% max HP flat bonus on level-up (never full-heal)
  MONSTER_HUNTER_SPEED_MULT: 1.26, // +26% chase speed when actively chasing a spotted survivor in vision cone
  MONSTER_RETREAT_HP_PCT: 0.26, // Drop below ~26% HP triggers Wounded Escape toward bottom Hell Zone (unreachable via bot damage alone)
  MONSTER_RETARGET_DMG_PCT: 0.24, // Losing >24% max HP at one door triggers break-off & Player-Target Cooldown
  DRAWER_INPUT_GUARD_MS: 280, // Mobile ghost-click guard after opening room build/action drawer
  EMERGENCY_REPAIR_CD: 10,
  EMERGENCY_REPAIR_DUR: 1.2,
  EMERGENCY_REPAIR_PCT: 0.3,
  EMERGENCY_REPAIR_KNOCKBACK: 28,
  SHOTGUN_CD: 1.2,
  SHOTGUN_PELLETS: 3,
  SHOTGUN_KNOCKBACK: 24,
  SHOTGUN_DOOR_AUTO_RANGE: 135,
  SHOTGUN_DOOR_MANUAL_RANGE: 235,
  SKILLS: {
    roar: { cd: 36, r: 300, stun: 3.2 },
    frenzy: { cd: 16, dur: 5.0 },
    dash: { cd: 12, dur: 0.45, heal: 0.06 },
  },
  BOT_NAMES: [
    'Kairo_99',
    'LunaVex',
    'MiloPlays',
    'SoraX',
    'Dante_GG',
    'NyxShadow',
    'Zack_K',
    'Elena_M',
    'Riven99',
    'Vex_Pro',
    'TobyNight',
    'Kira_X',
  ],
} as const;

export interface AccountMonsterScaling {
  readonly accountLevel: number;
  /** Multiplier applied to Config.MONSTERS base HP (Lv.1-4 fair & killable -> Lv.30 endgame threat) */
  readonly hpMult: number;
  /** Multiplier applied to Config.MONSTERS base damage */
  readonly dmgMult: number;
  /** Multiplier for AI aggression (skill cadence, vision range bonus, shorter siege cooldown) */
  readonly aggressionMult: number;
  /** Incoming turret/gun damage multiplier (1.0 at Lv.1-4 so shots feel honest; gentle armor at high levels) */
  readonly turretDamageTakenMult: number;
  /** Siege armor DR applied only at mid/high account levels (0 at Lv.1-4, up to 0.12 at Lv.30) */
  readonly siegeArmorDr: number;
}

/**
 * Computes smooth Player Account Level (Lv.1–30) Monster combat scaling:
 * - Lv.1–4: Fair, readable, and genuinely killable with solid room turrets + player fire.
 * - Lv.5–10: Smooth upward ramp matching unlocked tools, Emeralds, Black Market, and stronger cards.
 * - Lv.11–30: Progressive endgame escalation up to a formidable Lv.30 nightmare.
 */
export function computeAccountLevelMonsterScaling(rawAccountLevel: number): AccountMonsterScaling {
  const lv = Number.isFinite(rawAccountLevel)
    ? Math.max(1, Math.min(30, Math.round(rawAccountLevel)))
    : 1;

  let hpMult: number;
  let dmgMult: number;
  let aggressionMult: number;
  let turretDamageTakenMult: number;
  let siegeArmorDr: number;

  if (lv <= 4) {
    // Lv.1..4: t in [0, 1] -> ~354 HP at Lv.1, ~447 HP at Lv.4 (base 520)
    const t = (lv - 1) / 3;
    hpMult = 0.68 + t * 0.18; // 0.68 -> 0.86
    dmgMult = 0.78 + t * 0.1; // 0.78 -> 0.88
    aggressionMult = 0.84 + t * 0.08; // 0.84 -> 0.92
    turretDamageTakenMult = 1.0; // Zero hidden turret DR wall for early accounts
    siegeArmorDr = 0;
  } else if (lv <= 10) {
    // Lv.5..10: smooth mid-progression ramp as Emeralds, Black Market & gear unlock
    const t = (lv - 4) / 6; // (0..1]
    hpMult = 0.86 + t * 0.44; // 0.93 -> 1.30
    dmgMult = 0.88 + t * 0.24; // 0.92 -> 1.12
    aggressionMult = 0.92 + t * 0.18; // 0.95 -> 1.10
    turretDamageTakenMult = 1.0 - t * 0.1; // 0.98 -> 0.90
    siegeArmorDr = t * 0.05; // 0.01 -> 0.05
  } else {
    // Lv.11..30: smooth concave endgame escalation toward Lv.30 apex threat
    const t = (lv - 10) / 20; // (0..1]
    const curve = Math.pow(t, 0.9);
    hpMult = 1.3 + curve * 0.85; // 1.35 -> 2.15
    dmgMult = 1.12 + curve * 0.36; // 1.14 -> 1.48
    aggressionMult = 1.1 + curve * 0.24; // 1.11 -> 1.34
    turretDamageTakenMult = 0.9 - curve * 0.1; // 0.89 -> 0.80
    siegeArmorDr = 0.05 + curve * 0.07; // 0.05 -> 0.12
  }

  return {
    accountLevel: lv,
    hpMult: Math.round(hpMult * 1000) / 1000,
    dmgMult: Math.round(dmgMult * 1000) / 1000,
    aggressionMult: Math.round(aggressionMult * 1000) / 1000,
    turretDamageTakenMult: Math.round(turretDamageTakenMult * 1000) / 1000,
    siegeArmorDr: Math.round(siegeArmorDr * 1000) / 1000,
  };
}

export interface AccountZombieScaling {
  readonly accountLevel: number;
  /** Smoothly scales Stalker & Brute HP across Player Account Lv.1-30 */
  readonly hpMult: number;
  /** Smoothly scales Stalker & Brute melee/door damage across Lv.1-30 */
  readonly dmgMult: number;
  /** Subtle speed ramp across Lv.1-30 */
  readonly spdMult: number;
}

/**
 * Computes smooth Player Account Level (Lv.1–30) Zombie survivability & threat scaling:
 * - Lv.1–4: Tough enough to survive multiple shots and force Dodges/Sound Ripples or Brute teamwork.
 * - Lv.5–10: Ramps alongside upgraded Shotguns, Rifles, and Overclocked Turrets.
 * - Lv.11–30: Concave endgame escalation keeping both Stalkers and Brutes genuinely lethal.
 */
export function computeAccountLevelZombieScaling(rawAccountLevel: number): AccountZombieScaling {
  const lv = Number.isFinite(rawAccountLevel)
    ? Math.max(1, Math.min(30, Math.round(rawAccountLevel)))
    : 1;

  let hpMult: number;
  let dmgMult: number;
  let spdMult: number;

  if (lv <= 4) {
    const t = (lv - 1) / 3;
    hpMult = 1.0 + t * 0.24; // 1.00 -> 1.24
    dmgMult = 1.0 + t * 0.15; // 1.00 -> 1.15
    spdMult = 1.0 + t * 0.04; // 1.00 -> 1.04
  } else if (lv <= 10) {
    const t = (lv - 4) / 6;
    hpMult = 1.24 + t * 0.61; // 1.24 -> 1.85
    dmgMult = 1.15 + t * 0.23; // 1.15 -> 1.38
    spdMult = 1.04 + t * 0.05; // 1.04 -> 1.09
  } else {
    const t = (lv - 10) / 20;
    const curve = Math.pow(t, 0.9);
    hpMult = 1.85 + curve * 1.3; // 1.85 -> 3.15
    dmgMult = 1.38 + curve * 0.47; // 1.38 -> 1.85
    spdMult = 1.09 + curve * 0.07; // 1.09 -> 1.16
  }

  return {
    accountLevel: lv,
    hpMult: Math.round(hpMult * 1000) / 1000,
    dmgMult: Math.round(dmgMult * 1000) / 1000,
    spdMult: Math.round(spdMult * 1000) / 1000,
  };
}


