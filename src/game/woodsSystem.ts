import { spawnCursedEmeralds, updateCursedEmeralds } from './blackMarket';
import {
  Config,
  computeAccountLevelZombieScaling,
  type AccountZombieScaling,
} from './config';
import type { ContractModifiers } from './cursedContracts';
import type { GridNav } from './nav';
import { accountStorageService } from '../services/accountStorage';
import {
  FOREST_GATES,
  type ForestWing,
  getForestWing,
  getForestZoneFromPos,
  isPointInForest,
  isPointInMansion,
} from './worldGeometry';
import type {
  AudioPort,
  BannerTone,
  EventFeedTone,
  ForestShrine,
  LootCrate,
  NoiseRipple,
  Room,
  Shockwave,
  SlashArc,
  Survivor,
  UnclaimedRoomProp,
  WoodlandZombie,
  WoodsEmerald,
  WoodsTree,
  ZombieArchetype,
} from './types';

// ============================================================================
// Cursed Woods 3-Zone Breakable Crates, Pickups, Shrines & Woodland Zombies
// ============================================================================

export type ForestZone = 1 | 2 | 3;
export type ForestCrateTier = 'wooden' | 'silver';
export type ForestPickupKind = 'cash' | 'soul_shard' | 'emerald';

export interface ForestCrate {
  id: number;
  x: number;
  y: number;
  radius: number;
  tier: ForestCrateTier;
  zone: ForestZone;
  hp: number;
  maxHp: number;
  broken: boolean;
  hitT: number;
  pulseSeed: number;
}

export interface ForestPickup {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: ForestPickupKind;
  amount: number;
  zone: ForestZone;
  collectDelay: number;
  collected: boolean;
}

export interface RaidZombieMeta {
  targetRoomId: number | null;
  path: Array<{ x: number; y: number }>;
  pathIdx: number;
  repathCd: number;
  attackingDoor: boolean;
  daySpawned: number;
  archetype?: ZombieArchetype;
}

export interface ZombieChasePathEntry {
  path: Array<{ x: number; y: number }>;
  idx: number;
  tx: number;
  ty: number;
  cd: number;
}

export const ZOMBIE_WINDUP_DUR = 0.44;
export const ZOMBIE_STRIKE_DUR = 0.16;
export const ZOMBIE_RECOVER_DUR = 0.28;
export const ZOMBIE_SMASH_RANGE = 44;

export const ZOMBIE_RAID_START_DAY = 3;
export const ZOMBIE_RAID_BASE_COUNT = 10;
export const ZOMBIE_RAID_MAX_ACTIVE = 10;
export const ZOMBIE_RAID_MAX_TOTAL = 18;
export const ZOMBIE_RAID_BASE_HP = 180;
export const ZOMBIE_RAID_BASE_DMG = 22;
export const ZOMBIE_RAID_BASE_SPD = 76;
export const ZOMBIE_RAID_ATK_CD = 1.24;
export const ZOMBIE_RAID_TOP_SHARE = 0.7;
export const ZOMBIE_DIRECTOR_PEAK_COOLDOWN_SEC = 20;
export const ZOMBIE_DIRECTOR_PEAK_MAX_PER_NIGHT = 2;
export const FOREST_PICKUPS_MAX_ACTIVE = 48;

export const FOREST_ZONE_1_MAX_DEPTH = 170;
export const FOREST_ZONE_2_MAX_DEPTH = 345;
export const WOODEN_CRATE_MAX_HP = 20;      // 2 standard hits (10 dmg) OR 1 shotgun blast (20 dmg)
export const SILVER_CRATE_MAX_HP = 100;     // 5 shotgun blasts (20 dmg each)
export const STANDARD_CRATE_HIT_DMG = 10;
export const SHOTGUN_CRATE_BLAST_DMG = 20;
export const SILVER_CRATE_COUNT = 9;        // Distributed across North, West, and East wings
export const SHRINE_LIT_DURATION_SEC = 22;
export const SHRINE_COOLDOWN_SEC = 20;
export const SHRINE_CHANNEL_SEC = 1.2;
export const SHRINE_BOUNTY_CASH = 55;
export const SHRINE_LIGHT_RADIUS = 175;

export interface WoodsSystemContext {
  readonly audio: AudioPort;
  readonly nav: GridNav;
  readonly rooms: Room[];
  readonly survivors: Survivor[];
  readonly woodsTrees: WoodsTree[];
  readonly forestShrines: ForestShrine[];
  readonly unclaimedProps: UnclaimedRoomProp[];
  readonly noiseRipples: NoiseRipple[];
  readonly shockwaves: Shockwave[];
  readonly slashArcs: SlashArc[];
  readonly raidZombies: Map<number, RaidZombieMeta>;
  readonly zombieChasePaths: Map<number, ZombieChasePathEntry>;
  readonly stats: {
    cash: number;
    dmg: number;
    cratesLooted: number;
  };
  lootCrates: LootCrate[];
  forestCrates: ForestCrate[];
  forestPickups: ForestPickup[];
  woodsEmeralds: WoodsEmerald[];
  zombies: WoodlandZombie[];
  lastNoiseAlert: { x: number; y: number; timer: number } | null;
  shake: number;
  hitstopTimer: number;
  doorThreatFlash: number;
  forceHudSync: boolean;
  directorPeakWaveCd: number;
  directorPeakWavesThisNight: number;
  zombieScaling: AccountZombieScaling;
  readonly matchAccountLevel: number;
  readonly dayCount: number;
  readonly nightCount: number;
  readonly activeSurvivorPerk: string | null;
  readonly directorLootLuck: number;
  readonly onBanner: ((text: string, tone: BannerTone) => void) | null;
  readonly onEventFeed: ((text: string, tone: EventFeedTone) => void) | null;
  nextWoodsEntityId(): number;
  isWestWingUnlocked(): boolean;
  isEastWingUnlocked(): boolean;
  isForestWingUnlocked(wing: ForestWing | null): boolean;
  getPlayerSurvivor(): Survivor | null;
  getPlayerContractModifiers(): ContractModifiers;
  isSafelyInLockedRoom(s: Survivor): boolean;
  isSurvivorProtectedFromPoint(target: Survivor, ox: number, oy: number): boolean;
  isAlignedInFrontOfDoor(
    rm: Room,
    x: number,
    y: number,
    radius: number,
    yTol?: number,
    xReachExtra?: number,
  ): boolean;
  emitNoiseRipple(x: number, y: number, loudness: number, col?: string, sourceId?: string): void;
  spawnParticles(x: number, y: number, col: string, n: number, spd: number): void;
  spawnFloat(x: number, y: number, txt: string, col: string): void;
  triggerPerfectDodge(role: 'survivor' | 'monster', threatX: number, threatY: number): void;
  eliminateSurvivor(s: Survivor, deathMessage: string): void;
}

export function getForestZone(x: number, y: number): ForestZone {
  return getForestZoneFromPos(x, y);
}

export function rollIntInclusive(min: number, max: number, rng: () => number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function rollForestCrateLoot(
  tier: ForestCrateTier,
  zone: ForestZone,
  rng: () => number = Math.random,
  luckBoost01 = 0,
): { cash: number; soulShards: number; emeralds: number } {
  const luck = luckBoost01 > 0 ? Math.min(1, luckBoost01) : 0;
  const cashMult = 1 + luck * 0.16;

  if (tier === 'silver') {
    if (zone === 1) {
      return {
        cash: Math.round(rollIntInclusive(90, 120, rng) * cashMult),
        soulShards: rollIntInclusive(15, 20, rng),
        emeralds: 2,
      };
    }
    if (zone === 2) {
      return {
        cash: Math.round(rollIntInclusive(160, 220, rng) * cashMult),
        soulShards: rollIntInclusive(25, 35, rng),
        emeralds: rollIntInclusive(3, 4, rng),
      };
    }
    return {
      cash: Math.round(rollIntInclusive(280, 350, rng) * cashMult),
      soulShards: rollIntInclusive(45, 60, rng),
      emeralds: rollIntInclusive(5, 6, rng),
    };
  }

  // Wooden Crate loot table by forest distance zone (with subtle invisible DDA luck when struggling)
  if (zone === 1) {
    return {
      cash: Math.round(rollIntInclusive(25, 40, rng) * cashMult),
      soulShards: rng() < Math.min(0.95, 0.75 + luck * 0.15) ? rollIntInclusive(4, 7, rng) : 0,
      emeralds: rng() < Math.min(0.45, 0.25 + luck * 0.18) ? 1 : 0,
    };
  }
  if (zone === 2) {
    return {
      cash: Math.round(rollIntInclusive(50, 75, rng) * cashMult),
      soulShards: rng() < Math.min(0.98, 0.9 + luck * 0.08) ? rollIntInclusive(8, 12, rng) : 0,
      emeralds: rng() < Math.min(0.7, 0.5 + luck * 0.18) ? 1 : 0,
    };
  }
  return {
    cash: Math.round(rollIntInclusive(90, 120, rng) * cashMult),
    soulShards: rollIntInclusive(15, 20, rng),
    emeralds: rng() < Math.min(0.95, 0.8 + luck * 0.14) ? rollIntInclusive(1, 2, rng) : 0,
  };
}

export function createForestShrines(): ForestShrine[] {
  return [
    {
      id: 1,
      wing: 'north',
      name: 'Canopy Brazier',
      x: 360,
      y: -255,
      radius: 34,
      litT: 0,
      maxLitT: SHRINE_LIT_DURATION_SEC,
      cooldownT: 0,
      channelT: 0,
      channelDur: SHRINE_CHANNEL_SEC,
      pulseSeed: 0.4,
    },
    {
      id: 2,
      wing: 'west',
      name: 'Bramble Brazier',
      x: -255,
      y: 560,
      radius: 34,
      litT: 0,
      maxLitT: SHRINE_LIT_DURATION_SEC,
      cooldownT: 0,
      channelT: 0,
      channelDur: SHRINE_CHANNEL_SEC,
      pulseSeed: 2.1,
    },
    {
      id: 3,
      wing: 'east',
      name: 'Glade Brazier',
      x: 975,
      y: 560,
      radius: 34,
      litT: 0,
      maxLitT: SHRINE_LIT_DURATION_SEC,
      cooldownT: 0,
      channelT: 0,
      channelDur: SHRINE_CHANNEL_SEC,
      pulseSeed: 4.3,
    },
  ];
}

export function createWoodsTrees(): WoodsTree[] {
  // Three distinct wing layouts leaving wide, zero-stuck mouths at North (360,0), West (0,820), and East (720,820)
  const layout: Array<[number, number, number, number, number, 'north' | 'west' | 'east']> = [
    // === NORTH WING: Whispering Canopy (Balanced pine hunting lanes + deep emerald clearings) ===
    [95, -468, 17, 40, 2, 'north'],
    [255, -482, 16, 38, 0, 'north'],
    [465, -482, 16, 38, 1, 'north'],
    [625, -468, 17, 40, 2, 'north'],
    [130, -140, 15, 34, 0, 'north'],
    [230, -230, 15, 36, 1, 'north'],
    [105, -335, 16, 38, 2, 'north'],
    [590, -140, 15, 34, 1, 'north'],
    [490, -230, 15, 36, 2, 'north'],
    [615, -335, 16, 38, 0, 'north'],
    [360, -395, 16, 38, 1, 'north'],
    // NW & NE wraparound corner groves (wide enough to kite smoothly between wings)
    [-235, -365, 17, 40, 2, 'north'],
    [-390, -225, 16, 38, 0, 'north'],
    [-185, -165, 15, 34, 1, 'north'],
    [955, -365, 17, 40, 0, 'north'],
    [1110, -225, 16, 38, 1, 'north'],
    [905, -165, 15, 34, 2, 'north'],

    // === WEST WING: Bramble Hollow (Tighter ambush pockets, winding escape alleys, high crate density) ===
    [-460, 80, 17, 40, 1, 'west'],
    [-455, 340, 16, 38, 2, 'west'],
    [-465, 650, 17, 40, 0, 'west'],
    [-455, 960, 16, 38, 1, 'west'],
    [-155, 130, 16, 36, 2, 'west'],
    [-310, 215, 16, 38, 0, 'west'],
    [-150, 395, 15, 35, 1, 'west'],
    [-335, 445, 15, 36, 2, 'west'],
    [-165, 685, 16, 36, 0, 'west'],
    [-335, 765, 16, 38, 1, 'west'],
    [-205, 965, 15, 35, 2, 'west'],
    [-355, 1125, 16, 38, 0, 'west'],
    [-125, 1140, 15, 34, 1, 'west'],

    // === EAST WING: Sunken Glade (Open kiting meadows framed by perimeter birch clusters) ===
    [1180, 80, 17, 40, 0, 'east'],
    [1175, 350, 16, 38, 1, 'east'],
    [1185, 660, 17, 40, 2, 'east'],
    [1175, 970, 16, 38, 0, 'east'],
    [885, 145, 15, 35, 1, 'east'],
    [1055, 225, 16, 38, 2, 'east'],
    [865, 425, 15, 34, 0, 'east'],
    [1085, 480, 15, 36, 1, 'east'],
    [895, 705, 15, 35, 2, 'east'],
    [1065, 815, 16, 38, 0, 'east'],
    [935, 1025, 15, 36, 1, 'east'],
    [1095, 1140, 16, 38, 2, 'east'],
  ];
  return layout.map(([x, y, r, canopyR, variant, wing], idx) => ({
    id: idx + 1,
    x,
    y,
    r,
    canopyR,
    variant,
    wing,
  }));
}

export function findNearestForestCrate(
  forestCrates: readonly ForestCrate[],
  x: number,
  y: number,
  maxRange: number,
): ForestCrate | null {
  let best: ForestCrate | null = null;
  let bestDSq = maxRange * maxRange;
  for (let i = 0; i < forestCrates.length; i++) {
    const c = forestCrates[i];
    if (c.broken || c.hp <= 0) continue;
    const dx = c.x - x;
    const dy = c.y - y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= bestDSq) {
      bestDSq = dSq;
      best = c;
    }
  }
  return best;
}

/**
 * Spawns a fresh wave of glowing Supply Crates, Breakable Wooden/Silver Crates, Cursed Emeralds,
 * and Woodland Zombies across ALL 3 wings of the Cursed Forest (North, West, East).
 */
export function spawnWoodsWave(ctx: WoodsSystemContext): void {
  // 9 Supply Crates distributed across all 3 wings with distinct risk/reward personalities
  const crateSpots: Array<{
    x: number;
    y: number;
    kind: 'cash' | 'gold_stash' | 'free_door';
    value: number;
  }> = [
    // North Wing (Whispering Canopy)
    { x: 220, y: -110, kind: 'cash', value: 45 },
    { x: 505, y: -115, kind: 'cash', value: 55 },
    { x: 145, y: -420, kind: 'gold_stash', value: 120 },
    { x: 585, y: -420, kind: 'free_door', value: 100 },
    // West Wing (Bramble Hollow — high-density ambush loot)
    { x: -165, y: 820, kind: 'cash', value: 55 },
    { x: -340, y: 345, kind: 'gold_stash', value: 130 },
    { x: -245, y: 1085, kind: 'cash', value: 75 },
    // East Wing (Sunken Glade — open kiting rewards)
    { x: 885, y: 820, kind: 'cash', value: 55 },
    { x: 1045, y: 355, kind: 'free_door', value: 105 },
  ];

  const unlockedSpots = crateSpots.filter((sp) =>
    ctx.isForestWingUnlocked(getForestWing(sp.x, sp.y)),
  );

  ctx.lootCrates = unlockedSpots.map((sp, idx) => ({
    id: ctx.nextWoodsEntityId(),
    x: sp.x,
    y: sp.y,
    kind: sp.kind,
    value: sp.value,
    opened: false,
    openAnim: 0,
    pulseSeed: idx * 1.37,
  }));

  // Spawn glowing Cursed Emeralds ONLY across unlocked forest wings
  ctx.woodsEmeralds = spawnCursedEmeralds(() => ctx.nextWoodsEntityId()).filter((em) =>
    ctx.isForestWingUnlocked(getForestWing(em.x, em.y)),
  );

  // Spawn Breakable Wooden & Silver Crates across unlocked wings & distance zones
  spawnForestCrates(ctx);

  // Keep surviving zombies & prune dead entries cleanly
  ctx.zombies = ctx.zombies.filter((z) => {
    if (!z.alive) {
      ctx.raidZombies.delete(z.id);
      return false;
    }
    return true;
  });
  let ambientWoodsCount = 0;
  for (let i = 0; i < ctx.zombies.length; i++) {
    if (!ctx.raidZombies.has(ctx.zombies[i].id)) ambientWoodsCount++;
  }
  const guardSpots: Array<{ x: number; y: number; archetype: ZombieArchetype }> = [
    // North Wing — widely spaced (>= 300px apart) so single crates never trigger dogpiles
    { x: 120, y: -235, archetype: 'stalker' },
    { x: 360, y: -425, archetype: 'brute' },
    { x: 600, y: -235, archetype: 'stalker' },
    // West Wing — widely spaced (>= 380px apart)
    { x: -275, y: 245, archetype: 'stalker' },
    { x: -385, y: 625, archetype: 'brute' },
    { x: -270, y: 1015, archetype: 'stalker' },
    // East Wing — widely spaced (>= 380px apart)
    { x: 995, y: 245, archetype: 'stalker' },
    { x: 1105, y: 625, archetype: 'brute' },
    { x: 990, y: 1015, archetype: 'stalker' },
  ];
  for (
    let i = 0;
    i < guardSpots.length &&
    ambientWoodsCount < Config.WOODS_MAX_ZOMBIES &&
    ctx.zombies.length < ZOMBIE_RAID_MAX_TOTAL;
    i++
  ) {
    const { x: gx, y: gy, archetype } = guardSpots[i];
    if (!ctx.isForestWingUnlocked(getForestWing(gx, gy))) continue;
    const occupied = ctx.zombies.some((z) => Math.hypot(z.x - gx, z.y - gy) < 60);
    if (occupied) continue;
    ctx.zombies.push(
      createArchetypeZombie(ctx, archetype, gx, gy, i, Math.max(1, ctx.dayCount)),
    );
    ambientWoodsCount++;
  }
}

/**
 * Instantiates a scaled Stalker (DEAF, Sight-Only) or Brute (BLIND, Sound-Only) zombie
 * aligned with Player Account Level (Lv.1-30) and current match progression.
 */
export function createArchetypeZombie(
  ctx: WoodsSystemContext,
  archetype: ZombieArchetype,
  x: number,
  y: number,
  seedIdx: number,
  dayNumber: number,
): WoodlandZombie {
  const zScale = computeAccountLevelZombieScaling(ctx.matchAccountLevel);
  ctx.zombieScaling = zScale;
  const dayIdx = Math.max(0, dayNumber - 1);
  const id = ctx.nextWoodsEntityId();

  if (archetype === 'brute') {
    const cfg = Config.ZOMBIE_ARCHETYPES.brute;
    const raidDayIdx = Math.max(0, dayNumber - ZOMBIE_RAID_START_DAY);
    const hp = Math.round(cfg.baseHp * zScale.hpMult * (1 + raidDayIdx * 0.22 + dayIdx * 0.06));
    const dmg = Math.round(cfg.dmg * zScale.dmgMult * (1 + dayIdx * 0.08));
    const spd = Math.min(cfg.maxSpd, Math.round(cfg.spd * zScale.spdMult + dayIdx * 2));
    return {
      id,
      x,
      y,
      radius: cfg.radius,
      hp,
      maxHp: hp,
      speed: spd,
      dmg,
      atkCd: 0.2 + (seedIdx % 3) * 0.14,
      hitT: 0,
      facing: x < Config.WOODS_GATE_X ? 1 : -1,
      walkPhase: seedIdx * 0.85,
      homeX: x,
      homeY: y,
      alive: true,
      archetype: 'brute',
      armorDr: cfg.armorDr,
      stunT: 0,
      slowT: 0,
      slowPct: 0,
      ambushActive: false,
      aggroNoiseT: 0,
      heardRippleT: 0,
      aimAngle: Math.PI * 0.5,
      weaponVariant: 2,
      atkPhase: 'idle',
      atkPhaseT: 0,
      atkWindupDur: cfg.windupDur,
      atkHeading: Math.PI * 0.5,
      lungeX: 0,
      lungeY: 0,
    };
  }

  const cfg = Config.ZOMBIE_ARCHETYPES.stalker;
  const hp = Math.round(cfg.baseHp * zScale.hpMult * (1 + dayIdx * 0.12));
  const dmg = Math.round(cfg.dmg * zScale.dmgMult * (1 + dayIdx * 0.06));
  const spd = Math.round(cfg.patrolSpd * zScale.spdMult);
  const baseHeading = seedIdx % 2 === 0 ? 0 : Math.PI;
  return {
    id,
    x,
    y,
    radius: cfg.radius,
    hp,
    maxHp: hp,
    speed: spd,
    dmg,
    atkCd: 0,
    hitT: 0,
    facing: seedIdx % 2 === 0 ? 1 : -1,
    walkPhase: seedIdx * 1.1,
    homeX: x,
    homeY: y,
    alive: true,
    archetype: 'stalker',
    armorDr: cfg.armorDr,
    stunT: 0,
    slowT: 0,
    slowPct: 0,
    ambushActive: false,
    aggroNoiseT: 0,
    sightRange: cfg.sightRange,
    visionHalfAngle: cfg.visionHalfAngle,
    patrolSweepPhase: seedIdx * 1.45,
    aimAngle: baseHeading,
    weaponVariant: (seedIdx % 2) as 0 | 1,
    atkPhase: 'idle',
    atkPhaseT: 0,
    atkWindupDur: cfg.windupDur,
    atkHeading: baseHeading,
    lungeX: 0,
    lungeY: 0,
  };
}

/**
 * Computes a living survivor's combined room strength and net worth for anti-snowball targeting.
 */
export function computeSurvivorRoomStrength(s: Survivor, rm: Room): number {
  let score =
    (rm.doorLv + 1) * 140 +
    (rm.doorBroken ? 0 : rm.doorHp * 0.25) +
    (rm.bedLv + 1) * 120 +
    s.cash +
    s.emeralds * 150 +
    s.gunLv * 90;
  for (let i = 0; i < rm.slots.length; i++) {
    const b = rm.slots[i].building;
    if (!b) continue;
    score += (b.lv + 1) * 110 + (b.kind === 'turret' || b.kind === 'frost' ? 40 : 0);
  }
  return score;
}

function getRankedOccupiedRooms(
  ctx: WoodsSystemContext,
): Array<{ survivor: Survivor; room: Room; strength: number }> {
  const ranked: Array<{ survivor: Survivor; room: Room; strength: number }> = [];
  for (let ri = 0; ri < ctx.rooms.length; ri++) {
    const rm = ctx.rooms[ri];
    if (rm.ownerId === null) continue;
    let owner: Survivor | null = null;
    for (let si = 0; si < ctx.survivors.length; si++) {
      const sv = ctx.survivors[si];
      if (sv.id === rm.ownerId && sv.alive) {
        owner = sv;
        break;
      }
    }
    if (!owner) continue;
    ranked.push({
      survivor: owner,
      room: rm,
      strength: computeSurvivorRoomStrength(owner, rm),
    });
  }
  ranked.sort((a, b) => b.strength - a.strength || a.room.id - b.room.id);
  return ranked;
}

function spawnCoordinatedRaider(
  ctx: WoodsSystemContext,
  archetype: ZombieArchetype,
  rm: Room,
  gateIdx: number,
  seedIdx: number,
  dayNumber: number,
): WoodlandZombie {
  const unlockedGates = FOREST_GATES.filter((g) => ctx.isForestWingUnlocked(g.id));
  const gate = unlockedGates[gateIdx % unlockedGates.length] ?? FOREST_GATES[0];
  const lateral = ((Math.floor(seedIdx / 3) % 3) - 1) * 44 + (Math.random() - 0.5) * 14;
  const setback = 68 + Math.floor(seedIdx / 3) * 34 + Math.random() * 18;
  let sx = gate.outsideX;
  let sy = gate.outsideY;
  if (gate.id === 'north') {
    sx = gate.x + lateral;
    sy = -setback;
  } else if (gate.id === 'west') {
    sx = -setback;
    sy = gate.y + lateral;
  } else {
    sx = Config.WORLD_W + setback;
    sy = gate.y + lateral;
  }
  sx = Math.max(Config.WOODS_MIN_X + 36, Math.min(Config.WOODS_MAX_X - 36, sx));
  sy = Math.max(Config.WOODS_MIN_Y + 42, Math.min(Config.WOODS_FLANK_MAX_Y - 42, sy));

  const z = createArchetypeZombie(ctx, archetype, sx, sy, seedIdx, dayNumber);
  ctx.zombies.push(z);

  const path = ctx.nav.findPath(
    sx,
    sy,
    rm.door.outX,
    rm.door.outY,
    ctx.rooms,
    { id: `raid_${z.id}` },
    true,
  );
  ctx.raidZombies.set(z.id, {
    targetRoomId: rm.id,
    path,
    pathIdx: 0,
    repathCd: 1.2 + (seedIdx % 4) * 0.25,
    attackingDoor: false,
    daySpawned: dayNumber,
    archetype,
  });
  return z;
}

/**
 * Coordinates a Night Zombie surge with Brain 1 (AI Director) Sustain Peak pressure:
 * sends Heavy Brutes to pressure doors alongside the Monster plus fast Stalker flankers.
 */
export function triggerDirectorPeakZombieWave(
  ctx: WoodsSystemContext,
  nightNumber = Math.max(1, ctx.nightCount),
): number {
  ctx.zombies = ctx.zombies.filter((z) => {
    if (!z.alive) {
      ctx.raidZombies.delete(z.id);
      return false;
    }
    return true;
  });

  const ranked = getRankedOccupiedRooms(ctx);
  if (ranked.length === 0) return 0;

  const activeRaidCount = ctx.raidZombies.size;
  const raidSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_ACTIVE - activeRaidCount);
  const totalSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_TOTAL - ctx.zombies.length);
  const desiredBrutes = nightNumber >= 2 ? 2 : 1;
  const desiredStalkers = nightNumber >= 2 ? 2 : 1;
  const desiredTotal = Math.min(desiredBrutes + desiredStalkers, raidSlotsLeft, totalSlotsLeft);
  if (desiredTotal <= 0) return 0;

  const playerEntry = ranked.find((entry) => entry.survivor.isPlayer) ?? ranked[0];
  const leadEntry = ranked[0];

  let spawned = 0;
  for (let i = 0; i < desiredTotal; i++) {
    const archetype: ZombieArchetype = i < desiredBrutes ? 'brute' : 'stalker';
    const targetEntry = i === 0 || ranked.length === 1 ? playerEntry : leadEntry;
    const gateIdx =
      targetEntry.room.id % 2 === 0 ? (i % 2 === 0 ? 1 : 0) : i % 2 === 0 ? 2 : 0;
    spawnCoordinatedRaider(
      ctx,
      archetype,
      targetEntry.room,
      gateIdx,
      i + nightNumber,
      Math.max(ctx.dayCount, nightNumber),
    );
    spawned++;
  }

  if (spawned > 0) {
    ctx.directorPeakWaveCd = ZOMBIE_DIRECTOR_PEAK_COOLDOWN_SEC;
    ctx.directorPeakWavesThisNight += 1;
    ctx.onEventFeed?.(
      desiredBrutes >= 2
        ? `HORDE PEAK — ${desiredBrutes} BRUTES & STALKERS CONVERGE FROM THE WOODS!`
        : 'HORDE PEAK — A BRUTE BREACHER & STALKER EMERGE FROM THE WOODS!',
      'danger',
    );
  }
  return spawned;
}

/**
 * Triggers a Forest Zombie Raid starting on Day 3 (and scaling gently on subsequent days).
 * Anti-snowball routing sends 70% of spawned zombies to the #1 strongest survivor's room
 * and distributes the remaining 30% among other living survivors' rooms.
 */
export function triggerForestZombieRaid(
  ctx: WoodsSystemContext,
  dayNumber = ctx.dayCount,
): number {
  if (dayNumber < ZOMBIE_RAID_START_DAY) return 0;

  // Prune dead zombies & count current active totals against mobile FPS caps
  ctx.zombies = ctx.zombies.filter((z) => {
    if (!z.alive) {
      ctx.raidZombies.delete(z.id);
      return false;
    }
    return true;
  });
  const activeRaidCount = ctx.raidZombies.size;
  const raidSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_ACTIVE - activeRaidCount);
  const totalSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_TOTAL - ctx.zombies.length);
  const desiredCount = Math.min(ZOMBIE_RAID_BASE_COUNT, raidSlotsLeft, totalSlotsLeft);
  if (desiredCount <= 0) return 0;

  const ranked = getRankedOccupiedRooms(ctx);
  if (ranked.length === 0) return 0;

  const topEntry = ranked[0];
  const hasOthers = ranked.length > 1;
  const topTargetCount = hasOthers
    ? Math.max(1, Math.round(desiredCount * ZOMBIE_RAID_TOP_SHARE))
    : desiredCount;

  let spawned = 0;
  for (let i = 0; i < desiredCount; i++) {
    const targetEntry =
      i < topTargetCount
        ? topEntry
        : ranked[1 + ((i - topTargetCount) % (ranked.length - 1))];
    const rm = targetEntry.room;
    // 40% Heavy Brutes (door-breachers) + 60% Fast Stalkers (flankers)
    const archetype: ZombieArchetype = i % 5 === 0 || i % 5 === 2 ? 'brute' : 'stalker';
    spawnCoordinatedRaider(ctx, archetype, rm, i % FOREST_GATES.length, i, dayNumber);
    spawned++;
  }

  if (spawned > 0) {
    ctx.onBanner?.(`DAY ${dayNumber} — FOREST ZOMBIE RAID!`, 'night');
    ctx.onEventFeed?.(
      hasOthers
        ? `ZOMBIE RAID (${spawned})! BRUTES & STALKERS SWARM ${topEntry.survivor.name}'s Room #${topEntry.room.id + 1}!`
        : `ZOMBIE RAID (${spawned}) — BRUTES & STALKERS SWARM ${topEntry.survivor.name}'s Room #${topEntry.room.id + 1}!`,
      'danger',
    );
  }
  return spawned;
}

function isValidForestCratePoint(
  ctx: WoodsSystemContext,
  x: number,
  y: number,
  placed: readonly ForestCrate[],
  minCrateGap: number,
): boolean {
  if (!isPointInForest(x, y)) return false;
  if (!ctx.isForestWingUnlocked(getForestWing(x, y))) return false;
  if (
    x < Config.WOODS_MIN_X + 36 ||
    x > Config.WOODS_MAX_X - 36 ||
    y < Config.WOODS_MIN_Y + 36 ||
    y > Config.WOODS_FLANK_MAX_Y - 38
  ) {
    return false;
  }
  // Keep a generous 28px buffer outside the Mansion exterior walls
  if (x > -28 && x < Config.WORLD_W + 28 && y > -32 && y < Config.WORLD_H + 20) {
    return false;
  }
  // Keep all 3 Forest Gate mouths clear
  for (let i = 0; i < FOREST_GATES.length; i++) {
    const g = FOREST_GATES[i];
    if (Math.hypot(x - g.outsideX, y - g.outsideY) < 62) {
      return false;
    }
  }
  // Keep all 3 Warding Shrines clear
  for (let i = 0; i < ctx.forestShrines.length; i++) {
    const sh = ctx.forestShrines[i];
    if (Math.hypot(x - sh.x, y - sh.y) < sh.radius + 36) {
      return false;
    }
  }
  // Clear of circular tree trunks
  for (let i = 0; i < ctx.woodsTrees.length; i++) {
    const tr = ctx.woodsTrees[i];
    if (Math.hypot(x - tr.x, y - tr.y) < tr.r + 30) {
      return false;
    }
  }
  // Clear of supply crate clearings
  for (let i = 0; i < ctx.lootCrates.length; i++) {
    const lc = ctx.lootCrates[i];
    if (Math.hypot(x - lc.x, y - lc.y) < 52) {
      return false;
    }
  }
  // Clear of already-placed forest crates
  for (let i = 0; i < placed.length; i++) {
    if (Math.hypot(x - placed[i].x, y - placed[i].y) < minCrateGap) {
      return false;
    }
  }
  return true;
}

function pickValidWingPoint(
  ctx: WoodsSystemContext,
  placed: readonly ForestCrate[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minCrateGap: number,
): { x: number; y: number } {
  for (let attempt = 0; attempt < 220; attempt++) {
    const x = minX + Math.random() * (maxX - minX);
    const y = minY + Math.random() * (maxY - minY);
    if (isValidForestCratePoint(ctx, x, y, placed, minCrateGap)) {
      return { x: Math.round(x), y: Math.round(y) };
    }
  }
  for (let gy = Math.ceil(minY / 42) * 42; gy <= maxY; gy += 42) {
    for (let gx = Math.ceil(minX / 44) * 44; gx <= maxX; gx += 44) {
      if (isValidForestCratePoint(ctx, gx, gy, placed, 34)) {
        return { x: gx, y: gy };
      }
    }
  }
  return { x: Math.round((minX + maxX) * 0.5), y: Math.round((minY + maxY) * 0.5) };
}

export function spawnForestCrates(ctx: WoodsSystemContext): void {
  const crates: ForestCrate[] = [];
  const silverUnlocked = ctx.matchAccountLevel >= 10;

  // Unlocked Forest Wings: [minX, maxX, minY, maxY, silverCount, woodenCount]
  // West Wing (Bramble Hollow) unlocks at Lv.6; East Wing (Sunken Glade) & Silver Crates unlock at Lv.10.
  const northMinX = ctx.isWestWingUnlocked() ? Config.WOODS_MIN_X + 60 : 36;
  const northMaxX = ctx.isEastWingUnlocked() ? Config.WOODS_MAX_X - 60 : Config.WORLD_W - 36;
  const wingSpecs: Array<[number, number, number, number, number, number]> = [
    // North Wing (Whispering Canopy — always open)
    [
      northMinX,
      northMaxX,
      Config.WOODS_MIN_Y + 42,
      -44,
      silverUnlocked ? 3 : 0,
      5,
    ],
  ];
  if (ctx.isWestWingUnlocked()) {
    wingSpecs.push([
      Config.WOODS_MIN_X + 44,
      -44,
      36,
      Config.WOODS_FLANK_MAX_Y - 44,
      silverUnlocked ? 4 : 0,
      6,
    ]);
  }
  if (ctx.isEastWingUnlocked()) {
    wingSpecs.push([
      Config.WORLD_W + 44,
      Config.WOODS_MAX_X - 44,
      36,
      Config.WOODS_FLANK_MAX_Y - 44,
      silverUnlocked ? 2 : 0,
      5,
    ]);
  }

  for (const [minX, maxX, minY, maxY, silverCount, woodenCount] of wingSpecs) {
    for (let i = 0; i < silverCount; i++) {
      const pt = pickValidWingPoint(ctx, crates, minX, maxX, minY, maxY, 56);
      crates.push({
        id: ctx.nextWoodsEntityId(),
        x: pt.x,
        y: pt.y,
        radius: 17,
        tier: 'silver',
        zone: getForestZone(pt.x, pt.y),
        hp: SILVER_CRATE_MAX_HP,
        maxHp: SILVER_CRATE_MAX_HP,
        broken: false,
        hitT: 0,
        pulseSeed: crates.length * 1.13,
      });
    }
    for (let i = 0; i < woodenCount; i++) {
      const pt = pickValidWingPoint(ctx, crates, minX, maxX, minY, maxY, 46);
      crates.push({
        id: ctx.nextWoodsEntityId(),
        x: pt.x,
        y: pt.y,
        radius: 14,
        tier: 'wooden',
        zone: getForestZone(pt.x, pt.y),
        hp: WOODEN_CRATE_MAX_HP,
        maxHp: WOODEN_CRATE_MAX_HP,
        broken: false,
        hitT: 0,
        pulseSeed: crates.length * 0.91,
      });
    }
  }

  ctx.forestCrates = crates;
}

export function applyDamageToForestCrate(
  ctx: WoodsSystemContext,
  crate: ForestCrate,
  amount: number,
  shooterId?: string,
): boolean {
  if (crate.broken || crate.hp <= 0 || amount <= 0) return false;
  crate.hp = Math.max(0, crate.hp - amount);
  crate.hitT = 0.16;

  const isPlayerShot = Boolean(shooterId && shooterId === ctx.getPlayerSurvivor()?.id);
  const sparkCol = crate.tier === 'silver' ? '#e2e8f0' : '#f59e0b';
  ctx.spawnParticles(crate.x, crate.y, sparkCol, crate.tier === 'silver' ? 5 : 4, 82);
  if (isPlayerShot) {
    ctx.audio.play('bang', crate.tier === 'silver' ? 0.42 : 0.3);
  }

  if (crate.hp <= 0.05) {
    crate.hp = 0;
    crate.broken = true;
    if (isPlayerShot) {
      ctx.stats.cratesLooted += 1;
      ctx.audio.play('breach', 0.5);
    }
    ctx.shockwaves.push({
      x: crate.x,
      y: crate.y,
      r: 6,
      maxR: crate.tier === 'silver' ? 48 : 32,
      col: crate.tier === 'silver' ? '#38bdf8' : '#f59e0b',
      a: 0.85,
    });
    ctx.spawnParticles(
      crate.x,
      crate.y,
      crate.tier === 'silver' ? '#bae6fd' : '#fbbf24',
      crate.tier === 'silver' ? 14 : 9,
      110,
    );
    spillForestCrateLoot(ctx, crate, isPlayerShot ? ctx.directorLootLuck : 0);
    ctx.emitNoiseRipple(
      crate.x,
      crate.y,
      crate.tier === 'silver' ? 280 : 195,
      crate.tier === 'silver' ? '#38bdf8' : '#fbbf24',
      shooterId,
    );
    if (isPlayerShot) {
      ctx.audio.play('noiseRipple', 0.45);
    }
    return true;
  }
  return false;
}

export function spillForestCrateLoot(
  ctx: WoodsSystemContext,
  crate: ForestCrate,
  luckBoost01 = 0,
): void {
  const loot = rollForestCrateLoot(crate.tier, crate.zone, Math.random, luckBoost01);
  const drops: Array<{ kind: ForestPickupKind; amount: number }> = [];

  if (loot.cash > 0) {
    drops.push({ kind: 'cash', amount: loot.cash });
  }
  if (loot.soulShards > 0) {
    drops.push({ kind: 'soul_shard', amount: loot.soulShards });
  }
  for (let e = 0; e < loot.emeralds; e++) {
    drops.push({ kind: 'emerald', amount: 1 });
  }

  const total = Math.max(1, drops.length);
  const baseAngle = Math.random() * Math.PI * 2;
  for (let i = 0; i < drops.length; i++) {
    const ang = baseAngle + (i / total) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
    const spd = (crate.tier === 'silver' ? 115 : 88) + Math.random() * 42;
    ctx.forestPickups.push({
      id: ctx.nextWoodsEntityId(),
      x: crate.x,
      y: crate.y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      kind: drops[i].kind,
      amount: drops[i].amount,
      zone: crate.zone,
      collectDelay: 0.22,
      collected: false,
    });
  }
}

export function applyDamageToZombie(
  ctx: WoodsSystemContext,
  z: WoodlandZombie,
  amount: number,
  shooterId?: string,
  kbX = 0,
  kbY = 0,
  damageSource: 'turret' | 'gun' | 'other' = 'other',
): number {
  if (!z.alive || z.hp <= 0 || amount <= 0) return 0;
  const isBrute = z.archetype === 'brute';
  let effectiveAmount = amount;
  if (isBrute) {
    if (damageSource === 'turret') {
      const dr = Math.max(0, Math.min(0.65, z.armorDr ?? Config.ZOMBIE_ARCHETYPES.brute.armorDr));
      effectiveAmount = Math.max(1, amount * (1 - dr));
    } else if (damageSource === 'gun') {
      effectiveAmount = amount * Config.ZOMBIE_ARCHETYPES.brute.playerGunBonusMult;
    }
  }

  const dealt = Math.min(z.hp, effectiveAmount);
  z.hp = Math.max(0, z.hp - dealt);
  z.hitT = 0.16;
  if (shooterId && shooterId === ctx.getPlayerSurvivor()?.id) {
    ctx.stats.dmg += dealt;
  }

  const isRaid = ctx.raidZombies.has(z.id);
  if (kbX !== 0 || kbY !== 0) {
    const kbFactor = isBrute ? (damageSource === 'gun' ? 0.55 : 0.25) : 0.65;
    ctx.nav.moveWithCollision(z, kbX * kbFactor, kbY * kbFactor, ctx.rooms, isRaid);
    if (!isRaid && z.y > -14) z.y = -14;
  }
  const sparkCol = isBrute
    ? damageSource === 'gun'
      ? '#fde047'
      : '#94a3b8'
    : isRaid
      ? '#f97316'
      : '#84cc16';
  ctx.spawnParticles(z.x, z.y - 8, sparkCol, isBrute && damageSource === 'gun' ? 5 : 3, 76);

  if (z.hp <= 0) {
    z.alive = false;
    ctx.raidZombies.delete(z.id);
    const shooter = shooterId ? ctx.survivors.find((s) => s.id === shooterId && s.alive) : null;
    if (shooter) {
      shooter.cash += Config.WOODS_ZOMBIE_KILL_CASH;
      shooter.carriedLoot += Config.WOODS_ZOMBIE_KILL_CASH;
      if (shooter.isPlayer) {
        ctx.stats.cash += Config.WOODS_ZOMBIE_KILL_CASH;
        ctx.audio.play('cash');
      }
    }

    // Drop small Cash & Soul Shard geometric pickups on death (capped cleanly for mobile 60 FPS)
    if (ctx.forestPickups.length < FOREST_PICKUPS_MAX_ACTIVE) {
      const cashDropAmt = isRaid
        ? rollIntInclusive(18, 28, Math.random)
        : rollIntInclusive(10, 16, Math.random);
      const a1 = Math.random() * 6.283;
      ctx.forestPickups.push({
        id: ctx.nextWoodsEntityId(),
        x: z.x,
        y: z.y,
        vx: Math.cos(a1) * 70,
        vy: Math.sin(a1) * 70,
        kind: 'cash',
        amount: cashDropAmt,
        zone: 1,
        collectDelay: 0.18,
        collected: false,
      });
    }
    if (
      ctx.forestPickups.length < FOREST_PICKUPS_MAX_ACTIVE &&
      (isRaid || Math.random() < 0.45)
    ) {
      const ssDropAmt = isRaid
        ? rollIntInclusive(2, 4, Math.random)
        : rollIntInclusive(1, 2, Math.random);
      const a2 = Math.random() * 6.283;
      ctx.forestPickups.push({
        id: ctx.nextWoodsEntityId(),
        x: z.x,
        y: z.y,
        vx: Math.cos(a2) * 82,
        vy: Math.sin(a2) * 82,
        kind: 'soul_shard',
        amount: ssDropAmt,
        zone: 1,
        collectDelay: 0.22,
        collected: false,
      });
    }

    ctx.spawnParticles(z.x, z.y - 6, isRaid ? '#fb7185' : '#bef264', 10, 95);
    ctx.spawnFloat(z.x, z.y - 24, `+$${Config.WOODS_ZOMBIE_KILL_CASH}`, '#fde047');
  }
  return dealt;
}

/**
 * Cursed Woods simulation:
 * - Glowing Supply Crate pickup (cash bursts, $120 Gold Stash, +1 Free Door Upgrade)
 * - Lightweight direct-steering Woodland Zombies (Crawlers, hard-capped <= 8, zero heavy A*)
 */
export function updateWoods(ctx: WoodsSystemContext, dt: number): void {
  // 1. Supply Crates pickup & open fade animation
  for (let i = 0; i < ctx.lootCrates.length; i++) {
    const c = ctx.lootCrates[i];
    if (c.opened) {
      if (c.openAnim > 0) c.openAnim = Math.max(0, c.openAnim - dt * 2.4);
      continue;
    }
    for (let si = 0; si < ctx.survivors.length; si++) {
      const s = ctx.survivors[si];
      if (!s.alive) continue;
      const hasVulture = s.isPlayer && ctx.activeSurvivorPerk === 'vulture';
      const pickupRadius = hasVulture ? 34 * 1.1 : 34;
      if (Math.hypot(s.x - c.x, s.y - c.y) <= pickupRadius) {
        c.opened = true;
        c.openAnim = 1.0;
        if (s.isPlayer) {
          ctx.stats.cratesLooted += 1;
          ctx.audio.play('cash');
        }
        const baseVal = hasVulture ? Math.round(c.value * 1.1) : c.value;
        const cashVal =
          s.isPlayer && ctx.directorLootLuck > 0
            ? Math.round(baseVal * (1 + ctx.directorLootLuck * 0.2))
            : baseVal;

        if (c.kind === 'free_door') {
          const rm = s.roomId !== null ? ctx.rooms[s.roomId] : null;
          const nd = rm ? Config.DOORS[rm.doorLv + 1] : undefined;
          if (rm && nd && !rm.doorBroken) {
            rm.doorLv++;
            const mult = s.isPlayer ? ctx.getPlayerContractModifiers().doorHpMult : 1;
            const scaledHp = Math.max(1, Math.round(nd.hp * mult));
            rm.doorMaxHp = scaledHp;
            rm.doorHp = scaledHp;
            s.carriedLoot += c.value;
            ctx.spawnParticles(c.x, c.y - 6, '#38bdf8', 12, 105);
            ctx.spawnFloat(c.x, c.y - 24, '+1 FREE DOOR UPGRADE!', '#7dd3fc');
            if (s.isPlayer) {
              ctx.onEventFeed?.(`Looted +1 FREE DOOR UPGRADE (LV.${rm.doorLv + 1})!`, 'info');
            }
          } else {
            s.cash += cashVal;
            s.carriedLoot += cashVal;
            if (s.isPlayer) ctx.stats.cash += cashVal;
            ctx.spawnParticles(c.x, c.y - 6, '#facc15', 12, 100);
            ctx.spawnFloat(c.x, c.y - 24, `+$${cashVal} STASH!`, '#fde047');
          }
        } else if (c.kind === 'gold_stash') {
          s.cash += cashVal;
          s.carriedLoot += cashVal;
          if (s.isPlayer) {
            ctx.stats.cash += cashVal;
            ctx.onEventFeed?.(`Looted +$${cashVal} GOLD STASH!`, 'info');
          }
          ctx.spawnParticles(c.x, c.y - 6, '#facc15', 14, 110);
          ctx.spawnFloat(c.x, c.y - 24, `+$${cashVal} GOLD STASH!`, '#fde047');
        } else {
          s.cash += cashVal;
          s.carriedLoot += cashVal;
          if (s.isPlayer) ctx.stats.cash += cashVal;
          ctx.spawnParticles(c.x, c.y - 6, '#4ade80', 10, 92);
          ctx.spawnFloat(c.x, c.y - 24, `+$${cashVal}`, '#4ade80');
        }
        break;
      }
    }
  }

  // 1b. Glowing Cursed Emeralds pickup & fade animation
  updateCursedEmeralds(ctx.woodsEmeralds, ctx.survivors, dt, {
    audio: ctx.audio,
    spawnParticles: (x, y, col, n, spd) => ctx.spawnParticles(x, y, col, n, spd),
    spawnFloat: (x, y, txt, col) => ctx.spawnFloat(x, y, txt, col),
    onEventFeed: ctx.onEventFeed,
  });

  // 1c. Breakable Wooden & Silver Forest Crates + Unclaimed Room Props decay & sparks
  for (let i = 0; i < ctx.forestCrates.length; i++) {
    const fc = ctx.forestCrates[i];
    if (fc.hitT > 0) fc.hitT = Math.max(0, fc.hitT - dt);
  }
  for (let i = 0; i < ctx.unclaimedProps.length; i++) {
    const pr = ctx.unclaimedProps[i];
    if (pr.hitT > 0) pr.hitT = Math.max(0, pr.hitT - dt);
    if (!pr.broken && pr.kind === 'faulty_generator') {
      pr.sparkT -= dt;
      if (pr.sparkT <= 0) {
        pr.sparkT = 0.55 + Math.random() * 0.65;
        ctx.spawnParticles(pr.x + (Math.random() - 0.5) * 10, pr.y - 6, '#38bdf8', 2, 42);
      }
    }
  }

  // 1d. Spilled Geometric Pickups (Cash, immediately-saved Soul Shards, match-carried Emeralds)
  const damp = Math.pow(0.05, dt);
  for (let i = ctx.forestPickups.length - 1; i >= 0; i--) {
    const pk = ctx.forestPickups[i];
    if (pk.collected) {
      ctx.forestPickups.splice(i, 1);
      continue;
    }
    if (Math.abs(pk.vx) > 0.5 || Math.abs(pk.vy) > 0.5) {
      const nextX = Math.max(
        Config.TOTAL_MIN_X + 16,
        Math.min(Config.TOTAL_MAX_X - 16, pk.x + pk.vx * dt),
      );
      const maxY =
        pk.x < 0 || pk.x > Config.WORLD_W
          ? Config.WOODS_FLANK_MAX_Y - 16
          : pk.y < 0
            ? Config.WOODS_MAX_Y - 14
            : Config.TOTAL_MAX_Y - 16;
      const nextY = Math.max(Config.TOTAL_MIN_Y + 16, Math.min(maxY, pk.y + pk.vy * dt));
      let wallHit = false;
      if (isPointInMansion(nextX, nextY)) {
        const c = Math.floor(nextX / Config.TILE);
        const r = Math.floor(nextY / Config.TILE);
        if (
          r >= 0 &&
          r < Config.ROWS &&
          c >= 0 &&
          c < Config.COLS &&
          ctx.nav.map[r][c] === 1
        ) {
          wallHit = true;
        }
      }
      if (wallHit) {
        pk.vx = 0;
        pk.vy = 0;
      } else {
        pk.x = nextX;
        pk.y = nextY;
        pk.vx *= damp;
        pk.vy *= damp;
      }
    }
    if (pk.collectDelay > 0) {
      pk.collectDelay = Math.max(0, pk.collectDelay - dt);
      continue;
    }
    for (let si = 0; si < ctx.survivors.length; si++) {
      const s = ctx.survivors[si];
      if (!s.alive) continue;
      const hasVulture = s.isPlayer && ctx.activeSurvivorPerk === 'vulture';
      const pickupR = hasVulture ? 32 : 28;
      const pdx = s.x - pk.x;
      const pdy = s.y - pk.y;
      if (pdx * pdx + pdy * pdy <= pickupR * pickupR) {
        pk.collected = true;
        if (pk.kind === 'cash') {
          const cashVal = hasVulture ? Math.round(pk.amount * 1.1) : pk.amount;
          s.cash += cashVal;
          s.carriedLoot += cashVal;
          if (s.isPlayer) {
            ctx.stats.cash += cashVal;
            ctx.audio.play('cash');
          }
          ctx.spawnParticles(pk.x, pk.y, '#4ade80', 6, 70);
          ctx.spawnFloat(pk.x, pk.y - 18, `+$${cashVal}`, '#4ade80');
        } else if (pk.kind === 'soul_shard') {
          if (s.isPlayer) {
            // Immediately persist Soul Shards to profile so they are kept even on death
            const profile = accountStorageService.getProfile();
            accountStorageService.saveProfile({
              ...profile,
              soulShards: profile.soulShards + pk.amount,
            });
            ctx.audio.play('cash');
            ctx.onEventFeed?.(
              `+${pk.amount} Soul Shards saved (kept on death)`,
              'info',
            );
          }
          ctx.spawnParticles(pk.x, pk.y, '#c084fc', 8, 82);
          ctx.spawnFloat(pk.x, pk.y - 20, `+${pk.amount} SS`, '#d8b4fe');
        } else if (pk.kind === 'emerald') {
          // Added to carried match Emeralds (banked to menu balance ONLY on Victory)
          s.emeralds += pk.amount;
          if (s.isPlayer) {
            ctx.audio.play('cash');
            ctx.onEventFeed?.(
              `+${pk.amount} Emerald carried (Win to bank)`,
              'info',
            );
          }
          ctx.spawnParticles(pk.x, pk.y, '#10b981', 9, 86);
          ctx.spawnFloat(pk.x, pk.y - 22, `+${pk.amount} EMERALD`, '#34d399');
        }
        ctx.forestPickups.splice(i, 1);
        break;
      }
    }
  }

  // 1e. Acoustic Sound & Aggro Ripples decay/expansion
  if (ctx.lastNoiseAlert) {
    ctx.lastNoiseAlert.timer -= dt;
    if (ctx.lastNoiseAlert.timer <= 0) ctx.lastNoiseAlert = null;
  }
  for (let i = ctx.noiseRipples.length - 1; i >= 0; i--) {
    const rp = ctx.noiseRipples[i];
    rp.r += (rp.maxR - rp.r) * Math.min(1, dt * 5.2) + dt * 55;
    rp.life -= dt;
    if (rp.life <= 0 || rp.r >= rp.maxR) {
      ctx.noiseRipples.splice(i, 1);
    }
  }

  // 1f. Interactive Forest Warding Brazier Shrines (1 per forest wing: North, West, East)
  for (let i = 0; i < ctx.forestShrines.length; i++) {
    const sh = ctx.forestShrines[i];
    if (sh.litT > 0) {
      sh.litT = Math.max(0, sh.litT - dt);
      if (sh.litT <= 0) {
        sh.cooldownT = SHRINE_COOLDOWN_SEC;
      }
      sh.channelT = 0;
      continue;
    }
    if (sh.cooldownT > 0) {
      sh.cooldownT = Math.max(0, sh.cooldownT - dt);
      sh.channelT = 0;
      continue;
    }

    let channeler: Survivor | null = null;
    for (let si = 0; si < ctx.survivors.length; si++) {
      const s = ctx.survivors[si];
      if (!s.alive) continue;
      if (Math.hypot(s.x - sh.x, s.y - sh.y) <= sh.radius + 16) {
        channeler = s;
        break;
      }
    }

    if (channeler) {
      sh.channelT += dt;
      if (sh.channelT >= sh.channelDur) {
        sh.channelT = 0;
        sh.litT = sh.maxLitT;
        channeler.cash += SHRINE_BOUNTY_CASH;
        channeler.wardSpeedT = 4.0;
        if (channeler.isPlayer) {
          ctx.stats.cash += SHRINE_BOUNTY_CASH;
          ctx.audio.play('shrineIgnite', 0.9);
          ctx.shake = Math.max(ctx.shake, 3.6);
          ctx.onEventFeed?.(
            `${sh.name} lit! +$${SHRINE_BOUNTY_CASH} & Sanctuary Light (${Math.round(sh.maxLitT)}s)`,
            'info',
          );
        }
        ctx.spawnParticles(sh.x, sh.y - 6, '#fbbf24', 18, 130);
        ctx.spawnFloat(sh.x, sh.y - 28, `WARD LIT! +$${SHRINE_BOUNTY_CASH}`, '#fde047');
        ctx.shockwaves.push({
          x: sh.x,
          y: sh.y,
          r: 14,
          maxR: SHRINE_LIGHT_RADIUS,
          col: '#fbbf24',
          a: 0.9,
        });
        // Stagger & push back nearby woodland zombies when the sacred brazier flares
        for (let zi = 0; zi < ctx.zombies.length; zi++) {
          const z = ctx.zombies[zi];
          if (!z.alive) continue;
          const zdx = z.x - sh.x;
          const zdy = z.y - sh.y;
          const zd = Math.hypot(zdx, zdy);
          if (zd < 155) {
            const nd = Math.max(1, zd);
            ctx.nav.moveWithCollision(z, (zdx / nd) * 32, (zdy / nd) * 32, ctx.rooms, false);
            z.atkPhase = 'idle';
            z.atkPhaseT = 0;
            z.atkCd = Math.max(z.atkCd, 1.3);
            z.hitT = 0.25;
          }
        }
        // High-risk/high-reward beacon: loud golden acoustic ripple alerts nearby predators!
        ctx.emitNoiseRipple(sh.x, sh.y, 380, '#fbbf24', channeler.id);
      }
    } else if (sh.channelT > 0) {
      sh.channelT = Math.max(0, sh.channelT - dt * 1.8);
    }
  }

  // 2. Woodland Zombies — Asymmetric Senses & Strict Simultaneous Nearby Aggro Cap:
  //    - STALKER (Fast Woodland Zombie) = DEAF, Sight-Only (ignores all Sound Ripples; directional LOS cone)
  //    - BRUTE (Heavy/Big Zombie) = BLIND, Sound-Only (ignores direct LOS; slowly lumbers toward Sound Ripples)
  //    - Anti-Swarm Cap: at most WOODS_MAX_SIMULTANEOUS_AGGRO (2) ambient zombies can aggro near a survivor at once
  const survCount = ctx.survivors.length;
  const survAggroCounts = new Array<number>(survCount).fill(0);
  const aggroCapR = Config.WOODS_AGGRO_CAP_RADIUS;

  // Pre-pass: count already-engaged zombies (ambient + raid actively hunting exposed survivors)
  for (let i = 0; i < ctx.zombies.length; i++) {
    const z = ctx.zombies[i];
    if (!z.alive) continue;
    const raidMeta = ctx.raidZombies.get(z.id);
    const engaged = Boolean(
      z.ambushActive ||
        (z.aggroNoiseT ?? 0) > 0 ||
        (z.atkPhase && z.atkPhase !== 'idle' && !raidMeta?.attackingDoor),
    );
    if (!engaged) continue;
    for (let si = 0; si < survCount; si++) {
      const s = ctx.survivors[si];
      if (!s.alive) continue;
      if (Math.hypot(s.x - z.x, s.y - z.y) <= aggroCapR) {
        survAggroCounts[si]++;
      }
    }
  }

  const wrapZombieAngle = (a: number): number => {
    let out = a;
    while (out > Math.PI) out -= Math.PI * 2;
    while (out < -Math.PI) out += Math.PI * 2;
    return out;
  };

  for (let i = 0; i < ctx.zombies.length; i++) {
    const z = ctx.zombies[i];
    if (!z.alive) {
      ctx.zombieChasePaths.delete(z.id);
      continue;
    }
    if (z.hitT > 0) z.hitT = Math.max(0, z.hitT - dt);
    if (z.atkCd > 0) z.atkCd = Math.max(0, z.atkCd - dt);
    if ((z.slowT ?? 0) > 0) {
      z.slowT = Math.max(0, (z.slowT ?? 0) - dt);
      if (z.slowT <= 0) z.slowPct = 0;
    }
    if ((z.aggroNoiseT ?? 0) > 0) {
      z.aggroNoiseT = Math.max(0, (z.aggroNoiseT ?? 0) - dt);
    }
    if ((z.heardRippleT ?? 0) > 0) {
      z.heardRippleT = Math.max(0, (z.heardRippleT ?? 0) - dt);
    }
    z.lungeX = (z.lungeX ?? 0) * Math.exp(-12 * dt);
    z.lungeY = (z.lungeY ?? 0) * Math.exp(-12 * dt);

    if ((z.stunT ?? 0) > 0) {
      z.stunT = Math.max(0, (z.stunT ?? 0) - dt);
      z.atkPhase = 'idle';
      z.atkPhaseT = 0;
      z.ambushActive = false;
      continue;
    }

    const raid = ctx.raidZombies.get(z.id);
    if (raid) {
      updateRaidZombie(ctx, z, raid, dt, survAggroCounts, aggroCapR);
      continue;
    }

    const isBrute = z.archetype === 'brute';
    const windupDur = isBrute
      ? Config.ZOMBIE_ARCHETYPES.brute.windupDur
      : Config.ZOMBIE_ARCHETYPES.stalker.windupDur;

    // Step 3-phase attack FSM for ambient zombies
    if (z.atkPhase && z.atkPhase !== 'idle') {
      z.atkPhaseT = Math.max(0, (z.atkPhaseT ?? 0) - dt);
      if (z.atkPhaseT <= 0) {
        if (z.atkPhase === 'windup') {
          z.atkPhase = 'strike';
          z.atkPhaseT = ZOMBIE_STRIKE_DUR;
          resolveZombieClubStrike(ctx, z, null);
        } else if (z.atkPhase === 'strike') {
          z.atkPhase = 'recover';
          z.atkPhaseT = ZOMBIE_RECOVER_DUR;
        } else {
          z.atkPhase = 'idle';
          z.atkPhaseT = 0;
        }
      }
      continue;
    }

    const wasEngaged = Boolean(z.ambushActive || (z.aggroNoiseT ?? 0) > 0);
    const keepOutsideMansion = () => {
      if (!isPointInMansion(z.x, z.y)) return;
      const distTop = Math.abs(z.y);
      const distLeft = Math.abs(z.x);
      const distRight = Math.abs(Config.WORLD_W - z.x);
      if (distTop <= distLeft && distTop <= distRight) {
        z.y = -14;
      } else if (distLeft <= distRight) {
        z.x = -14;
      } else {
        z.x = Config.WORLD_W + 14;
      }
    };

    const slowMult = (z.slowT ?? 0) > 0 ? Math.max(0.5, 1 - (z.slowPct ?? 0)) : 1;

    if (!isBrute) {
      // =====================================================================
      // STALKER (Fast Zombie) = 100% DEAF, SIGHT-ONLY (Forest + Mansion Corridors)!
      // Completely ignores ALL Sound Ripples (running, gunfire, crates, shrines, decoys).
      // Aggros ONLY when an exposed survivor enters its directional vision cone + LOS.
      // =====================================================================
      z.aggroNoiseT = 0;
      z.noiseTargetX = undefined;
      z.noiseTargetY = undefined;

      const sightRange = z.sightRange ?? Config.ZOMBIE_ARCHETYPES.stalker.sightRange;
      const baseHalfAng = z.visionHalfAngle ?? Config.ZOMBIE_ARCHETYPES.stalker.visionHalfAngle;
      const coneHalfAng = z.ambushActive ? Math.min(1.05, baseHalfAng * 1.32) : baseHalfAng;
      const bodyBump = Config.ZOMBIE_ARCHETYPES.stalker.bodyBumpRange;
      const heading = z.aimAngle ?? (z.facing >= 0 ? 0 : Math.PI);

      let target: Survivor | null = null;
      let targetIdx = -1;
      let bestDist = sightRange;

      for (let si = 0; si < survCount; si++) {
        const s = ctx.survivors[si];
        if (!s.alive || ctx.isSafelyInLockedRoom(s) || ctx.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
          continue;
        }
        const dx = s.x - z.x;
        const dy = s.y - z.y;
        const d = Math.hypot(dx, dy);
        if (d > bestDist) continue;

        // Anti-swarm cap: never allow >2 simultaneous zombies to dogpile the same survivor
        if (!wasEngaged && survAggroCounts[si] >= Config.WOODS_MAX_SIMULTANEOUS_AGGRO) {
          continue;
        }

        // Directional vision cone check (plus tight 34px physical body-bump if touched from behind)
        const angToTarget = Math.atan2(dy, dx);
        const angDiff = Math.abs(wrapZombieAngle(angToTarget - heading));
        if (angDiff > coneHalfAng && d > bodyBump) continue;

        // Strict Line-of-Sight: trees, walls, and closed doors block Stalker vision!
        if (!ctx.nav.hasLineOfSight(z.x, z.y, s.x, s.y, ctx.rooms)) continue;

        bestDist = d;
        target = s;
        targetIdx = si;
      }

      const stalkerSprintSpd = Math.round(
        Config.ZOMBIE_ARCHETYPES.stalker.sprintSpd * ctx.zombieScaling.spdMult,
      );

      if (target) {
        if (!wasEngaged && targetIdx >= 0) {
          survAggroCounts[targetIdx]++;
        }
        z.ambushActive = true;
        const dx = target.x - z.x;
        const dy = target.y - z.y;
        const d = Math.max(0.001, Math.hypot(dx, dy));
        z.aimAngle = Math.atan2(dy, dx);
        if (Math.abs(dx) > 1) z.facing = dx > 0 ? 1 : -1;

        if (d <= 38 && z.atkCd <= 0) {
          z.atkPhase = 'windup';
          z.atkWindupDur = windupDur;
          z.atkPhaseT = windupDur;
          z.atkHeading = z.aimAngle;
          if (target.isPlayer) {
            ctx.audio.play('clubWindup', 0.72);
          }
        } else if (d > 24) {
          moveZombieTowardPoint(ctx, z, target.x, target.y, stalkerSprintSpd * slowMult, dt, true);
          z.walkPhase += dt * 11.2;
        }
      } else {
        z.ambushActive = false;
        // Calm return to home clearing + gentle sweeping sight cone scan so players can flank it!
        const hdx = z.homeX - z.x;
        const hdy = z.homeY - z.y;
        const hd = Math.hypot(hdx, hdy);
        if (hd > 14) {
          if (isPointInMansion(z.x, z.y)) {
            moveZombieTowardPoint(ctx, z, z.homeX, z.homeY, z.speed * 0.54 * slowMult, dt, true);
          } else {
            const step = z.speed * 0.54 * slowMult * dt;
            ctx.nav.moveWithCollision(z, (hdx / hd) * step, (hdy / hd) * step, ctx.rooms, false);
            keepOutsideMansion();
            if (Math.abs(hdx) > 1) z.facing = hdx > 0 ? 1 : -1;
            z.aimAngle = Math.atan2(hdy, hdx);
          }
          z.walkPhase += dt * 4.4;
        } else {
          ctx.zombieChasePaths.delete(z.id);
          z.patrolSweepPhase = (z.patrolSweepPhase ?? 0) + dt * 0.85;
          const baseAng = z.homeX < 0 ? 0 : z.homeX > Config.WORLD_W ? Math.PI : Math.PI * 0.5;
          z.aimAngle = wrapZombieAngle(baseAng + Math.sin(z.patrolSweepPhase) * 1.15);
          z.facing = Math.cos(z.aimAngle) >= 0 ? 1 : -1;
        }
      }
    } else {
      // =====================================================================
      // BRUTE (Heavy/Big Zombie) = 100% BLIND, SOUND-ONLY (Forest + Mansion Corridors)!
      // Completely blind: NEVER aggros from line-of-sight or visual proximity alone.
      // Slowly lumbers toward nearby Sound Ripples (running, gunfire, dodging, crates, shrines).
      // =====================================================================
      z.ambushActive = false;

      if (ctx.noiseRipples.length > 0) {
        let bestNoiseD = Infinity;
        let heardRp: NoiseRipple | null = null;
        for (let ri = 0; ri < ctx.noiseRipples.length; ri++) {
          const rp = ctx.noiseRipples[ri];
          if (rp.life < rp.maxLife * 0.2) continue;
          const hearRange = Math.min(
            Config.ZOMBIE_ARCHETYPES.brute.hearRange,
            Math.max(195, rp.loudness * 1.15),
          );
          const nd = Math.hypot(rp.x - z.x, rp.y - z.y);
          if (nd <= hearRange && nd < bestNoiseD) {
            bestNoiseD = nd;
            heardRp = rp;
          }
        }

        if (heardRp) {
          // Respect anti-swarm cap near the sound source
          let blockedByCap = false;
          let nearestSurvIdx = -1;
          let nearestSurvD: number = aggroCapR;
          for (let si = 0; si < survCount; si++) {
            const s = ctx.survivors[si];
            if (!s.alive) continue;
            const sd = Math.hypot(s.x - heardRp.x, s.y - heardRp.y);
            if (sd < nearestSurvD) {
              nearestSurvD = sd;
              nearestSurvIdx = si;
            }
          }
          if (
            !wasEngaged &&
            nearestSurvIdx >= 0 &&
            survAggroCounts[nearestSurvIdx] >= Config.WOODS_MAX_SIMULTANEOUS_AGGRO
          ) {
            blockedByCap = true;
          }

          if (!blockedByCap) {
            if (!wasEngaged && nearestSurvIdx >= 0) {
              survAggroCounts[nearestSurvIdx]++;
            }
            z.aggroNoiseT = 5.4;
            z.noiseTargetX = heardRp.x;
            z.noiseTargetY = heardRp.y;
            z.heardRippleT = 1.25;
          }
        }
      }

      const hasNoiseLead =
        (z.aggroNoiseT ?? 0) > 0 &&
        z.noiseTargetX !== undefined &&
        z.noiseTargetY !== undefined;

      if (hasNoiseLead) {
        // If an exposed survivor is right in melee smash range along its sound path, swing heavily!
        let meleeVictim: Survivor | null = null;
        let meleeBestD = 44;
        for (let si = 0; si < survCount; si++) {
          const s = ctx.survivors[si];
          if (!s.alive || ctx.isSafelyInLockedRoom(s) || ctx.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
            continue;
          }
          const sd = Math.hypot(s.x - z.x, s.y - z.y);
          if (sd <= meleeBestD) {
            meleeBestD = sd;
            meleeVictim = s;
          }
        }

        if (meleeVictim && z.atkCd <= 0) {
          const mdx = meleeVictim.x - z.x;
          const mdy = meleeVictim.y - z.y;
          z.aimAngle = Math.atan2(mdy, mdx);
          if (Math.abs(mdx) > 1) z.facing = mdx > 0 ? 1 : -1;
          z.atkPhase = 'windup';
          z.atkWindupDur = windupDur;
          z.atkPhaseT = windupDur;
          z.atkHeading = z.aimAngle;
          if (meleeVictim.isPlayer) {
            ctx.audio.play('clubWindup', 0.92);
          }
        } else {
          const ndx = z.noiseTargetX! - z.x;
          const ndy = z.noiseTargetY! - z.y;
          const nd = Math.hypot(ndx, ndy);
          if (nd > 18) {
            const lumberSpd = z.speed * 0.88 * slowMult;
            moveZombieTowardPoint(ctx, z, z.noiseTargetX!, z.noiseTargetY!, lumberSpd, dt, true);
            z.walkPhase += dt * 5.2;
          } else {
            z.aggroNoiseT = 0;
          }
        }
      } else {
        // Completely blind idle state: lumbers calmly back to home clearing, ignoring silent passersby
        const hdx = z.homeX - z.x;
        const hdy = z.homeY - z.y;
        const hd = Math.hypot(hdx, hdy);
        if (hd > 16) {
          if (isPointInMansion(z.x, z.y)) {
            moveZombieTowardPoint(ctx, z, z.homeX, z.homeY, z.speed * 0.44 * slowMult, dt, true);
          } else {
            const step = z.speed * 0.44 * slowMult * dt;
            ctx.nav.moveWithCollision(z, (hdx / hd) * step, (hdy / hd) * step, ctx.rooms, false);
            keepOutsideMansion();
            if (Math.abs(hdx) > 1) z.facing = hdx > 0 ? 1 : -1;
            z.aimAngle = Math.atan2(hdy, hdx);
          }
          z.walkPhase += dt * 3.4;
        } else {
          ctx.zombieChasePaths.delete(z.id);
        }
      }
    }
  }
}

export function moveZombieTowardPoint(
  ctx: WoodsSystemContext,
  z: WoodlandZombie,
  tx: number,
  ty: number,
  speed: number,
  dt: number,
  isMonsterNav: boolean,
): void {
  if (speed <= 0 || dt <= 0) return;
  const dx = tx - z.x;
  const dy = ty - z.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1) return;
  const step = speed * dt;

  const needsMansionNav =
    (isPointInMansion(z.x, z.y) || isPointInMansion(tx, ty)) &&
    !ctx.nav.hasLineOfSight(z.x, z.y, tx, ty, ctx.rooms);

  if (!needsMansionNav) {
    ctx.zombieChasePaths.delete(z.id);
    ctx.nav.moveWithCollision(z, (dx / dist) * step, (dy / dist) * step, ctx.rooms, isMonsterNav);
    if (Math.abs(dx) > 1) z.facing = dx > 0 ? 1 : -1;
    z.aimAngle = Math.atan2(dy, dx);
    return;
  }

  let cached = ctx.zombieChasePaths.get(z.id);
  if (cached) {
    cached.cd = Math.max(0, cached.cd - dt);
  }
  if (
    !cached ||
    cached.cd <= 0 ||
    cached.idx >= cached.path.length ||
    Math.hypot(cached.tx - tx, cached.ty - ty) > 44
  ) {
    const path = ctx.nav.findPath(
      z.x,
      z.y,
      tx,
      ty,
      ctx.rooms,
      { id: `z_${z.id}` },
      isMonsterNav,
    );
    cached = { path, idx: 0, tx, ty, cd: 0.65 };
    ctx.zombieChasePaths.set(z.id, cached);
  }

  while (cached.idx < cached.path.length) {
    const wp = cached.path[cached.idx];
    if (Math.hypot(wp.x - z.x, wp.y - z.y) <= 14) {
      cached.idx++;
    } else {
      break;
    }
  }

  const wp = cached.idx < cached.path.length ? cached.path[cached.idx] : null;
  const gx = wp ? wp.x : tx;
  const gy = wp ? wp.y : ty;
  const wdx = gx - z.x;
  const wdy = gy - z.y;
  const wd = Math.hypot(wdx, wdy);
  if (wd > 1) {
    ctx.nav.moveWithCollision(z, (wdx / wd) * step, (wdy / wd) * step, ctx.rooms, isMonsterNav);
    if (Math.abs(wdx) > 1) z.facing = wdx > 0 ? 1 : -1;
    z.aimAngle = Math.atan2(wdy, wdx);
  }
}

/**
 * Resolves a Zombie strike against exposed survivors or a targeted room door:
 * - Stalkers deliver fast ambush slashes that trigger Perfect Dodge when timed.
 * - Brutes deliver heavy war-hammer slams on doors that reward Perfect Brace & active gunfire!
 */
export function resolveZombieClubStrike(
  ctx: WoodsSystemContext,
  z: WoodlandZombie,
  doorRm: Room | null,
): void {
  const heading = z.atkHeading ?? z.aimAngle ?? (z.facing >= 0 ? 0 : Math.PI);
  const dirX = Math.cos(heading);
  const dirY = Math.sin(heading);
  const isRaid = ctx.raidZombies.has(z.id);
  const isBrute = z.archetype === 'brute';
  z.atkCd = isBrute
    ? Config.ZOMBIE_ARCHETYPES.brute.atkCd
    : Config.ZOMBIE_ARCHETYPES.stalker.atkCd;
  z.lungeX = dirX * (isBrute ? 16 : 18);
  z.lungeY = dirY * (isBrute ? 16 : 18);

  ctx.slashArcs.push({
    x: z.x + dirX * (isBrute ? 22 : 16),
    y: z.y + dirY * (isBrute ? 22 : 16) - 6,
    ang: heading,
    life: isBrute ? 0.28 : 0.18,
    maxLife: isBrute ? 0.28 : 0.18,
    col: isBrute ? '#f97316' : '#bef264',
    radius: isBrute ? 36 : 22,
    spread: isBrute ? 1.32 : 0.92,
    kind: 'club',
  });

  const strikeRange = (isBrute ? ZOMBIE_SMASH_RANGE + 10 : ZOMBIE_SMASH_RANGE);

  // 1. Check exposed survivors inside the swing cone
  let hitAnySurvivor = false;
  for (let si = 0; si < ctx.survivors.length; si++) {
    const s = ctx.survivors[si];
    if (!s.alive) continue;
    if (ctx.isSurvivorProtectedFromPoint(s, z.x, z.y)) continue;
    const sdx = s.x - z.x;
    const sdy = s.y - z.y;
    const dist = Math.hypot(sdx, sdy);
    if (dist > strikeRange + s.radius * 0.5) continue;
    let diff = Math.atan2(sdy, sdx) - heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (dist > 22 && Math.abs(diff) > (isBrute ? 1.08 : 0.92)) continue;

    if ((s.dodgeIframeT ?? 0) > 0) {
      if (s.isPlayer) {
        ctx.triggerPerfectDodge('survivor', z.x, z.y);
      } else {
        ctx.spawnFloat(s.x, s.y - 24, 'EVADED!', '#38bdf8');
      }
      hitAnySurvivor = true;
      continue;
    }

    hitAnySurvivor = true;
    s.hp -= z.dmg;
    s.hitT = 0.26;
    const kDist = Math.max(1, dist);
    ctx.nav.moveWithCollision(
      s,
      (sdx / kDist) * (isBrute ? 24 : 16),
      (sdy / kDist) * (isBrute ? 24 : 16),
      ctx.rooms,
      false,
    );
    if (s.isPlayer) {
      ctx.audio.play('clubBonk', isBrute ? 1.0 : 0.88);
      ctx.shake = Math.max(ctx.shake, isBrute ? 6.8 : 4.8);
      ctx.hitstopTimer = Math.max(ctx.hitstopTimer, isBrute ? 0.055 : 0.035);
    }
    ctx.spawnParticles(s.x, s.y - 6, isBrute ? '#f97316' : '#bef264', 6, 95);
    ctx.spawnParticles(s.x, s.y - 6, '#ef4444', 5, 85);
    ctx.spawnFloat(s.x, s.y - 24, `-${z.dmg}`, '#fb7185');
    if (s.hp <= 0) {
      ctx.spawnFloat(s.x, s.y - 32, `${s.name} FALLEN!`, '#f43f5e');
      ctx.onEventFeed?.(
        isBrute
          ? `${s.name} was crushed by a Brute Breacher!`
          : isRaid
            ? `${s.name} was overrun by a Stalker Raid!`
            : `${s.name} was ambushed by a Forest Stalker!`,
        'danger',
      );
      ctx.eliminateSurvivor(
        s,
        isBrute
          ? 'You were crushed by a Brute Breacher.'
          : isRaid
            ? 'You were overrun by the Forest Zombie Raid.'
            : 'You were ambushed by a Stalker in the Cursed Woods.',
      );
    }
  }
  if (hitAnySurvivor) return;

  // 2. Heavy Brute / Raid Door Slam (+ Perfect Brace parry counter for Brutes!)
  if (
    doorRm &&
    !doorRm.doorBroken &&
    ctx.isAlignedInFrontOfDoor(doorRm, z.x, z.y, z.radius, 24, 24)
  ) {
    let doorDmg = isBrute ? Math.round(z.dmg * 1.22) : z.dmg;
    const braced = isBrute && Boolean(doorRm.doorBraceArmed);
    if (braced) {
      doorRm.doorBraceArmed = false;
      doorRm.doorBraceWarnT = 0;
      doorRm.doorBraceFlash = 1.0;
      doorDmg = Math.max(1, Math.round(doorDmg * 0.5));
      z.stunT = Math.max(z.stunT ?? 0, 1.85);
      z.atkCd = Math.max(z.atkCd, 2.0);
      ctx.nav.moveWithCollision(z, -dirX * 18, -dirY * 18, ctx.rooms, true);
      ctx.audio.play('parryBrace', 0.95);
      ctx.shockwaves.push({
        x: doorRm.door.x,
        y: doorRm.door.y,
        r: 8,
        maxR: 60,
        col: '#38bdf8',
        a: 0.92,
      });
      ctx.spawnParticles(doorRm.door.x, doorRm.door.y, '#38bdf8', 12, 135);
      ctx.spawnFloat(doorRm.door.x, doorRm.door.y - 42, 'PARRY BRACE! -50% · STUNNED!', '#38bdf8');
      ctx.forceHudSync = true;
    }

    doorRm.doorHp = Math.max(0, doorRm.doorHp - doorDmg);
    doorRm.doorFlash = isBrute ? 0.3 : 0.22;
    doorRm.doorRecoil = isBrute ? 0.92 : 0.72;
    doorRm.doorSuppressedT = Math.max(doorRm.doorSuppressedT ?? 0, isBrute ? 2.0 : 1.5);
    ctx.spawnParticles(doorRm.door.x, doorRm.door.y, isBrute ? '#f97316' : '#d97706', 6, 88);
    ctx.spawnFloat(doorRm.door.x, doorRm.door.y - 28, `-${doorDmg}`, '#fb923c');
    const pSurv = ctx.getPlayerSurvivor();
    const isPlayerRoom = Boolean(pSurv && pSurv.roomId === doorRm.id);
    if (isPlayerRoom) {
      ctx.doorThreatFlash = Math.max(ctx.doorThreatFlash, isBrute ? 0.72 : 0.55);
      if (!braced) ctx.audio.play('clubBonk', isBrute ? 0.9 : 0.75);
      ctx.shake = Math.max(ctx.shake, isBrute ? 4.8 : 3.2);
    }
    if (doorRm.doorHp <= 0) {
      doorRm.doorBroken = true;
      ctx.spawnParticles(doorRm.door.x, doorRm.door.y, '#ef4444', 14, 120);
      ctx.spawnFloat(doorRm.door.x, doorRm.door.y - 36, 'DOOR BREACHED!', '#f43f5e');
      ctx.onEventFeed?.(
        isBrute
          ? `Brute Breacher smashed Room #${doorRm.id + 1}'s door!`
          : `Raid Zombies breached Room #${doorRm.id + 1}!`,
        'danger',
      );
      if (isPlayerRoom) {
        ctx.audio.play('breach', 1.0);
        ctx.shake = Math.max(ctx.shake, 8.0);
      }
    }
    return;
  }

  // Whiffed swing -> subtle swish/bonk near player
  const pSurv = ctx.getPlayerSurvivor();
  if (pSurv && Math.hypot(pSurv.x - z.x, pSurv.y - z.y) < 160) {
    ctx.audio.play('clubBonk', 0.35);
  }
}

/**
 * Zero-allocation per-frame update for Director Peak & Raid Zombies (Brutes + Stalkers).
 * Marches from the Cursed Woods gates to the assigned target room door,
 * delivers telegraphed slams (Brute slams arm Perfect Brace!), breaches broken doors,
 * and flanks exposed survivors.
 */
export function updateRaidZombie(
  ctx: WoodsSystemContext,
  z: WoodlandZombie,
  raid: RaidZombieMeta,
  dt: number,
  survAggroCounts: number[],
  aggroCapR: number,
): void {
  raid.attackingDoor = false;
  if (raid.repathCd > 0) raid.repathCd -= dt;
  const isBrute = (z.archetype ?? raid.archetype) === 'brute';
  const windupDur = isBrute
    ? Config.ZOMBIE_ARCHETYPES.brute.windupDur
    : Config.ZOMBIE_ARCHETYPES.stalker.windupDur;
  const slowMult = (z.slowT ?? 0) > 0 ? Math.max(0.5, 1 - (z.slowPct ?? 0)) : 1;

  // 1. Validate target room & owner; if owner died or abandoned room, pick next strongest living room
  let rm: Room | null = raid.targetRoomId !== null ? ctx.rooms[raid.targetRoomId] ?? null : null;
  let owner: Survivor | null = null;
  if (rm && rm.ownerId !== null) {
    for (let si = 0; si < ctx.survivors.length; si++) {
      const sv = ctx.survivors[si];
      if (sv.id === rm.ownerId && sv.alive) {
        owner = sv;
        break;
      }
    }
  }
  if (!rm || !owner) {
    let bestRoom: Room | null = null;
    let bestOwner: Survivor | null = null;
    let bestScore = -1;
    for (let ri = 0; ri < ctx.rooms.length; ri++) {
      const cand = ctx.rooms[ri];
      if (cand.ownerId === null) continue;
      let candOwner: Survivor | null = null;
      for (let si = 0; si < ctx.survivors.length; si++) {
        const sv = ctx.survivors[si];
        if (sv.id === cand.ownerId && sv.alive) {
          candOwner = sv;
          break;
        }
      }
      if (!candOwner) continue;
      const sc = computeSurvivorRoomStrength(candOwner, cand);
      if (sc > bestScore) {
        bestScore = sc;
        bestRoom = cand;
        bestOwner = candOwner;
      }
    }
    rm = bestRoom;
    owner = bestOwner;
    raid.targetRoomId = rm ? rm.id : null;
    if (rm) {
      raid.path = ctx.nav.findPath(
        z.x,
        z.y,
        rm.door.outX,
        rm.door.outY,
        ctx.rooms,
        { id: `raid_${z.id}` },
        true,
      );
      raid.pathIdx = 0;
      raid.repathCd = 1.4;
    }
  }

  // Step active attack FSM before moving
  if (z.atkPhase && z.atkPhase !== 'idle') {
    z.atkPhaseT = Math.max(0, (z.atkPhaseT ?? 0) - dt);
    if (
      rm &&
      !rm.doorBroken &&
      ctx.isAlignedInFrontOfDoor(rm, z.x, z.y, z.radius, 24, 24)
    ) {
      raid.attackingDoor = true;
    }
    if (z.atkPhaseT <= 0) {
      if (z.atkPhase === 'windup') {
        z.atkPhase = 'strike';
        z.atkPhaseT = ZOMBIE_STRIKE_DUR;
        resolveZombieClubStrike(ctx, z, rm);
      } else if (z.atkPhase === 'strike') {
        z.atkPhase = 'recover';
        z.atkPhaseT = ZOMBIE_RECOVER_DUR;
      } else {
        z.atkPhase = 'idle';
        z.atkPhaseT = 0;
      }
    }
    return;
  }

  // 2. Opportunistic telegraphed swing at any exposed survivor right next to the zombie
  for (let si = 0; si < ctx.survivors.length; si++) {
    const s = ctx.survivors[si];
    if (!s.alive) continue;
    const sdx = s.x - z.x;
    const sdy = s.y - z.y;
    const hitReach = isBrute ? 44 : 38;
    if (sdx * sdx + sdy * sdy <= hitReach * hitReach && !ctx.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
      z.aimAngle = Math.atan2(sdy, sdx);
      z.facing = sdx >= 0 ? 1 : -1;
      if (z.atkCd <= 0) {
        z.atkPhase = 'windup';
        z.atkWindupDur = windupDur;
        z.atkPhaseT = windupDur;
        z.atkHeading = z.aimAngle;
        if (s.isPlayer) ctx.audio.play('clubWindup', isBrute ? 0.9 : 0.78);
      }
      return;
    }
  }

  // 3. Asymmetric Senses Priority (Indoor Corridors & Forest):
  //    - STALKERS (Sight-Only / Deaf): immediately break off door-locks/patrols to chase exposed
  //      survivors spotted in their directional vision cone + unobstructed LOS.
  //    - BRUTES (Sound-Only / Blind): break off distant door-locks/patrols to lumber toward
  //      nearby Sound Ripples (running, gunfire, dodging, crates, shrines).
  if (!isBrute) {
    z.aggroNoiseT = 0;
    z.noiseTargetX = undefined;
    z.noiseTargetY = undefined;

    const wasChasing = Boolean(z.ambushActive);
    const sightRange = z.sightRange ?? Config.ZOMBIE_ARCHETYPES.stalker.sightRange;
    const baseHalfAng = z.visionHalfAngle ?? Config.ZOMBIE_ARCHETYPES.stalker.visionHalfAngle;
    const coneHalfAng = wasChasing ? Math.min(1.05, baseHalfAng * 1.32) : baseHalfAng;
    const bodyBump = Config.ZOMBIE_ARCHETYPES.stalker.bodyBumpRange;
    const heading = z.aimAngle ?? (z.facing >= 0 ? 0 : Math.PI);

    let spottedTarget: Survivor | null = null;
    let spottedIdx = -1;
    let bestDist = sightRange;

    for (let si = 0; si < ctx.survivors.length; si++) {
      const s = ctx.survivors[si];
      if (!s.alive || ctx.isSafelyInLockedRoom(s) || ctx.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
        continue;
      }
      const dx = s.x - z.x;
      const dy = s.y - z.y;
      const d = Math.hypot(dx, dy);
      if (d > bestDist) continue;
      if (!wasChasing && survAggroCounts[si] >= Config.WOODS_MAX_SIMULTANEOUS_AGGRO) {
        continue;
      }
      let angDiff = Math.atan2(dy, dx) - heading;
      while (angDiff > Math.PI) angDiff -= Math.PI * 2;
      while (angDiff < -Math.PI) angDiff += Math.PI * 2;
      if (Math.abs(angDiff) > coneHalfAng && d > bodyBump) continue;
      if (!ctx.nav.hasLineOfSight(z.x, z.y, s.x, s.y, ctx.rooms)) continue;

      bestDist = d;
      spottedTarget = s;
      spottedIdx = si;
    }

    if (spottedTarget) {
      if (!wasChasing && spottedIdx >= 0) {
        survAggroCounts[spottedIdx]++;
      }
      z.ambushActive = true;
      raid.attackingDoor = false;
      const chaseSpd =
        Math.max(
          z.speed,
          Math.round(Config.ZOMBIE_ARCHETYPES.stalker.sprintSpd * ctx.zombieScaling.spdMult),
        ) * slowMult;
      moveZombieTowardPoint(ctx, z, spottedTarget.x, spottedTarget.y, chaseSpd, dt, true);
      z.walkPhase += dt * 11.2;
      raid.repathCd = Math.min(raid.repathCd, 0.25);
      raid.pathIdx = raid.path.length;
      return;
    }

    if (wasChasing) {
      z.ambushActive = false;
      ctx.zombieChasePaths.delete(z.id);
      raid.repathCd = 0;
      raid.pathIdx = raid.path.length;
    }
  } else {
    z.ambushActive = false;
    const wasListening = (z.aggroNoiseT ?? 0) > 0;
    const inDoorMeleeRange = Boolean(
      rm &&
        !rm.doorBroken &&
        ctx.isAlignedInFrontOfDoor(rm, z.x, z.y, z.radius),
    );

    if (ctx.noiseRipples.length > 0) {
      let bestNoiseD = Infinity;
      let heardRp: NoiseRipple | null = null;
      for (let ri = 0; ri < ctx.noiseRipples.length; ri++) {
        const rp = ctx.noiseRipples[ri];
        if (rp.life < rp.maxLife * 0.2) continue;
        // If already slamming a closed door, ignore gunfire/noise coming from safely behind that same door
        if (inDoorMeleeRange && rm && rp.sourceId && rp.sourceId === rm.ownerId) {
          let srcSafe = false;
          for (let si = 0; si < ctx.survivors.length; si++) {
            const sv = ctx.survivors[si];
            if (sv.id === rp.sourceId) {
              srcSafe = ctx.isSafelyInLockedRoom(sv);
              break;
            }
          }
          if (srcSafe) {
            continue;
          }
        }
        const hearRange = Math.min(
          Config.ZOMBIE_ARCHETYPES.brute.hearRange,
          Math.max(195, rp.loudness * 1.15),
        );
        const nd = Math.hypot(rp.x - z.x, rp.y - z.y);
        if (nd <= hearRange && nd < bestNoiseD) {
          bestNoiseD = nd;
          heardRp = rp;
        }
      }

      if (heardRp) {
        let blockedByCap = false;
        let nearestSurvIdx = -1;
        let nearestSurvD: number = aggroCapR;
        for (let si = 0; si < ctx.survivors.length; si++) {
          const s = ctx.survivors[si];
          if (!s.alive) continue;
          const sd = Math.hypot(s.x - heardRp.x, s.y - heardRp.y);
          if (sd < nearestSurvD) {
            nearestSurvD = sd;
            nearestSurvIdx = si;
          }
        }
        if (
          !wasListening &&
          nearestSurvIdx >= 0 &&
          survAggroCounts[nearestSurvIdx] >= Config.WOODS_MAX_SIMULTANEOUS_AGGRO
        ) {
          blockedByCap = true;
        }
        if (!blockedByCap) {
          if (!wasListening && nearestSurvIdx >= 0) {
            survAggroCounts[nearestSurvIdx]++;
          }
          z.aggroNoiseT = 5.4;
          z.noiseTargetX = heardRp.x;
          z.noiseTargetY = heardRp.y;
          z.heardRippleT = 1.25;
        }
      }
    }

    const hasNoiseLead =
      (z.aggroNoiseT ?? 0) > 0 &&
      z.noiseTargetX !== undefined &&
      z.noiseTargetY !== undefined;

    if (hasNoiseLead) {
      const ndx = z.noiseTargetX! - z.x;
      const ndy = z.noiseTargetY! - z.y;
      const nd = Math.hypot(ndx, ndy);
      if (nd > 18) {
        const lumberSpd = z.speed * 0.92 * slowMult;
        moveZombieTowardPoint(ctx, z, z.noiseTargetX!, z.noiseTargetY!, lumberSpd, dt, true);
        z.walkPhase += dt * 5.6;
        raid.repathCd = Math.min(raid.repathCd, 0.25);
        raid.pathIdx = raid.path.length;
        return;
      }
      z.aggroNoiseT = 0;
      ctx.zombieChasePaths.delete(z.id);
      raid.repathCd = 0;
      raid.pathIdx = raid.path.length;
    }
  }

  if (!rm || !owner) return;

  // 4. If target door is intact, march to door exterior and deal telegraphed slams
  if (!rm.doorBroken) {
    // Allow small ±14px vertical spread (within ±18px) when 2+ raid zombies share a doorway front
    let sameDoorIdx = 0;
    let sameDoorCount = 0;
    for (let zi = 0; zi < ctx.zombies.length; zi++) {
      const oz = ctx.zombies[zi];
      if (!oz.alive) continue;
      const oraid = ctx.raidZombies.get(oz.id);
      if (oraid && oraid.targetRoomId === rm.id) {
        if (oz.id === z.id) sameDoorIdx = sameDoorCount;
        sameDoorCount++;
      }
    }
    const laneOffsetY = sameDoorCount <= 1 ? 0 : sameDoorIdx % 2 === 0 ? -14 : 14;
    const targetOutX = rm.door.outX;
    const targetOutY = rm.door.outY + laneOffsetY;

    if (ctx.isAlignedInFrontOfDoor(rm, z.x, z.y, z.radius)) {
      raid.attackingDoor = true;
      z.ambushActive = false;
      z.aimAngle = Math.atan2(rm.door.y - z.y, rm.door.x - z.x);
      z.facing = rm.door.x >= z.x ? 1 : -1;
      z.walkPhase += dt * (isBrute ? 4.4 : 5.6);
      if (z.atkCd <= 0) {
        z.atkPhase = 'windup';
        z.atkWindupDur = windupDur;
        z.atkPhaseT = windupDur;
        z.atkHeading = z.aimAngle;
        if (isBrute) {
          const pSurv = ctx.getPlayerSurvivor();
          if (pSurv && rm.ownerId === pSurv.id) {
            if ((rm.doorBraceWarnT ?? 0) <= 0) {
              rm.doorBraceArmed = false;
            }
            rm.doorBraceWarnT = Math.max(rm.doorBraceWarnT ?? 0, windupDur);
            ctx.forceHudSync = true;
            ctx.audio.play('clubWindup', 0.85);
          }
        }
      } else if (
        (!z.atkPhase || z.atkPhase === 'idle') &&
        (Math.abs(targetOutX - z.x) > 8 || Math.abs(targetOutY - z.y) > 6)
      ) {
        const settleSpd = z.speed * slowMult * 0.72;
        moveZombieTowardPoint(ctx, z, targetOutX, targetOutY, settleSpd, dt, false);
        z.aimAngle = Math.atan2(rm.door.y - z.y, rm.door.x - z.x);
        z.facing = rm.door.x >= z.x ? 1 : -1;
      }
      return;
    }

    const directFinalApproach =
      Math.hypot(targetOutX - z.x, targetOutY - z.y) <= 58 &&
      ctx.nav.hasLineOfSight(z.x, z.y, targetOutX, targetOutY, ctx.rooms);

    let gx = targetOutX;
    let gy = targetOutY;
    let wp: { x: number; y: number } | null = null;
    if (!directFinalApproach) {
      // Advance along cached path toward target room's door exterior (zero allocations)
      if (raid.pathIdx >= raid.path.length && raid.repathCd <= 0) {
        raid.path = ctx.nav.findPath(
          z.x,
          z.y,
          targetOutX,
          targetOutY,
          ctx.rooms,
          { id: `raid_${z.id}` },
          true,
        );
        raid.pathIdx = 0;
        raid.repathCd = 1.3;
      }
      wp = raid.pathIdx < raid.path.length ? raid.path[raid.pathIdx] : null;
      if (wp) {
        gx = wp.x;
        gy = wp.y;
      }
    }

    const wdx = gx - z.x;
    const wdy = gy - z.y;
    const wd = Math.hypot(wdx, wdy);
    if (wp && wd <= 16) {
      raid.pathIdx++;
    } else if (wd > 1) {
      const moveSpd = (isBrute ? z.speed : Math.max(z.speed, 94)) * slowMult;
      z.ambushActive = false;
      const step = moveSpd * dt;
      const prevX = z.x;
      const prevY = z.y;
      ctx.nav.moveWithCollision(z, (wdx / wd) * step, (wdy / wd) * step, ctx.rooms, true);
      if (Math.abs(wdx) > 1) z.facing = wdx > 0 ? 1 : -1;
      z.aimAngle = Math.atan2(wdy, wdx);
      z.walkPhase += dt * (isBrute ? 6.2 : 9.2);
      // If wedged on a corner, trigger clean repath on cooldown
      const movedSq = (z.x - prevX) * (z.x - prevX) + (z.y - prevY) * (z.y - prevY);
      if (movedSq < 0.25 && raid.repathCd <= 0) {
        raid.path = ctx.nav.findPath(
          z.x,
          z.y,
          targetOutX,
          targetOutY,
          ctx.rooms,
          { id: `raid_${z.id}` },
          true,
        );
        raid.pathIdx = 0;
        raid.repathCd = 1.1;
      }
    }
    return;
  }

  // 5. Target door is already broken -> push directly toward the room's owner
  const odx = owner.x - z.x;
  const ody = owner.y - z.y;
  const od = Math.max(0.001, Math.hypot(odx, ody));
  z.aimAngle = Math.atan2(ody, odx);
  if (od > 24) {
    const pushSpd = (isBrute ? z.speed : Math.max(z.speed, 102)) * slowMult;
    z.ambushActive = !isBrute && ctx.nav.hasLineOfSight(z.x, z.y, owner.x, owner.y, ctx.rooms);
    moveZombieTowardPoint(ctx, z, owner.x, owner.y, pushSpd, dt, true);
    z.walkPhase += dt * (isBrute ? 6.6 : 9.8);
  }
}
