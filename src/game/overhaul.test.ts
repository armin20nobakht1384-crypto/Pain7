import assert from 'node:assert/strict';
import test from 'node:test';
import { Config } from './config';
import {
  AI_MONSTER_BLOODLINES,
  DODGE_INPUT_BUFFER_SEC,
  DOOR_HITBOX_SAFETY_MARGIN,
  GameEngine,
  SHRINE_BOUNTY_CASH,
  SURVIVOR_BASE_SPEED,
  selectAiMonsterBloodline,
} from './engine';
import { GridNav } from './nav';
import {
  MAX_SHADOW_OVERLAY_ALPHA,
  MAX_VISION_RADIUS_PX,
  MIN_VISION_RADIUS_PX,
  computeVisibilityOverlayParams,
} from './renderer';
import {
  computeDuskNightFactor,
  computeSawtoothNightIntensity,
  getForestWing,
  isPointInForest,
  isPointInMansion,
} from './worldGeometry';
import type { AudioPort } from './types';

const silentAudio: AudioPort = {
  unlock: () => {},
  play: () => {},
  toggleMute: () => true,
  isMuted: () => true,
  setPaused: () => {},
  setPhaseAtmosphere: () => {},
  updateProximity: () => {},
};

function createTestEngine() {
  const nav = new GridNav();
  const engine = new GameEngine(silentAudio, nav);
  engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
  return engine;
}

test('Role Lock: player is always Survivor and Monster is 100% AI with valid Bloodline', () => {
  const nav = new GridNav();
  const engine = new GameEngine(silentAudio, nav);

  // Even if caller passes 'monster' and a monster-player roster, engine locks player to survivor
  engine.startMatch('monster', GameEngine.buildRoster('monster'));

  assert.equal(engine.playerRole, 'survivor');
  assert.ok(engine.monster, 'AI Monster must exist');
  assert.equal(engine.monster.isPlayer, false, 'Monster must never be player-controlled');

  const pSurv = engine.getPlayerSurvivor();
  assert.ok(pSurv, 'Human player must always control a Survivor');
  assert.equal(pSurv.isPlayer, true);

  assert.ok(
    AI_MONSTER_BLOODLINES.includes(engine.monsterRaceEngine.raceId),
    `Expected AI Monster bloodline in ${AI_MONSTER_BLOODLINES.join(', ')}, got ${engine.monsterRaceEngine.raceId}`,
  );

  // Deterministic bloodline selector covers all 3 Bloodlines
  assert.equal(selectAiMonsterBloodline(() => 0.05), 'blood_lycan');
  assert.equal(selectAiMonsterBloodline(() => 0.5), 'blood_weaver');
  assert.equal(selectAiMonsterBloodline(() => 0.95), 'doppelganger');
});

test('Visibility Safeguard: Night and Blackout overlays guarantee 80-110px personal vision radius and <=88% alpha', () => {
  // PREP / DAY without blackout -> inactive
  const dayParams = computeVisibilityOverlayParams(false, false, false, 1.0, 0);
  assert.equal(dayParams.active, false);

  // Check across zoom levels, time ticks, Night Owl perk, and both NIGHT and BLACKOUT modes
  for (const isBlackout of [false, true]) {
    for (const hasNightOwl of [false, true]) {
      for (const zoom of [0.7, 1.0, 1.25]) {
        for (const t of [0, 1.3, 4.7, 9.2]) {
          const vis = computeVisibilityOverlayParams(isBlackout, true, hasNightOwl, zoom, t);
          assert.equal(vis.active, true);
          assert.ok(
            vis.outerRadius >= MIN_VISION_RADIUS_PX && vis.outerRadius <= MAX_VISION_RADIUS_PX,
            `outerRadius ${vis.outerRadius} must stay within [${MIN_VISION_RADIUS_PX}, ${MAX_VISION_RADIUS_PX}]`,
          );
          assert.ok(
            vis.maxAlpha <= MAX_SHADOW_OVERLAY_ALPHA,
            `maxAlpha ${vis.maxAlpha} must never exceed ${MAX_SHADOW_OVERLAY_ALPHA}`,
          );
          assert.ok(vis.innerRadius < vis.outerRadius, 'Gradient must feather softly from inner to outer radius');
        }
      }
    }
  }
});

test('Door Hitboxes: all 6 rooms (including bottom Rooms 4 & 5) remain tappable, upgradable, and attackable with +15px margin', () => {
  assert.equal(DOOR_HITBOX_SAFETY_MARGIN, 15);
  const engine = createTestEngine();
  assert.equal(engine.rooms.length, 6, 'Mansion must contain 6 distinct Survivor Rooms');
  const player = engine.getPlayerSurvivor()!;

  // 1. Unclaimed player can tap directly on bottom two doors (Rooms 4 & 5) including +12px safety margin
  for (const roomId of [4, 5] as const) {
    const rm = engine.rooms[roomId];
    player.roomId = null;
    rm.ownerId = null;
    const tapClaim = engine.handleSurvivorTap(rm.door.x + 20 + 12, rm.door.y + 40 + 10);
    assert.equal(tapClaim.claimedRoom, true, `Tapping Room ${roomId} door edge (+margin) should walk to claim room`);
  }

  // 2. Owned player can tap top, center, bottom, and +12px outside margin of ALL 6 doors in PREP, NIGHT, and DAY
  for (const phase of ['PREP', 'NIGHT', 'DAY'] as const) {
    engine.phase = phase;
    for (const roomId of [0, 1, 2, 3, 4, 5] as const) {
      const rm = engine.rooms[roomId];
      player.roomId = roomId;
      rm.ownerId = player.id;
      player.cash = 500;
      rm.doorBroken = false;

      const testPoints = [
        { x: rm.door.x, y: rm.door.y },
        { x: rm.door.x, y: rm.door.y - 40 - 12 },
        { x: rm.door.x, y: rm.door.y + 40 + 12 },
        { x: rm.door.x + 20 + 12, y: rm.door.y + 32 },
        { x: rm.door.x - 20 - 12, y: rm.door.y - 32 },
      ];

      for (const pt of testPoints) {
        const res = engine.handleSurvivorTap(pt.x, pt.y);
        assert.deepEqual(
          res.drawerTarget,
          { type: 'door' },
          `Room ${roomId} door tap at (${pt.x}, ${pt.y}) during ${phase} must open door drawer`,
        );
      }

      const prevLv = rm.doorLv;
      if (prevLv < Config.DOORS.length - 1) {
        engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
        assert.equal(rm.doorLv, prevLv + 1, `Room ${roomId} door should upgrade cleanly during ${phase}`);
      }
    }
  }

  // 3. AI Monster can attack bottom two doors (Rooms 4 & 5) even when positioned near door corner (+margin)
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;
  const m = engine.monster!;

  for (const roomId of [4, 5] as const) {
    const rm = engine.rooms[roomId];
    rm.doorBroken = false;
    rm.doorHp = 300;
    rm.doorMaxHp = 300;
    m.x = rm.door.outX;
    m.y = rm.door.y + 38;
    m.atkCd = 0;
    m.atkPhase = 'idle';
    m.atkPhaseT = 0;

    for (let i = 0; i < 12; i++) {
      engine.update(0.04);
    }
    assert.ok(
      rm.doorHp < 300,
      `Monster attacking bottom Room ${roomId} door near corner must deal damage (hp=${rm.doorHp})`,
    );
  }
});

test('Pacing & Physics Softening: 15-20% slower speeds, smooth ease-out player damping, and intact Hell Zone', () => {
  // Verify ~15-20% speed reductions compared to original baselines (172, 164, 66)
  assert.ok(SURVIVOR_BASE_SPEED >= 137 && SURVIVOR_BASE_SPEED <= 147, `SURVIVOR_BASE_SPEED=${SURVIVOR_BASE_SPEED}`);
  assert.ok(Config.MONSTERS[0].spd >= 131 && Config.MONSTERS[0].spd <= 140, `Monster Lv1 spd=${Config.MONSTERS[0].spd}`);
  assert.ok(Config.WOODS_ZOMBIE_SPD >= 52 && Config.WOODS_ZOMBIE_SPD <= 57, `Woods zombie spd=${Config.WOODS_ZOMBIE_SPD}`);

  const engine = createTestEngine();
  const player = engine.getPlayerSurvivor()!;
  assert.equal(player.speed, SURVIVOR_BASE_SPEED);

  // Smooth ease-in when moving right
  engine.dispatch(player.id, { type: 'moveVec', dx: 1, dy: 0 });
  engine.update(0.03);
  const earlyVel = player.moveVelX ?? 0;
  assert.ok(earlyVel > 10 && earlyVel < SURVIVOR_BASE_SPEED, `Expected smooth ramp-up, got ${earlyVel}`);

  // Reach cruise speed
  for (let i = 0; i < 15; i++) engine.update(0.04);
  const cruiseVel = player.moveVelX ?? 0;
  assert.ok(cruiseVel > SURVIVOR_BASE_SPEED * 0.9, `Expected cruise speed near ${SURVIVOR_BASE_SPEED}, got ${cruiseVel}`);

  // Release joystick -> high-friction ease-out to zero (no endless sliding)
  engine.dispatch(player.id, { type: 'moveVec', dx: 0, dy: 0 });
  engine.update(0.05);
  const brakingVel = player.moveVelX ?? 0;
  assert.ok(brakingVel < cruiseVel * 0.65, `Expected crisp ease-out braking, got ${brakingVel} vs ${cruiseVel}`);

  for (let i = 0; i < 10; i++) engine.update(0.04);
  assert.equal(player.moveVelX, 0, 'Player velocity should come to a full damped stop cleanly');

  // Verify Hell Zone remains completely intact below the mansion
  assert.ok(engine.hellZone.bounds.minY >= Config.WORLD_H, 'Hell Zone must remain intact below mansion');
  assert.ok(engine.hellZone.bounds.maxY > engine.hellZone.bounds.minY + 200, 'Hell Zone arena height must remain intact');
});

test('True Free-Roam Forest: PREP->NIGHT never teleports player to bed and never triggers auto-blackout', () => {
  const engine = createTestEngine();
  const player = engine.getPlayerSurvivor()!;
  // Place unclaimed player deep in the West Forest Wing (Bramble Hollow)
  player.roomId = null;
  player.x = -260;
  player.y = 620;
  assert.equal(isPointInForest(player.x, player.y), true);
  assert.equal(getForestWing(player.x, player.y), 'west');

  // Step across PREP -> NIGHT boundary
  engine.phase = 'PREP';
  engine.phaseTimer = 0.05;
  for (let i = 0; i < 10; i++) {
    engine.update(0.04);
  }

  assert.equal(engine.phase, 'NIGHT', 'Phase must transition smoothly to NIGHT');
  assert.equal(isPointInForest(player.x, player.y), true, 'Player must remain in the forest with ZERO forced teleport');
  assert.ok(Math.hypot(player.x - -260, player.y - 620) < 25, 'Player position must stay intact across nightfall');
  assert.equal(player.roomId, null, 'Player must not be force-assigned a room on nightfall');
  assert.equal(engine.monster?.blackoutT ?? 0, 0, 'AI Monster must NOT auto-spam sudden blackout at nightfall');
});

test('3-Sided Forest World & Multi-Gate Nav: North, West, and East wings route cleanly around Mansion', () => {
  const engine = createTestEngine();
  const nav = engine.nav;
  const player = engine.getPlayerSurvivor()!;

  // Verify 3-sided geometry classification
  assert.equal(getForestWing(360, -240), 'north');
  assert.equal(getForestWing(-240, 560), 'west');
  assert.equal(getForestWing(980, 560), 'east');
  assert.equal(isPointInMansion(360, 640), true);
  assert.equal(isPointInForest(360, 1400), false, 'South Hell Zone must NOT be treated as forest');

  // Path from Mansion center to West Forest must pass through West Gate corridor
  const toWest = nav.findPath(Config.CENTER_X, Config.CENTER_Y, -240, 820, engine.rooms, player, false);
  assert.ok(toWest.length >= 2, 'Path from Mansion to West Wing must succeed');
  assert.ok(toWest.some((p) => p.x < 0), 'Path must cross cleanly into West Forest');

  // Path from Mansion center to East Forest must pass through East Gate corridor
  const toEast = nav.findPath(Config.CENTER_X, Config.CENTER_Y, 980, 820, engine.rooms, player, false);
  assert.ok(toEast.length >= 2, 'Path from Mansion to East Wing must succeed');
  assert.ok(toEast.some((p) => p.x > Config.WORLD_W), 'Path must cross cleanly into East Forest');

  // Forest loot, crates, emeralds, and shrines span all 3 wings
  assert.equal(engine.forestShrines.length, 3, 'Must spawn 3 Forest Warding Shrines (North, West, East)');
  const wings = new Set(engine.forestShrines.map((sh) => sh.wing));
  assert.deepEqual([...wings].sort(), ['east', 'north', 'west']);
});

test('Smooth Dusk Lighting, Sawtooth Pacing, 120ms Dodge Buffering, Noise Ripples & Warding Shrines', () => {
  // 1. Smooth dusk ramp (0 far from nightfall -> ramps over last 6s -> 1.0 during NIGHT)
  assert.equal(computeDuskNightFactor('PREP', 12), 0);
  const midDusk = computeDuskNightFactor('PREP', 3);
  assert.ok(midDusk > 0.2 && midDusk < 0.7, `Expected smooth mid-dusk factor, got ${midDusk}`);
  assert.equal(computeDuskNightFactor('NIGHT', 20), 1);

  // 2. Sawtooth Night pacing alternates surge and breather
  const surge = computeSawtoothNightIntensity(3, 1);
  const breather = computeSawtoothNightIntensity(11, 1);
  assert.equal(surge.surge, true);
  assert.equal(breather.surge, false);
  assert.ok(surge.speedMult > breather.speedMult, 'Surge speedMult must exceed breather speedMult');

  // 3. 120ms Dodge Input Buffering auto-triggers dodge as soon as cooldown expires
  const engine = createTestEngine();
  const player = engine.getPlayerSurvivor()!;
  player.dodgeCd = 0.06; // slightly shorter than DODGE_INPUT_BUFFER_SEC (0.12s)
  engine.dispatch(player.id, { type: 'dodge' });
  assert.equal(player.dodgeBufferT, DODGE_INPUT_BUFFER_SEC, 'Early dodge tap must buffer cleanly');
  for (let i = 0; i < 4; i++) engine.update(0.03);
  assert.ok((player.dodgeT ?? 0) > 0, 'Buffered dodge must fire automatically once cooldown finishes');

  // 4. Forest Warding Brazier Shrine channeling ignites, awards bounty + speed surge + noise ripple
  const shrine = engine.forestShrines[0];
  const cashBefore = player.cash;
  player.dodgeT = 0;
  player.moveVelX = 0;
  player.moveVelY = 0;
  player.x = shrine.x;
  player.y = shrine.y;
  player.vx = 0;
  player.vy = 0;
  player.path = [];
  for (let i = 0; i < 40; i++) engine.update(0.04); // 1.6s > 1.2s channelDur
  assert.ok(shrine.litT > 0, 'Channeling near Warding Shrine must ignite sanctuary light');
  assert.ok(player.cash >= cashBefore + SHRINE_BOUNTY_CASH, 'Igniting Warding Shrine must award bounty cash');
  assert.ok((player.wardSpeedT ?? 0) > 0, 'Igniting Warding Shrine must grant Ward Speed Surge');
  assert.ok(engine.noiseRipples.length > 0, 'Igniting Warding Shrine must emit an acoustic beacon ripple');
});

test('Room Turrets: freely defend closed doors across all 6 rooms while strictly enforcing cross-room wall occlusion', () => {
  const engine = createTestEngine();
  const player = engine.getPlayerSurvivor()!;
  const m = engine.monster!;

  // 1. Across ALL 6 rooms, a turret behind an INTACT (closed) door MUST detect, fire across the doorway,
  //    and deal damage to a Monster attacking or standing outside that door (straight-on, AI stop, max reach, corner).
  for (let roomId = 0; roomId < 6; roomId++) {
    const rm = engine.rooms[roomId];
    for (const r of engine.rooms) {
      r.ownerId = null;
      r.doorBroken = false;
      for (const sl of r.slots) sl.building = null;
    }
    rm.ownerId = player.id;
    rm.doorBroken = false;
    rm.doorHp = 5000;
    rm.doorMaxHp = 5000;
    player.roomId = roomId;
    player.x = rm.bed.x;
    player.y = rm.bed.y;
    player.gunLv = 0; // Ensure ONLY the turret can deal damage
    player.cash = 0;
    engine.phase = 'NIGHT';
    engine.phaseTimer = Config.NIGHT_TIME;
    engine.projectiles = [];

    // Place a Lv.1 Auto Turret in a back-row slot (slot 4 for top/mid, slot 0 for bottom) to test full room reach
    const slotIdx = roomId >= 4 ? 0 : 4;
    rm.slots[slotIdx].building = {
      kind: 'turret',
      lv: 0,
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

    const outSign = rm.side === 'left' ? 1 : -1;
    const doorOuterX = rm.door.x + outSign * 20;
    const positions = [
      { label: 'door-exterior', x: rm.door.outX, y: rm.door.outY },
      { label: 'ai-stop-47px', x: doorOuterX + outSign * 47, y: rm.door.y },
      { label: 'max-melee-72px', x: doorOuterX + outSign * 72, y: rm.door.y },
      { label: 'angled-corner', x: doorOuterX + outSign * 30, y: rm.door.y + 68 },
    ];

    for (const pos of positions) {
      engine.projectiles = [];
      m.hp = m.maxHp;
      m.x = pos.x;
      m.y = pos.y;
      m.vx = 0;
      m.vy = 0;
      m.atkCd = 99;
      m.atkPhase = 'idle';
      m.dodgeIframeT = 0;
      m.phantomStepT = 0;
      rm.slots[slotIdx].building!.cd = 0;
      rm.slots[slotIdx].building!.lockT = 0;

      const dmgBefore = engine.stats.dmg;
      let sawTurretProjectile = false;
      for (let step = 0; step < 30; step++) {
        engine.update(0.04);
        if (engine.projectiles.some((p) => p.source === 'turret' && p.sourceRoomId === roomId)) {
          sawTurretProjectile = true;
        }
      }
      assert.equal(rm.doorBroken, false, `Room ${roomId} door must still be closed`);
      assert.ok(
        sawTurretProjectile,
        `Room ${roomId} turret must visibly fire projectiles across closed door at ${pos.label} (${pos.x}, ${pos.y})`,
      );
      assert.ok(
        engine.stats.dmg > dmgBefore,
        `Room ${roomId} turret must register damage on Monster behind closed door at ${pos.label} (${pos.x}, ${pos.y}); dmgDelta=${engine.stats.dmg - dmgBefore}`,
      );
      const inCenterSanctuary =
        Math.hypot(pos.x - Config.CENTER_X, pos.y - Config.CENTER_Y) <= Config.CIRCLE_R + 12;
      if (!inCenterSanctuary) {
        assert.ok(
          m.hp < m.maxHp,
          `Room ${roomId} turret must reduce Monster HP behind closed door at ${pos.label} (${pos.x}, ${pos.y}); hp=${m.hp}/${m.maxHp}`,
        );
      }
    }
  }

  // 2. Raid Zombie attacking a closed door MUST also be targeted and damaged by the room's turret across all 6 rooms
  for (let roomId = 0; roomId < 6; roomId++) {
    const rm = engine.rooms[roomId];
    for (const r of engine.rooms) {
      r.ownerId = null;
      r.doorBroken = false;
      for (const sl of r.slots) sl.building = null;
    }
    rm.ownerId = player.id;
    rm.doorBroken = false;
    rm.doorHp = 5000;
    rm.doorMaxHp = 5000;
    player.roomId = roomId;
    player.x = rm.bed.x;
    player.y = rm.bed.y;
    player.gunLv = 0;
    engine.phase = 'DAY';
    engine.phaseTimer = Config.DAY_TIME;
    m.x = Config.CENTER_X;
    m.y = Config.CENTER_Y;
    engine.projectiles = [];

    rm.slots[1].building = {
      kind: 'turret',
      lv: 0,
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

    const outSign = rm.side === 'left' ? 1 : -1;
    const doorOuterX = rm.door.x + outSign * 20;
    const zId = 9000 + roomId;
    const z = {
      id: zId,
      x: doorOuterX + outSign * 50,
      y: rm.door.y - 34,
      radius: 13,
      hp: 120,
      maxHp: 120,
      speed: 0,
      dmg: 10,
      atkCd: 99,
      hitT: 0,
      facing: (rm.side === 'left' ? -1 : 1) as 1 | -1,
      walkPhase: 0,
      homeX: doorOuterX + outSign * 50,
      homeY: rm.door.y - 34,
      alive: true,
    };
    engine.zombies = [z];
    engine.raidZombies.clear();
    engine.raidZombies.set(zId, {
      targetRoomId: roomId,
      path: [],
      pathIdx: 0,
      repathCd: 99,
      attackingDoor: true,
      daySpawned: 3,
    });

    for (let step = 0; step < 30; step++) {
      engine.update(0.04);
    }
    assert.equal(rm.doorBroken, false, `Room ${roomId} door must stay closed during zombie test`);
    assert.ok(
      z.hp < 120,
      `Room ${roomId} turret must hit Raid Zombie attacking closed door; zombie hp=${z.hp}/120`,
    );
  }

  // 3. Strict Cross-Room & Cross-Hallway Occlusion:
  //    Room 0 turret MUST NEVER target or damage a Monster attacking Room 1 (opposite), Room 2 (below),
  //    inside Room 2 (behind shared solid wall), or resting at the Center Summoning Circle.
  for (const r of engine.rooms) {
    r.ownerId = null;
    r.doorBroken = false;
    for (const sl of r.slots) sl.building = null;
  }
  const rm0 = engine.rooms[0];
  const rm1 = engine.rooms[1];
  const rm2 = engine.rooms[2];
  rm0.ownerId = player.id;
  player.roomId = 0;
  player.x = rm0.bed.x;
  player.y = rm0.bed.y;
  player.gunLv = 0;
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;
  engine.zombies = [];
  engine.raidZombies.clear();

  rm0.slots[3].building = {
    kind: 'turret',
    lv: 2,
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

  const occludedTargets = [
    { label: 'opposite-room-1-door', x: rm1.door.outX, y: rm1.door.outY },
    { label: 'opposite-room-1-outer-reach', x: rm1.door.x - 20 - 68, y: rm1.door.y },
    { label: 'adjacent-room-2-door', x: rm2.door.outX, y: rm2.door.outY },
    { label: 'inside-room-2-through-wall', x: rm2.x + 120, y: rm2.y + 40 },
    { label: 'center-summoning-circle', x: Config.CENTER_X, y: Config.CENTER_Y },
    { label: 'solid-corridor-wall-far-above-door', x: 295, y: 80 },
  ];

  for (const pt of occludedTargets) {
    engine.projectiles = [];
    m.hp = m.maxHp;
    m.x = pt.x;
    m.y = pt.y;
    m.atkCd = 99;
    m.atkPhase = 'idle';
    rm0.slots[3].building!.cd = 0;
    rm0.slots[3].building!.lockT = 0;
    rm0.slots[3].building!.lockActive = false;

    for (let step = 0; step < 25; step++) {
      engine.update(0.04);
    }
    assert.equal(
      rm0.slots[3].building!.lockActive,
      false,
      `Room 0 turret must NOT lock onto ${pt.label} (${pt.x}, ${pt.y})`,
    );
    assert.equal(
      m.hp,
      m.maxHp,
      `Room 0 turret must NOT deal cross-room/wall damage to ${pt.label} (${pt.x}, ${pt.y})`,
    );
  }
});

test('Auto vs Manual Fire Mode: default auto-fire, manual tap + press-and-hold firing, and aim-assist / facing fallback', () => {
  const engine = createTestEngine();
  const player = engine.getPlayerSurvivor()!;
  const m = engine.monster!;

  player.gunLv = 1;
  player.shootCd = 0;
  player.x = 360;
  player.y = -200;
  engine.phase = 'DAY';
  engine.phaseTimer = Config.DAY_TIME;

  // 1. Default mode is AUTO and reflects in HUD snapshot
  assert.equal(engine.getHudSnapshot(null).survivor?.autoFire, true);

  // Place a Woodland Zombie in range -> AUTO mode fires automatically
  const z = engine.zombies.find((zz) => zz.alive)!;
  z.hp = 100;
  z.x = 360;
  z.y = -270;
  engine.projectiles = [];
  engine.update(0.04);
  assert.ok(
    engine.projectiles.some((p) => p.source === 'shotgun'),
    'AUTO mode must fire automatically at nearby threats',
  );

  // 2. Switch to MANUAL -> auto-fire stops even with target in range
  engine.dispatch(player.id, { type: 'setFireMode', autoFire: false });
  assert.equal(engine.getHudSnapshot(null).survivor?.autoFire, false);
  engine.projectiles = [];
  player.shootCd = 0;
  z.x = 360;
  z.y = -270;
  for (let i = 0; i < 6; i++) {
    engine.update(0.04);
  }
  assert.equal(
    engine.projectiles.filter((p) => p.source === 'shotgun').length,
    0,
    'MANUAL mode must NOT auto-fire without player press or hold',
  );

  // 3. Single tap in MANUAL mode fires aim-assisted shot when threat is in range
  const zHpBefore = z.hp;
  engine.dispatch(player.id, { type: 'fireShotgun' });
  assert.equal(
    engine.projectiles.filter((p) => p.source === 'shotgun').length,
    Config.SHOTGUN_PELLETS,
    'Single manual tap must fire immediately',
  );
  for (let i = 0; i < 10; i++) engine.update(0.04);
  assert.ok(z.hp < zHpBefore, 'Manual aim-assisted shot must damage target in range');

  // 4. Press-and-hold in MANUAL mode fires continuously on cooldown in facing direction when no enemy/target is nearby
  for (const zz of engine.zombies) zz.alive = false;
  for (const other of engine.survivors) {
    if (!other.isPlayer) {
      other.x = 40;
      other.y = 1100;
    }
  }
  m.x = 360;
  m.y = 1100;
  player.x = 360;
  player.y = 400;
  player.shootCd = 0;
  // Steer straight up (angle = -PI/2) so facing-direction fallback fires north
  engine.dispatch(player.id, { type: 'moveVec', dx: 0, dy: -1 });
  engine.dispatch(player.id, { type: 'setManualFireHeld', held: true });

  // Fire cycle 1
  engine.update(0.04);
  const wave1Pellets = engine.projectiles.filter((p) => p.source === 'shotgun');
  assert.equal(
    wave1Pellets.length,
    Config.SHOTGUN_PELLETS,
    'Press-and-hold must fire in facing direction even with no threat in range',
  );
  assert.ok(
    wave1Pellets.every((p) => p.ty < p.y),
    'Facing-direction free-aim must follow active north movement vector',
  );

  // Advance past cooldown -> fires cycle 2 automatically while held
  engine.projectiles = [];
  for (let i = 0; i < 34; i++) {
    engine.update(0.04);
  }
  assert.ok(
    player.shootCd > 0 || engine.projectiles.some((p) => p.source === 'shotgun'),
    'Continuous hold must trigger subsequent shots as cooldown finishes',
  );

  // Release hold -> stops firing once cooldown clears
  engine.dispatch(player.id, { type: 'setManualFireHeld', held: false });
  player.shootCd = 0;
  engine.projectiles = [];
  for (let i = 0; i < 6; i++) engine.update(0.04);
  assert.equal(
    engine.projectiles.filter((p) => p.source === 'shotgun').length,
    0,
    'Releasing hold must immediately stop manual firing',
  );
});



