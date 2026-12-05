import { Config } from './config';
import {
  DIRECTOR_PATROL_WAYPOINTS,
  HorrorAIDirector,
  type DirectorPatrolWaypoint,
} from './aiDirector';
import { GridNav } from './nav';
import {
  FOREST_GATES,
  estimateForestTravelDist,
  getForestWing,
  isPointInForest,
  pickBestTransitionGate,
  type ForestGateDef,
  type ForestWing,
} from './worldGeometry';
import type {
  BotMood,
  BuildingKind,
  CommandDispatcher,
  IActorController,
  Monster,
  MonsterAwarenessState,
  Room,
  Survivor,
  Vec2,
  WorldView,
} from './types';

/**
 * Decoupled Bot AI Controller (A* Guided + Survival FSM).
 *
 * Architectural guarantee:
 * - Zero mutations to core engine internals.
 * - Keeps all bot memory (survival phase, path, retreat flag, room target, engaged HP) internal to BotController.
 * - Communicates solely via `dispatch(actorId, cmd)`, so it can be replaced or combined with
 *   a future WebSocket/multiplayer network controller without touching `engine.ts`.
 */
export function shouldRetargetDoor(engagedHp: number, currentHp: number, maxHp: number): boolean {
  return engagedHp - currentHp > maxHp * Config.MONSTER_RETARGET_DMG_PCT;
}

export function isAlignedInFrontOfDoor(
  rm: Room,
  x: number,
  y: number,
  radius: number,
): boolean {
  const exteriorSide =
    rm.side === 'left' ? x >= rm.door.x + 12 : x <= rm.door.x - 12;
  if (!exteriorSide) return false;
  if (Math.abs(y - rm.door.y) > 20) return false;
  if (Math.abs(x - rm.door.outX) > radius + 16) return false;
  return true;
}

interface BotForestCrateView {
  id: number;
  x: number;
  y: number;
  radius: number;
  tier: 'wooden' | 'silver';
  zone: 1 | 2 | 3;
  hp: number;
  maxHp: number;
  broken: boolean;
}

interface BotForestPickupView {
  id: number;
  x: number;
  y: number;
  kind: 'cash' | 'soul_shards' | 'emeralds';
  amount: number;
  collectDelay: number;
  collected: boolean;
}

interface BotExtendedWorldView extends WorldView {
  matchAccountLevel?: number;
  forestCrates?: BotForestCrateView[];
  forestPickups?: BotForestPickupView[];
  monsterScaling?: {
    readonly aggressionMult: number;
  };
  hellZone?: {
    isInside(x: number, y: number): boolean;
    canMonsterHealInHellZone(): boolean;
    lockMonsterHealCooldown?(): void;
    readonly monsterHealCooldownT: number;
  };
}

const TWO_PI = Math.PI * 2;
const HELL_ZONE_HEAL_X = 360;
const HELL_ZONE_HEAL_Y = 1415;
const MONSTER_HELL_RETREAT_MAX_TOTAL_SEC = 14.0;
const MONSTER_HELL_RETREAT_MAX_STAY_SEC = 9.5;

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= TWO_PI;
  while (out < -Math.PI) out += TWO_PI;
  return out;
}

function turnAngleToward(cur: number, target: number, maxStep: number): number {
  const diff = wrapAngle(target - cur);
  if (Math.abs(diff) <= maxStep) return wrapAngle(target);
  return wrapAngle(cur + (diff > 0 ? maxStep : -maxStep));
}

type BotPersonality = 'CAUTIOUS' | 'GREEDY' | 'NERVOUS';
type SurvivorSurvivalPhase = 'CLAIM_ROOM' | 'FOREST_LOOT' | 'RETREAT_HOME' | 'SHELTER_DEFEND';

interface SurvivorBotMemory {
  personality: BotPersonality;
  survivalPhase: SurvivorSurvivalPhase;
  econThinkT: number;
  econInterval: number;
  mood: BotMood;
  moodAlertCdT: number;
  glanceCdT: number;
  weaveSeed: number;
  weaveT: number;
  repairReactT: number;
  repairPending: boolean;
  path: Vec2[];
  repathT: number;
  pathGoalX: number;
  pathGoalY: number;
  targetCrateId: number | null;
  lastX: number;
  lastY: number;
  stuckT: number;
  detourSign: 1 | -1;
  detourT: number;
  steerX: number;
  steerY: number;
  activeThreatKey: string | null;
  threatReactT: number;
  dodgeReactT: number;
  dodgePending: boolean;
  lastObjectiveKey: string | null;
  targetSwitchT: number;
  lootPauseT: number;
  crateAimDelayT: number;
  crateEngagedId: number | null;
  excursionStartCash: number;
  excursionStartEmeralds: number;
  wasOutsideRoom: boolean;
  excursionDoneThisDay: boolean;
  lastPhase: string;
}

function getBuildingTable(kind: BuildingKind): ReadonlyArray<{ cost: number }> {
  switch (kind) {
    case 'turret':
      return Config.TURRETS;
    case 'printer':
      return Config.PRINTERS;
    case 'frost':
      return Config.FROST_COILS;
    case 'drone':
      return Config.REPAIR_DRONES;
    case 'overclock':
      return Config.OVERCLOCK_NODES;
  }
}

export class BotController implements IActorController {
  private readonly nav: GridNav;
  private readonly rng: () => number;
  /** Brain 1: Hidden Horror AI Director (coarse region awareness, Menace sawtooth pacing, invisible DDA) */
  readonly director: HorrorAIDirector;
  private thinkT = 0;

  // Scratch vector for zero-allocation tree avoidance steering
  private readonly steerScratch: Vec2 = { x: 0, y: 0 };

  // Survivor bot private AI state
  private readonly survivorMem = new Map<string, SurvivorBotMemory>();

  // Brain 2: Monster bot private AI state (never stored on engine's Monster entity)
  private monsterRoomId: number | null = null;
  private monsterEngagedHp: number = Config.MONSTERS[0].hp;
  private monsterRetreat = false;
  private monsterHellRetreatElapsedT = 0;
  private monsterHellStayT = 0;
  private monsterAvoidRoomId: number | null = null;
  private monsterAvoidT = 0;
  private monsterRoamPauseT = 0;
  private monsterPath: Vec2[] = [];
  private monsterGoalX = 0;
  private monsterGoalY = 0;
  private monsterLastX: number = Config.CENTER_X;
  private monsterLastY: number = Config.CENTER_Y;
  private monsterStuckT = 0;
  private monsterDetourSign: 1 | -1 = 1;
  private monsterDetourT = 0;

  // Brain 2: 3-State Stealth Perception (PATROL -> INVESTIGATE (?) -> CHASE (!))
  private monsterAwareness: MonsterAwarenessState = 'PATROL';
  private monsterVisionAngle = Math.PI * 0.5;
  private monsterChaseTargetId: string | null = null;
  private monsterLastSeenX: number = Config.CENTER_X;
  private monsterLastSeenY: number = Config.CENTER_Y;
  private monsterLoseSightT = 0;
  private monsterInvestigateX: number = Config.CENTER_X;
  private monsterInvestigateY: number = Config.CENTER_Y;
  private monsterInvestigateTimer = 0;
  private monsterInvestigateSearching = false;
  private monsterInvestigateBaseAngle = 0;
  private monsterLastHeardRippleKey = '';

  // Director-Guided Patrol & Sawtooth Door Pressure State
  private monsterPatrolWp: DirectorPatrolWaypoint = DIRECTOR_PATROL_WAYPOINTS[0];
  private monsterPatrolLegT = 0;
  private monsterDoorSiegeT = 0;
  private monsterSiegeActiveNow = false;
  private monsterPlayerTargetCooldownT = 0;
  private monsterPressuredPlayerRoom = false;
  private monsterWasDetourActive = false;

  constructor(nav: GridNav, rng: () => number = Math.random) {
    this.nav = nav;
    this.rng = rng;
    this.director = new HorrorAIDirector(rng);
  }

  reset(): void {
    this.thinkT = 0;
    this.director.reset();
    this.survivorMem.clear();
    this.monsterRoomId = null;
    this.monsterEngagedHp = Config.MONSTERS[0].hp;
    this.monsterRetreat = false;
    this.monsterHellRetreatElapsedT = 0;
    this.monsterHellStayT = 0;
    this.monsterAvoidRoomId = null;
    this.monsterAvoidT = 0;
    this.monsterRoamPauseT = 0;
    this.monsterPath = [];
    this.monsterGoalX = 0;
    this.monsterGoalY = 0;
    this.monsterLastX = Config.CENTER_X;
    this.monsterLastY = Config.CENTER_Y;
    this.monsterStuckT = 0;
    this.monsterDetourSign = 1;
    this.monsterDetourT = 0;
    this.monsterAwareness = 'PATROL';
    this.monsterVisionAngle = Math.PI * 0.5;
    this.monsterChaseTargetId = null;
    this.monsterLastSeenX = Config.CENTER_X;
    this.monsterLastSeenY = Config.CENTER_Y;
    this.monsterLoseSightT = 0;
    this.monsterInvestigateX = Config.CENTER_X;
    this.monsterInvestigateY = Config.CENTER_Y;
    this.monsterInvestigateTimer = 0;
    this.monsterInvestigateSearching = false;
    this.monsterInvestigateBaseAngle = 0;
    this.monsterLastHeardRippleKey = '';
    this.monsterPatrolWp =
      DIRECTOR_PATROL_WAYPOINTS[Math.floor(this.rng() * DIRECTOR_PATROL_WAYPOINTS.length)];
    this.monsterPatrolLegT = 0;
    this.monsterDoorSiegeT = 0;
    this.monsterSiegeActiveNow = false;
    this.monsterPlayerTargetCooldownT = 0;
    this.monsterPressuredPlayerRoom = false;
    this.monsterWasDetourActive = false;
  }

  private nextReactionDelay(personality: BotPersonality = 'CAUTIOUS'): number {
    // Natural human reaction window: 0.26s - 0.68s tailored by personality
    if (personality === 'NERVOUS') return 0.26 + this.rng() * 0.28;
    if (personality === 'GREEDY') return 0.38 + this.rng() * 0.30;
    return 0.32 + this.rng() * 0.30;
  }

  private getSurvivorMemory(s: Survivor, botIdx = 0): SurvivorBotMemory {
    let mem = this.survivorMem.get(s.id);
    if (!mem) {
      // Deterministic role mix across the 3 AI bots so every match has 1 lagging GREEDY bot,
      // 1 mid-tier NERVOUS bot, and 1 fortified CAUTIOUS anchor (realistic SOS & Monster growth!)
      const personalities: readonly BotPersonality[] = ['GREEDY', 'NERVOUS', 'CAUTIOUS'];
      const personality = personalities[botIdx % personalities.length];
      const econInterval =
        personality === 'GREEDY'
          ? 1.6 + this.rng() * 0.5
          : personality === 'NERVOUS'
            ? 1.3 + this.rng() * 0.4
            : 1.0 + this.rng() * 0.4;
      mem = {
        personality,
        survivalPhase: 'CLAIM_ROOM',
        // Stagger initial decision clock so bots NEVER upgrade or react in synchronized lockstep
        econThinkT: 0.2 + this.rng() * 0.7 + botIdx * 0.2,
        econInterval,
        mood: 'CALM',
        moodAlertCdT: 0,
        glanceCdT: 0.6 + this.rng() * 0.9,
        weaveSeed: this.rng() * 6.283,
        weaveT: 0,
        repairReactT: 0,
        repairPending: false,
        path: [],
        repathT: 0,
        pathGoalX: 0,
        pathGoalY: 0,
        targetCrateId: null,
        lastX: s.x,
        lastY: s.y,
        stuckT: 0,
        detourSign: botIdx % 2 === 0 ? 1 : -1,
        detourT: 0,
        steerX: 0,
        steerY: 0,
        activeThreatKey: null,
        threatReactT: 0,
        dodgeReactT: 0,
        dodgePending: false,
        lastObjectiveKey: null,
        targetSwitchT: 0,
        lootPauseT: 0,
        crateAimDelayT: 0,
        crateEngagedId: null,
        excursionStartCash: s.cash,
        excursionStartEmeralds: s.emeralds,
        wasOutsideRoom: false,
        excursionDoneThisDay: false,
        lastPhase: 'PREP',
      };
      this.survivorMem.set(s.id, mem);
    }
    return mem;
  }

  private applySmoothSteer(
    s: Survivor,
    mem: SurvivorBotMemory,
    desiredX: number,
    desiredY: number,
    dt: number,
    dispatch: CommandDispatcher,
    urgent = false,
  ): void {
    const stopping = Math.hypot(desiredX, desiredY) < 0.05;
    const rate = stopping ? 11.0 : urgent ? 11.5 : 7.2;
    const blend = Math.min(1, dt * rate);
    mem.steerX += (desiredX - mem.steerX) * blend;
    mem.steerY += (desiredY - mem.steerY) * blend;
    const mag = Math.hypot(mem.steerX, mem.steerY);
    if (mag < 0.04) {
      mem.steerX = 0;
      mem.steerY = 0;
      dispatch(s.id, { type: 'moveVec', dx: 0, dy: 0 });
      return;
    }
    const clampScale = mag > 1 ? 1 / mag : 1;
    dispatch(s.id, {
      type: 'moveVec',
      dx: mem.steerX * clampScale,
      dy: mem.steerY * clampScale,
    });
  }

  update(dt: number, world: WorldView, dispatch: CommandDispatcher): void {
    if (world.mode !== 'PLAYING') return;

    this.thinkT -= dt;
    const slow = this.thinkT <= 0;
    if (slow) this.thinkT = 0.54;

    const claimedInTick = new Set<number>();
    for (const sv of world.survivors) {
      if (sv.roomId !== null) claimedInTick.add(sv.roomId);
      if (sv.claimRoomId !== null) claimedInTick.add(sv.claimRoomId);
    }

    let botIdx = 0;
    for (const s of world.survivors) {
      if (s.isPlayer || !s.alive) continue;
      this.updateSurvivorBot(s, botIdx, dt, world as BotExtendedWorldView, dispatch, claimedInTick);
      botIdx++;
    }

    const m = world.monster;
    if (m && !m.isPlayer && m.hp > 0) {
      this.updateMonsterBot(m, dt, slow, world as BotExtendedWorldView, dispatch);
    }
  }

  private isBotInsideRoom(s: Survivor, r: Room): boolean {
    return s.x >= r.x + 8 && s.x <= r.x + r.w - 8 && s.y >= r.y + 8 && s.y <= r.y + r.h - 8;
  }

  /**
   * Computes dynamic retreat lead time (in seconds before Nightfall) required for this bot
   * to physically traverse from its current world position through the nearest Forest Gate
   * and all the way onto its room's Bed, plus a personality-tuned safety cushion.
   */
  private isWingUnlocked(wing: ForestWing | null, accountLevel: number): boolean {
    if (wing === 'west') return accountLevel >= 6;
    if (wing === 'east') return accountLevel >= 10;
    return wing === 'north';
  }

  private getNearestUnlockedGate(x: number, y: number, accountLevel: number): ForestGateDef {
    let best = FOREST_GATES[0];
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < FOREST_GATES.length; i++) {
      const g = FOREST_GATES[i];
      if (!this.isWingUnlocked(g.id, accountLevel)) continue;
      const d = Math.hypot(g.x - x, g.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = g;
      }
    }
    return best;
  }

  private pickBestUnlockedGate(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    accountLevel: number,
    avoidThreat?: { x: number; y: number; weight?: number },
  ): ForestGateDef {
    if (accountLevel >= 10) {
      return pickBestTransitionGate(sx, sy, tx, ty, avoidThreat);
    }
    const startInForest = isPointInForest(sx, sy);
    const goalInForest = isPointInForest(tx, ty);
    let best = FOREST_GATES[0];
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < FOREST_GATES.length; i++) {
      const g = FOREST_GATES[i];
      if (!this.isWingUnlocked(g.id, accountLevel)) continue;
      const leg1 = startInForest
        ? estimateForestTravelDist(sx, sy, g.outsideX, g.outsideY)
        : Math.hypot(g.insideX - sx, g.insideY - sy);
      const leg2 = goalInForest
        ? estimateForestTravelDist(g.outsideX, g.outsideY, tx, ty)
        : Math.hypot(tx - g.insideX, ty - g.insideY);
      let score = leg1 + leg2;
      if (avoidThreat) {
        const threatDistToGate = Math.hypot(g.x - avoidThreat.x, g.y - avoidThreat.y);
        const weight = avoidThreat.weight ?? 420;
        if (threatDistToGate < 260) {
          score += ((260 - threatDistToGate) / 260) * weight;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        best = g;
      }
    }
    return best;
  }

  private computeRetreatLeadSec(s: Survivor, r: Room, personality: BotPersonality): number {
    const speed = Math.max(105, s.speed || 138);
    let travelDist: number;
    if (isPointInForest(s.x, s.y)) {
      const gate = this.pickBestUnlockedGate(
        s.x,
        s.y,
        r.bed.x,
        r.bed.y,
        this.nav.getAccountLevel(),
      );
      travelDist =
        estimateForestTravelDist(s.x, s.y, gate.outsideX, gate.outsideY) +
        Math.hypot(r.bed.x - gate.insideX, r.bed.y - gate.insideY) +
        76;
    } else {
      travelDist = Math.hypot(r.bed.x - s.x, r.bed.y - s.y);
    }
    const margin = personality === 'NERVOUS' ? 5.2 : personality === 'CAUTIOUS' ? 4.3 : 3.4;
    const rawSec = travelDist / speed + margin;
    return Math.max(6.2, Math.min(13.5, rawSec));
  }

  private steerSurvivorToPoint(
    s: Survivor,
    mem: SurvivorBotMemory,
    tx: number,
    ty: number,
    dt: number,
    world: BotExtendedWorldView,
    dispatch: CommandDispatcher,
    avoidThreat?: { x: number; y: number; weight?: number },
    urgent = false,
  ): void {
    const inForestS = isPointInForest(s.x, s.y);
    const inForestT = isPointInForest(tx, ty);

    const steerWithAvoidance = (px: number, py: number) => {
      const dx = px - s.x;
      const dy = py - s.y;
      const d = Math.hypot(dx, dy);
      if (d <= 4) {
        this.applySmoothSteer(s, mem, 0, 0, dt, dispatch, urgent);
        return;
      }
      let dirX = dx / d;
      let dirY = dy / d;

      // Smooth tree avoidance whenever traversing the 3-sided Cursed Forest
      if (inForestS) {
        this.nav.computeTreeAvoidanceSteer(s.x, s.y, s.radius, dirX, dirY, this.steerScratch);
        dirX = this.steerScratch.x;
        dirY = this.steerScratch.y;
      }

      // Active anti-stuck tangential detour (smoothly curves around corners/trees instead of oscillating)
      if (mem.detourT > 0) {
        const perpX = -dirY * mem.detourSign;
        const perpY = dirX * mem.detourSign;
        const vx = dirX * 0.55 + perpX * 0.85;
        const vy = dirY * 0.55 + perpY * 0.85;
        const vm = Math.max(0.001, Math.hypot(vx, vy));
        dirX = vx / vm;
        dirY = vy / vm;
      }

      this.applySmoothSteer(s, mem, dirX, dirY, dt, dispatch, urgent);
    };

    // Direct steering only when both bot and target occupy the same forest wing (no Mansion walls between them)
    if (inForestS && inForestT && getForestWing(s.x, s.y) === getForestWing(tx, ty)) {
      mem.path = [];
      steerWithAvoidance(tx, ty);
      return;
    }

    const goalShifted = Math.hypot(tx - mem.pathGoalX, ty - mem.pathGoalY) > 36;
    if (mem.path.length === 0 || mem.repathT <= 0 || goalShifted) {
      mem.path = this.nav.findPath(s.x, s.y, tx, ty, world.rooms, s, false, avoidThreat);
      mem.pathGoalX = tx;
      mem.pathGoalY = ty;
      mem.repathT = urgent ? 0.45 : 0.72;
    }

    // Consume any waypoints we have already reached smoothly
    while (mem.path.length > 0) {
      const wp = mem.path[0];
      const reachR = mem.path.length === 1 ? 10 : 18;
      if (Math.hypot(wp.x - s.x, wp.y - s.y) <= reachR) {
        mem.path.shift();
      } else {
        break;
      }
    }

    if (mem.path.length > 0) {
      const wp = mem.path[0];
      steerWithAvoidance(wp.x, wp.y);
    } else {
      steerWithAvoidance(tx, ty);
    }
  }

  private findForestObjective(
    s: Survivor,
    r: Room,
    botIdx: number,
    world: BotExtendedWorldView,
    monster: Monster | null,
  ):
    | { kind: 'pickup'; x: number; y: number }
    | { kind: 'crate'; crate: BotForestCrateView }
    | null {
    const accLv = world.matchAccountLevel ?? this.nav.getAccountLevel();
    const monsterAlive = Boolean(monster && monster.hp > 0);
    const homeGate = this.getNearestUnlockedGate(r.door.outX, r.door.outY, accLv);
    const maxSafeDepthFromGate = world.phase === 'PREP' ? 230 : 340;

    const isSafeFromMonster = (px: number, py: number): boolean => {
      const wing = getForestWing(px, py);
      if (wing !== null && !this.isWingUnlocked(wing, accLv)) return false;
      if (!monsterAlive || !monster || world.phase === 'PREP') return true;
      return Math.hypot(px - monster.x, py - monster.y) > 240;
    };

    // 1. Check nearby dropped Forest Pickups (Cash, Soul Shards, Emeralds)
    const pickups = world.forestPickups;
    if (pickups && pickups.length > 0) {
      let bestPk: BotForestPickupView | null = null;
      let bestPkDist = 230;
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (pk.collected || pk.collectDelay > 0.05) continue;
        if (!isSafeFromMonster(pk.x, pk.y)) continue;
        const d = Math.hypot(pk.x - s.x, pk.y - s.y);
        if (d < bestPkDist) {
          bestPkDist = d;
          bestPk = pk;
        }
      }
      if (bestPk) {
        return { kind: 'pickup', x: bestPk.x, y: bestPk.y };
      }
    }

    // 2. Check nearby unopened Supply Crates or Cursed Emeralds
    for (let i = 0; i < world.woodsEmeralds.length; i++) {
      const em = world.woodsEmeralds[i];
      if (
        !em.collected &&
        isSafeFromMonster(em.x, em.y) &&
        Math.hypot(em.x - s.x, em.y - s.y) < 190 &&
        Math.hypot(em.x - homeGate.outsideX, em.y - homeGate.outsideY) < maxSafeDepthFromGate + 80
      ) {
        return { kind: 'pickup', x: em.x, y: em.y };
      }
    }
    for (let i = 0; i < world.lootCrates.length; i++) {
      const lc = world.lootCrates[i];
      if (
        !lc.opened &&
        isSafeFromMonster(lc.x, lc.y) &&
        Math.hypot(lc.x - s.x, lc.y - s.y) < 175
      ) {
        return { kind: 'pickup', x: lc.x, y: lc.y };
      }
    }

    // 3. Locate a nearby unbroken Wooden or Silver Forest Crate (preferring unlocked wings)
    const unlockedWingPool: ForestWing[] = [homeGate.id, 'north'];
    if (accLv >= 6) unlockedWingPool.push('west');
    if (accLv >= 10) unlockedWingPool.push('east');
    const preferredWing =
      unlockedWingPool[botIdx === 0 ? 0 : botIdx % unlockedWingPool.length] ?? homeGate.id;
    const crates = world.forestCrates;
    if (crates && crates.length > 0) {
      let bestCrate: BotForestCrateView | null = null;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = 0; i < crates.length; i++) {
        const fc = crates[i];
        if (fc.broken || fc.hp <= 0) continue;
        if (!isSafeFromMonster(fc.x, fc.y)) continue;
        // Never over-extend into deep Zone 3 during short PREP or without a shotgun
        if (fc.zone === 3 && (world.phase === 'PREP' || s.gunLv === 0)) continue;
        const gateDist = Math.hypot(fc.x - homeGate.outsideX, fc.y - homeGate.outsideY);
        if (gateDist > maxSafeDepthFromGate + 140) continue;

        const silverPenalty = fc.tier === 'silver' && s.gunLv === 0 ? 260 : 0;
        const zonePenalty = fc.zone === 3 ? 130 : fc.zone === 2 ? 30 : 0;
        const wingBonus = getForestWing(fc.x, fc.y) === preferredWing ? -135 : 0;
        const homeGateBonus = getForestWing(fc.x, fc.y) === homeGate.id ? -85 : 0;
        const spreadBias = ((fc.id + botIdx) % 3) * 16;
        const dist = Math.hypot(fc.x - s.x, fc.y - s.y);
        const score =
          dist + gateDist * 0.35 + silverPenalty + zonePenalty + spreadBias + wingBonus + homeGateBonus;
        if (score < bestScore) {
          bestScore = score;
          bestCrate = fc;
        }
      }
      if (bestCrate) {
        return { kind: 'crate', crate: bestCrate };
      }
    }

    // Fallback to nearby unopened supply crate
    let fallbackCrate: { x: number; y: number } | null = null;
    let fallbackScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < world.lootCrates.length; i++) {
      const lc = world.lootCrates[i];
      if (!lc.opened && isSafeFromMonster(lc.x, lc.y)) {
        const gateDist = Math.hypot(lc.x - homeGate.outsideX, lc.y - homeGate.outsideY);
        if (gateDist > maxSafeDepthFromGate + 140) continue;
        const sc =
          Math.hypot(lc.x - s.x, lc.y - s.y) +
          (getForestWing(lc.x, lc.y) === homeGate.id ? -120 : 0);
        if (sc < fallbackScore) {
          fallbackScore = sc;
          fallbackCrate = { x: lc.x, y: lc.y };
        }
      }
    }
    if (fallbackCrate) {
      return { kind: 'pickup', x: fallbackCrate.x, y: fallbackCrate.y };
    }
    return null;
  }

  /**
   * Finds the highest-priority upgradeable building across ONLY the 6 base unlocked slots (!sl.locked).
   * Never upgrades locked slots and never stalls on max-level slots.
   */
  private findBestUpgradeableSlot(
    r: Room,
    cash: number,
    personality: BotPersonality,
  ): number {
    let bestIdx = -1;
    let bestScore = -9999;
    // Turrets capped at Lv.1 (index 0) for GREEDY and Lv.2 (index 1) for NERVOUS/CAUTIOUS (never Lv.5 Omega Laser)
    const maxTurretLv = personality === 'GREEDY' ? 0 : 1;
    const maxSupportLv = personality === 'CAUTIOUS' ? 1 : 0;

    for (let i = 0; i < r.slots.length; i++) {
      const sl = r.slots[i];
      if (sl.locked || !sl.building) continue;
      if (sl.building.kind === 'turret' && sl.building.lv >= maxTurretLv) continue;
      if (
        (sl.building.kind === 'drone' || sl.building.kind === 'overclock') &&
        personality !== 'CAUTIOUS'
      ) {
        continue;
      }
      if (sl.building.kind !== 'turret' && sl.building.lv >= maxSupportLv) continue;
      const tbl = getBuildingTable(sl.building.kind);
      const nextTier = tbl[sl.building.lv + 1];
      if (!nextTier || cash < nextTier.cost) continue;

      let kindPriority = 0;
      switch (sl.building.kind) {
        case 'turret':
          kindPriority = personality === 'CAUTIOUS' || personality === 'NERVOUS' ? 45 : 34;
          break;
        case 'printer':
          kindPriority = personality === 'GREEDY' ? 46 : 30;
          break;
        case 'frost':
          kindPriority = 26;
          break;
        case 'drone':
          kindPriority = 24;
          break;
        case 'overclock':
          kindPriority = 28;
          break;
      }
      // Prefer upgrading lowest-level structures first for smooth balanced scaling
      const score = kindPriority - sl.building.lv * 18 - nextTier.cost * 0.05;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private updateSurvivorBot(
    s: Survivor,
    botIdx: number,
    dt: number,
    world: BotExtendedWorldView,
    dispatch: CommandDispatcher,
    claimedInTick: Set<number>,
  ): void {
    // 1. Phase CLAIM_ROOM: claim an empty room rapidly at match start
    if (s.roomId === null && s.path.length === 0) {
      const open = world.rooms.filter((r) => r.ownerId === null && !claimedInTick.has(r.id));
      const pool = open.length > 0 ? open : world.rooms.filter((r) => r.ownerId === null);
      if (pool.length > 0) {
        // Pick among the 2 closest unclaimed rooms for quick claiming without identical determinism
        pool.sort(
          (a, b) =>
            Math.hypot(a.door.outX - s.x, a.door.outY - s.y) -
            Math.hypot(b.door.outX - s.x, b.door.outY - s.y),
        );
        const topK = Math.min(2, pool.length);
        const pick = pool[Math.floor(this.rng() * topK)];
        claimedInTick.add(pick.id);
        dispatch(s.id, { type: 'walkToRoom', roomId: pick.id });
      }
      return;
    }

    if (s.roomId === null) return;
    const r = world.rooms[s.roomId];
    if (!r) return;

    const mem = this.getSurvivorMemory(s, botIdx);
    mem.repathT = Math.max(0, mem.repathT - dt);
    mem.threatReactT = Math.max(0, mem.threatReactT - dt);
    mem.dodgeReactT = Math.max(0, mem.dodgeReactT - dt);
    mem.targetSwitchT = Math.max(0, mem.targetSwitchT - dt);
    mem.lootPauseT = Math.max(0, mem.lootPauseT - dt);
    mem.crateAimDelayT = Math.max(0, mem.crateAimDelayT - dt);
    mem.moodAlertCdT = Math.max(0, mem.moodAlertCdT - dt);
    mem.glanceCdT = Math.max(0, mem.glanceCdT - dt);
    mem.repairReactT = Math.max(0, mem.repairReactT - dt);
    mem.detourT = Math.max(0, mem.detourT - dt);
    mem.weaveT += dt;

    // Reset daily excursion flag when a new DAY or PREP phase starts
    if (world.phase !== mem.lastPhase) {
      if (world.phase === 'DAY' || world.phase === 'PREP') {
        mem.excursionDoneThisDay = false;
      }
      mem.lastPhase = world.phase;
    }

    // Individual staggered decision clock (prevents synchronized lockstep upgrades/actions)
    mem.econThinkT -= dt;
    const econTick = mem.econThinkT <= 0;
    if (econTick) {
      mem.econThinkT =
        mem.personality === 'GREEDY'
          ? 1.6 + this.rng() * 0.5
          : mem.personality === 'NERVOUS'
            ? 1.3 + this.rng() * 0.4
            : 1.0 + this.rng() * 0.4;
    }

    const insideOwnRoom = this.isBotInsideRoom(s, r);
    const inForest = isPointInForest(s.x, s.y);

    // Track excursion loot gain whenever bot steps outside vs returns inside
    if (!insideOwnRoom && !mem.wasOutsideRoom) {
      mem.wasOutsideRoom = true;
      mem.excursionStartCash = s.cash;
      mem.excursionStartEmeralds = s.emeralds;
    } else if (insideOwnRoom && mem.wasOutsideRoom) {
      mem.wasOutsideRoom = false;
      if (s.cash - mem.excursionStartCash >= 45 || s.emeralds > mem.excursionStartEmeralds) {
        mem.excursionDoneThisDay = true;
      }
    }

    // Smooth anti-stuck progress check (triggers clean corner/tree detour + repath — never warps!)
    const isMovingIntent = Math.hypot(mem.steerX, mem.steerY) > 0.12 || s.path.length > 0;
    if (isMovingIntent && !insideOwnRoom) {
      mem.stuckT += dt;
      if (mem.stuckT >= 0.4) {
        if (Math.hypot(s.x - mem.lastX, s.y - mem.lastY) < 5) {
          mem.detourSign = mem.detourSign === 1 ? -1 : 1;
          mem.detourT = 0.42;
          mem.path = [];
          mem.repathT = 0;
        }
        mem.lastX = s.x;
        mem.lastY = s.y;
        mem.stuckT = 0;
      }
    } else {
      mem.stuckT = 0;
      mem.lastX = s.x;
      mem.lastY = s.y;
    }

    const m = world.monster;
    const monsterAlive = Boolean(m && m.hp > 0);
    const distToMonster =
      monsterAlive && m ? Math.hypot(m.x - s.x, m.y - s.y) : Number.POSITIVE_INFINITY;
    const distMonsterToDoor =
      monsterAlive && m ? Math.hypot(m.x - r.door.outX, m.y - r.door.outY) : Number.POSITIVE_INFINITY;

    const botWing = getForestWing(s.x, s.y);
    const monsterWing = monsterAlive && m ? getForestWing(m.x, m.y) : null;
    const monsterInSameWing =
      botWing !== null && monsterWing !== null && botWing === monsterWing;

    // Personality-calibrated threat perception distances
    const alertDist =
      mem.personality === 'NERVOUS' ? 340 : mem.personality === 'CAUTIOUS' ? 305 : 260;
    const panicDist =
      mem.personality === 'NERVOUS' ? 230 : mem.personality === 'CAUTIOUS' ? 205 : 175;

    const monsterBesiegingOwnDoor =
      world.phase === 'NIGHT' &&
      monsterAlive &&
      m !== null &&
      ((r.side === 'left' ? m.x <= Config.CENTER_X - 18 : m.x >= Config.CENTER_X + 18) &&
        distMonsterToDoor <= 86);
    const doorDamagedRecently =
      world.phase === 'NIGHT' && !r.doorBroken && (r.doorFlash > 0 || r.doorHp < r.doorMaxHp * 0.85);

    // 4-State Emotional FSM: CALM -> ALERT -> PANIC -> COWER
    let nextMood: BotMood = 'CALM';
    if (world.phase !== 'PREP' && monsterAlive) {
      if (insideOwnRoom && !r.doorBroken && (monsterBesiegingOwnDoor || doorDamagedRecently)) {
        nextMood = 'COWER';
      } else if (
        (!insideOwnRoom && (distToMonster <= panicDist || s.hp < s.maxHp * 0.6)) ||
        (r.doorBroken && distToMonster <= 240)
      ) {
        nextMood = 'PANIC';
      } else if (
        (!insideOwnRoom && (distToMonster <= alertDist || (monsterInSameWing && distToMonster < 460))) ||
        (insideOwnRoom && distMonsterToDoor <= 150)
      ) {
        nextMood = 'ALERT';
      }
    }

    if (nextMood !== mem.mood) {
      const escalated =
        (nextMood === 'ALERT' || nextMood === 'PANIC' || nextMood === 'COWER') &&
        mem.mood === 'CALM';
      const spikedToPanic = nextMood === 'PANIC' && mem.mood === 'ALERT';
      const triggerAlert = (escalated || spikedToPanic) && mem.moodAlertCdT <= 0;
      if (triggerAlert) {
        mem.moodAlertCdT = 3.2;
      }
      mem.mood = nextMood;
      dispatch(s.id, { type: 'botMood', mood: nextMood, triggerAlert });
    }

    // Over-the-shoulder nervous glance back at the Monster while fleeing
    if (
      !insideOwnRoom &&
      monsterAlive &&
      m &&
      (mem.mood === 'PANIC' || mem.mood === 'ALERT') &&
      distToMonster < 320 &&
      mem.glanceCdT <= 0
    ) {
      mem.glanceCdT =
        mem.personality === 'NERVOUS' ? 0.95 + this.rng() * 0.65 : 1.35 + this.rng() * 0.85;
      dispatch(s.id, {
        type: 'botMood',
        mood: mem.mood,
        glanceAngle: Math.atan2(m.y - s.y, m.x - s.x),
        glanceDur: 0.22 + this.rng() * 0.1,
      });
    }

    // Active Threat Shooting with human reaction delay (no instant aimbots!)
    const monsterOnOwnSide =
      monsterAlive &&
      m &&
      (r.side === 'left' ? m.x <= Config.CENTER_X - 18 : m.x >= Config.CENTER_X + 18) &&
      distMonsterToDoor <= 74;
    const monsterThreatNear =
      world.phase !== 'PREP' &&
      monsterAlive &&
      ((!insideOwnRoom && distToMonster <= 220) || (insideOwnRoom && Boolean(monsterOnOwnSide)));

    let nearestZombieId: number | null = null;
    let nearestZombieDist = Infinity;
    for (let zi = 0; zi < world.zombies.length; zi++) {
      const z = world.zombies[zi];
      if (!z.alive || z.hp <= 0) continue;
      if (!insideOwnRoom) {
        const zd = Math.hypot(z.x - s.x, z.y - s.y);
        if (zd <= 195 && zd < nearestZombieDist) {
          nearestZombieDist = zd;
          nearestZombieId = z.id;
        }
      } else if (world.phase !== 'PREP') {
        const zdDoor = Math.hypot(z.x - r.door.outX, z.y - r.door.outY);
        if (zdDoor <= 78 && zdDoor < nearestZombieDist) {
          nearestZombieDist = zdDoor;
          nearestZombieId = z.id;
        }
      }
    }

    const activeThreatKey = monsterThreatNear
      ? 'monster'
      : nearestZombieId !== null
        ? `zombie:${nearestZombieId}`
        : null;

    if (activeThreatKey !== mem.activeThreatKey) {
      mem.activeThreatKey = activeThreatKey;
      if (activeThreatKey !== null) {
        mem.threatReactT = this.nextReactionDelay(mem.personality);
      }
    }

    if (
      activeThreatKey !== null &&
      mem.threatReactT <= 0 &&
      s.shootCd <= 0 &&
      s.gunLv > 0
    ) {
      dispatch(s.id, { type: 'fireShotgun' });
    }

    // =========================================================================
    // 2. SURVIVAL PHASE & SELF-PRESERVATION EVALUATION (Zero Night Suicide Runs!)
    // =========================================================================
    const retreatLeadSec = this.computeRetreatLeadSec(s, r, mem.personality);
    const nightfallImminent =
      (world.phase === 'PREP' || world.phase === 'DAY') && world.phaseTimer <= retreatLeadSec;
    const isNight = world.phase === 'NIGHT';

    const monsterThreateningOutside =
      world.phase !== 'PREP' &&
      monsterAlive &&
      m !== null &&
      (distToMonster < alertDist ||
        (monsterInSameWing && distToMonster < 480) ||
        (inForest && isPointInForest(m.x, m.y) && distToMonster < 400));

    const lowHpOutside = s.hp < s.maxHp * 0.65;
    const doorUnderAttack =
      world.phase !== 'PREP' && !r.doorBroken && r.doorHp < r.doorMaxHp * 0.85;

    const lootGainTarget =
      mem.personality === 'GREEDY' ? 115 : mem.personality === 'CAUTIOUS' ? 85 : 65;
    const grabbedGoodLoot =
      !insideOwnRoom &&
      (s.cash - mem.excursionStartCash >= lootGainTarget ||
        s.emeralds > mem.excursionStartEmeralds ||
        s.carriedLoot >= lootGainTarget);

    // Must return home immediately if Night, Nightfall imminent, Monster nearby, hurt, door hit, or haul complete
    const mustRetreatHome =
      isNight ||
      nightfallImminent ||
      monsterThreateningOutside ||
      lowHpOutside ||
      doorUnderAttack ||
      grabbedGoodLoot;

    // Only allow deliberate forest loot excursions during safe PREP / DAY windows with plenty of time left!
    const safeToVentureOut =
      !mustRetreatHome &&
      !mem.excursionDoneThisDay &&
      (world.phase === 'DAY' || (world.phase === 'PREP' && botIdx < 2)) &&
      world.phaseTimer > retreatLeadSec + 2.2 &&
      s.hp >= s.maxHp * 0.72 &&
      (!insideOwnRoom || s.cash < (mem.personality === 'GREEDY' ? 240 : 185));

    // Detect when previously targeted crate just broke -> brief natural pickup check
    if (mem.targetCrateId !== null) {
      const prevCrate = world.forestCrates?.find((c) => c.id === mem.targetCrateId);
      if (!prevCrate || prevCrate.broken || prevCrate.hp <= 0) {
        mem.targetCrateId = null;
        mem.crateEngagedId = null;
        mem.lootPauseT = 0.22 + this.rng() * 0.22;
      }
    }

    const objective = safeToVentureOut
      ? this.findForestObjective(s, r, botIdx, world, m)
      : null;

    if (mustRetreatHome && !insideOwnRoom) {
      mem.survivalPhase = 'RETREAT_HOME';
    } else if (objective && safeToVentureOut) {
      mem.survivalPhase = 'FOREST_LOOT';
    } else if (!insideOwnRoom) {
      mem.survivalPhase = 'RETREAT_HOME';
    } else {
      mem.survivalPhase = 'SHELTER_DEFEND';
    }

    const objectiveKey = objective
      ? objective.kind === 'crate'
        ? `crate:${objective.crate.id}`
        : `pickup:${Math.round(objective.x / 24)},${Math.round(objective.y / 24)}`
      : null;

    if (objectiveKey !== mem.lastObjectiveKey) {
      if (mem.lastObjectiveKey !== null && objectiveKey !== null && mem.survivalPhase === 'FOREST_LOOT') {
        mem.targetSwitchT = 0.24 + this.rng() * 0.26;
      }
      mem.lastObjectiveKey = objectiveKey;
      mem.targetCrateId = objective && objective.kind === 'crate' ? objective.crate.id : null;
      if (!objective || objective.kind !== 'crate' || objective.crate.id !== mem.crateEngagedId) {
        mem.crateEngagedId = null;
      }
    }

    // =========================================================================
    // 3. DEFENSIVE OUTDOOR DODGE (Evade Monster lunges/windups instead of face-tanking)
    // =========================================================================
    const imminentMeleeDanger =
      !insideOwnRoom &&
      monsterAlive &&
      m !== null &&
      world.phase !== 'PREP' &&
      (distToMonster <= 96 ||
        (distToMonster <= 132 &&
          (m.atkPhase === 'windup' || m.state === 'DASH' || m.hunterChaseActive)));

    if (imminentMeleeDanger && (s.dodgeCd ?? 0) <= 0 && (s.dodgeT ?? 0) <= 0) {
      if (!mem.dodgePending) {
        mem.dodgePending = true;
        // Brief believable human reflex (0.10s - 0.22s) before dodging
        mem.dodgeReactT = mem.personality === 'NERVOUS' ? 0.10 + this.rng() * 0.08 : 0.14 + this.rng() * 0.10;
      } else if (mem.dodgeReactT <= 0) {
        mem.dodgePending = false;
        dispatch(s.id, { type: 'dodge' });
      }
    } else {
      mem.dodgePending = false;
    }

    // =========================================================================
    // 4. MOVEMENT EXECUTION BY SURVIVAL PHASE
    // =========================================================================
    const threatAvoid =
      monsterAlive && m && world.phase !== 'PREP'
        ? { x: m.x, y: m.y, weight: 520 }
        : undefined;

    const accLv = world.matchAccountLevel ?? this.nav.getAccountLevel();
    if (mem.survivalPhase === 'RETREAT_HOME') {
      // Never pause/freeze in place when retreating!
      if (inForest && monsterAlive && m && distToMonster < 215 && world.phase !== 'PREP') {
        // Smart Outdoor Evasion: kite toward safest unlocked Forest Gate OR closer Warding Shrine while curving away from Monster
        const safeGate = this.pickBestUnlockedGate(
          s.x,
          s.y,
          r.bed.x,
          r.bed.y,
          accLv,
          threatAvoid,
        );
        let anchorX = safeGate.outsideX;
        let anchorY = safeGate.outsideY;
        const gateDist = Math.hypot(anchorX - s.x, anchorY - s.y);

        // Check if a lit or ready Warding Shrine in the same wing is closer & safer than the gate
        if (world.forestShrines && world.forestShrines.length > 0 && gateDist > 165) {
          for (let si = 0; si < world.forestShrines.length; si++) {
            const sh = world.forestShrines[si];
            if (sh.wing !== botWing) continue;
            if (sh.litT <= 0 && sh.cooldownT > 0) continue;
            const dSh = Math.hypot(sh.x - s.x, sh.y - s.y);
            const dMonSh = Math.hypot(sh.x - m.x, sh.y - m.y);
            if (dSh < gateDist * 0.72 && dMonSh > distToMonster + 45) {
              anchorX = sh.x;
              anchorY = sh.y;
              break;
            }
          }
        }

        const toAx = anchorX - s.x;
        const toAy = anchorY - s.y;
        const toAD = Math.max(1, Math.hypot(toAx, toAy));
        const awayX = s.x - m.x;
        const awayY = s.y - m.y;
        const awayD = Math.max(1, Math.hypot(awayX, awayY));

        // If very close to the gate opening, sprint straight through into the Mansion!
        if (gateDist < 95) {
          this.steerSurvivorToPoint(s, mem, safeGate.insideX, safeGate.insideY, dt, world, dispatch, threatAvoid, true);
        } else {
          // Blend 64% toward safe gate/shrine anchor + 36% evasive vector away from Monster
          // (never backs blindly into dead-end outer forest wall!)
          let vx = (toAx / toAD) * 0.64 + (awayX / awayD) * 0.36;
          let vy = (toAy / toAD) * 0.64 + (awayY / awayD) * 0.36;
          // If Monster stands directly between bot and anchor, add perpendicular juke
          const dotBlock = (toAx / toAD) * (-awayX / awayD) + (toAy / toAD) * (-awayY / awayD);
          if (dotBlock > 0.65) {
            const perpX = -(awayY / awayD) * mem.detourSign;
            const perpY = (awayX / awayD) * mem.detourSign;
            vx += perpX * 0.55;
            vy += perpY * 0.55;
          }
          const vm = Math.max(0.001, Math.hypot(vx, vy));
          this.nav.computeTreeAvoidanceSteer(s.x, s.y, s.radius, vx / vm, vy / vm, this.steerScratch);
          this.applySmoothSteer(s, mem, this.steerScratch.x, this.steerScratch.y, dt, dispatch, true);
        }
      } else {
        // Clean, unstoppable A* + Gate retreat all the way through the safest unlocked Forest Gate into own room onto Bed!
        this.steerSurvivorToPoint(s, mem, r.bed.x, r.bed.y, dt, world, dispatch, threatAvoid, true);
      }
    } else if (mem.survivalPhase === 'FOREST_LOOT' && objective) {
      if (s.isHunting) {
        dispatch(s.id, { type: 'toggleHunt' });
      }
      if (mem.targetSwitchT > 0 || mem.lootPauseT > 0) {
        this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
      } else if (objective.kind === 'pickup') {
        this.steerSurvivorToPoint(s, mem, objective.x, objective.y, dt, world, dispatch, threatAvoid);
      } else {
        const fc = objective.crate;
        const dCrate = Math.hypot(fc.x - s.x, fc.y - s.y);
        if (!inForest || dCrate > 115) {
          const gate = this.getNearestUnlockedGate(fc.x, fc.y, accLv);
          const toGateDx = gate.outsideX - fc.x;
          const toGateDy = gate.outsideY - fc.y;
          const toGateD = Math.max(1, Math.hypot(toGateDx, toGateDy));
          // Always position on the gate-facing side of the crate for an instant clean escape!
          const standX = fc.x + (toGateDx / toGateD) * 60;
          const standY = fc.y + (toGateDy / toGateD) * 60;
          this.steerSurvivorToPoint(s, mem, standX, standY, dt, world, dispatch, threatAvoid);
        } else {
          if (mem.crateEngagedId !== fc.id) {
            mem.crateEngagedId = fc.id;
            mem.crateAimDelayT = 0.28 + this.rng() * 0.28;
          }
          if (dCrate < 42) {
            const dx = s.x - fc.x;
            const dy = s.y - fc.y;
            const d = Math.max(1, Math.hypot(dx, dy));
            this.applySmoothSteer(s, mem, dx / d, dy / d, dt, dispatch);
          } else {
            this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
          }
          if (mem.crateAimDelayT <= 0 && s.shootCd <= 0) {
            dispatch(s.id, { type: 'fireShotgun' });
            if (this.rng() < 0.25) {
              mem.crateAimDelayT = 0.22 + this.rng() * 0.22;
            }
          }
        }
      }
    } else {
      // SHELTER_DEFEND: inside own room -> settle cleanly on Bed so passive income runs at 100%
      const distBed = Math.hypot(s.x - r.bed.x, s.y - r.bed.y);
      if (distBed > 18) {
        this.steerSurvivorToPoint(s, mem, r.bed.x, r.bed.y, dt, world, dispatch);
      } else {
        if (s.vx !== 0 || s.vy !== 0 || Math.hypot(mem.steerX, mem.steerY) > 0.04) {
          this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
        }
        if (mem.mood === 'COWER' && !r.doorBroken && mem.glanceCdT <= 0) {
          mem.glanceCdT = 0.55 + this.rng() * 0.45;
          dispatch(s.id, {
            type: 'botMood',
            mood: 'COWER',
            glanceAngle: Math.atan2(r.door.y - s.y, r.door.x - s.x) + (this.rng() - 0.5) * 0.24,
            glanceDur: 0.45,
          });
        }
      }
    }

    // Human reaction latency for emergency repair when door takes damage (lagging GREEDY bots react late!)
    const repairThreshold =
      mem.personality === 'CAUTIOUS' ? 0.58 : mem.personality === 'NERVOUS' ? 0.45 : 0.35;
    const needsEmergencyRepair =
      insideOwnRoom &&
      !r.doorBroken &&
      r.doorHp < r.doorMaxHp * repairThreshold &&
      r.repairCd <= 0 &&
      r.repairActiveT <= 0;
    if (needsEmergencyRepair) {
      if (!mem.repairPending) {
        mem.repairPending = true;
        mem.repairReactT =
          mem.personality === 'GREEDY'
            ? 0.68 + this.rng() * 0.42
            : 0.34 + this.rng() * 0.36;
      } else if (mem.repairReactT <= 0) {
        mem.repairPending = false;
        dispatch(s.id, { type: 'emergencyRepair' });
      }
    } else {
      mem.repairPending = false;
    }

    if (!econTick) return;

    // =========================================================================
    // 5. PERSONALITY-DRIVEN ROOM DEFENSE & ECONOMY SCALING (6 Base Unlocked Slots ONLY!)
    //    - GREEDY: max Door Lv.1, 1 Turret Lv.1, NO Drone/Overclock, max Shotgun Lv.1
    //    - NERVOUS: max Door Lv.2, 1 Turret Lv.2, NO Drone/Overclock, max Shotgun Lv.2
    //    - CAUTIOUS: max Door Lv.3, 2 Turrets Lv.2, max Shotgun Lv.2
    // =========================================================================
    const doorUnderSiege = r.doorFlash > 0 || (r.doorSuppressedT ?? 0) > 0;
    const manualRepairThresh =
      mem.personality === 'CAUTIOUS' ? 0.62 : mem.personality === 'NERVOUS' ? 0.50 : 0.38;
    if (!r.doorBroken && !doorUnderSiege && r.doorHp < r.doorMaxHp * manualRepairThresh) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'repair' });
    }

    // Strict Fair AI Bot Rule: only ever consider the 6 base unlocked slots (!sl.locked)
    const emp = r.slots.findIndex((sl) => !sl.locked && !sl.building);
    let pr = 0;
    let tu = 0;
    let fr = 0;
    let dr = 0;
    let oc = 0;
    for (let i = 0; i < r.slots.length; i++) {
      const b = r.slots[i].building;
      if (!b) continue;
      if (b.kind === 'printer') pr++;
      else if (b.kind === 'turret') tu++;
      else if (b.kind === 'frost') fr++;
      else if (b.kind === 'drone') dr++;
      else if (b.kind === 'overclock') oc++;
    }

    const maxTurrets = mem.personality === 'CAUTIOUS' ? 2 : 1;
    const maxDoorLv = mem.personality === 'CAUTIOUS' ? 3 : mem.personality === 'NERVOUS' ? 2 : 1;
    const maxGunLv = mem.personality === 'GREEDY' ? 1 : 2;
    const maxBedLv = mem.personality === 'CAUTIOUS' ? 3 : 2;

    const nextBedCost = Config.BEDS[r.bedLv + 1]?.cost ?? 99999;
    const nextDoorCost = Config.DOORS[r.doorLv + 1]?.cost ?? 99999;
    const nextGunCost = Config.GUNS[s.gunLv + 1]?.cost ?? 99999;

    // GREEDY lagging curve: rushes Bed & Money Printers before reinforcing Door Lv.1 or Turret Lv.1
    if (mem.personality === 'GREEDY') {
      if (r.bedLv < 1 && s.cash >= nextBedCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
        return;
      }
      if (pr < 1 && emp !== -1 && s.cash >= Config.PRINTERS[0].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'printer' });
        return;
      }
      if (r.bedLv < 2 && s.cash >= nextBedCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
        return;
      }
      if (r.doorLv < maxDoorLv && s.cash >= nextDoorCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
        return;
      }
      if (pr < 2 && emp !== -1 && s.cash >= Config.PRINTERS[0].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'printer' });
        return;
      }
      if (tu < maxTurrets && emp !== -1 && s.cash >= Config.TURRETS[0].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'turret' });
        return;
      }
      if (s.gunLv < maxGunLv && s.cash >= Config.GUNS[1].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'gun' });
        return;
      }
    } else {
      // CAUTIOUS & NERVOUS foundation (Bed Lv.1 + Door Lv.1 + Turret #1 + Shotgun Lv.1)
      if (r.bedLv < 1 && s.cash >= nextBedCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
        return;
      }
      if (r.doorLv < 1 && s.cash >= nextDoorCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
        return;
      }
      if (tu < 1 && emp !== -1 && s.cash >= Config.TURRETS[0].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'turret' });
        return;
      }
      if (s.gunLv < 1 && s.cash >= Config.GUNS[1].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'gun' });
        return;
      }

      // Mid-game ramp: CAUTIOUS upgrades Door Lv.2 & Turret #2 earlier; NERVOUS invests in Bed/Printer first
      if (mem.personality === 'CAUTIOUS' && r.doorLv < 2 && s.cash >= nextDoorCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
        return;
      }
      if (r.bedLv < 2 && s.cash >= nextBedCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
        return;
      }
      if (pr < 1 && emp !== -1 && s.cash >= Config.PRINTERS[0].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'printer' });
        return;
      }
      if (r.doorLv < maxDoorLv && s.cash >= nextDoorCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
        return;
      }
      if (mem.personality === 'CAUTIOUS' && tu < maxTurrets && emp !== -1 && s.cash >= Config.TURRETS[0].cost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'turret' });
        return;
      }
      if (mem.personality === 'CAUTIOUS' && r.doorLv < maxDoorLv && s.cash >= nextDoorCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
        return;
      }
      if (r.bedLv < maxBedLv && s.cash >= nextBedCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
        return;
      }
    }

    // Step C: Fill remaining base slots strictly within personality caps
    if (pr < 2 && emp !== -1 && s.cash >= Config.PRINTERS[0].cost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'printer' });
      return;
    }
    if (mem.personality === 'CAUTIOUS' && fr < 1 && emp !== -1 && s.cash >= Config.FROST_COILS[0].cost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'frost' });
      return;
    }
    if (mem.personality === 'CAUTIOUS' && dr < 1 && emp !== -1 && s.cash >= Config.REPAIR_DRONES[0].cost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'drone' });
      return;
    }
    if (
      mem.personality === 'CAUTIOUS' &&
      oc < 1 &&
      pr + tu + fr + dr >= 3 &&
      emp !== -1 &&
      s.cash >= Config.OVERCLOCK_NODES[0].cost
    ) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'overclock' });
      return;
    }
    if (tu < maxTurrets && emp !== -1 && s.cash >= Config.TURRETS[0].cost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'turret' });
      return;
    }

    // Step D: Capped upgrades bounded strictly by personality ceilings
    const upgradeSlotIdx = this.findBestUpgradeableSlot(r, s.cash, mem.personality);
    const roll = this.rng();

    if (
      !r.doorBroken &&
      r.doorLv < maxDoorLv &&
      s.cash >= nextDoorCost &&
      (r.doorHp < r.doorMaxHp * 0.9 || roll < 0.32)
    ) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
      return;
    }
    if (upgradeSlotIdx !== -1 && roll < 0.68) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: upgradeSlotIdx });
      return;
    }
    if (r.bedLv < maxBedLv && s.cash >= nextBedCost && roll < 0.85) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
      return;
    }
    if (s.gunLv < maxGunLv && s.cash >= nextGunCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'gun' });
      return;
    }
    if (upgradeSlotIdx !== -1) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: upgradeSlotIdx });
    } else if (!r.doorBroken && r.doorLv < maxDoorLv && s.cash >= nextDoorCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
    } else if (r.bedLv < maxBedLv && s.cash >= nextBedCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
    }
  }

  private computeApproximateSoundSpot(
    rx: number,
    ry: number,
    rooms: readonly Room[],
    m: Monster,
  ): { x: number; y: number } {
    // Displace target by 50..92px in an imprecise offset direction so sound NEVER grants exact player GPS
    const baseTheta = this.rng() * TWO_PI;
    const baseDist = 50 + this.rng() * 42;
    for (let attempt = 0; attempt < 6; attempt++) {
      const ang = baseTheta + attempt * (Math.PI / 3);
      const cx = Math.max(
        Config.WOODS_MIN_X + 24,
        Math.min(Config.WOODS_MAX_X - 24, rx + Math.cos(ang) * baseDist),
      );
      const cy = Math.max(
        Config.WOODS_MIN_Y + 24,
        Math.min(Config.WORLD_H - 24, ry + Math.sin(ang) * baseDist),
      );
      // Keep out of solid walls or intact locked room interiors
      if (cx >= 0 && cx < Config.WORLD_W && cy >= 0 && cy < Config.WORLD_H) {
        const tc = Math.floor(cx / Config.TILE);
        const tr = Math.floor(cy / Config.TILE);
        if (
          tr >= 0 &&
          tr < this.nav.rows &&
          tc >= 0 &&
          tc < this.nav.cols &&
          this.nav.isTileBlocked(tc, tr, rooms, m, true)
        ) {
          continue;
        }
        // Avoid picking an offset directly inside a closed room
        let inClosedRoom = false;
        for (let ri = 0; ri < rooms.length; ri++) {
          const rm = rooms[ri];
          if (
            !rm.doorBroken &&
            cx >= rm.x &&
            cx <= rm.x + rm.w &&
            cy >= rm.y &&
            cy <= rm.y + rm.h
          ) {
            inClosedRoom = true;
            break;
          }
        }
        if (inClosedRoom) continue;
      }
      return { x: cx, y: cy };
    }
    // Safe fallback slightly offset along corridor axis
    return {
      x: Math.max(Config.WOODS_MIN_X + 24, Math.min(Config.WOODS_MAX_X - 24, rx + 36)),
      y: Math.max(Config.WOODS_MIN_Y + 24, Math.min(Config.WORLD_H - 24, ry)),
    };
  }

  private updateMonsterBot(
    m: Monster,
    dt: number,
    slow: boolean,
    world: BotExtendedWorldView,
    dispatch: CommandDispatcher,
  ): void {
    // =========================================================================
    // BRAIN 1: Hidden Horror AI Director (4-stage sawtooth, Menace, coarse region, DDA)
    //          NEVER feeds exact player coordinates to Brain 2!
    // =========================================================================
    const directive = this.director.update(dt, world, m, {
      monsterAwareness: this.monsterAwareness,
      monsterChaseTargetId: this.monsterChaseTargetId,
      monsterSiegeRoomId: this.monsterRoomId,
      monsterSiegeActive: this.monsterSiegeActiveNow,
      monsterRetreating: this.monsterRetreat,
      playerTargetCooldownT: this.monsterPlayerTargetCooldownT,
    });
    this.monsterSiegeActiveNow = false;

    const baseAggMult = world.monsterScaling?.aggressionMult ?? 1.0;
    const aggMult = Math.max(0.74, Math.min(1.42, baseAggMult + directive.ddaAggressionOffset));
    const bloodMoon = world.nightEvent?.id === 'blood_moon' && world.nightEvent.timer > 0;
    const baseVisionRange = Math.round(
      (225 + (aggMult - 0.85) * 65 + directive.visionRangeBonus + (bloodMoon ? 24 : 0)) *
        (this.monsterRetreat ? 0.82 : 1),
    );
    const visionHalfAngle = this.monsterAwareness === 'PATROL' ? 0.58 : 0.68;

    const emitAwareness = (spottedPlayer = false) => {
      dispatch(m.id, {
        type: 'monsterAwareness',
        awarenessState: this.monsterAwareness,
        visionAngle: this.monsterVisionAngle,
        visionRange: baseVisionRange,
        visionHalfAngle,
        woundedEscapeActive: this.monsterRetreat,
        playerTargetCooldownT: this.monsterPlayerTargetCooldownT,
        investigateX: this.monsterAwareness === 'INVESTIGATE' ? this.monsterInvestigateX : undefined,
        investigateY: this.monsterAwareness === 'INVESTIGATE' ? this.monsterInvestigateY : undefined,
        spottedPlayer,
        directorSpeedMult: directive.speedMult,
        directorSurge: directive.surge,
        directorLootLuck: directive.lootLuck01,
      });
    };

    if (world.phase === 'PREP') {
      this.monsterAwareness = 'PATROL';
      this.monsterRetreat = false;
      this.monsterHellRetreatElapsedT = 0;
      this.monsterHellStayT = 0;
      this.monsterWasDetourActive = false;
      emitAwareness(false);
      return;
    }

    this.monsterDetourT = Math.max(0, this.monsterDetourT - dt);
    if (this.monsterAvoidT > 0) {
      this.monsterAvoidT = Math.max(0, this.monsterAvoidT - dt);
      if (this.monsterAvoidT <= 0) this.monsterAvoidRoomId = null;
    }
    if (this.monsterPlayerTargetCooldownT > 0) {
      this.monsterPlayerTargetCooldownT = Math.max(0, this.monsterPlayerTargetCooldownT - dt);
    }

    // Smooth stuck detection -> tangent detour + fresh A* path (zero instant coordinate snapping!)
    const monsterInForest = isPointInForest(m.x, m.y);
    if (this.monsterPath.length > 0 || monsterInForest || Math.hypot(m.vx, m.vy) > 0.1) {
      this.monsterStuckT += dt;
      if (this.monsterStuckT >= 0.42) {
        if (Math.hypot(m.x - this.monsterLastX, m.y - this.monsterLastY) < 5) {
          this.monsterDetourSign = this.monsterDetourSign === 1 ? -1 : 1;
          this.monsterDetourT = 0.45;
          this.monsterPath = [];
        }
        this.monsterLastX = m.x;
        this.monsterLastY = m.y;
        this.monsterStuckT = 0;
      }
    } else {
      this.monsterStuckT = 0;
      this.monsterLastX = m.x;
      this.monsterLastY = m.y;
    }

    // Helper: steer cleanly and rotate directional vision cone toward heading
    const steerDirect = (tx: number, ty: number, lockVision = false) => {
      const dx = tx - m.x;
      const dy = ty - m.y;
      const d = Math.hypot(dx, dy);
      if (d <= 4) {
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
        return;
      }
      let dirX = dx / d;
      let dirY = dy / d;

      // Smooth tree skirt avoidance in Cursed Forest so Monster physically curves around trunks
      if (monsterInForest) {
        this.nav.computeTreeAvoidanceSteer(m.x, m.y, m.radius, dirX, dirY, this.steerScratch);
        dirX = this.steerScratch.x;
        dirY = this.steerScratch.y;
      }

      // Smooth tangent detour if stuck on a corner or tree cluster
      if (this.monsterDetourT > 0) {
        const perpX = -dirY * this.monsterDetourSign;
        const perpY = dirX * this.monsterDetourSign;
        const vx = dirX * 0.55 + perpX * 0.85;
        const vy = dirY * 0.55 + perpY * 0.85;
        const vm = Math.max(0.001, Math.hypot(vx, vy));
        dirX = vx / vm;
        dirY = vy / vm;
      }

      if (!lockVision) {
        const desiredAng = Math.atan2(dirY, dirX);
        const turnRate = this.monsterAwareness === 'CHASE' ? 7.5 : 4.2;
        this.monsterVisionAngle = turnAngleToward(this.monsterVisionAngle, desiredAng, turnRate * dt);
      }
      dispatch(m.id, { type: 'moveVec', dx: dirX, dy: dirY });
    };

    const follow = (tx: number, ty: number, lockVision = false) => {
      const targetInForest = isPointInForest(tx, ty);
      const monsterInHell = m.y >= Config.WORLD_H;
      const targetInHell = ty >= Config.WORLD_H;
      // Direct steering only when Monster & target share the exact same forest wing or both in Hell Zone
      if (
        (monsterInHell && targetInHell) ||
        (monsterInForest && targetInForest && getForestWing(m.x, m.y) === getForestWing(tx, ty))
      ) {
        this.monsterPath = [];
        steerDirect(tx, ty, lockVision);
        return;
      }

      const goalShifted = Math.hypot(tx - this.monsterGoalX, ty - this.monsterGoalY) > 36;
      if (this.monsterPath.length === 0 || goalShifted) {
        this.monsterPath = this.nav.findPath(m.x, m.y, tx, ty, world.rooms, m, true);
        this.monsterGoalX = tx;
        this.monsterGoalY = ty;
      }

      while (this.monsterPath.length > 0) {
        const wp = this.monsterPath[0];
        const reachR = this.monsterPath.length === 1 ? 14 : 20;
        if (Math.hypot(wp.x - m.x, wp.y - m.y) <= reachR) {
          this.monsterPath.shift();
        } else {
          break;
        }
      }

      if (this.monsterPath.length > 0) {
        const wp = this.monsterPath[0];
        steerDirect(wp.x, wp.y, lockVision);
      } else {
        steerDirect(tx, ty, lockVision);
      }
    };

    // =========================================================================
    // 1. STRICT HELL ZONE RETREAT RULE (Only when genuinely wounded <30% HP!)
    //    Never retreats on light chip damage. Brief & hard-capped so it cannot stall.
    //    When Hell Zone is locked (Account Lv < 10), falls back safely to the Mansion's
    //    Center Summoning Circle instead of walking into the locked Hell Gate.
    // =========================================================================
    const accLv = world.matchAccountLevel ?? this.nav.getAccountLevel();
    const hellUnlocked = accLv >= 10;
    const retreatTargetX = hellUnlocked ? HELL_ZONE_HEAL_X : Config.CENTER_X;
    const retreatTargetY = hellUnlocked ? HELL_ZONE_HEAL_Y : Config.CENTER_Y;
    const isWaypointUnlocked = (wp: DirectorPatrolWaypoint): boolean => {
      if (wp.region === 'WEST_FOREST' && accLv < 6) return false;
      if (wp.region === 'EAST_FOREST' && accLv < 10) return false;
      return true;
    };
    const selectUnlockedPatrolWp = (): DirectorPatrolWaypoint => {
      const candidate = this.director.selectBiasedPatrolWaypoint(
        m.x,
        m.y,
        this.monsterPatrolWp.id,
      );
      if (isWaypointUnlocked(candidate)) return candidate;
      const unlockedWps = DIRECTOR_PATROL_WAYPOINTS.filter(
        (wp) => wp.id !== this.monsterPatrolWp.id && isWaypointUnlocked(wp),
      );
      if (unlockedWps.length > 0) {
        return unlockedWps[Math.floor(this.rng() * unlockedWps.length)] ?? unlockedWps[0];
      }
      return DIRECTOR_PATROL_WAYPOINTS[0];
    };
    if (!isWaypointUnlocked(this.monsterPatrolWp)) {
      this.monsterPatrolWp = selectUnlockedPatrolWp();
      this.monsterPath = [];
    }

    const hellCanHeal = world.hellZone
      ? world.hellZone.canMonsterHealInHellZone()
      : (m.hellHealCooldownT ?? 0) <= 0;
    const hpRatio = m.maxHp > 0 ? m.hp / m.maxHp : 1;

    if (
      world.phase === 'NIGHT' &&
      !this.monsterRetreat &&
      hpRatio < Config.MONSTER_RETREAT_HP_PCT &&
      hellCanHeal
    ) {
      this.monsterRetreat = true;
      this.monsterHellRetreatElapsedT = 0;
      this.monsterHellStayT = 0;
      this.monsterRoomId = null;
      this.monsterChaseTargetId = null;
      this.monsterAwareness = 'PATROL';
      this.monsterInvestigateTimer = 0;
      this.monsterPath = [];
      this.director.notifyMonsterWoundedRetreat();
    } else if (this.monsterRetreat) {
      this.monsterHellRetreatElapsedT += dt;
      const inRetreatShelter = hellUnlocked
        ? m.y >= Config.WORLD_H
        : Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) <= Config.CIRCLE_R + 12;
      if (inRetreatShelter) {
        this.monsterHellStayT += dt;
      }
      // Strictly capped exit: leave as soon as heal finishes/locks, HP >= 56%, stay cap, or trip cap hits
      if (
        !hellCanHeal ||
        hpRatio >= 0.56 ||
        this.monsterHellStayT >= MONSTER_HELL_RETREAT_MAX_STAY_SEC ||
        this.monsterHellRetreatElapsedT >= MONSTER_HELL_RETREAT_MAX_TOTAL_SEC
      ) {
        this.monsterRetreat = false;
        this.monsterHellRetreatElapsedT = 0;
        this.monsterHellStayT = 0;
        this.monsterPath = [];
        world.hellZone?.lockMonsterHealCooldown?.();
        this.monsterPatrolWp = selectUnlockedPatrolWp();
        this.monsterPatrolLegT = 1.8;
      }
    }

    // DAY Phase: retreat underground into the bottom Hell Zone (or Center Summoning Circle if Hell Zone < Lv.10)
    if (world.phase === 'DAY') {
      if (this.monsterRetreat) {
        world.hellZone?.lockMonsterHealCooldown?.();
      }
      this.monsterAwareness = 'PATROL';
      this.monsterChaseTargetId = null;
      this.monsterInvestigateTimer = 0;
      this.monsterRoomId = null;
      this.monsterRetreat = false;
      this.monsterHellRetreatElapsedT = 0;
      this.monsterHellStayT = 0;
      this.monsterWasDetourActive = false;
      const inDayShelter = hellUnlocked
        ? m.y >= Config.WORLD_H + 55
        : Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) <= 28;
      if (!inDayShelter && Math.hypot(m.x - retreatTargetX, m.y - retreatTargetY) > 28) {
        follow(retreatTargetX, retreatTargetY);
      } else {
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
      }
      emitAwareness(false);
      return;
    }

    // Active Wounded Escape (<30% HP): limp down toward bottom Hell Zone (or Center Circle if < Lv.10)
    if (this.monsterRetreat) {
      this.monsterAwareness = 'PATROL';
      this.monsterChaseTargetId = null;
      this.monsterInvestigateTimer = 0;
      const distToHealSpot = Math.hypot(m.x - retreatTargetX, m.y - retreatTargetY);
      if (distToHealSpot > 28) {
        follow(retreatTargetX, retreatTargetY);
      } else {
        // Inside sanctuary — stand still briefly to recover up to cap (players can still interrupt!)
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
        this.monsterVisionAngle = turnAngleToward(this.monsterVisionAngle, -Math.PI * 0.5, 3.0 * dt);
      }
      emitAwareness(false);
      return;
    }

    // =========================================================================
    // 2. BRAIN 2: TRUE DIRECTIONAL VISION CONE PERCEPTION (No Omniscience!)
    //    CHASE (!) triggers ONLY when an exposed survivor enters the directional
    //    vision cone with unobstructed line-of-sight past walls & forest trees.
    // =========================================================================
    const isSafelyInRoom = (s: Survivor): boolean => {
      if (s.roomId === null) return false;
      const ownRoom = world.rooms[s.roomId];
      return Boolean(
        ownRoom &&
          !ownRoom.doorBroken &&
          s.x >= ownRoom.x + 6 &&
          s.x <= ownRoom.x + ownRoom.w - 6 &&
          s.y >= ownRoom.y + 6 &&
          s.y <= ownRoom.y + ownRoom.h - 6,
      );
    };

    let spottedTarget: Survivor | null = null;
    let spottedDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < world.survivors.length; i++) {
      const s = world.survivors[i];
      if (!s.alive || isSafelyInRoom(s)) continue;
      const dx = s.x - m.x;
      const dy = s.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d > baseVisionRange) continue;

      const angToTarget = Math.atan2(dy, dx);
      const angDiff = Math.abs(wrapAngle(angToTarget - this.monsterVisionAngle));
      const inCone = angDiff <= visionHalfAngle;
      const bodyBump = d <= 44;
      if (!inCone && !bodyBump) continue;

      // Must have unobstructed line-of-sight (blocked by Mansion walls, intact doors, and Forest trees!)
      if (!this.nav.hasLineOfSight(m.x, m.y, s.x, s.y, world.rooms)) continue;

      // Prefer closer visible target (slightly favoring player if equidistant)
      const weightedDist = s.isPlayer ? d * 0.92 : d;
      if (weightedDist < spottedDist) {
        spottedDist = weightedDist;
        spottedTarget = s;
      }
    }

    if (spottedTarget) {
      this.monsterAwareness = 'CHASE';
      this.monsterChaseTargetId = spottedTarget.id;
      this.monsterLastSeenX = spottedTarget.x;
      this.monsterLastSeenY = spottedTarget.y;
      this.monsterLoseSightT = 0;
      this.monsterInvestigateTimer = 0;
      this.monsterInvestigateSearching = false;
      this.monsterRoomId = null;
      this.monsterDoorSiegeT = 0;
      this.monsterRoamPauseT = 0;

      const aimAng = Math.atan2(spottedTarget.y - m.y, spottedTarget.x - m.x);
      this.monsterVisionAngle = turnAngleToward(this.monsterVisionAngle, aimAng, 8.5 * dt);
      follow(spottedTarget.x, spottedTarget.y, true);

      const trueDist = Math.hypot(spottedTarget.x - m.x, spottedTarget.y - m.y);
      if (trueDist < 195 && m.skills.frenzy.cd <= 0 && aggMult >= 0.86) {
        dispatch(m.id, { type: 'useSkill', skill: 'frenzy' });
      } else if (trueDist > 130 && trueDist < 260 && m.skills.dash.cd <= 0 && aggMult >= 0.93) {
        dispatch(m.id, { type: 'useSkill', skill: 'dash' });
      }
      emitAwareness(spottedTarget.isPlayer);
      return;
    }

    // If currently in CHASE but survivor broke LOS around walls/trees:
    // ONLY check last-seen position — NEVER read hidden survivor coordinates!
    if (this.monsterAwareness === 'CHASE') {
      this.monsterLoseSightT += dt;
      const distLastSeen = Math.hypot(this.monsterLastSeenX - m.x, this.monsterLastSeenY - m.y);
      if (distLastSeen > 26 && this.monsterLoseSightT < 2.6) {
        follow(this.monsterLastSeenX, this.monsterLastSeenY);
        emitAwareness(false);
        return;
      }
      // Arrived at last-seen spot or search timeout -> drop cleanly to INVESTIGATE (?)
      this.monsterAwareness = 'INVESTIGATE';
      this.monsterChaseTargetId = null;
      this.monsterInvestigateX = this.monsterLastSeenX;
      this.monsterInvestigateY = this.monsterLastSeenY;
      this.monsterInvestigateSearching = true;
      this.monsterInvestigateTimer = 2.6;
      this.monsterInvestigateBaseAngle = this.monsterVisionAngle;
      this.monsterPath = [];
    }

    // =========================================================================
    // 3. BRAIN 2: APPROXIMATE LOCAL SOUND INVESTIGATION (INVESTIGATE — '?' Yellow)
    //    Triggered by local gunfire, crate breaks, and Warding Shrines within
    //    realistic hearing radius (never cross-map!). Moves to offset area.
    // =========================================================================
    if (world.noiseRipples && world.noiseRipples.length > 0) {
      let bestRipple: { x: number; y: number; loudness: number; key: string; isDecoy: boolean } | null = null;
      let bestScore = -1;
      for (let i = 0; i < world.noiseRipples.length; i++) {
        const rp = world.noiseRipples[i];
        // Ignore nearly-faded ripples
        if (rp.life < rp.maxLife * 0.35) continue;
        // Realistic local hearing radius (capped at 350px — zero cross-map omniscience!)
        const hearRadius = Math.min(350, Math.max(175, rp.loudness * 1.08));
        const d = Math.hypot(rp.x - m.x, rp.y - m.y);
        if (d > hearRadius) continue;

        const rKey = `${Math.round(rp.x / 16)},${Math.round(rp.y / 16)},${Math.round(rp.loudness)}`;
        if (rKey === this.monsterLastHeardRippleKey) continue;

        const isDecoy = rp.sourceId === 'decoy';
        const score = rp.loudness + (isDecoy ? 80 : 0) - d * 0.45;
        if (score > bestScore) {
          bestScore = score;
          bestRipple = { x: rp.x, y: rp.y, loudness: rp.loudness, key: rKey, isDecoy };
        }
      }

      if (bestRipple) {
        const shouldInvestigate =
          this.monsterRoomId === null || (bestRipple.isDecoy && this.monsterDoorSiegeT < 2.2);
        if (shouldInvestigate) {
          const approx = this.computeApproximateSoundSpot(bestRipple.x, bestRipple.y, world.rooms, m);
          this.monsterLastHeardRippleKey = bestRipple.key;
          this.monsterAwareness = 'INVESTIGATE';
          this.monsterInvestigateX = approx.x;
          this.monsterInvestigateY = approx.y;
          this.monsterInvestigateSearching = false;
          this.monsterInvestigateTimer = 7.0; // Max travel + search window
          this.monsterRoomId = null;
          this.monsterDoorSiegeT = 0;
          this.monsterPath = [];
        }
      }
    }

    if (this.monsterAwareness === 'INVESTIGATE') {
      this.monsterInvestigateTimer -= dt;
      const distInv = Math.hypot(this.monsterInvestigateX - m.x, this.monsterInvestigateY - m.y);

      if (!this.monsterInvestigateSearching) {
        if (distInv > 26 && this.monsterInvestigateTimer > 2.4) {
          follow(this.monsterInvestigateX, this.monsterInvestigateY);
          emitAwareness(false);
          return;
        }
        // Reached approximate sound area -> pause briefly & sweep vision cone
        this.monsterInvestigateSearching = true;
        this.monsterInvestigateTimer = Math.min(this.monsterInvestigateTimer, 2.8);
        this.monsterInvestigateBaseAngle = this.monsterVisionAngle;
      }

      if (this.monsterInvestigateTimer > 0) {
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
        const sweepOffset = Math.sin((2.8 - this.monsterInvestigateTimer) * 2.5) * 0.85;
        this.monsterVisionAngle = wrapAngle(this.monsterInvestigateBaseAngle + sweepOffset);
        emitAwareness(false);
        return;
      }

      // Saw nobody after brief search -> drop back to Director-biased PATROL
      this.monsterAwareness = 'PATROL';
      this.monsterInvestigateSearching = false;
      this.monsterPath = [];
      this.monsterPatrolWp = selectUnlockedPatrolWp();
      this.monsterPatrolLegT = 2.8;
    }

    // =========================================================================
    // 4. DIRECTOR-BIASED PATROL & 4-STAGE SAWTOOTH ROOM PRESSURE
    //    - BUILD_UP / SUSTAIN_PEAK: ~70% tension focused on Player's half/wing/door
    //    - PEAK_FADE / BREATHER: capped 8-12s detour to harass an AI Survivor room
    // =========================================================================
    this.monsterAwareness = 'PATROL';

    const validRoom = (id: number) => {
      const r = world.rooms[id];
      if (!r || r.ownerId === null) return false;
      for (let i = 0; i < world.survivors.length; i++) {
        const sv = world.survivors[i];
        if (sv.id === r.ownerId && sv.alive) return true;
      }
      return false;
    };

    const getRoomOwner = (r: Room): Survivor | undefined => {
      for (let i = 0; i < world.survivors.length; i++) {
        const sv = world.survivors[i];
        if (sv.id === r.ownerId && sv.alive) return sv;
      }
      return undefined;
    };

    const advanceBiasedPatrolWaypoint = () => {
      this.monsterPatrolWp = selectUnlockedPatrolWp();
      this.monsterPath = [];
    };

    // Helper: break off current door siege and coordinate with Brain 1
    const breakOffCurrentRoom = (triggerHiss: boolean, fromTurretRepel: boolean) => {
      if (this.monsterRoomId === null) return;
      const prevRoom = world.rooms[this.monsterRoomId];
      const prevOwner = prevRoom ? getRoomOwner(prevRoom) : undefined;
      const wasPlayerRoom = Boolean(prevOwner?.isPlayer || this.monsterPressuredPlayerRoom);
      if (triggerHiss) {
        dispatch(m.id, { type: 'hiss' });
      }
      this.monsterAvoidRoomId = this.monsterRoomId;
      this.monsterAvoidT = 9.0;
      if (wasPlayerRoom) {
        if (fromTurretRepel) {
          // Earned fortified-door repel lockout aligned with the 8-12s AI detour
          const baseCd = 10.2 / Math.max(0.92, Math.min(1.12, aggMult));
          this.monsterPlayerTargetCooldownT = Math.max(9.0, Math.min(12.0, baseCd + this.rng() * 1.4));
        } else {
          // Natural peak release aligns cleanly with the capped 8-12s AI detour
          this.monsterPlayerTargetCooldownT = Math.max(
            this.monsterPlayerTargetCooldownT,
            Math.max(9.0, Math.min(12.0, directive.aiDetourRemainingT || 10.0)),
          );
        }
        this.director.notifyPlayerDoorRepelled(world, m);
      } else if (directive.aiDetourActive) {
        this.director.notifyDetourRoomFinished();
      }
      this.monsterPressuredPlayerRoom = false;
      this.monsterRoomId = null;
      this.monsterDoorSiegeT = 0;
      this.monsterPath = [];
      this.monsterEngagedHp = m.hp;
      advanceBiasedPatrolWaypoint();
      // Keep patrol transitions crisp so detour or return-to-player starts promptly
      this.monsterPatrolLegT = directive.aiDetourActive
        ? 0
        : directive.playerInOwnRoom
          ? 0.8 + this.rng() * 0.7
          : 2.0 + this.rng() * 1.4;
    };

    // Handle Director 4-stage transition into / out of capped 8-12s AI Survivor Detour
    if (directive.aiDetourActive && !this.monsterWasDetourActive) {
      // Entered PEAK_FADE -> immediately release Player's door and route to AI Survivor room!
      const curRoom = this.monsterRoomId !== null ? world.rooms[this.monsterRoomId] : null;
      const curOwner = curRoom ? getRoomOwner(curRoom) : undefined;
      if (curOwner?.isPlayer || this.monsterPressuredPlayerRoom) {
        this.monsterAvoidRoomId = this.monsterRoomId;
        this.monsterAvoidT = Math.max(this.monsterAvoidT, directive.aiDetourRemainingT);
        this.monsterPlayerTargetCooldownT = Math.max(
          this.monsterPlayerTargetCooldownT,
          Math.max(9.0, directive.aiDetourRemainingT),
        );
        this.monsterPressuredPlayerRoom = false;
      }
      this.monsterPatrolLegT = 0;
      this.monsterRoamPauseT = 0;
      this.monsterDoorSiegeT = 0;
      this.monsterEngagedHp = m.hp;
      this.monsterPath = [];
      if (directive.detourRoomId !== null && validRoom(directive.detourRoomId)) {
        this.monsterRoomId = directive.detourRoomId;
      } else {
        this.monsterRoomId = null;
        advanceBiasedPatrolWaypoint();
      }
    } else if (!directive.aiDetourActive && this.monsterWasDetourActive) {
      // Capped 8-12s AI Survivor detour just finished -> BUILD_UP pulls Monster back toward Player's zone!
      const curRoom = this.monsterRoomId !== null ? world.rooms[this.monsterRoomId] : null;
      const curOwner = curRoom ? getRoomOwner(curRoom) : undefined;
      if (curOwner && !curOwner.isPlayer) {
        this.monsterRoomId = null;
        this.monsterDoorSiegeT = 0;
        this.monsterPath = [];
      }
      advanceBiasedPatrolWaypoint();
      // Keep post-detour patrol leg short when Player is inside their room so pressure resumes promptly
      this.monsterPatrolLegT = directive.playerInOwnRoom
        ? 0.8 + this.rng() * 0.7
        : 2.2 + this.rng() * 1.2;
    }
    this.monsterWasDetourActive = directive.aiDetourActive;

    // Active PEAK_FADE / BREATHER: strictly honor capped 8-12s AI Survivor detour
    if (directive.aiDetourActive) {
      // Never linger on Player's room during relief detour
      if (this.monsterRoomId !== null) {
        const rm = world.rooms[this.monsterRoomId];
        const owner = rm ? getRoomOwner(rm) : undefined;
        if (!rm || !owner || owner.isPlayer) {
          this.monsterRoomId =
            directive.detourRoomId !== null && validRoom(directive.detourRoomId)
              ? directive.detourRoomId
              : null;
          this.monsterPressuredPlayerRoom = false;
          this.monsterDoorSiegeT = 0;
          this.monsterEngagedHp = m.hp;
          this.monsterPath = [];
        }
      } else if (directive.detourRoomId !== null && validRoom(directive.detourRoomId)) {
        this.monsterRoomId = directive.detourRoomId;
        this.monsterPressuredPlayerRoom = false;
        this.monsterDoorSiegeT = 0;
        this.monsterEngagedHp = m.hp;
        this.monsterPath = [];
      }
    }

    // Director-biased patrol leg across Player's half / nearby corridors & forest wings
    if (!directive.aiDetourActive && (this.monsterPatrolLegT > 0 || this.monsterRoamPauseT > 0)) {
      this.monsterPatrolLegT = Math.max(0, this.monsterPatrolLegT - dt);
      this.monsterRoamPauseT = Math.max(0, this.monsterRoamPauseT - dt);
      if (Math.hypot(this.monsterPatrolWp.x - m.x, this.monsterPatrolWp.y - m.y) <= 34) {
        advanceBiasedPatrolWaypoint();
      } else {
        follow(this.monsterPatrolWp.x, this.monsterPatrolWp.y);
      }
      emitAwareness(false);
      return;
    }

    if (slow) {
      // Check turret-repel (>24% max HP lost at this door) OR siege window timeout
      const curRoom = this.monsterRoomId !== null ? world.rooms[this.monsterRoomId] : null;
      const curOwner = curRoom ? getRoomOwner(curRoom) : undefined;
      const isAiRoom = Boolean(curOwner && !curOwner.isPlayer);
      const weakDoorAlmostBroken = Boolean(
        curRoom &&
          !curRoom.doorBroken &&
          ((isAiRoom && curRoom.doorHp < curRoom.doorMaxHp * 0.58) ||
            (curRoom.doorLv <= 1 && curRoom.doorHp < curRoom.doorMaxHp * 0.55)),
      );
      const maxSiegeWindow = directive.aiDetourActive
        ? Math.max(5.5, directive.aiDetourRemainingT + 0.5)
        : isAiRoom
          ? 8.0
          : 7.5 + aggMult * 1.4;
      const repelledByTurrets =
        this.monsterRoomId !== null &&
        this.monsterDoorSiegeT > 0 &&
        shouldRetargetDoor(this.monsterEngagedHp, m.hp, m.maxHp);

      if (
        this.monsterRoomId !== null &&
        (repelledByTurrets || this.monsterDoorSiegeT >= maxSiegeWindow)
      ) {
        if (
          weakDoorAlmostBroken &&
          (!directive.aiDetourActive || isAiRoom) &&
          this.monsterDoorSiegeT < maxSiegeWindow + 3.0
        ) {
          if (m.skills.roar.cd <= 0 && this.monsterDoorSiegeT >= 2.8) {
            dispatch(m.id, { type: 'useSkill', skill: 'roar' });
          }
          this.monsterEngagedHp = m.hp;
        } else {
          let otherRoomsExist = false;
          for (let ri = 0; ri < world.rooms.length; ri++) {
            if (world.rooms[ri].id !== this.monsterRoomId && validRoom(world.rooms[ri].id)) {
              otherRoomsExist = true;
              break;
            }
          }
          if (otherRoomsExist || this.monsterDoorSiegeT >= maxSiegeWindow) {
            breakOffCurrentRoom(true, repelledByTurrets);
            emitAwareness(false);
            return;
          }
          if (m.skills.roar.cd <= 0 && this.monsterDoorSiegeT >= 2.8) {
            dispatch(m.id, { type: 'useSkill', skill: 'roar' });
            this.monsterEngagedHp = m.hp;
          } else {
            breakOffCurrentRoom(false, repelledByTurrets);
            emitAwareness(false);
            return;
          }
        }
      }

      // Select next siege or patrol target when idle during BUILD_UP / SUSTAIN_PEAK
      if (!directive.aiDetourActive && (this.monsterRoomId === null || !validRoom(this.monsterRoomId))) {
        let playerRoom: Room | null = null;
        let bestAiRoom: Room | null = null;
        let bestAiScore = -99999;
        let aiRoomCount = 0;

        for (let i = 0; i < world.rooms.length; i++) {
          const r = world.rooms[i];
          if (!validRoom(r.id)) continue;
          const owner = getRoomOwner(r);
          if (owner?.isPlayer) {
            playerRoom = r;
          } else {
            aiRoomCount++;
          }
        }

        // Score best AI room (strongly favoring lagging/damaged bot rooms so Monster can break & grow!)
        for (let i = 0; i < world.rooms.length; i++) {
          const r = world.rooms[i];
          if (!validRoom(r.id)) continue;
          const owner = getRoomOwner(r);
          if (!owner || owner.isPlayer) continue;
          if (aiRoomCount > 1 && r.id === this.monsterAvoidRoomId) continue;

          let turrets = 0;
          for (let si = 0; si < r.slots.length; si++) {
            if (r.slots[si].building?.kind === 'turret') turrets++;
          }
          const doorDmgBonus =
            !r.doorBroken && r.doorMaxHp > 0 ? (1 - r.doorHp / r.doorMaxHp) * 55 : 0;
          const distToDoor = Math.hypot(r.door.outX - m.x, r.door.outY - m.y);
          const score =
            (r.doorBroken ? 140 : 0) +
            doorDmgBonus -
            r.doorLv * 28 -
            turrets * 22 -
            distToDoor * 0.08 +
            (this.rng() - 0.5) * 24;
          if (score > bestAiScore) {
            bestAiScore = score;
            bestAiRoom = r;
          }
        }

        // If Player is actively roaming outside in a Forest wing, bias Monster to stalk
        // Director-selected static patrol waypoints in/near that wing instead of blindly camping an empty door!
        const playerRoamingForest =
          !directive.playerInOwnRoom && directive.playerRegion.endsWith('FOREST');
        if (playerRoamingForest && this.rng() < 0.72) {
          this.monsterRoomId = null;
          this.monsterPressuredPlayerRoom = false;
          advanceBiasedPatrolWaypoint();
          this.monsterPatrolLegT = 4.0 + this.rng() * 2.0;
          emitAwareness(false);
          return;
        }

        let chosen: Room | null = null;
        const playerEligible =
          playerRoom !== null &&
          this.monsterPlayerTargetCooldownT <= 0 &&
          (aiRoomCount === 0 || playerRoom.id !== this.monsterAvoidRoomId);

        if (playerEligible && bestAiRoom) {
          // Director closed-loop 60%-70% Player engagement regulator!
          if (directive.playerPressureShare < 0.65) {
            chosen = playerRoom;
          } else {
            chosen = this.rng() < directive.playerRoomBias ? playerRoom : bestAiRoom;
          }
        } else if (playerEligible) {
          chosen = playerRoom;
        } else if (
          (this.monsterPlayerTargetCooldownT > 0 ||
            (playerRoom !== null && playerRoom.id === this.monsterAvoidRoomId)) &&
          (directive.playerPressureShare < 0.70 || this.rng() < 0.80)
        ) {
          // Player's fortified door is on anti-camp cooldown: prowl nearby corridors in Player's half
          // rather than chaining extra AI bot door sieges that would drag Player share below 60%!
          this.monsterRoomId = null;
          this.monsterPressuredPlayerRoom = false;
          advanceBiasedPatrolWaypoint();
          this.monsterPatrolLegT = directive.playerInOwnRoom
            ? 0.8 + this.rng() * 0.7
            : 2.4 + this.rng() * 1.2;
          emitAwareness(false);
          return;
        } else if (bestAiRoom) {
          chosen = bestAiRoom;
        } else if (playerRoom && this.monsterPlayerTargetCooldownT <= 0) {
          chosen = playerRoom;
        }

        this.monsterRoomId = chosen ? chosen.id : null;
        this.monsterPressuredPlayerRoom = Boolean(chosen && playerRoom && chosen.id === playerRoom.id);
        this.monsterEngagedHp = m.hp;
        this.monsterDoorSiegeT = 0;
        this.monsterPath = [];
      }
    }

    if (this.monsterRoomId !== null) {
      const r = world.rooms[this.monsterRoomId];
      if (!r || !validRoom(r.id)) {
        if (directive.aiDetourActive) {
          this.director.notifyDetourRoomFinished();
        }
        this.monsterRoomId = null;
        emitAwareness(false);
        return;
      }

      if (r.doorBroken) {
        // Walk into the breached room center to visually inspect (no omniscient GPS if occupant fled!)
        const checkX = r.x + r.w * 0.5;
        const checkY = r.y + r.h * 0.5;
        if (Math.hypot(checkX - m.x, checkY - m.y) > 24) {
          follow(checkX, checkY);
        } else {
          // Breached room is empty -> break off and patrol
          breakOffCurrentRoom(false, false);
        }
      } else {
        if (!isAlignedInFrontOfDoor(r, m.x, m.y, m.radius)) {
          this.monsterEngagedHp = m.hp;
          if (
            Math.hypot(r.door.outX - m.x, r.door.outY - m.y) <= 64 &&
            this.nav.hasLineOfSight(m.x, m.y, r.door.outX, r.door.outY, world.rooms)
          ) {
            this.monsterPath = [];
            steerDirect(r.door.outX, r.door.outY);
          } else {
            follow(r.door.outX, r.door.outY);
          }
        } else {
          // Latch engaged HP when Monster actually arrives in door-siege range
          if (this.monsterDoorSiegeT === 0) {
            this.monsterEngagedHp = m.hp;
          }
          // Actively sieging door -> face the door & accumulate siege window timer
          this.monsterSiegeActiveNow = true;
          this.monsterDoorSiegeT += dt;
          const doorAng = Math.atan2(r.door.y - m.y, r.door.x - m.x);
          this.monsterVisionAngle = turnAngleToward(this.monsterVisionAngle, doorAng, 6.0 * dt);
          if (
            m.atkPhase === 'idle' &&
            (Math.abs(r.door.outX - m.x) > 10 || Math.abs(r.door.outY - m.y) > 10)
          ) {
            steerDirect(r.door.outX, r.door.outY, true);
          } else {
            dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
          }
          const owner = getRoomOwner(r);
          const isAiDoor = Boolean(owner && !owner.isPlayer);
          // Use Roar to temporarily disable room turrets & Frenzy to punch through doors (including lagging AI doors!)
          if (m.skills.roar.cd <= 0 && this.monsterDoorSiegeT >= 2.8) {
            let hasTurret = false;
            for (let si = 0; si < r.slots.length; si++) {
              if (r.slots[si].building?.kind === 'turret') {
                hasTurret = true;
                break;
              }
            }
            if (hasTurret && (isAiDoor || aggMult >= 0.85)) {
              dispatch(m.id, { type: 'useSkill', skill: 'roar' });
            }
          }
          if (m.skills.frenzy.cd <= 0 && (isAiDoor || (aggMult >= 0.86 && !directive.aiDetourActive))) {
            dispatch(m.id, { type: 'useSkill', skill: 'frenzy' });
          }
        }
      }
    } else {
      // No active door target -> patrol Director-biased static corridor & forest waypoints
      if (Math.hypot(this.monsterPatrolWp.x - m.x, this.monsterPatrolWp.y - m.y) <= 34) {
        advanceBiasedPatrolWaypoint();
      } else {
        follow(this.monsterPatrolWp.x, this.monsterPatrolWp.y);
      }
    }

    emitAwareness(false);
  }
}

/**
 * Drop-in no-op controller useful for tests or full-human multiplayer sessions.
 */
export class NoopController implements IActorController {
  reset(): void {}
  update(_dt: number, _world: WorldView, _dispatch: CommandDispatcher): void {}
}
