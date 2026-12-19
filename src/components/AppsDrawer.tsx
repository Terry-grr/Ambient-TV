import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gamepad2,
  Plus,
} from 'lucide-react';
import {
  AnimationQuality,
  AppDrawerSortMode,
  AppItem,
  FerrofluidIntensity,
  WeatherState,
} from '../types/launcher';
import { APP_DRAWER_SORT_LABELS } from '../utils/appDrawerSort';
import {
  DrawerMoveBlockedReason,
  DrawerMoveTarget,
  resolveHomeRowClasses,
} from '../utils/homeRowLayout';
import { AppTile } from './AppTile';
import { FerrofluidAura } from './FerrofluidAura';
import { LauncherClock } from './LauncherClock';
import { WeatherWidget } from './WeatherWidget';

interface AppsDrawerProps {
  apps: AppItem[];
  homeAppCount: number;
  maxHomeApps: number;
  focusedIndex: number;
  isEditingPositions: boolean;
  movingAppId: string | null;
  editCursor: DrawerMoveTarget | null;
  moveBlockedReason?: DrawerMoveBlockedReason;
  sortMode: AppDrawerSortMode;
  showClock: boolean;
  clockFormat: '12h' | '24h';
  isPageVisible?: boolean;
  weather: WeatherState;
  ferrofluidIntensity: FerrofluidIntensity;
  animationQuality?: AnimationQuality;
  liteMode?: boolean;
  onFocusIndex: (index: number) => void;
  onSelectApp: (app: AppItem, index: number) => void;
  onLongPressApp: (app: AppItem) => void;
  onSelectTargetSlot?: (target: DrawerMoveTarget) => void;
  onFocusTargetSlot?: (target: DrawerMoveTarget) => void;
  onMoveAcrossDivider?: (direction: 'to-home' | 'to-installed') => void;
  onDoneEditing: () => void;
  onOpenSortDrawer?: () => void;
  onOpenArcade?: () => void;
  arcadeDiscovered?: boolean;
  onRowWidthChange?: (width: number) => void;
  onOpenWeatherDetail: () => void;
  onBackHome: () => void;
}

const ADD_HOME_KEY = '__add_to_home__';
const MOVE_BELOW_KEY = '__move_below_line__';

export const AppsDrawer: React.FC<AppsDrawerProps> = ({
  apps,
  homeAppCount,
  maxHomeApps,
  focusedIndex,
  isEditingPositions,
  movingAppId,
  editCursor,
  moveBlockedReason = null,
  sortMode,
  showClock,
  clockFormat,
  isPageVisible = true,
  weather,
  ferrofluidIntensity,
  animationQuality,
  liteMode = false,
  onFocusIndex,
  onSelectApp,
  onLongPressApp,
  onSelectTargetSlot,
  onFocusTargetSlot,
  onMoveAcrossDivider,
  onDoneEditing,
  onOpenSortDrawer,
  onOpenArcade,
  arcadeDiscovered = false,
  onRowWidthChange,
  onOpenWeatherDetail,
  onBackHome,
}) => {
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const homeRowRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<Record<string, HTMLElement | null>>({});
  const [measuredRowWidth, setMeasuredRowWidth] = useState<number>(0);

  const getTileEl = useCallback((key: string) => tileRefs.current[key] ?? null, []);

  const effectiveQuality: AnimationQuality =
    animationQuality ?? (liteMode ? 'smooth' : 'polished');
  const instantScroll =
    effectiveQuality === 'basic' ||
    (liteMode &&
      effectiveQuality !== 'polished' &&
      effectiveQuality !== 'fluid' &&
      effectiveQuality !== 'spotlight');

  const safeHomeCount =
    apps.length > 0 ? Math.max(1, Math.min(homeAppCount, apps.length)) : 0;
  const pinnedApps = apps.slice(0, safeHomeCount);
  const drawerApps = apps.slice(safeHomeCount);
  const movingIndex =
    isEditingPositions && movingAppId
      ? apps.findIndex((a) => a.id === movingAppId)
      : -1;
  const movingApp = movingIndex >= 0 ? apps[movingIndex] : null;
  const movingIsInHome = movingIndex >= 0 && movingIndex < safeHomeCount;
  const showAddHomeSlot = Boolean(
    isEditingPositions &&
      movingApp &&
      !movingIsInHome &&
      safeHomeCount < maxHomeApps
  );

  const isCursorOnAddHome = Boolean(
    showAddHomeSlot &&
      editCursor?.zone === 'home' &&
      editCursor.index === safeHomeCount
  );
  const isCursorOnMoveBelow = Boolean(
    isEditingPositions &&
      movingApp &&
      movingIsInHome &&
      drawerApps.length === 0 &&
      editCursor?.zone === 'installed'
  );

  const activeIndex =
    movingApp && editCursor
      ? isCursorOnAddHome || isCursorOnMoveBelow
        ? -1
        : editCursor.index
      : focusedIndex;

  const activeKey = isCursorOnAddHome
    ? ADD_HOME_KEY
    : isCursorOnMoveBelow
    ? MOVE_BELOW_KEY
    : apps[activeIndex]?.id ?? apps[0]?.id ?? null;

  useEffect(() => {
    const el = homeRowRef.current;
    if (!el) return;
    const reportWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) {
        setMeasuredRowWidth(w);
        onRowWidthChange?.(w);
      }
    };
    reportWidth();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', reportWidth);
      return () => window.removeEventListener('resize', reportWidth);
    }
    const ro = new ResizeObserver(reportWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onRowWidthChange]);

  const rowLayout = resolveHomeRowClasses(
    Math.max(1, pinnedApps.length + (showAddHomeSlot ? 1 : 0)),
    measuredRowWidth
  );

  const isFocusInHome = Boolean(
    (movingApp && editCursor?.zone === 'home') ||
      (!movingApp && focusedIndex < safeHomeCount)
  );

  useEffect(() => {
    const container = gridContainerRef.current;
    if (!container || !activeKey) return;
    if (isFocusInHome) {
      container.scrollTo({ top: 0, behavior: instantScroll ? 'auto' : 'smooth' });
      return;
    }
    const tileEl = tileRefs.current[activeKey];
    const scrollTarget = tileEl?.closest('button') ?? tileEl;
    scrollTarget?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: instantScroll ? 'auto' : 'smooth',
    });
  }, [activeKey, isFocusInHome, instantScroll]);

  return (
    <div className="tv-surface relative flex h-full w-full flex-col justify-between bg-[#07080A]/65 p-5 backdrop-blur-2xl sm:px-14 sm:py-10">
      {/* Top Bar: Clock (left, if enabled), Up chevron (center), Weather (right) */}
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 pt-1">
          {showClock && (
            <LauncherClock
              format={clockFormat}
              isPageVisible={isPageVisible}
              className="font-display text-2xl font-light tracking-tight text-white tabular-nums sm:text-4xl"
            />
          )}
          <p className={`${showClock ? 'mt-1' : ''} text-xs text-white/60`}>
            All Apps · Hold OK to move above or below the line
          </p>
        </div>

        <button
          type="button"
          tabIndex={-1}
          onClick={onBackHome}
          aria-label="Back to default launcher view"
          className="flex min-h-[44px] min-w-[64px] items-center justify-center rounded-full border border-white/15 bg-white/8 px-3 text-white/80 hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <ChevronUp size={22} />
        </button>

        <div className="flex justify-end">
          <WeatherWidget weather={weather} onOpenDetail={onOpenWeatherDetail} />
        </div>
      </header>

      {/* Edit Position Mode Banner (Two-phase: pick an app -> place at cursor slot -> stay in edit mode) */}
      {isEditingPositions && (
        <div className="mx-auto mt-3 flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2.5 text-xs text-white/90 sm:text-sm">
            <ArrowLeftRight size={16} className="shrink-0 text-white/75" />
            <span>
              {movingApp ? (
                moveBlockedReason === 'row-full' ? (
                  `Main screen row is full (${maxHomeApps} max) — move an app below the line first.`
                ) : moveBlockedReason === 'min-one' ? (
                  'At least 1 app must stay on the main screen.'
                ) : (
                  <>
                    Moving <strong>{movingApp.name}</strong> ·{' '}
                    {editCursor?.zone === 'home' && !movingIsInHome
                      ? 'Press OK to add to Default Home Row, or Back to cancel.'
                      : editCursor?.zone === 'installed' && movingIsInHome
                      ? 'Press OK to move below the divider line, or Back to cancel.'
                      : 'Choose a slot and press OK to place, or Back to drop.'}
                  </>
                )
              ) : (
                'Edit Positions · Press OK on an app to grab and move it'
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {movingApp &&
              onMoveAcrossDivider &&
              !movingIsInHome &&
              safeHomeCount < maxHomeApps && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => onMoveAcrossDivider('to-home')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/14 px-3 text-xs font-medium text-white hover:bg-white/22"
                >
                  <ArrowUp size={14} />
                  <span>Add Above Line</span>
                </button>
              )}
            {movingApp &&
              onMoveAcrossDivider &&
              movingIsInHome &&
              safeHomeCount > 1 && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => onMoveAcrossDivider('to-installed')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/18"
                >
                  <ArrowDown size={14} />
                  <span>Move Below Line</span>
                </button>
              )}
            <button
              type="button"
              tabIndex={-1}
              onClick={onDoneEditing}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-medium text-white hover:bg-white/25"
            >
              <span>Press Back to finish</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Grid with Centered Dynamic Home Row + Horizontal Divider + Remaining Apps */}
      <div
        ref={gridContainerRef}
        className="no-scrollbar relative mx-auto mt-5 w-full max-w-6xl flex-1 overflow-y-auto px-3.5 py-3.5"
      >
        <FerrofluidAura
          containerRef={gridContainerRef}
          activeKey={activeKey}
          getElementByKey={getTileEl}
          intensity={ferrofluidIntensity}
          animationQuality={effectiveQuality}
          borderRadius={12}
          variant="tile"
          pulseActive={false}
          liteMode={liteMode}
        />

        {/* Row 1: Centered apps shown on Default View (1 to maxHomeApps, shrinking past 5) */}
        <div className="relative z-10">
          <div className="mb-2.5 flex items-center justify-between gap-3 px-1 text-xs text-white/60 sm:text-sm">
            <span>Default Home Row</span>
            <span className="tabular-nums">
              {pinnedApps.length} {pinnedApps.length === 1 ? 'app' : 'apps'} ·{' '}
              {pinnedApps.length >= maxHomeApps ? 'Row full' : `Max ${maxHomeApps}`}
            </span>
          </div>

          <div ref={homeRowRef} className={rowLayout.containerClass}>
            {pinnedApps.map((app, idx) => {
              const isGrabbed = movingApp?.id === app.id;
              const isTileFocused = activeIndex === idx;
              const isPlacementTarget = Boolean(
                movingApp && isTileFocused && !isGrabbed
              );
              return (
                <AppTile
                  key={app.id}
                  app={app}
                  className={rowLayout.slotClass}
                  innerWidthClass={rowLayout.innerTileWidthClass}
                  shrunkLabel={rowLayout.isShrunk}
                  isFocused={isTileFocused}
                  isMovingSource={isGrabbed}
                  isPlacementTarget={isPlacementTarget}
                  onFocus={() => {
                    if (movingApp && onFocusTargetSlot) {
                      onFocusTargetSlot({ zone: 'home', index: idx });
                    } else {
                      onFocusIndex(idx);
                    }
                  }}
                  onSelect={() => {
                    if (movingApp && onSelectTargetSlot) {
                      onSelectTargetSlot({ zone: 'home', index: idx });
                    } else {
                      onSelectApp(app, idx);
                    }
                  }}
                  onLongPress={() => onLongPressApp(app)}
                  tileRef={(el) => {
                    tileRefs.current[app.id] = el;
                  }}
                />
              );
            })}

            {showAddHomeSlot && (
              <button
                type="button"
                tabIndex={-1}
                onFocus={() =>
                  onFocusTargetSlot?.({ zone: 'home', index: safeHomeCount })
                }
                onClick={() =>
                  onSelectTargetSlot?.({ zone: 'home', index: safeHomeCount })
                }
                aria-label="Add grabbed app to Default Home Row"
                className={`group relative z-10 flex min-h-[44px] scroll-my-4 flex-col items-center justify-center rounded-xl px-1 py-2 transition-transform duration-150 focus-visible:outline-none active:scale-[0.96] ${rowLayout.slotClass}`}
              >
                {isCursorOnAddHome && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-3 bottom-7 left-0 w-1 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.7)]"
                  />
                )}
                <div
                  ref={(el) => {
                    tileRefs.current[ADD_HOME_KEY] = el;
                  }}
                  className={`relative flex aspect-video ${rowLayout.innerTileWidthClass} items-center justify-center rounded-xl border border-dashed transition-colors sm:rounded-2xl ${
                    isCursorOnAddHome
                      ? 'border-white/85 bg-white/12 text-white'
                      : 'border-white/30 bg-white/[0.04] text-white/70 group-hover:border-white/60 group-hover:text-white'
                  }`}
                >
                  <Plus size={20} />
                </div>
                <span
                  className={`mt-2 max-w-full truncate font-medium tracking-wide ${
                    rowLayout.isShrunk ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'
                  } ${isCursorOnAddHome ? 'text-white' : 'text-white/70'}`}
                >
                  Add Here
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Horizontal Divider Line + Left-Edge Sort Signifier + Right-Edge Arcade Signifier (once discovered) */}
        <div className="relative z-10 my-6 flex items-center gap-3">
          {!isEditingPositions && onOpenSortDrawer ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={onOpenSortDrawer}
              aria-label={`Sort installed apps (currently ${APP_DRAWER_SORT_LABELS[sortMode]})`}
              className="group inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/80 transition-colors hover:border-white/30 hover:bg-white/14 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:text-sm"
            >
              <ChevronLeft
                size={15}
                className="text-white/70 transition-transform group-hover:-translate-x-0.5"
                aria-hidden="true"
              />
              <ArrowUpDown size={14} className="text-white/85" aria-hidden="true" />
              <span>Sort · {APP_DRAWER_SORT_LABELS[sortMode]}</span>
            </button>
          ) : (
            <div className="h-px flex-1 bg-white/20" />
          )}
          {!isEditingPositions && onOpenSortDrawer && (
            <div className="h-px flex-1 bg-white/20" />
          )}
          <span className="text-xs text-white/50 sm:text-sm">Installed Apps</span>
          <div className="h-px flex-1 bg-white/20" />
          {!isEditingPositions && arcadeDiscovered && onOpenArcade && (
            <button
              type="button"
              tabIndex={-1}
              onClick={onOpenArcade}
              aria-label="Open Arcade"
              className="group inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/80 transition-colors hover:border-white/30 hover:bg-white/14 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:text-sm"
            >
              <span>Arcade</span>
              <Gamepad2 size={14} className="text-white/85" aria-hidden="true" />
              <ChevronRight
                size={15}
                className="text-white/70 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {/* Rows 2+: Remaining Apps */}
        {drawerApps.length > 0 ? (
          <div className="relative z-10 grid grid-cols-2 gap-3 pb-6 sm:grid-cols-5 sm:gap-5">
            {drawerApps.map((app, offsetIdx) => {
              const idx = safeHomeCount + offsetIdx;
              const isGrabbed = movingApp?.id === app.id;
              const isTileFocused = activeIndex === idx;
              const isPlacementTarget = Boolean(
                movingApp && isTileFocused && !isGrabbed
              );
              return (
                <AppTile
                  key={app.id}
                  app={app}
                  isFocused={isTileFocused}
                  isMovingSource={isGrabbed}
                  isPlacementTarget={isPlacementTarget}
                  onFocus={() => {
                    if (movingApp && onFocusTargetSlot) {
                      onFocusTargetSlot({ zone: 'installed', index: idx });
                    } else {
                      onFocusIndex(idx);
                    }
                  }}
                  onSelect={() => {
                    if (movingApp && onSelectTargetSlot) {
                      onSelectTargetSlot({ zone: 'installed', index: idx });
                    } else {
                      onSelectApp(app, idx);
                    }
                  }}
                  onLongPress={() => onLongPressApp(app)}
                  tileRef={(el) => {
                    tileRefs.current[app.id] = el;
                  }}
                />
              );
            })}
          </div>
        ) : movingApp && movingIsInHome && safeHomeCount > 1 && onSelectTargetSlot ? (
          <div className="relative z-10 flex justify-center py-6">
            <button
              ref={(el) => {
                tileRefs.current[MOVE_BELOW_KEY] = el;
              }}
              type="button"
              tabIndex={-1}
              onFocus={() =>
                onFocusTargetSlot?.({ zone: 'installed', index: apps.length })
              }
              onClick={() =>
                onSelectTargetSlot({ zone: 'installed', index: apps.length })
              }
              className={`inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-dashed px-5 text-sm transition-colors ${
                isCursorOnMoveBelow
                  ? 'border-white/85 bg-white/14 text-white'
                  : 'border-white/30 bg-white/[0.05] text-white/80 hover:border-white/60 hover:text-white'
              }`}
            >
              <ArrowDown size={16} />
              <span>Place {movingApp.name} below divider line</span>
            </button>
          </div>
        ) : (
          <div className="relative z-10 py-8 text-center text-sm text-white/55">
            All remaining apps are shown on the main screen.
          </div>
        )}
      </div>

      {/* Subtle bottom-right chevron cue while Arcade is still hidden */}
      {!isEditingPositions &&
        !arcadeDiscovered &&
        apps.length > 0 &&
        focusedIndex === apps.length - 1 && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onOpenArcade?.()}
            aria-label="Open Arcade"
            className="absolute right-4 bottom-4 z-20 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-white/40 transition-colors hover:bg-white/10 hover:text-white/80 focus-visible:outline-none sm:right-6 sm:bottom-5"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
    </div>
  );
};
