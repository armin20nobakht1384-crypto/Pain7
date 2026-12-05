# GAME_SPEC.md — Single Source of Truth

## 1. Core Identity
- **Title:** **YOU'RE NOT ALONE**
- **Genre & Form Factor:** 9:16 mobile-portrait 2.5D survival horror / room-defense / extraction game.
- **Tech Stack:** React 19, TypeScript, HTML5 Canvas 2D, procedural WebAudio (`src/game/audio.ts`), zero external art assets.

## 2. Non-Negotiable Architecture & Rules
- **Role Lock:** 100% **Survivor-only** playable role (1 Human + 3 AI Survivor Bots); the Monster is 100% AI-controlled.
- **Layer Separation:** Keep deterministic simulation (`src/game/engine.ts`, `nav.ts`, `bots.ts`, `aiDirector.ts`, `blackMarket.ts`, `src/monster/*`) strictly decoupled from Canvas rendering (`renderer.ts`, `rendererVfx.ts`) and React UI (`src/components/*`).
- **Account-Level Gating (Lv.1–30):**
  - **Lv.1–5:** North Forest Gate (`Whispering Canopy`) only; West/East Forest Gates, Silver Crates, and Hell Zone locked; Black Market padlocked; AI Monster locked to `blood_lycan`; AI Monster shelters at Center Summoning Circle during `DAY` / wounded retreats without daylight burn.
  - **Lv.6–9:** West Forest Gate (`Bramble Hollow`) + Black Market unlock.
  - **Lv.10+:** East Forest Gate (`Sunken Glade`) + Southern Hell Zone + Silver Crates unlock.
  - **Lv.20+:** `blood_weaver` added to AI Monster bloodline pool.
  - **Lv.30:** `doppelganger` added to AI Monster bloodline pool.
- **Economy:** Doors upgrade with Cash up to Lv.4 (Lv.5–6 require Emeralds); all room structures & weapons require Emeralds for Lv.4+.
- **Visibility & Controls:**
  - Permanent atmospheric darkness + personal vision halo + glowing enemy eyes (crimson Monster, amber/yellow Zombies).
  - Minimap hidden by default (dev `MAP` toggle only).
  - Right-hand steering / left-hand combat (`DODGE`, `AUTO/MANUAL`, `FIRE`).
  - Explicit Bed Lock while sleeping + smooth camera peek + explicit `WAKE UP` button.
- **AI Balance Laws:**
  - Two-Brain AI Director (`aiDirector.ts` + `bots.ts`) targets 60–70% real door-siege & chase pressure on the Human Player (never 0% ignoring, never 100% door-camping).
  - AI bots obey a non-lethal boss damage floor (can repel at fortified doors, never solo-kill the Monster off-screen).
  - Monster must kill lagging bots and grow steadily without runaway HP inflation.

## 3. Current Map of Key Files
### `src/game/`
- `config.ts`: Core tuning constants, building/door/gun tables, skill cooldowns, Monster/Zombie scaling curves.
- `types.ts`: Shared simulation, HUD snapshot, command bus, and world entity interfaces.
- `worldGeometry.ts`: Mansion footprint, 3-sided Forest wings (`north`, `west`, `east`), gate coordinates, depth/zone helpers.
- `nav.ts`: 18×32 Mansion tile map, Forest/Hell gate gating, A* pathfinding, circle-vs-tile/tree collision, LOS raycasting.
- `engine.ts`: Core `GameEngine` loop, phase state machine (`PREP`/`NIGHT`/`DAY`), doors/turrets, Black Market hooks, thin Woods/Combat delegators.
- `woodsSystem.ts`: Extracted Cursed Forest trees, Warding Shrines, breakable Wooden/Silver Crates, geometric pickups, and Stalker/Brute & Raid Zombie simulation.
- `combatSystem.ts`: Extracted firearm/shotgun/rifle firing, survivor & monster damage intake, HP threshold spoils, dodge i-frames & Perfect Dodge, Monster melee & Perfect Brace parry, and projectile collision simulation.
- `aiDirector.ts`: Brain 1 director — region tracking, Sawtooth Menace pacing, 60–70% Player pressure regulation, DDA.
- `bots.ts`: Brain 2 `BotController` — AI Survivor FSM + AI Monster directional vision/sound hunting, door sieges, retreats.
- `blackMarket.ts`: Black Market repair/trading, Blood Bait, Power Cut, Mimic Crates, structure mutations, Cursed Emeralds.
- `cursedContracts.ts` & `metaProgression.ts`: Match-start Cursed Contracts and account progression / gear / perks.
- `renderer.ts` & `rendererVfx.ts`: Canvas 2D world/entity/lighting/darkness/gate-lock/minimap rendering & VFX helpers.
- `runtime.ts`, `audio.ts`, `assets.ts`, `uiAssets.ts`: Frame driver, WebAudio synth, procedural palette/icon helpers.
- `*.test.ts`: Headless suites (`progressionGates`, `tacticalLoops`, `aiDirector`, `bots`, `balanceSim`, `zombies`, `overhaul`, `monsterOverhaul`, `engine`).

### `src/monster/`
- `hellZone.ts`: Bottom Hell Zone sanctuary, lava hazards, Hell Demons, Blood Crystals, capped AI healing & cooldowns.
- `monsterRaces.ts` & `monsterRaceEngine.ts`: Bloodline definitions (`blood_lycan`, `blood_weaver`, `doppelganger`) & ability runtime.
- `monsterSkills.ts`, `monsterSkillEngine.ts`, `monsterProgression.ts`: Draftable Monster skills, active skill execution, XP tiers.
- `MonsterMatchHUD.tsx`, `MonsterMenuTheme.tsx`: Monster presentation metadata and theming utilities.

## 4. Mandatory Agent Hygiene Rule
Before editing any feature, **read `GAME_SPEC.md` and `learnings.md`**. Whenever a non-trivial bug is diagnosed and fixed, **append a concise 2-line root-cause entry to `learnings.md`** so future chats never repeat the mistake.
