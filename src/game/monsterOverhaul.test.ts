import test from 'node:test';
import assert from 'node:assert/strict';
import { NullAudio } from './audio';
import { BotController } from './bots';
import { Config, computeAccountLevelMonsterScaling } from './config';
import { GameEngine } from './engine';
import { GridNav } from './nav';
import { accountStorageService } from '../services/accountStorage';
import {
  HELL_ZONE_HEAL_COOLDOWN_SEC,
  HELL_ZONE_MAX_HEAL_PER_VISIT_PCT,
  HELL_ZONE_MONSTER_REGEN_PCT,
} from '../monster/hellZone';

function setProfileLevel(level: number): () => void {
  const original = accountStorageService.getProfile();
  accountStorageService.saveProfile({ ...original, level });
  return () => accountStorageService.saveProfile(original);
}

test('Pillar 1: Player-Level Monster Scaling (Lv.1-4 killable -> Lv.5-10 ramp -> Lv.30 apex) & zero early turret DR wall', () => {
  const s1 = computeAccountLevelMonsterScaling(1);
  const s4 = computeAccountLevelMonsterScaling(4);
  const s10 = computeAccountLevelMonsterScaling(10);
  const s30 = computeAccountLevelMonsterScaling(30);

  // Monotonically increasing scaling from Lv.1 to Lv.30
  assert.ok(s1.hpMult < s4.hpMult && s4.hpMult < s10.hpMult && s10.hpMult < s30.hpMult);
  assert.ok(s1.dmgMult < s4.dmgMult && s4.dmgMult < s10.dmgMult && s10.dmgMult < s30.dmgMult);
  assert.ok(s1.aggressionMult < s10.aggressionMult && s10.aggressionMult < s30.aggressionMult);

  // Early accounts (Lv.1-4) face zero hidden turret DR wall
  assert.equal(s1.turretDamageTakenMult, 1.0);
  assert.equal(s4.turretDamageTakenMult, 1.0);
  assert.equal(s1.siegeArmorDr, 0);

  // Live engine verification at Lv.1 vs Lv.15 vs Lv.30
  let restore = setProfileLevel(1);
  try {
    const engineLv1 = new GameEngine(new NullAudio(), new GridNav());
    engineLv1.startMatch('survivor', GameEngine.buildRoster('survivor'));
    const m1 = engineLv1.monster!;
    assert.ok(m1.maxHp >= 330 && m1.maxHp <= 400, `Lv.1 Monster HP (${m1.maxHp}) must be fair & killable`);
    // Turret damage deals 100% honest damage at Lv.1
    const dealt = engineLv1.applyDamageToMonster(50, true, { fromTurretOrGun: true });
    assert.equal(dealt, 50, 'Lv.1 account turrets must deal full honest damage with zero hidden DR');
  } finally {
    restore();
  }

  restore = setProfileLevel(30);
  try {
    const engineLv30 = new GameEngine(new NullAudio(), new GridNav());
    engineLv30.startMatch('survivor', GameEngine.buildRoster('survivor'));
    const m30 = engineLv30.monster!;
    assert.ok(m30.maxHp > 1000, `Lv.30 endgame Monster HP (${m30.maxHp}) must scale to apex threat`);
    assert.ok(m30.dmg > Config.MONSTERS[0].dmg * 1.35, 'Lv.30 Monster damage must scale sharply');
  } finally {
    restore();
  }
});

test('Pillar 1b: Hell Zone healing is visibly gradual, capped per visit, and enforces mandatory cooldown', () => {
  const restore = setProfileLevel(10);
  try {
    const engine = new GameEngine(new NullAudio(), new GridNav());
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
    engine.phase = 'NIGHT';

    const m = engine.monster!;
    // Place monster safely inside bottom Hell Zone far from demons
    m.x = 360;
    m.y = 1420;
    for (const d of engine.hellZone.demons) d.alive = false;
    m.hp = Math.round(m.maxHp * 0.2);
    const startHp = m.hp;

    // Advance out-of-combat delay (3.1s) + 1.0s of gradual healing
    for (let i = 0; i < 82; i++) {
      engine.update(0.05);
    }
    const afterOneSecHeal = m.hp;
    assert.ok(afterOneSecHeal > startHp, 'Monster should gradually heal inside Hell Zone after out-of-combat delay');
    assert.ok(
      afterOneSecHeal - startHp < m.maxHp * 0.12,
      `Healing must be visibly gradual (${HELL_ZONE_MONSTER_REGEN_PCT * 100}%/s), not instant refill`,
    );

    // Continue healing until visit cap triggers mandatory cooldown
    for (let i = 0; i < 400; i++) {
      engine.update(0.05);
    }
    assert.ok(
      m.hp <= startHp + m.maxHp * (HELL_ZONE_MAX_HEAL_PER_VISIT_PCT + 0.02),
      'Per-visit Hell Zone cap must stop Monster from full-healing in a single retreat',
    );
    assert.ok(
      engine.hellZone.monsterHealCooldownT > HELL_ZONE_HEAL_COOLDOWN_SEC * 0.3,
      'Mandatory Hell Zone heal cooldown must engage once visit cap is reached',
    );
    assert.equal(engine.hellZone.canMonsterHealInHellZone(), false);

    // Further waiting while cooldown is active must NOT heal
    const lockedHp = m.hp;
    for (let i = 0; i < 40; i++) {
      engine.update(0.05);
    }
    assert.equal(m.hp, lockedHp, 'Monster must NOT heal in Hell Zone while cooldown is active');
  } finally {
    restore();
  }
});

test('Pillar 2: 60/40 Pressure Balance & Player-Target Cooldown forces AI room visits after pressuring Player door', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  // Deterministic RNG = 0.2 (< 0.60 so when off cooldown Monster chooses Player room)
  const bots = new BotController(nav, () => 0.2);

  engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
  engine.phase = 'NIGHT';

  // Assign rooms 0 (Player), 1, 2, 3 (AI)
  for (let i = 0; i < engine.survivors.length; i++) {
    const s = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = s.id;
    s.roomId = rm.id;
    s.x = rm.bed.x;
    s.y = rm.bed.y;
    rm.doorLv = 2;
    rm.doorMaxHp = 720;
    rm.doorHp = 720;
  }

  const m = engine.monster!;
  // Start outside Player's Room 0 door
  m.x = engine.rooms[0].door.outX;
  m.y = engine.rooms[0].door.outY;

  // Step 1: Off cooldown with rng 0.2 (< 0.60) -> Monster targets Player Room 0
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));

  // Step 2: Repel Monster with >24% HP turret damage -> triggers Player-Target Cooldown
  m.hp = Math.round(m.maxHp * 0.65);
  bots.update(0.56, engine, (id, cmd) => engine.dispatch(id, cmd));
  assert.ok(
    (m.playerTargetCooldownT ?? 0) >= 18,
    `Expected Player-Target Cooldown >= 18s, got ${m.playerTargetCooldownT}`,
  );

  // Step 3: Even after patrol leg finishes, while Player-Target Cooldown is active Monster MUST NOT camp Player's Room 0
  // Advance past patrol leg (~5.5s) while cooldown (~18-26s) is still active
  for (let i = 0; i < 120; i++) {
    bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
    engine.update(0.05);
  }
  assert.ok((m.playerTargetCooldownT ?? 0) > 5, 'Player-Target Cooldown should still be active');
  const distToPlayerDoor = Math.hypot(m.x - engine.rooms[0].door.outX, m.y - engine.rooms[0].door.outY);
  assert.ok(
    distToPlayerDoor > 45,
    `Monster must rotate away from Player door during cooldown (dist=${distToPlayerDoor.toFixed(1)}px)`,
  );
});

test('Pillar 3: True Vision Cone LOS (walls & forest trees block sight), last-seen drop-back, and Approximate Sound Investigation', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav, () => 0.35);

  engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
  engine.phase = 'NIGHT';

  // Put AI survivors safely inside rooms
  for (let i = 1; i < engine.survivors.length; i++) {
    const s = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = s.id;
    s.roomId = rm.id;
    s.x = rm.bed.x;
    s.y = rm.bed.y;
  }

  const player = engine.getPlayerSurvivor()!;
  const m = engine.monster!;

  // 1. Mansion wall occlusion test: Monster in corridor (360, 200), Player behind solid wall inside Room 0 (120, 200)
  m.x = 360;
  m.y = 200;
  assert.equal(
    nav.hasLineOfSight(360, 200, 120, 200, engine.rooms),
    false,
    'Solid mansion wall / closed door must block line-of-sight',
  );

  // 2. Forest tree trunk occlusion test
  const sampleTree = engine.woodsTrees[0];
  assert.equal(
    nav.hasLineOfSight(
      sampleTree.x - sampleTree.r - 30,
      sampleTree.y,
      sampleTree.x + sampleTree.r + 30,
      sampleTree.y,
      engine.rooms,
    ),
    false,
    'Forest tree trunk must block line-of-sight',
  );

  // 3. Survivor BEHIND the Monster (outside directional cone, beyond 44px body bump) -> NOT spotted!
  m.x = 360;
  m.y = 600;
  player.roomId = null;
  player.x = 360;
  player.y = 480; // 120px North while Monster faces South (+PI/2)
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
  assert.equal(m.awarenessState, 'PATROL', 'Survivor behind Monster vision cone must stay undetected');

  // 4. Local Sound Ripple triggers INVESTIGATE (?) toward an APPROXIMATE offset area (never exact player GPS!)
  engine.emitNoiseRipple(360, 480, 260, '#fbbf24', player.id);
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
  assert.equal(m.awarenessState, 'INVESTIGATE', 'Local sound ripple within hearing radius must trigger INVESTIGATE (?)');
  assert.ok(m.investigateX !== undefined && m.investigateY !== undefined);
  const offsetDist = Math.hypot((m.investigateX ?? 0) - 360, (m.investigateY ?? 0) - 480);
  assert.ok(
    offsetDist >= 25,
    `Investigate destination must be an approximate offset area, not exact GPS (offset=${offsetDist.toFixed(1)}px)`,
  );

  // 5. Cross-map sound ripple (far outside realistic hearing range) must be IGNORED
  bots.reset();
  engine.noiseRipples = [];
  m.x = 360;
  m.y = 1100;
  engine.emitNoiseRipple(360, -280, 290, '#fbbf24', player.id); // 1380px away!
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
  assert.equal(m.awarenessState, 'PATROL', 'Cross-map gunfire must NOT trigger omniscience or investigation');

  // 6. Entering unobstructed vision cone triggers CHASE (!); breaking LOS drops back to INVESTIGATE (?)
  m.x = 360;
  m.y = 600;
  player.x = 360;
  player.y = 710; // Directly ahead in South-facing vision cone
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
  assert.equal(m.awarenessState, 'CHASE', 'Unobstructed survivor in vision cone must trigger CHASE (!)');

  // Player ducks behind solid mansion wall into Room 0 -> Monster checks last-seen then drops to INVESTIGATE (?)
  player.x = 120;
  player.y = 200;
  for (let i = 0; i < 65; i++) {
    bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
    engine.update(0.05);
  }
  assert.notEqual(
    m.awarenessState,
    'CHASE',
    'Breaking line-of-sight around walls must allow genuine escape back to INVESTIGATE / PATROL',
  );
});

test('Pillar 4: Wounded Escape limp, crimson blood trail, and one-time HP Threshold Cash/Emerald spoils', () => {
  const restore = setProfileLevel(10);
  try {
    const nav = new GridNav();
    const engine = new GameEngine(new NullAudio(), nav);
    const bots = new BotController(nav);

    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
    engine.phase = 'NIGHT';

    const m = engine.monster!;
    m.x = 360;
    m.y = 820;

    // 1. Cross 75%, 50%, 25% HP thresholds -> drops Cash + Emerald spoils ONCE per threshold
    const pickupsBefore = engine.forestPickups.length;
    engine.applyDamageToMonster(m.maxHp * 0.27, true); // ~73% HP -> crosses 75%
    const after75 = engine.forestPickups.length;
    assert.ok(after75 > pickupsBefore, 'Crossing 75% HP must drop Cash spoils');

    engine.applyDamageToMonster(m.maxHp * 0.25, true); // ~48% HP -> crosses 50% (Cash + Emerald)
    const after50 = engine.forestPickups.length;
    assert.ok(after50 > after75, 'Crossing 50% HP must drop additional spoils');
    assert.ok(
      engine.forestPickups.some((pk) => pk.kind === 'emerald'),
      'Crossing 50% HP must drop an Emerald spoil',
    );

    engine.applyDamageToMonster(m.maxHp * 0.25, true); // ~23% HP -> crosses 25%
    const after25 = engine.forestPickups.length;
    assert.ok(after25 > after50, 'Crossing 25% HP must drop critical spoils');

    // Healing back up and dropping below 50% again must NEVER farm duplicate threshold spoils!
    m.hp = m.maxHp;
    engine.applyDamageToMonster(m.maxHp * 0.78, true); // back to 22% HP
    assert.equal(
      engine.forestPickups.length,
      after25,
      'One-time threshold bitmask must prevent duplicate spoil farming after healing',
    );

    // 2. Wounded Escape (<30% HP): limps south toward bottom Hell Zone & spawns crimson blood trail
    for (let i = 0; i < 20; i++) {
      bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
      engine.update(0.05);
    }
    assert.equal(m.woundedEscapeActive, true, 'Monster below 30% HP with heal ready must enter Wounded Escape');
    assert.ok(m.y > 825, 'Wounded Monster must limp south toward the bottom Hell Zone');
    assert.ok(
      engine.monsterBloodPool.some((drop) => drop.active),
      'Wounded Escape must leave glowing crimson blood trail decals behind the Monster',
    );

    // 3. When Hell Zone Heal Cooldown is active, Monster CANNOT re-enter Wounded Escape to infinitely heal
    engine.hellZone.monsterHealCooldownT = 25;
    bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
    assert.equal(
      m.woundedEscapeActive,
      false,
      'Monster must NOT retreat to Hell Zone while Hell Zone heal cooldown is active',
    );
  } finally {
    restore();
  }
});
