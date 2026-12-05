import assert from 'node:assert/strict';
import test from 'node:test';
import { Config, computeAccountLevelZombieScaling } from './config';
import { GameEngine } from './engine';
import { GridNav } from './nav';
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

function createTestEngine(accountLevel = 1) {
  const nav = new GridNav();
  const engine = new GameEngine(silentAudio, nav);
  engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
  if (accountLevel !== 1) {
    engine.matchAccountLevel = accountLevel;
    engine.zombies = [];
    engine.spawnWoodsWave();
  }
  return engine;
}

test('Account Level Scaling (Lv.1-30) & Non-Pushover Survivability', () => {
  const s1 = computeAccountLevelZombieScaling(1);
  const s15 = computeAccountLevelZombieScaling(15);
  const s30 = computeAccountLevelZombieScaling(30);

  assert.equal(s1.accountLevel, 1);
  assert.equal(s1.hpMult, 1);
  assert.equal(s1.dmgMult, 1);
  assert.equal(s1.spdMult, 1);

  assert.ok(s15.hpMult > s1.hpMult && s30.hpMult > s15.hpMult, 'HP multiplier must scale smoothly from Lv.1 to Lv.30');
  assert.ok(s15.dmgMult > s1.dmgMult && s30.dmgMult > s15.dmgMult, 'Damage multiplier must scale smoothly from Lv.1 to Lv.30');
  assert.ok(s15.spdMult > s1.spdMult && s30.spdMult > s15.spdMult, 'Speed multiplier must scale smoothly from Lv.1 to Lv.30');
  assert.equal(s30.accountLevel, 30);

  // Ambient forest zombies at Lv.1 vs Lv.30 (mixed widely-spaced Stalkers & Brutes)
  const engLv1 = createTestEngine(1);
  const engLv30 = createTestEngine(30);
  const lv1Alive = engLv1.zombies.filter((z) => z.alive);
  const lv1Stalkers = lv1Alive.filter((z) => z.archetype === 'stalker');
  const lv1Brutes = lv1Alive.filter((z) => z.archetype === 'brute');
  const lv30Stalkers = engLv30.zombies.filter((z) => z.alive && z.archetype === 'stalker');

  assert.ok(lv1Stalkers.length >= 4, 'Ambient forest must populate sight-based Stalkers');
  assert.ok(lv1Brutes.length >= 2, 'Ambient forest must populate blind sound-based Brutes');

  // Verify wide spawn spacing so looting a single crate never triggers a clustered 4-zombie dogpile
  for (let i = 0; i < lv1Alive.length; i++) {
    for (let j = i + 1; j < lv1Alive.length; j++) {
      const dist = Math.hypot(lv1Alive[i].x - lv1Alive[j].x, lv1Alive[i].y - lv1Alive[j].y);
      assert.ok(
        dist >= 220,
        `Ambient forest spawns must be spread out (>=220px), found ${dist.toFixed(1)}px between #${i} and #${j}`,
      );
    }
  }

  const baseGunDmg = Config.GUNS[1].dmg;
  assert.ok(
    lv1Stalkers[0].maxHp > baseGunDmg * 3,
    `Stalkers must survive multiple shots rather than 1-shot pushovers (hp=${lv1Stalkers[0].maxHp}, gunDmg=${baseGunDmg})`,
  );
  assert.ok(
    lv30Stalkers[0].maxHp >= Math.round(lv1Stalkers[0].maxHp * 2.8),
    `Lv.30 Stalkers must scale strongly vs Lv.1 (lv1=${lv1Stalkers[0].maxHp}, lv30=${lv30Stalkers[0].maxHp})`,
  );
});

test('Asymmetric Senses: Stalker is DEAF (Sight-Only LOS Cone), Brute is BLIND (Sound-Only Ripples), & Anti-Swarm Cap <= 2', () => {
  const engine = createTestEngine(5);
  const player = engine.getPlayerSurvivor()!;
  engine.phase = 'DAY';
  engine.phaseTimer = 25;
  engine.zombies = [];
  engine.raidZombies.clear();
  engine.spawnWoodsWave();

  const stalker = engine.zombies.find((z) => z.archetype === 'stalker')!;
  const brute = engine.zombies.find((z) => z.archetype === 'brute')!;
  assert.ok(stalker && brute, 'Forest wave must spawn both Stalker and Brute');

  // Isolate Stalker and Brute in North Forest open clearing
  engine.zombies = [stalker, brute];
  stalker.x = 560;
  stalker.y = -210;
  stalker.homeX = 560;
  stalker.homeY = -210;
  stalker.aimAngle = 0; // Facing East (+X)
  stalker.facing = 1;
  stalker.ambushActive = false;
  stalker.aggroNoiseT = 0;

  brute.x = 180;
  brute.y = -210;
  brute.homeX = 180;
  brute.homeY = -210;
  brute.aimAngle = 0; // Facing East (+X)
  brute.facing = 1;
  brute.aggroNoiseT = 0;

  // 1. STALKER = DEAF: Emit loud Sound Ripple right behind Stalker -> Stalker MUST completely ignore it!
  player.roomId = null;
  player.x = 460; // 100px West (behind East-facing Stalker, outside bodyBump)
  player.y = -210;
  engine.emitNoiseRipple(480, -210, 300, '#fde047', player.id);

  const stalkerStartX = stalker.x;
  for (let i = 0; i < 12; i++) {
    engine.update(0.05);
  }
  assert.equal(stalker.ambushActive, false, 'DEAF Stalker must NOT aggro from Sound Ripples behind it');
  assert.equal(stalker.aggroNoiseT ?? 0, 0, 'DEAF Stalker must never accumulate sound-ripple aggro');
  assert.ok(
    Math.abs(stalker.x - stalkerStartX) < 10,
    `DEAF Stalker must not sprint toward Sound Ripples (start=${stalkerStartX}, now=${stalker.x})`,
  );

  // 2. STALKER = SIGHT-ONLY: Step into Stalker's forward directional vision cone -> sprints & triggers Perfect Dodge!
  engine.noiseRipples = [];
  stalker.x = 420;
  stalker.y = -210;
  stalker.homeX = 420;
  stalker.homeY = -210;
  stalker.aimAngle = 0; // Facing East
  stalker.facing = 1;
  player.x = 530; // 110px directly ahead in East vision cone!
  player.y = -210;

  for (let i = 0; i < 8; i++) {
    engine.update(0.05);
  }
  assert.equal(stalker.ambushActive, true, 'Sight-Only Stalker must aggro when survivor enters directional vision cone');
  assert.ok(stalker.x > 440, `Sight-Only Stalker must sprint toward visible survivor (nowX=${stalker.x})`);

  // Close-quarters Stalker windup + Player Dodge -> Perfect Dodge
  stalker.x = player.x - 28;
  stalker.y = player.y;
  stalker.atkCd = 0;
  stalker.atkPhase = 'idle';
  player.dodgeCd = 0;
  player.dodgeT = 0;
  player.dodgeIframeT = 0;
  const startHp = player.hp;

  engine.update(0.05);
  assert.equal(stalker.atkPhase, 'windup', 'Close Stalker must enter fast telegraph windup');
  engine.update(0.05);
  engine.update(0.05);
  engine.update(0.05);
  engine.dispatch(player.id, { type: 'dodge' });
  assert.ok(
    (player.perfectBuffT ?? 0) > 0 && engine.perfectDodgeFlash > 0,
    'Dodging inside Stalker windup must award Perfect Dodge',
  );
  for (let i = 0; i < 10; i++) {
    engine.update(0.05);
  }
  assert.equal(player.hp, startHp, 'Player dodging a Stalker ambush strike must take 0 damage');

  // 3. BRUTE = BLIND: Stand directly in front of Brute with unobstructed LOS and ZERO noise -> Brute ignores Player!
  engine.noiseRipples = [];
  brute.x = 200;
  brute.y = -210;
  brute.homeX = 200;
  brute.homeY = -210;
  brute.aimAngle = 0;
  brute.aggroNoiseT = 0;
  brute.atkPhase = 'idle';
  player.x = 270; // Only 70px directly in front of Brute in plain sight!
  player.y = -210;

  const bruteIdleStartX = brute.x;
  for (let i = 0; i < 16; i++) {
    engine.update(0.05);
  }
  assert.equal(brute.aggroNoiseT ?? 0, 0, 'BLIND Brute must NOT aggro from direct line-of-sight alone');
  assert.ok(
    Math.abs(brute.x - bruteIdleStartX) < 5,
    `BLIND Brute must ignore silent survivor in plain sight (startX=${bruteIdleStartX}, nowX=${brute.x})`,
  );

  // 4. BRUTE = SOUND-ONLY: Emit Sound Ripple (gunfire/crate/decoy) -> Brute slowly lumbers toward the sound!
  player.x = 110; // Move away so sound draws Brute eastward
  engine.emitNoiseRipple(360, -210, 280, '#38bdf8', player.id);
  for (let i = 0; i < 20; i++) {
    engine.update(0.05);
  }
  assert.ok((brute.aggroNoiseT ?? 0) > 0, 'BLIND Brute must react to nearby Sound Ripples');
  assert.ok(
    brute.x > bruteIdleStartX + 25,
    `BLIND Brute must lumber toward Sound Ripple (startX=${bruteIdleStartX}, nowX=${brute.x})`,
  );

  // 5. Anti-Swarm Cap: 4 zombies placed near Player -> at most WOODS_MAX_SIMULTANEOUS_AGGRO (2) aggro at once!
  engine.zombies = [];
  engine.noiseRipples = [];
  engine.spawnWoodsWave();
  const fourStalkers = engine.zombies.filter((z) => z.archetype === 'stalker').slice(0, 4);
  player.x = 360;
  player.y = -220;
  for (let k = 0; k < fourStalkers.length; k++) {
    const s = fourStalkers[k];
    s.x = 260 + k * 25;
    s.y = -220;
    s.homeX = s.x;
    s.homeY = s.y;
    s.aimAngle = 0; // Facing Player
    s.ambushActive = false;
    s.aggroNoiseT = 0;
  }
  engine.zombies = fourStalkers;
  engine.update(0.05);
  const engagedCount = fourStalkers.filter((z) => z.ambushActive).length;
  assert.ok(
    engagedCount <= Config.WOODS_MAX_SIMULTANEOUS_AGGRO,
    `Anti-swarm cap must limit simultaneous nearby aggro to <=${Config.WOODS_MAX_SIMULTANEOUS_AGGRO} (got ${engagedCount})`,
  );
});

test('Brute Mechanics: Turret Damage Soak vs Gunfire Armor-Crack Bonus and Perfect Brace Counter', () => {
  const engine = createTestEngine(1);
  const player = engine.getPlayerSurvivor()!;
  const rm = engine.rooms[0];
  rm.ownerId = player.id;
  rm.doorBroken = false;
  rm.doorHp = 1000;
  rm.doorMaxHp = 1000;
  player.roomId = rm.id;
  player.x = rm.bed.x;
  player.y = rm.bed.y;

  engine.phase = 'NIGHT';
  engine.phaseTimer = 40;
  engine.dayCount = 3;
  engine.nightCount = 2;
  engine.zombies = [];
  engine.raidZombies.clear();

  // Trigger a Day 3+ Raid or Director Peak Wave to spawn Brutes and Stalkers
  const spawned = engine.triggerForestZombieRaid(3);
  assert.ok(spawned >= 4, 'Raid must spawn a mixed pack of Brutes and Stalkers');
  const brute = engine.zombies.find((z) => z.archetype === 'brute');
  const stalker = engine.zombies.find((z) => z.archetype === 'stalker');
  assert.ok(brute, 'Raid must include Brute door-breachers');
  assert.ok(stalker, 'Raid must include Stalker flankers');
  assert.ok(brute.maxHp >= 260, `Brute must have heavy tank HP pool (got ${brute.maxHp})`);

  // 1. Brute soaks automated turret fire while taking bonus damage from player gunfire
  const hpBeforeTurret = brute.hp;
  const turretDealt = engine.applyDamageToZombie(brute, 40, player.id, 0, 0, 'turret');
  assert.ok(
    turretDealt < 30,
    `Brute armor must soak significant automated turret damage (40 raw -> ${turretDealt} dealt)`,
  );
  assert.equal(brute.hp, hpBeforeTurret - turretDealt);

  const hpBeforeGun = brute.hp;
  const gunDealt = engine.applyDamageToZombie(brute, 40, player.id, 0, 0, 'gun');
  assert.ok(
    gunDealt > 45,
    `Active survivor gunfire must pierce Brute armor with bonus damage (40 raw -> ${gunDealt} dealt)`,
  );
  assert.equal(brute.hp, hpBeforeGun - gunDealt);

  // 2. Position Brute at Player's closed door -> windup arms Perfect Brace -> emergencyRepair parries & stuns Brute
  brute.x = rm.door.outX;
  brute.y = rm.door.outY;
  brute.atkCd = 0;
  brute.atkPhase = 'idle';
  brute.stunT = 0;
  rm.doorHp = 1000;
  rm.repairCd = 0;
  player.cash = 500;
  engine.zombies = [brute];
  const raidMeta = engine.raidZombies.get(brute.id)!;
  raidMeta.targetRoomId = rm.id;

  // First step starts Brute door-slam windup and arms doorBraceWarnT
  engine.update(0.05);
  assert.equal(brute.atkPhase, 'windup', 'Brute at closed door must enter telegraphed slam windup');
  assert.ok((rm.doorBraceWarnT ?? 0) > 0, 'Brute windup at player door must arm Perfect Brace telegraph window');

  // Player dispatches emergencyRepair during Brute windup -> arms Perfect Brace!
  engine.dispatch(player.id, { type: 'emergencyRepair' });
  assert.equal(rm.doorBraceArmed, true, 'Emergency repair during Brute windup must arm Perfect Brace');

  // Finish windup so Brute slam resolves into Perfect Brace parry
  for (let i = 0; i < 16; i++) {
    engine.update(0.05);
  }
  const expectedUnbracedDmg = Math.round(brute.dmg * 1.22);
  const actualDoorDmg = 1000 - rm.doorHp;
  assert.ok(
    actualDoorDmg <= Math.ceil(expectedUnbracedDmg * 0.55),
    `Perfect Brace must halve Brute door slam damage (expected <=${Math.ceil(expectedUnbracedDmg * 0.55)}, got ${actualDoorDmg})`,
  );
  assert.ok((brute.stunT ?? 0) > 0.5, `Perfect Brace must stun the Brute breacher (stunT=${brute.stunT})`);
});

test('Director Pressure Peak Coordinates Heavy Night Zombie Waves', () => {
  const engine = createTestEngine(4);
  const player = engine.getPlayerSurvivor()!;
  const rm = engine.rooms[0];
  rm.ownerId = player.id;
  player.roomId = rm.id;
  player.x = rm.bed.x;
  player.y = rm.bed.y;

  engine.phase = 'NIGHT';
  engine.phaseTimer = 45;
  engine.nightCount = 2;
  engine.dayCount = 2;
  engine.zombies = [];
  engine.raidZombies.clear();

  const m = engine.monster!;
  m.directorSurge = false;
  engine.update(0.05);
  assert.equal(engine.raidZombies.size, 0, 'No Director Peak wave before Director triggers surge');

  // Simulate Brain 1 (AI Director) entering Sustain Peak
  m.directorSurge = true;
  engine.update(0.05);

  assert.ok(engine.raidZombies.size >= 2, `Director Sustain Peak must launch a coordinated zombie wave (raidCount=${engine.raidZombies.size})`);
  const peakBrutes = engine.zombies.filter((z) => z.alive && z.archetype === 'brute');
  const peakStalkers = engine.zombies.filter((z) => z.alive && z.archetype === 'stalker');
  assert.ok(peakBrutes.length >= 1, 'Director Peak wave must deploy Brute door-breachers');
  assert.ok(peakStalkers.length >= 1, 'Director Peak wave must deploy Stalker flankers');
});
