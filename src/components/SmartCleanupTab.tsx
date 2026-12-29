import React, { useMemo } from 'react';
import {
  Check,
  Clock,
  Moon,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AppItem } from '../types/launcher';
import {
  formatLastCleanupSummary,
  getLocalDateKey,
  getRebootReminderDayLabel,
  getSelectableCleanupApps,
  readLastCompletedRebootReminderDate,
  REBOOT_REMINDER_DAYS,
  shiftCleanupTime,
  SmartCleanupConfig,
  SmartCleanupResult,
} from '../services/smartCleanup';

export interface SmartCleanupTabProps {
  apps: AppItem[];
  isNativeAndroid: boolean;
  config: SmartCleanupConfig;
  onUpdateConfig: (next: SmartCleanupConfig) => void;
  lastResult: SmartCleanupResult | null;
  running: boolean;
  notice: string | null;
  onRunNow: () => void;
  focusedId: string;
  setFocus: (id: string) => void;
  setControlRef: (id: string) => (el: HTMLElement | null) => void;
}

export function getCleanupControlId(packageName: string): string {
  return `fs-cleanup-pkg-${packageName.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

export function getCleanupTabNavigationRows(
  apps: AppItem[],
  isNativeAndroid: boolean
): string[][] {
  const { presets, others } = getSelectableCleanupApps(apps);
  const rows: string[][] = [
    ['fs-cleanup-nightly-toggle'],
    [
      'fs-cleanup-time-minus-60',
      'fs-cleanup-time-minus-15',
      'fs-cleanup-time-plus-15',
      'fs-cleanup-time-plus-60',
    ],
    ['fs-cleanup-screenoff-toggle'],
    ['fs-cleanup-trim-toggle'],
    ['fs-cleanup-status-toggle'],
    ['fs-cleanup-run-now'],
    ['fs-cleanup-reboot-toggle'],
    REBOOT_REMINDER_DAYS.map((day) => `fs-cleanup-reboot-day-${day.value}`),
  ];

  const selectablePresets = presets.filter(
    (p) => p.installed || !isNativeAndroid
  );
  for (let i = 0; i < selectablePresets.length; i += 2) {
    rows.push(
      selectablePresets
        .slice(i, i + 2)
        .map((p) => getCleanupControlId(p.packageName))
    );
  }
  for (let i = 0; i < others.length; i += 2) {
    rows.push(
      others.slice(i, i + 2).map((o) => getCleanupControlId(o.packageName))
    );
  }
  return rows;
}

export const SmartCleanupTab: React.FC<SmartCleanupTabProps> = ({
  apps,
  isNativeAndroid,
  config,
  onUpdateConfig,
  lastResult,
  running,
  notice,
  onRunNow,
  focusedId,
  setFocus,
  setControlRef,
}) => {
  const { presets, others } = useMemo(
    () => getSelectableCleanupApps(apps),
    [apps]
  );

  const enabledSet = useMemo(
    () => new Set(config.enabledPackages),
    [config.enabledPackages]
  );

  const togglePackage = (packageName: string) => {
    const next = new Set(config.enabledPackages);
    if (next.has(packageName)) {
      next.delete(packageName);
    } else {
      next.add(packageName);
    }
    onUpdateConfig({
      ...config,
      enabledPackages: Array.from(next),
    });
  };

  const statusLine = formatLastCleanupSummary(lastResult);
  const statusDetail =
    lastResult?.status === 'skipped-arcade'
      ? 'Skipped while an Arcade game was active.'
      : lastResult?.status === 'skipped-active'
      ? 'Deferred while launcher was active on screen.'
      : lastResult?.message || null;

  return (
    <div className="space-y-2.5">
      {/* Intro & No-ADB Scope */}
      <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-300" />
        <div className="min-w-0 text-xs leading-relaxed text-white/65">
          Optional lightweight cleanup using standard Android APIs (no ADB or root).
          Stops selected backgrounded apps and trims launcher caches without touching
          settings, saved albums, Arcade scores, or your update channel.
          {!isNativeAndroid && (
            <span className="mt-1 block text-amber-200/85">
              Preview mode: background process killing runs in the Android TV app; cache trimming still works here.
            </span>
          )}
        </div>
      </div>

      {/* Nightly Cleanup + Time Selector */}
      <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-medium text-white">
              <Clock size={14} className="text-white/75" />
              <span>Nightly Cleanup</span>
            </div>
            <div className="mt-0.5 text-xs text-white/55">
              Runs once each night around {config.nightlyTime} local time when the launcher is idle or asleep.
            </div>
          </div>
          <button
            ref={setControlRef('fs-cleanup-nightly-toggle')}
            type="button"
            aria-pressed={config.nightlyEnabled}
            data-tv-focus={focusedId === 'fs-cleanup-nightly-toggle' ? 'true' : undefined}
            onFocus={() => setFocus('fs-cleanup-nightly-toggle')}
            onClick={() => {
              setFocus('fs-cleanup-nightly-toggle');
              onUpdateConfig({ ...config, nightlyEnabled: !config.nightlyEnabled });
            }}
            className={`inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              config.nightlyEnabled
                ? 'bg-white text-[#07080A] hover:bg-white/90'
                : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <span>{config.nightlyEnabled ? 'Nightly: On' : 'Nightly: Off'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
          <div className="text-xs text-white/70">
            Scheduled time (local):{' '}
            <span className="font-display text-sm font-semibold text-white tabular-nums">
              {config.nightlyTime}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'fs-cleanup-time-minus-60', label: '-1h', delta: -60 },
              { id: 'fs-cleanup-time-minus-15', label: '-15m', delta: -15 },
              { id: 'fs-cleanup-time-plus-15', label: '+15m', delta: 15 },
              { id: 'fs-cleanup-time-plus-60', label: '+1h', delta: 60 },
            ].map((btn) => (
              <button
                key={btn.id}
                ref={setControlRef(btn.id)}
                type="button"
                data-tv-focus={focusedId === btn.id ? 'true' : undefined}
                onFocus={() => setFocus(btn.id)}
                onClick={() => {
                  setFocus(btn.id);
                  onUpdateConfig({
                    ...config,
                    nightlyTime: shiftCleanupTime(config.nightlyTime, btn.delta),
                  });
                }}
                className="inline-flex min-h-[32px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-white/8 px-2.5 text-xs font-medium text-white hover:bg-white/15 tabular-nums"
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Screen Off, Trim Caches, Show Status */}
      <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-medium text-white">
              <Moon size={14} className="text-white/75" />
              <span>Cleanup When Screen Turns Off / Sleep</span>
            </div>
            <div className="mt-0.5 text-xs text-white/55">
              Triggers automatically when the TV screen sleeps while the launcher is running.
            </div>
          </div>
          <button
            ref={setControlRef('fs-cleanup-screenoff-toggle')}
            type="button"
            aria-pressed={config.screenOffEnabled}
            data-tv-focus={focusedId === 'fs-cleanup-screenoff-toggle' ? 'true' : undefined}
            onFocus={() => setFocus('fs-cleanup-screenoff-toggle')}
            onClick={() => {
              setFocus('fs-cleanup-screenoff-toggle');
              onUpdateConfig({ ...config, screenOffEnabled: !config.screenOffEnabled });
            }}
            className={`inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              config.screenOffEnabled
                ? 'bg-white text-[#07080A] hover:bg-white/90'
                : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <span>{config.screenOffEnabled ? 'Sleep: On' : 'Sleep: Off'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-medium text-white">
              <Sparkles size={14} className="text-white/75" />
              <span>Also trim launcher caches</span>
            </div>
            <div className="mt-0.5 text-xs text-white/55">
              Clears WebView and decoded image caches. Keeps settings, saved albums, scores, and update channel.
            </div>
          </div>
          <button
            ref={setControlRef('fs-cleanup-trim-toggle')}
            type="button"
            aria-pressed={config.trimLauncherCaches}
            data-tv-focus={focusedId === 'fs-cleanup-trim-toggle' ? 'true' : undefined}
            onFocus={() => setFocus('fs-cleanup-trim-toggle')}
            onClick={() => {
              setFocus('fs-cleanup-trim-toggle');
              onUpdateConfig({
                ...config,
                trimLauncherCaches: !config.trimLauncherCaches,
              });
            }}
            className={`inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              config.trimLauncherCaches
                ? 'bg-white text-[#07080A] hover:bg-white/90'
                : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <span>{config.trimLauncherCaches ? 'Trim Caches: On' : 'Trim Caches: Off'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-2">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-white">Show Cleanup Status</div>
            <div className="mt-0.5 text-xs text-white/55">
              Displays the timestamp and freed-app count from the most recent cleanup run.
            </div>
          </div>
          <button
            ref={setControlRef('fs-cleanup-status-toggle')}
            type="button"
            aria-pressed={config.showStatus}
            data-tv-focus={focusedId === 'fs-cleanup-status-toggle' ? 'true' : undefined}
            onFocus={() => setFocus('fs-cleanup-status-toggle')}
            onClick={() => {
              setFocus('fs-cleanup-status-toggle');
              onUpdateConfig({ ...config, showStatus: !config.showStatus });
            }}
            className={`inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              config.showStatus
                ? 'bg-white text-[#07080A] hover:bg-white/90'
                : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <span>{config.showStatus ? 'Status: On' : 'Status: Off'}</span>
          </button>
        </div>
      </div>

      {/* Status & Manual Run */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
        <div className="min-w-0 flex-1">
          {config.showStatus ? (
            <>
              <div className="text-xs font-medium text-emerald-300">{statusLine}</div>
              {statusDetail && (
                <div className="mt-0.5 text-xs text-white/55">{statusDetail}</div>
              )}
            </>
          ) : (
            <div className="text-xs text-white/50">Cleanup status readout is hidden.</div>
          )}
          {notice && (
            <div className="mt-1 text-xs text-white/80">{notice}</div>
          )}
        </div>
        <button
          ref={setControlRef('fs-cleanup-run-now')}
          type="button"
          disabled={running}
          data-tv-focus={focusedId === 'fs-cleanup-run-now' ? 'true' : undefined}
          onFocus={() => setFocus('fs-cleanup-run-now')}
          onClick={() => {
            setFocus('fs-cleanup-run-now');
            onRunNow();
          }}
          className="inline-flex min-h-[36px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90 disabled:opacity-55"
        >
          {running ? (
            <RefreshCw size={14} className="animate-spin" />
          ) : (
            <Play size={13} />
          )}
          <span>{running ? 'Cleaning…' : 'Run Cleanup Now'}</span>
        </button>
      </div>

      {/* Weekly Reboot Reminder */}
      <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-medium text-white">
              <RotateCcw size={14} className="text-white/75" />
              <span>Weekly Reboot Reminder</span>
            </div>
            <div className="mt-0.5 text-xs text-white/55">
              {config.rebootReminderEnabled
                ? `Shows a banner on first wake every ${getRebootReminderDayLabel(config.rebootReminderDay)}${
                    readLastCompletedRebootReminderDate() === getLocalDateKey() &&
                    new Date().getDay() === config.rebootReminderDay
                      ? ' · Completed today'
                      : ''
                  }.`
                : 'Off · No weekly reboot reminder banner will appear on wake.'}
            </div>
          </div>
          <button
            ref={setControlRef('fs-cleanup-reboot-toggle')}
            type="button"
            aria-pressed={config.rebootReminderEnabled}
            data-tv-focus={focusedId === 'fs-cleanup-reboot-toggle' ? 'true' : undefined}
            onFocus={() => setFocus('fs-cleanup-reboot-toggle')}
            onClick={() => {
              setFocus('fs-cleanup-reboot-toggle');
              onUpdateConfig({
                ...config,
                rebootReminderEnabled: !config.rebootReminderEnabled,
              });
            }}
            className={`inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              config.rebootReminderEnabled
                ? 'bg-white text-[#07080A] hover:bg-white/90'
                : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <span>{config.rebootReminderEnabled ? 'Reminder: On' : 'Reminder: Off'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
          <div className="text-xs text-white/70">
            Reminder day:{' '}
            <span className="font-medium text-white">
              {getRebootReminderDayLabel(config.rebootReminderDay)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {REBOOT_REMINDER_DAYS.map((day) => {
              const id = `fs-cleanup-reboot-day-${day.value}`;
              const selected = config.rebootReminderDay === day.value;
              return (
                <button
                  key={id}
                  ref={setControlRef(id)}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`Remind on ${day.label}`}
                  data-tv-focus={focusedId === id ? 'true' : undefined}
                  onFocus={() => setFocus(id)}
                  onClick={() => {
                    setFocus(id);
                    onUpdateConfig({
                      ...config,
                      rebootReminderDay: day.value,
                    });
                  }}
                  className={`inline-flex min-h-[32px] min-w-[44px] scroll-my-3 items-center justify-center rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-white text-[#07080A] hover:bg-white/90'
                      : 'border border-white/15 bg-white/8 text-white/80 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {day.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Apps to Clean */}
      <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-medium text-white">Apps to clean</div>
            <div className="mt-0.5 text-xs text-white/55">
              Protected system packages and Ambient TV Launcher itself are always skipped.
            </div>
          </div>
          <div className="text-xs text-white/60 tabular-nums">
            {config.enabledPackages.length} selected
          </div>
        </div>

        {/* Common Heavy TV Apps */}
        <div>
          <div className="mb-1.5 text-[11px] font-medium tracking-wide text-white/50 uppercase">
            Common Heavy TV Apps
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {presets.map((preset) => {
              const selectable = preset.installed || !isNativeAndroid;
              const checked = enabledSet.has(preset.packageName);
              const controlId = getCleanupControlId(preset.packageName);
              if (!selectable) {
                return (
                  <div
                    key={preset.packageName}
                    className="flex min-h-[42px] items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/20 px-3 py-1.5 opacity-55"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-white/75">
                        {preset.name}
                      </div>
                      <div className="truncate text-[11px] text-white/45">
                        {preset.packageName}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] text-white/45">Not installed</span>
                  </div>
                );
              }
              return (
                <button
                  key={preset.packageName}
                  ref={setControlRef(controlId)}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  data-tv-focus={focusedId === controlId ? 'true' : undefined}
                  onFocus={() => setFocus(controlId)}
                  onClick={() => {
                    setFocus(controlId);
                    togglePackage(preset.packageName);
                  }}
                  className={`flex min-h-[42px] scroll-my-3 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors ${
                    checked
                      ? 'border-white/30 bg-white/10 text-white'
                      : 'border-white/12 bg-black/25 text-white/70 hover:bg-white/6'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium">{preset.name}</div>
                    <div className="truncate text-[11px] text-white/45">
                      {preset.packageName}
                    </div>
                  </div>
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
                </button>
              );
            })}
          </div>
        </div>

        {/* Other Installed Apps */}
        {others.length > 0 && (
          <div className="border-t border-white/10 pt-2">
            <div className="mb-1.5 text-[11px] font-medium tracking-wide text-white/50 uppercase">
              Other Installed Apps ({others.length})
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {others.map((app) => {
                const checked = enabledSet.has(app.packageName);
                const controlId = getCleanupControlId(app.packageName);
                return (
                  <button
                    key={app.packageName}
                    ref={setControlRef(controlId)}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    data-tv-focus={focusedId === controlId ? 'true' : undefined}
                    onFocus={() => setFocus(controlId)}
                    onClick={() => {
                      setFocus(controlId);
                      togglePackage(app.packageName);
                    }}
                    className={`flex min-h-[42px] scroll-my-3 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors ${
                      checked
                        ? 'border-white/30 bg-white/10 text-white'
                        : 'border-white/12 bg-black/25 text-white/70 hover:bg-white/6'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">{app.name}</div>
                      <div className="truncate text-[11px] text-white/45">
                        {app.packageName}
                      </div>
                    </div>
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
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
