import { Config, type AccountMonsterScaling } from './config';
import type { ContractModifiers } from './cursedContracts';
import type { BlackMarketGearId } from './metaProgression';
import type { GridNav } from './nav';
import { isPointInForest } from './worldGeometry';
import {
  FOREST_PICKUPS_MAX_ACTIVE,
  SHOTGUN_CRATE_BLAST_DMG,
  STANDARD_CRATE_HIT_DMG,
  rollIntInclusive,
  type ForestCrate,
  type ForestPickup,
} from './woodsSystem';
import type { HellZoneCallbacks, HellZoneSystem } from '../monster/hellZone';
import type {
  MonsterRaceEngine,
  MonsterRaceEngineCallbacks,
} from '../monster/monsterRaceEngine';
import type {
  MonsterSkillEngine,
  MonsterSkillEngineCallbacks,
} from '../monster/monsterSkillEngine';
import type {
  AudioPort,
  BloodBaitState,
  EventFeedTone,
  GamePhase,
  MatchStats,
  Monster,
  Projectile,
  Role,
  Room,
  Shockwave,
  SlashArc,
  Survivor,
  UnclaimedRoomProp,
  WoodlandZombie,
} from './types';

// ============================================================================
// Combat, Shooting, Dodging, Melee & Projectile Constants
// ============================================================================

export const MONSTER_FROST_ATK_SLOW_CAP = 0.25; // Never paralyze Monster melee rhythm
export const MONSTER_WINDUP_DUR = 0.17;
export const MONSTER_SURVIVOR_WINDUP_DUR = 0.4; // Readable windup vs Survivors for Timed Dodge
export const MONSTER_CLEAVE_DUR = 0.14;
export const MONSTER_RECOVER_DUR = 0.2;
export const SURVIVOR_DODGE_DUR = 0.24;
export const SURVIVOR_DODGE_IFRAMES = 0.28;
export const SURVIVOR_DODGE_CD = 1.8;
export const SURVIVOR_DODGE_SPEED = 390;
export const MONSTER_DODGE_DUR = 0.24;
export const MONSTER_DODGE_IFRAMES = 0.28;
export const MONSTER_DODGE_CD = 2.1;
export const MONSTER_DODGE_SPEED = 405;
export const PERFECT_DODGE_BUFF_DUR = 3.2;
export const PERFECT_DODGE_SLOWMO_DUR = 0.26;
export const PERFECT_DODGE_SLOWMO_SCALE = 0.32;
export const PERFECT_DODGE_DMG_MULT = 1.65;
export const PERFECT_DODGE_SPEED_MULT = 1.35;
export const BOT_AIM_JITTER_THREAT = 0.28;
export const BOT_AIM_JITTER_CRATE = 0.14;

export const RIFLE_FIRE_CD = 0.36;
export const RIFLE_DMG_RATIO = 0.52;
export const RIFLE_AUTO_RANGE = 225;
export const RIFLE_MANUAL_RANGE = 270;
export const SHOTGUN_GEAR_CLOSE_RANGE = 135;
export const SHOTGUN_GEAR_CLOSE_MULT = 1.25;
export const SHOTGUN_GEAR_KNOCKBACK = 15;
export const DODGE_INPUT_BUFFER_SEC = 0.12;

export interface MonsterDamageOpts {
  knockbackX?: number;
  knockbackY?: number;
  particleCol?: string;
  fromFirearm?: boolean;
  fromTurretOrGun?: boolean;
}

export interface CombatSystemContext {
  readonly audio: AudioPort;
  readonly nav: GridNav;
  readonly phase: GamePhase;
  readonly playerRole: Role;
  readonly rooms: Room[];
  readonly survivors: Survivor[];
  readonly monster: Monster | null;
  readonly zombies: WoodlandZombie[];
  readonly forestCrates: ForestCrate[];
  readonly forestPickups: ForestPickup[];
  readonly unclaimedProps: UnclaimedRoomProp[];
  readonly projectiles: Projectile[];
  readonly shockwaves: Shockwave[];
  readonly slashArcs: SlashArc[];
  readonly bloodBait: BloodBaitState;
  readonly activeEquippedWeapon: BlackMarketGearId | null;
  readonly monsterScaling: AccountMonsterScaling;
  readonly stats: MatchStats & {
    cratesLooted: number;
    bloodBaitsUsed: number;
    doorsBreached: number;
    survivalSec: number;
    bountyActive: boolean;
  };
  readonly doorFeedCd: number[];
  readonly crateTargetedProjectiles: WeakSet<Projectile>;
  readonly pvpTargetedProjectiles: WeakSet<Projectile>;
  readonly doorGrateProjectiles: WeakSet<Projectile>;
  readonly decoyShadowProjectiles: WeakSet<Projectile>;
  readonly alliedDemonProjectiles: WeakMap<Projectile, number>;
  readonly monsterDmgOpts: {
    knockbackX: number;
    knockbackY: number;
    particleCol: string;
    fromFirearm: boolean;
    fromTurretOrGun: boolean;
  };
  readonly hellZone: HellZoneSystem;
  readonly hellZoneHooks: HellZoneCallbacks;
  readonly monsterSkillEngine: MonsterSkillEngine;
  readonly monsterSkillHooks: MonsterSkillEngineCallbacks;
  readonly monsterRaceEngine: MonsterRaceEngine;
  readonly monsterRaceHooks: MonsterRaceEngineCallbacks;
  shake: number;
  shakeDirX: number;
  shakeDirY: number;
  doorThreatFlash: number;
  hitstopTimer: number;
  slowMoTimer: number;
  perfectDodgeFlash: number;
  forceHudSync: boolean;
  defenderShakeT: number;
  monsterKnockbackAccum: number;
  readonly onEventFeed: ((text: string, tone: EventFeedTone) => void) | null;
  nextWoodsEntityId(): number;
  getPlayerSurvivor(): Survivor | null;
  getPlayerContractModifiers(): ContractModifiers;
  inOwnRoom(s: Survivor): boolean;
  isSafelyInLockedRoom(s: Survivor): boolean;
  isSurvivorProtectedFromPoint(target: Survivor, ox: number, oy: number): boolean;
  isSegmentBlockedByWallOrClosedDoor(x1: number, y1: number, x2: number, y2: number): boolean;
  isTurretProjectileTargetAllowed(srcRm: Room, tx: number, ty: number): boolean;
  canRoomDefenseTarget(r: Room, tx: number, ty: number, baseCfgRng: number): boolean;
  isAlignedInFrontOfDoor(
    rm: Room,
    x: number,
    y: number,
    radius: number,
    yTol?: number,
    xReachExtra?: number,
  ): boolean;
  distanceToDoorBox(rm: Room, x: number, y: number): number;
  findNearestZombie(x: number, y: number, maxRange: number): WoodlandZombie | null;
  findNearestPvpSurvivor(
    shooter: Survivor,
    ox: number,
    oy: number,
    maxRange: number,
  ): Survivor | null;
  findNearestForestCrate(x: number, y: number, maxRange: number): ForestCrate | null;
  findNearestUnclaimedProp(x: number, y: number, maxRange: number): UnclaimedRoomProp | null;
  applyDamageToForestCrate(crate: ForestCrate, amount: number, shooterId?: string): boolean;
  applyDamageToUnclaimedProp(
    prop: UnclaimedRoomProp,
    amount: number,
    shooterId?: string,
  ): boolean;
  applyDamageToZombie(
    z: WoodlandZombie,
    amount: number,
    shooterId?: string,
    kbX?: number,
    kbY?: number,
    damageSource?: 'turret' | 'gun' | 'other',
  ): number;
  emitNoiseRipple(x: number, y: number, loudness: number, col: string, sourceId?: string): void;
  spawnParticles(x: number, y: number, col: string, n: number, spd: number): void;
  spawnFloat(x: number, y: number, txt: string, col: string): void;
  eliminateSurvivor(s: Survivor, deathMessage: string): void;
  getMonsterThreatProximity(): number;
  hasMonsterSkill(skillId: string): boolean;
  addMonsterXp(v: number): void;
}

export function segmentIntersectsCircle(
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

export function getSurvivorAimAngle(s: Survivor): number {
  if (Math.hypot(s.vx, s.vy) > 0.15) {
    return Math.atan2(s.vy, s.vx);
  }
  if (Number.isFinite(s.aimAngle)) {
    return s.aimAngle;
  }
  return s.facing >= 0 ? 0 : Math.PI;
}

export function firePlayerManualShot(ctx: CombatSystemContext, s: Survivor): boolean {
  if (s.gunLv > 0) {
    return tryFireShotgun(ctx, s, true);
  }
  if (
    !ctx.inOwnRoom(s) &&
    (isPointInForest(s.x, s.y) || ctx.findNearestUnclaimedProp(s.x, s.y, 210) !== null)
  ) {
    return tryFireStandardCrateShot(ctx, s, true);
  }
  return false;
}

export function tryFireStandardCrateShot(
  ctx: CombatSystemContext,
  s: Survivor,
  manual: boolean,
): boolean {
  if (!s.alive || s.shootCd > 0 || s.stunT > 0 || s.isSleeping || ctx.inOwnRoom(s)) {
    return false;
  }
  const fallbackAng = getSurvivorAimAngle(s);
  let ox = s.x + s.facing * 10;
  let oy = s.y - 12;
  const hasRifle = s.isPlayer && ctx.activeEquippedWeapon === 'rifle';
  const range = manual ? 210 : hasRifle ? 165 : 92;
  const inForest = isPointInForest(s.x, s.y);
  const nearCrate = inForest ? ctx.findNearestForestCrate(ox, oy, range) : null;
  const nearUnclaimed = !nearCrate ? ctx.findNearestUnclaimedProp(ox, oy, range) : null;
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
  if (propTarget) ctx.crateTargetedProjectiles.add(proj);
  ctx.projectiles.push(proj);
  if (s.isPlayer) {
    ctx.audio.play('turret', 0.55);
  }
  ctx.spawnParticles(ox + Math.cos(ang) * 8, oy + Math.sin(ang) * 8, '#e2e8f0', 3, 75);
  return true;
}

export function fireRifleRound(
  ctx: CombatSystemContext,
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

  const dmgMult = s.isPlayer ? ctx.getPlayerContractModifiers().damageMult : 1;
  const perfectEmpower = !forCrate && (s.perfectBuffT ?? 0) > 0;
  const counterMult = perfectEmpower ? PERFECT_DODGE_DMG_MULT : 1;
  if (perfectEmpower) {
    s.perfectBuffT = 0;
    ctx.spawnFloat(s.x, s.y - 34, 'COUNTER CRIT!', '#38bdf8');
    ctx.spawnParticles(ox, oy, '#38bdf8', 8, 120);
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
  if (forCrate) ctx.crateTargetedProjectiles.add(proj);
  if (forPvp) ctx.pvpTargetedProjectiles.add(proj);
  if (fromDoorGrate) ctx.doorGrateProjectiles.add(proj);
  ctx.projectiles.push(proj);

  if (s.isPlayer) {
    ctx.audio.play('turret', manual ? 0.72 : 0.55);
    if (manual) ctx.shake = Math.max(ctx.shake, 1.4);
  }
  // Emit local Sound Ripple for gunfire in both Mansion corridors & Forest wings (local hearing range only)
  ctx.emitNoiseRipple(ox, oy, 235, '#fb7185', s.id);
  ctx.spawnParticles(ox + Math.cos(ang) * 10, oy + Math.sin(ang) * 10, '#fda4af', 3, 95);
}

export function tryFireShotgun(ctx: CombatSystemContext, s: Survivor, manual: boolean): boolean {
  if (!s.alive || s.gunLv <= 0 || s.shootCd > 0 || s.stunT > 0) {
    return false;
  }

  const isRifle = s.isPlayer && ctx.activeEquippedWeapon === 'rifle';
  const insideRoom = ctx.inOwnRoom(s);
  const r = s.roomId !== null ? ctx.rooms[s.roomId] : null;
  const m = ctx.monster;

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
      for (let zi = 0; zi < ctx.zombies.length; zi++) {
        const z = ctx.zombies[zi];
        if (!z.alive || z.hp <= 0) continue;
        const dSq = (z.x - ox) * (z.x - ox) + (z.y - oy) * (z.y - oy);
        if (dSq > bestZDSq) continue;
        if (ctx.isSegmentBlockedByWallOrClosedDoor(ox, oy, z.x, z.y)) continue;
        bestZDSq = dSq;
        nearZombie = z;
      }
    } else {
      nearZombie = ctx.findNearestZombie(ox, oy, combatRange);
    }

    const allowPvpTarget = s.isPlayer && manual && ctx.phase !== 'PREP';
    const nearRival = allowPvpTarget
      ? ctx.findNearestPvpSurvivor(s, ox, oy, combatRange)
      : null;
    const monsterDist =
      ctx.phase !== 'PREP' && m && m.hp > 0 ? Math.hypot(m.x - ox, m.y - oy) : Infinity;
    const monsterBlocked =
      manual &&
      s.isPlayer &&
      m &&
      m.hp > 0 &&
      ctx.isSegmentBlockedByWallOrClosedDoor(ox, oy, m.x, m.y - 12);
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
        fireRifleRound(ctx, s, ox, oy, nearZombie.x, nearZombie.y - 10, manual, nearZombie.id);
      } else {
        fireShotgunPellets(ctx, s, ox, oy, nearZombie.x, nearZombie.y - 10, manual, nearZombie.id);
      }
      return true;
    }

    if (nearRival && (!monsterInRange || rivalDist <= monsterDist)) {
      if (isRifle) {
        fireRifleRound(
          ctx,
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
        fireShotgunPellets(
          ctx,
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
        ? ctx.findNearestForestCrate(ox, oy, combatRange)
        : ctx.findNearestUnclaimedProp(ox, oy, combatRange);
      if (nearProp) {
        if (isRifle) {
          fireRifleRound(ctx, s, ox, oy, nearProp.x, nearProp.y, manual, undefined, true);
        } else {
          fireShotgunPellets(
            ctx,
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
      s.isPlayer && ctx.phase !== 'PREP' ? ctx.findNearestPvpSurvivor(s, ox, oy, 220) : null;
    if (intruder) {
      if (isRifle) {
        fireRifleRound(ctx, s, ox, oy, intruder.x, intruder.y - 10, manual, undefined, false, true);
      } else {
        fireShotgunPellets(
          ctx,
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
    if (r && ctx.phase !== 'PREP') {
      const doorOx = r.door.x;
      const doorOy = r.door.y - 6;
      const doorRange = manual
        ? Config.SHOTGUN_DOOR_MANUAL_RANGE
        : Config.SHOTGUN_DOOR_AUTO_RANGE;
      const doorZombie = ctx.findNearestZombie(doorOx, doorOy, doorRange);
      if (doorZombie) {
        if (isRifle) {
          fireRifleRound(
            ctx,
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
          fireShotgunPellets(
            ctx,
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
        fireRifleRound(ctx, s, doorOx, doorOy, tx, ty, true, undefined, false, false, true);
      } else {
        fireShotgunPellets(ctx, s, doorOx, doorOy, tx, ty, true, undefined, false, false, true);
      }
      return true;
    }
    const fallbackAng = getSurvivorAimAngle(s);
    const freeRange = isRifle ? RIFLE_MANUAL_RANGE : 225;
    const freeOx = s.x + Math.cos(fallbackAng) * 12;
    const freeOy = s.y - 12 + Math.sin(fallbackAng) * 6;
    const tx = freeOx + Math.cos(fallbackAng) * freeRange;
    const ty = freeOy + Math.sin(fallbackAng) * freeRange;
    if (isRifle) {
      fireRifleRound(ctx, s, freeOx, freeOy, tx, ty, true);
    } else {
      fireShotgunPellets(ctx, s, freeOx, freeOy, tx, ty, true);
    }
    return true;
  };

  if (!m || m.hp <= 0 || ctx.phase === 'PREP') {
    return fireManualFallback();
  }

  let maxRange = isRifle ? RIFLE_MANUAL_RANGE : 240;
  let fromDoorGrate = false;
  if (insideRoom) {
    if (ctx.phase !== 'NIGHT' || !r) return fireManualFallback();
    ox = r.door.x;
    oy = r.door.y - 6;
    maxRange = manual ? Config.SHOTGUN_DOOR_MANUAL_RANGE : Config.SHOTGUN_DOOR_AUTO_RANGE;
    if (!s.isPlayer && !ctx.canRoomDefenseTarget(r, m.x, m.y, Config.TURRETS[0].rng)) {
      return false;
    }
    fromDoorGrate = true;
  } else if (s.isSleeping) {
    return false;
  }

  const dist = Math.hypot(m.x - ox, m.y - oy);
  const blockedOutside =
    !insideRoom && manual && s.isPlayer && ctx.isSegmentBlockedByWallOrClosedDoor(ox, oy, m.x, m.y - 12);
  if (dist > maxRange || blockedOutside) {
    return fireManualFallback();
  }

  if (isRifle) {
    fireRifleRound(ctx, s, ox, oy, m.x, m.y - 14, manual, undefined, false, false, fromDoorGrate);
  } else {
    fireShotgunPellets(
      ctx,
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

export function fireShotgunPellets(
  ctx: CombatSystemContext,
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

  const dmgMult = s.isPlayer ? ctx.getPlayerContractModifiers().damageMult : 1;
  const perfectEmpower = !forCrate && (s.perfectBuffT ?? 0) > 0;
  const counterMult = perfectEmpower ? PERFECT_DODGE_DMG_MULT : 1;
  if (perfectEmpower) {
    s.perfectBuffT = 0;
    ctx.spawnFloat(s.x, s.y - 34, 'COUNTER SHOT!', '#38bdf8');
    ctx.spawnParticles(ox, oy, '#38bdf8', 10, 140);
    ctx.shake = Math.max(ctx.shake, 4.8);
  }
  const hasEquippedShotgun = s.isPlayer && ctx.activeEquippedWeapon === 'shotgun';
  const closeBonus =
    hasEquippedShotgun && dist <= SHOTGUN_GEAR_CLOSE_RANGE ? SHOTGUN_GEAR_CLOSE_MULT : 1;
  const totalDmg =
    (Config.GUNS[s.gunLv]?.dmg ?? Config.GUNS[1].dmg) * dmgMult * closeBonus * counterMult;
  const pellets = Config.SHOTGUN_PELLETS;
  const pelletDmg = totalDmg / pellets;
  const totalKb =
    (hasEquippedShotgun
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
    if (forCrate) ctx.crateTargetedProjectiles.add(proj);
    if (forPvp) ctx.pvpTargetedProjectiles.add(proj);
    if (fromDoorGrate) ctx.doorGrateProjectiles.add(proj);
    ctx.projectiles.push(proj);
  }

  if (s.isPlayer) {
    ctx.audio.play('shotgun');
    if (manual) ctx.shake = Math.max(ctx.shake, 3.2);
  }
  // Emit local Sound Ripple for shotgun blasts in both Mansion corridors & Forest wings
  ctx.emitNoiseRipple(ox, oy, 285, perfectEmpower ? '#38bdf8' : '#fbbf24', s.id);
  ctx.spawnParticles(
    ox + Math.cos(baseAng) * 10,
    oy + Math.sin(baseAng) * 10,
    perfectEmpower ? '#38bdf8' : '#fde047',
    6,
    110,
  );
}

export function applyDamageToSurvivor(
  ctx: CombatSystemContext,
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
    for (let i = 0; i < ctx.survivors.length; i++) {
      if (ctx.survivors[i].id === shooterId) {
        shooter = ctx.survivors[i];
        break;
      }
    }
  }

  if (shooter && shooter.isPlayer) {
    ctx.stats.dmg += dealt;
  }

  if (kbX !== 0 || kbY !== 0) {
    ctx.nav.moveWithCollision(target, kbX * 0.75, kbY * 0.75, ctx.rooms, false);
  }

  ctx.spawnParticles(target.x, target.y - 8, particleCol, 5, 85);
  ctx.spawnFloat(target.x, target.y - 24, `-${Math.round(dealt)}`, '#fb7185');
  if (target.isPlayer || shooter?.isPlayer) {
    ctx.audio.play('bang', 0.45);
    if (target.isPlayer) ctx.shake = Math.max(ctx.shake, 4.0);
  }

  if (target.hp <= 0) {
    const killerName = shooter ? shooter.name : 'a rival survivor';
    if (shooter && shooter.isPlayer) {
      ctx.stats.kills += 1;
      ctx.onEventFeed?.(`ELIMINATED ${target.name} in PvP! Loot their Emeralds!`, 'info');
    } else if (target.isPlayer) {
      ctx.onEventFeed?.(`Eliminated by ${killerName}!`, 'danger');
    }
    ctx.spawnFloat(target.x, target.y - 34, `${target.name} ELIMINATED!`, '#f43f5e');
    ctx.eliminateSurvivor(target, `You were eliminated by ${killerName}.`);
  }
  return dealt;
}

/**
 * Centralized damage intake for the Monster.
 * Guarantees ALL damage from player Turrets, Traps, and Shotgun accurately increments stats.dmg.
 */
export function applyDamageToMonster(
  ctx: CombatSystemContext,
  amount: number,
  fromPlayer: boolean,
  opts?: MonsterDamageOpts,
): number {
  const m = ctx.monster;
  if (!m || m.hp <= 0 || amount <= 0) return 0;

  const turretGunAdjusted = opts?.fromTurretOrGun
    ? amount * ctx.monsterScaling.turretDamageTakenMult
    : amount;
  const firearmAdjusted = opts?.fromFirearm
    ? turretGunAdjusted * ctx.monsterSkillEngine.getFirearmDamageMultiplier()
    : turretGunAdjusted;
  // Account-scaled siege armor (0% at Lv.1-4 so early turrets hit at full power; up to 12% at Lv.30)
  const siegeArmorMult =
    (m.siegeArmorT ?? 0) > 0 && (opts?.fromTurretOrGun || opts?.fromFirearm)
      ? 1 - ctx.monsterScaling.siegeArmorDr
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
  ctx.hellZone.markMonsterCombat();
  ctx.monsterRaceEngine.onMonsterDamaged(m, ctx.monsterRaceHooks);

  // Check major Monster HP damage thresholds (75%, 50%, 25%) -> drop one-time Cash/Emerald spoils!
  checkMonsterHpThresholdSpoils(ctx, m);

  if (fromPlayer && ctx.playerRole === 'survivor') {
    ctx.stats.dmg += dealt;
    if (opts?.fromFirearm) {
      for (let ri = 0; ri < ctx.rooms.length; ri++) {
        const rm = ctx.rooms[ri];
        if (!rm.ownerId || rm.doorBroken || rm.isRuined) continue;
        let isBotRoom = false;
        for (let si = 0; si < ctx.survivors.length; si++) {
          const sv = ctx.survivors[si];
          if (sv.id === rm.ownerId && sv.alive && !sv.isPlayer) {
            isBotRoom = true;
            break;
          }
        }
        if (!isBotRoom) continue;
        const sosHot = (rm.sosActiveT ?? 0) > 0 || (rm.sosLastAttackedT ?? 0) > 0;
        if (sosHot && ctx.distanceToDoorBox(rm, m.x, m.y) <= 175) {
          rm.sosPlayerShotMonsterT = 5.5;
        }
      }
    }
  }

  if (
    opts &&
    !ctx.monsterSkillEngine.isKnockbackImmune() &&
    !ctx.monsterRaceEngine.isKnockbackImmune() &&
    ((opts.knockbackX ?? 0) !== 0 || (opts.knockbackY ?? 0) !== 0)
  ) {
    const rawKx = Number.isFinite(opts.knockbackX) ? (opts.knockbackX ?? 0) : 0;
    const rawKy = Number.isFinite(opts.knockbackY) ? (opts.knockbackY ?? 0) : 0;
    const rawMag = Math.hypot(rawKx, rawKy);
    if (rawMag > 0.001) {
      const cappedMag = Math.min(15, rawMag, Math.max(0, 16 - ctx.monsterKnockbackAccum));
      if (cappedMag > 0.05) {
        ctx.monsterKnockbackAccum += cappedMag;
        ctx.nav.moveWithCollision(
          m,
          (rawKx / rawMag) * cappedMag,
          (rawKy / rawMag) * cappedMag,
          ctx.rooms,
          true,
        );
      }
    }
  }

  if (opts?.particleCol) {
    ctx.spawnParticles(m.x, m.y - 12, opts.particleCol, 3, 75);
  }
  return dealt;
}

/**
 * Drops collectible Cash & Emerald spoils near the fight whenever the Monster crosses
 * major HP thresholds (75%, 50%, 25%). Tracked via one-time bitmask so healing never farms infinite drops.
 */
export function checkMonsterHpThresholdSpoils(ctx: CombatSystemContext, m: Monster): void {
  if (m.maxHp <= 0) return;
  const pct = m.hp / m.maxHp;
  let mask = m.hpSpoilsCrossedMask ?? 0;

  const dropSpoils = (
    cashCount: number,
    cashMin: number,
    cashMax: number,
    dropEmerald: boolean,
    label: string,
  ) => {
    const baseAng = Math.random() * Math.PI * 2;
    const totalDrops = cashCount + (dropEmerald ? 1 : 0);
    let idx = 0;
    for (let i = 0; i < cashCount; i++) {
      if (ctx.forestPickups.length >= FOREST_PICKUPS_MAX_ACTIVE) break;
      const ang = baseAng + (idx / totalDrops) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = 92 + Math.random() * 44;
      const amt = rollIntInclusive(cashMin, cashMax, Math.random);
      ctx.forestPickups.push({
        id: ctx.nextWoodsEntityId(),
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
    if (dropEmerald && ctx.forestPickups.length < FOREST_PICKUPS_MAX_ACTIVE) {
      const ang = baseAng + (idx / totalDrops) * Math.PI * 2;
      const spd = 108 + Math.random() * 38;
      ctx.forestPickups.push({
        id: ctx.nextWoodsEntityId(),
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
    ctx.audio.play('spoilDrop', 0.85);
    ctx.spawnParticles(m.x, m.y - 8, dropEmerald ? '#34d399' : '#fde047', 10, 105);
    ctx.spawnFloat(m.x, m.y - 34, label, dropEmerald ? '#34d399' : '#fde047');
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

export function triggerSurvivorDodge(ctx: CombatSystemContext, s: Survivor): boolean {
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
    const m = ctx.monster;
    if (m && m.hp > 0) {
      const md = Math.hypot(m.x - s.x, m.y - s.y);
      if (md < bestDist) {
        bestDist = md;
        threatX = m.x;
        threatY = m.y;
      }
    }
    for (let zi = 0; zi < ctx.zombies.length; zi++) {
      const z = ctx.zombies[zi];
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
    ctx.audio.play('dodgeWhoosh', 0.9);
    if (!ctx.isSafelyInLockedRoom(s)) {
      ctx.emitNoiseRipple(s.x, s.y, 195, '#38bdf8', s.id);
    }
  }
  ctx.spawnParticles(s.x, s.y - 4, '#38bdf8', 7, 110);

  // Check imminent telegraph evasion -> immediate Perfect Dodge reward!
  let perfectThreatX: number | null = null;
  let perfectThreatY: number | null = null;
  const m = ctx.monster;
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
    for (let zi = 0; zi < ctx.zombies.length; zi++) {
      const z = ctx.zombies[zi];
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
    triggerPerfectDodge(ctx, 'survivor', perfectThreatX, perfectThreatY);
  }
  return true;
}

export function triggerMonsterDodge(ctx: CombatSystemContext, m: Monster): void {
  if (m.hp <= 0 || ctx.phase === 'PREP' || m.stunT > 0 || (m.dodgeCd ?? 0) > 0 || (m.dodgeT ?? 0) > 0) {
    return;
  }

  let dx = m.vx;
  let dy = m.vy;
  let mag = Math.hypot(dx, dy);
  if (mag < 0.15) {
    // Sidestep perpendicular to facing or away from nearest Hell Demon
    const nearestThreat = ctx.hellZone.hasActiveTelegraphThreatening(m.x, m.y);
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
    ctx.audio.play('dodgeWhoosh', 1.0);
  }
  ctx.spawnParticles(m.x, m.y - 10, '#f43f5e', 9, 130);

  // Check imminent telegraph evasion (Hell Demon blade, turret lock-on, or incoming projectile)
  let perfectThreatX: number | null = null;
  let perfectThreatY: number | null = null;
  if (ctx.hellZone.tryClaimImminentTelegraphDodge(m.x, m.y)) {
    perfectThreatX = m.x + m.facing * 28;
    perfectThreatY = m.y;
  } else {
    for (let ri = 0; ri < ctx.rooms.length && perfectThreatX === null; ri++) {
      const rm = ctx.rooms[ri];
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
      for (let pi = 0; pi < ctx.projectiles.length; pi++) {
        const p = ctx.projectiles[pi];
        if (
          !ctx.crateTargetedProjectiles.has(p) &&
          !ctx.pvpTargetedProjectiles.has(p) &&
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
    triggerPerfectDodge(ctx, 'monster', perfectThreatX, perfectThreatY);
  }
}

export function triggerPerfectDodge(
  ctx: CombatSystemContext,
  role: 'survivor' | 'monster',
  threatX: number,
  threatY: number,
): void {
  const isPlayerActor =
    (role === 'survivor' && ctx.playerRole === 'survivor') ||
    (role === 'monster' && ctx.playerRole === 'monster');

  if (role === 'survivor') {
    const s = ctx.getPlayerSurvivor();
    if (!s || !s.alive || (s.perfectFlashT ?? 0) > 0.35) return;
    s.perfectBuffT = PERFECT_DODGE_BUFF_DUR;
    s.perfectFlashT = 0.65;
    s.dodgeCd = Math.min(s.dodgeCd ?? SURVIVOR_DODGE_CD, SURVIVOR_DODGE_CD * 0.5);
    s.shootCd = 0; // Instant counter-shot ready!
    ctx.shockwaves.push({
      x: s.x,
      y: s.y - 6,
      r: 10,
      maxR: 78,
      col: '#38bdf8',
      a: 0.95,
    });
    ctx.slashArcs.push({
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
    ctx.spawnParticles(s.x, s.y - 8, '#38bdf8', 14, 165);
    ctx.spawnParticles(s.x, s.y - 8, '#fde047', 8, 130);
    ctx.spawnFloat(s.x, s.y - 36, 'PERFECT DODGE!', '#38bdf8');
  } else {
    const m = ctx.monster;
    if (!m || m.hp <= 0 || (m.perfectFlashT ?? 0) > 0.35) return;
    m.perfectBuffT = PERFECT_DODGE_BUFF_DUR;
    m.perfectFlashT = 0.65;
    m.dodgeCd = Math.min(m.dodgeCd ?? MONSTER_DODGE_CD, MONSTER_DODGE_CD * 0.5);
    m.atkCd = 0; // Instant counter-claw ready!
    ctx.shockwaves.push({
      x: m.x,
      y: m.y - 10,
      r: 12,
      maxR: 92,
      col: '#fbbf24',
      a: 0.95,
    });
    ctx.slashArcs.push({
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
    ctx.spawnParticles(m.x, m.y - 10, '#fbbf24', 14, 175);
    ctx.spawnParticles(m.x, m.y - 10, '#38bdf8', 8, 145);
    ctx.spawnFloat(m.x, m.y - 42, 'PERFECT DODGE!', '#fde047');
  }

  if (isPlayerActor) {
    ctx.slowMoTimer = PERFECT_DODGE_SLOWMO_DUR;
    ctx.perfectDodgeFlash = 1.0;
    ctx.shake = Math.max(ctx.shake, 4.5);
    ctx.audio.play('perfectDodge', 1.0);
  }
}

/**
 * Phase 1 of Heavy Juggernaut Melee: initiates a coiled claw windup with locked heading,
 * anticipation glint, and audio snarl before resolving the thunderous cleave impact.
 */
export function monsterTryAttack(ctx: CombatSystemContext, manual: boolean): void {
  const m = ctx.monster;
  if (!m || m.hp <= 0 || ctx.phase === 'PREP' || m.atkCd > 0) return;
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
  for (let si = 0; si < ctx.survivors.length; si++) {
    const s = ctx.survivors[si];
    if (!s.alive) continue;
    const inSafeRoom = ctx.inOwnRoom(s) && s.roomId !== null && !ctx.rooms[s.roomId].doorBroken;
    if (inSafeRoom || (ctx.phase === 'DAY' && ctx.inOwnRoom(s))) continue;
    if (ctx.isSurvivorProtectedFromPoint(s, m.x, m.y)) continue;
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
    const prox = m.isPlayer ? 0.9 : Math.max(0.35, ctx.getMonsterThreatProximity());
    ctx.audio.play('clawWindup', prox);
    return;
  }

  // 1b. Check Hell Zone Demons in melee range (active in DAY and NIGHT)
  const baseCd = Config.MONSTERS[Math.min(m.lv, Config.MONSTERS.length - 1)].atkCd;
  const atkSlow = m.slowT > 0 ? Math.min(MONSTER_FROST_ATK_SLOW_CAP, m.slowPct) : 0;
  const slowMult = 1 / Math.max(0.75, 1 - atkSlow);
  const cd =
    (frenzy ? baseCd * 0.58 : baseCd) *
    slowMult *
    ctx.monsterSkillEngine.getAttackCooldownMultiplier() *
    ctx.monsterRaceEngine.getAttackCooldownMultiplier();
  const perfectBonus = (m.perfectBuffT ?? 0) > 0;
  const dmg = Math.round(
    m.dmg * (frenzy ? 1.25 : 1) * (perfectBonus ? PERFECT_DODGE_DMG_MULT : 1),
  );
  if (
    ctx.hellZone.tryMonsterAttackDemon(
      m,
      dmg,
      cd,
      ctx.hasMonsterSkill('infernal_feast'),
      ctx.hellZoneHooks,
    )
  ) {
    if (perfectBonus) {
      m.perfectBuffT = 0;
      ctx.spawnFloat(m.x, m.y - 40, 'COUNTER CRIT!', '#38bdf8');
    }
    m.outOfCombatT = 0;
    return;
  }

  // 2. Check ALL intact room doors during NIGHT using exact 2-tile Door AABB distance
  //    (Never skip unowned closed doors — nav.ts treats every intact door as physically solid!)
  if (ctx.phase === 'NIGHT') {
    const baitDoorFilter =
      !m.isPlayer &&
      !m.hunterChaseActive &&
      ctx.bloodBait.roomId !== null &&
      ctx.bloodBait.timer > 0
        ? ctx.bloodBait.roomId
        : null;
    let bestDoorRm: Room | null = null;
    let bestDoorDist = Number.POSITIVE_INFINITY;
    for (let ri = 0; ri < ctx.rooms.length; ri++) {
      const rm = ctx.rooms[ri];
      if (rm.doorBroken) continue;
      if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
        continue;
      }
      if (baitDoorFilter !== null && rm.id !== baitDoorFilter) continue;
      if (!ctx.isAlignedInFrontOfDoor(rm, m.x, m.y, m.radius)) continue;
      const dFront = Math.hypot(rm.door.outX - m.x, rm.door.outY - m.y);
      if (dFront < bestDoorDist) {
        bestDoorDist = dFront;
        bestDoorRm = rm;
      }
    }
    if (bestDoorRm) {
      const pSurv = ctx.getPlayerSurvivor();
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
        ctx.forceHudSync = true;
      } else if (bestDoorRm.ownerId !== null) {
        bestDoorRm.sosLastAttackedT = 5.0;
        if (bestDoorRm.doorHp / Math.max(1, bestDoorRm.doorMaxHp) <= 0.42) {
          bestDoorRm.sosActiveT = Math.max(bestDoorRm.sosActiveT ?? 0, 4.5);
        }
      }
      const prox = m.isPlayer ? 0.85 : Math.max(0.24, ctx.getMonsterThreatProximity());
      ctx.audio.play('clawWindup', prox);
      return;
    }
  } else if (manual && m.isPlayer) {
    ctx.spawnFloat(m.x, m.y - 30, 'DOORS LOCKED AT DAWN!', '#fde047');
  }
}

/**
 * Phase 2 of Heavy Juggernaut Melee: resolves the committed claw cleave impact after windup,
 * applying forward lunge momentum, scaled hit-stop (55-75ms), progressive door stress, and recoil.
 */
export function resolveMonsterCleave(ctx: CombatSystemContext): void {
  const m = ctx.monster;
  if (!m || m.hp <= 0) return;

  const frenzy = m.skills.frenzy.act > 0;
  const baseCd = Config.MONSTERS[Math.min(m.lv, Config.MONSTERS.length - 1)].atkCd;
  const atkSlow = m.slowT > 0 ? Math.min(MONSTER_FROST_ATK_SLOW_CAP, m.slowPct) : 0;
  const slowMult = 1 / Math.max(0.75, 1 - atkSlow);
  const cd =
    (frenzy ? baseCd * 0.58 : baseCd) *
    slowMult *
    ctx.monsterSkillEngine.getAttackCooldownMultiplier() *
    ctx.monsterRaceEngine.getAttackCooldownMultiplier();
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
    for (let si = 0; si < ctx.survivors.length; si++) {
      const s = ctx.survivors[si];
      if (s.id === m.atkTargetId && s.alive) {
        const inSafeRoom = ctx.inOwnRoom(s) && s.roomId !== null && !ctx.rooms[s.roomId].doorBroken;
        if (
          !inSafeRoom &&
          !(ctx.phase === 'DAY' && ctx.inOwnRoom(s)) &&
          !ctx.isSurvivorProtectedFromPoint(s, m.x, m.y) &&
          Math.hypot(s.x - m.x, s.y - m.y) <= 68
        ) {
          hitSurvivor = s;
        }
        break;
      }
    }
  }
  if (!hitSurvivor) {
    for (let si = 0; si < ctx.survivors.length; si++) {
      const s = ctx.survivors[si];
      if (!s.alive) continue;
      const inSafeRoom = ctx.inOwnRoom(s) && s.roomId !== null && !ctx.rooms[s.roomId].doorBroken;
      if (
        inSafeRoom ||
        (ctx.phase === 'DAY' && ctx.inOwnRoom(s)) ||
        ctx.isSurvivorProtectedFromPoint(s, m.x, m.y)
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
      ctx.slashArcs.push({
        x: s.x,
        y: s.y - 10,
        ang: Math.atan2(s.y - m.y, s.x - m.x),
        life: 0.24,
        maxLife: 0.24,
        kind: 'claw',
      });
      if (s.isPlayer) {
        triggerPerfectDodge(ctx, 'survivor', m.x, m.y);
      } else {
        ctx.spawnFloat(s.x, s.y - 26, 'EVADED!', '#38bdf8');
      }
      return;
    }

    if (lDist > 20) {
      ctx.nav.moveWithCollision(m, sDirX * 12, sDirY * 12, ctx.rooms, true);
    }
    const perfectEmpower = (m.perfectBuffT ?? 0) > 0;
    const counterMult = perfectEmpower ? PERFECT_DODGE_DMG_MULT : 1;
    if (perfectEmpower) {
      m.perfectBuffT = 0;
      ctx.spawnFloat(m.x, m.y - 40, 'COUNTER CRIT!', '#fde047');
    }
    const hitDmg = Math.round(
      dmg *
        counterMult *
        ctx.monsterRaceEngine.consumeFalseSkinStrikeMultiplier(m, ctx.monsterRaceHooks),
    );
    s.hp -= hitDmg;
    s.hitT = 0.3;
    // Weighted knockback impulse on survivor hit
    ctx.nav.moveWithCollision(s, sDirX * 16, sDirY * 16, ctx.rooms, false);
    ctx.monsterSkillEngine.applyMeleeLifesteal(m, hitDmg);
    ctx.monsterRaceEngine.onSurvivorHit();
    ctx.audio.play('bang', 1.05);
    ctx.shake = Math.max(ctx.shake, 7.2);
    ctx.shakeDirX = sDirX * 5.5;
    ctx.shakeDirY = sDirY * 5.5;
    ctx.hitstopTimer = Math.max(ctx.hitstopTimer, 0.075);
    ctx.slashArcs.push({
      x: s.x,
      y: s.y - 10,
      ang: Math.atan2(s.y - m.y, s.x - m.x),
      life: 0.26,
      maxLife: 0.26,
      col: perfectEmpower ? '#fbbf24' : undefined,
      kind: perfectEmpower ? 'perfect' : 'claw',
    });
    ctx.spawnParticles(s.x, s.y, perfectEmpower ? '#fbbf24' : '#ef4444', 12, 125);
    ctx.spawnFloat(s.x, s.y - 24, `-${hitDmg}`, perfectEmpower ? '#fde047' : '#fb7185');
    ctx.addMonsterXp(Config.MONSTER_KILL_XP);
    if (m.isPlayer) ctx.stats.dmg += hitDmg;

    if (s.hp <= 0) {
      ctx.stats.kills++;
      ctx.hitstopTimer = Math.max(ctx.hitstopTimer, 0.085);
      ctx.spawnFloat(s.x, s.y - 32, `${s.name} ELIMINATED!`, '#f43f5e');
      ctx.onEventFeed?.(`${s.name} was eliminated!`, 'danger');
      ctx.eliminateSurvivor(s, 'You were caught by the nightmare.');
    }
    return;
  }

  // 2. Resolve Door Cleave (NIGHT only) — strictly requires exterior front-of-door alignment
  if (ctx.phase === 'NIGHT') {
    let targetRm: Room | null = null;
    if (m.atkTargetType === 'door' && typeof m.atkTargetId === 'number') {
      const cand = ctx.rooms[m.atkTargetId];
      if (cand && !cand.doorBroken && ctx.isAlignedInFrontOfDoor(cand, m.x, m.y, m.radius, 24, 34)) {
        targetRm = cand;
      }
    }
    if (!targetRm) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (let ri = 0; ri < ctx.rooms.length; ri++) {
        const rm = ctx.rooms[ri];
        if (rm.doorBroken) continue;
        if (rm.ownerId === null && rm.doorOpenAmt > 0.55 && !(rm.tempClosedT && rm.tempClosedT > 0)) {
          continue;
        }
        if (!ctx.isAlignedInFrontOfDoor(rm, m.x, m.y, m.radius, 20, 22)) continue;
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
        ctx.spawnFloat(rm.door.x, rm.door.y - 48, 'COUNTER SLAM!', '#fde047');
      }

      const ambushDoorMult = ctx.monsterRaceEngine.consumeFalseSkinStrikeMultiplier(
        m,
        ctx.monsterRaceHooks,
      );
      const doorStrike = ctx.monsterSkillEngine.rollDoorStrike(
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
        ctx.nav.moveWithCollision(m, -dDirX * 18, -dDirY * 18, ctx.rooms, true);
        ctx.audio.play('parryBrace', 1.0);
        ctx.shockwaves.push({
          x: rm.door.x,
          y: rm.door.y,
          r: 10,
          maxR: 72,
          col: '#38bdf8',
          a: 0.95,
        });
        ctx.spawnParticles(rm.door.x, rm.door.y, '#38bdf8', 14, 150);
        ctx.spawnFloat(rm.door.x, rm.door.y - 46, 'PARRY BRACE! -50% · STAGGERED!', '#38bdf8');
        ctx.forceHudSync = true;
      } else if (doorStrike.isCrit) {
        ctx.spawnFloat(rm.door.x, rm.door.y - 44, 'CRUSHING BLOW 2.5X!', '#fb923c');
      }

      const prevRatio = rm.doorHp / Math.max(1, rm.doorMaxHp);
      rm.doorHp = Math.max(0, rm.doorHp - actualDoorDmg);
      const nextRatio = rm.doorHp / Math.max(1, rm.doorMaxHp);
      // Suppress late-game stacked Repair Drone out-healing while door is actively besieged
      rm.doorSuppressedT = 2.5;
      ctx.monsterSkillEngine.applyMeleeLifesteal(m, actualDoorDmg);
      ctx.monsterRaceEngine.onMonsterDoorHit(rm, actualDoorDmg);
      rm.doorFlash = 1;
      rm.doorRecoil = 1;
      rm.doorStressPulse = 1;

      const pSurv = ctx.getPlayerSurvivor();
      let owner: Survivor | null = null;
      for (let si = 0; si < ctx.survivors.length; si++) {
        if (ctx.survivors[si].id === rm.ownerId) {
          owner = ctx.survivors[si];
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
        ctx.shakeDirX = dDirX * punchAmp;
        ctx.shakeDirY = dDirY * punchAmp;
        if (isPlayerRoom) ctx.doorThreatFlash = 1.0;
      }

      if (siegeProc) {
        ctx.defenderShakeT = 0.45;
        ctx.shake = Math.max(ctx.shake, isPlayerRoom || m.isPlayer ? 9.5 : 5.2);
        ctx.spawnFloat(rm.door.x, rm.door.y - 38, 'SIEGE BREAKER 2X!', '#f43f5e');
      } else {
        const stressShake = nextRatio < 0.25 ? 7.4 : nextRatio < 0.5 ? 6.4 : 5.6;
        ctx.shake = Math.max(
          ctx.shake,
          isPlayerRoom || m.isPlayer ? stressShake : distToPlayer < 360 ? 3.0 : 0,
        );
      }

      // Targeted 55ms hit-stop on heavy door slams (when player is Monster or defender)
      if (m.isPlayer || isPlayerRoom) {
        ctx.hitstopTimer = Math.max(ctx.hitstopTimer, 0.055);
      }

      ctx.slashArcs.push({
        x: rm.door.x,
        y: rm.door.y,
        ang: Math.atan2(rm.door.y - m.y, rm.door.x - m.x),
        life: 0.26,
        maxLife: 0.26,
        col: braced ? '#38bdf8' : perfectEmpower ? '#fbbf24' : undefined,
        kind: braced || perfectEmpower ? 'perfect' : 'claw',
      });
      ctx.shockwaves.push({
        x: rm.door.x,
        y: rm.door.y,
        r: 8,
        maxR: nextRatio < 0.35 ? 48 : 34,
        col: nextRatio < 0.35 ? '#f43f5e' : '#fb923c',
        a: 0.72,
      });
      // Flying wood splinters or hot steel sparks scaled to fracture state
      const sparkCol = rm.doorLv >= 2 ? '#fde047' : '#d97706';
      ctx.spawnParticles(rm.door.x, rm.door.y, sparkCol, nextRatio < 0.5 ? 9 : 6, 120);
      ctx.spawnParticles(rm.door.x, rm.door.y, '#fb923c', 6, 95);
      if (nextRatio < 0.5) {
        ctx.spawnParticles(rm.door.x, rm.door.y, '#f43f5e', 4, 110);
      }
      ctx.spawnFloat(rm.door.x, rm.door.y - 24, `-${actualDoorDmg}`, braced ? '#38bdf8' : '#fda4af');
      ctx.addMonsterXp(Config.MONSTER_DOOR_XP);
      if (m.isPlayer) ctx.stats.dmg += actualDoorDmg;

      if (rm.doorHp <= 0) {
        rm.doorBroken = true;
        rm.sosActiveT = 0;
        rm.sosLastAttackedT = 0;
        rm.sosPlayerShotMonsterT = 0;
        rm.doorBraceWarnT = 0;
        rm.doorBraceArmed = false;
        if (m.isPlayer) {
          ctx.stats.doorsBreached += 1;
        }
        ctx.audio.play('breach', soundIntensity);
        ctx.shake = 13.5;
        if (isPlayerRoom) ctx.doorThreatFlash = 1.0;
        ctx.hitstopTimer = Math.max(ctx.hitstopTimer, 0.075);
        ctx.shockwaves.push({
          x: rm.door.x,
          y: rm.door.y,
          r: 12,
          maxR: 92,
          col: '#f43f5e',
          a: 0.95,
        });
        ctx.spawnParticles(rm.door.x, rm.door.y, '#fbbf24', 18, 165);
        ctx.spawnParticles(rm.door.x, rm.door.y, '#f43f5e', 10, 145);
        ctx.spawnFloat(rm.door.x, rm.door.y - 32, 'DOOR BREACHED!', '#f43f5e');
        ctx.onEventFeed?.(`${ownerLabel} door was BREACHED!`, 'danger');
      } else {
        if (owner && !owner.isPlayer) {
          rm.sosLastAttackedT = 5.5;
          if (nextRatio <= 0.42) {
            rm.sosActiveT = Math.max(rm.sosActiveT ?? 0, 5.0);
          }
        }
        ctx.audio.play('bang', soundIntensity);
        // Strained metallic groan when crossing fracture thresholds or critically damaged
        if (
          (prevRatio >= 0.5 && nextRatio < 0.5) ||
          (prevRatio >= 0.25 && nextRatio < 0.25) ||
          nextRatio < 0.3
        ) {
          ctx.audio.play('doorGroan', soundIntensity * 0.85);
        }
        if (ctx.doorFeedCd[rm.id] <= 0) {
          ctx.doorFeedCd[rm.id] = 4.5;
          ctx.onEventFeed?.(`${m.name} is attacking ${ownerLabel} door!`, 'warn');
        }
      }
      return;
    }
  }

  // Whiffed heavy cleave (target stepped away during windup): still show weighty lunge & slash arc
  m.lungeX = dirX * 14;
  m.lungeY = dirY * 14;
  ctx.nav.moveWithCollision(m, dirX * 10, dirY * 10, ctx.rooms, true);
  ctx.slashArcs.push({
    x: m.x + dirX * 26,
    y: m.y + dirY * 26,
    ang: heading,
    life: 0.2,
    maxLife: 0.2,
    kind: 'claw',
  });
}

export function updateProjectiles(ctx: CombatSystemContext, dt: number): void {
  const m = ctx.monster;
  for (let i = ctx.projectiles.length - 1; i >= 0; i--) {
    const p = ctx.projectiles[i];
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
      !ctx.doorGrateProjectiles.has(p) &&
      (p.py >= -4 || nextY >= -4) &&
      ctx.isSegmentBlockedByWallOrClosedDoor(p.px, p.py, nextX, nextY)
    ) {
      ctx.spawnParticles(p.px, p.py, '#94a3b8', 3, 55);
      ctx.projectiles.splice(i, 1);
      continue;
    }

    // 2. Continuous segment-to-circle projectile collision against unbroken Forest Crates
    if (
      ctx.forestCrates.length > 0 &&
      (isPointInForest(p.px, p.py) ||
        isPointInForest(nextX, nextY) ||
        ctx.crateTargetedProjectiles.has(p))
    ) {
      let hitCrate: ForestCrate | null = null;
      let hitDistSq = Infinity;
      for (let ci = 0; ci < ctx.forestCrates.length; ci++) {
        const fc = ctx.forestCrates[ci];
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
        ctx.applyDamageToForestCrate(hitCrate, crateDmg, p.shooterId);
        ctx.projectiles.splice(i, 1);
        continue;
      }
    }

    // 2a-room. Survivor shots colliding with Unclaimed Room Props (Supply Crates & Faulty Generators)
    if (isSurvivorShot && ctx.unclaimedProps.length > 0) {
      let hitProp: UnclaimedRoomProp | null = null;
      let hitPropDSq = Infinity;
      for (let pi = 0; pi < ctx.unclaimedProps.length; pi++) {
        const pr = ctx.unclaimedProps[pi];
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
        ctx.applyDamageToUnclaimedProp(hitProp, propDmg, p.shooterId);
        ctx.projectiles.splice(i, 1);
        continue;
      }
    }

    // 2b. Survivor shots hitting Blood Weaver Parasite Cocoons or Cursed Mimic Crates
    if (
      isSurvivorShot &&
      ctx.monsterRaceEngine.handleSurvivorProjectileSegment(
        p.px,
        p.py,
        nextX,
        nextY,
        p.shooterId,
        ctx.monsterRaceHooks,
      )
    ) {
      ctx.projectiles.splice(i, 1);
      continue;
    }

    // 3. Survivor-vs-Survivor PvP continuous collision (zero allocations; closed doors still protect targets)
    if (
      isSurvivorShot &&
      ctx.pvpTargetedProjectiles.has(p) &&
      !ctx.crateTargetedProjectiles.has(p)
    ) {
      let hitSurv: Survivor | null = null;
      let hitSurvDistSq = Infinity;
      for (let si = 0; si < ctx.survivors.length; si++) {
        const other = ctx.survivors[si];
        if (!other.alive || other.id === p.shooterId) continue;
        if (ctx.isSurvivorProtectedFromPoint(other, p.px, p.py)) continue;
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
            triggerPerfectDodge(ctx, 'survivor', p.px, p.py);
          } else {
            ctx.spawnFloat(hitSurv.x, hitSurv.y - 24, 'EVADED!', '#38bdf8');
          }
          ctx.projectiles.splice(i, 1);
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
        applyDamageToSurvivor(ctx, hitSurv, p.dmg, p.shooterId, kbX, kbY, p.col);
        ctx.projectiles.splice(i, 1);
        continue;
      }
    }

    // 3a. Continuous spatial flight collision for room turret bolts targeting Raid/Door Zombies
    const isRoomTurretProj = p.source === 'turret' && p.sourceRoomId !== undefined;
    if (isRoomTurretProj && p.targetZombieId !== undefined) {
      const srcRm = ctx.rooms[p.sourceRoomId!];
      let targetZ: WoodlandZombie | null = null;
      for (let zi = 0; zi < ctx.zombies.length; zi++) {
        if (ctx.zombies[zi].id === p.targetZombieId && ctx.zombies[zi].alive) {
          targetZ = ctx.zombies[zi];
          break;
        }
      }
      if (
        targetZ &&
        (!srcRm || ctx.isTurretProjectileTargetAllowed(srcRm, targetZ.x, targetZ.y)) &&
        segmentIntersectsCircle(p.px, p.py, nextX, nextY, targetZ.x, targetZ.y - 8, targetZ.radius + 10)
      ) {
        ctx.applyDamageToZombie(targetZ, p.dmg, p.shooterId, 0, 0, 'turret');
        ctx.projectiles.splice(i, 1);
        continue;
      }
    }

    // 3a-free. Free-aim survivor projectiles colliding with Zombies along flight path
    if (
      isSurvivorShot &&
      p.targetZombieId === undefined &&
      !ctx.crateTargetedProjectiles.has(p) &&
      !ctx.pvpTargetedProjectiles.has(p)
    ) {
      let hitFreeZ: WoodlandZombie | null = null;
      let hitFreeZDistSq = Infinity;
      for (let zi = 0; zi < ctx.zombies.length; zi++) {
        const z = ctx.zombies[zi];
        if (!z.alive || z.hp <= 0) continue;
        if (
          !ctx.doorGrateProjectiles.has(p) &&
          ctx.isSegmentBlockedByWallOrClosedDoor(p.px, p.py, z.x, z.y)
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
        ctx.applyDamageToZombie(hitFreeZ, p.dmg, p.shooterId, kbX, kbY, 'gun');
        ctx.projectiles.splice(i, 1);
        continue;
      }
    }

    // 3b. Real spatial flight collision against Monster (replaces unfair auto-homing on arrival!)
    const isMonsterTargeted =
      !ctx.crateTargetedProjectiles.has(p) &&
      !ctx.pvpTargetedProjectiles.has(p) &&
      !ctx.decoyShadowProjectiles.has(p) &&
      !ctx.alliedDemonProjectiles.has(p) &&
      p.targetZombieId === undefined;
    if (isMonsterTargeted && m && m.hp > 0) {
      const mHitR = m.radius * (m.scale || 1) + (p.source === 'turret' ? 9 : 11);
      const segHit = segmentIntersectsCircle(p.px, p.py, nextX, nextY, m.x, m.y - 12, mHitR);
      if (segHit) {
        // Strict cross-room/hallway guard: room turret bolts never tag a Monster in another room or across the hallway
        let blockedByRoomZone = false;
        if (isRoomTurretProj) {
          const srcRm = ctx.rooms[p.sourceRoomId!];
          if (srcRm && !ctx.isTurretProjectileTargetAllowed(srcRm, m.x, m.y)) {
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
              triggerPerfectDodge(ctx, 'monster', p.px, p.py);
            } else {
              ctx.spawnFloat(m.x, m.y - 32, 'EVADED!', '#fbbf24');
            }
          } else if (p.source === 'turret' && !p.shooterId && m.phantomStepT > 0) {
            ctx.spawnParticles(m.x, m.y - 12, '#c084fc', 3, 60);
            ctx.spawnFloat(m.x, m.y - 32, 'PHASED!', '#c084fc');
          } else {
            ctx.monsterDmgOpts.knockbackX = kbX;
            ctx.monsterDmgOpts.knockbackY = kbY;
            ctx.monsterDmgOpts.particleCol = p.col;
            ctx.monsterDmgOpts.fromFirearm = p.source === 'shotgun' || p.shooterId !== undefined;
            ctx.monsterDmgOpts.fromTurretOrGun =
              p.source === 'turret' || p.source === 'shotgun';
            applyDamageToMonster(ctx, p.dmg, p.isPlayer, ctx.monsterDmgOpts);
          }
          ctx.projectiles.splice(i, 1);
          continue;
        }
      }
    }

    if (arriving) {
      if (ctx.crateTargetedProjectiles.has(p) || ctx.pvpTargetedProjectiles.has(p)) {
        ctx.projectiles.splice(i, 1);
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
      const alliedDemonId = ctx.alliedDemonProjectiles.get(p);
      if (ctx.decoyShadowProjectiles.has(p)) {
        ctx.monsterRaceEngine.damageDecoyShadow(p.dmg, ctx.monsterRaceHooks);
      } else if (alliedDemonId !== undefined) {
        ctx.monsterSkillEngine.damageAlliedDemon(alliedDemonId, p.dmg, ctx.monsterSkillHooks);
      } else if (p.targetZombieId !== undefined) {
        let z: WoodlandZombie | null = null;
        for (let zi = 0; zi < ctx.zombies.length; zi++) {
          if (ctx.zombies[zi].id === p.targetZombieId && ctx.zombies[zi].alive) {
            z = ctx.zombies[zi];
            break;
          }
        }
        if (z) {
          const srcRm = isRoomTurretProj ? ctx.rooms[p.sourceRoomId!] : undefined;
          const zoneAllowed = !srcRm || ctx.isTurretProjectileTargetAllowed(srcRm, z.x, z.y);
          const isBotGunShot = !isRoomTurretProj && !p.isPlayer && p.shooterId !== undefined;
          const hitZ =
            zoneAllowed &&
            (isRoomTurretProj
              ? Math.hypot(nextX - z.x, nextY - (z.y - 8)) <= z.radius + 18
              : !isBotGunShot || Math.hypot(p.tx - z.x, p.ty - (z.y - 10)) <= z.radius + 18);
          if (hitZ) {
            ctx.applyDamageToZombie(
              z,
              p.dmg,
              p.shooterId,
              kbX,
              kbY,
              isRoomTurretProj ? 'turret' : 'gun',
            );
          } else {
            ctx.spawnParticles(p.tx, p.ty, '#94a3b8', 2, 45);
          }
        }
      } else if (m && m.hp > 0) {
        // Real spatial arrival check (zero auto-homing! Dodging or stepping back genuinely evades shots)
        const srcRm = isRoomTurretProj ? ctx.rooms[p.sourceRoomId!] : undefined;
        const zoneAllowed = !srcRm || ctx.isTurretProjectileTargetAllowed(srcRm, m.x, m.y);
        const arrivalHitR = m.radius * (m.scale || 1) + (p.source === 'turret' ? 12 : 16);
        const hitM = zoneAllowed && Math.hypot(nextX - m.x, nextY - (m.y - 12)) <= arrivalHitR;
        if (!hitM) {
          ctx.spawnParticles(nextX, nextY, '#94a3b8', 2, 45);
        } else if ((m.dodgeIframeT ?? 0) > 0) {
          if (m.isPlayer) {
            triggerPerfectDodge(ctx, 'monster', p.px, p.py);
          } else {
            ctx.spawnFloat(m.x, m.y - 32, 'EVADED!', '#fbbf24');
          }
        } else if (p.source === 'turret' && !p.shooterId && m.phantomStepT > 0) {
          ctx.spawnParticles(m.x, m.y - 12, '#c084fc', 3, 60);
          ctx.spawnFloat(m.x, m.y - 32, 'PHASED!', '#c084fc');
        } else {
          ctx.monsterDmgOpts.knockbackX = kbX;
          ctx.monsterDmgOpts.knockbackY = kbY;
          ctx.monsterDmgOpts.particleCol = p.col;
          ctx.monsterDmgOpts.fromFirearm = p.source === 'shotgun' || p.shooterId !== undefined;
          ctx.monsterDmgOpts.fromTurretOrGun =
            p.source === 'turret' || p.source === 'shotgun';
          applyDamageToMonster(ctx, p.dmg, p.isPlayer, ctx.monsterDmgOpts);
        }
      }
      ctx.projectiles.splice(i, 1);
    } else {
      p.x = nextX;
      p.y = nextY;
    }
  }
}
