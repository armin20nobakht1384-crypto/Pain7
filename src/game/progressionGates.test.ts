import test from 'node:test';
import assert from 'node:assert/strict';
import { accountStorageService } from '../services/accountStorage';
import { NullAudio } from './audio';
import { BotController } from './bots';
import { Config } from './config';
import { GameEngine, selectAiMonsterBloodline } from './engine';
import { GridNav } from './nav';
import type { GameCommand } from './types';
import { getForestWing } from './worldGeometry';

function withSandboxLevel<T>(level: number, fn: () => T): T {
  const original = accountStorageService.getProfile();
  accountStorageService.saveProfile({ ...original, level });
  try {
    return fn();
  } finally {
    accountStorageService.saveProfile(original);
  }
}

test('Lv.1-5 Progression Gate: North-only Forest, Zero Silver Crates, Locked West/East/Hell Gates, Center Circle Fallback, Locked Black Market & Lycan-only Bloodline', () => {
  withSandboxLevel(5, () => {
    const nav = new GridNav();
    const engine = new GameEngine(new NullAudio(), nav);
    const bots = new BotController(nav, () => 0.35);
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));

    assert.equal(engine.matchAccountLevel, 5);
    assert.equal(nav.isWestGateUnlocked(), false);
    assert.equal(nav.isEastGateUnlocked(), false);
    assert.equal(nav.isHellZoneUnlocked(), false);
    assert.equal(engine.isBlackMarketUnlocked(), false);

    // 1. Spawns strictly restricted to North Wing & 0 Silver Crates
    assert.ok(engine.forestCrates.length > 0, 'North Wing must spawn wooden crates');
    assert.equal(
      engine.forestCrates.some((c) => c.tier === 'silver'),
      false,
      'Silver Crates must NOT spawn below Account Lv.10',
    );
    assert.ok(
      engine.forestCrates.every((c) => getForestWing(c.x, c.y) === 'north'),
      'All Lv.1-5 breakable crates must spawn in North Wing only',
    );
    assert.ok(
      engine.lootCrates.every((c) => getForestWing(c.x, c.y) === 'north'),
      'All Lv.1-5 supply crates must spawn in North Wing only',
    );
    assert.ok(
      engine.woodsEmeralds.every((em) => getForestWing(em.x, em.y) === 'north'),
      'All Lv.1-5 emeralds must spawn in North Wing only',
    );
    assert.ok(
      engine.zombies.every((z) => getForestWing(z.x, z.y) === 'north'),
      'All Lv.1-5 ambient zombies must spawn in North Wing only',
    );

    // Raid spawns must also stay North-only when West & East are locked
    engine.dayCount = 3;
    engine.triggerForestZombieRaid(3);
    assert.ok(
      engine.zombies.every((z) => getForestWing(z.x, z.y) === 'north'),
      'Lv.1-5 raid zombies must emerge from unlocked North Gate only',
    );

    // 2. Physical gate barriers block West, East, and Southern Hell Zone (including corner wraparound)
    const p = engine.getPlayerSurvivor()!;
    p.x = 46;
    p.y = Config.WEST_GATE_Y;
    for (let i = 0; i < 12; i++) nav.moveWithCollision(p, -8, 0, engine.rooms, false);
    assert.ok(p.x >= 40, `Locked West Gate must block exit at x=40 (got x=${p.x})`);

    p.x = Config.WORLD_W - 46;
    p.y = Config.EAST_GATE_Y;
    for (let i = 0; i < 12; i++) nav.moveWithCollision(p, 8, 0, engine.rooms, false);
    assert.ok(p.x <= Config.WORLD_W - 40, `Locked East Gate must block exit (got x=${p.x})`);

    p.x = -24;
    p.y = -20;
    for (let i = 0; i < 12; i++) nav.moveWithCollision(p, 0, 8, engine.rooms, false);
    assert.ok(p.y <= 0, `Locked West Wing perimeter must block North-Forest wraparound (got y=${p.y})`);

    p.x = Config.CENTER_X;
    p.y = Config.WORLD_H - 60;
    for (let i = 0; i < 20; i++) nav.moveWithCollision(p, 0, 8, engine.rooms, false);
    assert.ok(
      p.y <= Config.WORLD_H - Config.TILE,
      `Locked Hell Gate must block Southern exit at Lv.5 (got y=${p.y})`,
    );

    // 3. AI Monster locked-Hell fallback: retreats to Center Summoning Circle during DAY & wounded escape, no daylight burn while sheltered
    const m = engine.monster!;
    engine.phase = 'DAY';
    m.x = Config.CENTER_X;
    m.y = 220;
    m.hp = m.maxHp;
    const dayCmds: GameCommand[] = [];
    bots.update(0.05, engine, (id, cmd) => {
      if (id === m.id) dayCmds.push(cmd);
      engine.dispatch(id, cmd);
    });
    const dayMove = dayCmds.find((c) => c.type === 'moveVec');
    assert.ok(dayMove && dayMove.type === 'moveVec' && dayMove.dy > 0.2, 'DAY retreat moves toward Center Circle');

    // Sheltered inside Center Summoning Circle -> skips daylight burn
    m.x = Config.CENTER_X;
    m.y = Config.CENTER_Y;
    m.vx = 0;
    m.vy = 0;
    m.moveVelX = 0;
    m.moveVelY = 0;
    const hpBeforeDay = m.hp;
    for (let i = 0; i < 20; i++) engine.update(0.05);
    assert.equal(m.hp, hpBeforeDay, 'Monster sheltered inside Center Circle at Lv.<10 must take zero daylight burn');

    // Wounded Escape at Lv.5 retreats north to Center Circle (640) instead of south to locked Hell Gate (1280)
    engine.phase = 'NIGHT';
    m.x = Config.CENTER_X;
    m.y = 920;
    m.hp = Math.floor(m.maxHp * 0.22);
    const woundCmds: GameCommand[] = [];
    bots.update(0.05, engine, (id, cmd) => {
      if (id === m.id) woundCmds.push(cmd);
      engine.dispatch(id, cmd);
    });
    const woundMove = woundCmds.find((c) => c.type === 'moveVec');
    assert.ok(
      woundMove && woundMove.type === 'moveVec' && woundMove.dy < -0.3,
      'Wounded Monster below Lv.10 must retreat to Center Circle instead of walking into locked Hell Gate',
    );

    // 4. Black Market padlock blocks tap, drawer, commands & AI repair
    const rm = engine.rooms[0];
    rm.ownerId = p.id;
    p.roomId = rm.id;
    p.cash = 9999;
    const tap = engine.handleSurvivorTap(rm.blackMarketPos.x, rm.blackMarketPos.y);
    assert.equal(tap.drawerTarget, null, 'Tapping Black Market below Lv.6 must not open trade drawer');
    const lockedDrawer = engine.getDrawerViewModel({ type: 'blackMarket' });
    assert.ok(
      lockedDrawer?.items[0]?.title.includes('Account Lv.6'),
      'Black Market drawer must display Account Lv.6 unlock message',
    );
    engine.dispatch(p.id, { type: 'repairBlackMarket' });
    assert.equal(rm.blackMarketRepaired, false, 'repairBlackMarket command must be blocked below Lv.6');

    // 5. Bloodline locked to blood_lycan below Lv.20
    for (const rVal of [0.05, 0.45, 0.85, 0.99]) {
      assert.equal(selectAiMonsterBloodline(() => rVal, 5), 'blood_lycan');
      assert.equal(selectAiMonsterBloodline(() => rVal, 19), 'blood_lycan');
    }
    assert.equal(engine.monsterRaceEngine.raceId, 'blood_lycan');
  });
});

test('Lv.6-9 Progression Gate: West Wing & Black Market Unlock while East Wing, Silver Crates & Hell Zone Stay Locked', () => {
  withSandboxLevel(6, () => {
    const nav = new GridNav();
    const engine = new GameEngine(new NullAudio(), nav);
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));

    assert.equal(nav.isWestGateUnlocked(), true);
    assert.equal(nav.isEastGateUnlocked(), false);
    assert.equal(nav.isHellZoneUnlocked(), false);
    assert.equal(engine.isBlackMarketUnlocked(), true);

    // West wing opens and has loot/zombies; East wing & Silver Crates remain locked
    assert.ok(
      engine.forestCrates.some((c) => getForestWing(c.x, c.y) === 'west'),
      'Lv.6 must spawn crates in West Wing (Bramble Hollow)',
    );
    assert.equal(
      engine.forestCrates.some((c) => getForestWing(c.x, c.y) === 'east'),
      false,
      'East Wing must stay locked below Lv.10',
    );
    assert.equal(
      engine.forestCrates.some((c) => c.tier === 'silver'),
      false,
      'Silver Crates must stay locked below Lv.10',
    );

    // Player can physically walk through West Gate
    const p = engine.getPlayerSurvivor()!;
    p.x = 42;
    p.y = Config.WEST_GATE_Y;
    for (let i = 0; i < 16; i++) nav.moveWithCollision(p, -8, 0, engine.rooms, false);
    assert.ok(p.x < 0, `Lv.6 unlocked West Gate must be walkable (got x=${p.x})`);

    // Black Market unlocks cleanly at Lv.6
    const rm = engine.rooms[0];
    rm.ownerId = p.id;
    p.roomId = rm.id;
    p.cash = 1000;
    const tap = engine.handleSurvivorTap(rm.blackMarketPos.x, rm.blackMarketPos.y);
    assert.deepEqual(tap.drawerTarget, { type: 'blackMarket' });
    engine.dispatch(p.id, { type: 'repairBlackMarket' });
    assert.equal(rm.blackMarketRepaired, true, 'Lv.6 must allow repairing Black Market');
  });
});

test('Lv.10+, Lv.20 & Lv.30 Unlocks: East Wing, Silver Crates, Southern Hell Zone, and Bloodline Tiers', () => {
  withSandboxLevel(10, () => {
    const nav = new GridNav();
    const engine = new GameEngine(new NullAudio(), nav);
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));

    assert.equal(nav.isEastGateUnlocked(), true);
    assert.equal(nav.isHellZoneUnlocked(), true);
    assert.ok(
      engine.forestCrates.some((c) => getForestWing(c.x, c.y) === 'east'),
      'Lv.10+ must populate East Wing crates',
    );
    assert.ok(
      engine.forestCrates.some((c) => c.tier === 'silver'),
      'Lv.10+ must enable Silver Crates',
    );

    // East Gate & Southern Hell Gate are physically walkable at Lv.10+
    const p = engine.getPlayerSurvivor()!;
    p.x = Config.WORLD_W - 42;
    p.y = Config.EAST_GATE_Y;
    for (let i = 0; i < 16; i++) nav.moveWithCollision(p, 8, 0, engine.rooms, false);
    assert.ok(p.x > Config.WORLD_W, `Lv.10+ unlocked East Gate must be walkable (got x=${p.x})`);

    const m = engine.monster!;
    m.x = Config.CENTER_X;
    m.y = Config.WORLD_H - 50;
    for (let i = 0; i < 20; i++) nav.moveWithCollision(m, 0, 8, engine.rooms, true);
    assert.ok(m.y > Config.WORLD_H, `Lv.10+ unlocked Southern Hell Gate must be passable (got y=${m.y})`);
  });

  // Bloodline progression tiers
  assert.equal(selectAiMonsterBloodline(() => 0.1, 20), 'blood_lycan');
  assert.equal(selectAiMonsterBloodline(() => 0.9, 20), 'blood_weaver');
  assert.equal(selectAiMonsterBloodline(() => 0.9, 29), 'blood_weaver');

  assert.equal(selectAiMonsterBloodline(() => 0.05, 30), 'blood_lycan');
  assert.equal(selectAiMonsterBloodline(() => 0.5, 30), 'blood_weaver');
  assert.equal(selectAiMonsterBloodline(() => 0.95, 30), 'doppelganger');

  // Main Menu TEST Account Level drawer setter immediately updates startMatch gates
  const original = accountStorageService.getProfile();
  try {
    accountStorageService.setSandboxLevel(10);
    const engine = new GameEngine(new NullAudio(), new GridNav());
    engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
    assert.equal(engine.matchAccountLevel, 10);
    assert.equal(engine.isHellZoneUnlocked(), true);
  } finally {
    accountStorageService.saveProfile(original);
  }
});
