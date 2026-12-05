import {
  createEmptyBloodBaitState,
  executeBlackMarketCommand,
  getBlackMarketDrawerViewModel,
  getPowerCutCost,
  getRoomBlackMarketPos,
  launchBloodBaitOrb,
  steerMonsterToBaitedRoom,
  updateBloodBaitSystem,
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
  type ForestWing,
  computeSawtoothNightIntensity,
  getGateAtThreshold,
  isPointInForest,
  isPointInMansion,
} from './worldGeometry';
import {
  FOREST_ZONE_1_MAX_DEPTH,
  FOREST_ZONE_2_MAX_DEPTH,
  SHOTGUN_CRATE_BLAST_DMG,
  SHRINE_BOUNTY_CASH,
  SHRINE_CHANNEL_SEC,
  SHRINE_COOLDOWN_SEC,
  SHRINE_LIGHT_RADIUS,
  SHRINE_LIT_DURATION_SEC,
  SILVER_CRATE_COUNT,
  SILVER_CRATE_MAX_HP,
  STANDARD_CRATE_HIT_DMG,
  WOODEN_CRATE_MAX_HP,
  ZOMBIE_DIRECTOR_PEAK_MAX_PER_NIGHT,
  ZOMBIE_RAID_START_DAY,
  applyDamageToForestCrate as applyDamageToForestCrateSystem,
  applyDamageToZombie as applyDamageToZombieSystem,
  computeSurvivorRoomStrength as computeSurvivorRoomStrengthSystem,
  createForestShrines as createForestShrinesSystem,
  createWoodsTrees as createWoodsTreesSystem,
  findNearestForestCrate as findNearestForestCrateSystem,
  getForestZone,
  resolveZombieClubStrike as resolveZombieClubStrikeSystem,
  rollForestCrateLoot,
  spawnWoodsWave as spawnWoodsWaveSystem,
  triggerDirectorPeakZombieWave as triggerDirectorPeakZombieWaveSystem,
  triggerForestZombieRaid as triggerForestZombieRaidSystem,
  updateRaidZombie as updateRaidZombieSystem,
  updateWoods as updateWoodsSystem,
  type ForestCrate,
  type ForestCrateTier,
  type ForestPickup,
  type ForestPickupKind,
  type ForestZone,
  type RaidZombieMeta,
  type WoodsSystemContext,
  type ZombieChasePathEntry,
} from './woodsSystem';
import {
  DODGE_INPUT_BUFFER_SEC,
  MONSTER_CLEAVE_DUR,
  MONSTER_DODGE_CD,
  MONSTER_DODGE_SPEED,
  MONSTER_RECOVER_DUR,
  MONSTER_WINDUP_DUR,
  PERFECT_DODGE_SLOWMO_SCALE,
  PERFECT_DODGE_SPEED_MULT,
  RIFLE_AUTO_RANGE,
  RIFLE_DMG_RATIO,
  RIFLE_FIRE_CD,
  RIFLE_MANUAL_RANGE,
  SHOTGUN_GEAR_CLOSE_MULT,
  SHOTGUN_GEAR_CLOSE_RANGE,
  SHOTGUN_GEAR_KNOCKBACK,
  SURVIVOR_DODGE_CD,
  SURVIVOR_DODGE_SPEED,
  applyDamageToMonster as applyDamageToMonsterSystem,
  applyDamageToSurvivor as applyDamageToSurvivorSystem,
  checkMonsterHpThresholdSpoils as checkMonsterHpThresholdSpoilsSystem,
  firePlayerManualShot as firePlayerManualShotSystem,
  fireRifleRound as fireRifleRoundSystem,
  fireShotgunPellets as fireShotgunPelletsSystem,
  getSurvivorAimAngle as getSurvivorAimAngleSystem,
  monsterTryAttack as monsterTryAttackSystem,
  resolveMonsterCleave as resolveMonsterCleaveSystem,
  triggerMonsterDodge as triggerMonsterDodgeSystem,
  triggerPerfectDodge as triggerPerfectDodgeSystem,
  triggerSurvivorDodge as triggerSurvivorDodgeSystem,
  tryFireShotgun as tryFireShotgunSystem,
  tryFireStandardCrateShot as tryFireStandardCrateShotSystem,
  updateProjectiles as updateProjectilesSystem,
  type CombatSystemContext,
  type MonsterDamageOpts,
} from './combatSystem';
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
const MONSTER_BLOOD_POOL_SIZE = 64;
const MONSTER_WOUNDED_SPEED_MULT = 0.84;
const TURRET_LOCK_DURATION = 0.32; // Visible lock-on telegraph before firing
const TURRET_DOOR_PORCH_DEPTH = 96; // Exterior doorway porch covering full door-attack reach (strictly before corridor centerline)
const TURRET_DOOR_PORCH_HALF_W = 94; // Lateral door-frame envelope covering angled corner door attackers
const TURRET_HALLWAY_HALF_MARGIN = 4; // Strict corridor centerline guard preventing cross-hallway sniping
const TURRET_DOOR_BOX_REACH = 80; // Max door-AABB distance for exterior door defenders (exceeds 74px monster & 54px zombie attack reach)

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
// Cursed Woods 3-Zone Breakable Crates & Geometric Pickups (re-exported from woodsSystem.ts)
// ============================================================================

export {
  FOREST_ZONE_1_MAX_DEPTH,
  FOREST_ZONE_2_MAX_DEPTH,
  SHOTGUN_CRATE_BLAST_DMG,
  SHRINE_BOUNTY_CASH,
  SHRINE_CHANNEL_SEC,
  SHRINE_COOLDOWN_SEC,
  SHRINE_LIGHT_RADIUS,
  SHRINE_LIT_DURATION_SEC,
  SILVER_CRATE_COUNT,
  SILVER_CRATE_MAX_HP,
  STANDARD_CRATE_HIT_DMG,
  WOODEN_CRATE_MAX_HP,
  getForestZone,
  rollForestCrateLoot,
  type ForestCrate,
  type ForestCrateTier,
  type ForestPickup,
  type ForestPickupKind,
  type ForestZone,
  type RaidZombieMeta,
};

export interface DeathEmeraldDrop {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  amount: number;
  collectDelay: number;
}

export const GEAR_SPEED_BOOTS_MULT = 1.1;
export const GEAR_ARMORED_VEST_HP_MULT = 1.3;

// Combat & Weapon constants (re-exported from combatSystem.ts for backwards compatibility)
export {
  DODGE_INPUT_BUFFER_SEC,
  RIFLE_AUTO_RANGE,
  RIFLE_DMG_RATIO,
  RIFLE_FIRE_CD,
  RIFLE_MANUAL_RANGE,
  SHOTGUN_GEAR_CLOSE_MULT,
  SHOTGUN_GEAR_CLOSE_RANGE,
  SHOTGUN_GEAR_KNOCKBACK,
  type MonsterDamageOpts,
};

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
  private readonly zombieChasePaths = new Map<number, ZombieChasePathEntry>();
  private readonly woodsCtx: WoodsSystemContext;
  private readonly combatCtx: CombatSystemContext;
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
    const engine = this;
    this.woodsCtx = {
      get audio() {
        return engine.audio;
      },
      get nav() {
        return engine.nav;
      },
      get rooms() {
        return engine.rooms;
      },
      get survivors() {
        return engine.survivors;
      },
      get woodsTrees() {
        return engine.woodsTrees;
      },
      get forestShrines() {
        return engine.forestShrines;
      },
      get unclaimedProps() {
        return engine.unclaimedProps;
      },
      get noiseRipples() {
        return engine.noiseRipples;
      },
      get shockwaves() {
        return engine.shockwaves;
      },
      get slashArcs() {
        return engine.slashArcs;
      },
      get raidZombies() {
        return engine.raidZombies;
      },
      get zombieChasePaths() {
        return engine.zombieChasePaths;
      },
      get stats() {
        return engine.stats;
      },
      get lootCrates() {
        return engine.lootCrates;
      },
      set lootCrates(v) {
        engine.lootCrates = v;
      },
      get forestCrates() {
        return engine.forestCrates;
      },
      set forestCrates(v) {
        engine.forestCrates = v;
      },
      get forestPickups() {
        return engine.forestPickups;
      },
      set forestPickups(v) {
        engine.forestPickups = v;
      },
      get woodsEmeralds() {
        return engine.woodsEmeralds;
      },
      set woodsEmeralds(v) {
        engine.woodsEmeralds = v;
      },
      get zombies() {
        return engine.zombies;
      },
      set zombies(v) {
        engine.zombies = v;
      },
      get lastNoiseAlert() {
        return engine.lastNoiseAlert;
      },
      set lastNoiseAlert(v) {
        engine.lastNoiseAlert = v;
      },
      get shake() {
        return engine.shake;
      },
      set shake(v) {
        engine.shake = v;
      },
      get hitstopTimer() {
        return engine.hitstopTimer;
      },
      set hitstopTimer(v) {
        engine.hitstopTimer = v;
      },
      get doorThreatFlash() {
        return engine.doorThreatFlash;
      },
      set doorThreatFlash(v) {
        engine.doorThreatFlash = v;
      },
      get forceHudSync() {
        return engine.forceHudSync;
      },
      set forceHudSync(v) {
        engine.forceHudSync = v;
      },
      get directorPeakWaveCd() {
        return engine.directorPeakWaveCd;
      },
      set directorPeakWaveCd(v) {
        engine.directorPeakWaveCd = v;
      },
      get directorPeakWavesThisNight() {
        return engine.directorPeakWavesThisNight;
      },
      set directorPeakWavesThisNight(v) {
        engine.directorPeakWavesThisNight = v;
      },
      get zombieScaling() {
        return engine.zombieScaling;
      },
      set zombieScaling(v) {
        engine.zombieScaling = v;
      },
      get matchAccountLevel() {
        return engine.matchAccountLevel;
      },
      get dayCount() {
        return engine.dayCount;
      },
      get nightCount() {
        return engine.nightCount;
      },
      get activeSurvivorPerk() {
        return engine.activeSurvivorPerk;
      },
      get directorLootLuck() {
        return engine.directorLootLuck;
      },
      get onBanner() {
        return engine.onBanner;
      },
      get onEventFeed() {
        return engine.onEventFeed;
      },
      nextWoodsEntityId: () => engine.nextWoodsEntityId++,
      isWestWingUnlocked: () => engine.isWestWingUnlocked(),
      isEastWingUnlocked: () => engine.isEastWingUnlocked(),
      isForestWingUnlocked: (wing) => engine.isForestWingUnlocked(wing),
      getPlayerSurvivor: () => engine.getPlayerSurvivor(),
      getPlayerContractModifiers: () => engine.getPlayerContractModifiers(),
      isSafelyInLockedRoom: (s) => engine.isSafelyInLockedRoom(s),
      isSurvivorProtectedFromPoint: (target, ox, oy) =>
        engine.isSurvivorProtectedFromPoint(target, ox, oy),
      isAlignedInFrontOfDoor: (rm, x, y, radius, yTol, xReachExtra) =>
        engine.isAlignedInFrontOfDoor(rm, x, y, radius, yTol, xReachExtra),
      emitNoiseRipple: (x, y, loudness, col, sourceId) =>
        engine.emitNoiseRipple(x, y, loudness, col, sourceId),
      spawnParticles: (x, y, col, n, spd) => engine.spawnParticles(x, y, col, n, spd),
      spawnFloat: (x, y, txt, col) => engine.spawnFloat(x, y, txt, col),
      triggerPerfectDodge: (role, threatX, threatY) =>
        engine.triggerPerfectDodge(role, threatX, threatY),
      eliminateSurvivor: (s, deathMessage) => engine.eliminateSurvivor(s, deathMessage),
    };
    this.combatCtx = {
      get audio() {
        return engine.audio;
      },
      get nav() {
        return engine.nav;
      },
      get phase() {
        return engine.phase;
      },
      get playerRole() {
        return engine.playerRole;
      },
      get rooms() {
        return engine.rooms;
      },
      get survivors() {
        return engine.survivors;
      },
      get monster() {
        return engine.monster;
      },
      get zombies() {
        return engine.zombies;
      },
      get forestCrates() {
        return engine.forestCrates;
      },
      get forestPickups() {
        return engine.forestPickups;
      },
      get unclaimedProps() {
        return engine.unclaimedProps;
      },
      get projectiles() {
        return engine.projectiles;
      },
      get shockwaves() {
        return engine.shockwaves;
      },
      get slashArcs() {
        return engine.slashArcs;
      },
      get bloodBait() {
        return engine.bloodBait;
      },
      get activeEquippedWeapon() {
        return engine.activeEquippedWeapon;
      },
      get monsterScaling() {
        return engine.monsterScaling;
      },
      get stats() {
        return engine.stats;
      },
      get doorFeedCd() {
        return engine.doorFeedCd;
      },
      get crateTargetedProjectiles() {
        return engine.crateTargetedProjectiles;
      },
      get pvpTargetedProjectiles() {
        return engine.pvpTargetedProjectiles;
      },
      get doorGrateProjectiles() {
        return engine.doorGrateProjectiles;
      },
      get decoyShadowProjectiles() {
        return engine.decoyShadowProjectiles;
      },
      get alliedDemonProjectiles() {
        return engine.alliedDemonProjectiles;
      },
      get monsterDmgOpts() {
        return engine.monsterDmgOpts;
      },
      get hellZone() {
        return engine.hellZone;
      },
      get hellZoneHooks() {
        return engine.hellZoneHooks;
      },
      get monsterSkillEngine() {
        return engine.monsterSkillEngine;
      },
      get monsterSkillHooks() {
        return engine.monsterSkillHooks;
      },
      get monsterRaceEngine() {
        return engine.monsterRaceEngine;
      },
      get monsterRaceHooks() {
        return engine.monsterRaceHooks;
      },
      get shake() {
        return engine.shake;
      },
      set shake(v) {
        engine.shake = v;
      },
      get shakeDirX() {
        return engine.shakeDirX;
      },
      set shakeDirX(v) {
        engine.shakeDirX = v;
      },
      get shakeDirY() {
        return engine.shakeDirY;
      },
      set shakeDirY(v) {
        engine.shakeDirY = v;
      },
      get doorThreatFlash() {
        return engine.doorThreatFlash;
      },
      set doorThreatFlash(v) {
        engine.doorThreatFlash = v;
      },
      get hitstopTimer() {
        return engine.hitstopTimer;
      },
      set hitstopTimer(v) {
        engine.hitstopTimer = v;
      },
      get slowMoTimer() {
        return engine.slowMoTimer;
      },
      set slowMoTimer(v) {
        engine.slowMoTimer = v;
      },
      get perfectDodgeFlash() {
        return engine.perfectDodgeFlash;
      },
      set perfectDodgeFlash(v) {
        engine.perfectDodgeFlash = v;
      },
      get forceHudSync() {
        return engine.forceHudSync;
      },
      set forceHudSync(v) {
        engine.forceHudSync = v;
      },
      get defenderShakeT() {
        return engine.defenderShakeT;
      },
      set defenderShakeT(v) {
        engine.defenderShakeT = v;
      },
      get monsterKnockbackAccum() {
        return engine.monsterKnockbackAccum;
      },
      set monsterKnockbackAccum(v) {
        engine.monsterKnockbackAccum = v;
      },
      get onEventFeed() {
        return engine.onEventFeed;
      },
      nextWoodsEntityId: () => engine.nextWoodsEntityId++,
      getPlayerSurvivor: () => engine.getPlayerSurvivor(),
      getPlayerContractModifiers: () => engine.getPlayerContractModifiers(),
      inOwnRoom: (s) => engine.inOwnRoom(s),
      isSafelyInLockedRoom: (s) => engine.isSafelyInLockedRoom(s),
      isSurvivorProtectedFromPoint: (target, ox, oy) =>
        engine.isSurvivorProtectedFromPoint(target, ox, oy),
      isSegmentBlockedByWallOrClosedDoor: (x1, y1, x2, y2) =>
        engine.isSegmentBlockedByWallOrClosedDoor(x1, y1, x2, y2),
      isTurretProjectileTargetAllowed: (srcRm, tx, ty) =>
        engine.isTurretProjectileTargetAllowed(srcRm, tx, ty),
      canRoomDefenseTarget: (r, tx, ty, baseCfgRng) =>
        engine.canRoomDefenseTarget(r, tx, ty, baseCfgRng),
      isAlignedInFrontOfDoor: (rm, x, y, radius, yTol, xReachExtra) =>
        engine.isAlignedInFrontOfDoor(rm, x, y, radius, yTol, xReachExtra),
      distanceToDoorBox: (rm, x, y) => engine.distanceToDoorBox(rm, x, y),
      findNearestZombie: (x, y, maxRange) => engine.findNearestZombie(x, y, maxRange),
      findNearestPvpSurvivor: (shooter, ox, oy, maxRange) =>
        engine.findNearestPvpSurvivor(shooter, ox, oy, maxRange),
      findNearestForestCrate: (x, y, maxRange) => engine.findNearestForestCrate(x, y, maxRange),
      findNearestUnclaimedProp: (x, y, maxRange) =>
        engine.findNearestUnclaimedProp(x, y, maxRange),
      applyDamageToForestCrate: (crate, amount, shooterId) =>
        engine.applyDamageToForestCrate(crate, amount, shooterId),
      applyDamageToUnclaimedProp: (prop, amount, shooterId) =>
        engine.applyDamageToUnclaimedProp(prop, amount, shooterId),
      applyDamageToZombie: (z, amount, shooterId, kbX, kbY, damageSource) =>
        engine.applyDamageToZombie(z, amount, shooterId, kbX, kbY, damageSource),
      emitNoiseRipple: (x, y, loudness, col, sourceId) =>
        engine.emitNoiseRipple(x, y, loudness, col, sourceId),
      spawnParticles: (x, y, col, n, spd) => engine.spawnParticles(x, y, col, n, spd),
      spawnFloat: (x, y, txt, col) => engine.spawnFloat(x, y, txt, col),
      eliminateSurvivor: (s, deathMessage) => engine.eliminateSurvivor(s, deathMessage),
      getMonsterThreatProximity: () => engine.getMonsterThreatProximity(),
      hasMonsterSkill: (skillId) => engine.hasMonsterSkill(skillId),
      addMonsterXp: (v) => engine.addMonsterXp(v),
    };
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
    return createForestShrinesSystem();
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
    return createWoodsTreesSystem();
  }

  /**
   * Spawns a fresh wave of glowing Supply Crates, Breakable Wooden/Silver Crates, Cursed Emeralds,
   * and Woodland Zombies across ALL 3 wings of the Cursed Forest (North, West, East).
   */
  spawnWoodsWave(): void {
    spawnWoodsWaveSystem(this.woodsCtx);
  }

  /**
   * Computes a living survivor's combined room strength and net worth for anti-snowball targeting.
   */
  computeSurvivorRoomStrength(s: Survivor, rm: Room): number {
    return computeSurvivorRoomStrengthSystem(s, rm);
  }

  /**
   * Coordinates a Night Zombie surge with Brain 1 (AI Director) Sustain Peak pressure:
   * sends Heavy Brutes to pressure doors alongside the Monster plus fast Stalker flankers.
   */
  triggerDirectorPeakZombieWave(nightNumber = Math.max(1, this.nightCount)): number {
    return triggerDirectorPeakZombieWaveSystem(this.woodsCtx, nightNumber);
  }

  /**
   * Triggers a Forest Zombie Raid starting on Day 3 (and scaling gently on subsequent days).
   * Anti-snowball routing sends 70% of spawned zombies to the #1 strongest survivor's room
   * and distributes the remaining 30% among other living survivors' rooms.
   */
  triggerForestZombieRaid(dayNumber = this.dayCount): number {
    return triggerForestZombieRaidSystem(this.woodsCtx, dayNumber);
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
    return findNearestForestCrateSystem(this.forestCrates, x, y, maxRange);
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
    return getSurvivorAimAngleSystem(s);
  }

  private firePlayerManualShot(s: Survivor): boolean {
    return firePlayerManualShotSystem(this.combatCtx, s);
  }

  private tryFireStandardCrateShot(s: Survivor, manual: boolean): boolean {
    return tryFireStandardCrateShotSystem(this.combatCtx, s, manual);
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
    fireRifleRoundSystem(
      this.combatCtx,
      s,
      ox,
      oy,
      targetX,
      targetY,
      manual,
      targetZombieId,
      forCrate,
      forPvp,
      fromDoorGrate,
    );
  }

  private tryFireShotgun(s: Survivor, manual: boolean): boolean {
    return tryFireShotgunSystem(this.combatCtx, s, manual);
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
    fireShotgunPelletsSystem(
      this.combatCtx,
      s,
      ox,
      oy,
      targetX,
      targetY,
      manual,
      targetZombieId,
      forCrate,
      forPvp,
      fromDoorGrate,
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
    return applyDamageToSurvivorSystem(
      this.combatCtx,
      target,
      amount,
      shooterId,
      kbX,
      kbY,
      particleCol,
    );
  }

  applyDamageToForestCrate(crate: ForestCrate, amount: number, shooterId?: string): boolean {
    return applyDamageToForestCrateSystem(this.woodsCtx, crate, amount, shooterId);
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
    return applyDamageToZombieSystem(
      this.woodsCtx,
      z,
      amount,
      shooterId,
      kbX,
      kbY,
      damageSource,
    );
  }

  /**
   * Centralized damage intake for the Monster.
   * Guarantees ALL damage from player Turrets, Traps, and Shotgun accurately increments stats.dmg.
   */
  applyDamageToMonster(
    amount: number,
    fromPlayer: boolean,
    opts?: MonsterDamageOpts,
  ): number {
    return applyDamageToMonsterSystem(this.combatCtx, amount, fromPlayer, opts);
  }

  private checkMonsterHpThresholdSpoils(m: Monster): void {
    checkMonsterHpThresholdSpoilsSystem(this.combatCtx, m);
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
    return triggerSurvivorDodgeSystem(this.combatCtx, s);
  }

  private triggerMonsterDodge(m: Monster): void {
    triggerMonsterDodgeSystem(this.combatCtx, m);
  }

  private triggerPerfectDodge(role: 'survivor' | 'monster', threatX: number, threatY: number): void {
    triggerPerfectDodgeSystem(this.combatCtx, role, threatX, threatY);
  }

  private monsterTryAttack(manual: boolean): void {
    monsterTryAttackSystem(this.combatCtx, manual);
  }

  private resolveMonsterCleave(): void {
    resolveMonsterCleaveSystem(this.combatCtx);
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
   * Cursed Woods simulation (delegated to woodsSystem.ts):
   * - Glowing Supply Crate pickup (cash bursts, $120 Gold Stash, +1 Free Door Upgrade)
   * - Lightweight direct-steering Woodland Zombies (Crawlers, hard-capped <= 8, zero heavy A*)
   */
  private updateWoods(dt: number): void {
    updateWoodsSystem(this.woodsCtx, dt);
  }

  private resolveZombieClubStrike(z: WoodlandZombie, doorRm: Room | null): void {
    resolveZombieClubStrikeSystem(this.woodsCtx, z, doorRm);
  }

  private updateRaidZombie(
    z: WoodlandZombie,
    raid: RaidZombieMeta,
    dt: number,
    survAggroCounts: number[],
    aggroCapR: number,
  ): void {
    updateRaidZombieSystem(this.woodsCtx, z, raid, dt, survAggroCounts, aggroCapR);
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
    updateProjectilesSystem(this.combatCtx, dt);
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
