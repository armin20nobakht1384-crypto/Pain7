import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioSynth } from './audio';
import { GameEngine } from './engine';
import { GridNav } from './nav';
import type { AudioPort, GamePhase, SoundEffect } from './types';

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
