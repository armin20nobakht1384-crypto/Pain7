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

  // Ambient Stalkers at Lv.1 vs Lv.30
  const engLv1 = createTestEngine(1);
  const engLv30 = createTestEngine(30);
  const lv1Stalkers = engLv1.zombies.filter((z) => z.alive);
  const lv30Stalkers = engLv30.zombies.filter((z) => z.alive);

  assert.ok(lv1Stalkers.length >= 4, 'Ambient forest Stalkers must populate the woods');
  assert.ok(lv1Stalkers.every((z) => z.archetype === 'stalker'), 'Ambient forest spawns must be Stalkers');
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

test('Stalker Ambush: Reacts to Sound Ripples, Sprints Fast, and Triggers Perfect Dodge', () => {
  const engine = createTestEngine(5);
  const player = engine.getPlayerSurvivor()!;
  engine.phase = 'DAY';
  engine.phaseTimer = 25;
  engine.zombies = [];
  engine.raidZombies.clear();

  // Place player in North Forest outside aggro sight but emit a gunfire Sound Ripple nearby
  player.x = 580;
  player.y = -210;
  engine.spawnWoodsWave();
  const stalker = engine.zombies[0];
  stalker.x = 760;
  stalker.y = -210;
  stalker.homeX = 760;
  stalker.homeY = -210;
  stalker.hp = stalker.maxHp;

  // Move player away so direct sight isn't active yet, then emit Sound Ripple at stalker's western flank
  player.x = 180;
  player.y = -210;
  engine.emitNoiseRipple(620, -210, 260, '#fde047', player.id);

  const startX = stalker.x;
  for (let i = 0; i < 20; i++) {
    engine.update(0.05);
  }
  assert.ok(stalker.x < startX - 50, `Stalker must sprint toward Sound Ripple (startX=${startX}, nowX=${stalker.x})`);
  assert.equal(stalker.ambushActive, true, 'Stalker pursuing Sound Ripple must enter ambush sprint state');

  // Now test close-quarters Stalker windup + Player Dodge -> Perfect Dodge
  stalker.x = player.x + 28;
  stalker.y = player.y;
  stalker.atkCd = 0;
  stalker.atkPhase = 'idle';
  player.dodgeCd = 0;
  player.dodgeT = 0;
  player.dodgeIframeT = 0;
  const startHp = player.hp;

  // Tick 4x (0.20s) so Stalker enters 0.30s windup, then player dodges right through the imminent strike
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
