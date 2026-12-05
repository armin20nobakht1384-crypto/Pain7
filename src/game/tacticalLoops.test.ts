import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioSynth } from './audio';
import { BotController, isAlignedInFrontOfDoor } from './bots';
import { Config } from './config';
import { GameEngine } from './engine';
import { GridNav } from './nav';
import type { AudioPort, GameCommand, GamePhase, SoundEffect } from './types';

class RecordingAudio implements AudioPort {
  readonly played: SoundEffect[] = [];
  play(type: SoundEffect): void {
    this.played.push(type);
  }
  unlock(): void {}
  toggleMute(): boolean {
    return true;
  }
  isMuted(): boolean {
    return true;
  }
  setPhaseAtmosphere(_phase: GamePhase, _active: boolean): void {}
  updateProximity(): void {}
  setPaused(): void {}
}

function createStartedEngine(audio = new RecordingAudio()): {
  engine: GameEngine;
  nav: GridNav;
  audio: RecordingAudio;
} {
  const nav = new GridNav();
  const engine = new GameEngine(audio, nav);
  engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
  return { engine, nav, audio };
}

test('Loop 1: Perfect Brace inside Monster door windup halves slam damage and staggers Monster (even at 100% HP & repair on CD)', () => {
  const setup = () => {
    const { engine, audio } = createStartedEngine();
    const player = engine.getPlayerSurvivor()!;
    const rm = engine.rooms[0];
    engine.dispatch(player.id, { type: 'walkToRoom', roomId: rm.id });
    player.x = rm.bed.x;
    player.y = rm.bed.y;
    player.isSleeping = true;
    rm.ownerId = player.id;
    player.roomId = rm.id;

    rm.doorBroken = false;
    rm.doorHp = rm.doorMaxHp;
    rm.repairCd = 10; // Repair on cooldown should NOT block Perfect Brace

    engine.phase = 'NIGHT';
    engine.phaseTimer = 25;
    const m = engine.monster!;
    m.x = rm.door.outX;
    m.y = rm.door.outY;
    m.atkCd = 0;
    m.atkPhase = 'idle';
    m.atkPhaseT = 0;
    m.stunT = 0;
    return { engine, audio, player, rm, m };
  };

  // Unbraced baseline slam
  const base = setup();
  base.engine.update(0.04); // Triggers windup
  assert.ok((base.rm.doorBraceWarnT ?? 0) > 0, 'Monster door windup must arm doorBraceWarnT');
  assert.equal(base.engine.getHudSnapshot(null).survivor?.doorBraceWindow, true);
  for (let i = 0; i < 14; i++) base.engine.update(0.04);
  const unbracedDmg = base.rm.doorMaxHp - base.rm.doorHp;
  assert.ok(unbracedDmg > 0, 'Unbraced slam must deal door damage');
  assert.equal(base.m.stunT, 0, 'Unbraced slam must not stagger Monster');

  // Braced slam via existing emergencyRepair command
  const braced = setup();
  braced.engine.update(0.04); // Triggers windup
  braced.engine.dispatch(braced.player.id, { type: 'emergencyRepair' });
  assert.equal(braced.rm.doorBraceArmed, true, 'Tapping REPAIR inside windup arms Perfect Brace');
  assert.ok(braced.audio.played.includes('parryBrace'), 'Must play parryBrace metallic audio cue');

  for (let i = 0; i < 14; i++) braced.engine.update(0.04);
  const bracedDmg = braced.rm.doorMaxHp - braced.rm.doorHp;
  assert.ok(bracedDmg > 0 && bracedDmg <= Math.ceil(unbracedDmg * 0.52), `Braced dmg ${bracedDmg} must be ~50% of ${unbracedDmg}`);
  assert.ok(braced.m.stunT >= 1.0, `Perfect Brace must stagger Monster (stunT=${braced.m.stunT})`);
});

test('Loop 2: Unclaimed Mansion rooms spawn breakable crates/generators for Cash + ripple, relocate on claim, and weak door toggles LOS', () => {
  const { engine, nav, audio } = createStartedEngine();
  assert.equal(engine.unclaimedProps.length, 2, 'Should populate 2 unclaimed rooms with props');
  assert.ok(engine.unclaimedProps.some((p) => p.kind === 'supply_crate'));
  assert.ok(engine.unclaimedProps.some((p) => p.kind === 'faulty_generator'));

  // Assign Bots to Rooms 1..3 so Rooms 0, 4, 5 stay empty initially
  const player = engine.getPlayerSurvivor()!;
  for (let i = 1; i < engine.survivors.length; i++) {
    const bot = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = bot.id;
    bot.roomId = rm.id;
    bot.x = rm.bed.x;
    bot.y = rm.bed.y;
  }

  // Test Claim relocation: claim the room holding prop 0 -> it relocates cleanly to another spare empty room
  const targetProp = engine.unclaimedProps[0];
  const initialRoomId = targetProp.roomId;
  const targetRm = engine.rooms[initialRoomId];
  player.x = targetRm.bed.x;
  player.y = targetRm.bed.y;
  engine.dispatch(player.id, { type: 'walkToRoom', roomId: initialRoomId });
  engine.update(0.1);
  assert.equal(player.roomId, initialRoomId);
  assert.notEqual(targetProp.roomId, initialRoomId, 'Prop must relocate to remaining unclaimed room when claimed');
  assert.equal(targetProp.broken, false);

  // Move player to remaining unclaimed hideout room, break its prop, and verify Cash drop + Sound Ripple
  const hideoutProp = engine.unclaimedProps.find((p) => !p.broken)!;
  const hideoutRm = engine.rooms[hideoutProp.roomId];
  engine.noiseRipples = [];
  const broken = engine.applyDamageToUnclaimedProp(hideoutProp, hideoutProp.hp + 10, player.id);
  assert.equal(broken, true);
  assert.ok(audio.played.includes('noiseRipple'), 'Breaking unclaimed room prop emits noiseRipple');
  assert.ok(engine.noiseRipples.length >= 1, 'Breaking unclaimed room prop emits local Sound Ripple');
  assert.ok(
    engine.forestPickups.some((pk) => pk.kind === 'cash' && Math.hypot(pk.x - hideoutProp.x, pk.y - hideoutProp.y) < 30),
    'Breaking unclaimed room prop drops collectible Cash',
  );

  // Ducking inside unclaimed hideout keeps weak door open -> tapping weak door shuts it temporarily & breaks Monster LOS
  const m = engine.monster!;
  player.x = hideoutRm.x + hideoutRm.w * 0.5;
  player.y = hideoutRm.door.y;
  for (let i = 0; i < 15; i++) engine.update(0.05);
  assert.ok(hideoutRm.doorOpenAmt > 0.55, 'Standing inside unclaimed hideout leaves weak door ajar until player latches it');
  assert.equal(
    nav.hasLineOfSight(hideoutRm.door.outX + (hideoutRm.side === 'left' ? 40 : -40), hideoutRm.door.y, player.x, player.y, engine.rooms),
    true,
    'Open unclaimed door allows line-of-sight',
  );

  // Tap unclaimed weak door to shut/latch it temporarily
  player.x = hideoutRm.door.x - (hideoutRm.side === 'left' ? 24 : -24);
  engine.handleSurvivorTap(hideoutRm.door.x, hideoutRm.door.y);
  assert.ok((hideoutRm.tempClosedT ?? 0) > 5, 'Tapping unclaimed door latches it shut temporarily');
  assert.equal(hideoutRm.doorOpenAmt, 0);
  assert.equal(
    nav.hasLineOfSight(m.x = hideoutRm.door.outX + (hideoutRm.side === 'left' ? 40 : -40), hideoutRm.door.y, player.x, player.y, engine.rooms),
    false,
    'Shutting unclaimed weak door immediately breaks Monster line-of-sight',
  );
});

test('Loop 3: Critical AI bot door triggers SOS alert, driving Monster off awards Cash Rescue Bounty, and bot death creates Lootable Ruin', () => {
  const { engine } = createStartedEngine();
  const player = engine.getPlayerSurvivor()!;
  const bot = engine.survivors.find((s) => !s.isPlayer)!;
  const pRm = engine.rooms[0];
  const bRm = engine.rooms[1];
  pRm.ownerId = player.id;
  player.roomId = pRm.id;
  player.x = pRm.bed.x;
  player.y = pRm.bed.y;

  bRm.ownerId = bot.id;
  bot.roomId = bRm.id;
  bot.x = bRm.bed.x;
  bot.y = bRm.bed.y;
  bot.cash = 120;

  engine.phase = 'NIGHT';
  engine.phaseTimer = 25;
  bRm.doorHp = Math.floor(bRm.doorMaxHp * 0.3); // Critical HP (<= 42%)
  const m = engine.monster!;
  m.x = bRm.door.outX;
  m.y = bRm.door.outY;
  m.atkCd = 0;
  m.atkPhase = 'idle';

  // Monster attacks critical AI bot door -> triggers SOS
  engine.update(0.05);
  assert.ok((bRm.sosActiveT ?? 0) > 0, 'Attacking critically low AI bot door must trigger SOS alert timer');

  // Player shoots Monster near bot's door and drives Monster away -> awards Cash Rescue Bounty
  const startCash = player.cash;
  engine.applyDamageToMonster(25, true, { fromFirearm: true });
  assert.ok((bRm.sosPlayerShotMonsterT ?? 0) > 0, 'Shooting Monster near SOS door tags rescue window');
  m.x = bRm.door.outX;
  m.y = bRm.door.outY + 240; // Driven well away (>= 180px)
  engine.update(0.05);
  assert.ok(player.cash >= startCash + 65, `Expected +$65 rescue bounty (start=${startCash}, now=${player.cash})`);

  // Eliminating AI bot converts their room into a Lootable Ruin scattering partial Cash piles across the floor
  const botStartHealth = bot.hp;
  assert.ok(botStartHealth > 0);
  engine.applyDamageToSurvivor(bot, bot.hp + 999);
  assert.equal(bot.alive, false);
  assert.equal(bRm.isRuined, true, 'Eliminated bot room must become a Lootable Ruin');
  assert.equal(bRm.doorBroken, true);
  const roomLootPiles = engine.ruinLoot.filter(
    (p) => p.x >= bRm.x && p.x <= bRm.x + bRm.w && p.y >= bRm.y && p.y <= bRm.y + bRm.h,
  );
  assert.ok(roomLootPiles.length >= 2, `Ruined room must scatter multiple collectible loot piles (got ${roomLootPiles.length})`);
});

test('AudioSynth accepts parryBrace SFX cleanly', () => {
  const synth = new AudioSynth();
  assert.doesNotThrow(() => synth.play('parryBrace', 1));
});

test('Strict Bed Lock & Explicit WAKE UP Command: movement/dodge stay locked in bed until wakeUp', () => {
  const { engine } = createStartedEngine();
  const player = engine.getPlayerSurvivor()!;
  const rm = engine.rooms[0];

  rm.ownerId = player.id;
  player.roomId = rm.id;
  player.x = rm.bed.x;
  player.y = rm.bed.y;
  player.vx = 0;
  player.vy = 0;
  player.isSleeping = false;
  engine.update(0.05);

  assert.equal(player.isSleeping, true, 'Player resting on own bed must enter sleeping state');
  assert.equal(engine.getHudSnapshot(null).survivor?.isSleeping, true, 'HUD snapshot must expose sleeping state');

  // Dragging joystick / WASD / room tap / dodge while in bed must NOT stand up or exit bed
  engine.dispatch(player.id, { type: 'moveVec', dx: 1, dy: 0 });
  engine.dispatch(player.id, { type: 'dodge' });
  for (let i = 0; i < 8; i++) engine.update(0.05);
  assert.equal(player.isSleeping, true, 'Movement & dodge must NOT wake player out of bed');
  assert.ok(
    Math.hypot(player.x - rm.bed.x, player.y - rm.bed.y) < 6,
    'Player must stay locked inside bed while sleeping',
  );

  // Explicit WAKE UP command is the only way to leave bed and immediately restores movement
  engine.dispatch(player.id, { type: 'wakeUp' });
  assert.equal(player.isSleeping, false, 'wakeUp command must clear sleeping state');
  assert.equal(engine.getHudSnapshot(null).survivor?.isSleeping, false, 'HUD snapshot must reflect awake state immediately');

  const awakeStartX = player.x;
  engine.dispatch(player.id, { type: 'moveVec', dx: 1, dy: 0 });
  for (let i = 0; i < 6; i++) engine.update(0.05);
  assert.ok(player.x > awakeStartX + 10, 'Normal movement must be immediately restored after WAKE UP');
});

test('Core Balance Pass: Roar 36s CD, 3.2s stun, 2.8s AI siege delay, and Brace stun immunity', () => {
  assert.equal(Config.SKILLS.roar.cd, 36);
  assert.equal(Config.SKILLS.roar.stun, 3.2);

  // 1) AI Monster must wait >= 2.8s of door siege before triggering Roar
  {
    const nav = new GridNav();
    const engine = new GameEngine(new RecordingAudio(), nav);
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
    const bot = engine.survivors.find((s) => !s.isPlayer)!;
    const rm = engine.rooms[0];
    rm.ownerId = bot.id;
    bot.roomId = rm.id;
    bot.x = rm.bed.x;
    bot.y = rm.bed.y;
    bot.isSleeping = true;
    bot.cash = 500;
    engine.dispatch(bot.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: 0, kind: 'turret' });

    engine.phase = 'NIGHT';
    engine.phaseTimer = 35;
    const m = engine.monster!;
    m.x = rm.door.outX;
    m.y = rm.door.outY;
    m.skills.roar.cd = 0;

    const bots = new BotController(nav, () => 0.25);
    const botAny = bots as unknown as {
      monsterRoomId: number | null;
      monsterDoorSiegeT: number;
    };
    botAny.monsterRoomId = rm.id;

    const dispatchedRoars: GameCommand[] = [];
    // Run 2.5s of slow-tier ticks (< 2.8s door siege) — Roar must NOT trigger yet
    for (let i = 0; i < 50; i++) {
      bots.update(0.05, engine, (id, cmd) => {
        if (id === m.id && cmd.type === 'useSkill' && cmd.skill === 'roar') {
          dispatchedRoars.push(cmd);
        }
      });
    }
    assert.equal(dispatchedRoars.length, 0, 'AI Monster must NOT cast roar before 2.8s of door siege');

    // Step past 2.8s siege time -> Roar triggers now
    for (let i = 0; i < 16; i++) {
      bots.update(0.05, engine, (id, cmd) => {
        if (id === m.id && cmd.type === 'useSkill' && cmd.skill === 'roar') {
          dispatchedRoars.push(cmd);
        }
      });
    }
    assert.ok(dispatchedRoars.length >= 1, 'AI Monster should cast roar once monsterDoorSiegeT >= 2.8s');
  }

  // 2) Braced rooms (doorBraceArmed OR doorBraceFlash > 0) block Roar stun on Turrets & Frost Coils
  {
    const { engine } = createStartedEngine();
    const player = engine.getPlayerSurvivor()!;
    const rm = engine.rooms[0];
    rm.ownerId = player.id;
    player.roomId = rm.id;
    player.cash = 500;
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: 0, kind: 'turret' });
    engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: 1, kind: 'frost' });

    engine.phase = 'NIGHT';
    engine.phaseTimer = 30;
    const m = engine.monster!;
    m.x = rm.door.outX;
    m.y = rm.door.outY;
    m.skills.roar.cd = 0;

    rm.doorBraceArmed = true;
    engine.dispatch(m.id, { type: 'useSkill', skill: 'roar' });
    assert.equal(rm.slots[0].building!.stun, 0, 'Braced room turret must resist Roar stun');
    assert.equal(rm.slots[1].building!.stun, 0, 'Braced room frost coil must resist Roar stun');
    assert.ok(
      engine.floats.some((f) => f.txt.includes('BRACED! STUN BLOCKED')),
      'Roar vs braced room must emit BRACED! STUN BLOCKED float',
    );

    // Also verify doorBraceFlash > 0 resists Roar stun
    rm.doorBraceArmed = false;
    rm.doorBraceFlash = 0.6;
    m.skills.roar.cd = 0;
    engine.dispatch(m.id, { type: 'useSkill', skill: 'roar' });
    assert.equal(rm.slots[0].building!.stun, 0, 'Active doorBraceFlash must resist Roar stun');
    assert.equal(rm.slots[1].building!.stun, 0, 'Active doorBraceFlash frost must resist Roar stun');

    // Unbraced room gets stunned for 3.2s
    rm.doorBraceFlash = 0;
    m.skills.roar.cd = 0;
    engine.dispatch(m.id, { type: 'useSkill', skill: 'roar' });
    assert.equal(rm.slots[0].building!.stun, 3.2, 'Unbraced turret must receive 3.2s Roar stun');
    assert.equal(rm.slots[1].building!.stun, 3.2, 'Unbraced frost coil must receive 3.2s Roar stun');
  }
});

test('Core Balance Pass: Softened Beds, Monster XP caps, and Emerald Lv.4+ Gating + Drawer UI', () => {
  assert.deepEqual(
    Config.BEDS.map((b) => b.inc),
    [4, 6, 10, 15, 22, 32],
  );
  assert.equal(Config.MONSTER_DOOR_XP, 8);
  assert.equal(Config.MONSTER_NIGHT_PASSIVE_XP_PER_SEC, 2.2);
  assert.equal(Config.MONSTER_BOT_KILL_XP, 95);
  assert.equal(Config.MONSTER_BOT_KILL_HP_BONUS_PCT, 0.05);

  const { engine } = createStartedEngine();
  const player = engine.getPlayerSurvivor()!;
  const rm = engine.rooms[0];
  rm.ownerId = player.id;
  player.roomId = rm.id;
  player.x = rm.bed.x;
  player.y = rm.bed.y;
  player.cash = 5000;
  player.emeralds = 0;

  // Doors: Lv.1 -> Lv.4 (indices 0..3) are Cash-only; Lv.5+ (indices 4..5) require Emeralds
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' }); // idx 1
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' }); // idx 2
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' }); // idx 3 (Lv.4 Blast Vault)
  assert.equal(rm.doorLv, 3, 'Door Lv.4 (index 3) must remain Cash-only');

  const blockedDoorVm = engine.getDrawerViewModel({ type: 'door' })!;
  const doorItem = blockedDoorVm.items.find((it) => it.id === 'upgrade-door')!;
  assert.equal(doorItem.enabled, false, 'Door Lv.5 drawer button must be disabled without Emeralds');
  assert.equal(doorItem.title, 'Need Emeralds');
  assert.ok(doorItem.costLabel.includes('1💎'), `Expected Emerald costLabel, got ${doorItem.costLabel}`);

  engine.floats = [];
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' }); // idx 4 blocked
  assert.equal(rm.doorLv, 3, 'Door Lv.5 must be blocked with 0 Emeralds');
  assert.ok(engine.floats.some((f) => f.txt === 'Need Emeralds'));

  player.emeralds = 3;
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' }); // idx 4 (1 emerald)
  assert.equal(rm.doorLv, 4);
  assert.equal(player.emeralds, 2);
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' }); // idx 5 (2 emeralds)
  assert.equal(rm.doorLv, 5);
  assert.equal(player.emeralds, 0);

  // Structures (Turret & Frost): Lv.1..3 Cash-only; Lv.4+ requires Emeralds
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: 0, kind: 'turret' });
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: 0 }); // idx 1
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: 0 }); // idx 2 (Lv.3)
  assert.equal(rm.slots[0].building!.lv, 2, 'Structure Lv.3 must remain Cash-only');

  const blockedSlotVm = engine.getDrawerViewModel({ type: 'slot', idx: 0 })!;
  const slotUpgradeItem = blockedSlotVm.items.find((it) => it.id === 'upgrade-slot')!;
  assert.equal(slotUpgradeItem.enabled, false);
  assert.equal(slotUpgradeItem.title, 'Need Emeralds');
  assert.ok(slotUpgradeItem.costLabel.includes('1💎'));

  engine.floats = [];
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: 0 }); // idx 3 blocked
  assert.equal(rm.slots[0].building!.lv, 2, 'Structure Lv.4 must be blocked with 0 Emeralds');
  assert.ok(engine.floats.some((f) => f.txt === 'Need Emeralds'));

  player.emeralds = 1;
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: 0 }); // idx 3 (1 emerald)
  assert.equal(rm.slots[0].building!.lv, 3);
  assert.equal(player.emeralds, 0);

  // Weapon (GUNS): indices 1..2 Cash-only; indices 3..4 require Emeralds (1 / 2)
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'gun' }); // lv 1
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'gun' }); // lv 2
  assert.equal(player.gunLv, 2);
  engine.floats = [];
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'gun' }); // lv 3 blocked
  assert.equal(player.gunLv, 2, 'Shotgun Lv.3 (index 3) must be blocked with 0 Emeralds');
  assert.ok(engine.floats.some((f) => f.txt === 'Need Emeralds'));

  player.emeralds = 3;
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'gun' }); // lv 3 (1 emerald)
  assert.equal(player.gunLv, 3);
  assert.equal(player.emeralds, 2);
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'gun' }); // lv 4 (2 emeralds)
  assert.equal(player.gunLv, 4);
  assert.equal(player.emeralds, 0);
});

test('Strict Front-of-Door Positioning: rejects corners/interior, centers Monster & Zombies, and prevents 2-zombie oscillation', () => {
  const { engine, nav } = createStartedEngine();
  const player = engine.getPlayerSurvivor()!;
  const leftRm = engine.rooms[0];
  const rightRm = engine.rooms[1];

  // 1. Unit verification of isAlignedInFrontOfDoor on both left & right rooms
  assert.equal(isAlignedInFrontOfDoor(leftRm, leftRm.door.outX, leftRm.door.outY, 18), true);
  assert.equal(isAlignedInFrontOfDoor(leftRm, leftRm.door.outX, leftRm.door.y + 38, 18), false, 'Left below-door corner must be rejected');
  assert.equal(isAlignedInFrontOfDoor(leftRm, leftRm.door.outX, leftRm.door.y - 25, 18), false, 'Left above-door offset must be rejected');
  assert.equal(isAlignedInFrontOfDoor(leftRm, leftRm.door.x, leftRm.door.y, 18), false, 'Left interior side must be rejected');
  assert.equal(isAlignedInFrontOfDoor(leftRm, leftRm.door.outX + 36, leftRm.door.y, 18), false, 'Left far corridor must be rejected');

  assert.equal(isAlignedInFrontOfDoor(rightRm, rightRm.door.outX, rightRm.door.outY, 18), true);
  assert.equal(isAlignedInFrontOfDoor(rightRm, rightRm.door.outX, rightRm.door.y + 38, 18), false, 'Right below-door corner must be rejected');
  assert.equal(isAlignedInFrontOfDoor(rightRm, rightRm.door.x, rightRm.door.y, 18), false, 'Right interior side must be rejected');
  assert.equal(isAlignedInFrontOfDoor(rightRm, rightRm.door.outX - 36, rightRm.door.y, 18), false, 'Right far corridor must be rejected');

  // 2. Monster placed at below-door corner (+38px) must NOT swing from the corner, and BotController must steer it cleanly into front-of-door alignment
  leftRm.ownerId = player.id;
  player.roomId = leftRm.id;
  player.x = leftRm.bed.x;
  player.y = leftRm.bed.y;
  player.isSleeping = true;
  leftRm.doorBroken = false;
  leftRm.doorHp = 400;
  leftRm.doorMaxHp = 400;

  engine.phase = 'NIGHT';
  engine.phaseTimer = 45;
  const m = engine.monster!;
  m.isPlayer = false;
  m.x = leftRm.door.outX;
  m.y = leftRm.door.y + 38;
  m.atkCd = 0;
  m.atkPhase = 'idle';
  m.atkPhaseT = 0;

  // Without BotController movement, cornered Monster stays idle and deals zero door damage
  for (let i = 0; i < 12; i++) {
    engine.update(0.04);
  }
  assert.equal(leftRm.doorHp, 400, 'Cornered Monster below door must NOT deal door damage');
  assert.equal(m.atkPhase, 'idle', 'Cornered Monster must NOT start windup before aligning');

  // With BotController steering, Monster keeps walking north until aligned, then reliably deals door damage
  const bots = new BotController(nav, () => 0.1);
  let sawAlignedAttack = false;
  for (let i = 0; i < 40; i++) {
    bots.update(0.04, engine, (id, cmd) => engine.dispatch(id, cmd));
    engine.update(0.04);
    if (leftRm.doorHp < 400) {
      sawAlignedAttack = true;
      assert.ok(Math.abs(m.y - leftRm.door.y) <= 24, `Monster must be aligned when hitting door (y=${m.y}, doorY=${leftRm.door.y})`);
      break;
    }
  }
  assert.ok(sawAlignedAttack, 'BotController must steer Monster from corner into front-of-door alignment and connect cleanly');

  // 3. Raid Zombies: cornered Brute does not wind up until aligned; 2 raid zombies sharing a door settle within ±18px without oscillating
  leftRm.doorHp = 1000;
  leftRm.doorMaxHp = 1000;
  engine.zombies = [];
  engine.raidZombies.clear();
  engine.triggerForestZombieRaid(3);
  const brutes = engine.zombies.filter((z) => z.archetype === 'brute');
  const z0 = brutes[0] ?? engine.zombies[0];
  const z1 = engine.zombies.find((z) => z.id !== z0.id)!;
  assert.ok(z0 && z1, 'Need at least 2 raid zombies to test shared doorway spread');
  engine.zombies = [z0, z1];
  for (const zid of Array.from(engine.raidZombies.keys())) {
    if (zid !== z0.id && zid !== z1.id) engine.raidZombies.delete(zid);
  }
  const r0 = engine.raidZombies.get(z0.id)!;
  const r1 = engine.raidZombies.get(z1.id)!;
  r0.targetRoomId = leftRm.id;
  r1.targetRoomId = leftRm.id;
  r0.path = [];
  r1.path = [];

  z0.x = leftRm.door.outX;
  z0.y = leftRm.door.y + 38;
  z0.atkCd = 0;
  z0.atkPhase = 'idle';

  z1.x = leftRm.door.outX + 26;
  z1.y = leftRm.door.y - 36;
  z1.atkCd = 0;
  z1.atkPhase = 'idle';

  // Step a few ticks: while still at +38 / -36, neither zombie has started door windup yet
  engine.update(0.04);
  assert.equal(z0.atkPhase, 'idle', 'Cornered raid zombie must NOT wind up before aligning in front of door');
  assert.equal(leftRm.doorHp, 1000, 'Cornered raid zombies must NOT hit door prematurely');

  // Advance until they march into front-of-door positions, damage the door, and settle into ±18px lanes
  for (let i = 0; i < 65; i++) {
    engine.update(0.04);
  }
  assert.ok(leftRm.doorHp < 1000, 'Aligned raid zombies must reliably deal door damage');
  assert.ok(Math.abs(z0.y - leftRm.door.y) <= 18, `Zombie 0 must settle within ±18px of door center (dy=${z0.y - leftRm.door.y})`);
  assert.ok(Math.abs(z1.y - leftRm.door.y) <= 18, `Zombie 1 must settle within ±18px of door center (dy=${z1.y - leftRm.door.y})`);
  assert.ok(Math.abs(z0.y - z1.y) >= 12, `2 raid zombies must maintain clean vertical spread instead of overlapping/oscillating (gap=${Math.abs(z0.y - z1.y)})`);

  // Sample further ticks to confirm zero oscillation (each zombie stays on its own side of door.y)
  const sign0 = Math.sign(z0.y - leftRm.door.y);
  const sign1 = Math.sign(z1.y - leftRm.door.y);
  for (let i = 0; i < 20; i++) {
    engine.update(0.04);
    assert.ok(Math.abs(z0.y - leftRm.door.y) <= 18);
    assert.ok(Math.abs(z1.y - leftRm.door.y) <= 18);
    if (sign0 !== 0) assert.equal(Math.sign(z0.y - leftRm.door.y), sign0, 'Zombie 0 must not oscillate across door center');
    if (sign1 !== 0) assert.equal(Math.sign(z1.y - leftRm.door.y), sign1, 'Zombie 1 must not oscillate across door center');
  }
});

