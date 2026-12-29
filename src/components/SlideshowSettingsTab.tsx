import React, { useEffect, useState } from 'react';
import { Check, CloudSun, Info } from 'lucide-react';
import {
  SLIDESHOW_POOL_LABELS,
  WEATHER_TAG_LABELS,
} from '../data/defaults';
import {
  LauncherSettings,
  SlideshowPoolKey,
  WallpaperItem,
  WallpaperSourceId,
  WeatherTag,
} from '../types/launcher';
import {
  getAlbumPoolKey,
  normalizeAlbumName,
} from '../utils/albumStorage';
import { getWallpaperSourceId, WALLPAPER_SOURCES } from '../utils/wallpaperSource';
import { armTextInputBorderOnly, isActivelyEditingTextElement } from '../utils/tvTextInput';

export interface NamedAlbumPoolSummary {
  key: string;
  label: string;
  count: number;
}

export interface SlideshowPoolSummary {
  namedAlbums: NamedAlbumPoolSummary[];
  poolCounts: Record<SlideshowPoolKey, number>;
  sourceCounts: Record<WallpaperSourceId, number>;
}

export function computeSlideshowPoolSummary(
  curatedWallpapers: WallpaperItem[],
  localWallpapers: WallpaperItem[],
  customUrlWallpapers: WallpaperItem[]
): SlideshowPoolSummary {
  const albumMap = new Map<string, NamedAlbumPoolSummary>();
  let untaggedLocalCount = 0;
  let untaggedUrlCount = 0;

  for (const item of localWallpapers) {
    const key = getAlbumPoolKey(item.album);
    if (key) {
      const existing = albumMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        albumMap.set(key, {
          key,
          label: normalizeAlbumName(item.album),
          count: 1,
        });
      }
    } else {
      untaggedLocalCount += 1;
    }
  }

  for (const item of customUrlWallpapers) {
    const key = getAlbumPoolKey(item.album);
    if (key) {
      const existing = albumMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        albumMap.set(key, {
          key,
          label: normalizeAlbumName(item.album),
          count: 1,
        });
      }
    } else {
      untaggedUrlCount += 1;
    }
  }

  const namedAlbums = Array.from(albumMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
  );

  const poolCounts: Record<SlideshowPoolKey, number> = {
    nature: 0,
    landscape: 0,
    seascapes: 0,
    animals: 0,
    space: 0,
    satellite: 0,
    'classical-art': 0,
    'abstract-art': 0,
    'ink-art': 0,
    architecture: 0,
    geometric: 0,
    'local-album': untaggedLocalCount,
    'custom-urls': untaggedUrlCount,
  };
  for (const item of curatedWallpapers) {
    if (item.category) poolCounts[item.category] += 1;
  }

  const sourceCounts: Record<WallpaperSourceId, number> = {
    wikimedia: 0,
    nasa: 0,
    cleveland: 0,
    artic: 0,
    openverse: 0,
    polyhaven: 0,
    local: 0,
    'custom-url': 0,
    other: 0,
  };
  for (const item of curatedWallpapers) {
    sourceCounts[getWallpaperSourceId(item)] += 1;
  }
  for (const item of localWallpapers) {
    sourceCounts[getWallpaperSourceId(item)] += 1;
  }
  for (const item of customUrlWallpapers) {
    sourceCounts[getWallpaperSourceId(item)] += 1;
  }

  return { namedAlbums, poolCounts, sourceCounts };
}

export function getSlideshowTabNavigationRows(
  namedAlbums: NamedAlbumPoolSummary[],
  cols: number,
  visibleSourceIds: WallpaperSourceId[] = [],
  hasExcludedSources = false
): string[][] {
  const safeCols = Math.max(1, cols);
  const rows: string[][] = [
    ['fs-slide-sync-weather'],
    [
      'fs-slide-interval-0',
      'fs-slide-interval-20',
      'fs-slide-interval-45',
      'fs-slide-interval-90',
      'fs-slide-interval-120',
      'fs-slide-interval-180',
      'fs-slide-interval-240',
    ],
    ['fs-slide-ambient-autostart'],
    ['fs-slide-ambient-prevent-stock', 'fs-slide-ambient-prevent-stock-info'],
    [
      'fs-slide-ambient-rate-0',
      'fs-slide-ambient-rate-10',
      'fs-slide-ambient-rate-15',
      'fs-slide-ambient-rate-20',
      'fs-slide-ambient-rate-30',
      'fs-slide-ambient-rate-45',
      'fs-slide-ambient-rate-60',
      'fs-slide-ambient-rate-90',
    ],
    [
      'fs-slide-ambient-idle-15',
      'fs-slide-ambient-idle-30',
      'fs-slide-ambient-idle-60',
      'fs-slide-ambient-idle-120',
      'fs-slide-ambient-idle-300',
      'fs-slide-ambient-idle-600',
      'fs-slide-ambient-idle-900',
    ],
    [
      'fs-slide-ambient-idle-input',
      'fs-slide-ambient-idle-unit',
      'fs-slide-ambient-idle-apply',
    ],
    [
      'fs-slide-ambient-ui-3',
      'fs-slide-ambient-ui-5',
      'fs-slide-ambient-ui-10',
      'fs-slide-ambient-ui-15',
      'fs-slide-ambient-ui-30',
    ],
    [
      'fs-slide-ambient-ui-input',
      'fs-slide-ambient-ui-unit',
      'fs-slide-ambient-ui-apply',
    ],
    ['fs-slide-pools-select-all'],
  ];

  const poolKeys = Object.keys(SLIDESHOW_POOL_LABELS) as SlideshowPoolKey[];
  for (let i = 0; i < poolKeys.length; i += safeCols) {
    rows.push(poolKeys.slice(i, i + safeCols).map((k) => `fs-slide-pool-${k}`));
  }
  for (let i = 0; i < namedAlbums.length; i += safeCols) {
    rows.push(namedAlbums.slice(i, i + safeCols).map((a) => `fs-slide-custom-album-${a.key}`));
  }
  if (visibleSourceIds.length > 0) {
    if (hasExcludedSources) {
      rows.push(['fs-slide-sources-include-all']);
    }
    for (let i = 0; i < visibleSourceIds.length; i += safeCols) {
      rows.push(
        visibleSourceIds.slice(i, i + safeCols).map((id) => `fs-slide-source-${id}`)
      );
    }
  }

  return rows;
}

function splitDurationDraft(
  totalSec: number,
  preferMinutes: boolean
): { value: string; unit: 'sec' | 'min' } {
  const safe = Math.max(1, Math.round(totalSec));
  if ((preferMinutes && safe >= 60) || (safe >= 60 && safe % 60 === 0)) {
    const mins = safe / 60;
    return {
      value: Number.isInteger(mins) ? String(mins) : mins.toFixed(1),
      unit: 'min',
    };
  }
  return { value: String(safe), unit: 'sec' };
}

function formatDurationSummary(totalSec: number): string {
  const safe = Math.max(1, Math.round(totalSec));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
}

interface SlideshowSettingsTabProps {
  settings: LauncherSettings;
  activeWeatherTag: WeatherTag | null;
  activePoolCount: number;
  usedWeatherFallback: boolean;
  namedAlbums: NamedAlbumPoolSummary[];
  poolCounts: Record<SlideshowPoolKey, number>;
  sourceCounts: Record<WallpaperSourceId, number>;
  visibleSourceIds: WallpaperSourceId[];
  focusedId: string;
  setFocus: (id: string) => void;
  setControlRef: (id: string) => (el: HTMLElement | null) => void;
  controlRefs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  stockAmbientInfoBtnRef: React.MutableRefObject<HTMLButtonElement | null>;
  onOpenStockAmbientInfo: () => void;
  onUpdateSettings: (patch: Partial<LauncherSettings>) => void;
  onChangeSlideshowInterval: (sec: number) => void;
  onToggleSlideshowPool: (poolKey: SlideshowPoolKey) => void;
  onToggleCustomAlbumPool: (albumKey: string) => void;
  onSetAllSlideshowPools: (enabled: boolean, albumKeys: string[]) => void;
  onToggleExcludedSource: (sourceId: WallpaperSourceId) => void;
  onClearExcludedSources: () => void;
}

export const SlideshowSettingsTab: React.FC<SlideshowSettingsTabProps> = ({
  settings,
  activeWeatherTag,
  activePoolCount,
  usedWeatherFallback,
  namedAlbums,
  poolCounts,
  sourceCounts,
  visibleSourceIds,
  focusedId,
  setFocus,
  setControlRef,
  controlRefs,
  stockAmbientInfoBtnRef,
  onOpenStockAmbientInfo,
  onUpdateSettings,
  onChangeSlideshowInterval,
  onToggleSlideshowPool,
  onToggleCustomAlbumPool,
  onSetAllSlideshowPools,
  onToggleExcludedSource,
  onClearExcludedSources,
}) => {
  const {
    slideshowIntervalSec,
    autoStartAmbientMode,
    preventStockAmbientMode,
    ambientInactivitySec,
    ambientSlideshowIntervalSec,
    ambientUiHideSec,
    slideshowPools,
    customAlbumPools,
    excludedSources = [],
    syncBackgroundToWeather,
  } = settings;
  const excludedSourceSet = new Set<WallpaperSourceId>(excludedSources);
  const visibleSources = visibleSourceIds
    .map((id) => WALLPAPER_SOURCES.find((s) => s.id === id))
    .filter((s): s is (typeof WALLPAPER_SOURCES)[number] => Boolean(s));
  const activeSourcesCount = visibleSources.filter(
    (s) => !excludedSourceSet.has(s.id)
  ).length;

  const [inactivityDraftValue, setInactivityDraftValue] = useState<string>(
    () => splitDurationDraft(ambientInactivitySec, true).value
  );
  const [inactivityDraftUnit, setInactivityDraftUnit] = useState<'sec' | 'min'>(
    () => splitDurationDraft(ambientInactivitySec, true).unit
  );
  const [uiHideDraftValue, setUiHideDraftValue] = useState<string>(
    () => splitDurationDraft(ambientUiHideSec, false).value
  );
  const [uiHideDraftUnit, setUiHideDraftUnit] = useState<'sec' | 'min'>(
    () => splitDurationDraft(ambientUiHideSec, false).unit
  );
  const [ambientDurationError, setAmbientDurationError] = useState<string | null>(null);

  useEffect(() => {
    const next = splitDurationDraft(ambientInactivitySec, true);
    setInactivityDraftValue(next.value);
    setInactivityDraftUnit(next.unit);
  }, [ambientInactivitySec]);

  useEffect(() => {
    const next = splitDurationDraft(ambientUiHideSec, false);
    setUiHideDraftValue(next.value);
    setUiHideDraftUnit(next.unit);
  }, [ambientUiHideSec]);

  const poolKeys = Object.keys(SLIDESHOW_POOL_LABELS) as SlideshowPoolKey[];
  const selectedPoolsCount =
    poolKeys.filter((k) => Boolean(slideshowPools[k])).length +
    namedAlbums.filter((a) => customAlbumPools[a.key] !== false).length;
  const totalPoolsCount = poolKeys.length + namedAlbums.length;
  const allPoolsSelected =
    totalPoolsCount > 0 && selectedPoolsCount === totalPoolsCount;

  const applyIdleDraft = (unitOverride?: 'sec' | 'min', silentIfInvalid = false) => {
    const num = Number.parseFloat(inactivityDraftValue.trim());
    if (!Number.isFinite(num) || num <= 0) {
      if (!silentIfInvalid) {
        setAmbientDurationError('Enter a positive inactivity time.');
      }
      return;
    }
    const activeUnit = unitOverride ?? inactivityDraftUnit;
    const rawSec = activeUnit === 'min' ? num * 60 : num;
    const clamped = Math.min(86400, Math.max(10, Math.round(rawSec)));
    setAmbientDurationError(null);
    onUpdateSettings({ ambientInactivitySec: clamped });
  };

  const applyUiHideDraft = (unitOverride?: 'sec' | 'min', silentIfInvalid = false) => {
    const num = Number.parseFloat(uiHideDraftValue.trim());
    if (!Number.isFinite(num) || num <= 0) {
      if (!silentIfInvalid) {
        setAmbientDurationError('Enter a positive UI hide time.');
      }
      return;
    }
    const activeUnit = unitOverride ?? uiHideDraftUnit;
    const rawSec = activeUnit === 'min' ? num * 60 : num;
    const clamped = Math.min(3600, Math.max(1, Math.round(rawSec)));
    setAmbientDurationError(null);
    onUpdateSettings({ ambientUiHideSec: clamped });
  };

  return (
    <div className="space-y-2">
      {/* Sync Background to Weather */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/8 text-white">
            <CloudSun size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-white">
              Sync Background to Weather
            </div>
            <p className="mt-0.5 text-xs text-white/60">
              {syncBackgroundToWeather
                ? activeWeatherTag
                  ? `Active (${WEATHER_TAG_LABELS[activeWeatherTag]}) · Slideshow uses ${WEATHER_TAG_LABELS[activeWeatherTag]} & None (${activePoolCount} ready${
                      usedWeatherFallback ? ', fallback active' : ''
                    })`
                  : `Enabled · Waiting for weather forecast (${activePoolCount} ready)`
                : `Off · Rotating all ${activePoolCount} checked slideshow images`}
            </p>
          </div>
        </div>
        <button
          ref={setControlRef('fs-slide-sync-weather')}
          type="button"
          data-tv-focus={focusedId === 'fs-slide-sync-weather' ? 'true' : undefined}
          onFocus={() => setFocus('fs-slide-sync-weather')}
          onClick={() => {
            setFocus('fs-slide-sync-weather');
            onUpdateSettings({
              syncBackgroundToWeather: !syncBackgroundToWeather,
            });
          }}
          className={`min-h-[34px] shrink-0 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
            syncBackgroundToWeather
              ? 'bg-white text-[#07080A]'
              : 'border border-white/15 bg-white/8 text-white hover:bg-white/15'
          }`}
        >
          {syncBackgroundToWeather ? 'Synced' : 'Off'}
        </button>
      </div>

      {/* Main Page Background Auto-Advance */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-white/90 sm:text-sm">
            Main Page Background Auto-Advance
          </div>
          <p className="mt-0.5 text-xs text-white/55">
            {slideshowIntervalSec <= 0
              ? 'Off · Current background stays pinned on Home (Ambient Mode restores it on exit)'
              : `Advances automatically on Home every ${slideshowIntervalSec}s`}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { sec: 0, label: 'Off' },
            { sec: 20, label: '20s' },
            { sec: 45, label: '45s' },
            { sec: 90, label: '90s' },
            { sec: 120, label: '120s' },
            { sec: 180, label: '180s' },
            { sec: 240, label: '240s' },
          ].map((opt) => {
            const controlId = `fs-slide-interval-${opt.sec}`;
            const selected =
              opt.sec === 0
                ? slideshowIntervalSec <= 0
                : slideshowIntervalSec === opt.sec;
            return (
              <button
                ref={setControlRef(controlId)}
                key={opt.sec}
                type="button"
                data-tv-focus={focusedId === controlId ? 'true' : undefined}
                onFocus={() => setFocus(controlId)}
                onClick={() => {
                  setFocus(controlId);
                  onChangeSlideshowInterval(opt.sec);
                }}
                className={`min-h-[34px] whitespace-nowrap rounded-xl px-2.5 text-xs font-medium tabular-nums transition-colors ${
                  selected
                    ? 'bg-white font-semibold text-[#07080A]'
                    : 'border border-white/15 bg-white/5 text-white/75 hover:bg-white/12'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Ambient Mode Screen Saver */}
      <div className="space-y-2.5 rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white sm:text-sm">
              Ambient Mode Screen Saver
            </div>
            <p className="mt-0.5 text-xs text-white/60 tabular-nums">
              {autoStartAmbientMode
                ? `Auto-starts after ${formatDurationSummary(ambientInactivitySec)} idle on Home · ${
                    ambientSlideshowIntervalSec <= 0
                      ? 'Slide rotation off'
                      : `Slides every ${ambientSlideshowIntervalSec}s`
                  } · UI hides after ${formatDurationSummary(ambientUiHideSec)}`
                : `Auto-start off · Open anytime by pressing Up · ${
                    ambientSlideshowIntervalSec <= 0
                      ? 'Slide rotation off'
                      : `Slides every ${ambientSlideshowIntervalSec}s`
                  }`}
            </p>
          </div>
          <button
            ref={setControlRef('fs-slide-ambient-autostart')}
            type="button"
            data-tv-focus={
              focusedId === 'fs-slide-ambient-autostart' ? 'true' : undefined
            }
            onFocus={() => setFocus('fs-slide-ambient-autostart')}
            onClick={() => {
              setFocus('fs-slide-ambient-autostart');
              onUpdateSettings({
                autoStartAmbientMode: !autoStartAmbientMode,
              });
            }}
            className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              autoStartAmbientMode
                ? 'bg-white text-[#07080A]'
                : 'border border-white/15 bg-white/8 text-white hover:bg-white/15'
            }`}
          >
            {autoStartAmbientMode ? 'Auto-Start On' : 'Auto-Start Off'}
          </button>
        </div>

        {/* Prevent Stock Google Ambient Mode */}
        <div className="flex flex-wrap items-start justify-between gap-2.5 border-t border-white/10 pt-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white sm:text-sm">
              Prevent Stock Google Ambient Mode
            </div>
            <p className="mt-0.5 text-xs text-white/65">
              {preventStockAmbientMode
                ? 'Keeps the launcher awake and diverts idle app screensavers to Ambient TV Mode'
                : 'Keep screen on & screensaver diversion disabled · Default Android TV behavior applies'}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-white/50">
              Requires the Ambient TV Home Button accessibility service to catch idle app
              screensavers automatically, or pick Ambient TV Mode in Screen Saver settings.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
            <button
              ref={setControlRef('fs-slide-ambient-prevent-stock')}
              type="button"
              data-tv-focus={
                focusedId === 'fs-slide-ambient-prevent-stock' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-prevent-stock')}
              onClick={() => {
                setFocus('fs-slide-ambient-prevent-stock');
                onUpdateSettings({
                  preventStockAmbientMode: !preventStockAmbientMode,
                });
              }}
              className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                preventStockAmbientMode
                  ? 'bg-white text-[#07080A]'
                  : 'border border-white/15 bg-white/8 text-white hover:bg-white/15'
              }`}
            >
              {preventStockAmbientMode ? 'Prevent Stock On' : 'Prevent Stock Off'}
            </button>
            <button
              ref={(el) => {
                setControlRef('fs-slide-ambient-prevent-stock-info')(el);
                stockAmbientInfoBtnRef.current = el;
              }}
              type="button"
              data-tv-focus={
                focusedId === 'fs-slide-ambient-prevent-stock-info'
                  ? 'true'
                  : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-prevent-stock-info')}
              onClick={() => {
                setFocus('fs-slide-ambient-prevent-stock-info');
                onOpenStockAmbientInfo();
              }}
              aria-label="About stock Ambient Mode and built-in system screensaver"
              title="About system screensaver behavior"
              className="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/8 text-white/80 transition-colors hover:bg-white/15 hover:text-white"
            >
              <Info size={15} />
            </button>
          </div>
        </div>

        {/* Ambient Mode Slide Change Rate */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-white/90">
              Ambient Mode Slide Rate
            </div>
            <p className="mt-0.5 text-[11px] text-white/55 tabular-nums">
              {ambientSlideshowIntervalSec <= 0
                ? 'Off · Holds current slide while in Ambient Mode'
                : `Changes Ambient slides every ${ambientSlideshowIntervalSec}s`}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { sec: 0, label: 'Off' },
              { sec: 10, label: '10s' },
              { sec: 15, label: '15s' },
              { sec: 20, label: '20s' },
              { sec: 30, label: '30s' },
              { sec: 45, label: '45s' },
              { sec: 60, label: '60s' },
              { sec: 90, label: '90s' },
            ].map((opt) => {
              const controlId = `fs-slide-ambient-rate-${opt.sec}`;
              return (
                <button
                  ref={setControlRef(controlId)}
                  key={opt.sec}
                  type="button"
                  data-tv-focus={focusedId === controlId ? 'true' : undefined}
                  onFocus={() => setFocus(controlId)}
                  onClick={() => {
                    setFocus(controlId);
                    onUpdateSettings({
                      ambientSlideshowIntervalSec: Math.max(0, Math.round(opt.sec)),
                    });
                  }}
                  className={`min-h-[32px] whitespace-nowrap rounded-xl px-2.5 text-xs font-medium tabular-nums transition-colors ${
                    ambientSlideshowIntervalSec === opt.sec
                      ? 'bg-white font-semibold text-[#07080A]'
                      : 'border border-white/15 bg-white/5 text-white/75 hover:bg-white/12'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Start Ambient Mode After Inactivity */}
        <div className="space-y-1.5 border-t border-white/10 pt-2">
          <div>
            <div className="text-xs font-medium text-white/90">
              Start Ambient Mode After Inactivity
            </div>
            <p className="mt-0.5 text-[11px] text-white/55 tabular-nums">
              Starts after {formatDurationSummary(ambientInactivitySec)} with no button press or launched app on Home (min 10s)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { sec: 15, label: '15s' },
              { sec: 30, label: '30s' },
              { sec: 60, label: '1m' },
              { sec: 120, label: '2m' },
              { sec: 300, label: '5m' },
              { sec: 600, label: '10m' },
              { sec: 900, label: '15m' },
            ].map((opt) => {
              const controlId = `fs-slide-ambient-idle-${opt.sec}`;
              return (
                <button
                  ref={setControlRef(controlId)}
                  key={opt.sec}
                  type="button"
                  data-tv-focus={focusedId === controlId ? 'true' : undefined}
                  onFocus={() => setFocus(controlId)}
                  onClick={() => {
                    setFocus(controlId);
                    setAmbientDurationError(null);
                    onUpdateSettings({
                      ambientInactivitySec: Math.min(86400, Math.max(10, Math.round(opt.sec))),
                    });
                  }}
                  className={`min-h-[32px] whitespace-nowrap rounded-xl px-2.5 text-xs font-medium tabular-nums transition-colors ${
                    ambientInactivitySec === opt.sec
                      ? 'bg-white font-semibold text-[#07080A]'
                      : 'border border-white/15 bg-white/5 text-white/75 hover:bg-white/12'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <input
              ref={setControlRef('fs-slide-ambient-idle-input')}
              type="text"
              inputMode="decimal"
              value={inactivityDraftValue}
              data-tv-focus={
                focusedId === 'fs-slide-ambient-idle-input' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-idle-input')}
              onBlur={(e) => {
                const nextFocused = e.relatedTarget as HTMLElement | null;
                if (
                  nextFocused &&
                  (nextFocused === controlRefs.current['fs-slide-ambient-idle-unit'] ||
                    nextFocused === controlRefs.current['fs-slide-ambient-idle-apply'])
                ) {
                  return;
                }
                applyIdleDraft(undefined, true);
              }}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  isActivelyEditingTextElement(e.currentTarget)
                ) {
                  e.preventDefault();
                  armTextInputBorderOnly(e.currentTarget);
                  applyIdleDraft();
                }
              }}
              onChange={(e) => {
                setInactivityDraftValue(e.target.value);
                if (ambientDurationError) setAmbientDurationError(null);
              }}
              placeholder="5"
              aria-label="Custom inactivity delay value"
              className="min-h-[34px] w-24 rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white tabular-nums placeholder:text-white/40 focus:border-white/50 focus:outline-none"
            />
            <button
              ref={setControlRef('fs-slide-ambient-idle-unit')}
              type="button"
              data-tv-focus={
                focusedId === 'fs-slide-ambient-idle-unit' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-idle-unit')}
              onClick={() => {
                setFocus('fs-slide-ambient-idle-unit');
                const nextUnit = inactivityDraftUnit === 'min' ? 'sec' : 'min';
                setInactivityDraftUnit(nextUnit);
                applyIdleDraft(nextUnit, true);
              }}
              aria-label="Toggle inactivity unit between seconds and minutes"
              className="min-h-[34px] whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
            >
              {inactivityDraftUnit === 'min' ? 'min' : 'sec'}
            </button>
            <button
              ref={setControlRef('fs-slide-ambient-idle-apply')}
              type="button"
              data-tv-focus={
                focusedId === 'fs-slide-ambient-idle-apply' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-idle-apply')}
              onClick={() => {
                setFocus('fs-slide-ambient-idle-apply');
                applyIdleDraft();
              }}
              className="min-h-[34px] whitespace-nowrap rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
            >
              Apply
            </button>
          </div>
        </div>

        {/* Hide Ambient Mode UI After */}
        <div className="space-y-1.5 border-t border-white/10 pt-2">
          <div>
            <div className="text-xs font-medium text-white/90">
              Hide Ambient Mode UI After
            </div>
            <p className="mt-0.5 text-[11px] text-white/55 tabular-nums">
              Title, arrows, and return chevron fade out after {formatDurationSummary(ambientUiHideSec)} and stay hidden across auto-slides
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { sec: 3, label: '3s' },
              { sec: 5, label: '5s' },
              { sec: 10, label: '10s' },
              { sec: 15, label: '15s' },
              { sec: 30, label: '30s' },
            ].map((opt) => {
              const controlId = `fs-slide-ambient-ui-${opt.sec}`;
              return (
                <button
                  ref={setControlRef(controlId)}
                  key={opt.sec}
                  type="button"
                  data-tv-focus={focusedId === controlId ? 'true' : undefined}
                  onFocus={() => setFocus(controlId)}
                  onClick={() => {
                    setFocus(controlId);
                    setAmbientDurationError(null);
                    onUpdateSettings({
                      ambientUiHideSec: Math.min(3600, Math.max(1, Math.round(opt.sec))),
                    });
                  }}
                  className={`min-h-[32px] whitespace-nowrap rounded-xl px-2.5 text-xs font-medium tabular-nums transition-colors ${
                    ambientUiHideSec === opt.sec
                      ? 'bg-white font-semibold text-[#07080A]'
                      : 'border border-white/15 bg-white/5 text-white/75 hover:bg-white/12'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <input
              ref={setControlRef('fs-slide-ambient-ui-input')}
              type="text"
              inputMode="decimal"
              value={uiHideDraftValue}
              data-tv-focus={
                focusedId === 'fs-slide-ambient-ui-input' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-ui-input')}
              onBlur={(e) => {
                const nextFocused = e.relatedTarget as HTMLElement | null;
                if (
                  nextFocused &&
                  (nextFocused === controlRefs.current['fs-slide-ambient-ui-unit'] ||
                    nextFocused === controlRefs.current['fs-slide-ambient-ui-apply'])
                ) {
                  return;
                }
                applyUiHideDraft(undefined, true);
              }}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  isActivelyEditingTextElement(e.currentTarget)
                ) {
                  e.preventDefault();
                  armTextInputBorderOnly(e.currentTarget);
                  applyUiHideDraft();
                }
              }}
              onChange={(e) => {
                setUiHideDraftValue(e.target.value);
                if (ambientDurationError) setAmbientDurationError(null);
              }}
              placeholder="10"
              aria-label="Custom Ambient UI hide delay value"
              className="min-h-[34px] w-24 rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white tabular-nums placeholder:text-white/40 focus:border-white/50 focus:outline-none"
            />
            <button
              ref={setControlRef('fs-slide-ambient-ui-unit')}
              type="button"
              data-tv-focus={
                focusedId === 'fs-slide-ambient-ui-unit' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-ui-unit')}
              onClick={() => {
                setFocus('fs-slide-ambient-ui-unit');
                const nextUnit = uiHideDraftUnit === 'min' ? 'sec' : 'min';
                setUiHideDraftUnit(nextUnit);
                applyUiHideDraft(nextUnit, true);
              }}
              aria-label="Toggle UI hide unit between seconds and minutes"
              className="min-h-[34px] whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
            >
              {uiHideDraftUnit === 'min' ? 'min' : 'sec'}
            </button>
            <button
              ref={setControlRef('fs-slide-ambient-ui-apply')}
              type="button"
              data-tv-focus={
                focusedId === 'fs-slide-ambient-ui-apply' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-ambient-ui-apply')}
              onClick={() => {
                setFocus('fs-slide-ambient-ui-apply');
                applyUiHideDraft();
              }}
              className="min-h-[34px] whitespace-nowrap rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
            >
              Apply
            </button>
          </div>
        </div>

        {ambientDurationError && (
          <p className="text-xs text-amber-300">{ambientDurationError}</p>
        )}
      </div>

      {/* Active Slideshow Pools */}
      <div className="rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white sm:text-sm">
              Include in Active Slideshow
            </div>
            <p className="mt-0.5 text-xs text-white/55">
              Pick curated categories, untagged local/URL items, and named albums
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="tabular-nums text-[11px] text-white/55">
              {selectedPoolsCount} of {totalPoolsCount} selected
            </span>
            <button
              ref={setControlRef('fs-slide-pools-select-all')}
              type="button"
              data-tv-focus={
                focusedId === 'fs-slide-pools-select-all' ? 'true' : undefined
              }
              onFocus={() => setFocus('fs-slide-pools-select-all')}
              onClick={() => {
                setFocus('fs-slide-pools-select-all');
                onSetAllSlideshowPools(
                  !allPoolsSelected,
                  namedAlbums.map((a) => a.key)
                );
              }}
              className={`inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors ${
                allPoolsSelected
                  ? 'bg-white text-[#07080A] hover:bg-white/90'
                  : 'border border-white/20 bg-white/8 text-white hover:bg-white/15'
              }`}
            >
              {allPoolsSelected ? 'Clear All' : 'Select All'}
            </button>
          </div>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {poolKeys.map((key) => {
            const checked = slideshowPools[key];
            const controlId = `fs-slide-pool-${key}`;
            const poolLabel =
              namedAlbums.length > 0 &&
              (key === 'local-album' || key === 'custom-urls')
                ? `${SLIDESHOW_POOL_LABELS[key]} (Untagged)`
                : SLIDESHOW_POOL_LABELS[key];
            return (
              <button
                ref={setControlRef(controlId)}
                key={key}
                type="button"
                role="checkbox"
                aria-checked={checked}
                data-tv-focus={focusedId === controlId ? 'true' : undefined}
                onFocus={() => setFocus(controlId)}
                onClick={() => {
                  setFocus(controlId);
                  onToggleSlideshowPool(key);
                }}
                className={`flex min-h-[36px] items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition-colors ${
                  checked
                    ? 'border-white/35 bg-white/12 text-white'
                    : 'border-white/10 bg-black/25 text-white/60 hover:bg-white/5'
                }`}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? 'border-white bg-white text-[#07080A]'
                        : 'border-white/35 bg-transparent'
                    }`}
                  >
                    {checked && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="truncate font-medium">{poolLabel}</span>
                </span>
                <span className="shrink-0 text-[11px] text-white/50 tabular-nums">
                  {poolCounts[key]}
                </span>
              </button>
            );
          })}
        </div>

        {namedAlbums.length > 0 && (
          <div className="mt-2.5 border-t border-white/10 pt-2.5">
            <div className="text-xs font-medium text-white/85">Custom Albums</div>
            <p className="mt-0.5 text-[11px] text-white/50">
              Toggle seasonal or event albums independently from untagged Local Photos &amp; Custom URLs
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {namedAlbums.map((album) => {
                const checked = customAlbumPools[album.key] !== false;
                const controlId = `fs-slide-custom-album-${album.key}`;
                return (
                  <button
                    ref={setControlRef(controlId)}
                    key={album.key}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    data-tv-focus={focusedId === controlId ? 'true' : undefined}
                    onFocus={() => setFocus(controlId)}
                    onClick={() => {
                      setFocus(controlId);
                      onToggleCustomAlbumPool(album.key);
                    }}
                    className={`flex min-h-[36px] items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      checked
                        ? 'border-white/35 bg-white/12 text-white'
                        : 'border-white/10 bg-black/25 text-white/60 hover:bg-white/5'
                    }`}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? 'border-white bg-white text-[#07080A]'
                            : 'border-white/35 bg-transparent'
                        }`}
                      >
                        {checked && <Check size={12} strokeWidth={3} />}
                      </span>
                      <span className="truncate font-medium">{album.label}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-white/50 tabular-nums">
                      {album.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Include by Source */}
      {visibleSources.length > 0 && (
        <div className="rounded-xl border border-white/12 bg-white/[0.04] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white sm:text-sm">
                Include by Source
              </div>
              <p className="mt-0.5 text-xs text-white/55">
                Uncheck a source to keep all of its images out of the slideshow without deleting them
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="tabular-nums text-[11px] text-white/55">
                {activeSourcesCount} of {visibleSources.length} active
              </span>
              {excludedSources.length > 0 && (
                <button
                  ref={setControlRef('fs-slide-sources-include-all')}
                  type="button"
                  data-tv-focus={
                    focusedId === 'fs-slide-sources-include-all' ? 'true' : undefined
                  }
                  onFocus={() => setFocus('fs-slide-sources-include-all')}
                  onClick={() => {
                    setFocus('fs-slide-sources-include-all');
                    onClearExcludedSources();
                  }}
                  className="inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-white/20 bg-white/8 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/15"
                >
                  Include All
                </button>
              )}
            </div>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {visibleSources.map((src) => {
              const checked = !excludedSourceSet.has(src.id);
              const controlId = `fs-slide-source-${src.id}`;
              return (
                <button
                  ref={setControlRef(controlId)}
                  key={src.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  data-tv-focus={focusedId === controlId ? 'true' : undefined}
                  onFocus={() => setFocus(controlId)}
                  onClick={() => {
                    setFocus(controlId);
                    onToggleExcludedSource(src.id);
                  }}
                  className={`flex min-h-[36px] items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition-colors ${
                    checked
                      ? 'border-white/35 bg-white/12 text-white'
                      : 'border-white/10 bg-black/25 text-white/55 hover:bg-white/5'
                  }`}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? 'border-white bg-white text-[#07080A]'
                          : 'border-white/35 bg-transparent'
                      }`}
                    >
                      {checked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span className="truncate font-medium">{src.shortLabel}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-white/50 tabular-nums">
                    {sourceCounts[src.id] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
