import { Config } from './config';
import { getForestWing, isPointInForest } from './worldGeometry';
import type { Monster, MonsterAwarenessState, Room, Survivor, WorldView } from './types';

/**
 * Coarse world region used by Brain 1 (Hidden AI Director).
 * The Director NEVER shares exact Player (x, y) coordinates with Brain 2 (the Monster);
 * it only classifies the Player's general region/wing and map half to bias static patrol
 * corridors and tension pacing.
 */
export type DirectorRegionId =
  | 'NORTH_FOREST'
  | 'WEST_FOREST'
  | 'EAST_FOREST'
  | 'MANSION_NORTH'
  | 'MANSION_MID'
  | 'MANSION_SOUTH';

export type DirectorMapHalfY = 'NORTH' | 'SOUTH';
export type DirectorMapHalfX = 'WEST' | 'EAST';

/**
 * 4-Stage Sawtooth Pacing Loop:
 * BUILD_UP -> SUSTAIN_PEAK -> PEAK_FADE -> BREATHER -> BUILD_UP
 */
export type DirectorPacingStage = 'BUILD_UP' | 'SUSTAIN_PEAK' | 'PEAK_FADE' | 'BREATHER';

export interface DirectorPatrolWaypoint {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly region: DirectorRegionId;
  readonly halfY: DirectorMapHalfY;
  readonly halfX: DirectorMapHalfX;
  readonly isForest: boolean;
}

export interface DirectorUpdateContext {
  readonly monsterAwareness: MonsterAwarenessState;
  readonly monsterChaseTargetId: string | null;
  readonly monsterSiegeRoomId: number | null;
  readonly monsterSiegeActive: boolean;
  readonly monsterRetreating: boolean;
  readonly playerTargetCooldownT: number;
}

/**
 * Reusable directive returned by Brain 1 to Brain 2.
 * Notice: NO exact player coordinates exist anywhere on this interface!
 */
export interface DirectorDirective {
  stage: DirectorPacingStage;
  menace: number;
  /** True during SUSTAIN_PEAK (and late high-menace BUILD_UP) for subtle surge audio/intensity */
  surge: boolean;
  /** Speed multiplier applied smoothly by the engine during NIGHT */
  speedMult: number;
  /** Subtle vision cone range delta in pixels (never bypasses walls/trees/cone angle) */
  visionRangeBonus: number;
  /** Effective DDA aggression offset added quietly to account aggression scaling */
  ddaAggressionOffset: number;
  /** Hidden crate loot mercy luck in [0..1] (0 unless Player is genuinely struggling) */
  lootLuck01: number;
  /** Probability [0..1] of biasing room pressure toward Player's room when eligible */
  playerRoomBias: number;
  /** Internal rolling Player share of major engagements in [0..1] (never exposed in HUD) */
  playerPressureShare: number;
  /** True while Director is pulling Monster away on its capped 8-12s AI Survivor detour */
  aiDetourActive: boolean;
  /** Remaining seconds in the capped 8-12s AI Survivor detour */
  aiDetourRemainingT: number;
  /** Preferred AI Survivor room id to harass during PEAK_FADE / BREATHER detour (if any) */
  detourRoomId: number | null;
  /** Coarse Player region & halves (static area labels only, never exact coordinates) */
  playerRegion: DirectorRegionId;
  playerHalfY: DirectorMapHalfY;
  playerHalfX: DirectorMapHalfX;
  playerInOwnRoom: boolean;
  /** Invisible adaptive momentum score in [-1 (struggling) .. +1 (breezing)] */
  ddaScore: number;
}

/**
 * Curated navigable public patrol waypoints across Mansion corridors & all 3 Cursed Forest wings.
 * None of these points lie inside walls, locked rooms, or track exact player positions.
 */
export const DIRECTOR_PATROL_WAYPOINTS: ReadonlyArray<DirectorPatrolWaypoint> = [
  // NORTH_FOREST
  { id: 0, x: 360, y: -145, region: 'NORTH_FOREST', halfY: 'NORTH', halfX: 'EAST', isForest: true },
  { id: 1, x: 140, y: -255, region: 'NORTH_FOREST', halfY: 'NORTH', halfX: 'WEST', isForest: true },
  { id: 2, x: 580, y: -255, region: 'NORTH_FOREST', halfY: 'NORTH', halfX: 'EAST', isForest: true },
  // WEST_FOREST
  { id: 3, x: -155, y: 780, region: 'WEST_FOREST', halfY: 'SOUTH', halfX: 'WEST', isForest: true },
  { id: 4, x: -215, y: 340, region: 'WEST_FOREST', halfY: 'NORTH', halfX: 'WEST', isForest: true },
  { id: 5, x: -195, y: 1020, region: 'WEST_FOREST', halfY: 'SOUTH', halfX: 'WEST', isForest: true },
  // EAST_FOREST
  { id: 6, x: 875, y: 780, region: 'EAST_FOREST', halfY: 'SOUTH', halfX: 'EAST', isForest: true },
  { id: 7, x: 935, y: 340, region: 'EAST_FOREST', halfY: 'NORTH', halfX: 'EAST', isForest: true },
  { id: 8, x: 915, y: 1020, region: 'EAST_FOREST', halfY: 'SOUTH', halfX: 'EAST', isForest: true },
  // MANSION_NORTH
  { id: 9, x: 360, y: 190, region: 'MANSION_NORTH', halfY: 'NORTH', halfX: 'WEST', isForest: false },
  { id: 10, x: 360, y: 370, region: 'MANSION_NORTH', halfY: 'NORTH', halfX: 'EAST', isForest: false },
  // MANSION_MID
  { id: 11, x: 360, y: 560, region: 'MANSION_MID', halfY: 'NORTH', halfX: 'EAST', isForest: false },
  { id: 12, x: 150, y: 820, region: 'MANSION_MID', halfY: 'SOUTH', halfX: 'WEST', isForest: false },
  { id: 13, x: 360, y: 820, region: 'MANSION_MID', halfY: 'SOUTH', halfX: 'EAST', isForest: false },
  { id: 14, x: 570, y: 820, region: 'MANSION_MID', halfY: 'SOUTH', halfX: 'EAST', isForest: false },
  // MANSION_SOUTH
  { id: 15, x: 360, y: 1080, region: 'MANSION_SOUTH', halfY: 'SOUTH', halfX: 'WEST', isForest: false },
  { id: 16, x: 360, y: 1200, region: 'MANSION_SOUTH', halfY: 'SOUTH', halfX: 'EAST', isForest: false },
];

const ADJACENT_REGIONS: Readonly<Record<DirectorRegionId, readonly DirectorRegionId[]>> = {
  NORTH_FOREST: ['MANSION_NORTH', 'WEST_FOREST', 'EAST_FOREST'],
  WEST_FOREST: ['MANSION_MID', 'MANSION_SOUTH', 'NORTH_FOREST'],
  EAST_FOREST: ['MANSION_MID', 'MANSION_SOUTH', 'NORTH_FOREST'],
  MANSION_NORTH: ['NORTH_FOREST', 'MANSION_MID'],
  MANSION_MID: ['MANSION_NORTH', 'MANSION_SOUTH', 'WEST_FOREST', 'EAST_FOREST'],
  MANSION_SOUTH: ['MANSION_MID', 'WEST_FOREST', 'EAST_FOREST'],
};

/** Hard bounds for the post-peak AI Survivor detour (PEAK_FADE + BREATHER combined) */
export const DIRECTOR_MIN_DETOUR_SEC = 8.0;
export const DIRECTOR_MAX_DETOUR_SEC = 12.0;

/** Target Player share of major engagements (center of the strict 60%-70% window) */
const TARGET_PLAYER_PRESSURE_SHARE = 0.65;

/**
 * Classifies any world position into a coarse region label (never fine coordinates).
 */
export function classifyDirectorRegion(x: number, y: number): DirectorRegionId {
  if (isPointInForest(x, y)) {
    const wing = getForestWing(x, y);
    if (wing === 'west') return 'WEST_FOREST';
    if (wing === 'east') return 'EAST_FOREST';
    return 'NORTH_FOREST';
  }
  if (y < 420) return 'MANSION_NORTH';
  if (y < 880) return 'MANSION_MID';
  return 'MANSION_SOUTH';
}

export function isRegionAdjacent(a: DirectorRegionId, b: DirectorRegionId): boolean {
  const list = ADJACENT_REGIONS[a];
  for (let i = 0; i < list.length; i++) {
    if (list[i] === b) return true;
  }
  return false;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Brain 1 — Hidden Horror AI Director.
 *
 * Responsibilities:
 * 1. Coarse Spatial Awareness: Knows the Player's general region/wing & map half,
 *    biasing Brain 2's static patrol waypoints & room pressure so 60%-70% of major
 *    engagements and tension revolve around the Player — while NEVER leaking exact Player coordinates.
 * 2. Menace Gauge & 4-Stage Sawtooth Pacing:
 *    BUILD_UP -> SUSTAIN_PEAK (3-5s real pressure) -> PEAK_FADE -> BREATHER -> BUILD_UP.
 *    After Peak ends, pulls the Monster away on a strictly capped 8-12s AI Survivor detour
 *    before nudging it back toward the Player's zone.
 * 3. Closed-Loop Engagement Regulator:
 *    Tracks major Player vs Bot engagement ratio internally so pressure stays anchored
 *    in 60%-70% Player share (never 0% ignoring, never 100% door-camping).
 * 4. Invisible Adaptive Difficulty (Subtle DDA):
 *    Quietly monitors match momentum to subtly tighten cadence when the Player is breezing
 *    or ease cadence + nudge crate loot odds when critically low & struggling.
 *
 * Designed with zero per-frame heap allocations for smooth 60fps mobile performance.
 */
export class HorrorAIDirector {
  private readonly rng: () => number;

  // 4-Stage Sawtooth Pacing State
  private stage: DirectorPacingStage = 'BUILD_UP';
  private stageTimer = 0;
  private menace = 18;
  private buildUpCapSec = 9.0;
  private peakTargetSec = 4.4;
  private peakActivePressureT = 0;

  // Strictly capped 8-12s post-peak AI Survivor detour clock (covers PEAK_FADE + BREATHER)
  private detourBudgetSec = 10.0;
  private detourFadeSec = 4.0;
  private detourElapsedT = 0;
  private detourRoomId: number | null = null;
  private lastDetourRoomId: number | null = null;

  // Closed-loop 60-70% major engagement tracker (completely hidden from HUD)
  private playerMajorEngagements = 0;
  private botMajorEngagements = 0;
  private playerSiegeSec = 0;
  private botSiegeSec = 0;
  private activeEngagementSide: 'none' | 'player' | 'bot' = 'none';
  private engagementIdleT = 0;
  private consecutivePlayerBeats = 0;

  // Invisible DDA momentum tracker (-1 struggling .. +1 breezing)
  private ddaScore = 0;
  private timeSincePlayerThreat = 0;
  private recentPlayerDamageTaken = 0;
  private recentPlayerDoorDamage = 0;
  private prevPlayerHp = -1;
  private prevPlayerDoorHp = -1;
  private prevPlayerDoorRoomId: number | null = null;
  private prevPhase: string = 'PREP';
  private lastWaypointId = -1;

  // Reusable zero-allocation output directive
  private readonly directive: DirectorDirective = {
    stage: 'BUILD_UP',
    menace: 18,
    surge: false,
    speedMult: 1.0,
    visionRangeBonus: 0,
    ddaAggressionOffset: 0,
    lootLuck01: 0,
    playerRoomBias: 0.67,
    playerPressureShare: TARGET_PLAYER_PRESSURE_SHARE,
    aiDetourActive: false,
    aiDetourRemainingT: 0,
    detourRoomId: null,
    playerRegion: 'MANSION_NORTH',
    playerHalfY: 'NORTH',
    playerHalfX: 'WEST',
    playerInOwnRoom: false,
    ddaScore: 0,
  };

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  reset(): void {
    this.stage = 'BUILD_UP';
    this.stageTimer = 0;
    this.menace = 18;
    this.buildUpCapSec = 9.0;
    this.peakTargetSec = 4.4;
    this.peakActivePressureT = 0;
    this.detourBudgetSec = 10.0;
    this.detourFadeSec = 4.0;
    this.detourElapsedT = 0;
    this.detourRoomId = null;
    this.lastDetourRoomId = null;
    this.playerMajorEngagements = 0;
    this.botMajorEngagements = 0;
    this.playerSiegeSec = 0;
    this.botSiegeSec = 0;
    this.activeEngagementSide = 'none';
    this.engagementIdleT = 0;
    this.consecutivePlayerBeats = 0;
    this.ddaScore = 0;
    this.timeSincePlayerThreat = 0;
    this.recentPlayerDamageTaken = 0;
    this.recentPlayerDoorDamage = 0;
    this.prevPlayerHp = -1;
    this.prevPlayerDoorHp = -1;
    this.prevPlayerDoorRoomId = null;
    this.prevPhase = 'PREP';
    this.lastWaypointId = -1;

    this.directive.stage = 'BUILD_UP';
    this.directive.menace = 18;
    this.directive.surge = false;
    this.directive.speedMult = 1.0;
    this.directive.visionRangeBonus = 0;
    this.directive.ddaAggressionOffset = 0;
    this.directive.lootLuck01 = 0;
    this.directive.playerRoomBias = 0.67;
    this.directive.playerPressureShare = TARGET_PLAYER_PRESSURE_SHARE;
    this.directive.aiDetourActive = false;
    this.directive.aiDetourRemainingT = 0;
    this.directive.detourRoomId = null;
    this.directive.playerRegion = 'MANSION_NORTH';
    this.directive.playerHalfY = 'NORTH';
    this.directive.playerHalfX = 'WEST';
    this.directive.playerInOwnRoom = false;
    this.directive.ddaScore = 0;
  }

  /** Read-only snapshot of current Director state (primarily for testing/verification, never UI). */
  getDirective(): Readonly<DirectorDirective> {
    return this.directive;
  }

  /** Internal engagement ledger snapshot (for headless balance tests, never UI). */
  getEngagementStats(): {
    playerEngagements: number;
    botEngagements: number;
    playerShare: number;
    playerSiegeSec: number;
    botSiegeSec: number;
    playerSiegeShare: number;
  } {
    const total = this.playerMajorEngagements + this.botMajorEngagements;
    const totalSiege = this.playerSiegeSec + this.botSiegeSec;
    return {
      playerEngagements: this.playerMajorEngagements,
      botEngagements: this.botMajorEngagements,
      playerShare: total > 0 ? this.playerMajorEngagements / total : TARGET_PLAYER_PRESSURE_SHARE,
      playerSiegeSec: this.playerSiegeSec,
      botSiegeSec: this.botSiegeSec,
      playerSiegeShare:
        totalSiege > 0 ? this.playerSiegeSec / totalSiege : TARGET_PLAYER_PRESSURE_SHARE,
    };
  }

  private getSmoothedPlayerShare(): number {
    const total = this.playerMajorEngagements + this.botMajorEngagements;
    const countShare =
      (this.playerMajorEngagements + TARGET_PLAYER_PRESSURE_SHARE * 2.5) / (total + 2.5);
    const totalSiege = this.playerSiegeSec + this.botSiegeSec;
    if (totalSiege < 4.0) return countShare;
    const siegeShare =
      (this.playerSiegeSec + TARGET_PLAYER_PRESSURE_SHARE * 8.0) / (totalSiege + 8.0);
    return countShare * 0.5 + siegeShare * 0.5;
  }

  /**
   * Called by Brain 2 when Player's room defenses repel the Monster from the Player's door
   * or when a Player door siege concludes, immediately entering PEAK_FADE -> capped AI detour.
   */
  notifyPlayerDoorRepelled(world: WorldView, monster: Monster): void {
    this.menace = Math.max(this.menace, 76);
    if (this.stage === 'BUILD_UP' || this.stage === 'SUSTAIN_PEAK') {
      this.enterPeakFade(world, monster);
    }
  }

  /**
   * Called by Brain 2 when the Monster drops below 30% HP and enters Wounded Escape.
   * Gently releases active peak tension so the hunt-the-hunter beat breathes cleanly.
   */
  notifyMonsterWoundedRetreat(): void {
    this.menace = Math.max(20, this.menace - 22);
    if (this.stage === 'SUSTAIN_PEAK') {
      this.stage = 'PEAK_FADE';
      this.stageTimer = 0;
      this.detourElapsedT = 0;
      this.detourBudgetSec = this.rollDetourBudgetSec();
      this.detourFadeSec = clamp(this.detourBudgetSec * 0.42, 3.4, 4.8);
      this.detourRoomId = null;
    }
  }

  /**
   * Called by Brain 2 if its AI detour room was breached/invalidated early.
   */
  notifyDetourRoomFinished(): void {
    this.detourRoomId = null;
    if (
      (this.stage === 'PEAK_FADE' || this.stage === 'BREATHER') &&
      this.detourElapsedT >= 5.0
    ) {
      this.enterBuildUp();
    }
  }

  private findPlayer(world: WorldView): Survivor | null {
    for (let i = 0; i < world.survivors.length; i++) {
      const s = world.survivors[i];
      if (s.isPlayer) return s;
    }
    return null;
  }

  private isSafelyInOwnRoom(s: Survivor, rooms: readonly Room[]): boolean {
    if (s.roomId === null) return false;
    const rm = rooms[s.roomId];
    if (!rm || rm.doorBroken) return false;
    return (
      s.x >= rm.x + 6 &&
      s.x <= rm.x + rm.w - 6 &&
      s.y >= rm.y + 6 &&
      s.y <= rm.y + rm.h - 6
    );
  }

  private rollDetourBudgetSec(): number {
    // Strictly capped in [8.0 .. 12.0] seconds!
    // Breezing player (ddaScore > 0) or under-pressured player (share < 0.65) -> tighter detour (~8.1..9.5s)
    // Struggling player (ddaScore < 0) or over-pressured player (share > 0.65) -> fuller breather (~10.5..11.9s)
    const shareError = TARGET_PLAYER_PRESSURE_SHARE - this.getSmoothedPlayerShare();
    const ddaShift = -this.ddaScore * 1.25;
    const shareShift = -shareError * 7.5;
    const base = 9.8 + (this.rng() - 0.5) * 1.2 + ddaShift + shareShift;
    return clamp(base, DIRECTOR_MIN_DETOUR_SEC, DIRECTOR_MAX_DETOUR_SEC);
  }

  private enterBuildUp(): void {
    this.stage = 'BUILD_UP';
    this.stageTimer = 0;
    this.peakActivePressureT = 0;
    this.detourElapsedT = 0;
    this.detourRoomId = null;
    // Shorten build-up when Player share lags below 65% so Monster promptly re-pressures Player's region
    const shareError = TARGET_PLAYER_PRESSURE_SHARE - this.getSmoothedPlayerShare();
    const ddaShift = -this.ddaScore * 1.4;
    const shareShift = -shareError * 8.5;
    this.buildUpCapSec = clamp(8.8 + (this.rng() - 0.5) * 1.6 + ddaShift + shareShift, 5.8, 12.2);
  }

  private enterSustainPeak(): void {
    this.stage = 'SUSTAIN_PEAK';
    this.stageTimer = 0;
    this.peakActivePressureT = 0;
    this.detourElapsedT = 0;
    this.detourRoomId = null;
    // Sustain Peak delivers 3.2-5.0s of real active pressure on the Player (shorter when struggling)
    const minPeak = this.ddaScore < -0.25 ? 3.2 : 4.05;
    const ddaShift = this.ddaScore * 0.45;
    this.peakTargetSec = clamp(4.45 + (this.rng() - 0.5) * 0.7 + ddaShift, minPeak, 5.0);
  }

  private enterPeakFade(world: WorldView, monster: Monster): void {
    this.stage = 'PEAK_FADE';
    this.stageTimer = 0;
    this.detourElapsedT = 0;
    this.detourBudgetSec = this.rollDetourBudgetSec();
    this.detourFadeSec = clamp(this.detourBudgetSec * 0.42, 3.4, 4.8);

    // Closed-loop 60-70% Player engagement share regulator:
    // - Always hunt an AI bot room on the first detour (botMajorEngagements === 0) or whenever
    //   Player engagement share >= 63%, keeping bots actively hunted so Monster kills & grows.
    // - When Player share dips below 63%, still rotate completely AWAY from Player's door for
    //   the full 8-12s tactical breather (prowling distant corridors/wings) without chaining extra bot sieges!
    const totalEng = this.playerMajorEngagements + this.botMajorEngagements;
    const rawPlayerShare = totalEng > 0 ? this.playerMajorEngagements / totalEng : 1.0;
    const totalSiege = this.playerSiegeSec + this.botSiegeSec;
    const rawSiegeShare = totalSiege > 2.0 ? this.playerSiegeSec / totalSiege : rawPlayerShare;
    const shouldHuntAiBotRoom =
      this.botMajorEngagements === 0 ||
      (rawPlayerShare >= 0.66 && rawSiegeShare >= 0.58) ||
      (this.consecutivePlayerBeats >= 2 && rawSiegeShare >= 0.55);

    if (shouldHuntAiBotRoom) {
      this.detourRoomId = this.pickAiDetourRoomId(world, monster);
      if (this.detourRoomId !== null) {
        this.lastDetourRoomId = this.detourRoomId;
      }
    } else {
      this.detourRoomId = null;
    }
  }

  private pickAiDetourRoomId(world: WorldView, monster: Monster): number | null {
    let bestId: number | null = null;
    let bestScore = -99999;

    for (let i = 0; i < world.rooms.length; i++) {
      const rm = world.rooms[i];
      if (rm.ownerId === null) continue;
      let owner: Survivor | null = null;
      for (let si = 0; si < world.survivors.length; si++) {
        const sv = world.survivors[si];
        if (sv.id === rm.ownerId && sv.alive) {
          owner = sv;
          break;
        }
      }
      if (!owner || owner.isPlayer) continue;

      let turrets = 0;
      for (let k = 0; k < rm.slots.length; k++) {
        if (rm.slots[k].building?.kind === 'turret') turrets++;
      }
      const dist = Math.hypot(rm.door.outX - monster.x, rm.door.outY - monster.y);
      const repeatPenalty = rm.id === this.lastDetourRoomId ? 55 : 0;
      // Favor reachable, vulnerable AI rooms so the short 8-12s detour creates real map action
      const score =
        (rm.doorBroken ? 95 : 0) -
        rm.doorLv * 22 -
        turrets * 18 -
        dist * 0.14 -
        repeatPenalty +
        (this.rng() - 0.5) * 26;

      if (score > bestScore) {
        bestScore = score;
        bestId = rm.id;
      }
    }
    return bestId;
  }

  private updateInvisibleDda(
    dt: number,
    world: WorldView,
    player: Survivor | null,
    monster: Monster,
    playerThreatenedNow: boolean,
  ): void {
    if (!player || !player.alive) {
      this.ddaScore *= Math.max(0, 1 - dt * 0.5);
      return;
    }

    if (playerThreatenedNow) {
      this.timeSincePlayerThreat = 0;
    } else if (world.phase === 'NIGHT') {
      this.timeSincePlayerThreat += dt;
    } else {
      // Slow gentle decay outside NIGHT
      this.timeSincePlayerThreat = Math.max(0, this.timeSincePlayerThreat - dt * 0.35);
    }

    // Decay recent hit trackers
    this.recentPlayerDamageTaken = Math.max(0, this.recentPlayerDamageTaken - dt * 6.5);
    this.recentPlayerDoorDamage = Math.max(0, this.recentPlayerDoorDamage - dt * 0.08);

    const hpRatio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
    const pRoom = player.roomId !== null ? world.rooms[player.roomId] ?? null : null;
    const doorRatio =
      pRoom && !pRoom.doorBroken && pRoom.doorMaxHp > 0 ? pRoom.doorHp / pRoom.doorMaxHp : 0;
    const doorBroken = Boolean(pRoom && pRoom.doorBroken);

    let playerTurrets = 0;
    if (pRoom) {
      for (let i = 0; i < pRoom.slots.length; i++) {
        const b = pRoom.slots[i].building;
        if (b && (b.kind === 'turret' || b.kind === 'frost')) playerTurrets++;
      }
    }

    let aliveAi = 0;
    for (let i = 0; i < world.survivors.length; i++) {
      const sv = world.survivors[i];
      if (!sv.isPlayer && sv.alive) aliveAi++;
    }

    const monsterHpRatio = monster.maxHp > 0 ? monster.hp / monster.maxHp : 1;
    const matchElapsed = Math.max(0, Config.TOTAL_TIME - world.matchTimer);

    // Compute raw target momentum in [-1 .. +1]
    let target = 0;

    // 1. Player health condition
    if (hpRatio <= 0.42) {
      target -= 0.52;
    } else if (hpRatio <= 0.65) {
      target -= 0.22;
    } else if (hpRatio >= 0.92 && this.recentPlayerDamageTaken < 5) {
      target += 0.22;
    }

    // 2. Player room / door stability
    if (doorBroken) {
      target -= 0.42;
    } else if (pRoom) {
      if (doorRatio <= 0.38) {
        target -= 0.34;
      } else if (doorRatio >= 0.85 && pRoom.doorLv >= 2 && playerTurrets >= 2) {
        target += 0.26;
      }
    } else if (world.phase === 'NIGHT') {
      // Unhoused during night is already risky
      target -= 0.16;
    }

    // 3. Sustained threat-free cruising ("breezing through")
    if (this.timeSincePlayerThreat > 18 && hpRatio >= 0.85 && !doorBroken) {
      target += clamp((this.timeSincePlayerThreat - 18) / 26, 0, 0.45);
    }

    // 4. Recent heavy damage spike -> soften slightly
    if (this.recentPlayerDamageTaken >= 22 || this.recentPlayerDoorDamage >= 0.42) {
      target -= 0.25;
    }

    // 5. Economy & Monster burn rate
    if (matchElapsed > 45 && player.cash < 30 && playerTurrets === 0 && (pRoom?.doorLv ?? 0) <= 1) {
      target -= 0.22;
    } else if (matchElapsed > 35 && player.cash >= 160 && playerTurrets >= 2) {
      target += 0.16;
    }

    if (monsterHpRatio < 0.45 && hpRatio > 0.85 && !doorBroken) {
      target += 0.18;
    }

    // 6. Isolated late-game player (all AI dead) -> slight mercy easing
    if (aliveAi === 0) {
      target -= 0.18;
    }

    target = clamp(target, -1, 1);
    // Smooth, subtle adaptation (never sudden spikes)
    const rate = target < this.ddaScore ? 0.28 : 0.16;
    this.ddaScore += (target - this.ddaScore) * Math.min(1, dt * rate);
    this.ddaScore = clamp(this.ddaScore, -1, 1);
  }

  /**
   * Advances Brain 1 (Hidden AI Director) by dt seconds and returns the reusable directive
   * for Brain 2 (Monster). Never leaks exact player coordinates.
   */
  update(
    dt: number,
    world: WorldView,
    monster: Monster,
    ctx: DirectorUpdateContext,
  ): Readonly<DirectorDirective> {
    const player = this.findPlayer(world);

    // 1. Track coarse Player region & map half (never exact x/y given to Monster!)
    const playerRegion: DirectorRegionId = player
      ? classifyDirectorRegion(player.x, player.y)
      : 'MANSION_MID';
    const playerHalfY: DirectorMapHalfY =
      player && player.y < Config.CENTER_Y ? 'NORTH' : 'SOUTH';
    const playerHalfX: DirectorMapHalfX =
      player && player.x < Config.CENTER_X ? 'WEST' : 'EAST';
    const playerInOwnRoom = player ? this.isSafelyInOwnRoom(player, world.rooms) : false;

    // 2. Detect Player HP & Player Door HP loss deltas from read-only WorldView
    let playerDamagedDelta = 0;
    if (player && player.alive) {
      if (this.prevPlayerHp >= 0 && player.hp < this.prevPlayerHp) {
        playerDamagedDelta = this.prevPlayerHp - player.hp;
      }
      this.prevPlayerHp = player.hp;
    } else {
      this.prevPlayerHp = -1;
    }

    let playerDoorDamagedFrac = 0;
    const pRoom = player && player.roomId !== null ? world.rooms[player.roomId] ?? null : null;
    if (pRoom && pRoom.doorMaxHp > 0) {
      if (
        this.prevPlayerDoorRoomId === pRoom.id &&
        this.prevPlayerDoorHp >= 0 &&
        pRoom.doorHp < this.prevPlayerDoorHp
      ) {
        playerDoorDamagedFrac = (this.prevPlayerDoorHp - pRoom.doorHp) / pRoom.doorMaxHp;
      }
      this.prevPlayerDoorHp = pRoom.doorHp;
      this.prevPlayerDoorRoomId = pRoom.id;
    } else {
      this.prevPlayerDoorHp = -1;
      this.prevPlayerDoorRoomId = null;
    }

    // Phase transitions: smoothly reset night pacing cycle when Night begins
    if (world.phase !== this.prevPhase) {
      if (world.phase === 'NIGHT') {
        this.enterBuildUp();
        // Carry modest baseline menace into later nights so Night 2/3 start taut
        this.menace = clamp(16 + Math.max(0, world.nightCount - 1) * 8, 16, 36);
      } else if (world.phase === 'DAY') {
        this.stage = 'BREATHER';
        this.stageTimer = 0;
        this.detourElapsedT = 0;
        this.detourRoomId = null;
      }
      this.prevPhase = world.phase;
    }

    // 3. Evaluate Player & AI Bot major engagements + stress inputs for Menace Gauge
    const chasingPlayer =
      ctx.monsterAwareness === 'CHASE' &&
      player !== null &&
      ctx.monsterChaseTargetId === player.id;
    const siegingPlayerDoor =
      ctx.monsterSiegeActive &&
      pRoom !== null &&
      ctx.monsterSiegeRoomId === pRoom.id;
    const engagingPlayerRoom = siegingPlayerDoor;
    const chasingAiBot =
      ctx.monsterAwareness === 'CHASE' &&
      ctx.monsterChaseTargetId !== null &&
      ctx.monsterChaseTargetId !== player?.id;
    const siegingAiDoor =
      ctx.monsterSiegeActive &&
      ctx.monsterSiegeRoomId !== null &&
      ctx.monsterSiegeRoomId !== pRoom?.id;

    // Closed-loop major engagement ledger (zero double-counting across continuous siege/chase)
    if (world.phase === 'NIGHT') {
      if (siegingPlayerDoor) {
        this.playerSiegeSec += dt;
      } else if (siegingAiDoor) {
        this.botSiegeSec += dt;
      }
      const currentSide: 'none' | 'player' | 'bot' =
        chasingPlayer || engagingPlayerRoom
          ? 'player'
          : chasingAiBot || siegingAiDoor
            ? 'bot'
            : 'none';
      if (currentSide !== 'none') {
        if (currentSide !== this.activeEngagementSide) {
          if (currentSide === 'player') {
            this.playerMajorEngagements++;
            this.consecutivePlayerBeats++;
          } else {
            this.botMajorEngagements++;
            this.consecutivePlayerBeats = 0;
          }
          this.activeEngagementSide = currentSide;
        }
        this.engagementIdleT = 0;
      } else {
        this.engagementIdleT += dt;
        if (this.engagementIdleT >= 4.0) {
          this.activeEngagementSide = 'none';
        }
      }
    }

    const monsterRegion = classifyDirectorRegion(monster.x, monster.y);
    const monsterDistToPlayer =
      player && player.alive ? Math.hypot(monster.x - player.x, monster.y - player.y) : 9999;
    const closeProximityPressure =
      world.phase === 'NIGHT' &&
      !ctx.monsterRetreating &&
      (monsterDistToPlayer < 235 ||
        (monsterRegion === playerRegion && monsterDistToPlayer < 360));

    const playerThreatenedNow =
      chasingPlayer ||
      siegingPlayerDoor ||
      playerDamagedDelta > 0.5 ||
      playerDoorDamagedFrac > 0.005 ||
      closeProximityPressure;

    if (playerDamagedDelta > 0) {
      this.recentPlayerDamageTaken += playerDamagedDelta;
    }
    if (playerDoorDamagedFrac > 0) {
      this.recentPlayerDoorDamage += playerDoorDamagedFrac;
    }

    // 4. Update Invisible DDA Momentum
    this.updateInvisibleDda(dt, world, player, monster, playerThreatenedNow);

    // 5. Update Hidden Menace Gauge (0..100)
    if (world.phase === 'NIGHT') {
      if (chasingPlayer) {
        this.menace += 17.5 * dt;
      }
      if (siegingPlayerDoor) {
        this.menace += 13.5 * dt;
      }
      if (playerDamagedDelta > 0 && player && player.maxHp > 0) {
        const hpFrac = playerDamagedDelta / player.maxHp;
        this.menace += Math.min(30, 12 + hpFrac * 45);
      }
      if (playerDoorDamagedFrac > 0) {
        this.menace += Math.min(16, playerDoorDamagedFrac * 62);
      }
      if (closeProximityPressure && !chasingPlayer && !siegingPlayerDoor) {
        this.menace += 4.2 * dt;
      }

      // Natural decay when not actively chased/sieged
      if (!chasingPlayer && !siegingPlayerDoor) {
        const decayRate =
          this.stage === 'BREATHER'
            ? 14.5
            : this.stage === 'PEAK_FADE'
              ? 11.0
              : closeProximityPressure
                ? 0
                : 5.5;
        this.menace -= decayRate * dt;
      }
    } else {
      // Calm recovery during PREP / DAY
      this.menace -= 10.0 * dt;
    }
    this.menace = clamp(this.menace, 0, 100);

    // 6. Step 4-Stage Sawtooth Pacing Machine during NIGHT
    if (world.phase === 'NIGHT') {
      this.stageTimer += dt;

      if (this.stage === 'BUILD_UP') {
        const peakMenaceThreshold = clamp(40 - this.ddaScore * 6, 33, 47);

        // Only enter SUSTAIN_PEAK once real Player Chase/Siege tension has actually arrived
        // (never burn a Sustain Peak & trigger an AI detour while Monster is far away or patrolling!)
        if (chasingPlayer || siegingPlayerDoor || this.menace >= peakMenaceThreshold) {
          this.enterSustainPeak();
        }
      } else if (this.stage === 'SUSTAIN_PEAK') {
        if (chasingPlayer || siegingPlayerDoor) {
          this.peakActivePressureT += dt;
        }
        const menaceSaturation = clamp(82 + this.ddaScore * 5, 75, 90);
        const minPeakActiveSec = this.ddaScore < -0.25 ? 3.2 : 4.05;
        // 3-5s of real active pressure on Player, with a 10s hard wall-clock ceiling so peak never stalls
        const maxPeakWallCap = chasingPlayer ? 11.0 : 9.8;

        if (
          this.peakActivePressureT >= this.peakTargetSec ||
          (this.peakActivePressureT >= minPeakActiveSec && this.menace >= menaceSaturation) ||
          this.stageTimer >= maxPeakWallCap
        ) {
          this.enterPeakFade(world, monster);
        }
      } else if (this.stage === 'PEAK_FADE') {
        this.detourElapsedT += dt;
        // Validate detour room is still alive; re-pick if needed
        if (this.detourRoomId !== null && !this.isAiRoomAlive(world, this.detourRoomId)) {
          this.detourRoomId = this.pickAiDetourRoomId(world, monster);
        }
        // Transition cleanly to BREATHER once fade slice elapses (or Monster engages detour room)
        const engagedDetourRoom =
          this.detourRoomId !== null &&
          ctx.monsterSiegeActive &&
          ctx.monsterSiegeRoomId === this.detourRoomId;
        if (this.stageTimer >= this.detourFadeSec || (engagedDetourRoom && this.stageTimer >= 2.2)) {
          this.stage = 'BREATHER';
          this.stageTimer = 0;
        }
        // Absolute hard cap guard: never let detour exceed budget
        if (this.detourElapsedT >= this.detourBudgetSec) {
          this.enterBuildUp();
        }
      } else {
        // BREATHER: short tactical breather during the remainder of the 8-12s capped AI detour
        this.detourElapsedT += dt;
        if (this.detourRoomId !== null && !this.isAiRoomAlive(world, this.detourRoomId)) {
          this.detourRoomId = null;
        }
        // Strictly capped at detourBudgetSec (8-12s total across PEAK_FADE + BREATHER)
        if (this.detourElapsedT >= this.detourBudgetSec) {
          this.enterBuildUp();
        }
      }
    }

    // 7. Compute smooth pacing outputs & closed-loop 60-70% Player room bias (zero allocations)
    const nightEsc = Math.min(0.12, Math.max(0, world.nightCount - 1) * 0.04);
    const ddaSpeedNudge = this.ddaScore * 0.035; // subtle +/-3.5% speed nuance
    const smoothedShare = this.getSmoothedPlayerShare();
    const shareError = TARGET_PLAYER_PRESSURE_SHARE - smoothedShare;

    let hasAliveAi = false;
    for (let i = 0; i < world.survivors.length; i++) {
      const sv = world.survivors[i];
      if (!sv.isPlayer && sv.alive) {
        hasAliveAi = true;
        break;
      }
    }

    let speedMult = 1.0;
    let visionRangeBonus = 0;
    let surge = false;
    let playerRoomBias = 0.67;

    if (world.phase === 'NIGHT') {
      if (this.stage === 'BUILD_UP') {
        const ramp = clamp(this.stageTimer / Math.max(1, this.buildUpCapSec), 0, 1);
        speedMult = 0.96 + ramp * 0.07 + nightEsc * 0.4 + ddaSpeedNudge;
        visionRangeBonus = Math.round(4 + this.ddaScore * 8);
        surge = this.menace >= 34;
        const isOpeningBeat = this.playerMajorEngagements === 0 && this.botMajorEngagements === 0;
        const baseBias = isOpeningBeat
          ? 0.85
          : 0.68 + shareError * 2.1 + this.ddaScore * 0.04;
        playerRoomBias =
          this.consecutivePlayerBeats >= 2 && hasAliveAi
            ? clamp(baseBias - 0.35, 0.25, 0.45)
            : clamp(baseBias, 0.46, 0.94);
      } else if (this.stage === 'SUSTAIN_PEAK') {
        speedMult = 1.06 + nightEsc * 0.5 + ddaSpeedNudge;
        visionRangeBonus = Math.round(14 + this.ddaScore * 10);
        surge = true;
        const baseBias = 0.74 + shareError * 1.8 + this.ddaScore * 0.04;
        playerRoomBias =
          this.consecutivePlayerBeats >= 2 && hasAliveAi
            ? clamp(baseBias - 0.3, 0.35, 0.55)
            : clamp(baseBias, 0.56, 0.96);
      } else if (this.stage === 'PEAK_FADE') {
        speedMult = 0.93 + nightEsc * 0.2;
        visionRangeBonus = -6;
        surge = false;
        playerRoomBias = 0.0; // Pull away to AI Survivor detour!
      } else {
        // BREATHER
        speedMult = 0.88 + nightEsc * 0.15;
        visionRangeBonus = -12;
        surge = false;
        playerRoomBias = 0.0;
      }
    }

    // Subtle hidden crate loot mercy luck (strictly 0 unless Player is genuinely struggling)
    const lootLuck01 =
      this.ddaScore < -0.22 ? clamp((-this.ddaScore - 0.22) / 0.78, 0, 1) : 0;

    const aiDetourActive =
      world.phase === 'NIGHT' && (this.stage === 'PEAK_FADE' || this.stage === 'BREATHER');
    const aiDetourRemainingT = aiDetourActive
      ? Math.max(0, this.detourBudgetSec - this.detourElapsedT)
      : 0;

    this.directive.stage = this.stage;
    this.directive.menace = Math.round(this.menace * 10) / 10;
    this.directive.surge = surge;
    this.directive.speedMult = clamp(speedMult, 0.84, 1.18);
    this.directive.visionRangeBonus = visionRangeBonus;
    this.directive.ddaAggressionOffset = clamp(this.ddaScore * 0.09, -0.09, 0.10);
    this.directive.lootLuck01 = lootLuck01;
    this.directive.playerRoomBias = playerRoomBias;
    this.directive.playerPressureShare = smoothedShare;
    this.directive.aiDetourActive = aiDetourActive;
    this.directive.aiDetourRemainingT = aiDetourRemainingT;
    this.directive.detourRoomId = aiDetourActive ? this.detourRoomId : null;
    this.directive.playerRegion = playerRegion;
    this.directive.playerHalfY = playerHalfY;
    this.directive.playerHalfX = playerHalfX;
    this.directive.playerInOwnRoom = playerInOwnRoom;
    this.directive.ddaScore = this.ddaScore;

    return this.directive;
  }

  private isAiRoomAlive(world: WorldView, roomId: number): boolean {
    const rm = world.rooms[roomId];
    if (!rm || rm.ownerId === null) return false;
    for (let i = 0; i < world.survivors.length; i++) {
      const sv = world.survivors[i];
      if (sv.id === rm.ownerId && sv.alive && !sv.isPlayer) return true;
    }
    return false;
  }

  /**
   * Selects a static public patrol waypoint for Brain 2 (the Monster).
   *
   * Strict Two-Brain Rule:
   * - ALWAYS returns one of the curated static waypoints from `DIRECTOR_PATROL_WAYPOINTS`.
   * - NEVER returns exact player coordinates.
   * - During BUILD_UP / SUSTAIN_PEAK, strongly biases waypoints toward the Player's
   *   half of the map and the Player's general region or adjacent corridors/wings
   *   so ~70% of real tension revolves around the Player instead of far-away wandering.
   * - During PEAK_FADE / BREATHER, biases waypoints AWAY from the Player's immediate region
   *   toward AI Survivor zones / opposite half for relief.
   */
  selectBiasedPatrolWaypoint(
    monsterX: number,
    monsterY: number,
    currentWaypointId: number,
  ): DirectorPatrolWaypoint {
    const d = this.directive;
    const isRelief = d.stage === 'PEAK_FADE' || d.stage === 'BREATHER';
    const isPeak = d.stage === 'SUSTAIN_PEAK';

    let bestWp = DIRECTOR_PATROL_WAYPOINTS[0];
    let bestScore = -999999;

    for (let i = 0; i < DIRECTOR_PATROL_WAYPOINTS.length; i++) {
      const wp = DIRECTOR_PATROL_WAYPOINTS[i];
      if (wp.id === currentWaypointId || wp.id === this.lastWaypointId) continue;

      const dist = Math.hypot(wp.x - monsterX, wp.y - monsterY);
      // Avoid picking a node we are literally standing on
      if (dist < 65) continue;

      const sameRegion = wp.region === d.playerRegion;
      const adjRegion = isRegionAdjacent(wp.region, d.playerRegion);
      const sameHalfY = wp.halfY === d.playerHalfY;
      const sameHalfX = wp.halfX === d.playerHalfX;

      let score = 0;

      if (isRelief) {
        // Pull away from Player's immediate region during PEAK_FADE / BREATHER
        if (sameRegion) score -= 110;
        else if (adjRegion) score -= 20;
        else score += 55;
        if (!sameHalfY) score += 35;
        // Prefer mansion corridors if detouring near AI rooms
        if (!wp.isForest) score += 24;
      } else {
        // BUILD_UP & SUSTAIN_PEAK: keep Monster patrolling Player's half & nearby wings/corridors!
        if (sameRegion) {
          score += isPeak ? 128 : 96;
        } else if (adjRegion) {
          score += isPeak ? 74 : 84;
        } else {
          score -= isPeak ? 85 : 55;
        }
        if (sameHalfY) score += 48;
        if (sameHalfX) score += 22;

        // If Player is sheltered inside a Mansion room, keep patrols mostly in nearby Mansion corridors
        // rather than aimlessly wandering deep into distant forest wings
        if (d.playerInOwnRoom && wp.isForest && !adjRegion) {
          score -= 70;
        }
        // If Player is roaming in a Forest wing, bias toward that Forest wing & its connecting gate corridor
        if (!d.playerInOwnRoom && d.playerRegion.endsWith('FOREST') && sameRegion) {
          score += 35;
        }
      }

      // Smooth travel preference: prefer reachable medium-distance corridors over cross-map treks
      score -= dist * 0.085;
      // Controlled organic variation so Monster doesn't pace identically between two nodes
      score += (this.rng() - 0.5) * 46;

      if (score > bestScore) {
        bestScore = score;
        bestWp = wp;
      }
    }

    this.lastWaypointId = bestWp.id;
    return bestWp;
  }
}
