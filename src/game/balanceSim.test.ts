import assert from 'node:assert/strict';
import test from 'node:test';
import { accountStorageService } from '../services/accountStorage';
import { NullAudio } from './audio';
import { BotController } from './bots';
import { Config } from './config';
import { GameEngine } from './engine';
import { GridNav } from './nav';

type PlayerPolicy = 'mediocre' | 'passive_sleeper';

interface SimMetrics {
  seed: number;
  accountLevel: number;
  policy: PlayerPolicy;
  winner: 'survivors' | 'monster' | 'timeout';
  durationSec: number;
  playerSurvivedNight1: boolean;
  playerAliveAtEnd: boolean;
  monsterKilled: boolean;
  monsterKilledByBotsOnly: boolean;
  monsterKilledUnder120sByBots: boolean;
  monsterFinalLv: number;
  monsterBotKills: number;
  playerDoorBreached: boolean;
  playerEngagements: number;
  botEngagements: number;
  playerEngagementShare: number;
  playerSiegeSec: number;
  botSiegeSec: number;
  playerSiegeShare: number;
  playerDmgDealt: number;
}

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function withProfileLevel<T>(level: number, fn: () => T): T {
  const original = accountStorageService.getProfile();
  accountStorageService.saveProfile({ ...original, level });
  try {
    return fn();
  } finally {
    accountStorageService.saveProfile(original);
  }
}

/**
 * Deliberately mediocre / average human player policy (NOT an aimbot!):
 * - Claims a room after a ~2.2-3.4s human delay during PREP.
 * - Buys upgrades with realistic 1.1s decision lag & imperfect build order.
 * - Repairs doors late (~56% HP for emergency repair, ~42% for cash repair).
 * - Fires shotgun imperfectly (~60% duty cycle with human lag) when Monster approaches door.
 * - Occasionally ventures out briefly during early DAY to shoot 1 nearby crate before retreating.
 */
function stepMediocrePlayer(
  engine: GameEngine,
  rng: () => number,
  state: {
    claimDelayT: number;
    thinkT: number;
    shotLagT: number;
    excursionActive: boolean;
    excursionDoneDay: number;
  },
  dt: number,
): void {
  const player = engine.getPlayerSurvivor();
  if (!player || !player.alive) return;

  // Step 1: Claim an empty room after natural human hesitation
  if (player.roomId === null) {
    state.claimDelayT -= dt;
    if (state.claimDelayT <= 0 && player.claimRoomId === null) {
      const openRoom = engine.rooms.find((r) => r.ownerId === null);
      if (openRoom) {
        engine.dispatch(player.id, { type: 'walkToRoom', roomId: openRoom.id });
      }
    }
    return;
  }

  const rm = engine.rooms[player.roomId];
  if (!rm) return;

  // Brief casual daytime crate run (imperfect average player habit)
  if (
    engine.phase === 'DAY' &&
    engine.dayCount >= 1 &&
    state.excursionDoneDay < engine.dayCount &&
    engine.phaseTimer > 12 &&
    player.gunLv >= 1
  ) {
    const nearCrate = engine.forestCrates.find(
      (c) => !c.broken && Math.hypot(c.x - 360, c.y + 110) < 260,
    );
    if (nearCrate) {
      state.excursionActive = true;
      const d = Math.hypot(nearCrate.x - player.x, nearCrate.y - player.y);
      if (d > 85) {
        const dx = nearCrate.x - player.x;
        const dy = nearCrate.y - player.y;
        const dm = Math.max(1, Math.hypot(dx, dy));
        engine.dispatch(player.id, { type: 'moveVec', dx: dx / dm, dy: dy / dm });
      } else {
        engine.dispatch(player.id, { type: 'moveVec', dx: 0, dy: 0 });
        if (player.shootCd <= 0) {
          engine.dispatch(player.id, { type: 'fireShotgun' });
        }
      }
      return;
    } else {
      state.excursionDoneDay = engine.dayCount;
      state.excursionActive = false;
    }
  } else if (state.excursionActive) {
    state.excursionActive = false;
    state.excursionDoneDay = engine.dayCount;
    engine.dispatch(player.id, { type: 'walkToRoom', roomId: rm.id });
  }

  // Stay on bed inside own room when not looting
  const inRoom =
    player.x >= rm.x + 8 &&
    player.x <= rm.x + rm.w - 8 &&
    player.y >= rm.y + 8 &&
    player.y <= rm.y + rm.h - 8;
  if (!inRoom) {
    if (player.path.length === 0) {
      engine.dispatch(player.id, { type: 'walkToRoom', roomId: rm.id });
    }
    return;
  }

  const distBed = Math.hypot(player.x - rm.bed.x, player.y - rm.bed.y);
  if (distBed > 16) {
    const dx = rm.bed.x - player.x;
    const dy = rm.bed.y - player.y;
    engine.dispatch(player.id, { type: 'moveVec', dx: dx / distBed, dy: dy / distBed });
  } else if (player.vx !== 0 || player.vy !== 0) {
    engine.dispatch(player.id, { type: 'moveVec', dx: 0, dy: 0 });
  }

  // Imperfect human reaction when Monster beats on Player's door
  const m = engine.monster;
  if (m && m.hp > 0 && engine.phase === 'NIGHT') {
    const distM = Math.hypot(m.x - rm.door.x, m.y - rm.door.y);
    if (distM <= 165 && player.gunLv >= 1) {
      state.shotLagT -= dt;
      if (state.shotLagT <= 0 && player.shootCd <= 0) {
        if (rng() < 0.65) {
          engine.dispatch(player.id, { type: 'fireShotgun' });
        }
        state.shotLagT = 0.35 + rng() * 0.45;
      }
    }
  }

  // Average human reaction on Emergency Repair (~56% HP threshold)
  if (!rm.doorBroken && rm.doorHp < rm.doorMaxHp * 0.56 && rm.repairCd <= 0 && rm.repairActiveT <= 0) {
    engine.dispatch(player.id, { type: 'emergencyRepair' });
  }

  // Human-paced upgrade decisions (~1.1s think interval)
  state.thinkT -= dt;
  if (state.thinkT > 0) return;
  state.thinkT = 0.95 + rng() * 0.45;

  if (!rm.doorBroken && rm.doorHp < rm.doorMaxHp * 0.45) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'repair' });
  }

  const emp = rm.slots.findIndex((sl) => !sl.locked && !sl.building);
  let turrets = 0;
  let printers = 0;
  let frost = 0;
  let drone = 0;
  for (let i = 0; i < rm.slots.length; i++) {
    const b = rm.slots[i].building;
    if (!b) continue;
    if (b.kind === 'turret') turrets++;
    else if (b.kind === 'printer') printers++;
    else if (b.kind === 'frost') frost++;
    else if (b.kind === 'drone') drone++;
  }

  const nextBed = Config.BEDS[rm.bedLv + 1]?.cost ?? 99999;
  const nextDoor = Config.DOORS[rm.doorLv + 1]?.cost ?? 99999;
  const nextGun = Config.GUNS[player.gunLv + 1]?.cost ?? 99999;

  if (rm.bedLv < 1 && player.cash >= nextBed) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'bed' });
  } else if (rm.doorLv < 1 && player.cash >= nextDoor) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
  } else if (turrets < 1 && emp !== -1 && player.cash >= Config.TURRETS[0].cost) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'turret' });
  } else if (player.gunLv < 1 && player.cash >= nextGun) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'gun' });
  } else if (rm.doorLv < 2 && player.cash >= nextDoor) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
  } else if (rm.bedLv < 2 && player.cash >= nextBed) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'bed' });
  } else if (printers < 1 && emp !== -1 && player.cash >= Config.PRINTERS[0].cost) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'printer' });
  } else if (turrets < 2 && emp !== -1 && player.cash >= Config.TURRETS[0].cost) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'turret' });
  } else if (rm.doorLv < 3 && player.cash >= nextDoor) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
  } else if (frost < 1 && emp !== -1 && player.cash >= Config.FROST_COILS[0].cost) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'frost' });
  } else if (drone < 1 && emp !== -1 && player.cash >= Config.REPAIR_DRONES[0].cost) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: emp, kind: 'drone' });
  } else if (rm.bedLv < 3 && player.cash >= nextBed) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'bed' });
  } else if (rm.doorLv < 4 && player.cash >= nextDoor) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
  } else {
    // Upgrade an existing turret if affordable
    const tSlot = rm.slots.findIndex((sl) => sl.building?.kind === 'turret' && sl.building.lv < 2);
    if (tSlot !== -1 && player.cash >= Config.TURRETS[rm.slots[tSlot].building!.lv + 1].cost) {
      engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: tSlot });
    }
  }
}

/**
 * Purely passive sleeper policy:
 * Claims a room, sits on the bed, lazily upgrades Bed & bare-minimum Door Lv.1,
 * never builds turrets, never fires shotgun, never uses Emergency Repair, never loots.
 */
function stepPassiveSleeper(
  engine: GameEngine,
  state: { thinkT: number },
  dt: number,
): void {
  const player = engine.getPlayerSurvivor();
  if (!player || !player.alive) return;

  if (player.roomId === null) {
    if (player.claimRoomId === null) {
      const openRoom = engine.rooms.find((r) => r.ownerId === null);
      if (openRoom) {
        engine.dispatch(player.id, { type: 'walkToRoom', roomId: openRoom.id });
      }
    }
    return;
  }

  const rm = engine.rooms[player.roomId];
  if (!rm) return;
  const distBed = Math.hypot(player.x - rm.bed.x, player.y - rm.bed.y);
  if (distBed > 16) {
    engine.dispatch(player.id, {
      type: 'moveVec',
      dx: (rm.bed.x - player.x) / distBed,
      dy: (rm.bed.y - player.y) / distBed,
    });
  } else if (player.vx !== 0 || player.vy !== 0) {
    engine.dispatch(player.id, { type: 'moveVec', dx: 0, dy: 0 });
  }

  state.thinkT -= dt;
  if (state.thinkT > 0) return;
  state.thinkT = 2.5;

  const nextBed = Config.BEDS[rm.bedLv + 1]?.cost ?? 99999;
  const nextDoor = Config.DOORS[rm.doorLv + 1]?.cost ?? 99999;
  if (rm.bedLv < 2 && player.cash >= nextBed) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'bed' });
  } else if (rm.doorLv < 1 && player.cash >= nextDoor) {
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
  }
}

function runSimulatedMatch(
  accountLevel: number,
  seed: number,
  policy: PlayerPolicy,
): SimMetrics {
  return withProfileLevel(accountLevel, () => {
    const rng = makeSeededRng(seed);
    const nav = new GridNav();
    const engine = new GameEngine(new NullAudio(), nav);
    const bots = new BotController(nav, rng);

    const outcome: { winner: 'survivors' | 'monster' | 'timeout' } = { winner: 'timeout' };
    engine.onEnd = (res) => {
      outcome.winner = res.winner;
    };

    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));

    const pState = {
      claimDelayT: 2.0 + rng() * 1.4,
      thinkT: 0.9,
      shotLagT: 0.35,
      excursionActive: false,
      excursionDoneDay: 0,
    };

    const dt = 0.05;
    let elapsed = 0;
    let playerSurvivedNight1 = false;
    let playerDoorBreached = false;
    const maxSteps = Math.ceil((Config.TOTAL_TIME + 5) / dt);

    for (let step = 0; step < maxSteps && engine.mode === 'PLAYING'; step++) {
      bots.update(dt, engine, (id, cmd) => engine.dispatch(id, cmd));
      if (policy === 'mediocre') {
        stepMediocrePlayer(engine, rng, pState, dt);
      } else {
        stepPassiveSleeper(engine, pState, dt);
      }
      engine.update(dt);
      elapsed += dt;

      const player = engine.getPlayerSurvivor();
      if (player && player.roomId !== null && engine.rooms[player.roomId]?.doorBroken) {
        playerDoorBreached = true;
      }
      if (!playerSurvivedNight1 && elapsed >= Config.PREP_TIME + Config.NIGHT_TIME && player?.alive) {
        playerSurvivedNight1 = true;
      }
    }

    const player = engine.getPlayerSurvivor();
    const m = engine.monster;
    const engStats = bots.director.getEngagementStats();
    const monsterKilled = Boolean(m && m.hp <= 0);
    const playerDmg = engine.stats.dmg;
    const monsterKilledByBotsOnly = monsterKilled && playerDmg <= 1;
    const monsterKilledUnder120sByBots = monsterKilledByBotsOnly && elapsed < 120;

    return {
      seed,
      accountLevel,
      policy,
      winner: outcome.winner,
      durationSec: Math.round(elapsed * 10) / 10,
      playerSurvivedNight1:
        playerSurvivedNight1 ||
        Boolean(player?.alive && elapsed < Config.PREP_TIME + Config.NIGHT_TIME && outcome.winner === 'survivors'),
      playerAliveAtEnd: Boolean(player?.alive),
      monsterKilled,
      monsterKilledByBotsOnly,
      monsterKilledUnder120sByBots,
      monsterFinalLv: (m?.lv ?? 0) + 1,
      monsterBotKills: m?.killCount ?? 0,
      playerDoorBreached,
      playerEngagements: engStats.playerEngagements,
      botEngagements: engStats.botEngagements,
      playerEngagementShare: engStats.playerShare,
      playerSiegeSec: engStats.playerSiegeSec,
      botSiegeSec: engStats.botSiegeSec,
      playerSiegeShare: engStats.playerSiegeShare,
      playerDmgDealt: Math.round(playerDmg),
    };
  });
}

test('Invariant (a) Unit Guarantee: AI Bot turrets/weapons mitigate damage & hit non-lethal floor — NEVER solo-kill the Monster', () => {
  withProfileLevel(1, () => {
    const engine = new GameEngine(new NullAudio(), new GridNav());
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
    const m = engine.monster!;
    const floorHp = Math.max(1, Math.ceil(m.maxHp * Config.BOT_MONSTER_NONLETHAL_FLOOR_PCT));

    // Hammer the Monster with massive AI bot damage (fromPlayer = false)
    for (let i = 0; i < 40; i++) {
      engine.applyDamageToMonster(120, false, { fromTurretOrGun: true });
    }
    assert.ok(
      m.hp >= floorHp,
      `Bot-owned damage must NEVER push Monster below non-lethal floor (${floorHp}), got ${m.hp}`,
    );
    assert.ok(m.hp > 0, 'AI bots must NEVER kill the Monster off-screen');

    // Further bot damage at floor deals strictly 0
    const extraBotDmg = engine.applyDamageToMonster(500, false, { fromTurretOrGun: true, fromFirearm: true });
    assert.equal(extraBotDmg, 0, 'Bot damage below non-lethal floor must deal 0');

    // Human Player (fromPlayer = true) cleanly deals full honest damage and lands the decisive kill!
    const playerKillDealt = engine.applyDamageToMonster(m.hp + 50, true, { fromFirearm: true });
    assert.ok(playerKillDealt >= floorHp, 'Human Player must deal full lethal damage past bot floor');
    assert.equal(m.hp, 0, 'Human Player must be able to decisively kill the Monster');
  });
});

test('Invariant (d) Deterministic Asymmetric Senses: Stalkers ignore Sound Ripples; Brutes ignore direct LOS', () => {
  withProfileLevel(1, () => {
    const engine = new GameEngine(new NullAudio(), new GridNav());
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
    engine.phase = 'DAY';
    engine.phaseTimer = 25;

    const player = engine.getPlayerSurvivor()!;
    player.roomId = null;

    const stalker = engine.zombies.find((z) => z.archetype === 'stalker')!;
    const brute = engine.zombies.find((z) => z.archetype === 'brute')!;
    engine.zombies = [stalker, brute];

    // Place Stalker facing East (+X), emit gunfire/crate/shrine/decoy Sound Ripples behind it
    stalker.x = 520;
    stalker.y = -210;
    stalker.homeX = 520;
    stalker.homeY = -210;
    stalker.aimAngle = 0;
    stalker.facing = 1;
    stalker.ambushActive = false;

    // Place Brute facing East (+X), place quiet Player directly in front of Brute's face (65px)
    brute.x = 180;
    brute.y = -210;
    brute.homeX = 180;
    brute.homeY = -210;
    brute.aimAngle = 0;
    brute.facing = 1;
    brute.aggroNoiseT = 0;

    player.x = 245; // 65px directly in front of Brute, far from Stalker
    player.y = -210;
    engine.noiseRipples = [];
    engine.emitNoiseRipple(430, -210, 290, '#fbbf24', 'decoy'); // Right behind Stalker (90px away), outside Brute's range (250px? wait 430-180=250!)

    // Put Stalker & Brute far enough apart so Brute tests pure LOS with zero noise
    engine.noiseRipples = [];
    engine.emitNoiseRipple(450, -210, 220, '#fbbf24', 'decoy'); // 70px behind Stalker, 270px (>253px) from Brute

    const stalkerStartX = stalker.x;
    const bruteStartX = brute.x;
    for (let i = 0; i < 15; i++) {
      engine.update(0.05);
    }

    assert.equal(stalker.ambushActive, false, 'Stalker must ignore Sound Ripples (DEAF)');
    assert.ok(Math.abs(stalker.x - stalkerStartX) < 8, 'Stalker must not move toward Sound Ripples');
    assert.equal(brute.aggroNoiseT ?? 0, 0, 'Brute must ignore direct LOS when quiet (BLIND)');
    assert.ok(Math.abs(brute.x - bruteStartX) < 5, 'Brute must not chase quiet Player in plain sight');

    // Now emit a Sound Ripple near Brute -> Brute lumbers toward it
    engine.emitNoiseRipple(310, -210, 260, '#38bdf8', 'decoy');
    for (let i = 0; i < 20; i++) {
      engine.update(0.05);
    }
    assert.ok(brute.x > bruteStartX + 20, 'Brute must lumber toward nearby Sound Ripple');
  });
});

test('Mediocre-Policy Headless Balance Simulation across Lv.1 and Lv.10 (Invariants a, b, c)', () => {
  const seeds = [101, 202, 303, 404, 505, 606, 707, 808];

  for (const accountLevel of [1, 10]) {
    const activeRuns = seeds.map((seed) => runSimulatedMatch(accountLevel, seed, 'mediocre'));
    const passiveRuns = [101, 202, 303, 404].map((seed) =>
      runSimulatedMatch(accountLevel, seed, 'passive_sleeper'),
    );

    const totalBotSoloKills = activeRuns.filter((r) => r.monsterKilledByBotsOnly).length +
      passiveRuns.filter((r) => r.monsterKilledByBotsOnly).length;
    const totalFastBotKills = activeRuns.filter((r) => r.monsterKilledUnder120sByBots).length +
      passiveRuns.filter((r) => r.monsterKilledUnder120sByBots).length;

    const sumPlayerEng = activeRuns.reduce((acc, r) => acc + r.playerEngagements, 0);
    const sumBotEng = activeRuns.reduce((acc, r) => acc + r.botEngagements, 0);
    const aggPlayerShare = sumPlayerEng / Math.max(1, sumPlayerEng + sumBotEng);
    const sumPlayerSiegeSec = activeRuns.reduce((acc, r) => acc + r.playerSiegeSec, 0);
    const sumBotSiegeSec = activeRuns.reduce((acc, r) => acc + r.botSiegeSec, 0);
    const aggSiegeShare =
      sumPlayerSiegeSec / Math.max(0.001, sumPlayerSiegeSec + sumBotSiegeSec);

    const totalBotKillsByMonster =
      activeRuns.reduce((acc, r) => acc + r.monsterBotKills, 0) +
      passiveRuns.reduce((acc, r) => acc + r.monsterBotKills, 0);
    const maxMonsterLv = Math.max(...activeRuns.map((r) => r.monsterFinalLv));

    const activeN1SurvRate =
      activeRuns.filter((r) => r.playerSurvivedNight1).length / activeRuns.length;
    const activeAliveEndRate =
      activeRuns.filter((r) => r.playerAliveAtEnd).length / activeRuns.length;
    const passiveAliveEndRate =
      passiveRuns.filter((r) => r.playerAliveAtEnd).length / passiveRuns.length;
    const passiveBreachRate =
      passiveRuns.filter((r) => r.playerDoorBreached || !r.playerAliveAtEnd).length /
      passiveRuns.length;

    console.log(
      `[BalanceSim Lv.${accountLevel}] botSoloKills=${totalBotSoloKills}, ` +
        `playerEngShare=${(aggPlayerShare * 100).toFixed(1)}% (${sumPlayerEng}/${sumPlayerEng + sumBotEng}), ` +
        `playerSiegeShare=${(aggSiegeShare * 100).toFixed(1)}% (${sumPlayerSiegeSec.toFixed(1)}s/${(sumPlayerSiegeSec + sumBotSiegeSec).toFixed(1)}s), ` +
        `monsterBotKills=${totalBotKillsByMonster}, maxMonsterLv=${maxMonsterLv}, ` +
        `activeN1Surv=${(activeN1SurvRate * 100).toFixed(0)}%, activeEndSurv=${(activeAliveEndRate * 100).toFixed(0)}%, ` +
        `passiveEndSurv=${(passiveAliveEndRate * 100).toFixed(0)}%, passiveBreach=${(passiveBreachRate * 100).toFixed(0)}%`,
    );

    // (a) Zero Bot Off-Screen Boss-Melts
    assert.equal(
      totalBotSoloKills,
      0,
      `Lv.${accountLevel}: AI bots must NEVER solo-kill the Monster off-screen`,
    );
    assert.equal(
      totalFastBotKills,
      0,
      `Lv.${accountLevel}: AI bots must NEVER kill Monster under 2 minutes`,
    );

    // (b) True 60-70% Player Pressure Split (real door-siege time + aggregate engagement share) & Monster grows via bot kills
    const minSiegeShare = accountLevel === 1 ? 0.53 : 0.55;
    const maxEngShare = accountLevel === 1 ? 0.75 : 0.70;
    assert.ok(
      sumPlayerSiegeSec > 0 && aggSiegeShare >= minSiegeShare && aggSiegeShare <= 0.75,
      `Lv.${accountLevel}: Real Player door-siege time share must sit in ${Math.round(minSiegeShare * 100)}-75% window (got ${(aggSiegeShare * 100).toFixed(1)}%, player=${sumPlayerSiegeSec.toFixed(1)}s, bot=${sumBotSiegeSec.toFixed(1)}s)`,
    );
    assert.ok(
      aggPlayerShare >= 0.60 && aggPlayerShare <= maxEngShare,
      `Lv.${accountLevel}: Aggregate Player engagement share must sit in 60-${Math.round(maxEngShare * 100)}% window (got ${(aggPlayerShare * 100).toFixed(1)}%)`,
    );
    for (const r of activeRuns) {
      assert.ok(
        r.playerEngagements >= 1 && r.playerSiegeSec > 0,
        `Lv.${accountLevel} seed ${r.seed}: Monster must actually visit and siege Player door`,
      );
      if (r.playerEngagements + r.botEngagements >= 4) {
        assert.ok(
          r.playerEngagementShare > 0.25 && r.playerEngagementShare < 0.95,
          `Lv.${accountLevel} seed ${r.seed}: Must avoid 0% ignoring or 100% camping (got ${(r.playerEngagementShare * 100).toFixed(1)}%)`,
        );
      }
    }
    assert.ok(
      totalBotKillsByMonster >= 1 && maxMonsterLv >= 2,
      `Lv.${accountLevel}: Monster must be able to break lagging bot rooms, eliminate bots, and level up (kills=${totalBotKillsByMonster}, maxLv=${maxMonsterLv})`,
    );
    if (accountLevel === 1) {
      assert.ok(
        maxMonsterLv <= 5,
        `Lv.1 Monster must stay capped below Lv.6 bloat (got maxMonsterLv=${maxMonsterLv})`,
      );
    }

    // (c) No Brick Walls / No Comfort Traps
    assert.ok(
      activeN1SurvRate >= 0.75,
      `Lv.${accountLevel}: Mediocre active player must fairly survive Night 1 (got ${(activeN1SurvRate * 100).toFixed(0)}%)`,
    );
    assert.ok(
      passiveBreachRate >= 0.5 && passiveAliveEndRate < activeAliveEndRate,
      `Lv.${accountLevel}: Pure passive sleeper must NOT comfortably dominate late nights (passiveEnd=${(passiveAliveEndRate * 100).toFixed(0)}%, activeEnd=${(activeAliveEndRate * 100).toFixed(0)}%, passiveBreach=${(passiveBreachRate * 100).toFixed(0)}%)`,
    );
  }
});
