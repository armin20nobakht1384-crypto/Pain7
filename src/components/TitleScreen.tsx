import React, { useCallback, useEffect, useState } from 'react';
import { computeAccountLevelMonsterScaling } from '../game/config';
import {
  BLOOD_OFFERINGS,
  ROOM_UPGRADE_MAX_LEVEL,
  getBlackMarketGearById,
  getRoomUpgradeMaxAllowedLevel,
  getWinStreakBounty,
} from '../game/metaProgression';
import {
  accountStorageService,
  getRankTitle,
  getXpForNextLevel,
  type PlayerProfile,
} from '../services/accountStorage';
import {
  BloodKeyCratesTab,
  EmeraldGeomIcon,
  KeyGeomIcon,
  MenuBlackMarketTab,
  ShardGeomIcon,
  SoulShardUpgradesTab,
} from './MainMenuShopTabs';

const SANDBOX_LEVEL_PRESETS = [1, 4, 5, 10, 20, 30] as const;

function WrenchGeomIcon({ className = 'w-3 h-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M10.2 2.2a3.3 3.3 0 0 0-3.7 4.4L2.4 10.7a1.3 1.3 0 0 0 1.9 1.9l4.1-4.1a3.3 3.3 0 0 0 4.4-3.7l-1.9 1.9-1.6-1.6 1.9-1.9Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

type HubTab = 'play' | 'crates' | 'upgrades' | 'market';

interface TitleScreenProps {
  onPlay: () => void;
}

export function TitleScreen({ onPlay }: TitleScreenProps) {
  const [profile, setProfile] = useState<PlayerProfile>(() =>
    accountStorageService.getProfile(),
  );
  const [activeTab, setActiveTab] = useState<HubTab>('play');
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [sandboxOpen, setSandboxOpen] = useState(false);

  useEffect(() => {
    setProfile(accountStorageService.getProfile());
  }, []);

  useEffect(() => {
    if (!sandboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSandboxOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sandboxOpen]);

  const xpRequired = getXpForNextLevel(profile.level);
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, xpRequired)) * 100));
  const offeringActive = profile.pendingBloodOffering === 'cursed_reroll_plus';
  const offeringCost = BLOOD_OFFERINGS.cursed_reroll_plus.bloodKeyCost;
  const canToggleOffering = offeringActive || profile.bloodKeys >= offeringCost;
  const bounty = getWinStreakBounty(profile.winStreak);

  const equippedWeapon = profile.equippedGear.weapon
    ? getBlackMarketGearById(profile.equippedGear.weapon)
    : null;
  const equippedWearable = profile.equippedGear.wearable
    ? getBlackMarketGearById(profile.equippedGear.wearable)
    : null;

  const sandboxScaling = computeAccountLevelMonsterScaling(profile.level);
  const sandboxRoomCap = getRoomUpgradeMaxAllowedLevel(profile.level);
  const sandboxRankTitle = getRankTitle(profile.level);

  const handleSetSandboxLevel = useCallback((nextLevel: number) => {
    const updated = accountStorageService.setSandboxLevel(nextLevel);
    setProfile(updated);
  }, []);

  const handleAdjustSandboxCurrency = useCallback(
    (currency: 'soulShards' | 'bloodKeys' | 'emeralds', delta: number) => {
      const updated = accountStorageService.adjustSandboxCurrency(currency, delta);
      setProfile(updated);
    },
    [],
  );

  const handleResetSandbox = useCallback(() => {
    const updated = accountStorageService.resetSandboxProfile();
    setProfile(updated);
  }, []);

  const handleToggleBloodOffering = useCallback(() => {
    const current = accountStorageService.getProfile();
    if (current.pendingBloodOffering === 'cursed_reroll_plus') {
      const refunded = accountStorageService.saveProfile({
        ...current,
        bloodKeys: current.bloodKeys + offeringCost,
        pendingBloodOffering: null,
      });
      setProfile(refunded);
      return;
    }

    const res = accountStorageService.activateBloodOffering('cursed_reroll_plus');
    if (res.ok) {
      setProfile(res.profile);
    }
  }, [offeringCost]);

  return (
    <div className="absolute inset-0 z-30 flex flex-col overflow-hidden bg-[#060910]/96 text-slate-100">
      {/* Persistent Top Profile & 3-Currency Header */}
      <header
        data-testid="title-meta-strip"
        className="shrink-0 w-full px-3.5 py-2.5 bg-[#090f1d] border-b border-white/10"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="truncate max-w-[92px] text-xs font-extrabold tracking-wide text-white">
              {profile.callsign}
            </span>
            <span className="text-[11px] font-bold text-sky-300 shrink-0 tabular-nums whitespace-nowrap">
              · LV.{profile.level}
            </span>
            {profile.winStreak > 0 && (
              <span className="text-[10px] font-extrabold text-orange-300 shrink-0 tabular-nums whitespace-nowrap">
                · {profile.winStreak}W{bounty.isBountyActive ? ' BOUNTY' : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-extrabold tabular-nums">
            <span
              title="Soul Shards"
              className="inline-flex items-center gap-1 text-amber-300 whitespace-nowrap"
            >
              <ShardGeomIcon className="w-3.5 h-3.5" />
              {profile.soulShards}
            </span>
            <span
              title="Blood Keys"
              className="inline-flex items-center gap-1 text-rose-300 whitespace-nowrap"
            >
              <KeyGeomIcon className="w-3.5 h-3.5" />
              {profile.bloodKeys}
            </span>
            <span
              title="Emeralds"
              className="inline-flex items-center gap-1 text-emerald-300 whitespace-nowrap"
            >
              <EmeraldGeomIcon className="w-3.5 h-3.5" />
              {profile.emeralds}
            </span>
          </div>
        </div>

        {/* Account Level XP Bar + Unobtrusive Top-Right Playtest Sandbox Toggle */}
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-sky-400 transition-[width] duration-200"
              style={{ width: `${Math.max(4, xpPct)}%` }}
            />
          </div>
          <span className="text-[10px] font-mono-num text-slate-400 shrink-0 whitespace-nowrap">
            {profile.xp}/{xpRequired} XP
          </span>
          <button
            type="button"
            data-testid="playtest-sandbox-toggle"
            aria-label="Open Playtest Sandbox"
            aria-expanded={sandboxOpen}
            onClick={() => setSandboxOpen((prev) => !prev)}
            className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-extrabold tracking-wider uppercase transition-colors cursor-pointer whitespace-nowrap ${
              sandboxOpen
                ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                : 'bg-[#101829] border-white/15 text-slate-300 hover:border-sky-400/50 hover:text-white'
            }`}
          >
            <WrenchGeomIcon className="w-2.5 h-2.5" />
            <span>TEST</span>
          </button>
        </div>
      </header>

      {/* Scrollable Hub Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pt-3 pb-24">
        {activeTab === 'play' && (
          <div className="flex flex-col gap-3 min-h-full justify-between">
            <div className="flex flex-col gap-3">
              <div className="text-center pt-0.5">
                <h1 className="font-display text-3xl font-bold tracking-[0.09em] text-white leading-none">
                  YOU&apos;RE <span className="text-[#ff2a55]">NOT</span> ALONE
                </h1>
                <p className="mt-1 text-[11px] font-medium text-slate-400">
                  Fortify by night · Extract Emeralds on victory
                </p>
              </div>

              {/* Map Selector */}
              <section aria-label="Map Selector" className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-300">
                  <span>Select Map</span>
                  <span className="text-slate-500 font-medium">1 Active Sector</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMapNotice(null)}
                    aria-pressed="true"
                    className="flex flex-col justify-between text-left p-2.5 rounded-xl bg-[#0d1729] border border-sky-500/70 min-h-[76px] cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div>
                      <div className="text-[10px] font-bold text-sky-400">Selected</div>
                      <div className="mt-0.5 text-xs font-extrabold text-white leading-tight">
                        Mansion &amp; Cursed Woods
                      </div>
                    </div>
                    <div className="mt-1.5 text-[10px] text-slate-400">
                      6 Rooms · 3-Wing Forest
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMapNotice('Abandoned Asylum unlocks in an upcoming update.')}
                    className="flex flex-col justify-between text-left p-2.5 rounded-xl bg-[#0b101b] border border-white/10 opacity-75 min-h-[76px] cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div>
                      <div className="text-[10px] font-bold text-slate-500">Coming Soon</div>
                      <div className="mt-0.5 text-xs font-bold text-slate-300 leading-tight">
                        Abandoned Asylum
                      </div>
                    </div>
                    <div className="mt-1.5 text-[10px] text-slate-500">Locked Sector</div>
                  </button>
                </div>

                {mapNotice && (
                  <p className="text-[11px] text-amber-300 font-medium">{mapNotice}</p>
                )}
              </section>

              {/* Quick Loadout & Starting Room Summary */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('upgrades')}
                  className="flex flex-col text-left p-2.5 rounded-xl bg-[#0c1324] border border-white/10 hover:border-amber-400/45 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <span className="text-[10px] font-bold text-amber-300">Room Start</span>
                  <span className="mt-0.5 text-[11px] font-extrabold text-white tabular-nums truncate">
                    Bed Lv.{profile.roomUpgrades.bed} · Door Lv.{profile.roomUpgrades.door}
                  </span>
                  <span className="mt-0.5 text-[10px] text-slate-400">
                    Max Lv.{ROOM_UPGRADE_MAX_LEVEL} in Upgrades
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('market')}
                  className="flex flex-col text-left p-2.5 rounded-xl bg-[#0c1324] border border-white/10 hover:border-emerald-400/45 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <span className="text-[10px] font-bold text-emerald-300">2-Slot Gear</span>
                  <span className="mt-0.5 text-[11px] font-extrabold text-white truncate">
                    {equippedWeapon ? equippedWeapon.name : 'No Weapon'}
                  </span>
                  <span className="mt-0.5 text-[10px] text-slate-400 truncate">
                    {equippedWearable ? equippedWearable.name : 'No Wearable'}
                  </span>
                </button>
              </div>
            </div>

            {/* Match Controls (100% Survivor Extraction Defense) */}
            <div className="flex flex-col gap-2.5 pt-1">
              {/* Blood Offering Toggle */}
              <button
                type="button"
                data-testid="blood-offering-toggle"
                disabled={!canToggleOffering}
                aria-pressed={offeringActive}
                onClick={handleToggleBloodOffering}
                className={`w-full flex items-center justify-between gap-2 px-3 min-h-[44px] py-2 rounded-xl border text-[11px] font-bold tracking-wide transition-colors ${
                  offeringActive
                    ? 'bg-rose-950/90 border-rose-500 text-rose-100 cursor-pointer'
                    : canToggleOffering
                      ? 'bg-[#0d1424] border-rose-500/35 text-slate-200 hover:border-rose-400/70 cursor-pointer'
                      : 'bg-[#0b101c] border-white/10 text-slate-500 cursor-not-allowed opacity-65'
                }`}
              >
                <span className="truncate">
                  Blood Offering: Cursed Reroll+ (1 Blood Key)
                </span>
                <span
                  className={`shrink-0 text-[10px] font-extrabold whitespace-nowrap ${
                    offeringActive
                      ? 'text-rose-300'
                      : canToggleOffering
                        ? 'text-slate-300'
                        : 'text-slate-500'
                  }`}
                >
                  {offeringActive ? 'ACTIVE' : 'OFF'}
                </span>
              </button>

              {/* Primary PLAY CTA */}
              <button
                type="button"
                data-start="true"
                onClick={onPlay}
                className="w-full min-h-[54px] py-3.5 px-6 rounded-2xl font-display text-2xl font-bold tracking-[0.14em] text-white bg-[#d91e3b] hover:bg-[#eb2646] active:scale-[0.98] transition-transform cursor-pointer btn-play-pulse"
              >
                PLAY
              </button>

              <p className="text-[11px] font-medium text-slate-400 text-center whitespace-nowrap">
                Survivor Extraction Defense · Drag / WASD · Tap Room
              </p>
            </div>
          </div>
        )}

        {activeTab === 'crates' && (
          <BloodKeyCratesTab profile={profile} onProfileChange={setProfile} />
        )}

        {activeTab === 'upgrades' && (
          <SoulShardUpgradesTab profile={profile} onProfileChange={setProfile} />
        )}

        {activeTab === 'market' && (
          <MenuBlackMarketTab profile={profile} onProfileChange={setProfile} />
        )}
      </div>

      {/* Fixed Bottom 4-Tab Navigation Bar */}
      <nav
        aria-label="Main Menu Tabs"
        className="shrink-0 grid grid-cols-4 border-t border-white/10 bg-[#080c16]"
      >
        {(
          [
            { id: 'play', label: 'PLAY', accent: 'bg-rose-500' },
            { id: 'crates', label: 'CRATES', accent: 'bg-rose-500' },
            { id: 'upgrades', label: 'UPGRADES', accent: 'bg-amber-400' },
            { id: 'market', label: 'MARKET', accent: 'bg-emerald-400' },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`menu-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[52px] py-2.5 px-1 text-[11px] font-extrabold tracking-wider whitespace-nowrap transition-colors cursor-pointer relative ${
                isActive
                  ? 'text-white bg-[#101829]'
                  : 'text-slate-400 hover:text-slate-200 bg-transparent'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className={`absolute top-0 left-3 right-3 h-0.5 ${tab.accent}`}
                />
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Compact Playtest & Balance Sandbox Modal */}
      {sandboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Playtest & Balance Sandbox"
          data-testid="playtest-sandbox-modal"
          onClick={() => setSandboxOpen(false)}
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 px-3.5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[344px] rounded-2xl bg-[#0a1020] border border-white/15 p-3.5 shadow-2xl flex flex-col gap-3"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
              <div className="flex items-center gap-1.5 min-w-0">
                <WrenchGeomIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <h2 className="text-xs font-extrabold tracking-wider text-white uppercase truncate">
                  Playtest Sandbox
                </h2>
              </div>
              <button
                type="button"
                data-testid="playtest-sandbox-close"
                aria-label="Close Playtest Sandbox"
                onClick={() => setSandboxOpen(false)}
                className="w-7 h-7 rounded-lg bg-[#111a2e] border border-white/10 text-slate-300 hover:text-white text-sm font-bold flex items-center justify-center cursor-pointer"
              >
                ×
              </button>
            </div>

            {/* Player Level (Lv.1–Lv.30) */}
            <section className="rounded-xl bg-[#0d1527] border border-white/10 p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-slate-200">
                  Player Level
                </span>
                <span className="text-[11px] font-extrabold text-sky-300 tabular-nums whitespace-nowrap">
                  LV.{profile.level}/30 · {sandboxRankTitle}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  data-testid="sandbox-level-minus-1"
                  disabled={profile.level <= 1}
                  onClick={() => handleSetSandboxLevel(profile.level - 1)}
                  className="min-h-[32px] rounded-lg bg-[#141f36] border border-white/10 text-[11px] font-extrabold text-slate-200 hover:border-sky-400/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-transform"
                >
                  -1 LV
                </button>
                <button
                  type="button"
                  data-testid="sandbox-level-plus-1"
                  disabled={profile.level >= 30}
                  onClick={() => handleSetSandboxLevel(profile.level + 1)}
                  className="min-h-[32px] rounded-lg bg-[#141f36] border border-white/10 text-[11px] font-extrabold text-sky-200 hover:border-sky-400/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-transform"
                >
                  +1 LV
                </button>
                <button
                  type="button"
                  data-testid="sandbox-level-plus-5"
                  disabled={profile.level >= 30}
                  onClick={() => handleSetSandboxLevel(profile.level + 5)}
                  className="min-h-[32px] rounded-lg bg-sky-600/25 border border-sky-400/45 text-[11px] font-extrabold text-sky-200 hover:bg-sky-600/35 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-transform"
                >
                  +5 LV
                </button>
              </div>

              {/* Quick-Jump Level Presets */}
              <div className="grid grid-cols-6 gap-1">
                {SANDBOX_LEVEL_PRESETS.map((lv) => {
                  const active = profile.level === lv;
                  return (
                    <button
                      key={lv}
                      type="button"
                      data-testid={`sandbox-level-preset-${lv}`}
                      onClick={() => handleSetSandboxLevel(lv)}
                      className={`min-h-[28px] rounded-md border text-[10px] font-extrabold tabular-nums cursor-pointer transition-colors ${
                        active
                          ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                          : 'bg-[#090f1d] border-white/10 text-slate-400 hover:text-white hover:border-white/25'
                      }`}
                    >
                      Lv.{lv}
                    </button>
                  );
                })}
              </div>

              {/* Live Scaling & Gate Readout */}
              <div className="pt-1 border-t border-white/10 flex flex-col gap-0.5 text-[10px] text-slate-400 tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span>Room Cap: Lv.{sandboxRoomCap}/{ROOM_UPGRADE_MAX_LEVEL}</span>
                  <span>
                    Monster: {Math.round(sandboxScaling.hpMult * 100)}% HP ·{' '}
                    {Math.round(sandboxScaling.dmgMult * 100)}% DMG
                  </span>
                </div>
                <div className="text-[9px] text-slate-500">
                  Syncs Room Caps, Milestone Skins &amp; next-match Lv.{sandboxScaling.accountLevel} AI scaling
                </div>
              </div>
            </section>

            {/* Currencies */}
            <section className="rounded-xl bg-[#0d1527] border border-white/10 p-2.5 flex flex-col gap-2">
              <div className="text-[11px] font-extrabold text-slate-200">
                Currencies
              </div>

              {(
                [
                  {
                    key: 'soulShards',
                    label: 'Soul Shards',
                    color: 'text-amber-300',
                    icon: <ShardGeomIcon className="w-3.5 h-3.5" />,
                    steps: [-100, -10, 50, 500],
                  },
                  {
                    key: 'bloodKeys',
                    label: 'Blood Keys',
                    color: 'text-rose-300',
                    icon: <KeyGeomIcon className="w-3.5 h-3.5" />,
                    steps: [-10, -1, 10, 50],
                  },
                  {
                    key: 'emeralds',
                    label: 'Emeralds',
                    color: 'text-emerald-300',
                    icon: <EmeraldGeomIcon className="w-3.5 h-3.5" />,
                    steps: [-10, -1, 10, 50],
                  },
                ] as const
              ).map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-2 py-1 border-t border-white/10 first:border-t-0 first:pt-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className={`inline-flex items-center gap-1 text-[10px] font-bold ${row.color}`}>
                      {row.icon}
                      <span className="truncate">{row.label}</span>
                    </div>
                    <div className="text-xs font-extrabold text-white tabular-nums">
                      {profile[row.key].toLocaleString()}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {row.steps.map((delta) => {
                      const isMinus = delta < 0;
                      const disabled = isMinus && profile[row.key] <= 0;
                      return (
                        <button
                          key={delta}
                          type="button"
                          data-testid={`sandbox-${row.key}-${delta > 0 ? `plus-${delta}` : `minus-${Math.abs(delta)}`}`}
                          disabled={disabled}
                          onClick={() => handleAdjustSandboxCurrency(row.key, delta)}
                          className={`min-h-[30px] px-1.5 rounded-md border text-[10px] font-extrabold tabular-nums cursor-pointer active:scale-95 transition-transform disabled:opacity-35 disabled:cursor-not-allowed ${
                            isMinus
                              ? 'bg-[#090f1d] border-white/10 text-slate-300 hover:border-rose-400/50'
                              : 'bg-[#142038] border-white/15 text-white hover:border-emerald-400/60'
                          }`}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>

            {/* Footer Controls */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                data-testid="sandbox-reset-lv1"
                onClick={handleResetSandbox}
                className="min-h-[34px] px-3 rounded-lg bg-rose-950/70 border border-rose-500/40 text-[11px] font-extrabold text-rose-200 hover:bg-rose-900/70 cursor-pointer active:scale-95 transition-transform"
              >
                Reset to Lv.1
              </button>
              <button
                type="button"
                onClick={() => setSandboxOpen(false)}
                className="min-h-[34px] px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-[11px] font-extrabold text-white cursor-pointer active:scale-95 transition-transform"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
