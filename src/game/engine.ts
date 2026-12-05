import {
  createEmptyBloodBaitState,
  executeBlackMarketCommand,
  getBlackMarketDrawerViewModel,
  getPowerCutCost,
  getRoomBlackMarketPos,
  launchBloodBaitOrb,
  spawnCursedEmeralds,
  steerMonsterToBaitedRoom,
  updateBloodBaitSystem,
  updateCursedEmeralds,
  type BaitNavCache,
} from './blackMarket';
import {
  Config,
  computeAccountLevelMonsterScaling,
  computeAccountLevelZombieScaling,
  type AccountMonsterScaling,
  type AccountZombieScaling,
} from './config';
import {
  drawTwoUniqueContracts,
  getContractById,
  type ContractModifiers,
} from './cursedContracts';
import { GridNav } from './nav';
import type { BlackMarketGearId } from './metaProgression';
import { accountStorageService } from '../services/accountStorage';
import {
  HellZoneSystem,
  openHellZoneGate,
  type HellZoneCallbacks,
} from '../monster/hellZone';
import {
  MonsterSkillEngine,
  type MonsterSkillActionResult,
  type MonsterSkillEngineCallbacks,
} from '../monster/monsterSkillEngine';
import {
  MonsterRaceEngine,
  type MonsterRaceActionResult,
  type MonsterRaceEngineCallbacks,
} from '../monster/monsterRaceEngine';
import type { MonsterRaceAbilityId, MonsterRaceId } from '../monster/monsterRaces';
import type { MonsterSkillId } from '../monster/monsterSkills';
import {
  FOREST_GATES,
  type ForestWing,
  computeSawtoothNightIntensity,
  getForestWing,
  getForestZoneFromPos,
  getGateAtThreshold,
  isPointInForest,
  isPointInMansion,
} from './worldGeometry';
import type {
  AudioPort,
  BannerTone,
  BloodBaitOrb,
  BloodBaitState,
  BuildingKind,
  ContractOfferState,
  CrimsonFootprint,
  DrawerActionItem,
  DrawerTarget,
  DrawerViewModel,
  EventFeedTone,
  FloatingText,
  FloorStyle,
  ForestShrine,
  GameCommand,
  GameMode,
  GamePhase,
  GreedFogPack,
  HudSnapshot,
  LootCrate,
  MatchEndResult,
  MatchStats,
  MimicCrate,
  Monster,
  MonsterBloodDrop,
  MonsterEvoId,
  MonsterEvoOfferState,
  NightEventId,
  NightEventState,
  NightfallAlert,
  NoiseRipple,
  Particle,
  Projectile,
  Role,
  Room,
  RosterEntry,
  RuinLootPile,
  Shockwave,
  SirenBeaconHud,
  SlashArc,
  SupplyDropRewardType,
  SupplyDropState,
  Survivor,
  UnclaimedRoomProp,
  WoodlandZombie,
  WoodsEmerald,
  WoodsTree,
  WorldView,
  ZombieArchetype,
} from './types';

const EMPTY_MIMICS: MimicCrate[] = [];
const EMPTY_FOOTPRINTS: CrimsonFootprint[] = [];
const EMPTY_GREED_PACKS: GreedFogPack[] = [];
const EMPTY_RUIN_LOOT: RuinLootPile[] = [];
const EMPTY_SIRENS: SirenBeaconHud[] = [];
const EMPTY_POWER_CUTS: Array<{ roomId: number; timer: number }> = [];
const EMPTY_EVO_IDS: MonsterEvoId[] = [];
const NIGHT_EVENT_POOL: readonly NightEventId[] = ['door_rust', 'greed_fog', 'blood_moon'];
const TIER1_EVOS: readonly MonsterEvoId[] = ['emp_roar', 'trap_stalker'];
const TIER2_EVOS: readonly MonsterEvoId[] = ['siege_breaker', 'phantom_step'];

const PARTICLE_POOL_SIZE = Config.MAX_PARTICLES;

export const AI_MONSTER_BLOODLINES: readonly MonsterRaceId[] = [
  'blood_lycan',
  'blood_weaver',
  'doppelganger',
] as const;

export function selectAiMonsterBloodline(
  rng: () => number = Math.random,
  accountLevel = 30,
): MonsterRaceId {
  const pool: readonly MonsterRaceId[] =
    accountLevel < 20
      ? ['blood_lycan']
      : accountLevel < 30
        ? ['blood_lycan', 'blood_weaver']
        : AI_MONSTER_BLOODLINES;
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length);
  return pool[idx] ?? 'blood_lycan';
}

export const DOOR_HITBOX_SAFETY_MARGIN = 15;

// Combat & Bot Realism Tuning (15-20% calmer global pacing)
export const SURVIVOR_BASE_SPEED = 142;
const MONSTER_HP_LEVEL_BONUS = 0.06; // Modest in-match evolution HP bump on top of Account-Level scaling
const MONSTER_FROST_ATK_SLOW_CAP = 0.25; // Never paralyze Monster melee rhythm
const MONSTER_BLOOD_POOL_SIZE = 64;
const MONSTER_WOUNDED_SPEED_MULT = 0.84;
const MONSTER_WINDUP_DUR = 0.17;
const MONSTER_SURVIVOR_WINDUP_DUR = 0.4; // Readable windup vs Survivors for Timed Dodge
const MONSTER_CLEAVE_DUR = 0.14;
const MONSTER_RECOVER_DUR = 0.2;
const SURVIVOR_DODGE_DUR = 0.24;
const SURVIVOR_DODGE_IFRAMES = 0.28;
const SURVIVOR_DODGE_CD = 1.8;
const SURVIVOR_DODGE_SPEED = 390;
const MONSTER_DODGE_DUR = 0.24;
const MONSTER_DODGE_IFRAMES = 0.28;
const MONSTER_DODGE_CD = 2.1;
const MONSTER_DODGE_SPEED = 405;
const PERFECT_DODGE_BUFF_DUR = 3.2;
const PERFECT_DODGE_SLOWMO_DUR = 0.26;
const PERFECT_DODGE_SLOWMO_SCALE = 0.32;
const PERFECT_DODGE_DMG_MULT = 1.65;
const PERFECT_DODGE_SPEED_MULT = 1.35;
const ZOMBIE_WINDUP_DUR = 0.44;
const ZOMBIE_STRIKE_DUR = 0.16;
const ZOMBIE_RECOVER_DUR = 0.28;
const ZOMBIE_SMASH_RANGE = 44;
const TURRET_LOCK_DURATION = 0.32; // Visible lock-on telegraph before firing
const TURRET_DOOR_PORCH_DEPTH = 96; // Exterior doorway porch covering full door-attack reach (strictly before corridor centerline)
const TURRET_DOOR_PORCH_HALF_W = 94; // Lateral door-frame envelope covering angled corner door attackers
const TURRET_HALLWAY_HALF_MARGIN = 4; // Strict corridor centerline guard preventing cross-hallway sniping
const TURRET_DOOR_BOX_REACH = 80; // Max door-AABB distance for exterior door defenders (exceeds 74px monster & 54px zombie attack reach)
const BOT_AIM_JITTER_THREAT = 0.28;
const BOT_AIM_JITTER_CRATE = 0.14;

/**
 * Pure spatial adjacency helper for each room's 2-column × 4-row floor slot grid:
 *   0 | 1
 *   2 | 3
 *   4 | 5
 *   6 | 7
 * Returns orthogonally adjacent (up/down/left/right) slot indices.
 */
export function getOrthogonalSlotIndices(slotIdx: number): number[] {
  if (slotIdx < 0 || slotIdx >= 8) return [];
  const col = slotIdx % 2;
  const row = Math.floor(slotIdx / 2);
  const neighbors: number[] = [];
  if (col > 0) neighbors.push(slotIdx - 1);
  if (col < 1) neighbors.push(slotIdx + 1);
  if (row > 0) neighbors.push(slotIdx - 2);
  if (row < 3) neighbors.push(slotIdx + 2);
  return neighbors;
}

/**
 * Computes total Overclock boost fraction (e.g. 0.35 for +35%) granted to a slot
 * by all orthogonally adjacent Overclock Nodes. Overclock Nodes do not boost themselves.
 */
export function getSlotOverclockBonus(room: Room, slotIdx: number, includeEmpty = false): number {
  const sl = room.slots[slotIdx];
  if (!sl || sl.locked) return 0;
  if (!includeEmpty && (!sl.building || sl.building.kind === 'overclock')) return 0;
  let bonus = 0;
  for (const nIdx of getOrthogonalSlotIndices(slotIdx)) {
    const nb = room.slots[nIdx]?.building;
    if (nb && nb.kind === 'overclock') {
      bonus += Config.OVERCLOCK_NODES[nb.lv]?.boost ?? Config.OVERCLOCK_NODES[0].boost;
    }
  }
  return bonus;
}

export function getBuildingTable(kind: BuildingKind) {
  switch (kind) {
    case 'printer':
      return Config.PRINTERS;
    case 'turret':
      return Config.TURRETS;
    case 'frost':
      return Config.FROST_COILS;
    case 'drone':
      return Config.REPAIR_DRONES;
    case 'overclock':
      return Config.OVERCLOCK_NODES;
  }
}

export function getBuildingTotalCost(kind: BuildingKind, lv: number): number {
  const table = getBuildingTable(kind);
  let total = 0;
  for (let i = 0; i <= lv && i < table.length; i++) {
    total += table[i].cost;
  }
  return total;
}

export function getSellRefund(kind: BuildingKind, lv: number): number {
  return Math.round(getBuildingTotalCost(kind, lv) * Config.SELL_REFUND_RATIO);
}

// ============================================================================
// Cursed Woods 3-Zone Breakable Crates & Geometric Pickups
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

export interface DeathEmeraldDrop {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  amount: number;
  collectDelay: number;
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

const ZOMBIE_RAID_START_DAY = 3;
const ZOMBIE_RAID_BASE_COUNT = 10;
const ZOMBIE_RAID_MAX_ACTIVE = 10;
const ZOMBIE_RAID_MAX_TOTAL = 18;
const ZOMBIE_RAID_BASE_HP = 180;
const ZOMBIE_RAID_BASE_DMG = 22;
const ZOMBIE_RAID_BASE_SPD = 76;
const ZOMBIE_RAID_ATK_CD = 1.24;
const ZOMBIE_RAID_TOP_SHARE = 0.7;
const ZOMBIE_DIRECTOR_PEAK_COOLDOWN_SEC = 20;
const ZOMBIE_DIRECTOR_PEAK_MAX_PER_NIGHT = 2;
const FOREST_PICKUPS_MAX_ACTIVE = 48;

export const GEAR_SPEED_BOOTS_MULT = 1.1;
export const GEAR_ARMORED_VEST_HP_MULT = 1.3;
export const RIFLE_FIRE_CD = 0.36;
export const RIFLE_DMG_RATIO = 0.52;
export const RIFLE_AUTO_RANGE = 225;
export const RIFLE_MANUAL_RANGE = 270;
export const SHOTGUN_GEAR_CLOSE_RANGE = 135;
export const SHOTGUN_GEAR_CLOSE_MULT = 1.25;
export const SHOTGUN_GEAR_KNOCKBACK = 15;

export const FOREST_ZONE_1_MAX_DEPTH = 170;
export const FOREST_ZONE_2_MAX_DEPTH = 345;
export const WOODEN_CRATE_MAX_HP = 20;      // 2 standard hits (10 dmg) OR 1 shotgun blast (20 dmg)
export const SILVER_CRATE_MAX_HP = 100;     // 5 shotgun blasts (20 dmg each)
export const STANDARD_CRATE_HIT_DMG = 10;
export const SHOTGUN_CRATE_BLAST_DMG = 20;
export const SILVER_CRATE_COUNT = 9;        // Distributed across North, West, and East wings
export const DODGE_INPUT_BUFFER_SEC = 0.12;
export const SHRINE_LIT_DURATION_SEC = 22;
export const SHRINE_COOLDOWN_SEC = 20;
export const SHRINE_CHANNEL_SEC = 1.2;
export const SHRINE_BOUNTY_CASH = 55;
export const SHRINE_LIGHT_RADIUS = 175;

export function getForestZone(x: number, y: number): ForestZone {
  return getForestZoneFromPos(x, y);
}

function rollIntInclusive(min: number, max: number, rng: () => number): number {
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

function segmentIntersectsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  r: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) {
    return Math.hypot(cx - x1, cy - y1) <= r;
  }
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return (cx - px) * (cx - px) + (cy - py) * (cy - py) <= r * r;
}

/**
 * Pure 60fps Game Engine.
 * Zero React imports, zero DOM access, zero dependency on bots.ts.
 * All player, bot, or future network actions enter through `dispatch(actorId, cmd)`.
 */
export class GameEngine implements WorldView {
  readonly audio: AudioPort;
  readonly nav: GridNav;

  mode: GameMode = 'TITLE';
  playerRole: Role = 'survivor';
  phase: GamePhase = 'PREP';
  phaseTimer: number = Config.PREP_TIME;
  matchTimer: number = Config.TOTAL_TIME;
  dayCount = 1;
  nightCount = 0;
  time = 0;
  shake = 0;
  shakeDirX = 0;
  shakeDirY = 0;
  dangerIntensity = 0;
  doorThreatFlash = 0;
  nightfallAlert: NightfallAlert | null = null;
  hitstopTimer = 0;
  slowMoTimer = 0;
  perfectDodgeFlash = 0;
  private dayWarnSent = false;
  private extractionWarnSent = false;
  private doorFeedCd: number[] = [0, 0, 0, 0, 0, 0];
  private nextWoodsEntityId = 1;
  private nextNoiseRippleId = 1;
  private sawtoothWasSurge = false;
  private distantGrowlCd = 0;
  lastNoiseAlert: { x: number; y: number; timer: number } | null = null;
  selectedDrawerTarget: DrawerTarget | null = null;
  previewBuildKind: BuildingKind | null = null;
  playerAutoFire = true;
  manualFireHeld = false;

  rooms: Room[] = [];
  survivors: Survivor[] = [];
  monster: Monster | null = null;
  woodsTrees: WoodsTree[] = [];
  lootCrates: LootCrate[] = [];
  forestCrates: ForestCrate[] = [];
  forestPickups: ForestPickup[] = [];
  noiseRipples: NoiseRipple[] = [];
  forestShrines: ForestShrine[] = [];
  deathEmeralds: DeathEmeraldDrop[] = [];
  monsterEmeralds = 0;
  woodsEmeralds: WoodsEmerald[] = [];
  zombies: WoodlandZombie[] = [];
  unclaimedProps: UnclaimedRoomProp[] = [];
  forceHudSync = false;
  private prevDoorBraceWindow = false;
  readonly raidZombies = new Map<number, RaidZombieMeta>();
  private readonly bedAwakeIds = new Set<string>();
  private readonly stepRippleT = new Map<string, number>();
  private readonly zombieChasePaths = new Map<
    number,
    { path: Array<{ x: number; y: number }>; idx: number; tx: number; ty: number; cd: number }
  >();
  private crateTargetedProjectiles = new WeakSet<Projectile>();
  private pvpTargetedProjectiles = new WeakSet<Projectile>();
  private doorGrateProjectiles = new WeakSet<Projectile>();
  private alliedDemonProjectiles = new WeakMap<Projectile, number>();
  private readonly monsterDmgOpts = {
    knockbackX: 0,
    knockbackY: 0,
    particleCol: '',
    fromFirearm: false,
    fromTurretOrGun: false,
  };
  supplyDrop: SupplyDropState | null = null;
  ruinLoot: RuinLootPile[] = [];
  mimicCrates: MimicCrate[] = [];
  crimsonFootprints: CrimsonFootprint[] = [];
  greedPacks: GreedFogPack[] = [];
  nightEvent: NightEventState | null = null;
  nightEventTelegraph: NightEventState | null = null;
  monsterEvoOffer: MonsterEvoOfferState = {
    tier: null,
    options: [],
    timer: 0,
    resolved: true,
  };
  private supplyDropSpawnedThisPhase = false;
  private nextRuinLootId = 1;
  private nextMimicCrateId = 1;
  private nextFootprintId = 1;
  private nextGreedPackId = 1;
  private defenderShakeT = 0;
  private lastNightEventId: NightEventId | null = null;
  private nightEventTriggeredThisNight = false;
  private aiSabotageCheckT = 0;
  projectiles: Projectile[] = [];
  bloodBaitOrbs: BloodBaitOrb[] = [];
  bloodBait: BloodBaitState = createEmptyBloodBaitState();
  private baitNavCache: BaitNavCache = { path: [], repathT: 0, roomId: null };
  readonly particlePool: Particle[];
  private particleCursor = 0;
  readonly monsterBloodPool: MonsterBloodDrop[];
  private monsterBloodCursor = 0;
  private monsterBloodTrailT = 0;
  private monsterWoundedAudioT = 0;
  private monsterWoundedBannerSent = false;
  /** Invisible DDA crate loot mercy luck [0..1] fed quietly by Brain 1 (never shown in UI) */
  private directorLootLuck = 0;
  private prevDirectorSurge = false;
  private directorPeakWaveCd = 0;
  private directorPeakWavesThisNight = 0;
  matchAccountLevel = 1;
  monsterScaling: AccountMonsterScaling = computeAccountLevelMonsterScaling(1);
  zombieScaling: AccountZombieScaling = computeAccountLevelZombieScaling(1);

  isWestWingUnlocked(): boolean {
    return this.matchAccountLevel >= 6;
  }

  isEastWingUnlocked(): boolean {
    return this.matchAccountLevel >= 10;
  }

  isHellZoneUnlocked(): boolean {
    return this.matchAccountLevel >= 10;
  }

  isBlackMarketUnlocked(): boolean {
    return this.matchAccountLevel >= 6;
  }

  isForestWingUnlocked(wing: ForestWing | null): boolean {
    if (wing === 'west') return this.isWestWingUnlocked();
    if (wing === 'east') return this.isEastWingUnlocked();
    return wing === 'north';
  }

  private getUnlockedForestGates() {
    return FOREST_GATES.filter((g) => this.isForestWingUnlocked(g.id));
  }
  floats: FloatingText[] = [];
  shockwaves: Shockwave[] = [];
  slashArcs: SlashArc[] = [];
  stats: MatchStats & {
    cratesLooted: number;
    bloodBaitsUsed: number;
    doorsBreached: number;
    survivalSec: number;
    bountyActive: boolean;
  } = {
    cash: 0,
    dmg: 0,
    time: 0,
    kills: 0,
    cratesLooted: 0,
    bloodBaitsUsed: 0,
    doorsBreached: 0,
    survivalSec: 0,
    bountyActive: false,
  };
  private activeSurvivorPerk: string | null = null;
  private activeMonsterRelic: string | null = null;
  activeEquippedWeapon: BlackMarketGearId | null = null;
  activeEquippedWearable: BlackMarketGearId | null = null;
  private bloodhoundTimer = 0;
  private monsterKnockbackAccum = 0;
  contractOffer: ContractOfferState = {
    options: [],
    timer: 0,
    activeId: null,
    resolved: true,
  };

  readonly hellZone = new HellZoneSystem();
  readonly monsterSkillEngine = new MonsterSkillEngine();
  readonly monsterRaceEngine = new MonsterRaceEngine();
  equippedMonsterSkills: string[] = [];
  private readonly hellZoneHooks: HellZoneCallbacks;
  private readonly monsterSkillHooks: MonsterSkillEngineCallbacks;
  private readonly monsterRaceHooks: MonsterRaceEngineCallbacks;
  private readonly decoyShadowProjectiles = new WeakSet<Projectile>();

  onBanner: ((text: string, tone: BannerTone) => void) | null = null;
  onEventFeed: ((text: string, tone: EventFeedTone) => void) | null = null;
  onEnd: ((result: MatchEndResult) => void) | null = null;

  constructor(audio: AudioPort, nav: GridNav) {
    this.audio = audio;
    this.nav = nav;
    openHellZoneGate(this.nav.map);
    this.hellZoneHooks = {
      onGrantMonsterXp: (xp) => this.addMonsterXp(xp),
      onBloodCrystalCollected: (_total, _x, _y) => {
        this.monsterSkillEngine.addBloodCrystals(1);
        this.onEventFeed?.('Monster looted a Blood Crystal!', 'warn');
      },
      onSurvivorLavaDeath: (s) => {
        this.onEventFeed?.(`${s.name} burned in the Hell Zone lava!`, 'danger');
        this.eliminateSurvivor(s, 'You were consumed by the Hell Zone lava.');
      },
      onMonsterDemonHit: (_x, _y, dmg, killed) => {
        if (this.monster) {
          this.monsterSkillEngine.applyMeleeLifesteal(this.monster, dmg);
          if (this.monster.isPlayer) this.stats.dmg += dmg;
        }
        if (killed) {
          this.monsterRaceEngine.onDemonKill();
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.05);
        }
      },
      onMonsterPerfectDodgeDemon: (dx, dy) => {
        this.triggerPerfectDodge('monster', dx, dy);
      },
      spawnParticles: (x, y, col, count, speed) => this.spawnParticles(x, y, col, count, speed),
      spawnFloat: (x, y, text, col) => this.spawnFloat(x, y, text, col),
      spawnSlashArc: (x, y, ang, style) => {
        this.slashArcs.push({
          x,
          y,
          ang,
          life: 0.24,
          maxLife: 0.24,
          col: style?.col,
          radius: style?.radius,
          spread: style?.spread,
          kind: style?.kind,
        });
      },
      playSound: (sound, intensity) => this.audio.play(sound, intensity),
      addShake: (amount) => {
        this.shake = Math.max(this.shake, amount);
      },
    };
    this.monsterSkillHooks = {
      moveMonsterWithCollision: (dx, dy) => {
        if (this.monster) {
          // Hard anti-teleport invariant: no single collision callback may displace > 18px in one call
          const d = Math.hypot(dx, dy);
          if (d > 18) {
            const scale = 18 / d;
            this.nav.moveWithCollision(this.monster, dx * scale, dy * scale, this.rooms, true);
          } else {
            this.nav.moveWithCollision(this.monster, dx, dy, this.rooms, true);
          }
        }
      },
      moveActorWithCollision: (actor, dx, dy) => {
        this.nav.moveWithCollision(actor, dx, dy, this.rooms, true);
      },
      onDoorDamaged: (rm, dmg, sourceLabel) => {
        if (rm.doorBroken) return;
        rm.doorHp = Math.max(0, rm.doorHp - dmg);
        rm.doorFlash = 1;
        rm.doorRecoil = 1;
        if (this.monster?.isPlayer) this.stats.dmg += dmg;
        this.spawnParticles(rm.door.x, rm.door.y, '#fb923c', 7, 100);
        this.spawnFloat(rm.door.x, rm.door.y - 24, `-${dmg}`, '#fb923c');
        if (rm.doorHp <= 0) {
          rm.doorBroken = true;
          if (this.monster?.isPlayer) {
            this.stats.doorsBreached += 1;
          }
          this.audio.play('breach', 0.9);
          this.shake = Math.max(this.shake, 10);
          this.spawnParticles(rm.door.x, rm.door.y, '#fbbf24', 14, 135);
          this.spawnFloat(rm.door.x, rm.door.y - 34, `${sourceLabel} BREACH!`, '#f43f5e');
          this.onEventFeed?.(`Room #${rm.id + 1} door breached by ${sourceLabel}!`, 'danger');
        } else {
          this.audio.play('bang', 0.75);
        }
      },
      spawnParticles: (x, y, col, count, speed) => this.spawnParticles(x, y, col, count, speed),
      spawnFloat: (x, y, text, col) => this.spawnFloat(x, y, text, col),
      addShockwave: (x, y, maxR, col) => {
        this.shockwaves.push({ x, y, r: 14, maxR, col, a: 0.92 });
      },
      playSound: (sound, intensity) => this.audio.play(sound, intensity),
      addShake: (amount) => {
        this.shake = Math.max(this.shake, amount);
      },
      onEventFeed: (text, tone) => this.onEventFeed?.(text, tone),
      onBanner: (text, tone) => this.onBanner?.(text, tone),
    };
    this.monsterRaceHooks = {
      ...this.monsterSkillHooks,
      onGrantMonsterXp: (xp) => this.addMonsterXp(xp),
      onGrantSurvivorCash: (survivorId, cash, label) => {
        for (let i = 0; i < this.survivors.length; i++) {
          const sv = this.survivors[i];
          if (sv.id === survivorId && sv.alive) {
            sv.cash += cash;
            if (sv.isPlayer) {
              this.stats.cash += cash;
              this.audio.play('cash');
              this.onEventFeed?.(`${label}: +$${cash}!`, 'info');
            }
            break;
          }
        }
      },
      getRoomIncomeRate: (rm) => {
        if (rm.ownerId === null) return 0;
        for (let i = 0; i < this.survivors.length; i++) {
          const sv = this.survivors[i];
          if (sv.id === rm.ownerId && sv.alive) {
            return this.getIncomeRate(sv);
          }
        }
        return 0;
      },
    };
    this.particlePool = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      max: 1,
      col: '#ffffff',
      sz: 3,
    }));
    this.monsterBloodPool = Array.from({ length: MONSTER_BLOOD_POOL_SIZE }, (_, idx) => ({
      active: false,
      x: 0,
      y: 0,
      r: 5,
      life: 0,
      maxLife: 12,
      seed: idx * 1.37,
    }));
    this.resetWorld();
  }

  get mapBlackoutTimer(): number {
    return Math.max(
      this.monsterSkillEngine.mapBlackoutTimer,
      this.monsterRaceEngine.eclipseBlackoutTimer,
    );
  }

  activateMonsterRaceAbility(
    slotOrId: 0 | 1 | 2 | MonsterRaceAbilityId,
  ): MonsterRaceActionResult {
    return this.monsterRaceEngine.activateAbility(
      slotOrId,
      this.monster,
      this.survivors,
      this.rooms,
      this.phase === 'PREP',
      this.monsterRaceHooks,
    );
  }

  triggerEmeraldBaitTeleport(): MonsterRaceActionResult {
    return this.monsterRaceEngine.triggerEmeraldBaitTeleport(
      this.monster,
      this.survivors,
      this.monsterRaceHooks,
    );
  }

  hasMonsterSkill(skillId: string): boolean {
    if (this.monsterSkillEngine.hasSkill(skillId)) return true;
    for (let i = 0; i < this.equippedMonsterSkills.length; i++) {
      if (this.equippedMonsterSkills[i] === skillId) return true;
    }
    return false;
  }

  activateMonsterSkill(skillId: MonsterSkillId): MonsterSkillActionResult {
    return this.monsterSkillEngine.activateSkill(
      skillId,
      this.monster,
      this.rooms,
      this.phase === 'PREP',
      this.monsterSkillHooks,
    );
  }

  selectMonsterDraftSkill(
    skillId: MonsterSkillId,
    replaceSkillId?: MonsterSkillId,
  ): MonsterSkillActionResult {
    return this.monsterSkillEngine.selectDraftSkill(
      skillId,
      this.monster,
      this.monsterSkillHooks,
      replaceSkillId,
    );
  }

  skipMonsterDraft(): MonsterSkillActionResult {
    return this.monsterSkillEngine.skipDraft();
  }

  useBloodCrystalHeal(): MonsterSkillActionResult {
    return this.monsterSkillEngine.useBloodCrystalHeal(this.monster, this.monsterSkillHooks);
  }

  buyMonsterSkillWithCrystals(
    skillId: MonsterSkillId,
    replaceSkillId?: MonsterSkillId,
  ): MonsterSkillActionResult {
    return this.monsterSkillEngine.buySkillWithBloodCrystals(
      skillId,
      this.monster,
      this.monsterSkillHooks,
      replaceSkillId,
    );
  }

  static buildRoster(playerRole: Role): RosterEntry[] {
    const pool = [...Config.BOT_NAMES].sort(() => Math.random() - 0.5);
    const roster: RosterEntry[] = [];
    for (let i = 0; i < 4; i++) {
      const isPlayer = playerRole === 'survivor' && i === 0;
      roster.push({
        id: `s${i}`,
        role: 'survivor',
        isPlayer,
        name: isPlayer ? 'YOU' : pool.pop() ?? `Survivor_${i + 1}`,
      });
    }
    const monsterIsPlayer = playerRole === 'monster';
    roster.push({
      id: 'm0',
      role: 'monster',
      isPlayer: monsterIsPlayer,
      name: monsterIsPlayer ? 'YOU' : pool.pop() ?? 'Nightmare',
    });
    return roster;
  }

  resetWorld(): void {
    this.phase = 'PREP';
    this.phaseTimer = Config.PREP_TIME;
    this.matchTimer = Config.TOTAL_TIME;
    this.dayCount = 1;
    this.nightCount = 0;
    this.time = 0;
    this.shake = 0;
    this.shakeDirX = 0;
    this.shakeDirY = 0;
    this.dangerIntensity = 0;
    this.doorThreatFlash = 0;
    this.nightfallAlert = null;
    this.hitstopTimer = 0;
    this.slowMoTimer = 0;
    this.perfectDodgeFlash = 0;
    this.dayWarnSent = false;
    this.extractionWarnSent = false;
    this.doorFeedCd = [0, 0, 0, 0, 0, 0];
    this.nextWoodsEntityId = 1;
    this.nextNoiseRippleId = 1;
    this.sawtoothWasSurge = false;
    this.distantGrowlCd = 0;
    this.lastNoiseAlert = null;
    this.selectedDrawerTarget = null;
    this.previewBuildKind = null;
    this.playerAutoFire = true;
    this.manualFireHeld = false;

    this.rooms = this.createRooms();
    this.woodsTrees = this.createWoodsTrees();
    this.nav.setAccountLevel(this.matchAccountLevel);
    this.nav.setWoodsTrees(this.woodsTrees);
    this.forestShrines = this.createForestShrines();
    this.noiseRipples = [];
    this.lootCrates = [];
    this.forestCrates = [];
    this.forestPickups = [];
    this.deathEmeralds = [];
    this.monsterEmeralds = 0;
    this.crateTargetedProjectiles = new WeakSet<Projectile>();
    this.pvpTargetedProjectiles = new WeakSet<Projectile>();
    this.doorGrateProjectiles = new WeakSet<Projectile>();
    this.alliedDemonProjectiles = new WeakMap<Projectile, number>();
    this.woodsEmeralds = [];
    this.zombies = [];
    this.unclaimedProps = [];
    this.forceHudSync = false;
    this.prevDoorBraceWindow = false;
    this.raidZombies.clear();
    this.bedAwakeIds.clear();
    this.stepRippleT.clear();
    this.zombieChasePaths.clear();
    this.supplyDrop = null;
    this.ruinLoot = [];
    this.mimicCrates = [];
    this.crimsonFootprints = [];
    this.greedPacks = [];
    this.nightEvent = null;
    this.nightEventTelegraph = null;
    this.monsterEvoOffer = {
      tier: null,
      options: [],
      timer: 0,
      resolved: true,
    };
    this.supplyDropSpawnedThisPhase = false;
    this.nextRuinLootId = 1;
    this.nextMimicCrateId = 1;
    this.nextFootprintId = 1;
    this.nextGreedPackId = 1;
    this.defenderShakeT = 0;
    this.lastNightEventId = null;
    this.nightEventTriggeredThisNight = false;
    this.aiSabotageCheckT = 0;
    this.survivors = [];
    this.monster = null;
    this.projectiles = [];
    this.bloodBaitOrbs = [];
    this.bloodBait = createEmptyBloodBaitState();
    this.baitNavCache = { path: [], repathT: 0, roomId: null };
    for (let i = 0; i < this.particlePool.length; i++) {
      this.particlePool[i].active = false;
    }
    this.particleCursor = 0;
    for (let i = 0; i < this.monsterBloodPool.length; i++) {
      this.monsterBloodPool[i].active = false;
    }
    this.monsterBloodCursor = 0;
    this.monsterBloodTrailT = 0;
    this.monsterWoundedAudioT = 0;
    this.monsterWoundedBannerSent = false;
    this.directorLootLuck = 0;
    this.prevDirectorSurge = false;
    this.directorPeakWaveCd = 0;
    this.directorPeakWavesThisNight = 0;
    this.floats = [];
    this.shockwaves = [];
    this.slashArcs = [];
    this.stats = {
      cash: 0,
      dmg: 0,
      time: 0,
      kills: 0,
      cratesLooted: 0,
      bloodBaitsUsed: 0,
      doorsBreached: 0,
      survivalSec: 0,
      bountyActive: false,
    };
    this.activeSurvivorPerk = null;
    this.activeMonsterRelic = null;
    this.activeEquippedWeapon = null;
    this.activeEquippedWearable = null;
    this.bloodhoundTimer = 0;
    this.equippedMonsterSkills.length = 0;
    this.hellZone.reset();
    this.monsterSkillEngine.resetForMatch();
    this.monsterRaceEngine.resetForMatch();
    this.monsterKnockbackAccum = 0;
    this.contractOffer = {
      options: [],
      timer: 0,
      activeId: null,
      resolved: true,
    };
  }

  private createForestShrines(): ForestShrine[] {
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

  /**
   * Emits an expanding acoustic ripple on the Canvas floor that alerts nearby woodland zombies
   * and (during NIGHT) draws the AI Monster's attention toward loud free-roaming activity.
   */
  emitNoiseRipple(x: number, y: number, loudness: number, col = '#38bdf8', sourceId?: string): void {
    if (this.noiseRipples.length >= 16) {
      this.noiseRipples.shift();
    }
    this.noiseRipples.push({
      id: this.nextNoiseRippleId++,
      x,
      y,
      r: 12,
      maxR: Math.min(240, loudness * 0.65),
      life: 0.95,
      maxLife: 0.95,
      loudness,
      col,
      sourceId,
    });
    if (isPointInForest(x, y) && loudness >= 210) {
      this.lastNoiseAlert = { x, y, timer: 4.5 };
    }
  }

  private createWoodsTrees(): WoodsTree[] {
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

  /**
   * Spawns a fresh wave of glowing Supply Crates, Breakable Wooden/Silver Crates, Cursed Emeralds,
   * and Woodland Zombies across ALL 3 wings of the Cursed Forest (North, West, East).
   */
  spawnWoodsWave(): void {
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
      this.isForestWingUnlocked(getForestWing(sp.x, sp.y)),
    );

    this.lootCrates = unlockedSpots.map((sp, idx) => ({
      id: this.nextWoodsEntityId++,
      x: sp.x,
      y: sp.y,
      kind: sp.kind,
      value: sp.value,
      opened: false,
      openAnim: 0,
      pulseSeed: idx * 1.37,
    }));

    // Spawn glowing Cursed Emeralds ONLY across unlocked forest wings
    this.woodsEmeralds = spawnCursedEmeralds(() => this.nextWoodsEntityId++).filter((em) =>
      this.isForestWingUnlocked(getForestWing(em.x, em.y)),
    );

    // Spawn Breakable Wooden & Silver Crates across unlocked wings & distance zones
    this.spawnForestCrates();

    // Keep surviving zombies & prune dead entries cleanly
    this.zombies = this.zombies.filter((z) => {
      if (!z.alive) {
        this.raidZombies.delete(z.id);
        return false;
      }
      return true;
    });
    let ambientWoodsCount = 0;
    for (let i = 0; i < this.zombies.length; i++) {
      if (!this.raidZombies.has(this.zombies[i].id)) ambientWoodsCount++;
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
      this.zombies.length < ZOMBIE_RAID_MAX_TOTAL;
      i++
    ) {
      const { x: gx, y: gy, archetype } = guardSpots[i];
      if (!this.isForestWingUnlocked(getForestWing(gx, gy))) continue;
      const occupied = this.zombies.some((z) => Math.hypot(z.x - gx, z.y - gy) < 60);
      if (occupied) continue;
      this.zombies.push(
        this.createArchetypeZombie(archetype, gx, gy, i, Math.max(1, this.dayCount)),
      );
      ambientWoodsCount++;
    }
  }

  /**
   * Instantiates a scaled Stalker (DEAF, Sight-Only) or Brute (BLIND, Sound-Only) zombie
   * aligned with Player Account Level (Lv.1-30) and current match progression.
   */
  private createArchetypeZombie(
    archetype: ZombieArchetype,
    x: number,
    y: number,
    seedIdx: number,
    dayNumber: number,
  ): WoodlandZombie {
    const zScale = computeAccountLevelZombieScaling(this.matchAccountLevel);
    this.zombieScaling = zScale;
    const dayIdx = Math.max(0, dayNumber - 1);
    const id = this.nextWoodsEntityId++;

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
  computeSurvivorRoomStrength(s: Survivor, rm: Room): number {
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

  private getRankedOccupiedRooms(): Array<{ survivor: Survivor; room: Room; strength: number }> {
    const ranked: Array<{ survivor: Survivor; room: Room; strength: number }> = [];
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      if (rm.ownerId === null) continue;
      let owner: Survivor | null = null;
      for (let si = 0; si < this.survivors.length; si++) {
        const sv = this.survivors[si];
        if (sv.id === rm.ownerId && sv.alive) {
          owner = sv;
          break;
        }
      }
      if (!owner) continue;
      ranked.push({
        survivor: owner,
        room: rm,
        strength: this.computeSurvivorRoomStrength(owner, rm),
      });
    }
    ranked.sort((a, b) => b.strength - a.strength || a.room.id - b.room.id);
    return ranked;
  }

  private spawnCoordinatedRaider(
    archetype: ZombieArchetype,
    rm: Room,
    gateIdx: number,
    seedIdx: number,
    dayNumber: number,
  ): WoodlandZombie {
    const unlockedGates = this.getUnlockedForestGates();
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

    const z = this.createArchetypeZombie(archetype, sx, sy, seedIdx, dayNumber);
    this.zombies.push(z);

    const path = this.nav.findPath(
      sx,
      sy,
      rm.door.outX,
      rm.door.outY,
      this.rooms,
      { id: `raid_${z.id}` },
      true,
    );
    this.raidZombies.set(z.id, {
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
  triggerDirectorPeakZombieWave(nightNumber = Math.max(1, this.nightCount)): number {
    this.zombies = this.zombies.filter((z) => {
      if (!z.alive) {
        this.raidZombies.delete(z.id);
        return false;
      }
      return true;
    });

    const ranked = this.getRankedOccupiedRooms();
    if (ranked.length === 0) return 0;

    const activeRaidCount = this.raidZombies.size;
    const raidSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_ACTIVE - activeRaidCount);
    const totalSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_TOTAL - this.zombies.length);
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
      this.spawnCoordinatedRaider(
        archetype,
        targetEntry.room,
        gateIdx,
        i + nightNumber,
        Math.max(this.dayCount, nightNumber),
      );
      spawned++;
    }

    if (spawned > 0) {
      this.directorPeakWaveCd = ZOMBIE_DIRECTOR_PEAK_COOLDOWN_SEC;
      this.directorPeakWavesThisNight += 1;
      this.onEventFeed?.(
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
  triggerForestZombieRaid(dayNumber = this.dayCount): number {
    if (dayNumber < ZOMBIE_RAID_START_DAY) return 0;

    // Prune dead zombies & count current active totals against mobile FPS caps
    this.zombies = this.zombies.filter((z) => {
      if (!z.alive) {
        this.raidZombies.delete(z.id);
        return false;
      }
      return true;
    });
    const activeRaidCount = this.raidZombies.size;
    const raidSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_ACTIVE - activeRaidCount);
    const totalSlotsLeft = Math.max(0, ZOMBIE_RAID_MAX_TOTAL - this.zombies.length);
    const desiredCount = Math.min(ZOMBIE_RAID_BASE_COUNT, raidSlotsLeft, totalSlotsLeft);
    if (desiredCount <= 0) return 0;

    const ranked = this.getRankedOccupiedRooms();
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
      this.spawnCoordinatedRaider(archetype, rm, i % FOREST_GATES.length, i, dayNumber);
      spawned++;
    }

    if (spawned > 0) {
      this.onBanner?.(`DAY ${dayNumber} — FOREST ZOMBIE RAID!`, 'night');
      this.onEventFeed?.(
        hasOthers
          ? `ZOMBIE RAID (${spawned})! BRUTES & STALKERS SWARM ${topEntry.survivor.name}'s Room #${topEntry.room.id + 1}!`
          : `ZOMBIE RAID (${spawned}) — BRUTES & STALKERS SWARM ${topEntry.survivor.name}'s Room #${topEntry.room.id + 1}!`,
        'danger',
      );
    }
    return spawned;
  }

  private isValidForestCratePoint(
    x: number,
    y: number,
    placed: readonly ForestCrate[],
    minCrateGap: number,
  ): boolean {
    if (!isPointInForest(x, y)) return false;
    if (!this.isForestWingUnlocked(getForestWing(x, y))) return false;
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
    for (let i = 0; i < this.forestShrines.length; i++) {
      const sh = this.forestShrines[i];
      if (Math.hypot(x - sh.x, y - sh.y) < sh.radius + 36) {
        return false;
      }
    }
    // Clear of circular tree trunks
    for (let i = 0; i < this.woodsTrees.length; i++) {
      const tr = this.woodsTrees[i];
      if (Math.hypot(x - tr.x, y - tr.y) < tr.r + 30) {
        return false;
      }
    }
    // Clear of supply crate clearings
    for (let i = 0; i < this.lootCrates.length; i++) {
      const lc = this.lootCrates[i];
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

  private pickValidWingPoint(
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
      if (this.isValidForestCratePoint(x, y, placed, minCrateGap)) {
        return { x: Math.round(x), y: Math.round(y) };
      }
    }
    for (let gy = Math.ceil(minY / 42) * 42; gy <= maxY; gy += 42) {
      for (let gx = Math.ceil(minX / 44) * 44; gx <= maxX; gx += 44) {
        if (this.isValidForestCratePoint(gx, gy, placed, 34)) {
          return { x: gx, y: gy };
        }
      }
    }
    return { x: Math.round((minX + maxX) * 0.5), y: Math.round((minY + maxY) * 0.5) };
  }

  private spawnForestCrates(): void {
    const crates: ForestCrate[] = [];
    const silverUnlocked = this.matchAccountLevel >= 10;

    // Unlocked Forest Wings: [minX, maxX, minY, maxY, silverCount, woodenCount]
    // West Wing (Bramble Hollow) unlocks at Lv.6; East Wing (Sunken Glade) & Silver Crates unlock at Lv.10.
    const northMinX = this.isWestWingUnlocked() ? Config.WOODS_MIN_X + 60 : 36;
    const northMaxX = this.isEastWingUnlocked() ? Config.WOODS_MAX_X - 60 : Config.WORLD_W - 36;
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
    if (this.isWestWingUnlocked()) {
      wingSpecs.push([
        Config.WOODS_MIN_X + 44,
        -44,
        36,
        Config.WOODS_FLANK_MAX_Y - 44,
        silverUnlocked ? 4 : 0,
        6,
      ]);
    }
    if (this.isEastWingUnlocked()) {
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
        const pt = this.pickValidWingPoint(crates, minX, maxX, minY, maxY, 56);
        crates.push({
          id: this.nextWoodsEntityId++,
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
        const pt = this.pickValidWingPoint(crates, minX, maxX, minY, maxY, 46);
        crates.push({
          id: this.nextWoodsEntityId++,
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

    this.forestCrates = crates;
  }

  private createRooms(): Room[] {
    const T = Config.TILE;
    // 6 equal 5x8 Survivor Rooms (North 0/1, Mid 2/3, South 4/5) flanking the central vertical corridor
    // with the Grand West-East Forest Corridor at rows 19..21 between Mid & South tiers.
    const defs: Array<{
      id: number;
      side: 'left' | 'right';
      floor: FloorStyle;
      c1: number;
      r1: number;
      c2: number;
      r2: number;
      doorCol: number;
      doorRows: [number, number];
      attackTile: { c: number; r: number };
      bedTile: { c: number; r: number };
      slotTiles: Array<[number, number]>;
    }> = [
      {
        id: 0,
        side: 'left',
        floor: 'wood',
        c1: 1,
        r1: 1,
        c2: 5,
        r2: 8,
        doorCol: 6,
        doorRows: [4, 5],
        attackTile: { c: 7, r: 4.5 },
        bedTile: { c: 2, r: 2.0 },
        slotTiles: [
          [2, 3.55],
          [4, 3.55],
          [2, 4.95],
          [4, 4.95],
          [2, 6.35],
          [4, 6.35],
          [2, 7.75],
          [4, 7.75],
        ],
      },
      {
        id: 1,
        side: 'right',
        floor: 'checker',
        c1: 12,
        r1: 1,
        c2: 16,
        r2: 8,
        doorCol: 11,
        doorRows: [4, 5],
        attackTile: { c: 10, r: 4.5 },
        bedTile: { c: 15, r: 2.0 },
        slotTiles: [
          [13, 3.55],
          [15, 3.55],
          [13, 4.95],
          [15, 4.95],
          [13, 6.35],
          [15, 6.35],
          [13, 7.75],
          [15, 7.75],
        ],
      },
      {
        id: 2,
        side: 'left',
        floor: 'slate',
        c1: 1,
        r1: 10,
        c2: 5,
        r2: 17,
        doorCol: 6,
        doorRows: [13, 14],
        attackTile: { c: 7, r: 13.5 },
        bedTile: { c: 2, r: 11.0 },
        slotTiles: [
          [2, 12.55],
          [4, 12.55],
          [2, 13.95],
          [4, 13.95],
          [2, 15.35],
          [4, 15.35],
          [2, 16.75],
          [4, 16.75],
        ],
      },
      {
        id: 3,
        side: 'right',
        floor: 'velvet',
        c1: 12,
        r1: 10,
        c2: 16,
        r2: 17,
        doorCol: 11,
        doorRows: [13, 14],
        attackTile: { c: 10, r: 13.5 },
        bedTile: { c: 15, r: 11.0 },
        slotTiles: [
          [13, 12.55],
          [15, 12.55],
          [13, 13.95],
          [15, 13.95],
          [13, 15.35],
          [15, 15.35],
          [13, 16.75],
          [15, 16.75],
        ],
      },
      {
        id: 4,
        side: 'left',
        floor: 'terra',
        c1: 1,
        r1: 23,
        c2: 5,
        r2: 30,
        doorCol: 6,
        doorRows: [26, 27],
        attackTile: { c: 7, r: 26.5 },
        bedTile: { c: 2, r: 28.9 },
        slotTiles: [
          [2, 23.25],
          [4, 23.25],
          [2, 24.65],
          [4, 24.65],
          [2, 26.05],
          [4, 26.05],
          [2, 27.45],
          [4, 27.45],
        ],
      },
      {
        id: 5,
        side: 'right',
        floor: 'rug',
        c1: 12,
        r1: 23,
        c2: 16,
        r2: 30,
        doorCol: 11,
        doorRows: [26, 27],
        attackTile: { c: 10, r: 26.5 },
        bedTile: { c: 15, r: 28.9 },
        slotTiles: [
          [13, 23.25],
          [15, 23.25],
          [13, 24.65],
          [15, 24.65],
          [13, 26.05],
          [15, 26.05],
          [13, 27.45],
          [15, 27.45],
        ],
      },
    ];

    return defs.map((d) => ({
      ...d,
      x: d.c1 * T,
      y: d.r1 * T,
      w: (d.c2 - d.c1 + 1) * T,
      h: (d.r2 - d.r1 + 1) * T,
      bed: { x: (d.bedTile.c + 0.5) * T, y: (d.bedTile.r + 0.5) * T },
      door: {
        x: (d.doorCol + 0.5) * T,
        y: (d.doorRows[0] + 1) * T,
        outX: (d.attackTile.c + 0.5) * T,
        outY: (d.attackTile.r + 0.5) * T,
      },
      ownerId: null,
      bedLv: 0,
      doorLv: 0,
      doorHp: Config.DOORS[0].hp,
      doorMaxHp: Config.DOORS[0].hp,
      doorBroken: false,
      doorFlash: 0,
      doorRecoil: 0,
      doorOpenAmt: 0,
      repairCd: 0,
      repairActiveT: 0,
      repairHealRemaining: 0,
      repairSparkT: 0,
      blackMarketRepaired: false,
      blackMarketPos: getRoomBlackMarketPos(d.id),
      powerCutT: 0,
      doorStressPulse: 0,
      doorZoneAlert: 0,
      doorSuppressedT: 0,
      doorBraceWarnT: 0,
      doorBraceArmed: false,
      doorBraceFlash: 0,
      tempClosedT: 0,
      unclaimedHideout: false,
      isRuined: false,
      sosActiveT: 0,
      sosLastAttackedT: 0,
      sosPlayerShotMonsterT: 0,
      sosRescueCdT: 0,
      slots: d.slotTiles.map(([c, r], idx) => ({
        x: (c + 0.5) * T,
        y: (r + 0.5) * T,
        building: null,
        locked: idx >= 6,
        unlockCost: idx >= 6 ? Config.SLOT_UNLOCK_EMERALD_COST : 0,
        unlockFlash: 0,
      })),
    }));
  }

  startMatch(_playerRole: Role, roster: RosterEntry[]): void {
    // Survivor-only lock: human player is ALWAYS Survivor, Monster is 100% AI-controlled
    this.playerRole = 'survivor';
    this.resetWorld();
    this.mode = 'PLAYING';

    const profile = accountStorageService.getProfile();
    this.matchAccountLevel = Math.max(1, Math.min(30, Math.round(profile.level || 1)));
    this.nav.setAccountLevel(this.matchAccountLevel);
    this.monsterScaling = computeAccountLevelMonsterScaling(this.matchAccountLevel);
    this.zombieScaling = computeAccountLevelZombieScaling(this.matchAccountLevel);
    this.activeSurvivorPerk = profile.equippedSurvivorPerk;
    this.activeMonsterRelic = null;
    this.activeEquippedWeapon = profile.equippedGear.weapon;
    this.activeEquippedWearable = profile.equippedGear.wearable;
    this.stats.bountyActive = profile.winStreak >= 3;

    const guaranteeRarePlus = profile.pendingBloodOffering === 'cursed_reroll_plus';
    if (guaranteeRarePlus) {
      accountStorageService.consumeBloodOffering();
    }
    const [c1, c2] = drawTwoUniqueContracts({
      unlockedIds: profile.unlockedContractIds,
      guaranteeRarePlus,
    });
    this.contractOffer = {
      options: [c1.id, c2.id],
      timer: 6.0,
      activeId: null,
      resolved: false,
    };

    const spawns = [
      { x: 320, y: 500 },
      { x: 400, y: 500 },
      { x: 320, y: 780 },
      { x: 400, y: 780 },
    ];
    const colors = ['#2dd4bf', '#38bdf8', '#a78bfa', '#fbbf24'];
    const hasPlayerSurvivor = roster.some((entry) => entry.role === 'survivor' && entry.isPlayer);
    let si = 0;

    for (const p of roster) {
      if (p.role === 'survivor') {
        const sp = spawns[si % 4];
        const isHumanSurvivor = p.isPlayer || (!hasPlayerSurvivor && si === 0);
        const hasSpeedBoots = isHumanSurvivor && this.activeEquippedWearable === 'speed_boots';
        const hasArmoredVest = isHumanSurvivor && this.activeEquippedWearable === 'armored_vest';
        const hasEquippedWeapon =
          isHumanSurvivor &&
          (this.activeEquippedWeapon === 'shotgun' || this.activeEquippedWeapon === 'rifle');
        const startSpeed = hasSpeedBoots
          ? SURVIVOR_BASE_SPEED * GEAR_SPEED_BOOTS_MULT
          : SURVIVOR_BASE_SPEED;
        const startMaxHp = hasArmoredVest ? Math.round(100 * GEAR_ARMORED_VEST_HP_MULT) : 100;
        const startGunLv = hasEquippedWeapon ? 1 : 0;

        this.survivors.push({
          id: p.id,
          name: p.name,
          isPlayer: isHumanSurvivor,
          color: colors[si % 4],
          x: sp.x,
          y: sp.y,
          radius: 13,
          vx: 0,
          vy: 0,
          speed: startSpeed,
          hp: startMaxHp,
          maxHp: startMaxHp,
          alive: true,
          cash: Config.START_CASH,
          emeralds: 0,
          bloodBaitUses: 0,
          bloodBaitCd: 0,
          incAcc: 0,
          roomId: null,
          isSleeping: false,
          isHunting: false,
          state: 'IDLE',
          gunLv: startGunLv,
          shootCd: 0,
          fireT: 0,
          hitT: 0,
          facing: 1,
          facingSmooth: 1,
          aimAngle: si % 2 === 0 ? Math.PI : 0,
          walkPhase: 0,
          speedNorm: 0,
          dustT: 0,
          incomePopAcc: 0,
          incomePopT: 0,
          path: [],
          claimRoomId: null,
          stepAudioT: 0,
          lastCheckX: sp.x,
          lastCheckY: sp.y,
          stuckTimer: 0,
          carriedLoot: 0,
          enteredWoodsThisPhase: false,
          closeCallClaimed: false,
          powerCutUses: 0,
          powerCutCd: 0,
          mimicCrateCd: 0,
          stunT: 0,
          sirenT: 0,
          trapStalkerTrailT: 0,
          trapStalkerTickT: 0,
          botMood: 'CALM',
          panicAlertT: 0,
          glanceT: 0,
          glanceAngle: 0,
          moveVelX: 0,
          moveVelY: 0,
          dodgeT: 0,
          dodgeCd: 0,
          dodgeMaxCd: SURVIVOR_DODGE_CD,
          dodgeIframeT: 0,
          dodgeDirX: 0,
          dodgeDirY: 0,
          perfectBuffT: 0,
          perfectFlashT: 0,
          dodgeAfterimages: [],
        });
        si++;
      } else {
        const lv = Config.MONSTERS[0];
        const startMonsterHp = this.getScaledMonsterLevelHp(0);
        const startMonsterDmg = Math.max(12, Math.round(lv.dmg * this.monsterScaling.dmgMult));
        this.monster = {
          id: p.id,
          name: p.name,
          isPlayer: false,
          x: Config.CENTER_X,
          y: Config.CENTER_Y,
          radius: 15,
          vx: 0,
          vy: 0,
          lv: 0,
          xp: 0,
          hp: startMonsterHp,
          maxHp: startMonsterHp,
          dmg: startMonsterDmg,
          speed: lv.spd,
          state: 'IDLE',
          atkCd: 0,
          atkAnimT: 0,
          roarT: 0,
          hitT: 0,
          facing: 1,
          facingSmooth: 1,
          lungeX: 0,
          lungeY: 0,
          walkPhase: 0,
          stepAudioT: 0,
          trailT: 0,
          slowT: 0,
          slowPct: 0,
          burnT: 0,
          burnDps: 0,
          burnFromPlayer: false,
          burnFxT: 0,
          stunT: 0,
          voltFxT: 0,
          hunterChaseActive: false,
          skills: {
            roar: { cd: 0, act: 0 },
            frenzy: { cd: 0, act: 0 },
            dash: { cd: 0, act: 0 },
          },
          afterimages: [],
          lastCheckX: Config.CENTER_X,
          lastCheckY: Config.CENTER_Y,
          stuckTimer: 0,
          evolutionStage: 0,
          scale: 1,
          blackoutT: 0,
          blackoutCd: 0,
          evolutions: [],
          siegeHitCount: 0,
          phantomStepT: 0,
          phantomStepCd: 0,
          atkPhase: 'idle',
          atkPhaseT: 0,
          atkWindupDur: MONSTER_WINDUP_DUR,
          atkHeading: 0,
          atkTargetType: null,
          atkTargetId: null,
          atkManual: false,
          moveVelX: 0,
          moveVelY: 0,
          siegeArmorT: 0,
          outOfCombatT: 0,
          dodgeT: 0,
          dodgeCd: 0,
          dodgeMaxCd: MONSTER_DODGE_CD,
          dodgeIframeT: 0,
          dodgeDirX: 0,
          dodgeDirY: 0,
          perfectBuffT: 0,
          perfectFlashT: 0,
          awarenessState: 'PATROL',
          visionAngle: Math.PI * 0.5,
          visionRange: 230,
          visionHalfAngle: 0.58,
          alertFlashT: 0,
          woundedEscapeActive: false,
          hellHealCooldownT: 0,
          hellHealingActive: false,
          playerTargetCooldownT: 0,
          killCount: 0,
          hpSpoilsCrossedMask: 0,
        };
      }
    }
    this.spawnWoodsWave();
    this.spawnUnclaimedRoomProps();
    this.hellZone.reset(this.monster?.dmg);
    this.monsterSkillEngine.resetForMatch();
    const aiBloodline = selectAiMonsterBloodline(Math.random, this.matchAccountLevel);
    this.monsterRaceEngine.resetForMatch(aiBloodline);
    this.audio.setPaused(false);
    this.audio.setPhaseAtmosphere(this.phase, true);
  }

  pause(): void {
    this.manualFireHeld = false;
    if (this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
      this.audio.setPaused(true);
    }
  }

  resume(): void {
    if (this.mode === 'PAUSED') {
      this.mode = 'PLAYING';
      this.audio.setPaused(false);
    }
  }

  /**
   * Computes normalized Monster proximity [0..1] to the human player (or their claimed room).
   * Used for dynamic NIGHT heartbeat tempo/volume, crimson danger vignette, and monster footstep volume.
   */
  getMonsterThreatProximity(): number {
    const m = this.monster;
    if (!m || m.hp <= 0) return 0;
    if (this.playerRole === 'monster') return 0;

    const pSurv = this.getPlayerSurvivor();
    if (!pSurv || !pSurv.alive) return 0;

    let minDist = Math.hypot(m.x - pSurv.x, m.y - pSurv.y);
    if (pSurv.roomId !== null) {
      const rm = this.rooms[pSurv.roomId];
      if (rm) {
        const doorDist = Math.hypot(m.x - rm.door.x, m.y - rm.door.y);
        if (doorDist < minDist) minDist = doorDist;
      }
    }

    const maxRange = 460;
    const closeRange = 55;
    if (minDist >= maxRange) return 0;
    if (minDist <= closeRange) return 1;
    return 1 - (minDist - closeRange) / (maxRange - closeRange);
  }

  getPlayer(): Survivor | Monster | null {
    if (this.playerRole === 'monster') return this.monster;
    return this.survivors.find((s) => s.isPlayer) ?? null;
  }

  getPlayerSurvivor(): Survivor | null {
    if (this.playerRole !== 'survivor') return null;
    return this.survivors.find((s) => s.isPlayer) ?? null;
  }

  private getPlayerContractModifiers(): ContractModifiers {
    const c = this.contractOffer.activeId ? getContractById(this.contractOffer.activeId) : null;
    return (
      c?.modifiers ?? {
        startCashBonus: 0,
        incomeMult: 1,
        moveSpeedMult: 1,
        doorHpMult: 1,
        damageMult: 1,
      }
    );
  }

  private claimRoomForSurvivor(s: Survivor, rm: Room): void {
    rm.ownerId = s.id;
    rm.unclaimedHideout = false;
    rm.tempClosedT = 0;
    rm.isRuined = false;
    rm.doorOpenAmt = 0;
    const baseCfgHp = Config.DOORS[rm.doorLv].hp;
    rm.doorMaxHp = s.isPlayer
      ? Math.max(1, Math.round(baseCfgHp * this.getPlayerContractModifiers().doorHpMult))
      : baseCfgHp;
    rm.doorHp = rm.doorMaxHp;
    s.roomId = rm.id;

    // Relocate any unbroken abandoned crate / faulty generator to a remaining empty room
    for (let i = 0; i < this.unclaimedProps.length; i++) {
      const pr = this.unclaimedProps[i];
      if (!pr.broken && pr.roomId === rm.id) {
        const spare = this.rooms.find((cand) => cand.ownerId === null && !cand.isRuined);
        if (spare) {
          spare.unclaimedHideout = true;
          spare.doorMaxHp = 115;
          spare.doorHp = Math.min(spare.doorHp || 115, 115);
          this.moveUnclaimedPropToRoom(pr, spare);
        } else {
          pr.broken = true;
        }
      }
    }
  }

  getIncomeRate(s: Survivor): number {
    if (s.roomId === null) return 0;
    const r = this.rooms[s.roomId];
    let tot = s.isSleeping ? Config.BEDS[r.bedLv].inc : 0;
    if (r.powerCutT <= 0) {
      for (let i = 0; i < r.slots.length; i++) {
        const sl = r.slots[i];
        if (sl.building && sl.building.kind === 'printer') {
          const boost = 1 + getSlotOverclockBonus(r, i);
          tot += Config.PRINTERS[sl.building.lv].inc * boost;
        }
      }
    }
    if (s.isPlayer) {
      tot *= this.getPlayerContractModifiers().incomeMult;
    }
    if (this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0) {
      tot *= 2;
    }
    tot *= this.monsterRaceEngine.getRoomIncomeMultiplier(s.roomId);
    return Math.round(tot * 10) / 10;
  }

  private getBlackMarketHooks() {
    return {
      audio: this.audio,
      addPlayerCashStat: (amount: number) => {
        this.stats.cash += amount;
      },
      spawnParticles: (x: number, y: number, col: string, n: number, spd: number) =>
        this.spawnParticles(x, y, col, n, spd),
      spawnFloat: (x: number, y: number, txt: string, col: string) =>
        this.spawnFloat(x, y, txt, col),
      addShockwave: (sw: Shockwave) => {
        this.shockwaves.push(sw);
      },
      addShake: (amount: number) => {
        this.shake = Math.max(this.shake, amount);
      },
      onEventFeed: this.onEventFeed,
      rooms: this.rooms,
      survivors: this.survivors,
      bloodBaitOrbs: this.bloodBaitOrbs,
      bloodBait: this.bloodBait,
      sabotageUnlocked: this.dayCount >= 2,
      mimicCrates: this.mimicCrates,
      nextMimicCrateId: () => this.nextMimicCrateId++,
    };
  }

  /**
   * Launches a Blood Bait Orb from the specified survivor's repaired Black Market (defaults to the human player)
   * toward an alive rival's room. Returns true if launched, false if unavailable/on cooldown/insufficient cash.
   */
  launchBloodBait(targetRoomId: number, actorId?: string): boolean {
    if (this.mode !== 'PLAYING' || !this.isBlackMarketUnlocked()) return false;
    const survivor = actorId
      ? this.survivors.find((s) => s.id === actorId && s.alive) ?? null
      : this.getPlayerSurvivor();
    if (!survivor || !survivor.alive || survivor.roomId === null) return false;
    const room = this.rooms[survivor.roomId] ?? null;
    const launched = launchBloodBaitOrb(
      survivor,
      room,
      targetRoomId,
      this.getBlackMarketHooks(),
    );
    if (launched && survivor.isPlayer) {
      this.stats.bloodBaitsUsed += 1;
    }
    return launched;
  }

  /**
   * Standardized Decoupled Command Bus (Bot & WebSocket-ready).
   */
  dispatch(actorId: string, cmd: GameCommand): void {
    if (cmd.type === 'setManualFireHeld') {
      this.manualFireHeld = cmd.held && this.mode === 'PLAYING' && !this.playerAutoFire;
      return;
    }
    if (cmd.type === 'setFireMode') {
      this.playerAutoFire = cmd.autoFire;
      if (cmd.autoFire) {
        this.manualFireHeld = false;
      }
      return;
    }
    if (this.mode !== 'PLAYING') return;
    if (this.monster && this.monster.id === actorId) {
      this.monsterCmd(cmd);
      return;
    }
    const s = this.survivors.find((x) => x.id === actorId);
    if (!s || !s.alive) return;
    this.survivorCmd(s, cmd);
  }

  handleSurvivorTap(wx: number, wy: number): { claimedRoom: boolean; drawerTarget: DrawerTarget | null } {
    const s = this.getPlayerSurvivor();
    if (!s || !s.alive) return { claimedRoom: false, drawerTarget: null };

    // Allow players outside their own room (or already owning a room) to shut/open an unclaimed room's weak door or shoot its prop
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const urm = this.rooms[ri];
      if (urm.ownerId !== null || urm.doorBroken) continue;
      if (
        this.isPointInDoorInteractBox(urm, wx, wy) &&
        this.distanceToDoorBox(urm, s.x, s.y) <= 95
      ) {
        if (this.toggleUnclaimedRoomDoor(urm, s)) {
          return { claimedRoom: false, drawerTarget: null };
        }
      }
    }
    for (let pi = 0; pi < this.unclaimedProps.length; pi++) {
      const pr = this.unclaimedProps[pi];
      if (pr.broken || pr.hp <= 0) continue;
      if (Math.hypot(wx - pr.x, wy - pr.y) <= 34 && Math.hypot(s.x - pr.x, s.y - pr.y) <= 210) {
        if (this.firePlayerManualShot(s)) {
          return { claimedRoom: false, drawerTarget: null };
        }
      }
    }

    if (s.roomId === null) {
      for (const r of this.rooms) {
        const insideRoom = wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h;
        const onRoomDoor = this.isPointInDoorInteractBox(r, wx, wy);
        if (r.ownerId === null && (insideRoom || onRoomDoor)) {
          this.dispatch(s.id, { type: 'walkToRoom', roomId: r.id });
          this.audio.play('click');
          return { claimedRoom: true, drawerTarget: null };
        }
      }
      return { claimedRoom: false, drawerTarget: null };
    }

    const r = this.rooms[s.roomId];
    // Prioritize forgiving 2-tile vertical door AABB (+15px margin) across all phases & all 4 rooms
    if (this.isPointInDoorInteractBox(r, wx, wy)) {
      return { claimedRoom: false, drawerTarget: { type: 'door' } };
    }
    if (Math.hypot(wx - r.bed.x, wy - r.bed.y) <= 38) {
      return { claimedRoom: false, drawerTarget: { type: 'bed' } };
    }
    if (Math.hypot(wx - r.blackMarketPos.x, wy - r.blackMarketPos.y) <= 32) {
      if (!this.isBlackMarketUnlocked()) {
        this.audio.play('click');
        this.spawnFloat(
          r.blackMarketPos.x,
          r.blackMarketPos.y - 24,
          '🔒 Unlocks at Account Lv.6',
          '#fbbf24',
        );
        this.onEventFeed?.('Black Market unlocks at Account Lv.6', 'warn');
        return { claimedRoom: false, drawerTarget: null };
      }
      return { claimedRoom: false, drawerTarget: { type: 'blackMarket' } };
    }
    let bestSlotIdx = -1;
    let bestSlotDist = 30;
    for (let i = 0; i < r.slots.length; i++) {
      const dist = Math.hypot(wx - r.slots[i].x, wy - r.slots[i].y);
      if (dist <= bestSlotDist) {
        bestSlotDist = dist;
        bestSlotIdx = i;
      }
    }
    if (bestSlotIdx !== -1) {
      return { claimedRoom: false, drawerTarget: { type: 'slot', idx: bestSlotIdx } };
    }
    return { claimedRoom: false, drawerTarget: null };
  }

  getDrawerViewModel(target: DrawerTarget | null): DrawerViewModel | null {
    if (!target || this.playerRole !== 'survivor') return null;
    const s = this.getPlayerSurvivor();
    if (!s || !s.alive || s.roomId === null) return null;
    const r = this.rooms[s.roomId];
    const items: DrawerActionItem[] = [];

    if (target.type === 'bed') {
      const nb = Config.BEDS[r.bedLv + 1];
      if (nb) {
        items.push({
          id: 'upgrade-bed',
          title: 'Upgrade Bed',
          subtitle: `+$${nb.inc}/s sleeping`,
          costLabel: `$${nb.cost}`,
          enabled: s.cash >= nb.cost,
          command: { type: 'buyOrUpgrade', target: 'bed' },
        });
      } else {
        items.push({
          id: 'bed-max',
          title: 'MAX LEVEL',
          subtitle: 'Top income',
          costLabel: 'MAX',
          enabled: false,
          command: null,
        });
      }
      return { title: `Bed (Lv.${r.bedLv + 1})`, items };
    }

    if (target.type === 'door') {
      const nd = Config.DOORS[r.doorLv + 1];
      if (nd && !r.doorBroken) {
        const scaledDoorHp = Math.max(
          1,
          Math.round(nd.hp * this.getPlayerContractModifiers().doorHpMult),
        );
        const emeraldCost = nd.emeraldCost ?? 0;
        const hasCash = s.cash >= nd.cost;
        const hasEmeralds = s.emeralds >= emeraldCost;
        items.push({
          id: 'upgrade-door',
          title: emeraldCost > 0 && !hasEmeralds ? 'Need Emeralds' : 'Upgrade Door',
          subtitle:
            emeraldCost > 0 && !hasEmeralds
              ? `HP: ${scaledDoorHp} • Requires ${emeraldCost} 💎 (You have ${s.emeralds})`
              : `HP: ${scaledDoorHp}`,
          costLabel: emeraldCost > 0 ? `$${nd.cost} + ${emeraldCost}💎` : `$${nd.cost}`,
          enabled: hasCash && hasEmeralds,
          allowInsufficientTap: emeraldCost > 0 && !hasEmeralds,
          command: { type: 'buyOrUpgrade', target: 'door' },
          tone: emeraldCost > 0 ? 'emerald' : 'default',
        });
      }
      if (!r.doorBroken && r.doorHp < r.doorMaxHp) {
        const rc = Math.max(10, Math.ceil((r.doorMaxHp - r.doorHp) * 0.08));
        items.push({
          id: 'repair-door',
          title: 'Repair Door',
          subtitle: 'Restore 100% HP',
          costLabel: `$${rc}`,
          enabled: s.cash >= rc,
          command: { type: 'buyOrUpgrade', target: 'repair' },
        });
      }
      if (items.length === 0) {
        items.push({
          id: 'door-status',
          title: r.doorBroken ? 'BREACHED' : 'MAX LEVEL',
          subtitle: r.doorBroken ? 'Door destroyed' : 'Maximum armor',
          costLabel: r.doorBroken ? 'BROKEN' : 'MAX',
          enabled: false,
          command: null,
        });
      }
      return {
        title: `${Config.DOORS[r.doorLv].name} (${Math.ceil(r.doorHp)}/${r.doorMaxHp})`,
        badge: nd && (nd.emeraldCost ?? 0) > 0 ? `💎 ${s.emeralds} EMERALDS` : undefined,
        items,
      };
    }

    if (target.type === 'blackMarket') {
      if (!this.isBlackMarketUnlocked()) {
        return {
          title: 'Black Market (Locked)',
          badge: '🔒 LV.6',
          items: [
            {
              id: 'bm-locked',
              title: 'Unlocks at Account Lv.6',
              subtitle: 'Reach Account Lv.6 to repair and trade on the Black Market',
              costLabel: '🔒 LV.6',
              enabled: false,
              command: null,
            },
          ],
        };
      }
      return getBlackMarketDrawerViewModel(
        r,
        s,
        this.rooms,
        this.survivors,
        this.bloodBait,
        (kind, lv) => getBuildingTable(kind)[lv]?.name ?? kind,
        { sabotageUnlocked: this.dayCount >= 2, mimicCrates: this.mimicCrates },
      );
    }

    const sl = r.slots[target.idx];
    if (!sl) return null;
    if (sl.locked) {
      const emeraldCost = sl.unlockCost ?? Config.SLOT_UNLOCK_EMERALD_COST;
      const canAfford = s.emeralds >= emeraldCost;
      return {
        title: 'Locked Build Slot',
        badge: `💎 ${s.emeralds} EMERALDS`,
        items: [
          {
            id: 'unlock-slot',
            title: canAfford ? 'Unlock Build Slot' : 'Need Emeralds to Unlock',
            subtitle: canAfford
              ? 'Permanently unlock for structures & synergies'
              : `Requires ${emeraldCost} Emerald (You have ${s.emeralds})`,
            costLabel: `${emeraldCost} 💎`,
            enabled: canAfford,
            allowInsufficientTap: true,
            command: { type: 'unlockSlot', slotIdx: target.idx },
            icon: 'emerald',
            tone: 'emerald',
          },
        ],
      };
    }
    if (!sl.building) {
      const adjBoost = getSlotOverclockBonus(r, target.idx, true);
      items.push(
        {
          id: 'build-printer',
          title: 'Money Printer',
          subtitle: `+$${Config.PRINTERS[0].inc}/s passive cash`,
          costLabel: `$${Config.PRINTERS[0].cost}`,
          enabled: s.cash >= Config.PRINTERS[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'printer' },
          icon: 'printer',
          previewKind: 'printer',
        },
        {
          id: 'build-turret',
          title: 'Auto Turret',
          subtitle: `${Config.TURRETS[0].dps} DPS auto-fire`,
          costLabel: `$${Config.TURRETS[0].cost}`,
          enabled: s.cash >= Config.TURRETS[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'turret' },
          icon: 'turret',
          previewKind: 'turret',
        },
        {
          id: 'build-frost',
          title: 'Frost Coil',
          subtitle: `Slows Monster ${Math.round(Config.FROST_COILS[0].slow * 100)}%`,
          costLabel: `$${Config.FROST_COILS[0].cost}`,
          enabled: s.cash >= Config.FROST_COILS[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'frost' },
          icon: 'frost',
          previewKind: 'frost',
        },
        {
          id: 'build-drone',
          title: 'Repair Drone',
          subtitle: 'Auto-heals Door',
          costLabel: `$${Config.REPAIR_DRONES[0].cost}`,
          enabled: s.cash >= Config.REPAIR_DRONES[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'drone' },
          icon: 'drone',
          previewKind: 'drone',
        },
        {
          id: 'build-overclock',
          title: 'Overclock Node',
          subtitle: `+${Math.round(Config.OVERCLOCK_NODES[0].boost * 100)}% adjacent boost`,
          costLabel: `$${Config.OVERCLOCK_NODES[0].cost}`,
          enabled: s.cash >= Config.OVERCLOCK_NODES[0].cost,
          command: {
            type: 'buyOrUpgrade',
            target: 'buildSlot',
            slotIdx: target.idx,
            kind: 'overclock',
          },
          icon: 'overclock',
          previewKind: 'overclock',
        },
      );
      return {
        title: 'Build Structure',
        badge: adjBoost > 0 ? `⚡ +${Math.round(adjBoost * 100)}% BOOST` : undefined,
        layout: 'build5',
        items,
      };
    }

    const b = sl.building;
    const table = getBuildingTable(b.kind);
    const currentCfg = table[b.lv];
    const nextCfg = table[b.lv + 1];
    const boostPct = Math.round(getSlotOverclockBonus(r, target.idx) * 100);

    if (nextCfg) {
      let sub = '';
      if (b.kind === 'printer' && 'inc' in nextCfg) sub = `+$${nextCfg.inc}/s cash`;
      else if (b.kind === 'turret' && 'dps' in nextCfg) sub = `${nextCfg.dps} DPS • faster fire`;
      else if (b.kind === 'frost' && 'slow' in nextCfg)
        sub = `Slows ${Math.round(nextCfg.slow * 100)}% (${nextCfg.dur}s)`;
      else if (b.kind === 'drone' && 'hps' in nextCfg) sub = `Heals ${nextCfg.hps} HP/s`;
      else if (b.kind === 'overclock' && 'boost' in nextCfg)
        sub = `+${Math.round(nextCfg.boost * 100)}% adjacent boost`;

      const emeraldCost = nextCfg.emeraldCost ?? 0;
      const hasCash = s.cash >= nextCfg.cost;
      const hasEmeralds = s.emeralds >= emeraldCost;
      items.push({
        id: 'upgrade-slot',
        title: emeraldCost > 0 && !hasEmeralds ? 'Need Emeralds' : `Upgrade Lv.${b.lv + 2}`,
        subtitle:
          emeraldCost > 0 && !hasEmeralds
            ? `${sub} • Requires ${emeraldCost} 💎 (You have ${s.emeralds})`
            : sub,
        costLabel: emeraldCost > 0 ? `$${nextCfg.cost} + ${emeraldCost}💎` : `$${nextCfg.cost}`,
        enabled: hasCash && hasEmeralds,
        allowInsufficientTap: emeraldCost > 0 && !hasEmeralds,
        command: { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: target.idx },
        icon: emeraldCost > 0 ? 'emerald' : 'upgrade',
        tone: emeraldCost > 0 ? 'emerald' : 'default',
      });
    } else {
      items.push({
        id: 'slot-max',
        title: 'MAX LEVEL',
        subtitle: 'Fully upgraded',
        costLabel: 'MAX',
        enabled: false,
        command: null,
      });
    }

    const refund = getSellRefund(b.kind, b.lv);
    items.push({
      id: 'sell-slot',
      title: 'Sell (70%)',
      subtitle: 'Clear slot & refund',
      costLabel: `+$${refund}`,
      enabled: true,
      command: { type: 'sellSlot', slotIdx: target.idx },
      icon: 'sell',
      tone: 'sell',
    });

    const needsEmerald = Boolean(nextCfg && (nextCfg.emeraldCost ?? 0) > 0);
    return {
      title: `${currentCfg.name} (Lv.${b.lv + 1})`,
      badge:
        boostPct > 0
          ? needsEmerald
            ? `⚡ +${boostPct}% • 💎 ${s.emeralds}`
            : `⚡ +${boostPct}% BOOST`
          : needsEmerald
            ? `💎 ${s.emeralds} EMERALDS`
            : undefined,
      layout: 'actions',
      items,
    };
  }

  getHudSnapshot(activeDrawerTarget: DrawerTarget | null): HudSnapshot {
    const mn = this.monster;
    const pSurv = this.getPlayerSurvivor();
    const room = pSurv && pSurv.roomId !== null ? this.rooms[pSurv.roomId] : null;
    const nextDoor = room ? Config.DOORS[room.doorLv + 1] : Config.DOORS[1];
    const nextBed = room ? Config.BEDS[room.bedLv + 1] : Config.BEDS[1];
    const nextGun = pSurv ? Config.GUNS[pSurv.gunLv + 1] : undefined;

    const inWoods = Boolean(pSurv && isPointInForest(pSurv.x, pSurv.y));
    const extractionPanic = Boolean(
      pSurv &&
        pSurv.alive &&
        (this.phase === 'PREP' || this.phase === 'DAY') &&
        this.phaseTimer <= Config.EXTRACTION_PANIC_SEC &&
        !this.inOwnRoom(pSurv) &&
        (inWoods || pSurv.roomId !== null),
    );
    const zombieInRange = Boolean(
      pSurv &&
        pSurv.alive &&
        pSurv.gunLv > 0 &&
        !this.inOwnRoom(pSurv) &&
        this.findNearestZombie(pSurv.x, pSurv.y, 235) !== null,
    );

    let aliveSurvivors = 0;
    let activeSirens: SirenBeaconHud[] = EMPTY_SIRENS;
    for (let i = 0; i < this.survivors.length; i++) {
      const sv = this.survivors[i];
      if (!sv.alive) continue;
      aliveSurvivors++;
      if (sv.sirenT > 0) {
        if (activeSirens === EMPTY_SIRENS) activeSirens = [];
        activeSirens.push({
          survivorId: sv.id,
          x: sv.x,
          y: sv.y,
          timer: Number(sv.sirenT.toFixed(1)),
        });
      }
    }

    const sabotageUnlocked = this.dayCount >= 2;
    let activePowerCuts: Array<{ roomId: number; timer: number }> = EMPTY_POWER_CUTS;
    for (let i = 0; i < this.rooms.length; i++) {
      const rm = this.rooms[i];
      if (rm.powerCutT > 0) {
        if (activePowerCuts === EMPTY_POWER_CUTS) activePowerCuts = [];
        activePowerCuts.push({ roomId: rm.id, timer: Math.ceil(rm.powerCutT) });
      }
    }

    let playerMimicActive = false;
    if (pSurv) {
      for (let i = 0; i < this.mimicCrates.length; i++) {
        if (this.mimicCrates[i].ownerId === pSurv.id) {
          playerMimicActive = true;
          break;
        }
      }
    }

    let survivorIncomingThreat = false;
    if (pSurv && pSurv.alive) {
      if (
        mn &&
        mn.hp > 0 &&
        mn.atkPhase === 'windup' &&
        mn.atkTargetType === 'survivor' &&
        Math.hypot(mn.x - pSurv.x, mn.y - pSurv.y) <= 95
      ) {
        survivorIncomingThreat = true;
      } else {
        for (let zi = 0; zi < this.zombies.length; zi++) {
          const z = this.zombies[zi];
          if (z.alive && z.atkPhase === 'windup' && Math.hypot(z.x - pSurv.x, z.y - pSurv.y) <= 72) {
            survivorIncomingThreat = true;
            break;
          }
        }
      }
    }

    let monsterIncomingThreat = false;
    if (this.playerRole === 'monster' && mn && mn.hp > 0) {
      if (this.hellZone.hasActiveTelegraphThreatening(mn.x, mn.y)) {
        monsterIncomingThreat = true;
      } else {
        for (let ri = 0; ri < this.rooms.length && !monsterIncomingThreat; ri++) {
          const rm = this.rooms[ri];
          for (let si = 0; si < rm.slots.length; si++) {
            const b = rm.slots[si].building;
            if (
              b &&
              b.kind === 'turret' &&
              (b.lockT ?? 0) >= 0.16 &&
              Math.hypot((b.lockTx ?? -9999) - mn.x, (b.lockTy ?? -9999) - (mn.y - 12)) <= 44
            ) {
              monsterIncomingThreat = true;
              break;
            }
          }
        }
        if (!monsterIncomingThreat) {
          for (let pi = 0; pi < this.projectiles.length; pi++) {
            const p = this.projectiles[pi];
            if (
              !this.crateTargetedProjectiles.has(p) &&
              !this.pvpTargetedProjectiles.has(p) &&
              p.targetZombieId === undefined &&
              Math.hypot(p.x - mn.x, p.y - (mn.y - 10)) <= 76
            ) {
              monsterIncomingThreat = true;
              break;
            }
          }
        }
      }
    }

    return {
      mode: this.mode,
      phase: this.phase,
      phaseTimer: Math.max(0, Math.ceil(this.phaseTimer)),
      matchTimer: Math.max(0, Math.ceil(this.matchTimer)),
      dayCount: this.dayCount,
      nightCount: this.nightCount,
      playerRole: this.playerRole,
      monsterLv: mn ? mn.lv + 1 : 1,
      monsterHp: mn ? Math.ceil(mn.hp) : 0,
      monsterMaxHp: mn ? mn.maxHp : this.getScaledMonsterLevelHp(0),
      aliveSurvivors,
      totalSurvivors: this.survivors.length,
      survivor: pSurv
        ? {
            cash: Math.floor(pSurv.cash),
            emeralds: pSurv.emeralds,
            incomeRate: this.getIncomeRate(pSurv),
            roomId: pSurv.roomId,
            inOwnRoom: this.inOwnRoom(pSurv),
            doorLv: room ? room.doorLv + 1 : 1,
            doorCost: nextDoor ? nextDoor.cost : null,
            doorHp: room ? Math.ceil(room.doorHp) : Config.DOORS[0].hp,
            doorMaxHp: room ? room.doorMaxHp : Config.DOORS[0].hp,
            doorBroken: room ? room.doorBroken : false,
            repairCd: room ? Math.ceil(room.repairCd) : 0,
            repairActive: Boolean(room && room.repairActiveT > 0),
            bedLv: room ? room.bedLv + 1 : 1,
            bedCost: nextBed ? nextBed.cost : null,
            gunLv: pSurv.gunLv,
            gunCost: nextGun ? nextGun.cost : null,
            shotgunCd: Math.max(0, Number(pSurv.shootCd.toFixed(1))),
            monsterNearDoor: Boolean(
              room &&
                mn &&
                mn.hp > 0 &&
                this.phase === 'NIGHT' &&
                this.distanceToDoorBox(room, mn.x, mn.y) <= Config.SHOTGUN_DOOR_MANUAL_RANGE,
            ),
            isHunting: pSurv.isHunting,
            alive: pSurv.alive,
            inWoods,
            carriedLoot: pSurv.carriedLoot,
            zombieInRange,
            extractionPanic,
            extractionSeconds: Math.max(1, Math.ceil(this.phaseTimer)),
            dodgeCd: Math.max(0, Number((pSurv.dodgeCd ?? 0).toFixed(2))),
            dodgeMaxCd: pSurv.dodgeMaxCd ?? SURVIVOR_DODGE_CD,
            dodgeActive: (pSurv.dodgeT ?? 0) > 0,
            perfectBuffT: Math.max(0, Number((pSurv.perfectBuffT ?? 0).toFixed(2))),
            incomingThreat: survivorIncomingThreat,
            autoFire: this.playerAutoFire,
            isSleeping: pSurv.isSleeping,
            doorBraceWindow: Boolean(room && this.isDoorBraceWindowActive(room)),
          }
        : null,
      monster:
        this.playerRole === 'monster' && mn
          ? {
              lv: mn.lv + 1,
              xp: Math.floor(mn.xp),
              nextXp: this.getMonsterNextLevelXp(mn.lv),
              isMaxLv: mn.lv >= 7,
              evolutionStage: mn.evolutionStage,
              evolutions: mn.evolutions.length > 0 ? [...mn.evolutions] : EMPTY_EVO_IDS,
              blackoutT: Math.max(0, Number(mn.blackoutT.toFixed(2))),
              blackoutCd: Math.max(0, Number(mn.blackoutCd.toFixed(2))),
              phantomStepT: Math.max(0, Number(mn.phantomStepT.toFixed(2))),
              phantomStepCd: Math.max(0, Number(mn.phantomStepCd.toFixed(2))),
              siegeHitCount: mn.siegeHitCount,
              skills: {
                roar: { cd: Math.ceil(mn.skills.roar.cd), act: mn.skills.roar.act },
                frenzy: { cd: Math.ceil(mn.skills.frenzy.cd), act: mn.skills.frenzy.act },
                dash: { cd: Math.ceil(mn.skills.dash.cd), act: mn.skills.dash.act },
              },
              dodgeCd: Math.max(0, Number((mn.dodgeCd ?? 0).toFixed(2))),
              dodgeMaxCd: mn.dodgeMaxCd ?? MONSTER_DODGE_CD,
              dodgeActive: (mn.dodgeT ?? 0) > 0,
              perfectBuffT: Math.max(0, Number((mn.perfectBuffT ?? 0).toFixed(2))),
              incomingThreat: monsterIncomingThreat,
            }
          : null,
      drawer: this.getDrawerViewModel(activeDrawerTarget),
      mutationToast: null,
      contractOffer: {
        options: [...this.contractOffer.options],
        timer: this.contractOffer.timer,
        activeId: this.contractOffer.activeId,
        resolved: this.contractOffer.resolved,
      },
      supplyDrop: this.supplyDrop ? { ...this.supplyDrop } : null,
      ruinLoot: this.ruinLoot.length > 0 ? this.ruinLoot.map((p) => ({ ...p })) : EMPTY_RUIN_LOOT,
      blackoutT: mn ? Math.max(0, Number(mn.blackoutT.toFixed(2))) : 0,
      blackoutCd: mn ? Math.max(0, Number(mn.blackoutCd.toFixed(2))) : 0,
      sabotageUnlocked,
      sabotage: pSurv
        ? {
            unlocked: sabotageUnlocked,
            powerCutCost: getPowerCutCost(pSurv.powerCutUses),
            powerCutCd: Math.max(0, Math.ceil(pSurv.powerCutCd)),
            mimicCrateCd: Math.max(0, Math.ceil(pSurv.mimicCrateCd)),
            mimicCrateActive: playerMimicActive,
            activePowerCuts,
          }
        : null,
      survivorStunT: pSurv ? Math.max(0, Number(pSurv.stunT.toFixed(2))) : 0,
      survivorSirenT: pSurv ? Math.max(0, Number(pSurv.sirenT.toFixed(2))) : 0,
      mimicCrates:
        this.mimicCrates.length > 0 ? this.mimicCrates.map((c) => ({ ...c })) : EMPTY_MIMICS,
      activeSirens,
      crimsonFootprints:
        this.crimsonFootprints.length > 0
          ? this.crimsonFootprints.map((fp) => ({ ...fp }))
          : EMPTY_FOOTPRINTS,
      monsterEvoOffer: {
        tier: this.monsterEvoOffer.tier,
        options:
          this.monsterEvoOffer.options.length > 0
            ? [...this.monsterEvoOffer.options]
            : EMPTY_EVO_IDS,
        timer: this.monsterEvoOffer.timer,
        resolved: this.monsterEvoOffer.resolved,
      },
      monsterEvolutions:
        mn && mn.evolutions.length > 0 ? [...mn.evolutions] : EMPTY_EVO_IDS,
      defenderScreenShake: this.defenderShakeT > 0,
      nightEventTelegraph: this.nightEventTelegraph ? { ...this.nightEventTelegraph } : null,
      nightEvent: this.nightEvent ? { ...this.nightEvent } : null,
      greedPacks:
        this.greedPacks.length > 0 ? this.greedPacks.map((g) => ({ ...g })) : EMPTY_GREED_PACKS,
    };
  }

  private survivorCmd(s: Survivor, cmd: GameCommand): void {
    const r = s.roomId !== null ? this.rooms[s.roomId] : null;
    const isBlackMarketCmd =
      cmd.type === 'repairBlackMarket' ||
      cmd.type === 'blackMarketTrade' ||
      cmd.type === 'throwBloodBait' ||
      cmd.type === 'mutateStructure' ||
      cmd.type === 'sabotagePowerCut' ||
      cmd.type === 'sabotageMimicCrate';
    if (isBlackMarketCmd && !this.isBlackMarketUnlocked()) {
      if (s.isPlayer) {
        this.spawnFloat(s.x, s.y - 24, '🔒 Unlocks at Account Lv.6', '#fbbf24');
        this.onEventFeed?.('Black Market unlocks at Account Lv.6', 'warn');
      }
      return;
    }
    const orbsBefore = this.bloodBaitOrbs.length;
    if (executeBlackMarketCommand(cmd, s, r, this.getBlackMarketHooks())) {
      if (
        cmd.type === 'throwBloodBait' &&
        s.isPlayer &&
        this.bloodBaitOrbs.length > orbsBefore
      ) {
        this.stats.bloodBaitsUsed += 1;
      }
      return;
    }
    switch (cmd.type) {
      case 'moveVec': {
        if (s.stunT > 0) return;
        if (s.isPlayer && s.isSleeping) {
          s.vx = 0;
          s.vy = 0;
          s.moveVelX = 0;
          s.moveVelY = 0;
          s.path = [];
          return;
        }
        s.vx = cmd.dx;
        s.vy = cmd.dy;
        if (Math.hypot(cmd.dx, cmd.dy) > 0.1) {
          const wasSleeping = s.isSleeping;
          s.path = [];
          s.claimRoomId = null;
          s.isSleeping = false;
          if (Math.abs(cmd.dx) > 0.1) s.facing = cmd.dx > 0 ? 1 : -1;
          if (wasSleeping && s.isPlayer && !s.isHunting && s.roomId !== null) {
            this.spawnFloat(s.x, s.y - 30, 'LEFT BED', '#fbbf24');
            this.onEventFeed?.('LEFT BED — INCOME REDUCED', 'warn');
          }
        }
        break;
      }
      case 'wakeUp': {
        if (!s.alive || s.stunT > 0 || !s.isSleeping) return;
        s.isSleeping = false;
        s.vx = 0;
        s.vy = 0;
        s.moveVelX = 0;
        s.moveVelY = 0;
        s.path = [];
        s.claimRoomId = null;
        this.bedAwakeIds.add(s.id);
        if (r) {
          const standX = r.x + r.w * 0.5;
          const standY = r.y + r.h * 0.5;
          const dx = standX - s.x;
          const dy = standY - s.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1) {
            const stepOut = Math.min(28, dist);
            this.nav.moveWithCollision(s, (dx / dist) * stepOut, (dy / dist) * stepOut, this.rooms, false);
          }
        }
        if (s.isPlayer) {
          this.audio.play('click');
          this.spawnFloat(s.x, s.y - 30, 'LEFT BED', '#fbbf24');
          this.onEventFeed?.('LEFT BED — INCOME REDUCED', 'warn');
          this.forceHudSync = true;
        }
        break;
      }
      case 'walkToRoom': {
        if (s.stunT > 0) return;
        if (s.isPlayer && s.isSleeping) return;
        const tr = this.rooms[cmd.roomId];
        if (!tr) return;
        s.isSleeping = false;
        s.isHunting = false;
        s.claimRoomId = tr.id;
        s.path = this.nav.findPath(s.x, s.y, tr.bed.x, tr.bed.y, this.rooms, s, false);
        break;
      }
      case 'botMood': {
        s.botMood = cmd.mood;
        if (cmd.triggerAlert) {
          s.panicAlertT = 0.85;
          const m = this.monster;
          if (m && m.isPlayer && Math.hypot(m.x - s.x, m.y - s.y) < 340) {
            this.audio.play('panicGasp', 0.48);
          }
        }
        if (cmd.glanceAngle !== undefined && cmd.glanceDur !== undefined && cmd.glanceDur > 0) {
          s.glanceAngle = cmd.glanceAngle;
          s.glanceT = cmd.glanceDur;
        }
        break;
      }
      case 'buyOrUpgrade':
        if (!r && cmd.target !== 'gun') return;
        if (cmd.target === 'bed' && r) {
          const nb = Config.BEDS[r.bedLv + 1];
          if (nb && s.cash >= nb.cost) {
            s.cash -= nb.cost;
            r.bedLv++;
            if (s.isPlayer) this.audio.play('build');
            this.spawnFloat(r.bed.x, r.bed.y - 24, `BED LV.${r.bedLv + 1}`, '#38bdf8');
          }
        } else if (cmd.target === 'door' && r) {
          const nd = Config.DOORS[r.doorLv + 1];
          if (nd && !r.doorBroken && s.cash >= nd.cost) {
            const emeraldCost = nd.emeraldCost ?? 0;
            if (s.emeralds < emeraldCost) {
              if (s.isPlayer) {
                this.audio.play('click');
                this.spawnFloat(r.door.x, r.door.y - 24, 'Need Emeralds', '#fbbf24');
                this.onEventFeed?.(
                  `Need ${emeraldCost} Emerald${emeraldCost > 1 ? 's' : ''} for ${nd.name}`,
                  'warn',
                );
              }
              return;
            }
            s.cash -= nd.cost;
            s.emeralds -= emeraldCost;
            r.doorLv++;
            const mult = s.isPlayer ? this.getPlayerContractModifiers().doorHpMult : 1;
            const scaledHp = Math.max(1, Math.round(nd.hp * mult));
            r.doorMaxHp = scaledHp;
            r.doorHp = scaledHp;
            if (s.isPlayer) this.audio.play('build');
            this.spawnFloat(r.door.x, r.door.y - 24, `DOOR LV.${r.doorLv + 1}`, '#7dd3fc');
          }
        } else if (cmd.target === 'repair' && r) {
          if (!r.doorBroken && r.doorHp < r.doorMaxHp) {
            const rc = Math.max(10, Math.ceil((r.doorMaxHp - r.doorHp) * 0.08));
            if (s.cash >= rc) {
              s.cash -= rc;
              r.doorHp = r.doorMaxHp;
              if (s.isPlayer) this.audio.play('build');
              this.spawnFloat(r.door.x, r.door.y - 24, 'REPAIRED!', '#4ade80');
            }
          }
        } else if (cmd.target === 'buildSlot' && r) {
          const sl = r.slots[cmd.slotIdx];
          if (sl && !sl.locked && !sl.building) {
            const tb = getBuildingTable(cmd.kind);
            if (s.cash >= tb[0].cost) {
              s.cash -= tb[0].cost;
              sl.building = {
                kind: cmd.kind,
                lv: 0,
                cd: 0,
                stun: 0,
                angle: r.side === 'left' ? 0 : Math.PI,
                printT: 0,
                recoil: 0,
                buildAnim: 1.0,
                pulseAnim: 0,
                muzzleT: 0,
                beamT: 0,
                beamTx: 0,
                beamTy: 0,
                lockT: 0,
                lockMaxT: TURRET_LOCK_DURATION,
                lockTx: r.door.outX,
                lockTy: r.door.outY,
                lockActive: false,
                lockChirpDone: false,
              };
              if (s.isPlayer) this.audio.play('build');
              const buildMeta: Record<BuildingKind, { col: string; label: string }> = {
                printer: { col: '#4ade80', label: 'PRINTER' },
                turret: { col: '#38bdf8', label: 'TURRET' },
                frost: { col: '#7dd3fc', label: 'FROST COIL' },
                drone: { col: '#22d3ee', label: 'REPAIR DRONE' },
                overclock: { col: '#facc15', label: 'OVERCLOCK' },
              };
              const meta = buildMeta[cmd.kind];
              this.spawnParticles(sl.x, sl.y - 6, meta.col, 9, 78);
              this.spawnFloat(sl.x, sl.y - 18, meta.label, meta.col);
            }
          }
        } else if (cmd.target === 'upgradeSlot' && r) {
          const sl = r.slots[cmd.slotIdx];
          if (sl && !sl.locked && sl.building) {
            const tb = getBuildingTable(sl.building.kind);
            const nx = tb[sl.building.lv + 1];
            if (nx && s.cash >= nx.cost) {
              const emeraldCost = nx.emeraldCost ?? 0;
              if (s.emeralds < emeraldCost) {
                if (s.isPlayer) {
                  this.audio.play('click');
                  this.spawnFloat(sl.x, sl.y - 18, 'Need Emeralds', '#fbbf24');
                  this.onEventFeed?.(
                    `Need ${emeraldCost} Emerald${emeraldCost > 1 ? 's' : ''} for ${nx.name}`,
                    'warn',
                  );
                }
                return;
              }
              s.cash -= nx.cost;
              s.emeralds -= emeraldCost;
              sl.building.lv++;
              sl.building.buildAnim = 0.85;
              if (s.isPlayer) this.audio.play('build');
              this.spawnParticles(sl.x, sl.y - 6, '#facc15', 8, 80);
              this.spawnFloat(sl.x, sl.y - 18, `LV.${sl.building.lv + 1}`, '#facc15');
            }
          }
        } else if (cmd.target === 'gun') {
          const ng = Config.GUNS[s.gunLv + 1];
          if (ng && s.cash >= ng.cost) {
            const emeraldCost = ng.emeraldCost ?? 0;
            if (s.emeralds < emeraldCost) {
              if (s.isPlayer) {
                this.audio.play('click');
                this.spawnFloat(s.x, s.y - 24, 'Need Emeralds', '#fbbf24');
                this.onEventFeed?.(
                  `Need ${emeraldCost} Emerald${emeraldCost > 1 ? 's' : ''} for Shotgun Lv.${s.gunLv + 1}`,
                  'warn',
                );
              }
              return;
            }
            s.cash -= ng.cost;
            s.emeralds -= emeraldCost;
            s.gunLv++;
            if (s.isPlayer) this.audio.play('build');
            this.spawnFloat(s.x, s.y - 24, `SHOTGUN LV.${s.gunLv}`, '#fbbf24');
          }
        }
        break;
      case 'sellSlot': {
        if (!r) return;
        const sl = r.slots[cmd.slotIdx];
        if (!sl || sl.locked || !sl.building) return;
        const refund = getSellRefund(sl.building.kind, sl.building.lv);
        s.cash += refund;
        sl.building = null;
        if (s.isPlayer) this.audio.play('cash');
        this.spawnParticles(sl.x, sl.y - 6, '#facc15', 9, 75);
        this.spawnFloat(sl.x, sl.y - 18, `SOLD +$${refund}`, '#fde047');
        break;
      }
      case 'unlockSlot': {
        if (!r || !s.isPlayer) return;
        const sl = r.slots[cmd.slotIdx];
        if (!sl || !sl.locked) return;
        const emeraldCost = sl.unlockCost ?? Config.SLOT_UNLOCK_EMERALD_COST;
        if (s.emeralds < emeraldCost) {
          this.audio.play('click');
          this.spawnFloat(sl.x, sl.y - 20, 'Need Emeralds', '#fbbf24');
          this.onEventFeed?.(
            `Need ${emeraldCost} Emerald${emeraldCost > 1 ? 's' : ''} to unlock slot`,
            'warn',
          );
          return;
        }
        s.emeralds -= emeraldCost;
        sl.locked = false;
        sl.unlockFlash = 1.0;
        this.audio.play('slotUnlock');
        this.shockwaves.push({
          x: sl.x,
          y: sl.y,
          r: 6,
          maxR: 48,
          col: '#34d399',
          a: 0.95,
        });
        this.spawnParticles(sl.x, sl.y - 4, '#34d399', 14, 96);
        this.spawnFloat(sl.x, sl.y - 20, 'SLOT UNLOCKED!', '#6ee7b7');
        this.onEventFeed?.('Room build slot permanently unlocked!', 'info');
        break;
      }
      case 'toggleHunt':
        if (s.stunT > 0) return;
        if (s.isPlayer && s.isSleeping) return;
        if (!r) return;
        // One-tap Return Home shortcut when currently out in any wing of the Cursed Forest
        if (isPointInForest(s.x, s.y) && !s.isHunting) {
          s.isSleeping = false;
          s.claimRoomId = r.id;
          s.path = this.nav.findPath(s.x, s.y, r.bed.x, r.bed.y, this.rooms, s, false);
          if (s.isPlayer) this.audio.play('click');
          break;
        }
        if (!s.isHunting) {
          if (this.phase !== 'DAY') return;
          if (s.gunLv === 0) {
            if (s.cash >= Config.GUNS[1].cost) {
              s.cash -= Config.GUNS[1].cost;
              s.gunLv = 1;
            } else {
              if (s.isPlayer) this.spawnFloat(s.x, s.y - 24, 'NEED $35 SHOTGUN!', '#fb7185');
              return;
            }
          }
          s.isHunting = true;
          s.isSleeping = false;
          s.path = this.nav.findPath(s.x, s.y, r.door.outX, r.door.outY, this.rooms, s, false);
          if (s.isPlayer) this.audio.play('click');
        } else {
          s.isHunting = false;
          s.isSleeping = false;
          s.claimRoomId = r.id;
          s.path = this.nav.findPath(s.x, s.y, r.bed.x, r.bed.y, this.rooms, s, false);
        }
        break;
      case 'emergencyRepair': {
        if (!r || r.doorBroken || !this.inOwnRoom(s)) return;
        if (this.isDoorBraceWindowActive(r)) {
          r.doorBraceArmed = true;
          r.doorBraceFlash = 1.0;
          this.forceHudSync = true;
          if (s.isPlayer) this.audio.play('parryBrace', 0.85);
          this.shockwaves.push({
            x: r.door.x,
            y: r.door.y,
            r: 8,
            maxR: 54,
            col: '#38bdf8',
            a: 0.9,
          });
          this.spawnParticles(r.door.x, r.door.y, '#38bdf8', 10, 115);
          this.spawnFloat(r.door.x, r.door.y - 26, 'BRACED!', '#38bdf8');
          break;
        }
        if (r.doorHp >= r.doorMaxHp || r.repairCd > 0 || r.repairActiveT > 0) return;

        const nightOwlMult =
          s.isPlayer && this.activeSurvivorPerk === 'night_owl' ? 0.85 : 1;
        r.repairCd = Config.EMERGENCY_REPAIR_CD * nightOwlMult;
        r.repairActiveT = Config.EMERGENCY_REPAIR_DUR * nightOwlMult;
        r.repairHealRemaining = r.doorMaxHp * Config.EMERGENCY_REPAIR_PCT;
        r.repairSparkT = 0;

        if (s.isPlayer) this.audio.play('build');
        this.spawnParticles(r.door.x, r.door.y, '#4ade80', 9, 95);
        this.spawnFloat(r.door.x, r.door.y - 24, 'REPAIRING +30%', '#4ade80');

        // Subtle micro-nudge if Monster is touching/hugging the door (capped to 14px)
        const m = this.monster;
        if (m && m.hp > 0 && Math.hypot(m.x - r.door.x, m.y - r.door.y) <= 78) {
          const pushDirX = r.door.outX - r.door.x;
          const pushDirY = r.door.outY - r.door.y;
          const pd = Math.max(1, Math.hypot(pushDirX, pushDirY));
          const rawKb = Math.min(14, Config.EMERGENCY_REPAIR_KNOCKBACK);
          const allowedKb = Math.max(0, Math.min(rawKb, 16 - this.monsterKnockbackAccum));
          if (allowedKb > 0) {
            this.monsterKnockbackAccum += allowedKb;
            this.nav.moveWithCollision(
              m,
              (pushDirX / pd) * allowedKb,
              (pushDirY / pd) * allowedKb,
              this.rooms,
              true,
            );
          }
          this.shockwaves.push({
            x: r.door.x,
            y: r.door.y,
            r: 8,
            maxR: 54,
            col: '#4ade80',
            a: 0.8,
          });
        }
        break;
      }
      case 'fireShotgun': {
        this.firePlayerManualShot(s);
        break;
      }
      case 'dodge': {
        if (s.isPlayer && s.isSleeping) return;
        if (!this.triggerSurvivorDodge(s)) {
          // 120ms responsive input buffer so early taps right before cooldown finishes still fire crisply
          s.dodgeBufferT = DODGE_INPUT_BUFFER_SEC;
        }
        break;
      }
      case 'selectContract': {
        if (!s.isPlayer || this.contractOffer.resolved) return;
        this.contractOffer.resolved = true;
        this.contractOffer.timer = 0;
        const contract = cmd.contractId ? getContractById(cmd.contractId) : null;
        if (contract) {
          this.contractOffer.activeId = contract.id;
          if (contract.modifiers.startCashBonus > 0) {
            s.cash += contract.modifiers.startCashBonus;
          }
          if (r && contract.modifiers.doorHpMult !== 1) {
            const mult = contract.modifiers.doorHpMult;
            r.doorMaxHp = Math.max(1, Math.round(r.doorMaxHp * mult));
            r.doorHp = Math.max(1, Math.round(r.doorHp * mult));
          }
          this.audio.play('click');
          this.spawnFloat(s.x, s.y - 34, contract.name.toUpperCase(), '#fbbf24');
          this.onEventFeed?.(`Contract active: ${contract.name}`, 'info');
        } else {
          this.contractOffer.activeId = null;
        }
        break;
      }
    }
  }

  private findNearestZombie(x: number, y: number, maxRange: number): WoodlandZombie | null {
    let best: WoodlandZombie | null = null;
    let bestD = maxRange;
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (!z.alive || z.hp <= 0) continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d <= bestD) {
        bestD = d;
        best = z;
      }
    }
    return best;
  }

  private isSegmentBlockedByWallOrClosedDoor(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): boolean {
    // 1. Intact room door / room boundary separation check (zero allocations)
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      if (rm.doorBroken) continue;
      if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
        continue;
      }
      const in1 =
        x1 >= rm.x && x1 <= rm.x + rm.w && y1 >= rm.y && y1 <= rm.y + rm.h;
      const in2 =
        x2 >= rm.x && x2 <= rm.x + rm.w && y2 >= rm.y && y2 <= rm.y + rm.h;
      if (in1 !== in2) return true;
    }

    // 2. Fixed-step wall & intact-room crossing check inside Mansion bounds
    const T = Config.TILE;
    const steps = 8;
    for (let s = 1; s < steps; s++) {
      const frac = s / steps;
      const sx = x1 + (x2 - x1) * frac;
      const sy = y1 + (y2 - y1) * frac;
      if (!isPointInMansion(sx, sy)) continue;
      const c = Math.floor(sx / T);
      const r = Math.floor(sy / T);
      if (
        r >= 0 &&
        r < Config.ROWS &&
        c >= 0 &&
        c < Config.COLS &&
        this.nav.map[r][c] === 1
      ) {
        return true;
      }
      for (let ri = 0; ri < this.rooms.length; ri++) {
        const rm = this.rooms[ri];
        if (rm.doorBroken) continue;
        if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
          continue;
        }
        const startIn =
          x1 >= rm.x && x1 <= rm.x + rm.w && y1 >= rm.y && y1 <= rm.y + rm.h;
        if (
          !startIn &&
          sx >= rm.x &&
          sx <= rm.x + rm.w &&
          sy >= rm.y &&
          sy <= rm.y + rm.h
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private getScaledMonsterLevelHp(lv: number): number {
    const safeLv = Math.max(0, lv);
    const clampedLv = Math.min(safeLv, Config.MONSTERS.length - 1);
    const baseCfgHp = Config.MONSTERS[clampedLv].hp;
    const extraLevels = Math.max(0, safeLv - (Config.MONSTERS.length - 1));
    const highLevelMult = extraLevels > 0 ? 1 + extraLevels * 0.2 : 1;
    const accountHpMult = this.monsterScaling.hpMult;
    const killHpMult = 1 + (this.monster?.killCount ?? 0) * Config.MONSTER_BOT_KILL_HP_BONUS_PCT;
    return Math.round(
      baseCfgHp * accountHpMult * killHpMult * (1 + safeLv * MONSTER_HP_LEVEL_BONUS) * highLevelMult,
    );
  }

  private hasClearDoorWallLineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    if (dist <= 6) return true;
    const steps = Math.max(4, Math.ceil(dist / 16));
    const T = Config.TILE;
    for (let s = 1; s <= steps; s++) {
      const frac = s / steps;
      const sx = x1 + (x2 - x1) * frac;
      const sy = y1 + (y2 - y1) * frac;
      if (!isPointInMansion(sx, sy)) return false;
      const c = Math.floor(sx / T);
      const r = Math.floor(sy / T);
      if (
        r < 0 ||
        r >= Config.ROWS ||
        c < 0 ||
        c >= Config.COLS ||
        this.nav.map[r][c] === 1
      ) {
        return false;
      }
    }
    return true;
  }

  /**
   * Authoritative Own-Doorway & Room-Interior engagement volume shared by turrets, frost coils,
   * door-grate gunfire, and Canvas doorway danger-zone rendering.
   * Guarantees defenses freely engage targets inside their own room, inside their own doorway
   * threshold, or directly outside/attacking THAT room's closed or open door—never through solid
   * walls into adjacent rooms and never across the hallway at a different room's door.
   */
  isPointInRoomKillZone(r: Room, tx: number, ty: number): boolean {
    if (this.inRoom(tx, ty, r)) {
      return true;
    }
    if (!isPointInMansion(tx, ty)) return false;

    for (let ri = 0; ri < this.rooms.length; ri++) {
      const other = this.rooms[ri];
      if (other.id !== r.id && this.inRoom(tx, ty, other)) {
        return false;
      }
    }

    const outwardNormal = r.side === 'left' ? 1 : -1;
    const outDepth = (tx - r.door.x) * outwardNormal;
    if (outDepth < -28 || outDepth > TURRET_DOOR_PORCH_DEPTH) {
      return false;
    }

    if (r.side === 'left') {
      if (tx > Config.CENTER_X - TURRET_HALLWAY_HALF_MARGIN) return false;
    } else {
      if (tx < Config.CENTER_X + TURRET_HALLWAY_HALF_MARGIN) return false;
    }

    if (Math.abs(ty - r.door.y) > TURRET_DOOR_PORCH_HALF_W) {
      return false;
    }

    // Reject if target is physically closer to a neighboring room's doorway
    const ownDoorDistSq = (tx - r.door.outX) * (tx - r.door.outX) + (ty - r.door.outY) * (ty - r.door.outY);
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const other = this.rooms[ri];
      if (other.id === r.id) continue;
      const otherDistSq =
        (tx - other.door.outX) * (tx - other.door.outX) +
        (ty - other.door.outY) * (ty - other.door.outY);
      if (otherDistSq + 100 < ownDoorDistSq) {
        return false;
      }
    }

    return this.hasClearDoorWallLineOfSight(r.door.outX, r.door.outY, tx, ty);
  }

  private canRoomDefenseTarget(r: Room, tx: number, ty: number, _baseCfgRng: number): boolean {
    if (!this.isPointInRoomKillZone(r, tx, ty)) return false;
    if (this.inRoom(tx, ty, r)) return true;

    return this.distanceToDoorBox(r, tx, ty) <= TURRET_DOOR_BOX_REACH;
  }

  private isTurretProjectileTargetAllowed(srcRm: Room, tx: number, ty: number): boolean {
    if (this.inRoom(tx, ty, srcRm)) return true;
    if (!isPointInMansion(tx, ty)) return false;

    for (let ri = 0; ri < this.rooms.length; ri++) {
      const other = this.rooms[ri];
      if (other.id !== srcRm.id && this.inRoom(tx, ty, other)) {
        return false;
      }
    }

    if (srcRm.side === 'left' && tx > Config.CENTER_X) return false;
    if (srcRm.side === 'right' && tx < Config.CENTER_X) return false;

    const outNorm = srcRm.side === 'left' ? 1 : -1;
    const depth = (tx - srcRm.door.x) * outNorm;
    if (depth < -32 || depth > TURRET_DOOR_PORCH_DEPTH + 16) return false;
    if (Math.abs(ty - srcRm.door.y) > TURRET_DOOR_PORCH_HALF_W + 16) return false;

    return this.hasClearDoorWallLineOfSight(srcRm.door.outX, srcRm.door.outY, tx, ty);
  }

  private findNearestRoomDefenseZombie(
    r: Room,
    sx: number,
    sy: number,
    baseCfgRng: number,
  ): WoodlandZombie | null {
    let best: WoodlandZombie | null = null;
    let bestD = Infinity;
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (!z.alive || z.hp <= 0) continue;
      const raidMeta = this.raidZombies.get(z.id);
      const attackingOwnDoor = Boolean(
        raidMeta &&
          raidMeta.targetRoomId === r.id &&
          raidMeta.attackingDoor &&
          this.isPointInRoomKillZone(r, z.x, z.y),
      );
      if (!attackingOwnDoor && !this.canRoomDefenseTarget(r, z.x, z.y, baseCfgRng)) continue;
      const d = Math.hypot(z.x - sx, z.y - sy);
      if (d < bestD) {
        bestD = d;
        best = z;
      }
    }
    return best;
  }

  private isSurvivorProtectedFromPoint(target: Survivor, ox: number, oy: number): boolean {
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      if (rm.doorBroken) continue;
      if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
        continue;
      }
      const targetIn =
        target.x >= rm.x &&
        target.x <= rm.x + rm.w &&
        target.y >= rm.y &&
        target.y <= rm.y + rm.h;
      if (targetIn) {
        const originIn =
          ox >= rm.x && ox <= rm.x + rm.w && oy >= rm.y && oy <= rm.y + rm.h;
        if (!originIn) return true;
      }
    }
    return false;
  }

  private findNearestPvpSurvivor(
    shooter: Survivor,
    ox: number,
    oy: number,
    maxRange: number,
  ): Survivor | null {
    let best: Survivor | null = null;
    let bestDSq = maxRange * maxRange;
    for (let i = 0; i < this.survivors.length; i++) {
      const other = this.survivors[i];
      if (!other.alive || other.id === shooter.id) continue;
      const dx = other.x - ox;
      const dy = other.y - oy;
      const dSq = dx * dx + dy * dy;
      if (dSq > bestDSq) continue;
      if (this.isSurvivorProtectedFromPoint(other, ox, oy)) continue;
      if (this.isSegmentBlockedByWallOrClosedDoor(ox, oy, other.x, other.y)) continue;
      bestDSq = dSq;
      best = other;
    }
    return best;
  }

  private findNearestForestCrate(x: number, y: number, maxRange: number): ForestCrate | null {
    let best: ForestCrate | null = null;
    let bestDSq = maxRange * maxRange;
    for (let i = 0; i < this.forestCrates.length; i++) {
      const c = this.forestCrates[i];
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

  private findNearestUnclaimedProp(x: number, y: number, maxRange: number): UnclaimedRoomProp | null {
    let best: UnclaimedRoomProp | null = null;
    let bestDSq = maxRange * maxRange;
    for (let i = 0; i < this.unclaimedProps.length; i++) {
      const pr = this.unclaimedProps[i];
      if (pr.broken || pr.hp <= 0) continue;
      const dx = pr.x - x;
      const dy = pr.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq > bestDSq) continue;
      if (this.isSegmentBlockedByWallOrClosedDoor(x, y, pr.x, pr.y)) continue;
      bestDSq = dSq;
      best = pr;
    }
    return best;
  }

  private getSurvivorAimAngle(s: Survivor): number {
    if (Math.hypot(s.vx, s.vy) > 0.15) {
      return Math.atan2(s.vy, s.vx);
    }
    if (Number.isFinite(s.aimAngle)) {
      return s.aimAngle;
    }
    return s.facing >= 0 ? 0 : Math.PI;
  }

  private firePlayerManualShot(s: Survivor): boolean {
    if (s.gunLv > 0) {
      return this.tryFireShotgun(s, true);
    }
    if (
      !this.inOwnRoom(s) &&
      (isPointInForest(s.x, s.y) || this.findNearestUnclaimedProp(s.x, s.y, 210) !== null)
    ) {
      return this.tryFireStandardCrateShot(s, true);
    }
    return false;
  }

  private tryFireStandardCrateShot(s: Survivor, manual: boolean): boolean {
    if (!s.alive || s.shootCd > 0 || s.stunT > 0 || s.isSleeping || this.inOwnRoom(s)) {
      return false;
    }
    const fallbackAng = this.getSurvivorAimAngle(s);
    let ox = s.x + s.facing * 10;
    let oy = s.y - 12;
    const hasRifle = s.isPlayer && this.activeEquippedWeapon === 'rifle';
    const range = manual ? 210 : hasRifle ? 165 : 92;
    const inForest = isPointInForest(s.x, s.y);
    const nearCrate = inForest ? this.findNearestForestCrate(ox, oy, range) : null;
    const nearUnclaimed = !nearCrate ? this.findNearestUnclaimedProp(ox, oy, range) : null;
    const propTarget = nearCrate ?? nearUnclaimed;
    if (!inForest && !propTarget) return false;
    if (!propTarget && !(manual && s.isPlayer)) return false;

    s.shootCd = 0.55;
    s.fireT = 0.16;
    let crateDist = 155;
    let ang = fallbackAng;
    if (propTarget) {
      s.facing = propTarget.x >= ox ? 1 : -1;
      crateDist = Math.max(12, Math.hypot(propTarget.x - ox, propTarget.y - oy));
      const botJitter = !s.isPlayer ? (Math.random() - 0.5) * BOT_AIM_JITTER_CRATE : 0;
      ang = Math.atan2(propTarget.y - oy, propTarget.x - ox) + botJitter;
    } else {
      ox = s.x + Math.cos(fallbackAng) * 10;
      oy = s.y - 12 + Math.sin(fallbackAng) * 6;
      s.facing = Math.cos(fallbackAng) >= 0 ? 1 : -1;
    }
    s.aimAngle = ang;

    const proj: Projectile = {
      x: ox,
      y: oy,
      px: ox,
      py: oy,
      tx: ox + Math.cos(ang) * crateDist,
      ty: oy + Math.sin(ang) * crateDist,
      speed: 580,
      dmg: STANDARD_CRATE_HIT_DMG,
      col: nearUnclaimed?.kind === 'faulty_generator' ? '#38bdf8' : '#e2e8f0',
      isPlayer: s.isPlayer,
      laser: false,
      knockback: 0,
      source: 'turret',
      shooterId: s.id,
    };
    if (propTarget) this.crateTargetedProjectiles.add(proj);
    this.projectiles.push(proj);
    if (s.isPlayer) {
      this.audio.play('turret', 0.55);
    }
    this.spawnParticles(ox + Math.cos(ang) * 8, oy + Math.sin(ang) * 8, '#e2e8f0', 3, 75);
    return true;
  }

  private fireRifleRound(
    s: Survivor,
    ox: number,
    oy: number,
    targetX: number,
    targetY: number,
    manual: boolean,
    targetZombieId?: number,
    forCrate = false,
    forPvp = false,
    fromDoorGrate = false,
  ): void {
    s.shootCd = RIFLE_FIRE_CD;
    s.fireT = 0.14;
    s.facing = targetX >= ox ? 1 : -1;
    const dist = Math.max(12, Math.hypot(targetX - ox, targetY - oy));
    const botJitter = !s.isPlayer
      ? (Math.random() - 0.5) * (forCrate ? BOT_AIM_JITTER_CRATE : BOT_AIM_JITTER_THREAT * 0.8)
      : 0;
    const ang = Math.atan2(targetY - oy, targetX - ox) + botJitter;
    s.aimAngle = ang;

    const dmgMult = s.isPlayer ? this.getPlayerContractModifiers().damageMult : 1;
    const perfectEmpower = !forCrate && (s.perfectBuffT ?? 0) > 0;
    const counterMult = perfectEmpower ? PERFECT_DODGE_DMG_MULT : 1;
    if (perfectEmpower) {
      s.perfectBuffT = 0;
      this.spawnFloat(s.x, s.y - 34, 'COUNTER CRIT!', '#38bdf8');
      this.spawnParticles(ox, oy, '#38bdf8', 8, 120);
    }
    const baseGunDmg = Config.GUNS[s.gunLv]?.dmg ?? Config.GUNS[1].dmg;
    const rifleDmg = Math.max(8, Math.round(baseGunDmg * RIFLE_DMG_RATIO * dmgMult * counterMult));

    const proj: Projectile = {
      x: ox,
      y: oy,
      px: ox,
      py: oy,
      tx: ox + Math.cos(ang) * dist,
      ty: oy + Math.sin(ang) * dist,
      speed: 780,
      dmg: rifleDmg,
      col: perfectEmpower ? '#38bdf8' : '#fb7185',
      isPlayer: s.isPlayer,
      laser: false,
      knockback: perfectEmpower ? 5.5 : 2.5,
      source: 'turret',
      targetZombieId,
      shooterId: s.id,
    };
    if (forCrate) this.crateTargetedProjectiles.add(proj);
    if (forPvp) this.pvpTargetedProjectiles.add(proj);
    if (fromDoorGrate) this.doorGrateProjectiles.add(proj);
    this.projectiles.push(proj);

    if (s.isPlayer) {
      this.audio.play('turret', manual ? 0.72 : 0.55);
      if (manual) this.shake = Math.max(this.shake, 1.4);
    }
    // Emit local Sound Ripple for gunfire in both Mansion corridors & Forest wings (local hearing range only)
    this.emitNoiseRipple(ox, oy, 235, '#fb7185', s.id);
    this.spawnParticles(ox + Math.cos(ang) * 10, oy + Math.sin(ang) * 10, '#fda4af', 3, 95);
  }

  private tryFireShotgun(s: Survivor, manual: boolean): boolean {
    if (!s.alive || s.gunLv <= 0 || s.shootCd > 0 || s.stunT > 0) {
      return false;
    }

    const isRifle = s.isPlayer && this.activeEquippedWeapon === 'rifle';
    const insideRoom = this.inOwnRoom(s);
    const r = s.roomId !== null ? this.rooms[s.roomId] : null;
    const m = this.monster;

    let ox = s.x + s.facing * 12;
    let oy = s.y - 14;

    // 1. Outside room (or open combat): target nearest Zombie, rival Survivor (PvP), Monster, or Forest Crate
    if (!insideRoom && !s.isSleeping) {
      const combatRange = isRifle
        ? manual
          ? RIFLE_MANUAL_RANGE
          : RIFLE_AUTO_RANGE
        : manual
          ? 235
          : Config.WOODS_SHOTGUN_AUTO_RANGE;

      let nearZombie: WoodlandZombie | null = null;
      if (manual && s.isPlayer) {
        let bestZDSq = combatRange * combatRange;
        for (let zi = 0; zi < this.zombies.length; zi++) {
          const z = this.zombies[zi];
          if (!z.alive || z.hp <= 0) continue;
          const dSq = (z.x - ox) * (z.x - ox) + (z.y - oy) * (z.y - oy);
          if (dSq > bestZDSq) continue;
          if (this.isSegmentBlockedByWallOrClosedDoor(ox, oy, z.x, z.y)) continue;
          bestZDSq = dSq;
          nearZombie = z;
        }
      } else {
        nearZombie = this.findNearestZombie(ox, oy, combatRange);
      }

      const allowPvpTarget = s.isPlayer && manual && this.phase !== 'PREP';
      const nearRival = allowPvpTarget
        ? this.findNearestPvpSurvivor(s, ox, oy, combatRange)
        : null;
      const monsterDist =
        this.phase !== 'PREP' && m && m.hp > 0 ? Math.hypot(m.x - ox, m.y - oy) : Infinity;
      const monsterBlocked =
        manual &&
        s.isPlayer &&
        m &&
        m.hp > 0 &&
        this.isSegmentBlockedByWallOrClosedDoor(ox, oy, m.x, m.y - 12);
      const monsterInRange =
        !monsterBlocked && monsterDist <= (isRifle ? RIFLE_MANUAL_RANGE : 240);
      const zombieDist = nearZombie ? Math.hypot(nearZombie.x - ox, nearZombie.y - oy) : Infinity;
      const rivalDist = nearRival ? Math.hypot(nearRival.x - ox, nearRival.y - oy) : Infinity;

      // Pick the closest valid living target (Zombie, Rival Survivor, or Monster)
      if (
        nearZombie &&
        zombieDist <= rivalDist &&
        (!monsterInRange || zombieDist <= monsterDist)
      ) {
        if (isRifle) {
          this.fireRifleRound(s, ox, oy, nearZombie.x, nearZombie.y - 10, manual, nearZombie.id);
        } else {
          this.fireShotgunPellets(s, ox, oy, nearZombie.x, nearZombie.y - 10, manual, nearZombie.id);
        }
        return true;
      }

      if (nearRival && (!monsterInRange || rivalDist <= monsterDist)) {
        if (isRifle) {
          this.fireRifleRound(
            s,
            ox,
            oy,
            nearRival.x,
            nearRival.y - 10,
            manual,
            undefined,
            false,
            true,
          );
        } else {
          this.fireShotgunPellets(
            s,
            ox,
            oy,
            nearRival.x,
            nearRival.y - 10,
            manual,
            undefined,
            false,
            true,
          );
        }
        return true;
      }

      if (!monsterInRange) {
        const nearProp = isPointInForest(s.x, s.y)
          ? this.findNearestForestCrate(ox, oy, combatRange)
          : this.findNearestUnclaimedProp(ox, oy, combatRange);
        if (nearProp) {
          if (isRifle) {
            this.fireRifleRound(s, ox, oy, nearProp.x, nearProp.y, manual, undefined, true);
          } else {
            this.fireShotgunPellets(
              s,
              ox,
              oy,
              nearProp.x,
              nearProp.y,
              manual,
              undefined,
              true,
            );
          }
          return true;
        }
      }
    }

    // 1b. Inside own room: allow shooting an intruding rival Survivor OR a Raid Zombie besieging our door
    if (insideRoom && (!s.isSleeping || (manual && s.isPlayer))) {
      const intruder =
        s.isPlayer && this.phase !== 'PREP' ? this.findNearestPvpSurvivor(s, ox, oy, 220) : null;
      if (intruder) {
        if (isRifle) {
          this.fireRifleRound(s, ox, oy, intruder.x, intruder.y - 10, manual, undefined, false, true);
        } else {
          this.fireShotgunPellets(
            s,
            ox,
            oy,
            intruder.x,
            intruder.y - 10,
            manual,
            undefined,
            false,
            true,
          );
        }
        return true;
      }
      if (r && this.phase !== 'PREP') {
        const doorOx = r.door.x;
        const doorOy = r.door.y - 6;
        const doorRange = manual
          ? Config.SHOTGUN_DOOR_MANUAL_RANGE
          : Config.SHOTGUN_DOOR_AUTO_RANGE;
        const doorZombie = this.findNearestZombie(doorOx, doorOy, doorRange);
        if (doorZombie) {
          if (isRifle) {
            this.fireRifleRound(
              s,
              doorOx,
              doorOy,
              doorZombie.x,
              doorZombie.y - 8,
              manual,
              doorZombie.id,
              false,
              false,
              true,
            );
          } else {
            this.fireShotgunPellets(
              s,
              doorOx,
              doorOy,
              doorZombie.x,
              doorZombie.y - 8,
              manual,
              doorZombie.id,
              false,
              false,
              true,
            );
          }
          return true;
        }
      }
    }

    // 2. Monster aim-assist targeting (with facing/door fallback in manual mode)
    const fireManualFallback = (): boolean => {
      if (!manual || !s.isPlayer) return false;
      if (insideRoom && r) {
        const outNorm = r.side === 'left' ? 1 : -1;
        const doorOx = r.door.x;
        const doorOy = r.door.y - 6;
        const tx = doorOx + outNorm * 145;
        const ty = doorOy;
        if (isRifle) {
          this.fireRifleRound(s, doorOx, doorOy, tx, ty, true, undefined, false, false, true);
        } else {
          this.fireShotgunPellets(s, doorOx, doorOy, tx, ty, true, undefined, false, false, true);
        }
        return true;
      }
      const fallbackAng = this.getSurvivorAimAngle(s);
      const freeRange = isRifle ? RIFLE_MANUAL_RANGE : 225;
      const freeOx = s.x + Math.cos(fallbackAng) * 12;
      const freeOy = s.y - 12 + Math.sin(fallbackAng) * 6;
      const tx = freeOx + Math.cos(fallbackAng) * freeRange;
      const ty = freeOy + Math.sin(fallbackAng) * freeRange;
      if (isRifle) {
        this.fireRifleRound(s, freeOx, freeOy, tx, ty, true);
      } else {
        this.fireShotgunPellets(s, freeOx, freeOy, tx, ty, true);
      }
      return true;
    };

    if (!m || m.hp <= 0 || this.phase === 'PREP') {
      return fireManualFallback();
    }

    let maxRange = isRifle ? RIFLE_MANUAL_RANGE : 240;
    let fromDoorGrate = false;
    if (insideRoom) {
      if (this.phase !== 'NIGHT' || !r) return fireManualFallback();
      ox = r.door.x;
      oy = r.door.y - 6;
      maxRange = manual ? Config.SHOTGUN_DOOR_MANUAL_RANGE : Config.SHOTGUN_DOOR_AUTO_RANGE;
      if (!s.isPlayer && !this.canRoomDefenseTarget(r, m.x, m.y, Config.TURRETS[0].rng)) {
        return false;
      }
      fromDoorGrate = true;
    } else if (s.isSleeping) {
      return false;
    }

    const dist = Math.hypot(m.x - ox, m.y - oy);
    const blockedOutside =
      !insideRoom && manual && s.isPlayer && this.isSegmentBlockedByWallOrClosedDoor(ox, oy, m.x, m.y - 12);
    if (dist > maxRange || blockedOutside) {
      return fireManualFallback();
    }

    if (isRifle) {
      this.fireRifleRound(s, ox, oy, m.x, m.y - 14, manual, undefined, false, false, fromDoorGrate);
    } else {
      this.fireShotgunPellets(
        s,
        ox,
        oy,
        m.x,
        m.y - 14,
        manual,
        undefined,
        false,
        false,
        fromDoorGrate,
      );
    }
    return true;
  }

  private fireShotgunPellets(
    s: Survivor,
    ox: number,
    oy: number,
    targetX: number,
    targetY: number,
    manual: boolean,
    targetZombieId?: number,
    forCrate = false,
    forPvp = false,
    fromDoorGrate = false,
  ): void {
    const dist = Math.max(12, Math.hypot(targetX - ox, targetY - oy));
    s.shootCd = Config.SHOTGUN_CD;
    s.fireT = 0.24;
    s.facing = targetX >= ox ? 1 : -1;
    const botAimJitter = !s.isPlayer
      ? (Math.random() - 0.5) * (forCrate ? BOT_AIM_JITTER_CRATE : BOT_AIM_JITTER_THREAT)
      : 0;
    const baseAng = Math.atan2(targetY - oy, targetX - ox) + botAimJitter;
    s.aimAngle = baseAng;

    const dmgMult = s.isPlayer ? this.getPlayerContractModifiers().damageMult : 1;
    const perfectEmpower = !forCrate && (s.perfectBuffT ?? 0) > 0;
    const counterMult = perfectEmpower ? PERFECT_DODGE_DMG_MULT : 1;
    if (perfectEmpower) {
      s.perfectBuffT = 0;
      this.spawnFloat(s.x, s.y - 34, 'COUNTER SHOT!', '#38bdf8');
      this.spawnParticles(ox, oy, '#38bdf8', 10, 140);
      this.shake = Math.max(this.shake, 4.8);
    }
    const hasEquippedShotgun = s.isPlayer && this.activeEquippedWeapon === 'shotgun';
    const closeBonus =
      hasEquippedShotgun && dist <= SHOTGUN_GEAR_CLOSE_RANGE ? SHOTGUN_GEAR_CLOSE_MULT : 1;
    const totalDmg =
      (Config.GUNS[s.gunLv]?.dmg ?? Config.GUNS[1].dmg) * dmgMult * closeBonus * counterMult;
    const pellets = Config.SHOTGUN_PELLETS;
    const pelletDmg = totalDmg / pellets;
    const totalKb = (hasEquippedShotgun
      ? SHOTGUN_GEAR_KNOCKBACK
      : Math.min(13.5, Config.SHOTGUN_KNOCKBACK)) * (perfectEmpower ? 1.35 : 1);
    const pelletKb = totalKb / pellets;
    const spreadAngles = forCrate
      ? !s.isPlayer
        ? [-0.05, 0, 0.05]
        : [-0.035, 0, 0.035]
      : !s.isPlayer
        ? [-0.18, 0, 0.18]
        : [-0.14, 0, 0.14];

    for (let i = 0; i < pellets; i++) {
      const ang = baseAng + (spreadAngles[i] ?? 0);
      const tx = ox + Math.cos(ang) * dist;
      const ty = oy + Math.sin(ang) * dist;
      const proj: Projectile = {
        x: ox,
        y: oy,
        px: ox,
        py: oy,
        tx,
        ty,
        speed: perfectEmpower ? 760 : 650,
        dmg: pelletDmg,
        col: perfectEmpower ? '#38bdf8' : '#fbbf24',
        isPlayer: s.isPlayer,
        laser: false,
        knockback: pelletKb,
        source: 'shotgun',
        targetZombieId,
        shooterId: s.id,
      };
      if (forCrate) this.crateTargetedProjectiles.add(proj);
      if (forPvp) this.pvpTargetedProjectiles.add(proj);
      if (fromDoorGrate) this.doorGrateProjectiles.add(proj);
      this.projectiles.push(proj);
    }

    if (s.isPlayer) {
      this.audio.play('shotgun');
      if (manual) this.shake = Math.max(this.shake, 3.2);
    }
    // Emit local Sound Ripple for shotgun blasts in both Mansion corridors & Forest wings
    this.emitNoiseRipple(ox, oy, 285, perfectEmpower ? '#38bdf8' : '#fbbf24', s.id);
    this.spawnParticles(
      ox + Math.cos(baseAng) * 10,
      oy + Math.sin(baseAng) * 10,
      perfectEmpower ? '#38bdf8' : '#fde047',
      6,
      110,
    );
  }

  applyDamageToSurvivor(
    target: Survivor,
    amount: number,
    shooterId?: string,
    kbX = 0,
    kbY = 0,
    particleCol = '#fb7185',
  ): number {
    if (!target.alive || target.hp <= 0 || amount <= 0) return 0;
    const dealt = Math.min(target.hp, amount);
    target.hp = Math.max(0, target.hp - dealt);
    target.hitT = 0.22;

    let shooter: Survivor | null = null;
    if (shooterId) {
      for (let i = 0; i < this.survivors.length; i++) {
        if (this.survivors[i].id === shooterId) {
          shooter = this.survivors[i];
          break;
        }
      }
    }

    if (shooter && shooter.isPlayer) {
      this.stats.dmg += dealt;
    }

    if (kbX !== 0 || kbY !== 0) {
      this.nav.moveWithCollision(target, kbX * 0.75, kbY * 0.75, this.rooms, false);
    }

    this.spawnParticles(target.x, target.y - 8, particleCol, 5, 85);
    this.spawnFloat(target.x, target.y - 24, `-${Math.round(dealt)}`, '#fb7185');
    if (target.isPlayer || shooter?.isPlayer) {
      this.audio.play('bang', 0.45);
      if (target.isPlayer) this.shake = Math.max(this.shake, 4.0);
    }

    if (target.hp <= 0) {
      const killerName = shooter ? shooter.name : 'a rival survivor';
      if (shooter && shooter.isPlayer) {
        this.stats.kills += 1;
        this.onEventFeed?.(`ELIMINATED ${target.name} in PvP! Loot their Emeralds!`, 'info');
      } else if (target.isPlayer) {
        this.onEventFeed?.(`Eliminated by ${killerName}!`, 'danger');
      }
      this.spawnFloat(target.x, target.y - 34, `${target.name} ELIMINATED!`, '#f43f5e');
      this.eliminateSurvivor(target, `You were eliminated by ${killerName}.`);
    }
    return dealt;
  }

  applyDamageToForestCrate(crate: ForestCrate, amount: number, shooterId?: string): boolean {
    if (crate.broken || crate.hp <= 0 || amount <= 0) return false;
    crate.hp = Math.max(0, crate.hp - amount);
    crate.hitT = 0.16;

    const isPlayerShot = Boolean(shooterId && shooterId === this.getPlayerSurvivor()?.id);
    const sparkCol = crate.tier === 'silver' ? '#e2e8f0' : '#f59e0b';
    this.spawnParticles(crate.x, crate.y, sparkCol, crate.tier === 'silver' ? 5 : 4, 82);
    if (isPlayerShot) {
      this.audio.play('bang', crate.tier === 'silver' ? 0.42 : 0.3);
    }

    if (crate.hp <= 0.05) {
      crate.hp = 0;
      crate.broken = true;
      if (isPlayerShot) {
        this.stats.cratesLooted += 1;
        this.audio.play('breach', 0.5);
      }
      this.shockwaves.push({
        x: crate.x,
        y: crate.y,
        r: 6,
        maxR: crate.tier === 'silver' ? 48 : 32,
        col: crate.tier === 'silver' ? '#38bdf8' : '#f59e0b',
        a: 0.85,
      });
      this.spawnParticles(
        crate.x,
        crate.y,
        crate.tier === 'silver' ? '#bae6fd' : '#fbbf24',
        crate.tier === 'silver' ? 14 : 9,
        110,
      );
      this.spillForestCrateLoot(crate, isPlayerShot ? this.directorLootLuck : 0);
      this.emitNoiseRipple(
        crate.x,
        crate.y,
        crate.tier === 'silver' ? 280 : 195,
        crate.tier === 'silver' ? '#38bdf8' : '#fbbf24',
        shooterId,
      );
      if (isPlayerShot) {
        this.audio.play('noiseRipple', 0.45);
      }
      return true;
    }
    return false;
  }

  private spillForestCrateLoot(crate: ForestCrate, luckBoost01 = 0): void {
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
      this.forestPickups.push({
        id: this.nextWoodsEntityId++,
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

  private isDoorBraceWindowActive(rm: Room): boolean {
    return Boolean(!rm.doorBroken && (rm.doorBraceWarnT ?? 0) > 0 && !rm.doorBraceArmed);
  }

  private getUnclaimedPropAnchor(rm: Room): { x: number; y: number } {
    return {
      x: rm.x + (rm.side === 'left' ? rm.w * 0.48 : rm.w * 0.52),
      y: rm.y + rm.h * 0.56,
    };
  }

  private moveUnclaimedPropToRoom(prop: UnclaimedRoomProp, rm: Room): void {
    const pt = this.getUnclaimedPropAnchor(rm);
    prop.roomId = rm.id;
    prop.x = pt.x;
    prop.y = pt.y;
  }

  private spawnUnclaimedRoomProps(): void {
    this.unclaimedProps = [];
    const emptyRooms = this.rooms.filter((rm) => rm.ownerId === null && !rm.isRuined);
    if (emptyRooms.length === 0) return;
    const kinds: UnclaimedRoomProp['kind'][] = ['supply_crate', 'faulty_generator'];
    for (let i = 0; i < Math.min(2, emptyRooms.length); i++) {
      const rm = emptyRooms[emptyRooms.length - 1 - i];
      const kind = kinds[i % kinds.length];
      rm.unclaimedHideout = true;
      rm.doorMaxHp = 115;
      rm.doorHp = 115;
      rm.doorOpenAmt = 0;
      rm.tempClosedT = 0;
      const pt = this.getUnclaimedPropAnchor(rm);
      const maxHp = kind === 'faulty_generator' ? 75 : 50;
      this.unclaimedProps.push({
        id: this.nextWoodsEntityId++,
        roomId: rm.id,
        kind,
        x: pt.x,
        y: pt.y,
        radius: 17,
        hp: maxHp,
        maxHp,
        hitT: 0,
        broken: false,
        sparkT: Math.random() * 0.6,
        cashReward: kind === 'faulty_generator' ? 58 : 42,
      });
    }
  }

  private toggleUnclaimedRoomDoor(rm: Room, actor: Survivor): boolean {
    if (rm.ownerId !== null || rm.doorBroken) return false;
    if ((rm.tempClosedT ?? 0) > 0) {
      rm.tempClosedT = 0;
      this.audio.play('gateCreak', 0.65);
      if (actor.isPlayer) {
        this.spawnFloat(rm.door.x, rm.door.y - 28, 'DOOR UNLATCHED', '#cbd5e1');
      }
      return true;
    }
    rm.unclaimedHideout = true;
    rm.doorMaxHp = Math.min(rm.doorMaxHp || 115, 115);
    rm.doorHp = Math.min(rm.doorHp || 115, rm.doorMaxHp);
    rm.tempClosedT = 7.5;
    rm.doorOpenAmt = 0;
    this.audio.play('doorGroan', 0.72);
    this.spawnParticles(rm.door.x, rm.door.y, '#94a3b8', 6, 65);
    if (actor.isPlayer) {
      this.spawnFloat(rm.door.x, rm.door.y - 28, 'HIDEOUT SHUT 7.5s!', '#38bdf8');
      this.onEventFeed?.('Latched unclaimed hideout door temporarily — line-of-sight broken!', 'info');
    }
    return true;
  }

  applyDamageToUnclaimedProp(
    prop: UnclaimedRoomProp,
    amount: number,
    shooterId?: string,
  ): boolean {
    if (prop.broken || prop.hp <= 0 || amount <= 0) return false;
    const isPlayerShot = Boolean(shooterId && shooterId === this.getPlayerSurvivor()?.id);
    prop.hp = Math.max(0, prop.hp - amount);
    prop.hitT = 0.16;

    if (prop.kind === 'faulty_generator') {
      this.spawnParticles(prop.x, prop.y - 4, '#38bdf8', 5, 95);
      this.spawnParticles(prop.x, prop.y - 4, '#fde047', 3, 75);
    } else {
      this.spawnParticles(prop.x, prop.y, '#d97706', 4, 80);
    }
    if (isPlayerShot) {
      this.audio.play('click', 0.65);
    }

    if (prop.hp <= 0) {
      prop.broken = true;
      this.shockwaves.push({
        x: prop.x,
        y: prop.y,
        r: 8,
        maxR: prop.kind === 'faulty_generator' ? 54 : 38,
        col: prop.kind === 'faulty_generator' ? '#38bdf8' : '#fbbf24',
        a: 0.85,
      });
      this.spawnParticles(
        prop.x,
        prop.y,
        prop.kind === 'faulty_generator' ? '#38bdf8' : '#fbbf24',
        prop.kind === 'faulty_generator' ? 14 : 10,
        115,
      );
      const pileCount = prop.kind === 'faulty_generator' ? 2 : 1;
      const perPile = Math.max(18, Math.round(prop.cashReward / pileCount));
      const baseAngle = Math.random() * Math.PI * 2;
      for (let i = 0; i < pileCount; i++) {
        const ang = baseAngle + (i / pileCount) * Math.PI * 2;
        const spd = 68 + Math.random() * 28;
        this.forestPickups.push({
          id: this.nextWoodsEntityId++,
          x: prop.x,
          y: prop.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          kind: 'cash',
          amount: perPile,
          zone: 1,
          collectDelay: 0.16,
          collected: false,
        });
      }
      this.emitNoiseRipple(
        prop.x,
        prop.y,
        prop.kind === 'faulty_generator' ? 265 : 195,
        prop.kind === 'faulty_generator' ? '#38bdf8' : '#fbbf24',
        shooterId,
      );
      if (isPlayerShot) {
        this.audio.play('noiseRipple', 0.55);
      }
      this.spawnFloat(
        prop.x,
        prop.y - 22,
        prop.kind === 'faulty_generator' ? `SHORTED! +$${prop.cashReward}` : `LOOT! +$${prop.cashReward}`,
        prop.kind === 'faulty_generator' ? '#7dd3fc' : '#fde047',
      );
      return true;
    }
    return false;
  }

  applyDamageToZombie(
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
    if (shooterId && shooterId === this.getPlayerSurvivor()?.id) {
      this.stats.dmg += dealt;
    }

    const isRaid = this.raidZombies.has(z.id);
    if (kbX !== 0 || kbY !== 0) {
      const kbFactor = isBrute ? (damageSource === 'gun' ? 0.55 : 0.25) : 0.65;
      this.nav.moveWithCollision(z, kbX * kbFactor, kbY * kbFactor, this.rooms, isRaid);
      if (!isRaid && z.y > -14) z.y = -14;
    }
    const sparkCol = isBrute
      ? damageSource === 'gun'
        ? '#fde047'
        : '#94a3b8'
      : isRaid
        ? '#f97316'
        : '#84cc16';
    this.spawnParticles(z.x, z.y - 8, sparkCol, isBrute && damageSource === 'gun' ? 5 : 3, 76);

    if (z.hp <= 0) {
      z.alive = false;
      this.raidZombies.delete(z.id);
      const shooter = shooterId ? this.survivors.find((s) => s.id === shooterId && s.alive) : null;
      if (shooter) {
        shooter.cash += Config.WOODS_ZOMBIE_KILL_CASH;
        shooter.carriedLoot += Config.WOODS_ZOMBIE_KILL_CASH;
        if (shooter.isPlayer) {
          this.stats.cash += Config.WOODS_ZOMBIE_KILL_CASH;
          this.audio.play('cash');
        }
      }

      // Drop small Cash & Soul Shard geometric pickups on death (capped cleanly for mobile 60 FPS)
      if (this.forestPickups.length < FOREST_PICKUPS_MAX_ACTIVE) {
        const cashDropAmt = isRaid
          ? rollIntInclusive(18, 28, Math.random)
          : rollIntInclusive(10, 16, Math.random);
        const a1 = Math.random() * 6.283;
        this.forestPickups.push({
          id: this.nextWoodsEntityId++,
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
        this.forestPickups.length < FOREST_PICKUPS_MAX_ACTIVE &&
        (isRaid || Math.random() < 0.45)
      ) {
        const ssDropAmt = isRaid
          ? rollIntInclusive(2, 4, Math.random)
          : rollIntInclusive(1, 2, Math.random);
        const a2 = Math.random() * 6.283;
        this.forestPickups.push({
          id: this.nextWoodsEntityId++,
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

      this.spawnParticles(z.x, z.y - 6, isRaid ? '#fb7185' : '#bef264', 10, 95);
      this.spawnFloat(z.x, z.y - 24, `+$${Config.WOODS_ZOMBIE_KILL_CASH}`, '#fde047');
    }
    return dealt;
  }

  /**
   * Centralized damage intake for the Monster.
   * Guarantees ALL damage from player Turrets, Traps, and Shotgun accurately increments stats.dmg.
   */
  applyDamageToMonster(
    amount: number,
    fromPlayer: boolean,
    opts?: {
      knockbackX?: number;
      knockbackY?: number;
      particleCol?: string;
      fromFirearm?: boolean;
      fromTurretOrGun?: boolean;
    },
  ): number {
    const m = this.monster;
    if (!m || m.hp <= 0 || amount <= 0) return 0;

    const turretGunAdjusted = opts?.fromTurretOrGun
      ? amount * this.monsterScaling.turretDamageTakenMult
      : amount;
    const firearmAdjusted = opts?.fromFirearm
      ? turretGunAdjusted * this.monsterSkillEngine.getFirearmDamageMultiplier()
      : turretGunAdjusted;
    // Account-scaled siege armor (0% at Lv.1-4 so early turrets hit at full power; up to 12% at Lv.30)
    const siegeArmorMult =
      (m.siegeArmorT ?? 0) > 0 && (opts?.fromTurretOrGun || opts?.fromFirearm)
        ? 1 - this.monsterScaling.siegeArmorDr
        : 1;
    let scaledAmount = firearmAdjusted * siegeArmorMult;

    // Bot-vs-Boss Protection: AI Survivor bot turrets & weapons may REPEL the Monster to defend their rooms,
    // NEVER melt or assassinate it off-screen! Human Player is always the decisive killer.
    let dealt: number;
    if (!fromPlayer && !m.isPlayer) {
      scaledAmount *= Config.BOT_MONSTER_DMG_MULT;
      const botFloorHp = Math.max(1, Math.ceil(m.maxHp * Config.BOT_MONSTER_NONLETHAL_FLOOR_PCT));
      if (m.hp <= botFloorHp) {
        m.hitT = Math.max(m.hitT, 0.1);
        return 0;
      }
      dealt = Math.min(m.hp - botFloorHp, scaledAmount);
    } else {
      dealt = Math.min(m.hp, scaledAmount);
    }

    m.hp = Math.max(0, m.hp - dealt);
    m.hitT = 0.14;
    m.outOfCombatT = 0;
    this.hellZone.markMonsterCombat();
    this.monsterRaceEngine.onMonsterDamaged(m, this.monsterRaceHooks);

    // Check major Monster HP damage thresholds (75%, 50%, 25%) -> drop one-time Cash/Emerald spoils!
    this.checkMonsterHpThresholdSpoils(m);

    if (fromPlayer && this.playerRole === 'survivor') {
      this.stats.dmg += dealt;
      if (opts?.fromFirearm) {
        for (let ri = 0; ri < this.rooms.length; ri++) {
          const rm = this.rooms[ri];
          if (!rm.ownerId || rm.doorBroken || rm.isRuined) continue;
          let isBotRoom = false;
          for (let si = 0; si < this.survivors.length; si++) {
            const sv = this.survivors[si];
            if (sv.id === rm.ownerId && sv.alive && !sv.isPlayer) {
              isBotRoom = true;
              break;
            }
          }
          if (!isBotRoom) continue;
          const sosHot = (rm.sosActiveT ?? 0) > 0 || (rm.sosLastAttackedT ?? 0) > 0;
          if (sosHot && this.distanceToDoorBox(rm, m.x, m.y) <= 175) {
            rm.sosPlayerShotMonsterT = 5.5;
          }
        }
      }
    }

    if (
      opts &&
      !this.monsterSkillEngine.isKnockbackImmune() &&
      !this.monsterRaceEngine.isKnockbackImmune() &&
      ((opts.knockbackX ?? 0) !== 0 || (opts.knockbackY ?? 0) !== 0)
    ) {
      const rawKx = Number.isFinite(opts.knockbackX) ? (opts.knockbackX ?? 0) : 0;
      const rawKy = Number.isFinite(opts.knockbackY) ? (opts.knockbackY ?? 0) : 0;
      const rawMag = Math.hypot(rawKx, rawKy);
      if (rawMag > 0.001) {
        const cappedMag = Math.min(15, rawMag, Math.max(0, 16 - this.monsterKnockbackAccum));
        if (cappedMag > 0.05) {
          this.monsterKnockbackAccum += cappedMag;
          this.nav.moveWithCollision(
            m,
            (rawKx / rawMag) * cappedMag,
            (rawKy / rawMag) * cappedMag,
            this.rooms,
            true,
          );
        }
      }
    }

    if (opts?.particleCol) {
      this.spawnParticles(m.x, m.y - 12, opts.particleCol, 3, 75);
    }
    return dealt;
  }

  /**
   * Drops collectible Cash & Emerald spoils near the fight whenever the Monster crosses
   * major HP thresholds (75%, 50%, 25%). Tracked via one-time bitmask so healing never farms infinite drops.
   */
  private checkMonsterHpThresholdSpoils(m: Monster): void {
    if (m.maxHp <= 0) return;
    const pct = m.hp / m.maxHp;
    let mask = m.hpSpoilsCrossedMask ?? 0;

    const dropSpoils = (cashCount: number, cashMin: number, cashMax: number, dropEmerald: boolean, label: string) => {
      const baseAng = Math.random() * Math.PI * 2;
      const totalDrops = cashCount + (dropEmerald ? 1 : 0);
      let idx = 0;
      for (let i = 0; i < cashCount; i++) {
        if (this.forestPickups.length >= FOREST_PICKUPS_MAX_ACTIVE) break;
        const ang = baseAng + (idx / totalDrops) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const spd = 92 + Math.random() * 44;
        const amt = rollIntInclusive(cashMin, cashMax, Math.random);
        this.forestPickups.push({
          id: this.nextWoodsEntityId++,
          x: m.x,
          y: m.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          kind: 'cash',
          amount: amt,
          zone: 1,
          collectDelay: 0.24,
          collected: false,
        });
        idx++;
      }
      if (dropEmerald && this.forestPickups.length < FOREST_PICKUPS_MAX_ACTIVE) {
        const ang = baseAng + (idx / totalDrops) * Math.PI * 2;
        const spd = 108 + Math.random() * 38;
        this.forestPickups.push({
          id: this.nextWoodsEntityId++,
          x: m.x,
          y: m.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          kind: 'emerald',
          amount: 1,
          zone: 2,
          collectDelay: 0.24,
          collected: false,
        });
      }
      this.audio.play('spoilDrop', 0.85);
      this.spawnParticles(m.x, m.y - 8, dropEmerald ? '#34d399' : '#fde047', 10, 105);
      this.spawnFloat(m.x, m.y - 34, label, dropEmerald ? '#34d399' : '#fde047');
    };

    if (pct <= 0.75 && (mask & 1) === 0) {
      mask |= 1;
      dropSpoils(2, 22, 30, false, 'SPOILS DROPPED!');
    }
    if (pct <= 0.5 && (mask & 2) === 0) {
      mask |= 2;
      dropSpoils(2, 28, 38, true, 'EMERALD SPOILS!');
    }
    if (pct <= 0.25 && (mask & 4) === 0) {
      mask |= 4;
      dropSpoils(2, 36, 48, true, 'CRITICAL SPOILS!');
    }
    m.hpSpoilsCrossedMask = mask;
  }

  private spawnMonsterBloodDrop(x: number, y: number): void {
    const drop = this.monsterBloodPool[this.monsterBloodCursor];
    this.monsterBloodCursor = (this.monsterBloodCursor + 1) % this.monsterBloodPool.length;
    drop.active = true;
    drop.x = x + (Math.random() - 0.5) * 10;
    drop.y = y + 4 + (Math.random() - 0.5) * 8;
    drop.r = 4.2 + Math.random() * 3.2;
    drop.maxLife = 12.5;
    drop.life = 12.5;
    drop.seed = Math.random() * 6.283;
  }

  private monsterCmd(cmd: GameCommand): void {
    const m = this.monster;
    if (!m || m.hp <= 0) return;

    if (cmd.type === 'moveVec') {
      m.vx = cmd.dx;
      m.vy = cmd.dy;
      if (Math.abs(cmd.dx) > 0.1) m.facing = cmd.dx > 0 ? 1 : -1;
    } else if (cmd.type === 'monsterAwareness') {
      const prevState = m.awarenessState ?? 'PATROL';
      const prevWounded = Boolean(m.woundedEscapeActive);
      m.awarenessState = cmd.awarenessState;
      m.visionAngle = cmd.visionAngle;
      m.visionRange = cmd.visionRange;
      m.visionHalfAngle = cmd.visionHalfAngle;
      m.woundedEscapeActive = cmd.woundedEscapeActive;
      m.playerTargetCooldownT = cmd.playerTargetCooldownT;
      m.investigateX = cmd.investigateX;
      m.investigateY = cmd.investigateY;
      if (cmd.directorSpeedMult !== undefined) {
        m.directorSpeedMult = cmd.directorSpeedMult;
      }
      if (cmd.directorSurge !== undefined) {
        m.directorSurge = cmd.directorSurge;
      }
      if (cmd.directorLootLuck !== undefined) {
        this.directorLootLuck = Math.max(0, Math.min(1, cmd.directorLootLuck));
      }

      const prox = Math.max(0.32, this.getMonsterThreatProximity());
      if (cmd.awarenessState === 'CHASE') {
        if (prevState !== 'CHASE') {
          m.hunterChaseActive = true;
          m.alertFlashT = 0.65;
          m.roarT = Math.max(m.roarT, 0.42);
          this.audio.play('monsterAlert', prox);
          this.shake = Math.max(this.shake, 4.5);
          this.shockwaves.push({
            x: m.x,
            y: m.y,
            r: 12,
            maxR: 110,
            col: '#e11d48',
            a: 0.85,
          });
          if (cmd.spottedPlayer) {
            this.onEventFeed?.('SPOTTED IN MONSTER VISION — BREAK LINE OF SIGHT!', 'danger');
          }
        }
      } else {
        m.hunterChaseActive = false;
        if (cmd.awarenessState === 'INVESTIGATE' && prevState === 'PATROL') {
          m.alertFlashT = 0.5;
          this.audio.play('monsterInvestigate', prox);
        }
      }

      if (cmd.woundedEscapeActive && !prevWounded) {
        this.audio.play('monsterWounded', Math.max(0.45, prox));
        this.spawnFloat(m.x, m.y - 36, 'WOUNDED — RETREATING!', '#f43f5e');
        if (!this.monsterWoundedBannerSent) {
          this.monsterWoundedBannerSent = true;
          this.onEventFeed?.(
            'Monster is WOUNDED and limping toward the Hell Zone — hunt it down!',
            'warn',
          );
        }
      } else if (!cmd.woundedEscapeActive && prevWounded) {
        this.monsterWoundedBannerSent = false;
      }
    } else if (cmd.type === 'attack') {
      this.monsterTryAttack(true);
    } else if (cmd.type === 'dodge') {
      this.triggerMonsterDodge(m);
    } else if (cmd.type === 'hiss') {
      if (
        !m.isPlayer &&
        !m.hunterChaseActive &&
        this.bloodBait.roomId !== null &&
        this.bloodBait.timer > 0
      ) {
        return;
      }
      m.roarT = 0.38;
      const prox = m.isPlayer ? 0.9 : Math.max(0.28, this.getMonsterThreatProximity());
      this.audio.play('roar', prox);
      this.spawnParticles(m.x, m.y - 14, '#f43f5e', 7, 88);
      this.spawnFloat(m.x, m.y - 34, 'HISS!', '#fb7185');
      this.onEventFeed?.(`${m.name} hissed and broke off the assault!`, 'info');
    } else if (cmd.type === 'useSkill' && this.phase !== 'PREP') {
      if (cmd.skill === 'roar' && m.skills.roar.cd <= 0) {
        m.skills.roar.cd = Config.SKILLS.roar.cd;
        m.roarT = 0.55;
        this.audio.play('roar');
        this.shake = 10;
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
        this.shockwaves.push({
          x: m.x,
          y: m.y,
          r: 14,
          maxR: Config.SKILLS.roar.r,
          col: '#f43f5e',
          a: 0.92,
        });
        let stunnedCount = 0;
        let blockedAnyRoom = false;
        for (const rm of this.rooms) {
          const braced = Boolean(rm.doorBraceArmed || (rm.doorBraceFlash ?? 0) > 0);
          let roomBlocked = false;
          for (const sl of rm.slots) {
            if (
              sl.building &&
              (sl.building.kind === 'turret' || sl.building.kind === 'frost') &&
              Math.hypot(sl.x - m.x, sl.y - m.y) <= Config.SKILLS.roar.r
            ) {
              if (braced) {
                roomBlocked = true;
              } else {
                sl.building.stun = Config.SKILLS.roar.stun;
                stunnedCount++;
              }
            }
          }
          if (roomBlocked) {
            blockedAnyRoom = true;
            this.spawnParticles(rm.door.x, rm.door.y - 8, '#38bdf8', 10, 95);
            this.spawnFloat(rm.door.x, rm.door.y - 26, 'BRACED! STUN BLOCKED', '#38bdf8');
          }
        }
        if (stunnedCount > 0 || !blockedAnyRoom) {
          this.spawnFloat(m.x, m.y - 34, 'ROAR! TURRETS STUNNED', '#fb7185');
        }
      } else if (cmd.skill === 'frenzy' && m.skills.frenzy.cd <= 0) {
        m.skills.frenzy.cd = Config.SKILLS.frenzy.cd;
        m.skills.frenzy.act = Config.SKILLS.frenzy.dur;
        this.audio.play('roar');
        this.shake = 6;
        this.spawnFloat(m.x, m.y - 34, 'FRENZY 2X SPEED!', '#fb923c');
      } else if (cmd.skill === 'dash' && m.skills.dash.cd <= 0) {
        m.skills.dash.cd = Config.SKILLS.dash.cd;
        m.skills.dash.act = Config.SKILLS.dash.dur;
        const heal = Math.round(m.maxHp * Config.SKILLS.dash.heal);
        m.hp = Math.min(m.maxHp, m.hp + heal);
        this.audio.play('click');
        this.spawnFloat(m.x, m.y - 34, `DASH +${heal} HP`, '#c084fc');
      }
    } else if (cmd.type === 'monsterBlackout' && this.phase !== 'PREP') {
      this.triggerMonsterBlackout();
    } else if (cmd.type === 'monsterPhantomStep' && this.phase !== 'PREP') {
      this.triggerMonsterPhantomStep();
    } else if (cmd.type === 'selectMonsterEvo') {
      if (!this.monsterEvoOffer.resolved && this.monsterEvoOffer.options.includes(cmd.evoId)) {
        this.applyMonsterEvolutionPick(cmd.evoId);
      }
    }
  }

  private applyMonsterEvolutionPick(evoId: MonsterEvoId): void {
    const m = this.monster;
    if (!m) return;
    if (!m.evolutions.includes(evoId)) {
      m.evolutions.push(evoId);
    }
    this.monsterEvoOffer.resolved = true;
    this.monsterEvoOffer.timer = 0;

    const labels: Record<MonsterEvoId, string> = {
      emp_roar: 'EMP ROAR',
      trap_stalker: 'TRAP STALKER',
      siege_breaker: 'SIEGE BREAKER',
      phantom_step: 'PHANTOM STEP',
    };
    this.audio.play('click');
    this.spawnParticles(m.x, m.y - 14, '#f43f5e', 14, 110);
    this.spawnFloat(m.x, m.y - 46, `EVO: ${labels[evoId]}!`, '#f43f5e');
    this.onEventFeed?.(`${m.name} unlocked ${labels[evoId]}!`, 'danger');
  }

  private triggerMonsterPhantomStep(): void {
    const m = this.monster;
    if (!m || m.hp <= 0 || this.phase === 'PREP') return;
    if (!m.evolutions.includes('phantom_step')) return;
    if (m.phantomStepCd > 0 || m.phantomStepT > 0) return;

    m.phantomStepT = 3.0;
    m.phantomStepCd = 22.0;
    this.audio.play('roar', m.isPlayer ? 0.9 : 0.7);
    this.shockwaves.push({
      x: m.x,
      y: m.y,
      r: 12,
      maxR: 130,
      col: '#c084fc',
      a: 0.9,
    });
    this.spawnParticles(m.x, m.y - 14, '#c084fc', 14, 115);
    this.spawnFloat(m.x, m.y - 38, 'PHANTOM STEP! 3s', '#c084fc');
    this.onEventFeed?.(`${m.name} phased into PHANTOM STEP (Turret Immune 3s)!`, 'danger');
  }

  private triggerMonsterBlackout(): void {
    const m = this.monster;
    if (!m || m.hp <= 0 || this.phase === 'PREP') return;
    if (m.blackoutCd > 0 || m.blackoutT > 0) return;

    m.blackoutT = 10;
    m.blackoutCd = 35;
    m.roarT = Math.max(m.roarT, 0.45);
    if (m.evolutions.includes('emp_roar')) {
      for (let ri = 0; ri < this.rooms.length; ri++) {
        const rm = this.rooms[ri];
        for (let si = 0; si < rm.slots.length; si++) {
          const b = rm.slots[si].building;
          if (b && b.kind === 'turret') {
            b.stun = Math.max(b.stun, 4.0);
          }
        }
      }
      this.spawnFloat(m.x, m.y - 54, 'EMP ROAR! TURRETS DISABLED 4s', '#38bdf8');
    }
    this.audio.play('roar', m.isPlayer ? 1.0 : 0.85);
    this.shake = Math.max(this.shake, 7.5);
    this.shockwaves.push({
      x: m.x,
      y: m.y,
      r: 18,
      maxR: 220,
      col: '#7c3aed',
      a: 0.9,
    });
    this.spawnFloat(m.x, m.y - 38, 'BLACKOUT SHROUD! 10s', '#c084fc');
    this.onBanner?.('BLACKOUT SHROUD — LIGHTS OUT!', 'night');
    this.onEventFeed?.(`${m.name} unleashed BLACKOUT SHROUD (10s)!`, 'danger');
  }

  private eliminateSurvivor(s: Survivor, deathMessage: string): void {
    if (!s.alive) return;
    s.alive = false;
    s.state = 'DEAD';

    const rm = s.roomId !== null ? this.rooms[s.roomId] : null;
    const dropInsideRoom = Boolean(rm && (this.inRoom(s.x, s.y, rm) || rm.doorBroken));
    const dropX = dropInsideRoom && rm ? rm.x + rm.w * 0.5 : s.x;
    const dropY = dropInsideRoom && rm ? rm.y + rm.h * 0.5 : s.y;
    let scrapCash = 0;
    if (!s.isPlayer && rm) {
      rm.isRuined = true;
      rm.doorBroken = true;
      rm.doorHp = 0;
      rm.doorOpenAmt = 1;
      rm.sosActiveT = 0;
      rm.sosLastAttackedT = 0;
      rm.sosPlayerShotMonsterT = 0;
      rm.doorBraceWarnT = 0;
      rm.doorBraceArmed = false;
      rm.powerCutT = 0;
      for (let si = 0; si < rm.slots.length; si++) {
        const sl = rm.slots[si];
        if (sl.building) {
          scrapCash += Math.max(12, Math.round(getSellRefund(sl.building.kind, sl.building.lv) * 0.45));
          sl.building = null;
        }
      }
    }
    const spillCash = Math.max(40, Math.floor(s.cash)) + scrapCash;
    const spillEmeralds = Math.max(0, Math.floor(s.emeralds));
    s.cash = 0;
    s.emeralds = 0;

    if (!s.isPlayer && rm) {
      const pileOffsets: Array<[number, number]> = [
        [rm.x + rm.w * 0.3, rm.y + rm.h * 0.36],
        [rm.x + rm.w * 0.68, rm.y + rm.h * 0.52],
        [rm.x + rm.w * 0.44, rm.y + rm.h * 0.72],
      ];
      const basePerPile = Math.max(15, Math.floor(spillCash / pileOffsets.length));
      const rem = Math.max(0, spillCash - basePerPile * pileOffsets.length);
      for (let pi = 0; pi < pileOffsets.length; pi++) {
        const [px, py] = pileOffsets[pi];
        this.ruinLoot.push({
          id: this.nextRuinLootId++,
          x: px,
          y: py,
          cash: basePerPile + (pi === 0 ? rem : 0),
          emeralds: 0,
        });
      }
      this.spawnParticles(rm.x + rm.w * 0.5, rm.y + rm.h * 0.5, '#facc15', 14, 115);
      this.onEventFeed?.(`${s.name}'s room fell into a LOOTABLE RUIN!`, 'warn');
    } else {
      this.ruinLoot.push({
        id: this.nextRuinLootId++,
        x: dropX,
        y: dropY,
        cash: spillCash,
        emeralds: 0,
      });
    }

    // PUBG-Style Death Loot Drop: spill 100% of carried & staked Emeralds onto the ground
    if (spillEmeralds > 0) {
      const gemCount = Math.min(12, spillEmeralds);
      const basePerGem = Math.floor(spillEmeralds / gemCount);
      const remainder = spillEmeralds - basePerGem * gemCount;
      const baseAng = Math.random() * 6.283185;
      for (let g = 0; g < gemCount; g++) {
        const ang = baseAng + (g / gemCount) * 6.283185 + (Math.random() - 0.5) * 0.3;
        const spd = 72 + Math.random() * 44;
        const amt = basePerGem + (g < remainder ? 1 : 0);
        this.deathEmeralds.push({
          id: this.nextWoodsEntityId++,
          x: s.x,
          y: s.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          amount: amt,
          collectDelay: 0.24,
        });
      }
      this.spawnParticles(s.x, s.y, '#10b981', 12, 105);
      this.spawnFloat(s.x, s.y - 26, `DROPPED ${spillEmeralds} EMERALDS!`, '#34d399');
    }

    const m = this.monster;
    if (m && m.hp > 0) {
      m.killCount = (m.killCount ?? 0) + 1;
      m.evolutionStage += 1;
      m.scale = Number((1 + m.evolutionStage * 0.08).toFixed(4));

      // Meaningful Monster Growth from eliminating Survivors (permanent HP/damage boost + major XP surge + modest heal)
      const boostedMaxHp = this.getScaledMonsterLevelHp(m.lv);
      const scaledMaxHp = this.monsterSkillEngine.applyMonsterLevelMaxHp(m, boostedMaxHp);
      const baseCfg = Config.MONSTERS[Math.min(m.lv, Config.MONSTERS.length - 1)];
      const killDmgMult = 1 + m.killCount * Config.MONSTER_BOT_KILL_DMG_BONUS_PCT;
      m.dmg = Math.max(12, Math.round(baseCfg.dmg * this.monsterScaling.dmgMult * killDmgMult));
      m.hp = Math.min(scaledMaxHp, m.hp + Math.round(scaledMaxHp * Config.MONSTER_BOT_KILL_HEAL_PCT));
      this.addMonsterXp(Config.MONSTER_BOT_KILL_XP);

      this.shockwaves.push({
        x: m.x,
        y: m.y,
        r: 10,
        maxR: 84,
        col: '#f43f5e',
        a: 0.9,
      });
      this.spawnFloat(m.x, m.y - 42, `DEVOUR! STAGE ${m.evolutionStage} (+POWER)`, '#f43f5e');
      this.onEventFeed?.(
        `${m.name} eliminated ${s.name} and grew stronger (Lv.${m.lv + 1})!`,
        'danger',
      );

      if (m.evolutionStage === 1 || m.evolutionStage === 2) {
        if (!this.monsterEvoOffer.resolved && this.monsterEvoOffer.options.length > 0) {
          const prevPick =
            this.monsterEvoOffer.options[Math.random() < 0.5 ? 0 : 1] ??
            this.monsterEvoOffer.options[0];
          this.applyMonsterEvolutionPick(prevPick);
        }
        const tier: 1 | 2 = m.evolutionStage === 1 ? 1 : 2;
        const opts = tier === 1 ? TIER1_EVOS : TIER2_EVOS;
        if (m.isPlayer) {
          this.monsterEvoOffer = {
            tier,
            options: [opts[0], opts[1]],
            timer: 4.0,
            resolved: false,
          };
        } else {
          const pick = opts[Math.random() < 0.5 ? 0 : 1];
          this.applyMonsterEvolutionPick(pick);
        }
      }
    }

    if (s.isPlayer) {
      this.endMatch('monster', deathMessage);
    }
  }

  /**
   * Exact point-to-AABB distance against a room's 2-tile vertical door hitbox
   * (40px wide × 80px tall centered at rm.door.x, rm.door.y).
   * Eliminates corner/vertical-offset blind spots on the bottom two doors.
   */
  distanceToDoorBox(rm: Room, x: number, y: number): number {
    const halfW = Config.TILE * 0.5;
    const halfH = Config.TILE;
    const dx = Math.max(0, Math.abs(x - rm.door.x) - halfW);
    const dy = Math.max(0, Math.abs(y - rm.door.y) - halfH);
    return Math.hypot(dx, dy);
  }

  /**
   * Strict front-of-door alignment check for Monster & Raid Zombie door attacks:
   * - Strictly on the exterior corridor side of that room's door
   * - Vertically aligned within the door opening (±20px by default)
   * - Close to the exterior door-attack position (rm.door.outX)
   */
  isAlignedInFrontOfDoor(
    rm: Room,
    x: number,
    y: number,
    radius: number,
    yTol = 20,
    xReachExtra = 16,
  ): boolean {
    const exteriorSide =
      rm.side === 'left' ? x >= rm.door.x + 12 : x <= rm.door.x - 12;
    if (!exteriorSide) return false;
    if (Math.abs(y - rm.door.y) > yTol) return false;
    if (Math.abs(x - rm.door.outX) > radius + xReachExtra) return false;
    return true;
  }

  /**
   * Forgiving tap/upgrade hitbox for any room's 2-tile door (+15px margin on all sides).
   */
  isPointInDoorInteractBox(rm: Room, wx: number, wy: number): boolean {
    const halfW = Config.TILE * 0.5 + DOOR_HITBOX_SAFETY_MARGIN;
    const halfH = Config.TILE + DOOR_HITBOX_SAFETY_MARGIN;
    return Math.abs(wx - rm.door.x) <= halfW && Math.abs(wy - rm.door.y) <= halfH;
  }

  private triggerSurvivorDodge(s: Survivor): boolean {
    if (!s.alive || s.stunT > 0 || (s.dodgeCd ?? 0) > 0 || (s.dodgeT ?? 0) > 0) return false;
    if (s.isPlayer && s.isSleeping) return false;
    s.dodgeBufferT = 0;

    // Determine snappy dodge vector (movement input > away from nearest attacker > aimAngle)
    let dx = s.vx;
    let dy = s.vy;
    let mag = Math.hypot(dx, dy);
    if (mag < 0.15) {
      let threatX: number | null = null;
      let threatY: number | null = null;
      let bestDist = 140;
      const m = this.monster;
      if (m && m.hp > 0) {
        const md = Math.hypot(m.x - s.x, m.y - s.y);
        if (md < bestDist) {
          bestDist = md;
          threatX = m.x;
          threatY = m.y;
        }
      }
      for (let zi = 0; zi < this.zombies.length; zi++) {
        const z = this.zombies[zi];
        if (!z.alive) continue;
        const zd = Math.hypot(z.x - s.x, z.y - s.y);
        if (zd < bestDist) {
          bestDist = zd;
          threatX = z.x;
          threatY = z.y;
        }
      }
      if (threatX !== null && threatY !== null) {
        dx = s.x - threatX;
        dy = s.y - threatY;
        mag = Math.hypot(dx, dy);
      }
    }
    if (mag < 0.1) {
      dx = Math.cos(s.aimAngle);
      dy = Math.sin(s.aimAngle);
      mag = 1;
    }

    s.dodgeDirX = dx / mag;
    s.dodgeDirY = dy / mag;
    s.dodgeT = SURVIVOR_DODGE_DUR;
    s.dodgeIframeT = SURVIVOR_DODGE_IFRAMES;
    s.dodgeCd = SURVIVOR_DODGE_CD;
    s.dodgeMaxCd = SURVIVOR_DODGE_CD;
    s.isSleeping = false;
    s.path = [];
    s.claimRoomId = null;
    if (Math.abs(s.dodgeDirX) > 0.1) s.facing = s.dodgeDirX > 0 ? 1 : -1;
    s.aimAngle = Math.atan2(s.dodgeDirY, s.dodgeDirX);

    if (s.isPlayer) {
      this.audio.play('dodgeWhoosh', 0.9);
      if (!this.isSafelyInLockedRoom(s)) {
        this.emitNoiseRipple(s.x, s.y, 195, '#38bdf8', s.id);
      }
    }
    this.spawnParticles(s.x, s.y - 4, '#38bdf8', 7, 110);

    // Check imminent telegraph evasion -> immediate Perfect Dodge reward!
    let perfectThreatX: number | null = null;
    let perfectThreatY: number | null = null;
    const m = this.monster;
    if (
      m &&
      m.hp > 0 &&
      m.atkPhase === 'windup' &&
      (m.atkPhaseT ?? 1) <= 0.25 &&
      m.atkTargetType === 'survivor' &&
      Math.hypot(m.x - s.x, m.y - s.y) <= 78
    ) {
      perfectThreatX = m.x;
      perfectThreatY = m.y;
    } else {
      for (let zi = 0; zi < this.zombies.length; zi++) {
        const z = this.zombies[zi];
        if (
          z.alive &&
          z.atkPhase === 'windup' &&
          (z.atkPhaseT ?? 1) <= 0.26 &&
          Math.hypot(z.x - s.x, z.y - s.y) <= 60
        ) {
          perfectThreatX = z.x;
          perfectThreatY = z.y;
          break;
        }
      }
    }
    if (perfectThreatX !== null && perfectThreatY !== null && s.isPlayer) {
      this.triggerPerfectDodge('survivor', perfectThreatX, perfectThreatY);
    }
    return true;
  }

  private triggerMonsterDodge(m: Monster): void {
    if (m.hp <= 0 || this.phase === 'PREP' || m.stunT > 0 || (m.dodgeCd ?? 0) > 0 || (m.dodgeT ?? 0) > 0) {
      return;
    }

    let dx = m.vx;
    let dy = m.vy;
    let mag = Math.hypot(dx, dy);
    if (mag < 0.15) {
      // Sidestep perpendicular to facing or away from nearest Hell Demon
      const nearestThreat = this.hellZone.hasActiveTelegraphThreatening(m.x, m.y);
      if (nearestThreat) {
        dx = m.facing >= 0 ? -0.4 : 0.4;
        dy = Math.random() < 0.5 ? 0.92 : -0.92;
        mag = Math.hypot(dx, dy);
      } else {
        dx = m.facing >= 0 ? 1 : -1;
        dy = 0;
        mag = 1;
      }
    }

    m.dodgeDirX = dx / mag;
    m.dodgeDirY = dy / mag;
    m.dodgeT = MONSTER_DODGE_DUR;
    m.dodgeIframeT = MONSTER_DODGE_IFRAMES;
    m.dodgeCd = MONSTER_DODGE_CD;
    m.dodgeMaxCd = MONSTER_DODGE_CD;
    // Allow dodge-canceling a windup for responsive action-combat feel
    if (m.atkPhase === 'windup') {
      m.atkPhase = 'idle';
      m.atkPhaseT = 0;
      m.atkTargetType = null;
      m.atkTargetId = null;
    }
    if (Math.abs(m.dodgeDirX) > 0.1) m.facing = m.dodgeDirX > 0 ? 1 : -1;

    if (m.isPlayer) {
      this.audio.play('dodgeWhoosh', 1.0);
    }
    this.spawnParticles(m.x, m.y - 10, '#f43f5e', 9, 130);

    // Check imminent telegraph evasion (Hell Demon blade, turret lock-on, or incoming projectile)
    let perfectThreatX: number | null = null;
    let perfectThreatY: number | null = null;
    if (this.hellZone.tryClaimImminentTelegraphDodge(m.x, m.y)) {
      perfectThreatX = m.x + m.facing * 28;
      perfectThreatY = m.y;
    } else {
      for (let ri = 0; ri < this.rooms.length && perfectThreatX === null; ri++) {
        const rm = this.rooms[ri];
        for (let si = 0; si < rm.slots.length; si++) {
          const sl = rm.slots[si];
          const b = sl.building;
          if (
            b &&
            b.kind === 'turret' &&
            (b.lockT ?? 0) >= 0.22 &&
            Math.hypot((b.lockTx ?? -9999) - m.x, (b.lockTy ?? -9999) - (m.y - 12)) <= 48
          ) {
            b.lockT = 0; // Evaded lock-on breaks turret tracking briefly!
            perfectThreatX = sl.x;
            perfectThreatY = sl.y;
            break;
          }
        }
      }
      if (perfectThreatX === null) {
        for (let pi = 0; pi < this.projectiles.length; pi++) {
          const p = this.projectiles[pi];
          if (
            !this.crateTargetedProjectiles.has(p) &&
            !this.pvpTargetedProjectiles.has(p) &&
            p.targetZombieId === undefined &&
            Math.hypot(p.x - m.x, p.y - (m.y - 10)) <= 62
          ) {
            perfectThreatX = p.x;
            perfectThreatY = p.y;
            break;
          }
        }
      }
    }
    if (perfectThreatX !== null && perfectThreatY !== null && m.isPlayer) {
      this.triggerPerfectDodge('monster', perfectThreatX, perfectThreatY);
    }
  }

  private triggerPerfectDodge(role: 'survivor' | 'monster', threatX: number, threatY: number): void {
    const isPlayerActor =
      (role === 'survivor' && this.playerRole === 'survivor') ||
      (role === 'monster' && this.playerRole === 'monster');

    if (role === 'survivor') {
      const s = this.getPlayerSurvivor();
      if (!s || !s.alive || (s.perfectFlashT ?? 0) > 0.35) return;
      s.perfectBuffT = PERFECT_DODGE_BUFF_DUR;
      s.perfectFlashT = 0.65;
      s.dodgeCd = Math.min(s.dodgeCd ?? SURVIVOR_DODGE_CD, SURVIVOR_DODGE_CD * 0.5);
      s.shootCd = 0; // Instant counter-shot ready!
      this.shockwaves.push({
        x: s.x,
        y: s.y - 6,
        r: 10,
        maxR: 78,
        col: '#38bdf8',
        a: 0.95,
      });
      this.slashArcs.push({
        x: s.x,
        y: s.y - 8,
        ang: Math.atan2(threatY - s.y, threatX - s.x),
        life: 0.28,
        maxLife: 0.28,
        col: '#38bdf8',
        radius: 34,
        spread: 1.5,
        kind: 'perfect',
      });
      this.spawnParticles(s.x, s.y - 8, '#38bdf8', 14, 165);
      this.spawnParticles(s.x, s.y - 8, '#fde047', 8, 130);
      this.spawnFloat(s.x, s.y - 36, 'PERFECT DODGE!', '#38bdf8');
    } else {
      const m = this.monster;
      if (!m || m.hp <= 0 || (m.perfectFlashT ?? 0) > 0.35) return;
      m.perfectBuffT = PERFECT_DODGE_BUFF_DUR;
      m.perfectFlashT = 0.65;
      m.dodgeCd = Math.min(m.dodgeCd ?? MONSTER_DODGE_CD, MONSTER_DODGE_CD * 0.5);
      m.atkCd = 0; // Instant counter-claw ready!
      this.shockwaves.push({
        x: m.x,
        y: m.y - 10,
        r: 12,
        maxR: 92,
        col: '#fbbf24',
        a: 0.95,
      });
      this.slashArcs.push({
        x: m.x,
        y: m.y - 10,
        ang: Math.atan2(threatY - m.y, threatX - m.x),
        life: 0.28,
        maxLife: 0.28,
        col: '#fbbf24',
        radius: 42,
        spread: 1.55,
        kind: 'perfect',
      });
      this.spawnParticles(m.x, m.y - 10, '#fbbf24', 14, 175);
      this.spawnParticles(m.x, m.y - 10, '#38bdf8', 8, 145);
      this.spawnFloat(m.x, m.y - 42, 'PERFECT DODGE!', '#fde047');
    }

    if (isPlayerActor) {
      this.slowMoTimer = PERFECT_DODGE_SLOWMO_DUR;
      this.perfectDodgeFlash = 1.0;
      this.shake = Math.max(this.shake, 4.5);
      this.audio.play('perfectDodge', 1.0);
    }
  }

  /**
   * Phase 1 of Heavy Juggernaut Melee: initiates a coiled claw windup with locked heading,
   * anticipation glint, and audio snarl before resolving the thunderous cleave impact.
   */
  private monsterTryAttack(manual: boolean): void {
    const m = this.monster;
    if (!m || m.hp <= 0 || this.phase === 'PREP' || m.atkCd > 0) return;
    // Watchdog: never deadlock if atkPhaseT already drained
    if (m.atkPhase && m.atkPhase !== 'idle') {
      if ((m.atkPhaseT ?? 0) <= 0) {
        m.atkPhase = 'idle';
        m.atkPhaseT = 0;
        m.atkTargetType = null;
        m.atkTargetId = null;
      } else {
        return;
      }
    }

    const frenzy = m.skills.frenzy.act > 0;
    const doorWindupDur = frenzy ? 0.1 : MONSTER_WINDUP_DUR;
    const survivorWindupDur = frenzy ? 0.26 : MONSTER_SURVIVOR_WINDUP_DUR;

    // 1. Check vulnerable survivors in melee range (never hijack through closed doors!)
    let bestSurv: Survivor | null = null;
    let bestSurvDist = 58;
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (!s.alive) continue;
      const inSafeRoom = this.inOwnRoom(s) && s.roomId !== null && !this.rooms[s.roomId].doorBroken;
      if (inSafeRoom || (this.phase === 'DAY' && this.inOwnRoom(s))) continue;
      if (this.isSurvivorProtectedFromPoint(s, m.x, m.y)) continue;
      const sd = Math.hypot(s.x - m.x, s.y - m.y);
      if (sd <= bestSurvDist) {
        bestSurvDist = sd;
        bestSurv = s;
      }
    }
    if (bestSurv) {
      m.atkPhase = 'windup';
      m.atkWindupDur = survivorWindupDur;
      m.atkPhaseT = survivorWindupDur;
      m.atkHeading = Math.atan2(bestSurv.y - m.y, bestSurv.x - m.x);
      m.facing = bestSurv.x >= m.x ? 1 : -1;
      m.atkTargetType = 'survivor';
      m.atkTargetId = bestSurv.id;
      m.atkManual = manual;
      const prox = m.isPlayer ? 0.9 : Math.max(0.35, this.getMonsterThreatProximity());
      this.audio.play('clawWindup', prox);
      return;
    }

    // 1b. Check Hell Zone Demons in melee range (active in DAY and NIGHT)
    const baseCd = Config.MONSTERS[Math.min(m.lv, Config.MONSTERS.length - 1)].atkCd;
    const atkSlow = m.slowT > 0 ? Math.min(MONSTER_FROST_ATK_SLOW_CAP, m.slowPct) : 0;
    const slowMult = 1 / Math.max(0.75, 1 - atkSlow);
    const cd =
      (frenzy ? baseCd * 0.58 : baseCd) *
      slowMult *
      this.monsterSkillEngine.getAttackCooldownMultiplier() *
      this.monsterRaceEngine.getAttackCooldownMultiplier();
    const perfectBonus = (m.perfectBuffT ?? 0) > 0;
    const dmg = Math.round(
      m.dmg * (frenzy ? 1.25 : 1) * (perfectBonus ? PERFECT_DODGE_DMG_MULT : 1),
    );
    if (
      this.hellZone.tryMonsterAttackDemon(
        m,
        dmg,
        cd,
        this.hasMonsterSkill('infernal_feast'),
        this.hellZoneHooks,
      )
    ) {
      if (perfectBonus) {
        m.perfectBuffT = 0;
        this.spawnFloat(m.x, m.y - 40, 'COUNTER CRIT!', '#38bdf8');
      }
      m.outOfCombatT = 0;
      return;
    }

    // 2. Check ALL intact room doors during NIGHT using exact 2-tile Door AABB distance
    //    (Never skip unowned closed doors — nav.ts treats every intact door as physically solid!)
    if (this.phase === 'NIGHT') {
      const baitDoorFilter =
        !m.isPlayer &&
        !m.hunterChaseActive &&
        this.bloodBait.roomId !== null &&
        this.bloodBait.timer > 0
          ? this.bloodBait.roomId
          : null;
      let bestDoorRm: Room | null = null;
      let bestDoorDist = Number.POSITIVE_INFINITY;
      for (let ri = 0; ri < this.rooms.length; ri++) {
        const rm = this.rooms[ri];
        if (rm.doorBroken) continue;
        if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
          continue;
        }
        if (baitDoorFilter !== null && rm.id !== baitDoorFilter) continue;
        if (!this.isAlignedInFrontOfDoor(rm, m.x, m.y, m.radius)) continue;
        const dFront = Math.hypot(rm.door.outX - m.x, rm.door.outY - m.y);
        if (dFront < bestDoorDist) {
          bestDoorDist = dFront;
          bestDoorRm = rm;
        }
      }
      if (bestDoorRm) {
        const pSurv = this.getPlayerSurvivor();
        const isPlayerDoor = Boolean(pSurv && bestDoorRm.ownerId === pSurv.id);
        const targetDoorWindupDur = isPlayerDoor ? (frenzy ? 0.30 : 0.38) : doorWindupDur;
        m.atkPhase = 'windup';
        m.atkWindupDur = targetDoorWindupDur;
        m.atkPhaseT = targetDoorWindupDur;
        m.atkHeading = Math.atan2(bestDoorRm.door.y - m.y, bestDoorRm.door.x - m.x);
        m.facing = bestDoorRm.door.x >= m.x ? 1 : -1;
        m.atkTargetType = 'door';
        m.atkTargetId = bestDoorRm.id;
        m.atkManual = manual;
        m.siegeArmorT = Math.max(m.siegeArmorT ?? 0, 1.6);
        if (isPlayerDoor) {
          bestDoorRm.doorBraceWarnT = targetDoorWindupDur;
          bestDoorRm.doorBraceArmed = false;
          this.forceHudSync = true;
        } else if (bestDoorRm.ownerId !== null) {
          bestDoorRm.sosLastAttackedT = 5.0;
          if (bestDoorRm.doorHp / Math.max(1, bestDoorRm.doorMaxHp) <= 0.42) {
            bestDoorRm.sosActiveT = Math.max(bestDoorRm.sosActiveT ?? 0, 4.5);
          }
        }
        const prox = m.isPlayer ? 0.85 : Math.max(0.24, this.getMonsterThreatProximity());
        this.audio.play('clawWindup', prox);
        return;
      }
    } else if (manual && m.isPlayer) {
      this.spawnFloat(m.x, m.y - 30, 'DOORS LOCKED AT DAWN!', '#fde047');
    }
  }

  /**
   * Phase 2 of Heavy Juggernaut Melee: resolves the committed claw cleave impact after windup,
   * applying forward lunge momentum, scaled hit-stop (55-75ms), progressive door stress, and recoil.
   */
  private resolveMonsterCleave(): void {
    const m = this.monster;
    if (!m || m.hp <= 0) return;

    const frenzy = m.skills.frenzy.act > 0;
    const baseCd = Config.MONSTERS[Math.min(m.lv, Config.MONSTERS.length - 1)].atkCd;
    const atkSlow = m.slowT > 0 ? Math.min(MONSTER_FROST_ATK_SLOW_CAP, m.slowPct) : 0;
    const slowMult = 1 / Math.max(0.75, 1 - atkSlow);
    const cd =
      (frenzy ? baseCd * 0.58 : baseCd) *
      slowMult *
      this.monsterSkillEngine.getAttackCooldownMultiplier() *
      this.monsterRaceEngine.getAttackCooldownMultiplier();
    const dmg = Math.round(m.dmg * (frenzy ? 1.25 : 1));
    const heading = m.atkHeading ?? (m.facing >= 0 ? 0 : Math.PI);
    const dirX = Math.cos(heading);
    const dirY = Math.sin(heading);

    m.atkCd = cd;
    m.atkAnimT = 0.28;
    m.outOfCombatT = 0;

    // 1. Prioritize any vulnerable survivor within heavy cleave arc (respects closed doors & dodge i-frames!)
    let hitSurvivor: Survivor | null = null;
    if (m.atkTargetType === 'survivor' && typeof m.atkTargetId === 'string') {
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (s.id === m.atkTargetId && s.alive) {
          const inSafeRoom = this.inOwnRoom(s) && s.roomId !== null && !this.rooms[s.roomId].doorBroken;
          if (
            !inSafeRoom &&
            !(this.phase === 'DAY' && this.inOwnRoom(s)) &&
            !this.isSurvivorProtectedFromPoint(s, m.x, m.y) &&
            Math.hypot(s.x - m.x, s.y - m.y) <= 68
          ) {
            hitSurvivor = s;
          }
          break;
        }
      }
    }
    if (!hitSurvivor) {
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        const inSafeRoom = this.inOwnRoom(s) && s.roomId !== null && !this.rooms[s.roomId].doorBroken;
        if (
          inSafeRoom ||
          (this.phase === 'DAY' && this.inOwnRoom(s)) ||
          this.isSurvivorProtectedFromPoint(s, m.x, m.y)
        ) {
          continue;
        }
        if (Math.hypot(s.x - m.x, s.y - m.y) <= 60) {
          hitSurvivor = s;
          break;
        }
      }
    }

    if (hitSurvivor) {
      const s = hitSurvivor;
      m.facing = s.x >= m.x ? 1 : -1;
      const lDist = Math.max(1, Math.hypot(s.x - m.x, s.y - m.y));
      const sDirX = (s.x - m.x) / lDist;
      const sDirY = (s.y - m.y) / lDist;
      m.lungeX = sDirX * 22;
      m.lungeY = sDirY * 22;

      // Skill-based Timed Dodge I-Frame Check!
      if ((s.dodgeIframeT ?? 0) > 0) {
        this.slashArcs.push({
          x: s.x,
          y: s.y - 10,
          ang: Math.atan2(s.y - m.y, s.x - m.x),
          life: 0.24,
          maxLife: 0.24,
          kind: 'claw',
        });
        if (s.isPlayer) {
          this.triggerPerfectDodge('survivor', m.x, m.y);
        } else {
          this.spawnFloat(s.x, s.y - 26, 'EVADED!', '#38bdf8');
        }
        return;
      }

      if (lDist > 20) {
        this.nav.moveWithCollision(m, sDirX * 12, sDirY * 12, this.rooms, true);
      }
      const perfectEmpower = (m.perfectBuffT ?? 0) > 0;
      const counterMult = perfectEmpower ? PERFECT_DODGE_DMG_MULT : 1;
      if (perfectEmpower) {
        m.perfectBuffT = 0;
        this.spawnFloat(m.x, m.y - 40, 'COUNTER CRIT!', '#fde047');
      }
      const hitDmg = Math.round(
        dmg *
          counterMult *
          this.monsterRaceEngine.consumeFalseSkinStrikeMultiplier(m, this.monsterRaceHooks),
      );
      s.hp -= hitDmg;
      s.hitT = 0.3;
      // Weighted knockback impulse on survivor hit
      this.nav.moveWithCollision(s, sDirX * 16, sDirY * 16, this.rooms, false);
      this.monsterSkillEngine.applyMeleeLifesteal(m, hitDmg);
      this.monsterRaceEngine.onSurvivorHit();
      this.audio.play('bang', 1.05);
      this.shake = Math.max(this.shake, 7.2);
      this.shakeDirX = sDirX * 5.5;
      this.shakeDirY = sDirY * 5.5;
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.075);
      this.slashArcs.push({
        x: s.x,
        y: s.y - 10,
        ang: Math.atan2(s.y - m.y, s.x - m.x),
        life: 0.26,
        maxLife: 0.26,
        col: perfectEmpower ? '#fbbf24' : undefined,
        kind: perfectEmpower ? 'perfect' : 'claw',
      });
      this.spawnParticles(s.x, s.y, perfectEmpower ? '#fbbf24' : '#ef4444', 12, 125);
      this.spawnFloat(s.x, s.y - 24, `-${hitDmg}`, perfectEmpower ? '#fde047' : '#fb7185');
      this.addMonsterXp(Config.MONSTER_KILL_XP);
      if (m.isPlayer) this.stats.dmg += hitDmg;

      if (s.hp <= 0) {
        this.stats.kills++;
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.085);
        this.spawnFloat(s.x, s.y - 32, `${s.name} ELIMINATED!`, '#f43f5e');
        this.onEventFeed?.(`${s.name} was eliminated!`, 'danger');
        this.eliminateSurvivor(s, 'You were caught by the nightmare.');
      }
      return;
    }

    // 2. Resolve Door Cleave (NIGHT only) — strictly requires exterior front-of-door alignment
    if (this.phase === 'NIGHT') {
      let targetRm: Room | null = null;
      if (m.atkTargetType === 'door' && typeof m.atkTargetId === 'number') {
        const cand = this.rooms[m.atkTargetId];
        if (cand && !cand.doorBroken && this.isAlignedInFrontOfDoor(cand, m.x, m.y, m.radius, 24, 34)) {
          targetRm = cand;
        }
      }
      if (!targetRm) {
        let bestDist = Number.POSITIVE_INFINITY;
        for (let ri = 0; ri < this.rooms.length; ri++) {
          const rm = this.rooms[ri];
          if (rm.doorBroken) continue;
          if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
            continue;
          }
          if (!this.isAlignedInFrontOfDoor(rm, m.x, m.y, m.radius, 20, 22)) continue;
          const dFront = Math.hypot(rm.door.outX - m.x, rm.door.outY - m.y);
          if (dFront < bestDist) {
            bestDist = dFront;
            targetRm = rm;
          }
        }
      }

      if (targetRm) {
        const rm = targetRm;
        rm.doorBraceWarnT = 0;
        const braced = Boolean(rm.doorBraceArmed);
        rm.doorBraceArmed = false;

        m.facing = rm.door.x >= m.x ? 1 : -1;
        const dDist = Math.max(1, Math.hypot(rm.door.x - m.x, rm.door.y - m.y));
        const dDirX = (rm.door.x - m.x) / dDist;
        const dDirY = (rm.door.y - m.y) / dDist;
        m.lungeX = dDirX * (braced ? 10 : 24);
        m.lungeY = dDirY * (braced ? 10 : 24);
        m.siegeArmorT = braced ? 0 : 1.75;
        m.stuckTimer = 0;
        m.lastCheckX = m.x;
        m.lastCheckY = m.y;

        const perfectEmpower = (m.perfectBuffT ?? 0) > 0;
        const counterMult = perfectEmpower ? PERFECT_DODGE_DMG_MULT : 1;
        if (perfectEmpower) {
          m.perfectBuffT = 0;
          this.spawnFloat(rm.door.x, rm.door.y - 48, 'COUNTER SLAM!', '#fde047');
        }

        const ambushDoorMult = this.monsterRaceEngine.consumeFalseSkinStrikeMultiplier(
          m,
          this.monsterRaceHooks,
        );
        const doorStrike = this.monsterSkillEngine.rollDoorStrike(
          Math.round(dmg * ambushDoorMult * counterMult),
        );
        let actualDoorDmg = doorStrike.dmg;
        let siegeProc = false;
        if (m.evolutions.includes('siege_breaker')) {
          m.siegeHitCount += 1;
          if (m.siegeHitCount % 4 === 0) {
            actualDoorDmg *= 2;
            siegeProc = true;
          }
        }
        if (braced) {
          actualDoorDmg = Math.max(1, Math.round(actualDoorDmg * 0.5));
          rm.doorBraceFlash = 1.0;
          m.stunT = Math.max(m.stunT, 1.45);
          m.atkCd = Math.max(m.atkCd, 1.55);
          this.nav.moveWithCollision(m, -dDirX * 18, -dDirY * 18, this.rooms, true);
          this.audio.play('parryBrace', 1.0);
          this.shockwaves.push({
            x: rm.door.x,
            y: rm.door.y,
            r: 10,
            maxR: 72,
            col: '#38bdf8',
            a: 0.95,
          });
          this.spawnParticles(rm.door.x, rm.door.y, '#38bdf8', 14, 150);
          this.spawnFloat(rm.door.x, rm.door.y - 46, 'PARRY BRACE! -50% · STAGGERED!', '#38bdf8');
          this.forceHudSync = true;
        } else if (doorStrike.isCrit) {
          this.spawnFloat(rm.door.x, rm.door.y - 44, 'CRUSHING BLOW 2.5X!', '#fb923c');
        }

        const prevRatio = rm.doorHp / Math.max(1, rm.doorMaxHp);
        rm.doorHp = Math.max(0, rm.doorHp - actualDoorDmg);
        const nextRatio = rm.doorHp / Math.max(1, rm.doorMaxHp);
        // Suppress late-game stacked Repair Drone out-healing while door is actively besieged
        rm.doorSuppressedT = 2.5;
        this.monsterSkillEngine.applyMeleeLifesteal(m, actualDoorDmg);
        this.monsterRaceEngine.onMonsterDoorHit(rm, actualDoorDmg);
        rm.doorFlash = 1;
        rm.doorRecoil = 1;
        rm.doorStressPulse = 1;

        const pSurv = this.getPlayerSurvivor();
        let owner: Survivor | null = null;
        for (let si = 0; si < this.survivors.length; si++) {
          if (this.survivors[si].id === rm.ownerId) {
            owner = this.survivors[si];
            break;
          }
        }
        const ownerLabel = owner ? (owner.isPlayer ? 'YOUR' : `${owner.name}'s`) : `Room #${rm.id + 1}`;
        const isPlayerRoom = Boolean(pSurv && pSurv.roomId === rm.id);
        const distToPlayer = pSurv ? Math.hypot(rm.door.x - pSurv.x, rm.door.y - pSurv.y) : 0;
        const soundIntensity =
          m.isPlayer || isPlayerRoom
            ? 1.0
            : Math.max(0.22, 1 - distToPlayer / 680);

        // Directional recoil punch for both Monster player and room defender
        if (isPlayerRoom || m.isPlayer) {
          const punchAmp = siegeProc ? 9.5 : nextRatio < 0.3 ? 7.2 : 5.5;
          this.shakeDirX = dDirX * punchAmp;
          this.shakeDirY = dDirY * punchAmp;
          if (isPlayerRoom) this.doorThreatFlash = 1.0;
        }

        if (siegeProc) {
          this.defenderShakeT = 0.45;
          this.shake = Math.max(this.shake, isPlayerRoom || m.isPlayer ? 9.5 : 5.2);
          this.spawnFloat(rm.door.x, rm.door.y - 38, 'SIEGE BREAKER 2X!', '#f43f5e');
        } else {
          const stressShake = nextRatio < 0.25 ? 7.4 : nextRatio < 0.5 ? 6.4 : 5.6;
          this.shake = Math.max(
            this.shake,
            isPlayerRoom || m.isPlayer ? stressShake : distToPlayer < 360 ? 3.0 : 0,
          );
        }

        // Targeted 55ms hit-stop on heavy door slams (when player is Monster or defender)
        if (m.isPlayer || isPlayerRoom) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.055);
        }

        this.slashArcs.push({
          x: rm.door.x,
          y: rm.door.y,
          ang: Math.atan2(rm.door.y - m.y, rm.door.x - m.x),
          life: 0.26,
          maxLife: 0.26,
          col: braced ? '#38bdf8' : perfectEmpower ? '#fbbf24' : undefined,
          kind: braced || perfectEmpower ? 'perfect' : 'claw',
        });
        this.shockwaves.push({
          x: rm.door.x,
          y: rm.door.y,
          r: 8,
          maxR: nextRatio < 0.35 ? 48 : 34,
          col: nextRatio < 0.35 ? '#f43f5e' : '#fb923c',
          a: 0.72,
        });
        // Flying wood splinters or hot steel sparks scaled to fracture state
        const sparkCol = rm.doorLv >= 2 ? '#fde047' : '#d97706';
        this.spawnParticles(rm.door.x, rm.door.y, sparkCol, nextRatio < 0.5 ? 9 : 6, 120);
        this.spawnParticles(rm.door.x, rm.door.y, '#fb923c', 6, 95);
        if (nextRatio < 0.5) {
          this.spawnParticles(rm.door.x, rm.door.y, '#f43f5e', 4, 110);
        }
        this.spawnFloat(rm.door.x, rm.door.y - 24, `-${actualDoorDmg}`, braced ? '#38bdf8' : '#fda4af');
        this.addMonsterXp(Config.MONSTER_DOOR_XP);
        if (m.isPlayer) this.stats.dmg += actualDoorDmg;

        if (rm.doorHp <= 0) {
          rm.doorBroken = true;
          rm.sosActiveT = 0;
          rm.sosLastAttackedT = 0;
          rm.sosPlayerShotMonsterT = 0;
          rm.doorBraceWarnT = 0;
          rm.doorBraceArmed = false;
          if (m.isPlayer) {
            this.stats.doorsBreached += 1;
          }
          this.audio.play('breach', soundIntensity);
          this.shake = 13.5;
          if (isPlayerRoom) this.doorThreatFlash = 1.0;
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.075);
          this.shockwaves.push({
            x: rm.door.x,
            y: rm.door.y,
            r: 12,
            maxR: 92,
            col: '#f43f5e',
            a: 0.95,
          });
          this.spawnParticles(rm.door.x, rm.door.y, '#fbbf24', 18, 165);
          this.spawnParticles(rm.door.x, rm.door.y, '#f43f5e', 10, 145);
          this.spawnFloat(rm.door.x, rm.door.y - 32, 'DOOR BREACHED!', '#f43f5e');
          this.onEventFeed?.(`${ownerLabel} door was BREACHED!`, 'danger');
        } else {
          if (owner && !owner.isPlayer) {
            rm.sosLastAttackedT = 5.5;
            if (nextRatio <= 0.42) {
              rm.sosActiveT = Math.max(rm.sosActiveT ?? 0, 5.0);
            }
          }
          this.audio.play('bang', soundIntensity);
          // Strained metallic groan when crossing fracture thresholds or critically damaged
          if ((prevRatio >= 0.5 && nextRatio < 0.5) || (prevRatio >= 0.25 && nextRatio < 0.25) || nextRatio < 0.3) {
            this.audio.play('doorGroan', soundIntensity * 0.85);
          }
          if (this.doorFeedCd[rm.id] <= 0) {
            this.doorFeedCd[rm.id] = 4.5;
            this.onEventFeed?.(`${m.name} is attacking ${ownerLabel} door!`, 'warn');
          }
        }
        return;
      }
    }

    // Whiffed heavy cleave (target stepped away during windup): still show weighty lunge & slash arc
    m.lungeX = dirX * 14;
    m.lungeY = dirY * 14;
    this.nav.moveWithCollision(m, dirX * 10, dirY * 10, this.rooms, true);
    this.slashArcs.push({
      x: m.x + dirX * 26,
      y: m.y + dirY * 26,
      ang: heading,
      life: 0.2,
      maxLife: 0.2,
      kind: 'claw',
    });
  }

  private getMonsterNextLevelXp(lv: number): number {
    if (lv < 4) return Config.MONSTERS[lv].xp;
    if (lv === 4) return 500;
    if (lv === 5) return 580;
    if (lv === 6) return 680;
    return 9999;
  }

  private addMonsterXp(v: number): void {
    const m = this.monster;
    if (!m || m.lv >= 7) return;
    m.xp += v;
    let need = this.getMonsterNextLevelXp(m.lv);
    while (m.lv < 7 && m.xp >= need) {
      m.xp -= need;
      m.lv++;
      const cfg = Config.MONSTERS[Math.min(m.lv, Config.MONSTERS.length - 1)];
      const levelMaxHp = this.getScaledMonsterLevelHp(m.lv);
      // Never full-heal on evolution: raise max HP (preserving thick_hide) and grant flat +18% heal
      const scaledMaxHp = this.monsterSkillEngine.applyMonsterLevelMaxHp(m, levelMaxHp);
      m.hp = Math.min(scaledMaxHp, m.hp + Math.round(levelMaxHp * Config.MONSTER_EVOLVE_HEAL_PCT));
      const killDmgMult = 1 + (m.killCount ?? 0) * Config.MONSTER_BOT_KILL_DMG_BONUS_PCT;
      m.dmg = Math.max(12, Math.round(cfg.dmg * this.monsterScaling.dmgMult * killDmgMult));
      m.speed = cfg.spd;
      this.monsterSkillEngine.onMonsterLevelUp(m.lv + 1);
      this.audio.play('day');
      this.shockwaves.push({
        x: m.x,
        y: m.y,
        r: 10,
        maxR: 90,
        col: '#fb923c',
        a: 0.9,
      });
      this.spawnFloat(m.x, m.y - 38, `MONSTER LV.${m.lv + 1}!`, '#fb923c');
      this.onEventFeed?.(`Monster evolved to LV.${m.lv + 1}!`, 'danger');
      need = this.getMonsterNextLevelXp(m.lv);
    }
  }

  inRoom(x: number, y: number, r: Room): boolean {
    return x >= r.x + 6 && x <= r.x + r.w - 6 && y >= r.y + 6 && y <= r.y + r.h - 6;
  }

  inOwnRoom(s: Survivor): boolean {
    return s.roomId !== null && this.inRoom(s.x, s.y, this.rooms[s.roomId]);
  }

  isSafelyInLockedRoom(s: Survivor): boolean {
    if (!s.alive || s.roomId === null) return false;
    const r = this.rooms[s.roomId];
    return Boolean(r && !r.doorBroken && this.inRoom(s.x, s.y, r));
  }

  update(rawDt: number): void {
    const safeRawDt = Number.isFinite(rawDt) ? rawDt : 0.016;
    const dt = Math.min(Math.max(0, safeRawDt), Config.MAX_DT);
    if (this.mode === 'PAUSED') return;

    try {
      this.stepSimulation(dt);
    } catch (err) {
      console.error('[GameEngine.update] Recovered from runtime exception:', err);
    } finally {
      this.sanitizeWorldState();
    }
  }

  private sanitizeWorldState(): void {
    const m = this.monster;
    if (m) {
      if (!Number.isFinite(m.x)) m.x = Config.CENTER_X;
      if (!Number.isFinite(m.y)) m.y = Config.CENTER_Y;
      if (!Number.isFinite(m.vx)) m.vx = 0;
      if (!Number.isFinite(m.vy)) m.vy = 0;
      if (!Number.isFinite(m.lungeX)) m.lungeX = 0;
      if (!Number.isFinite(m.lungeY)) m.lungeY = 0;
      const fallbackMonsterHp = this.getScaledMonsterLevelHp(0);
      if (!Number.isFinite(m.hp)) m.hp = Math.max(1, m.maxHp || fallbackMonsterHp);
      if (!Number.isFinite(m.maxHp) || m.maxHp <= 0) m.maxHp = fallbackMonsterHp;
      if (!Number.isFinite(m.scale) || m.scale <= 0) m.scale = 1;
    }
    for (let i = 0; i < this.survivors.length; i++) {
      const s = this.survivors[i];
      if (!s) continue;
      if (!Number.isFinite(s.x)) s.x = Config.CENTER_X;
      if (!Number.isFinite(s.y)) s.y = Config.CENTER_Y;
      if (!Number.isFinite(s.vx)) s.vx = 0;
      if (!Number.isFinite(s.vy)) s.vy = 0;
      if (!Number.isFinite(s.aimAngle)) s.aimAngle = 0;
      if (!Number.isFinite(s.facingSmooth)) s.facingSmooth = s.facing || 1;
      if (!Number.isFinite(s.speedNorm)) s.speedNorm = 0;
      if (!Number.isFinite(s.hp)) s.hp = s.alive ? Math.max(1, s.maxHp || 100) : 0;
      if (!Number.isFinite(s.maxHp) || s.maxHp <= 0) s.maxHp = 100;
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (
        !p ||
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        !Number.isFinite(p.tx) ||
        !Number.isFinite(p.ty)
      ) {
        this.projectiles.splice(i, 1);
      }
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      if (!w || !Number.isFinite(w.x) || !Number.isFinite(w.y) || !Number.isFinite(w.r)) {
        this.shockwaves.splice(i, 1);
      } else if (w.r < 0.5) {
        w.r = 0.5;
      }
    }
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      if (!z || !Number.isFinite(z.x) || !Number.isFinite(z.y)) {
        this.zombies.splice(i, 1);
      }
    }
  }

  private stepSimulation(dt: number): void {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);
    this.shakeDirX *= Math.exp(-14 * dt);
    this.shakeDirY *= Math.exp(-14 * dt);
    if (this.doorThreatFlash > 0) this.doorThreatFlash = Math.max(0, this.doorThreatFlash - dt * 2.1);
    for (let i = 0; i < this.doorFeedCd.length; i++) {
      if (this.doorFeedCd[i] > 0) this.doorFeedCd[i] = Math.max(0, this.doorFeedCd[i] - dt);
    }

    if (this.nightfallAlert) {
      this.nightfallAlert.timer -= dt;
      this.nightfallAlert.flash = Math.max(0, this.nightfallAlert.flash - dt * 2.2);
      if (this.nightfallAlert.timer <= 0) {
        this.nightfallAlert = null;
      }
    }

    this.updateFX(dt);

    if (this.mode !== 'PLAYING') {
      this.dangerIntensity *= Math.exp(-5 * dt);
      this.audio.updateProximity(dt, 0, false, false);
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    if (this.perfectDodgeFlash > 0) {
      this.perfectDodgeFlash = Math.max(0, this.perfectDodgeFlash - dt * 2.6);
    }
    let simDt = dt;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
      simDt = dt * PERFECT_DODGE_SLOWMO_SCALE;
    }

    this.matchTimer -= dt;
    this.phaseTimer -= dt;
    this.stats.time += dt;
    this.stats.survivalSec = Math.floor(this.stats.time);
    if (this.defenderShakeT > 0) {
      this.defenderShakeT = Math.max(0, this.defenderShakeT - dt);
    }
    if (!this.contractOffer.resolved) {
      this.contractOffer.timer = Math.max(0, this.contractOffer.timer - dt);
      if (this.contractOffer.timer <= 0) {
        this.contractOffer.resolved = true;
      }
    }
    if (!this.monsterEvoOffer.resolved) {
      this.monsterEvoOffer.timer = Math.max(0, this.monsterEvoOffer.timer - dt);
      if (this.monsterEvoOffer.timer <= 0) {
        const opts = this.monsterEvoOffer.options;
        if (opts.length > 0) {
          const pick = opts[Math.random() < 0.5 ? 0 : 1] ?? opts[0];
          this.applyMonsterEvolutionPick(pick);
        } else {
          this.monsterEvoOffer.resolved = true;
        }
      }
    }

    if (this.matchTimer <= 0) {
      this.endMatch('survivors', 'Dawn broke for good! Survivors outlasted the nightmare.');
      return;
    }

    // 10-second Dusk Warning when roaming outside before Nightfall (no forced recall!)
    if ((this.phase === 'PREP' || this.phase === 'DAY') && this.phaseTimer <= Config.EXTRACTION_PANIC_SEC) {
      const pSurv = this.getPlayerSurvivor();
      if (
        pSurv &&
        pSurv.alive &&
        !this.inOwnRoom(pSurv) &&
        (isPointInForest(pSurv.x, pSurv.y) || pSurv.roomId !== null) &&
        !this.extractionWarnSent
      ) {
        this.extractionWarnSent = true;
        // Live countdown is already rendered by the HUD's extractionPanic pill — avoid stacked duplicate banners.
      }
    }

    if (this.phase === 'DAY' && this.phaseTimer <= 7 && !this.dayWarnSent) {
      this.dayWarnSent = true;
      if (!this.extractionWarnSent) {
        this.onBanner?.('DUSK IN 7s — SHELTER OR RISK THE NIGHT!', 'night');
      }
    }

    if (this.phaseTimer <= 0) {
      this.supplyDropSpawnedThisPhase = false;
      if (this.phase === 'PREP') {
        // True Free-Roam: NEVER force-teleport players or bots out of the forest into beds!
        // Unclaimed rooms stay open as emergency fallback shelters during NIGHT.
        this.phase = 'NIGHT';
        this.phaseTimer = Config.NIGHT_TIME;
        this.nightCount += 1;
        this.nightEventTriggeredThisNight = false;
        this.extractionWarnSent = false;
        this.sawtoothWasSurge = false;
        this.prevDirectorSurge = false;
        this.directorPeakWaveCd = 0;
        this.directorPeakWavesThisNight = 0;
        this.distantGrowlCd = 4.0;
        this.audio.setPhaseAtmosphere('NIGHT', true);
        this.audio.play('night');
        this.shake = 5.5;
        this.nightfallAlert = {
          title: 'NIGHT FALLS',
          subtitle: 'MONSTER RELEASED',
          timer: 2.0,
          duration: 2.0,
          flash: 0.55,
        };
      } else if (this.phase === 'NIGHT') {
        this.phase = 'DAY';
        this.phaseTimer = Config.DAY_TIME;
        this.dayCount += 1;
        this.nightEvent = null;
        this.nightEventTelegraph = null;
        this.greedPacks = [];
        this.nightEventTriggeredThisNight = false;
        this.dayWarnSent = false;
        this.extractionWarnSent = false;
        for (let si = 0; si < this.survivors.length; si++) {
          const s = this.survivors[si];
          s.enteredWoodsThisPhase = false;
          s.closeCallClaimed = false;
        }
        this.spawnWoodsWave();
        this.audio.setPhaseAtmosphere('DAY', true);
        this.audio.play('day');
        if (this.dayCount >= ZOMBIE_RAID_START_DAY) {
          this.triggerForestZombieRaid(this.dayCount);
        } else {
          this.onBanner?.('DAWN — LOOT THE WOODS!', 'day');
        }
        if (this.dayCount === 2) {
          this.onEventFeed?.('BLACK MARKET SABOTAGE ARSENAL UNLOCKED!', 'warn');
        }
      } else {
        this.phase = 'NIGHT';
        this.phaseTimer = Config.NIGHT_TIME;
        this.nightCount += 1;
        this.nightEventTriggeredThisNight = false;
        this.extractionWarnSent = false;
        this.prevDirectorSurge = false;
        this.directorPeakWaveCd = 0;
        this.directorPeakWavesThisNight = 0;
        this.audio.setPhaseAtmosphere('NIGHT', true);
        this.audio.play('night');
        this.shake = 9.0;
        this.nightfallAlert = {
          title: 'NIGHT RETURNS',
          subtitle: 'TAKE COVER',
          timer: 2.2,
          duration: 2.2,
          flash: 0.9,
        };
      }
    }

    // Cursed Night Events (Night 2+): 1 random event mid-night, 1s telegraph -> 15s active, no consecutive repeats
    if (this.phase === 'NIGHT') {
      if (
        this.nightCount >= 2 &&
        !this.nightEventTriggeredThisNight &&
        !this.nightEventTelegraph &&
        !this.nightEvent &&
        this.phaseTimer <= Config.NIGHT_TIME - 12
      ) {
        this.nightEventTriggeredThisNight = true;
        let chosen: NightEventId = NIGHT_EVENT_POOL[0];
        let validCount = 0;
        for (let i = 0; i < NIGHT_EVENT_POOL.length; i++) {
          if (NIGHT_EVENT_POOL[i] !== this.lastNightEventId) validCount++;
        }
        let targetIdx = Math.floor(Math.random() * Math.max(1, validCount));
        for (let i = 0; i < NIGHT_EVENT_POOL.length; i++) {
          const candidate = NIGHT_EVENT_POOL[i];
          if (candidate === this.lastNightEventId) continue;
          if (targetIdx === 0) {
            chosen = candidate;
            break;
          }
          targetIdx--;
        }
        this.nightEventTelegraph = { id: chosen, timer: 1.0 };
        this.onBanner?.('CURSED OMEN STIRRING...', 'night');
        this.onEventFeed?.('A Cursed Night Event is manifesting (1s)!', 'warn');
      }
      if (this.nightEventTelegraph) {
        this.nightEventTelegraph.timer -= dt;
        if (this.nightEventTelegraph.timer <= 0) {
          const evId = this.nightEventTelegraph.id;
          this.nightEventTelegraph = null;
          this.activateNightEvent(evId);
        }
      }
      if (this.nightEvent) {
        this.nightEvent.timer -= dt;
        if (this.nightEvent.timer <= 0) {
          if (this.nightEvent.id === 'greed_fog') {
            this.greedPacks = [];
          }
          this.nightEvent = null;
        }
      }
    }

    if (
      !this.supplyDropSpawnedThisPhase &&
      (!this.supplyDrop || !this.supplyDrop.active) &&
      ((this.phase === 'PREP' && this.phaseTimer <= 5.0) ||
        (this.phase === 'DAY' && this.phaseTimer <= Config.DAY_TIME * 0.5))
    ) {
      this.spawnSupplyDrop();
    }

    if (this.dayCount >= 2 && this.phase !== 'PREP') {
      this.aiSabotageCheckT -= dt;
      if (this.aiSabotageCheckT <= 0) {
        this.aiSabotageCheckT = 2.5;
        this.updateAiSabotage();
      }
    }

    // Smooth proximity threat & dynamic NIGHT heartbeat audio
    const prox = this.phase === 'NIGHT' ? this.getMonsterThreatProximity() : 0;
    const targetDanger = Math.max(prox, this.doorThreatFlash);
    this.dangerIntensity += (targetDanger - this.dangerIntensity) * Math.min(1, dt * 6);
    this.audio.updateProximity(dt, prox, this.phase === 'NIGHT', true);

    this.updateSurvivors(simDt);
    if (this.directorPeakWaveCd > 0) {
      this.directorPeakWaveCd = Math.max(0, this.directorPeakWaveCd - simDt);
    }
    const directorSurgeNow = Boolean(
      this.phase === 'NIGHT' && this.monster && this.monster.hp > 0 && this.monster.directorSurge,
    );
    if (
      directorSurgeNow &&
      !this.prevDirectorSurge &&
      this.directorPeakWaveCd <= 0 &&
      this.directorPeakWavesThisNight < ZOMBIE_DIRECTOR_PEAK_MAX_PER_NIGHT
    ) {
      this.triggerDirectorPeakZombieWave(Math.max(1, this.nightCount));
    }
    this.prevDirectorSurge = directorSurgeNow;
    this.updateWoods(simDt);
    this.updateDeathEmeraldDrops(simDt);
    this.updateSupplyDropAndRuinLoot(simDt);
    this.updateRooms(simDt);
    const baitActivated = updateBloodBaitSystem(
      simDt,
      this.bloodBaitOrbs,
      this.bloodBait,
      this.monster,
      this.rooms,
      this.survivors,
      this.getBlackMarketHooks(),
    );
    if (baitActivated) {
      this.baitNavCache.path = [];
      this.baitNavCache.roomId = null;
      this.baitNavCache.repathT = 0;
    }
    this.updateMonster(simDt);
    this.monsterSkillEngine.update(simDt, this.monster, this.rooms, this.monsterSkillHooks);
    this.monsterRaceEngine.update(
      simDt,
      this.monster,
      this.survivors,
      this.rooms,
      this.monsterRaceHooks,
    );
    this.hellZone.update(
      simDt,
      this.survivors,
      this.monster,
      Config.MONSTERS[Math.min(this.monster ? this.monster.lv : 0, Config.MONSTERS.length - 1)].atkCd,
      this.hasMonsterSkill('infernal_feast'),
      this.hellZoneHooks,
    );
    this.updateProjectiles(simDt);

    if (this.monster && this.monster.hp <= 0) {
      this.endMatch('survivors', 'The monster was defeated! You survived the night.');
    } else if (this.survivors.length > 0) {
      let anyAlive = false;
      for (let i = 0; i < this.survivors.length; i++) {
        if (this.survivors[i].alive) {
          anyAlive = true;
          break;
        }
      }
      if (!anyAlive) {
        this.endMatch('monster', 'All survivors were eliminated.');
      }
    }
  }

  private activateNightEvent(id: NightEventId): void {
    this.lastNightEventId = id;
    this.nightEvent = { id, timer: 15.0 };
    if (id === 'greed_fog') {
      this.greedPacks.push(
        { id: this.nextGreedPackId++, x: Config.CENTER_X, y: 360, cash: 120, emeralds: 1 },
        { id: this.nextGreedPackId++, x: Config.CENTER_X, y: 880, cash: 120, emeralds: 1 },
      );
      this.spawnParticles(Config.CENTER_X, 360, '#facc15', 10, 90);
      this.spawnParticles(Config.CENTER_X, 880, '#34d399', 10, 90);
      this.onBanner?.('GREED FOG — CORRIDOR PACKS SPAWNED!', 'night');
      this.onEventFeed?.('CURSED NIGHT: GREED FOG spawned 2 high-value corridor packs!', 'warn');
    } else if (id === 'door_rust') {
      this.onBanner?.('DOOR RUST — REPAIR DRONES AT 50%!', 'night');
      this.onEventFeed?.('CURSED NIGHT: DOOR RUST halves Repair Drone efficiency (15s)!', 'danger');
    } else {
      this.onBanner?.('BLOOD MOON — 2X CASH & FRENZY!', 'night');
      this.onEventFeed?.(
        'CURSED NIGHT: BLOOD MOON! Monster +15% SPD, Turrets +20% Fire Rate, 2X Cash (15s)!',
        'danger',
      );
    }
    this.audio.play('roar', 0.65);
  }

  private updateAiSabotage(): void {
    if (!this.isBlackMarketUnlocked()) return;
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (s.isPlayer || !s.alive || s.roomId === null) continue;
      const rm = this.rooms[s.roomId];
      if (!rm) continue;

      if (!rm.blackMarketRepaired) {
        if (s.cash >= Config.BLACK_MARKET_REPAIR_COST + 80 && Math.random() < 0.45) {
          this.dispatch(s.id, { type: 'repairBlackMarket' });
        }
        continue;
      }

      let hasActiveMimic = false;
      for (let ci = 0; ci < this.mimicCrates.length; ci++) {
        if (this.mimicCrates[ci].ownerId === s.id) {
          hasActiveMimic = true;
          break;
        }
      }
      if (s.emeralds >= 1 && s.mimicCrateCd <= 0 && !hasActiveMimic && Math.random() < 0.65) {
        this.dispatch(s.id, { type: 'sabotageMimicCrate' });
        continue;
      }

      const pcCost = getPowerCutCost(s.powerCutUses);
      if (s.powerCutCd <= 0 && s.cash >= pcCost + 55 && Math.random() < 0.5) {
        let targetRoomId: number | null = null;
        for (let ri = 0; ri < this.rooms.length; ri++) {
          const targetRm = this.rooms[ri];
          if (targetRm.id === rm.id || targetRm.ownerId === null || targetRm.powerCutT > 0) continue;
          let ownerAlive = false;
          for (let oi = 0; oi < this.survivors.length; oi++) {
            if (this.survivors[oi].id === targetRm.ownerId && this.survivors[oi].alive) {
              ownerAlive = true;
              break;
            }
          }
          if (ownerAlive) {
            targetRoomId = targetRm.id;
            break;
          }
        }
        if (targetRoomId !== null) {
          this.dispatch(s.id, { type: 'sabotagePowerCut', targetRoomId });
        }
      }
    }
  }

  private updateSurvivors(dt: number): void {
    const m = this.monster;
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (!s.alive) continue;
      if (s.hitT > 0) s.hitT = Math.max(0, s.hitT - dt);
      if (s.fireT > 0) s.fireT = Math.max(0, s.fireT - dt);
      if (s.shootCd > 0) s.shootCd -= dt;
      if (s.bloodBaitCd > 0) s.bloodBaitCd = Math.max(0, s.bloodBaitCd - dt);
      if (s.powerCutCd > 0) s.powerCutCd = Math.max(0, s.powerCutCd - dt);
      if (s.mimicCrateCd > 0) s.mimicCrateCd = Math.max(0, s.mimicCrateCd - dt);
      if (s.stunT > 0) s.stunT = Math.max(0, s.stunT - dt);
      if (s.sirenT > 0) {
        s.sirenT = Math.max(0, s.sirenT - dt);
        if (Math.random() < 0.35) {
          this.spawnParticles(s.x, s.y - 18, '#ef4444', 1, 45);
        }
      }
      if (s.trapStalkerTrailT > 0) {
        s.trapStalkerTrailT = Math.max(0, s.trapStalkerTrailT - dt);
        s.trapStalkerTickT -= dt;
        if (s.trapStalkerTickT <= 0) {
          s.trapStalkerTickT = 0.45;
          this.crimsonFootprints.push({
            id: this.nextFootprintId++,
            x: s.x,
            y: s.y,
            survivorId: s.id,
            timer: 8.0,
          });
        }
      }
      if (s.stepAudioT > 0) s.stepAudioT -= dt;
      const curStepRippleT = this.stepRippleT.get(s.id) ?? 0;
      if (curStepRippleT > 0) this.stepRippleT.set(s.id, Math.max(0, curStepRippleT - dt));
      if ((s.panicAlertT ?? 0) > 0) s.panicAlertT = Math.max(0, (s.panicAlertT ?? 0) - dt);
      if ((s.glanceT ?? 0) > 0) s.glanceT = Math.max(0, (s.glanceT ?? 0) - dt);
      if ((s.dodgeCd ?? 0) > 0) s.dodgeCd = Math.max(0, (s.dodgeCd ?? 0) - dt);
      if ((s.dodgeIframeT ?? 0) > 0) s.dodgeIframeT = Math.max(0, (s.dodgeIframeT ?? 0) - dt);
      if ((s.perfectBuffT ?? 0) > 0) s.perfectBuffT = Math.max(0, (s.perfectBuffT ?? 0) - dt);
      if ((s.perfectFlashT ?? 0) > 0) s.perfectFlashT = Math.max(0, (s.perfectFlashT ?? 0) - dt);
      if ((s.wardSpeedT ?? 0) > 0) s.wardSpeedT = Math.max(0, (s.wardSpeedT ?? 0) - dt);
      if ((s.gateCreakCdT ?? 0) > 0) s.gateCreakCdT = Math.max(0, (s.gateCreakCdT ?? 0) - dt);
      if ((s.dodgeBufferT ?? 0) > 0) {
        s.dodgeBufferT = Math.max(0, (s.dodgeBufferT ?? 0) - dt);
        this.triggerSurvivorDodge(s);
      }
      if (s.dodgeAfterimages && s.dodgeAfterimages.length > 0) {
        for (let ai = s.dodgeAfterimages.length - 1; ai >= 0; ai--) {
          s.dodgeAfterimages[ai].a -= dt * 4.5;
          if (s.dodgeAfterimages[ai].a <= 0) s.dodgeAfterimages.splice(ai, 1);
        }
      }

      const prevX = s.x;
      const prevY = s.y;
      let wantsMove = false;

      const baseSpeed = s.isPlayer
        ? s.speed * this.getPlayerContractModifiers().moveSpeedMult
        : Math.min(s.speed, SURVIVOR_BASE_SPEED);
      const perfectSpeedMult = (s.perfectBuffT ?? 0) > 0 ? PERFECT_DODGE_SPEED_MULT : 1;
      const wardSpeedMult = (s.wardSpeedT ?? 0) > 0 ? 1.15 : 1;
      const inForestNow = isPointInForest(s.x, s.y);
      const rawMoveSpeed =
        (inForestNow
          ? baseSpeed * (s.isPlayer ? Config.WOODS_SPEED_MULT : 1)
          : baseSpeed * this.hellZone.getSurvivorSpeedMultiplier(s.x, s.y)) *
        this.monsterRaceEngine.getSurvivorSpeedMultiplier(s.id) *
        perfectSpeedMult *
        wardSpeedMult;
      const glanceDip = !s.isPlayer && (s.glanceT ?? 0) > 0 ? 0.88 : 1;
      const moveSpeed = s.isPlayer
        ? rawMoveSpeed
        : Math.min(rawMoveSpeed, SURVIVOR_BASE_SPEED) * glanceDip;

      if (s.isPlayer && s.isSleeping) {
        s.vx = 0;
        s.vy = 0;
        s.moveVelX = 0;
        s.moveVelY = 0;
        s.path = [];
        s.dodgeBufferT = 0;
      } else if ((s.dodgeT ?? 0) > 0) {
        s.dodgeT = Math.max(0, (s.dodgeT ?? 0) - dt);
        wantsMove = true;
        const dashStep = SURVIVOR_DODGE_SPEED * dt;
        this.nav.moveWithCollision(
          s,
          (s.dodgeDirX ?? 0) * dashStep,
          (s.dodgeDirY ?? 0) * dashStep,
          this.rooms,
          false,
        );
        if (s.dodgeAfterimages && s.dodgeAfterimages.length < 6) {
          s.dodgeAfterimages.push({
            x: s.x,
            y: s.y,
            ang: s.aimAngle,
            a: 0.72,
            col: (s.perfectBuffT ?? 0) > 0 ? '#fde047' : '#38bdf8',
          });
        }
      } else if (s.stunT > 0) {
        s.vx = 0;
        s.vy = 0;
        s.moveVelX = 0;
        s.moveVelY = 0;
        s.path = [];
      } else if (s.path.length > 0) {
        wantsMove = true;
        const wp = s.path[0];
        const dx = wp.x - s.x;
        const dy = wp.y - s.y;
        const d = Math.hypot(dx, dy);
        if (d < 12) {
          s.path.shift();
          if (s.path.length === 0 && s.claimRoomId !== null) {
            const rr = this.rooms[s.claimRoomId];
            if (rr && (rr.ownerId === null || rr.ownerId === s.id)) {
              this.claimRoomForSurvivor(s, rr);
            }
            s.claimRoomId = null;
          }
        } else if (s.isPlayer) {
          const step = moveSpeed * dt;
          this.nav.moveWithCollision(s, (dx / d) * step, (dy / d) * step, this.rooms, false);
          if (Math.abs(dx) > 2) s.facing = dx > 0 ? 1 : -1;
          s.aimAngle = Math.atan2(dy, dx);
        } else {
          // Humanized momentum-smoothed path steering for bots (eliminates rigid 90-degree tile snaps)
          const desVx = (dx / d) * moveSpeed;
          const desVy = (dy / d) * moveSpeed;
          const accel = Math.min(1, dt * 8.2);
          s.moveVelX = (s.moveVelX ?? 0) + (desVx - (s.moveVelX ?? 0)) * accel;
          s.moveVelY = (s.moveVelY ?? 0) + (desVy - (s.moveVelY ?? 0)) * accel;
          const curMag = Math.hypot(s.moveVelX, s.moveVelY);
          const cap = curMag > moveSpeed ? moveSpeed / curMag : 1;
          const mx = s.moveVelX * cap;
          const my = s.moveVelY * cap;
          this.nav.moveWithCollision(s, mx * dt, my * dt, this.rooms, false);
          if (Math.abs(mx) > 8) s.facing = mx > 0 ? 1 : -1;
          const desiredAng =
            (s.glanceT ?? 0) > 0 && s.glanceAngle !== undefined
              ? s.glanceAngle
              : Math.atan2(my, mx);
          let diff = desiredAng - s.aimAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          s.aimAngle += diff * Math.min(1, dt * ((s.glanceT ?? 0) > 0 ? 13 : 8.5));
        }
      } else {
        const mag = Math.hypot(s.vx, s.vy);
        if (mag > 0.05) {
          wantsMove = true;
          const clampedMag = Math.min(1, mag);
          const nx = (s.vx / mag) * clampedMag;
          const ny = (s.vy / mag) * clampedMag;
          const desVx = nx * moveSpeed;
          const desVy = ny * moveSpeed;
          if (s.isPlayer) {
            // Smooth ease-in/ease-out inertial movement for responsive, non-erratic touch & keyboard navigation
            const accel = 1 - Math.exp(-12.5 * dt);
            s.moveVelX = (s.moveVelX ?? 0) + (desVx - (s.moveVelX ?? 0)) * accel;
            s.moveVelY = (s.moveVelY ?? 0) + (desVy - (s.moveVelY ?? 0)) * accel;
            const curMag = Math.hypot(s.moveVelX, s.moveVelY);
            const cap = curMag > moveSpeed ? moveSpeed / curMag : 1;
            const mx = s.moveVelX * cap;
            const my = s.moveVelY * cap;
            this.nav.moveWithCollision(s, mx * dt, my * dt, this.rooms, false);
            if (Math.abs(mx) > 6) s.facing = mx > 0 ? 1 : -1;
            if (curMag > 6) s.aimAngle = Math.atan2(my, mx);
          } else {
            const accel = Math.min(1, dt * 8.5);
            s.moveVelX = (s.moveVelX ?? 0) + (desVx - (s.moveVelX ?? 0)) * accel;
            s.moveVelY = (s.moveVelY ?? 0) + (desVy - (s.moveVelY ?? 0)) * accel;
            const curMag = Math.hypot(s.moveVelX, s.moveVelY);
            const cap = curMag > moveSpeed ? moveSpeed / curMag : 1;
            const mx = s.moveVelX * cap;
            const my = s.moveVelY * cap;
            this.nav.moveWithCollision(s, mx * dt, my * dt, this.rooms, false);
            if (Math.abs(mx) > 8) s.facing = mx > 0 ? 1 : -1;
            const desiredAng =
              (s.glanceT ?? 0) > 0 && s.glanceAngle !== undefined
                ? s.glanceAngle
                : Math.atan2(my, mx);
            let diff = desiredAng - s.aimAngle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            s.aimAngle += diff * Math.min(1, dt * ((s.glanceT ?? 0) > 0 ? 13 : 8.5));
          }
        } else if (s.isPlayer) {
          // Crisp high-friction ease-out stop so releasing touch joystick never slides erratically
          const decel = Math.exp(-15.5 * dt);
          s.moveVelX = (s.moveVelX ?? 0) * decel;
          s.moveVelY = (s.moveVelY ?? 0) * decel;
          const remMag = Math.hypot(s.moveVelX, s.moveVelY);
          if (remMag > 4) {
            this.nav.moveWithCollision(s, s.moveVelX * dt, s.moveVelY * dt, this.rooms, false);
          } else {
            s.moveVelX = 0;
            s.moveVelY = 0;
          }
        } else {
          const decel = Math.exp(-11 * dt);
          s.moveVelX = (s.moveVelX ?? 0) * decel;
          s.moveVelY = (s.moveVelY ?? 0) * decel;
          if ((s.glanceT ?? 0) > 0 && s.glanceAngle !== undefined) {
            let diff = s.glanceAngle - s.aimAngle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            s.aimAngle += diff * Math.min(1, dt * 12);
          }
        }
      }

      const nowInForest = isPointInForest(s.x, s.y);
      if (s.isPlayer && s.wasInForest !== undefined && s.wasInForest !== nowInForest && (s.gateCreakCdT ?? 0) <= 0) {
        const crossedGate = getGateAtThreshold(s.x, s.y, 48);
        if (crossedGate) {
          s.gateCreakCdT = 1.6;
          this.audio.play('gateCreak', 0.65);
        }
      }
      s.wasInForest = nowInForest;

      if (nowInForest) {
        s.enteredWoodsThisPhase = true;
      } else if (this.inOwnRoom(s)) {
        if (
          s.isPlayer &&
          s.enteredWoodsThisPhase &&
          !s.closeCallClaimed &&
          (this.phase === 'PREP' || this.phase === 'DAY') &&
          this.phaseTimer > 0 &&
          this.phaseTimer <= Config.CLOSE_CALL_SEC
        ) {
          s.closeCallClaimed = true;
          s.cash += Config.CLOSE_CALL_BONUS;
          this.stats.cash += Config.CLOSE_CALL_BONUS;
          this.audio.play('cash');
          this.spawnParticles(s.x, s.y - 12, '#facc15', 12, 95);
          this.spawnFloat(s.x, s.y - 34, `CLOSE CALL! +$${Config.CLOSE_CALL_BONUS}`, '#fde047');
          this.onBanner?.(`CLOSE CALL! +$${Config.CLOSE_CALL_BONUS} BONUS`, 'day');
          this.onEventFeed?.(`CLOSE CALL! +$${Config.CLOSE_CALL_BONUS} BONUS`, 'info');
        }
        s.carriedLoot = 0;
      }

      // Smooth Anti-Stuck Re-Routing (no instant coordinate warping — corner sliding handles physical clearance)
      if (wantsMove) {
        s.stuckTimer += dt;
        if (s.stuckTimer >= 0.45) {
          if (Math.hypot(s.x - s.lastCheckX, s.y - s.lastCheckY) < 4) {
            if (s.path.length > 0) {
              const dest = s.path[s.path.length - 1];
              s.path = this.nav.findPath(s.x, s.y, dest.x, dest.y, this.rooms, s, false);
            }
          }
          s.lastCheckX = s.x;
          s.lastCheckY = s.y;
          s.stuckTimer = 0;
        }
      } else {
        s.stuckTimer = 0;
        s.lastCheckX = s.x;
        s.lastCheckY = s.y;
      }

      // Auto-claim empty room if walked inside
      if (s.roomId === null) {
        for (const rm of this.rooms) {
          if (rm.ownerId === null && this.inRoom(s.x, s.y, rm)) {
            this.claimRoomForSurvivor(s, rm);
            break;
          }
        }
      }

      // Strict Animation State Machine + Procedural Movement Juice
      const distMoved = Math.hypot(s.x - prevX, s.y - prevY);
      const speedNow = distMoved / Math.max(0.001, dt);
      s.facingSmooth += (s.facing - s.facingSmooth) * Math.min(1, dt * 16);
      const targetSpeedNorm = Math.min(1, speedNow / Math.max(1, baseSpeed));
      s.speedNorm += (targetSpeedNorm - s.speedNorm) * Math.min(1, dt * 12);

      const distToBed =
        s.roomId !== null
          ? Math.hypot(s.x - this.rooms[s.roomId].bed.x, s.y - this.rooms[s.roomId].bed.y)
          : 999;

      if (this.bedAwakeIds.has(s.id) && distToBed >= 28) {
        this.bedAwakeIds.delete(s.id);
      }

      if (s.isPlayer && s.isSleeping && s.roomId !== null) {
        if (distToBed < 36) {
          s.x += (this.rooms[s.roomId].bed.x - s.x) * Math.min(1, dt * 16);
          s.y += (this.rooms[s.roomId].bed.y - s.y) * Math.min(1, dt * 16);
        } else {
          // External state adjustment (e.g., direct position move) moved player away from bed
          s.isSleeping = false;
          this.forceHudSync = true;
        }
      } else if (speedNow >= 2 || s.path.length > 0 || s.isHunting) {
        if (s.isPlayer && s.isSleeping) this.forceHudSync = true;
        s.isSleeping = false;
      } else if (
        s.roomId !== null &&
        distToBed < 24 &&
        speedNow < 2 &&
        !(s.isPlayer && this.bedAwakeIds.has(s.id))
      ) {
        if (s.isPlayer && !s.isSleeping) this.forceHudSync = true;
        s.isSleeping = true;
        s.x += (this.rooms[s.roomId].bed.x - s.x) * Math.min(1, dt * 16);
        s.y += (this.rooms[s.roomId].bed.y - s.y) * Math.min(1, dt * 16);
      }

      if (s.hitT > 0) {
        s.state = 'HURT';
      } else if (s.fireT > 0) {
        s.state = 'SHOOT';
      } else if (s.isSleeping && (s.isPlayer || (speedNow < 2 && distToBed < 24))) {
        s.state = 'SLEEP';
      } else if (speedNow >= 2 || s.path.length > 0) {
        s.state = 'WALK';
        s.walkPhase += Math.max(dt * 8.5, distMoved * 0.085);
        if (s.dustT > 0) s.dustT -= dt;
        if (s.dustT <= 0 && speedNow > 25) {
          s.dustT = 0.16;
          this.spawnParticles(s.x, s.y + 7, '#cbd5e1', 1, 22);
        }
        if (s.isPlayer && s.stepAudioT <= 0) {
          s.stepAudioT = 0.28;
          this.audio.play('step');
        }
        if (
          s.isPlayer &&
          !this.isSafelyInLockedRoom(s) &&
          speedNow >= baseSpeed * 0.65 &&
          (this.stepRippleT.get(s.id) ?? 0) <= 0
        ) {
          this.stepRippleT.set(s.id, 0.52);
          this.emitNoiseRipple(s.x, s.y, 175, '#38bdf8', s.id);
        }
      } else if (s.isHunting && s.gunLv > 0) {
        s.state = 'AIM';
      } else {
        s.state = 'IDLE';
      }

      // Economy + Rising +$X Gold Floats while Resting in Bed
      if (s.roomId !== null) {
        const rate = this.getIncomeRate(s);
        const earnedDt = rate * dt;
        s.incAcc += earnedDt;
        if (s.incAcc >= 1) {
          const whole = Math.floor(s.incAcc);
          s.cash += whole;
          s.incAcc -= whole;
          if (s.isPlayer) this.stats.cash += whole;
        }
        if (s.isSleeping) {
          const bloodMoonIncMult =
            this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0 ? 2 : 1;
          const bedInc =
            Config.BEDS[this.rooms[s.roomId].bedLv].inc *
            (s.isPlayer ? this.getPlayerContractModifiers().incomeMult : 1) *
            bloodMoonIncMult;
          s.incomePopAcc += bedInc * dt;
          s.incomePopT += dt;
          if (s.incomePopT >= 1.25 && s.incomePopAcc >= 1) {
            const popVal = Math.round(s.incomePopAcc);
            s.incomePopAcc = 0;
            s.incomePopT = 0;
            if (s.isPlayer) {
              const bedPos = this.rooms[s.roomId].bed;
              this.spawnFloat(
                bedPos.x + (Math.random() - 0.5) * 14,
                bedPos.y - 26,
                `+$${popVal}`,
                '#facc15',
              );
              this.spawnParticles(bedPos.x, bedPos.y - 10, '#fde047', 2, 26);
            }
          }
        } else {
          s.incomePopT = 0;
          s.incomePopAcc = 0;
        }
      }

      // Auto-Fire (default AUTO mode) or Continuous Hold-to-Fire (MANUAL mode)
      if (s.isPlayer && s.shootCd <= 0) {
        if (this.playerAutoFire) {
          if (s.gunLv > 0) {
            if (
              this.inOwnRoom(s) &&
              ((this.phase === 'NIGHT' && m && m.hp > 0) ||
                (this.phase !== 'PREP' && this.raidZombies.size > 0))
            ) {
              this.tryFireShotgun(s, false);
            } else if (!s.isSleeping && !this.inOwnRoom(s)) {
              this.tryFireShotgun(s, false);
            }
          } else if (
            !s.isSleeping &&
            !this.inOwnRoom(s) &&
            (isPointInForest(s.x, s.y) || this.findNearestUnclaimedProp(s.x, s.y, 145) !== null)
          ) {
            this.tryFireStandardCrateShot(s, false);
          }
        } else if (this.manualFireHeld) {
          this.firePlayerManualShot(s);
        }
      }
    }
  }

  /**
   * Cursed Woods simulation:
   * - Glowing Supply Crate pickup (cash bursts, $120 Gold Stash, +1 Free Door Upgrade)
   * - Lightweight direct-steering Woodland Zombies (Crawlers, hard-capped <= 8, zero heavy A*)
   */
  private updateWoods(dt: number): void {
    // 1. Supply Crates pickup & open fade animation
    for (let i = 0; i < this.lootCrates.length; i++) {
      const c = this.lootCrates[i];
      if (c.opened) {
        if (c.openAnim > 0) c.openAnim = Math.max(0, c.openAnim - dt * 2.4);
        continue;
      }
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        const hasVulture = s.isPlayer && this.activeSurvivorPerk === 'vulture';
        const pickupRadius = hasVulture ? 34 * 1.1 : 34;
        if (Math.hypot(s.x - c.x, s.y - c.y) <= pickupRadius) {
          c.opened = true;
          c.openAnim = 1.0;
          if (s.isPlayer) {
            this.stats.cratesLooted += 1;
            this.audio.play('cash');
          }
          const baseVal = hasVulture ? Math.round(c.value * 1.1) : c.value;
          const cashVal =
            s.isPlayer && this.directorLootLuck > 0
              ? Math.round(baseVal * (1 + this.directorLootLuck * 0.2))
              : baseVal;

          if (c.kind === 'free_door') {
            const rm = s.roomId !== null ? this.rooms[s.roomId] : null;
            const nd = rm ? Config.DOORS[rm.doorLv + 1] : undefined;
            if (rm && nd && !rm.doorBroken) {
              rm.doorLv++;
              const mult = s.isPlayer ? this.getPlayerContractModifiers().doorHpMult : 1;
              const scaledHp = Math.max(1, Math.round(nd.hp * mult));
              rm.doorMaxHp = scaledHp;
              rm.doorHp = scaledHp;
              s.carriedLoot += c.value;
              this.spawnParticles(c.x, c.y - 6, '#38bdf8', 12, 105);
              this.spawnFloat(c.x, c.y - 24, '+1 FREE DOOR UPGRADE!', '#7dd3fc');
              if (s.isPlayer) {
                this.onEventFeed?.(`Looted +1 FREE DOOR UPGRADE (LV.${rm.doorLv + 1})!`, 'info');
              }
            } else {
              s.cash += cashVal;
              s.carriedLoot += cashVal;
              if (s.isPlayer) this.stats.cash += cashVal;
              this.spawnParticles(c.x, c.y - 6, '#facc15', 12, 100);
              this.spawnFloat(c.x, c.y - 24, `+$${cashVal} STASH!`, '#fde047');
            }
          } else if (c.kind === 'gold_stash') {
            s.cash += cashVal;
            s.carriedLoot += cashVal;
            if (s.isPlayer) {
              this.stats.cash += cashVal;
              this.onEventFeed?.(`Looted +$${cashVal} GOLD STASH!`, 'info');
            }
            this.spawnParticles(c.x, c.y - 6, '#facc15', 14, 110);
            this.spawnFloat(c.x, c.y - 24, `+$${cashVal} GOLD STASH!`, '#fde047');
          } else {
            s.cash += cashVal;
            s.carriedLoot += cashVal;
            if (s.isPlayer) this.stats.cash += cashVal;
            this.spawnParticles(c.x, c.y - 6, '#4ade80', 10, 92);
            this.spawnFloat(c.x, c.y - 24, `+$${cashVal}`, '#4ade80');
          }
          break;
        }
      }
    }

    // 1b. Glowing Cursed Emeralds pickup & fade animation
    updateCursedEmeralds(this.woodsEmeralds, this.survivors, dt, {
      audio: this.audio,
      spawnParticles: (x, y, col, n, spd) => this.spawnParticles(x, y, col, n, spd),
      spawnFloat: (x, y, txt, col) => this.spawnFloat(x, y, txt, col),
      onEventFeed: this.onEventFeed,
    });

    // 1c. Breakable Wooden & Silver Forest Crates + Unclaimed Room Props decay & sparks
    for (let i = 0; i < this.forestCrates.length; i++) {
      const fc = this.forestCrates[i];
      if (fc.hitT > 0) fc.hitT = Math.max(0, fc.hitT - dt);
    }
    for (let i = 0; i < this.unclaimedProps.length; i++) {
      const pr = this.unclaimedProps[i];
      if (pr.hitT > 0) pr.hitT = Math.max(0, pr.hitT - dt);
      if (!pr.broken && pr.kind === 'faulty_generator') {
        pr.sparkT -= dt;
        if (pr.sparkT <= 0) {
          pr.sparkT = 0.55 + Math.random() * 0.65;
          this.spawnParticles(pr.x + (Math.random() - 0.5) * 10, pr.y - 6, '#38bdf8', 2, 42);
        }
      }
    }

    // 1d. Spilled Geometric Pickups (Cash, immediately-saved Soul Shards, match-carried Emeralds)
    const damp = Math.pow(0.05, dt);
    for (let i = this.forestPickups.length - 1; i >= 0; i--) {
      const pk = this.forestPickups[i];
      if (pk.collected) {
        this.forestPickups.splice(i, 1);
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
            this.nav.map[r][c] === 1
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
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        const hasVulture = s.isPlayer && this.activeSurvivorPerk === 'vulture';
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
              this.stats.cash += cashVal;
              this.audio.play('cash');
            }
            this.spawnParticles(pk.x, pk.y, '#4ade80', 6, 70);
            this.spawnFloat(pk.x, pk.y - 18, `+$${cashVal}`, '#4ade80');
          } else if (pk.kind === 'soul_shard') {
            if (s.isPlayer) {
              // Immediately persist Soul Shards to profile so they are kept even on death
              const profile = accountStorageService.getProfile();
              accountStorageService.saveProfile({
                ...profile,
                soulShards: profile.soulShards + pk.amount,
              });
              this.audio.play('cash');
              this.onEventFeed?.(
                `+${pk.amount} Soul Shards saved (kept on death)`,
                'info',
              );
            }
            this.spawnParticles(pk.x, pk.y, '#c084fc', 8, 82);
            this.spawnFloat(pk.x, pk.y - 20, `+${pk.amount} SS`, '#d8b4fe');
          } else if (pk.kind === 'emerald') {
            // Added to carried match Emeralds (banked to menu balance ONLY on Victory)
            s.emeralds += pk.amount;
            if (s.isPlayer) {
              this.audio.play('cash');
              this.onEventFeed?.(
                `+${pk.amount} Emerald carried (Win to bank)`,
                'info',
              );
            }
            this.spawnParticles(pk.x, pk.y, '#10b981', 9, 86);
            this.spawnFloat(pk.x, pk.y - 22, `+${pk.amount} EMERALD`, '#34d399');
          }
          this.forestPickups.splice(i, 1);
          break;
        }
      }
    }

    // 1e. Acoustic Sound & Aggro Ripples decay/expansion
    if (this.lastNoiseAlert) {
      this.lastNoiseAlert.timer -= dt;
      if (this.lastNoiseAlert.timer <= 0) this.lastNoiseAlert = null;
    }
    for (let i = this.noiseRipples.length - 1; i >= 0; i--) {
      const rp = this.noiseRipples[i];
      rp.r += (rp.maxR - rp.r) * Math.min(1, dt * 5.2) + dt * 55;
      rp.life -= dt;
      if (rp.life <= 0 || rp.r >= rp.maxR) {
        this.noiseRipples.splice(i, 1);
      }
    }

    // 1f. Interactive Forest Warding Brazier Shrines (1 per forest wing: North, West, East)
    for (let i = 0; i < this.forestShrines.length; i++) {
      const sh = this.forestShrines[i];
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
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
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
            this.stats.cash += SHRINE_BOUNTY_CASH;
            this.audio.play('shrineIgnite', 0.9);
            this.shake = Math.max(this.shake, 3.6);
            this.onEventFeed?.(
              `${sh.name} lit! +$${SHRINE_BOUNTY_CASH} & Sanctuary Light (${Math.round(sh.maxLitT)}s)`,
              'info',
            );
          }
          this.spawnParticles(sh.x, sh.y - 6, '#fbbf24', 18, 130);
          this.spawnFloat(sh.x, sh.y - 28, `WARD LIT! +$${SHRINE_BOUNTY_CASH}`, '#fde047');
          this.shockwaves.push({
            x: sh.x,
            y: sh.y,
            r: 14,
            maxR: SHRINE_LIGHT_RADIUS,
            col: '#fbbf24',
            a: 0.9,
          });
          // Stagger & push back nearby woodland zombies when the sacred brazier flares
          for (let zi = 0; zi < this.zombies.length; zi++) {
            const z = this.zombies[zi];
            if (!z.alive) continue;
            const zdx = z.x - sh.x;
            const zdy = z.y - sh.y;
            const zd = Math.hypot(zdx, zdy);
            if (zd < 155) {
              const nd = Math.max(1, zd);
              this.nav.moveWithCollision(z, (zdx / nd) * 32, (zdy / nd) * 32, this.rooms, false);
              z.atkPhase = 'idle';
              z.atkPhaseT = 0;
              z.atkCd = Math.max(z.atkCd, 1.3);
              z.hitT = 0.25;
            }
          }
          // High-risk/high-reward beacon: loud golden acoustic ripple alerts nearby predators!
          this.emitNoiseRipple(sh.x, sh.y, 380, '#fbbf24', channeler.id);
        }
      } else if (sh.channelT > 0) {
        sh.channelT = Math.max(0, sh.channelT - dt * 1.8);
      }
    }

    // 2. Woodland Zombies — Asymmetric Senses & Strict Simultaneous Nearby Aggro Cap:
    //    - STALKER (Fast Woodland Zombie) = DEAF, Sight-Only (ignores all Sound Ripples; directional LOS cone)
    //    - BRUTE (Heavy/Big Zombie) = BLIND, Sound-Only (ignores direct LOS; slowly lumbers toward Sound Ripples)
    //    - Anti-Swarm Cap: at most WOODS_MAX_SIMULTANEOUS_AGGRO (2) ambient zombies can aggro near a survivor at once
    const survCount = this.survivors.length;
    const survAggroCounts = new Array<number>(survCount).fill(0);
    const aggroCapR = Config.WOODS_AGGRO_CAP_RADIUS;

    // Pre-pass: count already-engaged zombies (ambient + raid actively hunting exposed survivors)
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (!z.alive) continue;
      const raidMeta = this.raidZombies.get(z.id);
      const engaged = Boolean(
        z.ambushActive ||
          (z.aggroNoiseT ?? 0) > 0 ||
          (z.atkPhase && z.atkPhase !== 'idle' && !raidMeta?.attackingDoor),
      );
      if (!engaged) continue;
      for (let si = 0; si < survCount; si++) {
        const s = this.survivors[si];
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

    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (!z.alive) {
        this.zombieChasePaths.delete(z.id);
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

      const raid = this.raidZombies.get(z.id);
      if (raid) {
        this.updateRaidZombie(z, raid, dt, survAggroCounts, aggroCapR);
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
            this.resolveZombieClubStrike(z, null);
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
          const s = this.survivors[si];
          if (!s.alive || this.isSafelyInLockedRoom(s) || this.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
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
          if (!this.nav.hasLineOfSight(z.x, z.y, s.x, s.y, this.rooms)) continue;

          bestDist = d;
          target = s;
          targetIdx = si;
        }

        const stalkerSprintSpd = Math.round(
          Config.ZOMBIE_ARCHETYPES.stalker.sprintSpd * this.zombieScaling.spdMult,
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
              this.audio.play('clubWindup', 0.72);
            }
          } else if (d > 24) {
            this.moveZombieTowardPoint(z, target.x, target.y, stalkerSprintSpd * slowMult, dt, true);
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
              this.moveZombieTowardPoint(z, z.homeX, z.homeY, z.speed * 0.54 * slowMult, dt, true);
            } else {
              const step = z.speed * 0.54 * slowMult * dt;
              this.nav.moveWithCollision(z, (hdx / hd) * step, (hdy / hd) * step, this.rooms, false);
              keepOutsideMansion();
              if (Math.abs(hdx) > 1) z.facing = hdx > 0 ? 1 : -1;
              z.aimAngle = Math.atan2(hdy, hdx);
            }
            z.walkPhase += dt * 4.4;
          } else {
            this.zombieChasePaths.delete(z.id);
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

        if (this.noiseRipples.length > 0) {
          let bestNoiseD = Infinity;
          let heardRp: NoiseRipple | null = null;
          for (let ri = 0; ri < this.noiseRipples.length; ri++) {
            const rp = this.noiseRipples[ri];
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
              const s = this.survivors[si];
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
            const s = this.survivors[si];
            if (!s.alive || this.isSafelyInLockedRoom(s) || this.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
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
              this.audio.play('clubWindup', 0.92);
            }
          } else {
            const ndx = z.noiseTargetX! - z.x;
            const ndy = z.noiseTargetY! - z.y;
            const nd = Math.hypot(ndx, ndy);
            if (nd > 18) {
              const lumberSpd = z.speed * 0.88 * slowMult;
              this.moveZombieTowardPoint(z, z.noiseTargetX!, z.noiseTargetY!, lumberSpd, dt, true);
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
              this.moveZombieTowardPoint(z, z.homeX, z.homeY, z.speed * 0.44 * slowMult, dt, true);
            } else {
              const step = z.speed * 0.44 * slowMult * dt;
              this.nav.moveWithCollision(z, (hdx / hd) * step, (hdy / hd) * step, this.rooms, false);
              keepOutsideMansion();
              if (Math.abs(hdx) > 1) z.facing = hdx > 0 ? 1 : -1;
              z.aimAngle = Math.atan2(hdy, hdx);
            }
            z.walkPhase += dt * 3.4;
          } else {
            this.zombieChasePaths.delete(z.id);
          }
        }
      }
    }
  }

  private moveZombieTowardPoint(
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
      !this.nav.hasLineOfSight(z.x, z.y, tx, ty, this.rooms);

    if (!needsMansionNav) {
      this.zombieChasePaths.delete(z.id);
      this.nav.moveWithCollision(z, (dx / dist) * step, (dy / dist) * step, this.rooms, isMonsterNav);
      if (Math.abs(dx) > 1) z.facing = dx > 0 ? 1 : -1;
      z.aimAngle = Math.atan2(dy, dx);
      return;
    }

    let cached = this.zombieChasePaths.get(z.id);
    if (cached) {
      cached.cd = Math.max(0, cached.cd - dt);
    }
    if (
      !cached ||
      cached.cd <= 0 ||
      cached.idx >= cached.path.length ||
      Math.hypot(cached.tx - tx, cached.ty - ty) > 44
    ) {
      const path = this.nav.findPath(
        z.x,
        z.y,
        tx,
        ty,
        this.rooms,
        { id: `z_${z.id}` },
        isMonsterNav,
      );
      cached = { path, idx: 0, tx, ty, cd: 0.65 };
      this.zombieChasePaths.set(z.id, cached);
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
      this.nav.moveWithCollision(z, (wdx / wd) * step, (wdy / wd) * step, this.rooms, isMonsterNav);
      if (Math.abs(wdx) > 1) z.facing = wdx > 0 ? 1 : -1;
      z.aimAngle = Math.atan2(wdy, wdx);
    }
  }

  /**
   * Resolves a Zombie strike against exposed survivors or a targeted room door:
   * - Stalkers deliver fast ambush slashes that trigger Perfect Dodge when timed.
   * - Brutes deliver heavy war-hammer slams on doors that reward Perfect Brace & active gunfire!
   */
  private resolveZombieClubStrike(z: WoodlandZombie, doorRm: Room | null): void {
    const heading = z.atkHeading ?? z.aimAngle ?? (z.facing >= 0 ? 0 : Math.PI);
    const dirX = Math.cos(heading);
    const dirY = Math.sin(heading);
    const isRaid = this.raidZombies.has(z.id);
    const isBrute = z.archetype === 'brute';
    z.atkCd = isBrute
      ? Config.ZOMBIE_ARCHETYPES.brute.atkCd
      : Config.ZOMBIE_ARCHETYPES.stalker.atkCd;
    z.lungeX = dirX * (isBrute ? 16 : 18);
    z.lungeY = dirY * (isBrute ? 16 : 18);

    this.slashArcs.push({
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
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (!s.alive) continue;
      if (this.isSurvivorProtectedFromPoint(s, z.x, z.y)) continue;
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
          this.triggerPerfectDodge('survivor', z.x, z.y);
        } else {
          this.spawnFloat(s.x, s.y - 24, 'EVADED!', '#38bdf8');
        }
        hitAnySurvivor = true;
        continue;
      }

      hitAnySurvivor = true;
      s.hp -= z.dmg;
      s.hitT = 0.26;
      const kDist = Math.max(1, dist);
      this.nav.moveWithCollision(
        s,
        (sdx / kDist) * (isBrute ? 24 : 16),
        (sdy / kDist) * (isBrute ? 24 : 16),
        this.rooms,
        false,
      );
      if (s.isPlayer) {
        this.audio.play('clubBonk', isBrute ? 1.0 : 0.88);
        this.shake = Math.max(this.shake, isBrute ? 6.8 : 4.8);
        this.hitstopTimer = Math.max(this.hitstopTimer, isBrute ? 0.055 : 0.035);
      }
      this.spawnParticles(s.x, s.y - 6, isBrute ? '#f97316' : '#bef264', 6, 95);
      this.spawnParticles(s.x, s.y - 6, '#ef4444', 5, 85);
      this.spawnFloat(s.x, s.y - 24, `-${z.dmg}`, '#fb7185');
      if (s.hp <= 0) {
        this.spawnFloat(s.x, s.y - 32, `${s.name} FALLEN!`, '#f43f5e');
        this.onEventFeed?.(
          isBrute
            ? `${s.name} was crushed by a Brute Breacher!`
            : isRaid
              ? `${s.name} was overrun by a Stalker Raid!`
              : `${s.name} was ambushed by a Forest Stalker!`,
          'danger',
        );
        this.eliminateSurvivor(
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
      this.isAlignedInFrontOfDoor(doorRm, z.x, z.y, z.radius, 24, 24)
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
        this.nav.moveWithCollision(z, -dirX * 18, -dirY * 18, this.rooms, true);
        this.audio.play('parryBrace', 0.95);
        this.shockwaves.push({
          x: doorRm.door.x,
          y: doorRm.door.y,
          r: 8,
          maxR: 60,
          col: '#38bdf8',
          a: 0.92,
        });
        this.spawnParticles(doorRm.door.x, doorRm.door.y, '#38bdf8', 12, 135);
        this.spawnFloat(doorRm.door.x, doorRm.door.y - 42, 'PARRY BRACE! -50% · STUNNED!', '#38bdf8');
        this.forceHudSync = true;
      }

      doorRm.doorHp = Math.max(0, doorRm.doorHp - doorDmg);
      doorRm.doorFlash = isBrute ? 0.3 : 0.22;
      doorRm.doorRecoil = isBrute ? 0.92 : 0.72;
      doorRm.doorSuppressedT = Math.max(doorRm.doorSuppressedT ?? 0, isBrute ? 2.0 : 1.5);
      this.spawnParticles(doorRm.door.x, doorRm.door.y, isBrute ? '#f97316' : '#d97706', 6, 88);
      this.spawnFloat(doorRm.door.x, doorRm.door.y - 28, `-${doorDmg}`, '#fb923c');
      const pSurv = this.getPlayerSurvivor();
      const isPlayerRoom = Boolean(pSurv && pSurv.roomId === doorRm.id);
      if (isPlayerRoom) {
        this.doorThreatFlash = Math.max(this.doorThreatFlash, isBrute ? 0.72 : 0.55);
        if (!braced) this.audio.play('clubBonk', isBrute ? 0.9 : 0.75);
        this.shake = Math.max(this.shake, isBrute ? 4.8 : 3.2);
      }
      if (doorRm.doorHp <= 0) {
        doorRm.doorBroken = true;
        this.spawnParticles(doorRm.door.x, doorRm.door.y, '#ef4444', 14, 120);
        this.spawnFloat(doorRm.door.x, doorRm.door.y - 36, 'DOOR BREACHED!', '#f43f5e');
        this.onEventFeed?.(
          isBrute
            ? `Brute Breacher smashed Room #${doorRm.id + 1}'s door!`
            : `Raid Zombies breached Room #${doorRm.id + 1}!`,
          'danger',
        );
        if (isPlayerRoom) {
          this.audio.play('breach', 1.0);
          this.shake = Math.max(this.shake, 8.0);
        }
      }
      return;
    }

    // Whiffed swing -> subtle swish/bonk near player
    const pSurv = this.getPlayerSurvivor();
    if (pSurv && Math.hypot(pSurv.x - z.x, pSurv.y - z.y) < 160) {
      this.audio.play('clubBonk', 0.35);
    }
  }

  /**
   * Zero-allocation per-frame update for Director Peak & Raid Zombies (Brutes + Stalkers).
   * Marches from the Cursed Woods gates to the assigned target room door,
   * delivers telegraphed slams (Brute slams arm Perfect Brace!), breaches broken doors,
   * and flanks exposed survivors.
   */
  private updateRaidZombie(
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
    let rm: Room | null = raid.targetRoomId !== null ? this.rooms[raid.targetRoomId] ?? null : null;
    let owner: Survivor | null = null;
    if (rm && rm.ownerId !== null) {
      for (let si = 0; si < this.survivors.length; si++) {
        const sv = this.survivors[si];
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
      for (let ri = 0; ri < this.rooms.length; ri++) {
        const cand = this.rooms[ri];
        if (cand.ownerId === null) continue;
        let candOwner: Survivor | null = null;
        for (let si = 0; si < this.survivors.length; si++) {
          const sv = this.survivors[si];
          if (sv.id === cand.ownerId && sv.alive) {
            candOwner = sv;
            break;
          }
        }
        if (!candOwner) continue;
        const sc = this.computeSurvivorRoomStrength(candOwner, cand);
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
        raid.path = this.nav.findPath(
          z.x,
          z.y,
          rm.door.outX,
          rm.door.outY,
          this.rooms,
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
        this.isAlignedInFrontOfDoor(rm, z.x, z.y, z.radius, 24, 24)
      ) {
        raid.attackingDoor = true;
      }
      if (z.atkPhaseT <= 0) {
        if (z.atkPhase === 'windup') {
          z.atkPhase = 'strike';
          z.atkPhaseT = ZOMBIE_STRIKE_DUR;
          this.resolveZombieClubStrike(z, rm);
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
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (!s.alive) continue;
      const sdx = s.x - z.x;
      const sdy = s.y - z.y;
      const hitReach = isBrute ? 44 : 38;
      if (sdx * sdx + sdy * sdy <= hitReach * hitReach && !this.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
        z.aimAngle = Math.atan2(sdy, sdx);
        z.facing = sdx >= 0 ? 1 : -1;
        if (z.atkCd <= 0) {
          z.atkPhase = 'windup';
          z.atkWindupDur = windupDur;
          z.atkPhaseT = windupDur;
          z.atkHeading = z.aimAngle;
          if (s.isPlayer) this.audio.play('clubWindup', isBrute ? 0.9 : 0.78);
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

      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive || this.isSafelyInLockedRoom(s) || this.isSurvivorProtectedFromPoint(s, z.x, z.y)) {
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
        if (!this.nav.hasLineOfSight(z.x, z.y, s.x, s.y, this.rooms)) continue;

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
            Math.round(Config.ZOMBIE_ARCHETYPES.stalker.sprintSpd * this.zombieScaling.spdMult),
          ) * slowMult;
        this.moveZombieTowardPoint(z, spottedTarget.x, spottedTarget.y, chaseSpd, dt, true);
        z.walkPhase += dt * 11.2;
        raid.repathCd = Math.min(raid.repathCd, 0.25);
        raid.pathIdx = raid.path.length;
        return;
      }

      if (wasChasing) {
        z.ambushActive = false;
        this.zombieChasePaths.delete(z.id);
        raid.repathCd = 0;
        raid.pathIdx = raid.path.length;
      }
    } else {
      z.ambushActive = false;
      const wasListening = (z.aggroNoiseT ?? 0) > 0;
      const inDoorMeleeRange = Boolean(
        rm &&
          !rm.doorBroken &&
          this.isAlignedInFrontOfDoor(rm, z.x, z.y, z.radius),
      );

      if (this.noiseRipples.length > 0) {
        let bestNoiseD = Infinity;
        let heardRp: NoiseRipple | null = null;
        for (let ri = 0; ri < this.noiseRipples.length; ri++) {
          const rp = this.noiseRipples[ri];
          if (rp.life < rp.maxLife * 0.2) continue;
          // If already slamming a closed door, ignore gunfire/noise coming from safely behind that same door
          if (inDoorMeleeRange && rm && rp.sourceId && rp.sourceId === rm.ownerId) {
            let srcSafe = false;
            for (let si = 0; si < this.survivors.length; si++) {
              const sv = this.survivors[si];
              if (sv.id === rp.sourceId) {
                srcSafe = this.isSafelyInLockedRoom(sv);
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
          for (let si = 0; si < this.survivors.length; si++) {
            const s = this.survivors[si];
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
          this.moveZombieTowardPoint(z, z.noiseTargetX!, z.noiseTargetY!, lumberSpd, dt, true);
          z.walkPhase += dt * 5.6;
          raid.repathCd = Math.min(raid.repathCd, 0.25);
          raid.pathIdx = raid.path.length;
          return;
        }
        z.aggroNoiseT = 0;
        this.zombieChasePaths.delete(z.id);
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
      for (let zi = 0; zi < this.zombies.length; zi++) {
        const oz = this.zombies[zi];
        if (!oz.alive) continue;
        const oraid = this.raidZombies.get(oz.id);
        if (oraid && oraid.targetRoomId === rm.id) {
          if (oz.id === z.id) sameDoorIdx = sameDoorCount;
          sameDoorCount++;
        }
      }
      const laneOffsetY = sameDoorCount <= 1 ? 0 : sameDoorIdx % 2 === 0 ? -14 : 14;
      const targetOutX = rm.door.outX;
      const targetOutY = rm.door.outY + laneOffsetY;

      if (this.isAlignedInFrontOfDoor(rm, z.x, z.y, z.radius)) {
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
            const pSurv = this.getPlayerSurvivor();
            if (pSurv && rm.ownerId === pSurv.id) {
              if ((rm.doorBraceWarnT ?? 0) <= 0) {
                rm.doorBraceArmed = false;
              }
              rm.doorBraceWarnT = Math.max(rm.doorBraceWarnT ?? 0, windupDur);
              this.forceHudSync = true;
              this.audio.play('clubWindup', 0.85);
            }
          }
        } else if (
          (!z.atkPhase || z.atkPhase === 'idle') &&
          (Math.abs(targetOutX - z.x) > 8 || Math.abs(targetOutY - z.y) > 6)
        ) {
          const settleSpd = z.speed * slowMult * 0.72;
          this.moveZombieTowardPoint(z, targetOutX, targetOutY, settleSpd, dt, false);
          z.aimAngle = Math.atan2(rm.door.y - z.y, rm.door.x - z.x);
          z.facing = rm.door.x >= z.x ? 1 : -1;
        }
        return;
      }

      const directFinalApproach =
        Math.hypot(targetOutX - z.x, targetOutY - z.y) <= 58 &&
        this.nav.hasLineOfSight(z.x, z.y, targetOutX, targetOutY, this.rooms);

      let gx = targetOutX;
      let gy = targetOutY;
      let wp: { x: number; y: number } | null = null;
      if (!directFinalApproach) {
        // Advance along cached path toward target room's door exterior (zero allocations)
        if (raid.pathIdx >= raid.path.length && raid.repathCd <= 0) {
          raid.path = this.nav.findPath(
            z.x,
            z.y,
            targetOutX,
            targetOutY,
            this.rooms,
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
        this.nav.moveWithCollision(z, (wdx / wd) * step, (wdy / wd) * step, this.rooms, true);
        if (Math.abs(wdx) > 1) z.facing = wdx > 0 ? 1 : -1;
        z.aimAngle = Math.atan2(wdy, wdx);
        z.walkPhase += dt * (isBrute ? 6.2 : 9.2);
        // If wedged on a corner, trigger clean repath on cooldown
        const movedSq = (z.x - prevX) * (z.x - prevX) + (z.y - prevY) * (z.y - prevY);
        if (movedSq < 0.25 && raid.repathCd <= 0) {
          raid.path = this.nav.findPath(
            z.x,
            z.y,
            targetOutX,
            targetOutY,
            this.rooms,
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
      z.ambushActive = !isBrute && this.nav.hasLineOfSight(z.x, z.y, owner.x, owner.y, this.rooms);
      this.moveZombieTowardPoint(z, owner.x, owner.y, pushSpd, dt, true);
      z.walkPhase += dt * (isBrute ? 6.6 : 9.8);
    }
  }

  private spawnSupplyDrop(): void {
    const spots = [
      { x: Config.CENTER_X, y: 260 },
      { x: Config.CENTER_X, y: 460 },
      { x: Config.CENTER_X, y: 820 },
      { x: 200, y: 640 },
      { x: 520, y: 640 },
    ];
    const rewards: SupplyDropRewardType[] = ['emerald', 'cash', 'upgrade'];
    const spot = spots[Math.floor(Math.random() * spots.length)] ?? spots[0];
    const rewardType = rewards[Math.floor(Math.random() * rewards.length)] ?? 'cash';

    this.supplyDropSpawnedThisPhase = true;
    this.supplyDrop = {
      active: true,
      x: spot.x,
      y: spot.y,
      timer: 15,
      rewardType,
    };
    this.spawnParticles(spot.x, spot.y, '#f59e0b', 10, 85);
    this.spawnFloat(spot.x, spot.y - 24, 'CURSED SUPPLY DROP!', '#f59e0b');
    this.onEventFeed?.('CURSED SUPPLY DROP landed in the central corridor!', 'warn');
  }

  private triggerTrapStalkerFootprint(s: Survivor): void {
    if (this.monster && this.monster.evolutions.includes('trap_stalker')) {
      this.crimsonFootprints.push({
        id: this.nextFootprintId++,
        x: s.x,
        y: s.y,
        survivorId: s.id,
        timer: 8.0,
      });
      s.trapStalkerTrailT = 4.0;
      s.trapStalkerTickT = 0.45;
    }
  }

  /**
   * Zero-allocation update & collection loop for PUBG-style death-dropped Emeralds.
   * Collectible anywhere on the map by ANY surviving Survivor OR the Monster.
   */
  private updateDeathEmeraldDrops(dt: number): void {
    const count = this.deathEmeralds.length;
    if (count === 0) return;

    const damp = Math.pow(0.06, dt);
    const m = this.monster;
    const mPickupRSq = m ? (m.radius + 18) * (m.radius + 18) : 0;

    for (let i = count - 1; i >= 0; i--) {
      const drop = this.deathEmeralds[i];
      if (Math.abs(drop.vx) > 0.5 || Math.abs(drop.vy) > 0.5) {
        const nextX = Math.max(
          Config.TOTAL_MIN_X + 18,
          Math.min(Config.TOTAL_MAX_X - 18, drop.x + drop.vx * dt),
        );
        const nextY = Math.max(
          Config.TOTAL_MIN_Y + 18,
          Math.min(Config.TOTAL_MAX_Y - 18, drop.y + drop.vy * dt),
        );
        // Keep death drops out of solid mansion walls
        let blocked = false;
        if (nextY >= 0) {
          const c = Math.floor(nextX / Config.TILE);
          const r = Math.floor(nextY / Config.TILE);
          if (
            r >= 0 &&
            r < Config.ROWS &&
            c >= 0 &&
            c < Config.COLS &&
            this.nav.map[r][c] === 1
          ) {
            blocked = true;
          }
        }
        if (blocked) {
          drop.vx = 0;
          drop.vy = 0;
        } else {
          drop.x = nextX;
          drop.y = nextY;
          drop.vx *= damp;
          drop.vy *= damp;
        }
      }

      if (drop.collectDelay > 0) {
        drop.collectDelay = Math.max(0, drop.collectDelay - dt);
        continue;
      }

      let collected = false;

      // 1. Any alive Survivor can walk over and collect dropped Emeralds
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        const r = s.isPlayer && this.activeSurvivorPerk === 'vulture' ? 32 : 28;
        const dx = s.x - drop.x;
        const dy = s.y - drop.y;
        if (dx * dx + dy * dy <= r * r) {
          s.emeralds += drop.amount;
          if (s.isPlayer) {
            this.audio.play('cash');
            this.onEventFeed?.(
              `Looted +${drop.amount} Emerald${drop.amount === 1 ? '' : 's'} from fallen survivor!`,
              'info',
            );
          }
          this.spawnParticles(drop.x, drop.y, '#10b981', 8, 86);
          this.spawnFloat(drop.x, drop.y - 20, `+${drop.amount}E LOOTED`, '#34d399');
          this.deathEmeralds.splice(i, 1);
          collected = true;
          break;
        }
      }
      if (collected) continue;

      // 2. Monster can also walk over and collect/devour dropped Emeralds
      if (m && m.hp > 0) {
        const mdx = m.x - drop.x;
        const mdy = m.y - drop.y;
        if (mdx * mdx + mdy * mdy <= mPickupRSq) {
          this.monsterEmeralds += drop.amount;
          m.xp += 25 * drop.amount;
          m.hp = Math.min(m.maxHp, m.hp + Math.round(m.maxHp * 0.04 * drop.amount));
          if (m.isPlayer) {
            this.audio.play('cash');
            this.onEventFeed?.(
              `Claimed +${drop.amount} Emerald${drop.amount === 1 ? '' : 's'} from fallen prey!`,
              'info',
            );
          } else {
            this.onEventFeed?.(
              `${m.name} devoured ${drop.amount} dropped Emerald${drop.amount === 1 ? '' : 's'}!`,
              'warn',
            );
          }
          this.spawnParticles(drop.x, drop.y, '#f43f5e', 8, 88);
          this.spawnFloat(drop.x, drop.y - 22, `MONSTER +${drop.amount}E`, '#f43f5e');
          this.deathEmeralds.splice(i, 1);
        }
      }
    }
  }

  private updateSupplyDropAndRuinLoot(dt: number): void {
    const drop = this.supplyDrop;
    if (drop && drop.active) {
      drop.timer -= dt;
      if (drop.timer <= 0) {
        this.supplyDrop = null;
      } else {
        for (let si = 0; si < this.survivors.length; si++) {
          const s = this.survivors[si];
          if (!s.alive) continue;
          if (Math.hypot(s.x - drop.x, s.y - drop.y) <= 34) {
            this.supplyDrop = null;
            this.triggerTrapStalkerFootprint(s);
            if (s.isPlayer) {
              this.stats.cratesLooted += 1;
            }
            if (drop.rewardType === 'emerald') {
              s.emeralds += 1;
              if (s.isPlayer) this.audio.play('cash');
              this.spawnParticles(drop.x, drop.y, '#34d399', 12, 95);
              this.spawnFloat(drop.x, drop.y - 24, '+1 CURSED EMERALD!', '#34d399');
            } else if (drop.rewardType === 'upgrade') {
              const rm = s.roomId !== null ? this.rooms[s.roomId] : null;
              let upgraded = false;
              if (rm && !rm.doorBroken && rm.doorLv < Config.DOORS.length - 1) {
                rm.doorLv = Math.min(Config.DOORS.length - 1, rm.doorLv + 2);
                const nd = Config.DOORS[rm.doorLv];
                const mult = s.isPlayer ? this.getPlayerContractModifiers().doorHpMult : 1;
                const scaledHp = Math.max(1, Math.round(nd.hp * mult));
                rm.doorMaxHp = scaledHp;
                rm.doorHp = scaledHp;
                upgraded = true;
                if (s.isPlayer) this.audio.play('build');
                this.spawnParticles(drop.x, drop.y, '#38bdf8', 12, 100);
                this.spawnFloat(drop.x, drop.y - 24, `+2 DOOR LV! (L${rm.doorLv + 1})`, '#7dd3fc');
              } else if (rm && rm.bedLv < Config.BEDS.length - 1) {
                rm.bedLv = Math.min(Config.BEDS.length - 1, rm.bedLv + 2);
                upgraded = true;
                if (s.isPlayer) this.audio.play('build');
                this.spawnParticles(drop.x, drop.y, '#38bdf8', 12, 100);
                this.spawnFloat(drop.x, drop.y - 24, `+2 BED LV! (L${rm.bedLv + 1})`, '#38bdf8');
              }
              if (!upgraded) {
                s.cash += 150;
                if (s.isPlayer) {
                  this.stats.cash += 150;
                  this.audio.play('cash');
                }
                this.spawnParticles(drop.x, drop.y, '#facc15', 12, 100);
                this.spawnFloat(drop.x, drop.y - 24, '+$150 SUPPLY DROP!', '#fde047');
              }
            } else {
              s.cash += 150;
              if (s.isPlayer) {
                this.stats.cash += 150;
                this.audio.play('cash');
              }
              this.spawnParticles(drop.x, drop.y, '#facc15', 12, 100);
              this.spawnFloat(drop.x, drop.y - 24, '+$150 SUPPLY DROP!', '#fde047');
            }
            this.onEventFeed?.(`${s.name} claimed the Cursed Supply Drop!`, 'info');
            break;
          }
        }
      }
    }

    for (let i = this.ruinLoot.length - 1; i >= 0; i--) {
      const pile = this.ruinLoot[i];
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        if (Math.hypot(s.x - pile.x, s.y - pile.y) <= 32) {
          this.triggerTrapStalkerFootprint(s);
          const vultureMult = s.isPlayer && this.activeSurvivorPerk === 'vulture' ? 1.15 : 1;
          const gainedCash = Math.round(pile.cash * vultureMult);
          const gainedEmeralds =
            pile.emeralds > 0 ? Math.max(pile.emeralds, Math.round(pile.emeralds * vultureMult)) : 0;
          s.cash += gainedCash;
          s.emeralds += gainedEmeralds;
          if (s.isPlayer) {
            this.stats.cash += gainedCash;
            this.audio.play('cash');
          }
          this.spawnParticles(pile.x, pile.y, '#facc15', 10, 90);
          this.spawnFloat(
            pile.x,
            pile.y - 22,
            gainedEmeralds > 0 ? `+$${gainedCash} · +${gainedEmeralds} EM` : `+$${gainedCash} LOOT`,
            '#fde047',
          );
          this.ruinLoot.splice(i, 1);
          break;
        }
      }
    }

    // Mimic Crates detonation (Sabotage Arsenal)
    for (let i = this.mimicCrates.length - 1; i >= 0; i--) {
      const crate = this.mimicCrates[i];
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive || s.id === crate.ownerId) continue;
        if (Math.hypot(s.x - crate.x, s.y - crate.y) <= 34) {
          s.stunT = 2.0;
          s.sirenT = 5.0;
          s.vx = 0;
          s.vy = 0;
          s.path = [];
          this.audio.play('bang', 0.8);
          this.shake = Math.max(this.shake, 6);
          this.shockwaves.push({
            x: crate.x,
            y: crate.y,
            r: 10,
            maxR: 92,
            col: '#f43f5e',
            a: 0.95,
          });
          this.spawnParticles(crate.x, crate.y, '#f43f5e', 16, 120);
          this.spawnFloat(crate.x, crate.y - 26, 'MIMIC TRAP! STUNNED 2s', '#f43f5e');
          this.onEventFeed?.(
            `${s.name} triggered a MIMIC CRATE! Stunned 2s & Siren Beacon active (5s)!`,
            'danger',
          );
          this.mimicCrates.splice(i, 1);
          break;
        }
      }
    }

    // Greed Fog high-value corridor packs
    for (let i = this.greedPacks.length - 1; i >= 0; i--) {
      const pack = this.greedPacks[i];
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        if (Math.hypot(s.x - pack.x, s.y - pack.y) <= 32) {
          s.cash += pack.cash;
          s.emeralds += pack.emeralds;
          if (s.isPlayer) {
            this.stats.cash += pack.cash;
            this.audio.play('cash');
          }
          this.spawnParticles(pack.x, pack.y, '#fde047', 12, 95);
          this.spawnFloat(
            pack.x,
            pack.y - 24,
            `+$${pack.cash} · +${pack.emeralds} 💎`,
            '#fde047',
          );
          this.onEventFeed?.(`${s.name} looted a Greed Fog Pack!`, 'info');
          this.greedPacks.splice(i, 1);
          break;
        }
      }
    }

    // Crimson Footprints timer decay
    for (let i = this.crimsonFootprints.length - 1; i >= 0; i--) {
      this.crimsonFootprints[i].timer -= dt;
      if (this.crimsonFootprints[i].timer <= 0) {
        this.crimsonFootprints.splice(i, 1);
      }
    }
  }

  private updateRooms(dt: number): void {
    const m = this.monster;
    const pSurv = this.getPlayerSurvivor();
    const bloodMoonActive = Boolean(this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0);
    const doorRustActive = Boolean(this.nightEvent?.id === 'door_rust' && this.nightEvent.timer > 0);

    const braceWindowNow = Boolean(
      pSurv &&
        pSurv.roomId !== null &&
        this.rooms[pSurv.roomId] &&
        this.isDoorBraceWindowActive(this.rooms[pSurv.roomId]),
    );
    if (braceWindowNow !== this.prevDoorBraceWindow) {
      this.prevDoorBraceWindow = braceWindowNow;
      this.forceHudSync = true;
    }

    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      if (rm.doorFlash > 0) rm.doorFlash = Math.max(0, rm.doorFlash - dt * 5);
      if (rm.doorRecoil > 0) rm.doorRecoil = Math.max(0, rm.doorRecoil - dt * 5.2);
      if ((rm.doorStressPulse ?? 0) > 0) {
        rm.doorStressPulse = Math.max(0, (rm.doorStressPulse ?? 0) - dt * 2.2);
      }
      if ((rm.doorSuppressedT ?? 0) > 0) {
        rm.doorSuppressedT = Math.max(0, (rm.doorSuppressedT ?? 0) - dt);
      }
      if ((rm.doorBraceWarnT ?? 0) > 0) {
        rm.doorBraceWarnT = Math.max(0, (rm.doorBraceWarnT ?? 0) - dt);
      }
      if ((rm.doorBraceFlash ?? 0) > 0) {
        rm.doorBraceFlash = Math.max(0, (rm.doorBraceFlash ?? 0) - dt * 3.8);
      }
      if ((rm.tempClosedT ?? 0) > 0) {
        rm.tempClosedT = Math.max(0, (rm.tempClosedT ?? 0) - dt);
      }
      if ((rm.sosActiveT ?? 0) > 0) {
        rm.sosActiveT = Math.max(0, (rm.sosActiveT ?? 0) - dt);
      }
      if ((rm.sosLastAttackedT ?? 0) > 0) {
        rm.sosLastAttackedT = Math.max(0, (rm.sosLastAttackedT ?? 0) - dt);
      }
      if ((rm.sosPlayerShotMonsterT ?? 0) > 0) {
        rm.sosPlayerShotMonsterT = Math.max(0, (rm.sosPlayerShotMonsterT ?? 0) - dt);
      }
      if ((rm.sosRescueCdT ?? 0) > 0) {
        rm.sosRescueCdT = Math.max(0, (rm.sosRescueCdT ?? 0) - dt);
      }
      if (rm.repairCd > 0) rm.repairCd = Math.max(0, rm.repairCd - dt);
      if (rm.powerCutT > 0) rm.powerCutT = Math.max(0, rm.powerCutT - dt);

      // Active 1.2s Emergency Door Repair channel (+30% max HP + green sparks)
      if (rm.repairActiveT > 0) {
        if (rm.doorBroken) {
          rm.repairActiveT = 0;
          rm.repairHealRemaining = 0;
        } else {
          const repairSlowMult = this.monsterSkillEngine.getDoorRepairSpeedMultiplier(
            m,
            rm.door.x,
            rm.door.y,
          );
          const stepDt = Math.min(dt, rm.repairActiveT);
          const baseHealAmt =
            rm.repairActiveT <= stepDt
              ? rm.repairHealRemaining
              : (rm.repairHealRemaining / rm.repairActiveT) * stepDt;
          const healAmt = baseHealAmt * repairSlowMult;
          rm.doorHp = Math.min(rm.doorMaxHp, rm.doorHp + healAmt);
          rm.repairHealRemaining = Math.max(0, rm.repairHealRemaining - baseHealAmt);
          rm.repairActiveT = Math.max(0, rm.repairActiveT - dt);
          rm.repairSparkT -= dt;
          if (rm.repairSparkT <= 0) {
            rm.repairSparkT = 0.12;
            this.spawnParticles(rm.door.x, rm.door.y, '#4ade80', 3, 68);
          }
        }
      }

      const latchedClosed = rm.ownerId === null && (rm.tempClosedT ?? 0) > 0;
      let nearOwner = false;
      if (!latchedClosed) {
        for (let si = 0; si < this.survivors.length; si++) {
          const s = this.survivors[si];
          if (
            s.alive &&
            (rm.ownerId === null || rm.ownerId === s.id) &&
            (Math.hypot(s.x - rm.door.x, s.y - rm.door.y) < 46 ||
              (rm.ownerId === null && rm.unclaimedHideout && this.inRoom(s.x, s.y, rm)))
          ) {
            nearOwner = true;
            break;
          }
        }
      }
      const targetOpen = latchedClosed ? 0 : nearOwner ? 1 : 0;
      rm.doorOpenAmt += (targetOpen - rm.doorOpenAmt) * Math.min(1, dt * 12);

      let owner: Survivor | null = null;
      if (rm.ownerId !== null) {
        for (let si = 0; si < this.survivors.length; si++) {
          const sv = this.survivors[si];
          if (sv.id === rm.ownerId && sv.alive) {
            owner = sv;
            break;
          }
        }
      }

      // AI Bot SOS Rescue Bounty: Player shot the attacking Monster and drove it off their door
      if (
        owner &&
        !owner.isPlayer &&
        !rm.doorBroken &&
        !rm.isRuined &&
        (rm.sosPlayerShotMonsterT ?? 0) > 0 &&
        (rm.sosRescueCdT ?? 0) <= 0 &&
        pSurv &&
        pSurv.alive
      ) {
        const doorDist =
          m && m.hp > 0 ? this.distanceToDoorBox(rm, m.x, m.y) : 999;
        const monsterDrivenOff =
          !m ||
          m.hp <= 0 ||
          doorDist >= 180 ||
          Boolean(m.woundedEscapeActive) ||
          (m.atkTargetType === 'door' && m.atkTargetId !== rm.id && doorDist >= 125);
        if (monsterDrivenOff) {
          const bounty = 65;
          pSurv.cash += bounty;
          pSurv.carriedLoot += bounty;
          this.stats.cash += bounty;
          rm.sosPlayerShotMonsterT = 0;
          rm.sosActiveT = 0;
          rm.sosRescueCdT = 14.0;
          this.audio.play('cash', 1.0);
          this.spawnParticles(rm.door.x, rm.door.y, '#4ade80', 10, 95);
          this.spawnFloat(rm.door.x, rm.door.y - 30, 'SAVED!', '#4ade80');
          this.spawnFloat(pSurv.x, pSurv.y - 34, `RESCUE BOUNTY +$${bounty}!`, '#38bdf8');
          this.onEventFeed?.(`Drove Monster off ${owner.name}'s door — RESCUE BOUNTY +$${bounty}!`, 'info');
          this.forceHudSync = true;
        }
      }
      if (!owner) {
        rm.doorZoneAlert = Math.max(0, (rm.doorZoneAlert ?? 0) - dt * 4);
        continue;
      }

      const powerCutActive = rm.powerCutT > 0;

      // Smooth doorway danger-zone floor telegraph intensity (only when room has armed defenses)
      let hasArmedDefense = false;
      if (!powerCutActive && this.phase !== 'PREP') {
        for (let si = 0; si < rm.slots.length; si++) {
          const sb = rm.slots[si].building;
          if (sb && (sb.kind === 'turret' || sb.kind === 'frost') && sb.stun <= 0) {
            hasArmedDefense = true;
            break;
          }
        }
      }
      let targetZoneAlert = 0;
      if (hasArmedDefense && m && m.hp > 0 && this.phase === 'NIGHT') {
        if (this.isPointInRoomKillZone(rm, m.x, m.y)) {
          targetZoneAlert = 1.0;
        } else if (Math.hypot(m.x - rm.door.outX, m.y - rm.door.outY) <= 165) {
          targetZoneAlert = 0.42;
        }
      }
      const curAlert = rm.doorZoneAlert ?? 0;
      rm.doorZoneAlert = curAlert + (targetZoneAlert - curAlert) * Math.min(1, dt * (targetZoneAlert > curAlert ? 7.5 : 4.2));

      for (let slotIdx = 0; slotIdx < rm.slots.length; slotIdx++) {
        const sl = rm.slots[slotIdx];
        if ((sl.unlockFlash ?? 0) > 0) {
          sl.unlockFlash = Math.max(0, (sl.unlockFlash ?? 0) - dt * 2.2);
        }
        const b = sl.building;
        if (!b) continue;
        if (b.recoil > 0) b.recoil = Math.max(0, b.recoil - dt * 8);
        if (b.buildAnim > 0) b.buildAnim = Math.max(0, b.buildAnim - dt * 3.8);
        if (b.pulseAnim > 0) b.pulseAnim = Math.max(0, b.pulseAnim - dt * 4.5);
        if (b.muzzleT > 0) b.muzzleT = Math.max(0, b.muzzleT - dt);
        if (b.beamT > 0) b.beamT = Math.max(0, b.beamT - dt);

        const boostMult = 1 + getSlotOverclockBonus(rm, slotIdx);

        if (b.kind === 'printer') {
          if (powerCutActive) continue;
          b.printT += dt;
          if (b.printT >= 1.15) {
            b.printT = 0;
            b.pulseAnim = 1.0;
            this.spawnParticles(sl.x, sl.y - 12, boostMult > 1 ? '#fde047' : '#4ade80', 3, 38);
            if (owner.isPlayer) {
              const bloodMoonMult = bloodMoonActive ? 2 : 1;
              const incVal =
                Math.round(
                  Config.PRINTERS[b.lv].inc *
                    boostMult *
                    this.getPlayerContractModifiers().incomeMult *
                    bloodMoonMult *
                    10,
                ) / 10;
              this.spawnFloat(
                sl.x + (Math.random() - 0.5) * 10,
                sl.y - 20,
                `+$${incVal}`,
                boostMult > 1 ? '#fde047' : '#4ade80',
              );
            }
          }
        } else if (b.kind === 'overclock') {
          // Pure synergy pylon: subtle ambient pulse when boosting at least one orthogonal neighbor
          b.printT += dt;
          if (b.printT >= 1.6) {
            b.printT = 0;
            const neighbors = getOrthogonalSlotIndices(slotIdx);
            let hasTarget = false;
            for (let ni = 0; ni < neighbors.length; ni++) {
              const nb = rm.slots[neighbors[ni]]?.building;
              if (nb && nb.kind !== 'overclock') {
                hasTarget = true;
                break;
              }
            }
            if (hasTarget) {
              b.pulseAnim = 1.0;
              this.spawnParticles(sl.x, sl.y - 10, '#facc15', 2, 28);
            }
          }
        } else if (b.kind === 'drone') {
          // Repair Drone: passively sends glowing cyan beam to heal intact damaged door (50% during Door Rust)
          if (!rm.doorBroken && rm.doorHp < rm.doorMaxHp) {
            const cfg = Config.REPAIR_DRONES[b.lv];
            const rustMult = doorRustActive ? 0.5 : 1;
            const cursedAuraMult = this.monsterSkillEngine.getDoorRepairSpeedMultiplier(
              m,
              rm.door.x,
              rm.door.y,
            );
            const siegeSuppressedMult = (rm.doorSuppressedT ?? 0) > 0 ? 0.45 : 1;
            const hps = cfg.hps * boostMult * rustMult * cursedAuraMult * siegeSuppressedMult;
            rm.doorHp = Math.min(rm.doorMaxHp, rm.doorHp + hps * dt);
            b.beamT = 0.22;
            b.beamTx = rm.door.x;
            b.beamTy = rm.door.y;
            b.printT += dt;
            if (b.printT >= 0.45) {
              b.printT = 0;
              b.pulseAnim = 0.7;
              this.spawnParticles(rm.door.x, rm.door.y, '#22d3ee', 2, 48);
            }
          }
        } else if (b.kind === 'frost') {
          if (b.stun > 0) {
            b.stun = Math.max(0, b.stun - dt);
            continue;
          }
          if (b.cd > 0) b.cd -= dt;
          if (this.phase !== 'PREP' && b.cd <= 0) {
            const cfg = Config.FROST_COILS[b.lv];
            const effectiveSlow = Math.min(
              Config.FROST_MAX_SLOW,
              cfg.slow * (1 + (boostMult - 1) * 0.4),
            );
            const monsterInRange =
              m && m.hp > 0 && this.canRoomDefenseTarget(rm, m.x, m.y, cfg.rng);
            if (monsterInRange && m) {
              b.cd = cfg.cd / boostMult;
              b.pulseAnim = 1.0;
              b.beamT = 0.32;
              b.beamTx = m.x;
              b.beamTy = m.y - 16;

              m.slowPct = Math.max(m.slowPct, effectiveSlow);
              m.slowT = Math.max(m.slowT, cfg.dur);

              const pulseDmg = cfg.dps * cfg.cd * boostMult;
              this.applyDamageToMonster(pulseDmg, owner.isPlayer, {
                particleCol: '#7dd3fc',
                fromTurretOrGun: true,
              });
              this.spawnParticles(m.x, m.y - 14, '#bae6fd', 4, 65);
              if (owner.isPlayer) this.audio.play('laser', 0.65);
            } else {
              const nearZ = this.findNearestRoomDefenseZombie(rm, sl.x, sl.y, cfg.rng);
              if (nearZ) {
                b.cd = cfg.cd / boostMult;
                b.pulseAnim = 1.0;
                b.beamT = 0.32;
                b.beamTx = nearZ.x;
                b.beamTy = nearZ.y - 10;
                const pulseDmg = cfg.dps * cfg.cd * boostMult;
                const slowAmt = nearZ.archetype === 'brute' ? effectiveSlow * 0.72 : effectiveSlow;
                nearZ.slowPct = Math.max(nearZ.slowPct ?? 0, slowAmt);
                nearZ.slowT = Math.max(nearZ.slowT ?? 0, cfg.dur);
                this.applyDamageToZombie(nearZ, pulseDmg, owner.id, 0, 0, 'turret');
                this.spawnParticles(nearZ.x, nearZ.y - 10, '#bae6fd', 4, 65);
                if (owner.isPlayer) this.audio.play('laser', 0.65);
              }
            }
          }
        } else {
          // Auto Turret (strict own-room & doorway porch kill-zone + 0.32s lock-on telegraph)
          if (b.stun > 0) {
            b.stun = Math.max(0, b.stun - dt);
            b.lockActive = false;
            b.lockT = Math.max(0, (b.lockT ?? 0) - dt * 2.5);
            b.lockChirpDone = false;
            continue;
          }
          if (b.cd > 0) b.cd -= dt;
          if (powerCutActive || this.phase === 'PREP') {
            b.lockActive = false;
            b.lockT = Math.max(0, (b.lockT ?? 0) - dt * 2.5);
            b.lockChirpDone = false;
            continue;
          }
          const cfg = Config.TURRETS[b.lv];
          const roomDefenseSearchRng = Math.max(cfg.rng, 340);
          const rawDecoy = this.monsterRaceEngine.findDecoyShadowInRange(
            sl.x,
            sl.y,
            roomDefenseSearchRng,
          );
          const nearDecoy =
            rawDecoy && this.canRoomDefenseTarget(rm, rawDecoy.x, rawDecoy.y, cfg.rng)
              ? rawDecoy
              : null;
          const rawDemon = nearDecoy
            ? null
            : this.monsterSkillEngine.findNearestAlliedDemon(sl.x, sl.y, roomDefenseSearchRng);
          const nearAlliedDemon =
            rawDemon && this.canRoomDefenseTarget(rm, rawDemon.x, rawDemon.y, cfg.rng)
              ? rawDemon
              : null;
          const monsterAttackingOwnDoor = Boolean(
            m &&
              !rm.doorBroken &&
              m.atkTargetType === 'door' &&
              m.atkTargetId === rm.id &&
              m.atkPhase &&
              m.atkPhase !== 'idle',
          );
          const monsterCanBeTargeted =
            m &&
            m.hp > 0 &&
            !this.monsterRaceEngine.isMonsterInvisible() &&
            (this.canRoomDefenseTarget(rm, m.x, m.y, cfg.rng) ||
              (monsterAttackingOwnDoor && this.isPointInRoomKillZone(rm, m.x, m.y)));
          const monsterDist =
            monsterCanBeTargeted && m ? Math.hypot(m.x - sl.x, m.y - sl.y) : Infinity;
          const monsterInRange = Boolean(monsterCanBeTargeted);
          const nearZombie = this.findNearestRoomDefenseZombie(rm, sl.x, sl.y, cfg.rng);
          const targetIsDecoy = nearDecoy !== null;
          const targetIsAlliedDemon = !targetIsDecoy && nearAlliedDemon !== null;
          const targetIsZombie =
            !targetIsDecoy &&
            !targetIsAlliedDemon &&
            nearZombie !== null &&
            (!monsterInRange ||
              Math.hypot(nearZombie.x - sl.x, nearZombie.y - sl.y) < monsterDist);

          if (targetIsDecoy || targetIsAlliedDemon || monsterInRange || targetIsZombie) {
            const tx =
              targetIsDecoy && nearDecoy
                ? nearDecoy.x
                : targetIsAlliedDemon && nearAlliedDemon
                  ? nearAlliedDemon.x
                  : targetIsZombie && nearZombie
                    ? nearZombie.x
                    : m!.x;
            const ty =
              targetIsDecoy && nearDecoy
                ? nearDecoy.y - 6
                : targetIsAlliedDemon && nearAlliedDemon
                  ? nearAlliedDemon.y - 6
                  : targetIsZombie && nearZombie
                    ? nearZombie.y - 8
                    : m!.y - 14;
            const targetAng = Math.atan2(ty - sl.y, tx - sl.x);
            let diff = targetAng - b.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            b.angle += diff * Math.min(1, dt * 11.5);

            b.lockActive = true;
            b.lockMaxT = TURRET_LOCK_DURATION;
            b.lockTx = tx;
            b.lockTy = ty;
            b.lockT = Math.min(TURRET_LOCK_DURATION, (b.lockT ?? 0) + dt);

            if (!b.lockChirpDone && b.lockT >= 0.04) {
              b.lockChirpDone = true;
              if (monsterInRange && (m?.isPlayer || owner.isPlayer)) {
                this.audio.play('turretLock', 0.45);
              }
            }

            if (b.lockT >= TURRET_LOCK_DURATION && b.cd <= 0) {
              const bloodMoonFireMult = bloodMoonActive ? 1.2 : 1;
              const shotCd = cfg.cd / (boostMult * bloodMoonFireMult);
              b.cd = shotCd;
              b.recoil = 1;
              b.muzzleT = 0.11;
              const mx = sl.x + Math.cos(b.angle) * 16;
              const my = sl.y - 10 + Math.sin(b.angle) * 16;
              const turretDmgMult = owner.isPlayer
                ? this.getPlayerContractModifiers().damageMult
                : 1;
              const proj: Projectile = {
                x: mx,
                y: my,
                px: mx,
                py: my,
                tx,
                ty,
                speed: cfg.laser ? 780 : 560,
                dmg: cfg.dps * cfg.cd * turretDmgMult,
                col: cfg.laser ? '#38bdf8' : '#facc15',
                isPlayer: owner.isPlayer,
                laser: cfg.laser,
                knockback: 0,
                source: 'turret',
                targetZombieId: targetIsZombie && nearZombie ? nearZombie.id : undefined,
                shooterId: targetIsZombie ? owner.id : undefined,
                sourceRoomId: rm.id,
                sourceSlotIdx: slotIdx,
              };
              // Room turret bolts fire out of their own doorway lane and must never be absorbed by their own closed door.
              this.doorGrateProjectiles.add(proj);
              if (targetIsDecoy) {
                this.decoyShadowProjectiles.add(proj);
              } else if (targetIsAlliedDemon && nearAlliedDemon) {
                this.alliedDemonProjectiles.set(proj, nearAlliedDemon.id);
              }
              this.projectiles.push(proj);
              this.spawnParticles(mx, my, cfg.laser ? '#7dd3fc' : '#fde047', 3, 70);
              if (owner.isPlayer || (monsterInRange && m?.isPlayer)) {
                this.audio.play(cfg.laser ? 'laser' : 'turret', owner.isPlayer ? 0.9 : 0.55);
              }
            }
          } else {
            b.lockActive = false;
            b.lockT = Math.max(0, (b.lockT ?? 0) - dt * 1.9);
            if (b.lockT <= 0.02) b.lockChirpDone = false;
          }
        }
      }
    }
  }

  private updateMonster(dt: number): void {
    const m = this.monster;
    if (!m || m.hp <= 0) return;

    if (m.hitT > 0) m.hitT = Math.max(0, m.hitT - dt);
    if (m.atkAnimT > 0) m.atkAnimT = Math.max(0, m.atkAnimT - dt);
    if (m.roarT > 0) m.roarT = Math.max(0, m.roarT - dt);
    if (m.atkCd > 0) m.atkCd -= dt;
    if ((m.siegeArmorT ?? 0) > 0) m.siegeArmorT = Math.max(0, (m.siegeArmorT ?? 0) - dt);
    if ((m.dodgeCd ?? 0) > 0) m.dodgeCd = Math.max(0, (m.dodgeCd ?? 0) - dt);
    if ((m.dodgeIframeT ?? 0) > 0) m.dodgeIframeT = Math.max(0, (m.dodgeIframeT ?? 0) - dt);
    if ((m.perfectBuffT ?? 0) > 0) m.perfectBuffT = Math.max(0, (m.perfectBuffT ?? 0) - dt);
    if ((m.perfectFlashT ?? 0) > 0) m.perfectFlashT = Math.max(0, (m.perfectFlashT ?? 0) - dt);
    m.outOfCombatT = (m.outOfCombatT ?? 0) + dt;
    if (m.stepAudioT > 0) m.stepAudioT -= dt;
    if (m.trailT > 0) m.trailT -= dt;
    if (m.slowT > 0) {
      m.slowT = Math.max(0, m.slowT - dt);
      if (m.slowT <= 0) m.slowPct = 0;
    }
    m.facingSmooth += (m.facing - m.facingSmooth) * Math.min(1, dt * 14);
    m.lungeX *= Math.exp(-13 * dt);
    m.lungeY *= Math.exp(-13 * dt);

    // Step 3-phase Heavy Juggernaut melee state machine (windup -> cleave -> recover -> idle)
    if (m.atkPhase && m.atkPhase !== 'idle') {
      m.atkPhaseT = Math.max(0, (m.atkPhaseT ?? 0) - dt);
      if (m.atkPhaseT <= 0) {
        if (m.atkPhase === 'windup') {
          m.atkPhase = 'cleave';
          m.atkPhaseT = MONSTER_CLEAVE_DUR;
          this.resolveMonsterCleave();
        } else if (m.atkPhase === 'cleave') {
          m.atkPhase = 'recover';
          m.atkPhaseT = MONSTER_RECOVER_DUR;
        } else {
          m.atkPhase = 'idle';
          m.atkPhaseT = 0;
          m.atkTargetType = null;
          m.atkTargetId = null;
        }
      }
    }

    for (const k of ['roar', 'frenzy', 'dash'] as const) {
      if (m.skills[k].cd > 0) m.skills[k].cd = Math.max(0, m.skills[k].cd - dt);
      if (m.skills[k].act > 0) m.skills[k].act = Math.max(0, m.skills[k].act - dt);
    }
    if (m.blackoutCd > 0) m.blackoutCd = Math.max(0, m.blackoutCd - dt);
    if (m.blackoutT > 0) m.blackoutT = Math.max(0, m.blackoutT - dt);
    if (m.phantomStepCd > 0) m.phantomStepCd = Math.max(0, m.phantomStepCd - dt);
    if (m.phantomStepT > 0) m.phantomStepT = Math.max(0, m.phantomStepT - dt);

    for (let i = m.afterimages.length - 1; i >= 0; i--) {
      m.afterimages[i].a -= dt * 3.5;
      if (m.afterimages[i].a <= 0) m.afterimages.splice(i, 1);
    }

    if (this.phase === 'PREP') {
      m.x = Config.CENTER_X;
      m.y = Config.CENTER_Y;
      m.state = 'IDLE';
      m.hunterChaseActive = false;
      // Swirling ritual energy embers (intensify during final 5s countdown!)
      const intense = this.phaseTimer <= 5.0;
      if (m.trailT <= 0) {
        m.trailT = intense ? 0.055 : 0.14;
        const ang = Math.random() * 6.283;
        const rad = Config.CIRCLE_R * (0.45 + Math.random() * 0.65);
        this.spawnParticles(
          Config.CENTER_X + Math.cos(ang) * rad,
          Config.CENTER_Y + Math.sin(ang) * rad,
          intense && Math.random() < 0.55 ? '#f43f5e' : '#c084fc',
          intense ? 2 : 1,
          intense ? 56 : 32,
        );
      }
      return;
    }

    // Passive Threat XP accumulation during NIGHT so Monster scales steadily through LV.2 / LV.3 / LV.4
    if (this.phase === 'NIGHT') {
      this.addMonsterXp(Config.MONSTER_NIGHT_PASSIVE_XP_PER_SEC * dt);

      if (m.isPlayer && this.activeMonsterRelic === 'bloodhound') {
        this.bloodhoundTimer += dt;
        if (this.bloodhoundTimer >= 20) {
          this.bloodhoundTimer -= 20;
          let richestOwner: Survivor | null = null;
          let richestRoom: Room | null = null;
          for (let ri = 0; ri < this.rooms.length; ri++) {
            const rm = this.rooms[ri];
            if (rm.ownerId === null) continue;
            let owner: Survivor | null = null;
            for (let si = 0; si < this.survivors.length; si++) {
              const sv = this.survivors[si];
              if (sv.id === rm.ownerId && sv.alive) {
                owner = sv;
                break;
              }
            }
            if (!owner) continue;
            if (!richestOwner || owner.cash > richestOwner.cash) {
              richestOwner = owner;
              richestRoom = rm;
            }
          }
          if (richestOwner && richestRoom) {
            this.spawnFloat(
              m.x,
              m.y - 38,
              `BLOODHOUND: ROOM #${richestRoom.id + 1}`,
              '#ef4444',
            );
            this.onEventFeed?.(
              `Bloodhound scent: ${richestOwner.name}'s Room #${richestRoom.id + 1} holds $${Math.floor(richestOwner.cash)}`,
              'info',
            );
          }
        }
      }

      // Awareness & hunterChaseActive are strictly driven by true directional vision cone (never map-wide omniscience!)
      if ((m.alertFlashT ?? 0) > 0) {
        m.alertFlashT = Math.max(0, (m.alertFlashT ?? 0) - dt);
      }
    } else {
      m.hunterChaseActive = false;
      m.awarenessState = 'PATROL';
      this.bloodhoundTimer = 0;
    }

    // Daylight light-burn pressure (suppressed underground inside the Hell Zone,
    // or inside the Center Summoning Circle while Hell Zone is locked below Lv.10)
    const inCenterCircleShelter =
      !this.isHellZoneUnlocked() &&
      Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) <= Config.CIRCLE_R + 18;
    if (this.phase === 'DAY' && !this.hellZone.isInside(m.x, m.y) && !inCenterCircleShelter) {
      m.hp = Math.max(1, m.hp - 3 * dt);
      if (Math.random() < 0.25) {
        this.spawnParticles(m.x + (Math.random() - 0.5) * 20, m.y - 18, '#fde047', 1, 28);
      }
    }

    // AI Monster Night Overrides: Auto-Draft Skills, Bloodline Abilities, Blackout, Phantom Step, Blood Bait
    if (this.phase === 'NIGHT') {
      if (!m.isPlayer && this.monsterSkillEngine.activeDraft) {
        const opts = this.monsterSkillEngine.activeDraft.options;
        if (opts.length > 0) {
          const pick = opts[Math.random() < 0.5 ? 0 : opts.length - 1];
          const replaceId = this.monsterSkillEngine.activeDraft.requiresReplace
            ? this.monsterSkillEngine.slottedSkills[0]
            : undefined;
          this.selectMonsterDraftSkill(pick, replaceId);
        }
      }
      if (
        !m.isPlayer &&
        !m.woundedEscapeActive &&
        !this.hellZone.isInside(m.x, m.y) &&
        this.monsterRaceEngine.mana >= 30 &&
        Math.random() < dt * 0.45
      ) {
        // AI Monster leverages its spawned Bloodline's unlocked abilities (respecting progression unlocks & mana)
        for (const slot of [2, 1, 0] as const) {
          const res = this.activateMonsterRaceAbility(slot);
          if (res.ok) break;
        }
      }
      // Smooth dusk/night atmosphere replaces jarring auto-blackout slams at nightfall.
      if (this.distantGrowlCd > 0) this.distantGrowlCd = Math.max(0, this.distantGrowlCd - dt);
      if (
        !m.isPlayer &&
        m.evolutions.includes('phantom_step') &&
        m.phantomStepCd <= 0 &&
        m.phantomStepT <= 0
      ) {
        let nearTurretedRoom = m.hitT > 0;
        if (!nearTurretedRoom) {
          for (let ri = 0; ri < this.rooms.length; ri++) {
            const rm = this.rooms[ri];
            if (rm.ownerId === null || rm.doorBroken) continue;
            if (Math.hypot(rm.door.x - m.x, rm.door.y - m.y) <= 210) {
              for (let si = 0; si < rm.slots.length; si++) {
                if (rm.slots[si].building?.kind === 'turret') {
                  nearTurretedRoom = true;
                  break;
                }
              }
            }
            if (nearTurretedRoom) break;
          }
        }
        if (nearTurretedRoom) {
          this.triggerMonsterPhantomStep();
        }
      }
      const baitSteered = steerMonsterToBaitedRoom(
        dt,
        m,
        this.rooms,
        this.survivors,
        this.bloodBait,
        this.nav,
        this.baitNavCache,
      );
      if (!baitSteered && !m.isPlayer && !m.hunterChaseActive) {
        // Pursue active Mimic Crate Siren Beacon if any survivor is revealed
        let sirenSurvivor: Survivor | null = null;
        for (let si = 0; si < this.survivors.length; si++) {
          const sv = this.survivors[si];
          if (sv.alive && sv.sirenT > 0) {
            sirenSurvivor = sv;
            break;
          }
        }
        if (sirenSurvivor) {
          const sRm = sirenSurvivor.roomId !== null ? this.rooms[sirenSurvivor.roomId] : null;
          const tx = sRm && !sRm.doorBroken && this.inOwnRoom(sirenSurvivor) ? sRm.door.outX : sirenSurvivor.x;
          const ty = sRm && !sRm.doorBroken && this.inOwnRoom(sirenSurvivor) ? sRm.door.outY : sirenSurvivor.y;
          const sdx = tx - m.x;
          const sdy = ty - m.y;
          const sd = Math.hypot(sdx, sdy);
          if (sd > 14) {
            m.vx = sdx / sd;
            m.vy = sdy / sd;
            if (Math.abs(m.vx) > 0.1) m.facing = m.vx > 0 ? 1 : -1;
          }
        }
      }
    }

    const slowMoveMult = m.slowT > 0 ? Math.max(1 - Config.FROST_MAX_SLOW, 1 - m.slowPct) : 1;
    const windupMoveMult = m.atkPhase === 'windup' ? 0.42 : m.atkPhase === 'recover' ? 0.78 : 1;
    const hunterMult = m.hunterChaseActive ? Config.MONSTER_HUNTER_SPEED_MULT : 1;
    const phantomStepMult = m.phantomStepT > 0 ? 1.45 : 1;
    const bloodMoonMult =
      this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0 ? 1.15 : 1;

    const mag = Math.hypot(m.vx, m.vy);
    let trapStalkerMult = 1;
    if (
      mag > 0.05 &&
      m.evolutions.includes('trap_stalker') &&
      this.crimsonFootprints.length > 0
    ) {
      const nvx = m.vx / Math.max(1, mag);
      const nvy = m.vy / Math.max(1, mag);
      for (let fi = 0; fi < this.crimsonFootprints.length; fi++) {
        const fp = this.crimsonFootprints[fi];
        const fdx = fp.x - m.x;
        const fdy = fp.y - m.y;
        const fd = Math.hypot(fdx, fdy);
        if (fd < 24 || (fd > 0 && (fdx / fd) * nvx + (fdy / fd) * nvy > 0.35)) {
          trapStalkerMult = 1.2;
          break;
        }
      }
    }

    let sawtoothMult = 1;
    if (this.phase === 'NIGHT') {
      let isSurge: boolean;
      if (!m.isPlayer && m.directorSpeedMult !== undefined) {
        // Driven by Brain 1's 4-stage Menace Sawtooth Director (BUILD_UP -> SUSTAIN_PEAK -> PEAK_FADE -> BREATHER)
        sawtoothMult = m.directorSpeedMult;
        isSurge = Boolean(m.directorSurge);
      } else {
        const elapsedNight = Math.max(0, Config.NIGHT_TIME - this.phaseTimer);
        const saw = computeSawtoothNightIntensity(elapsedNight, this.nightCount);
        sawtoothMult = saw.speedMult;
        isSurge = saw.surge;
      }
      if (isSurge && !this.sawtoothWasSurge && this.distantGrowlCd <= 0) {
        this.distantGrowlCd = 11;
        this.audio.play('distantGrowl', 0.58);
      }
      this.sawtoothWasSurge = isSurge;
    } else {
      this.sawtoothWasSurge = false;
    }

    const perfectSpdMult = (m.perfectBuffT ?? 0) > 0 ? PERFECT_DODGE_SPEED_MULT : 1;
    // Wounded Escape visible limp: slightly slower with rhythmic limp cadence so bold players can chase it down
    const woundedLimpMult = m.woundedEscapeActive
      ? MONSTER_WOUNDED_SPEED_MULT * (0.91 + 0.14 * Math.abs(Math.sin(m.walkPhase * 1.4)))
      : 1;
    const isSurging =
      this.monsterRaceEngine.isPhysicallySurging() ||
      this.monsterSkillEngine.isPhysicallyDashing();
    const isBursting = isSurging || m.skills.dash.act > 0 || m.phantomStepT > 0;
    const rawSpd =
      m.speed *
      sawtoothMult *
      trapStalkerMult *
      phantomStepMult *
      bloodMoonMult *
      hunterMult *
      perfectSpdMult *
      woundedLimpMult *
      this.monsterSkillEngine.getMoveSpeedMultiplier(m.y) *
      this.monsterRaceEngine.getMoveSpeedMultiplier() *
      (m.skills.frenzy.act > 0 ? 1.22 : 1) *
      (m.skills.dash.act > 0 ? 1.58 : 1) *
      slowMoveMult *
      windupMoveMult;
    // Hard velocity ceiling prevents stacked multipliers from ever looking like a teleport
    const maxAllowedSpd = m.speed * (isBursting ? 2.15 : 1.62);
    const spd = Math.min(rawSpd, maxAllowedSpd);
    const prevX = m.x;
    const prevY = m.y;

    if ((m.dodgeT ?? 0) > 0) {
      m.dodgeT = Math.max(0, (m.dodgeT ?? 0) - dt);
      const dashStep = Math.min(16, MONSTER_DODGE_SPEED * dt);
      this.nav.moveWithCollision(
        m,
        (m.dodgeDirX ?? 0) * dashStep,
        (m.dodgeDirY ?? 0) * dashStep,
        this.rooms,
        true,
      );
      m.moveVelX = (m.dodgeDirX ?? 0) * MONSTER_DODGE_SPEED * 0.5;
      m.moveVelY = (m.dodgeDirY ?? 0) * MONSTER_DODGE_SPEED * 0.5;
      if (m.afterimages.length < 7) {
        m.afterimages.push({
          x: m.x,
          y: m.y,
          facing: m.facing,
          a: 0.72,
        });
      }
    } else {
      // Weighted heavy mass inertia for predatory Monster movement
      // When a telegraphed dash/leap is physically traversing this frame, attenuate regular steering so it never double-displaces
      const surgeSteerScale = isSurging ? 0.22 : 1.0;
      const desVx = mag > 0.05 ? (m.vx / Math.max(1, mag)) * spd * surgeSteerScale : 0;
      const desVy = mag > 0.05 ? (m.vy / Math.max(1, mag)) * spd * surgeSteerScale : 0;
      const dashBoost = m.skills.dash.act > 0 || m.phantomStepT > 0 ? 18 : 10.5;
      const blend = Math.min(1, dt * (mag > 0.05 ? dashBoost : 12.5));
      m.moveVelX = (m.moveVelX ?? 0) + (desVx - (m.moveVelX ?? 0)) * blend;
      m.moveVelY = (m.moveVelY ?? 0) + (desVy - (m.moveVelY ?? 0)) * blend;
      const mvMag = Math.hypot(m.moveVelX, m.moveVelY);
      if (mvMag > 4) {
        const maxFrameStep = Math.max(10, maxAllowedSpd * dt * 1.12);
        let stepX = m.moveVelX * dt;
        let stepY = m.moveVelY * dt;
        const stepLen = Math.hypot(stepX, stepY);
        if (stepLen > maxFrameStep) {
          const clampScale = maxFrameStep / stepLen;
          stepX *= clampScale;
          stepY *= clampScale;
        }
        this.nav.moveWithCollision(m, stepX, stepY, this.rooms, true);
        if (
          (m.skills.dash.act > 0 ||
            this.monsterSkillEngine.shadowDashTimer > 0 ||
            this.monsterRaceEngine.hunterLeapTimer > 0 ||
            this.monsterRaceEngine.emeraldSurgeTimer > 0 ||
            m.phantomStepT > 0 ||
            m.hunterChaseActive) &&
          Math.random() <
            (m.skills.dash.act > 0 ||
            this.monsterSkillEngine.shadowDashTimer > 0 ||
            this.monsterRaceEngine.hunterLeapTimer > 0 ||
            this.monsterRaceEngine.emeraldSurgeTimer > 0 ||
            m.phantomStepT > 0
              ? 0.58
              : 0.22)
        ) {
          m.afterimages.push({
            x: m.x,
            y: m.y,
            facing: m.facing,
            a:
              m.skills.dash.act > 0 ||
              this.monsterSkillEngine.shadowDashTimer > 0 ||
              this.monsterRaceEngine.hunterLeapTimer > 0 ||
              this.monsterRaceEngine.emeraldSurgeTimer > 0 ||
              m.phantomStepT > 0
                ? 0.65
                : 0.42,
          });
        }
      } else if (mag <= 0.05) {
        m.moveVelX = 0;
        m.moveVelY = 0;
      }
    }

    if (this.monsterKnockbackAccum > 0) {
      this.monsterKnockbackAccum = Math.max(0, this.monsterKnockbackAccum - dt * 32);
    }

    // Track stuck duration cleanly without any instant coordinate snapping (BotController & moveWithCollision corner-slide resolve blockages physically)
    let nearClosedDoor = false;
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      if (!rm.doorBroken && this.distanceToDoorBox(rm, m.x, m.y) <= m.radius + 48) {
        nearClosedDoor = true;
        break;
      }
    }
    if (mag > 0.1 && !nearClosedDoor && m.atkAnimT <= 0 && m.atkCd <= 0) {
      m.stuckTimer += dt;
      if (m.stuckTimer >= 0.45) {
        m.lastCheckX = m.x;
        m.lastCheckY = m.y;
        m.stuckTimer = 0;
      }
    } else {
      m.stuckTimer = 0;
      m.lastCheckX = m.x;
      m.lastCheckY = m.y;
    }

    const distMoved = Math.hypot(m.x - prevX, m.y - prevY);
    const speedNow = distMoved / Math.max(0.001, dt);
    if (m.roarT > 0) m.state = 'ROAR';
    else if (m.skills.dash.act > 0 || m.phantomStepT > 0) m.state = 'DASH';
    else if (m.atkAnimT > 0) m.state = 'ATTACK';
    else if (m.hitT > 0) m.state = 'HURT';
    else if (speedNow >= 3) {
      m.state = 'WALK';
      m.walkPhase += Math.max(dt * 7.5, distMoved * 0.07);
      if (m.trailT <= 0) {
        m.trailT = m.skills.frenzy.act > 0 ? 0.06 : 0.11;
        this.spawnParticles(
          m.x + (Math.random() - 0.5) * 14,
          m.y + 4,
          m.skills.frenzy.act > 0 ? '#fb7185' : '#4c1d95',
          1,
          24,
        );
      }
      if (m.stepAudioT <= 0) {
        m.stepAudioT = m.skills.frenzy.act > 0 ? 0.28 : 0.42;
        const stepVol = m.isPlayer ? 0.85 : Math.max(0.18, this.getMonsterThreatProximity());
        if (m.isPlayer || stepVol > 0.2) {
          this.audio.play('monsterStep', stepVol);
        }
      }
    } else m.state = 'IDLE';

    // Decay active crimson blood trail decals in-place (zero allocations)
    for (let bi = 0; bi < this.monsterBloodPool.length; bi++) {
      const drop = this.monsterBloodPool[bi];
      if (!drop.active) continue;
      drop.life -= dt;
      if (drop.life <= 0) {
        drop.active = false;
      }
    }

    // Wounded Escape Phase: leave glowing crimson blood trail + subtle labored wounded audio cues
    if (m.woundedEscapeActive || (m.maxHp > 0 && m.hp / m.maxHp <= Config.MONSTER_RETREAT_HP_PCT)) {
      this.monsterBloodTrailT -= dt;
      if (this.monsterBloodTrailT <= 0 && (speedNow >= 10 || m.woundedEscapeActive)) {
        this.monsterBloodTrailT = speedNow >= 10 ? 0.24 : 0.72;
        this.spawnMonsterBloodDrop(m.x, m.y);
        this.spawnParticles(m.x + (Math.random() - 0.5) * 10, m.y, '#e11d48', 2, 34);
      }
      if (m.woundedEscapeActive) {
        this.monsterWoundedAudioT -= dt;
        if (this.monsterWoundedAudioT <= 0) {
          this.monsterWoundedAudioT = 2.35;
          const prox = Math.max(0.22, this.getMonsterThreatProximity());
          if (prox > 0.24) {
            this.audio.play('monsterWounded', prox);
          }
        }
      }
    } else {
      this.monsterBloodTrailT = 0;
      this.monsterWoundedAudioT = 0;
    }

    // Modest center summoning circle trickle ONLY (no free corridor regen so player damage feels permanent!)
    const inCenterSanctuary =
      Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) <= Config.CIRCLE_R + 12;
    if (inCenterSanctuary && m.hp < m.maxHp && (this.phase === 'DAY' || (m.outOfCombatT ?? 0) >= 3.0)) {
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.014 * dt);
      if (Math.random() < 0.16) this.spawnParticles(m.x, m.y - 6, '#c084fc', 1, 26);
    }

    this.monsterTryAttack(false);
  }

  private updateProjectiles(dt: number): void {
    const m = this.monster;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.px = p.x;
      p.py = p.y;
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = p.speed * dt;
      const arriving = d <= step + 10;
      const nextX = arriving ? p.tx : p.x + (dx / Math.max(0.0001, d)) * step;
      const nextY = arriving ? p.ty : p.y + (dy / Math.max(0.0001, d)) * step;

      // 1. Closed Door / Wall protection for survivor-fired projectiles (excluding door-grate shots vs Monster)
      const isSurvivorShot = p.shooterId !== undefined;
      if (
        isSurvivorShot &&
        !this.doorGrateProjectiles.has(p) &&
        (p.py >= -4 || nextY >= -4) &&
        this.isSegmentBlockedByWallOrClosedDoor(p.px, p.py, nextX, nextY)
      ) {
        this.spawnParticles(p.px, p.py, '#94a3b8', 3, 55);
        this.projectiles.splice(i, 1);
        continue;
      }

      // 2. Continuous segment-to-circle projectile collision against unbroken Forest Crates
      if (
        this.forestCrates.length > 0 &&
        (isPointInForest(p.px, p.py) || isPointInForest(nextX, nextY) || this.crateTargetedProjectiles.has(p))
      ) {
        let hitCrate: ForestCrate | null = null;
        let hitDistSq = Infinity;
        for (let ci = 0; ci < this.forestCrates.length; ci++) {
          const fc = this.forestCrates[ci];
          if (fc.broken || fc.hp <= 0) continue;
          if (segmentIntersectsCircle(p.px, p.py, nextX, nextY, fc.x, fc.y, fc.radius + 4)) {
            const dSq = (fc.x - p.px) * (fc.x - p.px) + (fc.y - p.py) * (fc.y - p.py);
            if (dSq < hitDistSq) {
              hitDistSq = dSq;
              hitCrate = fc;
            }
          }
        }
        if (hitCrate) {
          const crateDmg =
            p.source === 'shotgun'
              ? SHOTGUN_CRATE_BLAST_DMG / Config.SHOTGUN_PELLETS
              : STANDARD_CRATE_HIT_DMG;
          this.applyDamageToForestCrate(hitCrate, crateDmg, p.shooterId);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // 2a-room. Survivor shots colliding with Unclaimed Room Props (Supply Crates & Faulty Generators)
      if (isSurvivorShot && this.unclaimedProps.length > 0) {
        let hitProp: UnclaimedRoomProp | null = null;
        let hitPropDSq = Infinity;
        for (let pi = 0; pi < this.unclaimedProps.length; pi++) {
          const pr = this.unclaimedProps[pi];
          if (pr.broken || pr.hp <= 0) continue;
          if (segmentIntersectsCircle(p.px, p.py, nextX, nextY, pr.x, pr.y, pr.radius + 5)) {
            const dSq = (pr.x - p.px) * (pr.x - p.px) + (pr.y - p.py) * (pr.y - p.py);
            if (dSq < hitPropDSq) {
              hitPropDSq = dSq;
              hitProp = pr;
            }
          }
        }
        if (hitProp) {
          const propDmg =
            p.source === 'shotgun'
              ? SHOTGUN_CRATE_BLAST_DMG / Config.SHOTGUN_PELLETS
              : STANDARD_CRATE_HIT_DMG;
          this.applyDamageToUnclaimedProp(hitProp, propDmg, p.shooterId);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // 2b. Survivor shots hitting Blood Weaver Parasite Cocoons or Cursed Mimic Crates
      if (
        isSurvivorShot &&
        this.monsterRaceEngine.handleSurvivorProjectileSegment(
          p.px,
          p.py,
          nextX,
          nextY,
          p.shooterId,
          this.monsterRaceHooks,
        )
      ) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // 3. Survivor-vs-Survivor PvP continuous collision (zero allocations; closed doors still protect targets)
      if (isSurvivorShot && this.pvpTargetedProjectiles.has(p) && !this.crateTargetedProjectiles.has(p)) {
        let hitSurv: Survivor | null = null;
        let hitSurvDistSq = Infinity;
        for (let si = 0; si < this.survivors.length; si++) {
          const other = this.survivors[si];
          if (!other.alive || other.id === p.shooterId) continue;
          if (this.isSurvivorProtectedFromPoint(other, p.px, p.py)) continue;
          if (
            segmentIntersectsCircle(
              p.px,
              p.py,
              nextX,
              nextY,
              other.x,
              other.y,
              other.radius + 3,
            )
          ) {
            const sDSq = (other.x - p.px) * (other.x - p.px) + (other.y - p.py) * (other.y - p.py);
            if (sDSq < hitSurvDistSq) {
              hitSurvDistSq = sDSq;
              hitSurv = other;
            }
          }
        }
        if (hitSurv) {
          if ((hitSurv.dodgeIframeT ?? 0) > 0) {
            if (hitSurv.isPlayer) {
              this.triggerPerfectDodge('survivor', p.px, p.py);
            } else {
              this.spawnFloat(hitSurv.x, hitSurv.y - 24, 'EVADED!', '#38bdf8');
            }
            this.projectiles.splice(i, 1);
            continue;
          }
          let kbX = 0;
          let kbY = 0;
          if (p.knockback > 0) {
            const kdx = p.tx - p.px;
            const kdy = p.ty - p.py;
            const kd = Math.max(1, Math.hypot(kdx, kdy));
            kbX = (kdx / kd) * p.knockback;
            kbY = (kdy / kd) * p.knockback;
          }
          this.applyDamageToSurvivor(hitSurv, p.dmg, p.shooterId, kbX, kbY, p.col);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // 3a. Continuous spatial flight collision for room turret bolts targeting Raid/Door Zombies
      const isRoomTurretProj = p.source === 'turret' && p.sourceRoomId !== undefined;
      if (isRoomTurretProj && p.targetZombieId !== undefined) {
        const srcRm = this.rooms[p.sourceRoomId!];
        let targetZ: WoodlandZombie | null = null;
        for (let zi = 0; zi < this.zombies.length; zi++) {
          if (this.zombies[zi].id === p.targetZombieId && this.zombies[zi].alive) {
            targetZ = this.zombies[zi];
            break;
          }
        }
        if (
          targetZ &&
          (!srcRm || this.isTurretProjectileTargetAllowed(srcRm, targetZ.x, targetZ.y)) &&
          segmentIntersectsCircle(p.px, p.py, nextX, nextY, targetZ.x, targetZ.y - 8, targetZ.radius + 10)
        ) {
          this.applyDamageToZombie(targetZ, p.dmg, p.shooterId, 0, 0, 'turret');
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // 3a-free. Free-aim survivor projectiles colliding with Zombies along flight path
      if (
        isSurvivorShot &&
        p.targetZombieId === undefined &&
        !this.crateTargetedProjectiles.has(p) &&
        !this.pvpTargetedProjectiles.has(p)
      ) {
        let hitFreeZ: WoodlandZombie | null = null;
        let hitFreeZDistSq = Infinity;
        for (let zi = 0; zi < this.zombies.length; zi++) {
          const z = this.zombies[zi];
          if (!z.alive || z.hp <= 0) continue;
          if (
            !this.doorGrateProjectiles.has(p) &&
            this.isSegmentBlockedByWallOrClosedDoor(p.px, p.py, z.x, z.y)
          ) {
            continue;
          }
          if (segmentIntersectsCircle(p.px, p.py, nextX, nextY, z.x, z.y - 8, z.radius + 9)) {
            const zDSq = (z.x - p.px) * (z.x - p.px) + (z.y - p.py) * (z.y - p.py);
            if (zDSq < hitFreeZDistSq) {
              hitFreeZDistSq = zDSq;
              hitFreeZ = z;
            }
          }
        }
        if (hitFreeZ) {
          let kbX = 0;
          let kbY = 0;
          if (p.knockback > 0) {
            const kdx = p.tx - p.px;
            const kdy = p.ty - p.py;
            const kd = Math.max(1, Math.hypot(kdx, kdy));
            kbX = (kdx / kd) * p.knockback;
            kbY = (kdy / kd) * p.knockback;
          }
          this.applyDamageToZombie(hitFreeZ, p.dmg, p.shooterId, kbX, kbY, 'gun');
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // 3b. Real spatial flight collision against Monster (replaces unfair auto-homing on arrival!)
      const isMonsterTargeted =
        !this.crateTargetedProjectiles.has(p) &&
        !this.pvpTargetedProjectiles.has(p) &&
        !this.decoyShadowProjectiles.has(p) &&
        !this.alliedDemonProjectiles.has(p) &&
        p.targetZombieId === undefined;
      if (isMonsterTargeted && m && m.hp > 0) {
        const mHitR = m.radius * (m.scale || 1) + (p.source === 'turret' ? 9 : 11);
        const segHit = segmentIntersectsCircle(p.px, p.py, nextX, nextY, m.x, m.y - 12, mHitR);
        if (segHit) {
          // Strict cross-room/hallway guard: room turret bolts never tag a Monster in another room or across the hallway
          let blockedByRoomZone = false;
          if (isRoomTurretProj) {
            const srcRm = this.rooms[p.sourceRoomId!];
            if (srcRm && !this.isTurretProjectileTargetAllowed(srcRm, m.x, m.y)) {
              blockedByRoomZone = true;
            }
          }
          if (!blockedByRoomZone) {
            let kbX = 0;
            let kbY = 0;
            if (p.knockback > 0) {
              const kdx = p.tx - p.px;
              const kdy = p.ty - p.py;
              const kd = Math.max(1, Math.hypot(kdx, kdy));
              kbX = (kdx / kd) * p.knockback;
              kbY = (kdy / kd) * p.knockback;
            }
            if ((m.dodgeIframeT ?? 0) > 0) {
              if (m.isPlayer) {
                this.triggerPerfectDodge('monster', p.px, p.py);
              } else {
                this.spawnFloat(m.x, m.y - 32, 'EVADED!', '#fbbf24');
              }
            } else if (p.source === 'turret' && !p.shooterId && m.phantomStepT > 0) {
              this.spawnParticles(m.x, m.y - 12, '#c084fc', 3, 60);
              this.spawnFloat(m.x, m.y - 32, 'PHASED!', '#c084fc');
            } else {
              this.monsterDmgOpts.knockbackX = kbX;
              this.monsterDmgOpts.knockbackY = kbY;
              this.monsterDmgOpts.particleCol = p.col;
              this.monsterDmgOpts.fromFirearm = p.source === 'shotgun' || p.shooterId !== undefined;
              this.monsterDmgOpts.fromTurretOrGun =
                p.source === 'turret' || p.source === 'shotgun';
              this.applyDamageToMonster(p.dmg, p.isPlayer, this.monsterDmgOpts);
            }
            this.projectiles.splice(i, 1);
            continue;
          }
        }
      }

      if (arriving) {
        if (this.crateTargetedProjectiles.has(p) || this.pvpTargetedProjectiles.has(p)) {
          this.projectiles.splice(i, 1);
          continue;
        }
        let kbX = 0;
        let kbY = 0;
        if (p.knockback > 0) {
          const kdx = p.tx - p.px;
          const kdy = p.ty - p.py;
          const kd = Math.max(1, Math.hypot(kdx, kdy));
          kbX = (kdx / kd) * p.knockback;
          kbY = (kdy / kd) * p.knockback;
        }
        const alliedDemonId = this.alliedDemonProjectiles.get(p);
        if (this.decoyShadowProjectiles.has(p)) {
          this.monsterRaceEngine.damageDecoyShadow(p.dmg, this.monsterRaceHooks);
        } else if (alliedDemonId !== undefined) {
          this.monsterSkillEngine.damageAlliedDemon(alliedDemonId, p.dmg, this.monsterSkillHooks);
        } else if (p.targetZombieId !== undefined) {
          let z: WoodlandZombie | null = null;
          for (let zi = 0; zi < this.zombies.length; zi++) {
            if (this.zombies[zi].id === p.targetZombieId && this.zombies[zi].alive) {
              z = this.zombies[zi];
              break;
            }
          }
          if (z) {
            const srcRm = isRoomTurretProj ? this.rooms[p.sourceRoomId!] : undefined;
            const zoneAllowed = !srcRm || this.isTurretProjectileTargetAllowed(srcRm, z.x, z.y);
            const isBotGunShot = !isRoomTurretProj && !p.isPlayer && p.shooterId !== undefined;
            const hitZ =
              zoneAllowed &&
              (isRoomTurretProj
                ? Math.hypot(nextX - z.x, nextY - (z.y - 8)) <= z.radius + 18
                : !isBotGunShot || Math.hypot(p.tx - z.x, p.ty - (z.y - 10)) <= z.radius + 18);
            if (hitZ) {
              this.applyDamageToZombie(
                z,
                p.dmg,
                p.shooterId,
                kbX,
                kbY,
                isRoomTurretProj ? 'turret' : 'gun',
              );
            } else {
              this.spawnParticles(p.tx, p.ty, '#94a3b8', 2, 45);
            }
          }
        } else if (m && m.hp > 0) {
          // Real spatial arrival check (zero auto-homing! Dodging or stepping back genuinely evades shots)
          const srcRm = isRoomTurretProj ? this.rooms[p.sourceRoomId!] : undefined;
          const zoneAllowed = !srcRm || this.isTurretProjectileTargetAllowed(srcRm, m.x, m.y);
          const arrivalHitR = m.radius * (m.scale || 1) + (p.source === 'turret' ? 12 : 16);
          const hitM = zoneAllowed && Math.hypot(nextX - m.x, nextY - (m.y - 12)) <= arrivalHitR;
          if (!hitM) {
            this.spawnParticles(nextX, nextY, '#94a3b8', 2, 45);
          } else if ((m.dodgeIframeT ?? 0) > 0) {
            if (m.isPlayer) {
              this.triggerPerfectDodge('monster', p.px, p.py);
            } else {
              this.spawnFloat(m.x, m.y - 32, 'EVADED!', '#fbbf24');
            }
          } else if (p.source === 'turret' && !p.shooterId && m.phantomStepT > 0) {
            this.spawnParticles(m.x, m.y - 12, '#c084fc', 3, 60);
            this.spawnFloat(m.x, m.y - 32, 'PHASED!', '#c084fc');
          } else {
            this.monsterDmgOpts.knockbackX = kbX;
            this.monsterDmgOpts.knockbackY = kbY;
            this.monsterDmgOpts.particleCol = p.col;
            this.monsterDmgOpts.fromFirearm = p.source === 'shotgun' || p.shooterId !== undefined;
            this.monsterDmgOpts.fromTurretOrGun =
              p.source === 'turret' || p.source === 'shotgun';
            this.applyDamageToMonster(p.dmg, p.isPlayer, this.monsterDmgOpts);
          }
        }
        this.projectiles.splice(i, 1);
      } else {
        p.x = nextX;
        p.y = nextY;
      }
    }
  }

  private spawnParticles(x: number, y: number, col: string, n: number, spd: number): void {
    for (let i = 0; i < n; i++) {
      const p = this.particlePool[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      const a = Math.random() * 6.283;
      const s = (0.3 + Math.random() * 0.7) * spd;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * s;
      p.vy = Math.sin(a) * s - 16;
      p.life = 0.35 + Math.random() * 0.3;
      p.max = 0.65;
      p.col = col;
      p.sz = 2.5 + Math.random() * 2.5;
    }
  }

  private spawnFloat(x: number, y: number, txt: string, col: string): void {
    if (this.floats.length >= Config.MAX_FLOATING_TEXTS) {
      this.floats.shift();
    }
    this.floats.push({ x, y, txt, col, life: 1.0, max: 1.0 });
  }

  private updateFX(dt: number): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) p.active = false;
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.y -= 30 * dt;
      f.life -= dt;
      if (f.life <= 0) this.floats.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.r = Math.max(0.5, w.r + (w.maxR - w.r) * 7 * dt + 65 * dt);
      w.a -= 1.8 * dt;
      if (w.a <= 0 || !Number.isFinite(w.r)) this.shockwaves.splice(i, 1);
    }
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      this.slashArcs[i].life -= dt;
      if (this.slashArcs[i].life <= 0) this.slashArcs.splice(i, 1);
    }
  }

  private endMatch(winner: 'survivors' | 'monster', sub: string): void {
    if (this.mode === 'ENDED') return;
    this.mode = 'ENDED';
    this.audio.setPhaseAtmosphere(this.phase, false);
    const won =
      (winner === 'survivors' && this.playerRole === 'survivor') ||
      (winner === 'monster' && this.playerRole === 'monster');
    if (won && this.playerRole === 'monster' && this.monsterEmeralds > 0) {
      const profile = accountStorageService.getProfile();
      accountStorageService.saveProfile({
        ...profile,
        emeralds: profile.emeralds + this.monsterEmeralds,
      });
    }
    const nightmareXpAward =
      this.playerRole === 'monster'
        ? this.monsterSkillEngine.awardMatchEndNightmareXp({
            won,
            survivorsKilled: this.stats.kills,
            doorsBreached: this.stats.doorsBreached,
          })
        : null;
    this.audio.play(won ? 'win' : 'lose');
    const survivalSec = Math.floor(this.stats.time);
    const finalStats = {
      ...this.stats,
      dmg: Math.round(this.stats.dmg),
      survivalSec,
    };
    const payload: MatchEndResult & {
      cratesLooted: number;
      bloodBaitsUsed: number;
      doorsBreached: number;
      kills: number;
      survivalSec: number;
      bountyActive: boolean;
      nightmareXpEarned: number;
    } = {
      won,
      winner,
      sub,
      stats: finalStats,
      role: this.playerRole,
      cratesLooted: finalStats.cratesLooted,
      bloodBaitsUsed: finalStats.bloodBaitsUsed,
      doorsBreached: finalStats.doorsBreached,
      kills: finalStats.kills,
      survivalSec,
      bountyActive: finalStats.bountyActive,
      nightmareXpEarned: nightmareXpAward?.xpEarned ?? 0,
    };
    this.onEnd?.(payload);
  }
}
