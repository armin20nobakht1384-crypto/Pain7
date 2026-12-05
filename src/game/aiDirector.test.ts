import test from 'node:test';
import assert from 'node:assert/strict';
import { NullAudio } from './audio';
import {
  DIRECTOR_MAX_DETOUR_SEC,
  DIRECTOR_MIN_DETOUR_SEC,
  DIRECTOR_PATROL_WAYPOINTS,
  HorrorAIDirector,
  classifyDirectorRegion,
  isRegionAdjacent,
} from './aiDirector';
import { BotController } from './bots';
import { GameEngine, rollForestCrateLoot } from './engine';
import { GridNav } from './nav';
import { HELL_ZONE_MAX_VISIT_STAY_SEC } from '../monster/hellZone';

function makeDeterministicRng(seed = 1337): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function setupNightRooms(engine: GameEngine): void {
  engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
  engine.phase = 'NIGHT';
  engine.phaseTimer = 45;
  for (let i = 0; i < engine.survivors.length; i++) {
    const sv = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = sv.id;
    sv.roomId = rm.id;
    sv.x = rm.bed.x;
    sv.y = rm.bed.y;
    rm.doorLv = 2;
    rm.doorMaxHp = 720;
    rm.doorHp = 720;
  }
}

test('Two-Brain Architecture: Brain 1 biases patrol waypoints toward Player region/half (~70%+ tension) without ever leaking exact Player coordinates', () => {
  const rng = makeDeterministicRng(42);
  const director = new HorrorAIDirector(rng);
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  setupNightRooms(engine);

  const player = engine.getPlayerSurvivor()!;
  const m = engine.monster!;

  // Place Player hiding quietly in the West Cursed Forest at a specific non-waypoint coordinate
  player.roomId = null;
  player.x = -312;
  player.y = 648;
  m.x = 360;
  m.y = 560;

  director.update(0.1, engine, m, {
    monsterAwareness: 'PATROL',
    monsterChaseTargetId: null,
    monsterSiegeRoomId: null,
    monsterSiegeActive: false,
    monsterRetreating: false,
    playerTargetCooldownT: 0,
  });

  const dir = director.getDirective();
  assert.equal(dir.playerRegion, 'WEST_FOREST');
  assert.equal(dir.playerHalfX, 'WEST');

  let sameOrAdjHits = 0;
  let lastId = -1;
  const samples = 40;
  for (let i = 0; i < samples; i++) {
    const wp = director.selectBiasedPatrolWaypoint(m.x, m.y, lastId);
    lastId = wp.id;

    // Strict Two-Brain Guarantee: waypoint MUST be a static curated patrol node, NEVER exact player coords
    assert.ok(
      DIRECTOR_PATROL_WAYPOINTS.some((p) => p.id === wp.id && p.x === wp.x && p.y === wp.y),
      'Director must only ever emit static curated patrol waypoints',
    );
    assert.ok(
      Math.hypot(wp.x - player.x, wp.y - player.y) > 40,
      'Director patrol waypoint must never leak exact player coordinates',
    );

    if (wp.region === dir.playerRegion || isRegionAdjacent(wp.region, dir.playerRegion)) {
      sameOrAdjHits++;
    }
  }

  const biasRatio = sameOrAdjHits / samples;
  assert.ok(
    biasRatio >= 0.7,
    `Expected >=70% of Build-Up/Peak patrol waypoints in/adjacent to Player region (got ${(biasRatio * 100).toFixed(1)}%)`,
  );

  // Also verify Brain 2 still respects strict vision cone + LOS (Player behind Monster in West Forest is NOT omnisciently chased!)
  const bots = new BotController(nav, makeDeterministicRng(99));
  m.x = -155;
  m.y = 780;
  player.x = -312;
  player.y = 520; // Outside Monster's initial south-facing vision cone & far away
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
  assert.equal(
    m.awarenessState,
    'PATROL',
    'Brain 2 must remain in PATROL until Player enters directional vision cone or makes local noise',
  );
});

test('Menace Gauge & 4-Stage Sawtooth Pacing: BUILD_UP -> SUSTAIN_PEAK -> PEAK_FADE -> BREATHER -> BUILD_UP with strictly capped 8-12s AI detour', () => {
  const director = new HorrorAIDirector(makeDeterministicRng(7));
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  setupNightRooms(engine);

  const player = engine.getPlayerSurvivor()!;
  const pRoom = engine.rooms[0];
  const m = engine.monster!;
  m.x = pRoom.door.outX;
  m.y = pRoom.door.outY;

  // Stage 1: Starts in BUILD_UP during NIGHT
  director.update(0.1, engine, m, {
    monsterAwareness: 'PATROL',
    monsterChaseTargetId: null,
    monsterSiegeRoomId: null,
    monsterSiegeActive: false,
    monsterRetreating: false,
    playerTargetCooldownT: 0,
  });
  assert.equal(director.getDirective().stage, 'BUILD_UP');
  const initialMenace = director.getDirective().menace;

  // Stage 1 -> Stage 2 (SUSTAIN_PEAK): Menace rises sharply under Player door siege & door damage
  for (let i = 0; i < 40; i++) {
    if (i % 10 === 0) {
      pRoom.doorHp = Math.max(100, pRoom.doorHp - 40);
    }
    director.update(0.1, engine, m, {
      monsterAwareness: 'PATROL',
      monsterChaseTargetId: null,
      monsterSiegeRoomId: pRoom.id,
      monsterSiegeActive: true,
      monsterRetreating: false,
      playerTargetCooldownT: 0,
    });
  }
  assert.ok(
    director.getDirective().menace > initialMenace + 20,
    `Menace must rise during door siege (before=${initialMenace}, after=${director.getDirective().menace})`,
  );
  assert.equal(director.getDirective().stage, 'SUSTAIN_PEAK');
  assert.equal(director.getDirective().surge, true);

  // Stage 2 -> Stage 3 (PEAK_FADE): Push menace to saturation / peak completion
  let enteredFade = false;
  for (let i = 0; i < 120; i++) {
    if (i % 8 === 0) {
      player.hp = Math.max(45, player.hp - 6);
    }
    director.update(0.1, engine, m, {
      monsterAwareness: 'CHASE',
      monsterChaseTargetId: player.id,
      monsterSiegeRoomId: null,
      monsterSiegeActive: false,
      monsterRetreating: false,
      playerTargetCooldownT: 0,
    });
    if (director.getDirective().stage === 'PEAK_FADE') {
      enteredFade = true;
      break;
    }
  }
  assert.equal(enteredFade, true, 'SUSTAIN_PEAK must transition into PEAK_FADE once pressure peaks');
  assert.equal(director.getDirective().aiDetourActive, true);
  assert.notEqual(
    director.getDirective().detourRoomId,
    pRoom.id,
    'PEAK_FADE detour target must be an AI Survivor room, never the Player room',
  );
  assert.ok(
    director.getDirective().detourRoomId !== null,
    'PEAK_FADE should assign an alive AI Survivor room to harass during detour',
  );

  // Stage 3 -> Stage 4 (BREATHER) -> Stage 1 (BUILD_UP): Measure exact total detour duration (must be 8-12s!)
  let sawBreather = false;
  let returnedToBuildUp = false;
  let detourDurationSec = 0;
  const menaceAtFadeStart = director.getDirective().menace;

  // Move monster away to AI room so Player menace drains cleanly
  m.x = engine.rooms[3].door.outX;
  m.y = engine.rooms[3].door.outY;

  for (let i = 0; i < 160; i++) {
    detourDurationSec += 0.1;
    director.update(0.1, engine, m, {
      monsterAwareness: 'PATROL',
      monsterChaseTargetId: null,
      monsterSiegeRoomId: director.getDirective().detourRoomId,
      monsterSiegeActive: false,
      monsterRetreating: false,
      playerTargetCooldownT: 0,
    });
    const st = director.getDirective().stage;
    if (st === 'BREATHER') sawBreather = true;
    if (st === 'BUILD_UP') {
      returnedToBuildUp = true;
      break;
    }
  }

  assert.equal(sawBreather, true, 'PEAK_FADE must transition through BREATHER before BUILD_UP');
  assert.equal(returnedToBuildUp, true, 'BREATHER must transition cleanly back to BUILD_UP');
  assert.ok(
    detourDurationSec >= DIRECTOR_MIN_DETOUR_SEC - 0.15 &&
      detourDurationSec <= DIRECTOR_MAX_DETOUR_SEC + 0.15,
    `Total AI Survivor detour (PEAK_FADE + BREATHER) must be capped within 8-12s (got ${detourDurationSec.toFixed(2)}s)`,
  );
  assert.ok(
    director.getDirective().menace < menaceAtFadeStart - 30,
    'Menace must meaningfully decay during PEAK_FADE + BREATHER',
  );
});

test('Strict Hell Zone Retreat Rule: NEVER retreats on light/medium chip damage; ONLY <30% HP with brief, capped stay that cannot stall', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav, makeDeterministicRng(21));
  setupNightRooms(engine);

  const m = engine.monster!;
  m.x = 360;
  m.y = 720;

  // 1. Light & moderate chip damage (85%, 60%, 35% HP) must NEVER trigger Hell Zone retreat!
  for (const pct of [0.85, 0.6, 0.35, 0.31]) {
    m.hp = Math.round(m.maxHp * pct);
    bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
    assert.equal(
      m.woundedEscapeActive,
      false,
      `Monster at ${Math.round(pct * 100)}% HP must NOT retreat to Hell Zone`,
    );
  }

  // 2. Genuinely wounded (<30% HP) triggers Wounded Escape toward bottom Hell Zone
  m.hp = Math.floor(m.maxHp * 0.24);
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
  assert.equal(m.woundedEscapeActive, true, 'Monster below 30% HP must enter Wounded Escape');

  // 3. Even if combat interrupts healing inside the Hell Zone, hard stay-time cap prevents stalling!
  m.x = 360;
  m.y = 1415;
  for (const d of engine.hellZone.demons) d.alive = false;

  let exitedRetreat = false;
  let elapsed = 0;
  for (let i = 0; i < 240; i++) {
    elapsed += 0.05;
    // Periodically poke combat timer to simulate a player interrupting regen
    if (i % 40 === 0) engine.hellZone.markMonsterCombat();
    bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
    engine.update(0.05);
    if (!m.woundedEscapeActive) {
      exitedRetreat = true;
      break;
    }
  }

  assert.equal(exitedRetreat, true, 'Monster must exit Hell Zone retreat once stay cap hits');
  assert.ok(
    elapsed <= HELL_ZONE_MAX_VISIT_STAY_SEC + 0.4,
    `Hell Zone stay must be strictly capped <= ${HELL_ZONE_MAX_VISIT_STAY_SEC}s even when interrupted (got ${elapsed.toFixed(2)}s)`,
  );
  assert.equal(
    engine.hellZone.canMonsterHealInHellZone(),
    false,
    'Hell Zone heal cooldown must lock after stay cap expires',
  );
});

test('Invisible Adaptive Difficulty (Subtle DDA): quietly tightens when breezing, eases & gently boosts crate loot odds when struggling, and NEVER exposes DDA in HUD', () => {
  const nav = new GridNav();

  // Case A: Player breezing (full HP, fortified room, high cash, zero recent threat)
  const breezyEngine = new GameEngine(new NullAudio(), nav);
  setupNightRooms(breezyEngine);
  breezyEngine.matchTimer = 140; // 70s elapsed
  const breezyPlayer = breezyEngine.getPlayerSurvivor()!;
  const breezyRoom = breezyEngine.rooms[0];
  breezyPlayer.hp = breezyPlayer.maxHp;
  breezyPlayer.cash = 280;
  breezyRoom.doorLv = 3;
  breezyRoom.doorHp = breezyRoom.doorMaxHp;
  breezyRoom.slots[0].building = {
    kind: 'turret',
    lv: 1,
    cd: 0,
    stun: 0,
    angle: 0,
    printT: 0,
    recoil: 0,
    buildAnim: 0,
    pulseAnim: 0,
    muzzleT: 0,
    beamT: 0,
    beamTx: 0,
    beamTy: 0,
  };
  breezyRoom.slots[1].building = { ...breezyRoom.slots[0].building };
  const breezyMonster = breezyEngine.monster!;
  breezyMonster.x = 360;
  breezyMonster.y = 1120; // Far away -> zero threat

  const breezyDir = new HorrorAIDirector(makeDeterministicRng(101));
  for (let i = 0; i < 280; i++) {
    breezyDir.update(0.1, breezyEngine, breezyMonster, {
      monsterAwareness: 'PATROL',
      monsterChaseTargetId: null,
      monsterSiegeRoomId: null,
      monsterSiegeActive: false,
      monsterRetreating: false,
      playerTargetCooldownT: 0,
    });
  }
  const breezyOut = breezyDir.getDirective();
  assert.ok(breezyOut.ddaScore > 0.25, `Breezing player should yield positive DDA score (got ${breezyOut.ddaScore})`);
  assert.ok(breezyOut.ddaAggressionOffset > 0, 'Breezing player should subtly tighten aggression cadence');
  assert.equal(breezyOut.lootLuck01, 0, 'Breezing player must receive zero mercy loot boost');

  // Case B: Player critically low & struggling (low HP, broken door, low cash, AI teammates down)
  const roughEngine = new GameEngine(new NullAudio(), nav);
  setupNightRooms(roughEngine);
  roughEngine.matchTimer = 130;
  const roughPlayer = roughEngine.getPlayerSurvivor()!;
  const roughRoom = roughEngine.rooms[0];
  roughPlayer.hp = Math.round(roughPlayer.maxHp * 0.28);
  roughPlayer.cash = 10;
  roughRoom.doorLv = 0;
  roughRoom.doorBroken = true;
  roughRoom.doorHp = 0;
  roughEngine.survivors[1].alive = false;
  roughEngine.survivors[2].alive = false;
  roughEngine.survivors[3].alive = false;
  const roughMonster = roughEngine.monster!;
  roughMonster.x = roughRoom.door.outX;
  roughMonster.y = roughRoom.door.outY;

  const roughDir = new HorrorAIDirector(makeDeterministicRng(102));
  for (let i = 0; i < 120; i++) {
    roughDir.update(0.1, roughEngine, roughMonster, {
      monsterAwareness: 'CHASE',
      monsterChaseTargetId: roughPlayer.id,
      monsterSiegeRoomId: null,
      monsterSiegeActive: false,
      monsterRetreating: false,
      playerTargetCooldownT: 0,
    });
  }
  const roughOut = roughDir.getDirective();
  assert.ok(roughOut.ddaScore < -0.35, `Struggling player should yield negative DDA score (got ${roughOut.ddaScore})`);
  assert.ok(roughOut.ddaAggressionOffset < 0, 'Struggling player should gently ease aggression cadence');
  assert.ok(roughOut.lootLuck01 > 0.25, `Struggling player should quietly receive subtle crate loot mercy luck (got ${roughOut.lootLuck01})`);

  // Verify subtle crate loot odds improvement with deterministic rolls
  const rngA = makeDeterministicRng(555);
  const rngB = makeDeterministicRng(555);
  let baseCash = 0;
  let baseEmeralds = 0;
  let luckyCash = 0;
  let luckyEmeralds = 0;
  for (let i = 0; i < 200; i++) {
    const a = rollForestCrateLoot('wooden', 1, rngA, 0);
    const b = rollForestCrateLoot('wooden', 1, rngB, roughOut.lootLuck01);
    baseCash += a.cash;
    baseEmeralds += a.emeralds;
    luckyCash += b.cash;
    luckyEmeralds += b.emeralds;
  }
  assert.ok(luckyCash > baseCash, 'Subtle DDA luck should gently raise average crate cash when struggling');
  assert.ok(luckyEmeralds > baseEmeralds, 'Subtle DDA luck should gently improve wooden crate Emerald odds when struggling');

  // Verify DDA & Menace are 100% invisible (never leaked into HudSnapshot)
  const hud = roughEngine.getHudSnapshot(null) as unknown as Record<string, unknown>;
  assert.equal('ddaScore' in hud, false);
  assert.equal('menace' in hud, false);
  assert.equal('directorLootLuck' in hud, false);
  assert.equal(classifyDirectorRegion(360, 180), 'MANSION_NORTH');
});
