import test from 'node:test';
import assert from 'node:assert/strict';
import { NullAudio } from './audio';
import { BotController, NoopController, shouldRetargetDoor } from './bots';
import { GameEngine } from './engine';
import { GridNav } from './nav';
import type { GameCommand } from './types';

test('BotController is strictly decoupled and drives bots solely via dispatch commands', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);

  const recorded: Array<{ actorId: string; cmd: GameCommand }> = [];
  bots.update(0.05, engine, (actorId, cmd) => {
    recorded.push({ actorId, cmd });
    engine.dispatch(actorId, cmd);
  });

  // All 3 non-player survivors should have dispatched walkToRoom commands to claim rooms
  const claimCmds = recorded.filter((r) => r.cmd.type === 'walkToRoom');
  assert.equal(claimCmds.length, 3);
  assert.ok(
    claimCmds.every((r) => r.actorId !== engine.getPlayerSurvivor()!.id),
    'BotController must never dispatch commands for the human player',
  );
});

test('Engine functions cleanly when BotController is swapped for NoopController (multiplayer readiness)', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const noop = new NoopController();

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);

  const botStartX = engine.survivors[1].x;
  for (let i = 0; i < 20; i++) {
    noop.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
    engine.update(0.05);
  }

  // Engine still advances timers and physics without bots touching anything
  assert.ok(engine.matchTimer < 210);
  assert.equal(engine.survivors[1].x, botStartX);
});

test('Monster bot enters Wounded Escape at <30% HP and heads south toward bottom Hell Zone', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);
  engine.matchAccountLevel = 10;
  nav.setAccountLevel(10);
  engine.phase = 'NIGHT';

  const m = engine.monster!;
  m.x = 360;
  m.y = 700;
  m.hp = Math.floor(m.maxHp * 0.25);

  const commands: GameCommand[] = [];
  bots.update(0.05, engine, (actorId, cmd) => {
    if (actorId === m.id) commands.push(cmd);
    engine.dispatch(actorId, cmd);
  });

  const moveCmd = commands.find((c) => c.type === 'moveVec');
  assert.ok(moveCmd && moveCmd.type === 'moveVec', 'Wounded monster bot should move toward Hell Zone');
  assert.ok(moveCmd.dy > 0.3, 'Wounded monster bot should head south toward bottom Hell Zone');
  assert.equal(m.woundedEscapeActive, true, 'Monster should flag woundedEscapeActive below 30% HP');
});

test('Monster bot hisses, enforces Player-Target Cooldown, and retargets fortified door after losing >24% max HP', () => {
  assert.equal(shouldRetargetDoor(520, 410, 520), false); // 21.2% loss
  assert.equal(shouldRetargetDoor(520, 385, 520), true); // 26.0% loss

  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav, () => 0.1);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);
  engine.phase = 'NIGHT';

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
  m.x = engine.rooms[0].door.outX;
  m.y = engine.rooms[0].door.outY;
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));

  // Deal >24% max HP damage while engaging fortified Player Room 0 (staying above 30% wounded threshold)
  m.hp = Math.round(m.maxHp * 0.65);

  const commands: GameCommand[] = [];
  bots.update(0.56, engine, (actorId, cmd) => {
    if (actorId === m.id) commands.push(cmd);
    engine.dispatch(actorId, cmd);
  });

  assert.ok(
    commands.some((c) => c.type === 'hiss'),
    'Monster bot should dispatch hiss command when repelled from a fortified door',
  );
  assert.ok(
    (m.playerTargetCooldownT ?? 0) > 10,
    'Breaking off from Player door must apply Player-Target Cooldown',
  );
});

test('Monster bot has NO cross-map omniscience in Cursed Woods and only chases when survivor enters vision cone', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav, () => 0.1);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);
  engine.phase = 'NIGHT';

  for (let i = 1; i < engine.survivors.length; i++) {
    const s = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = s.id;
    s.roomId = rm.id;
    s.x = rm.bed.x;
    s.y = rm.bed.y;
  }
  const player = engine.getPlayerSurvivor()!;
  player.roomId = 0;
  engine.rooms[0].ownerId = player.id;
  // Player roaming far away in North Cursed Woods (>900px from Monster)
  player.x = 360;
  player.y = -320;

  const m = engine.monster!;
  m.x = 360;
  m.y = 640;

  bots.update(0.05, engine, (actorId, cmd) => engine.dispatch(actorId, cmd));
  assert.notEqual(
    m.awarenessState,
    'CHASE',
    'Monster must NOT omnisciently chase a survivor 960px away in the forest',
  );
  assert.equal(m.hunterChaseActive, false);

  // Now step directly in front of the Monster's unobstructed South-facing vision cone (within 120px)
  player.x = 360;
  player.y = 750;
  bots.update(0.05, engine, (actorId, cmd) => engine.dispatch(actorId, cmd));
  assert.equal(
    m.awarenessState,
    'CHASE',
    'Monster must enter CHASE (!) when exposed survivor enters directional vision cone',
  );
  assert.equal(m.hunterChaseActive, true);
});



