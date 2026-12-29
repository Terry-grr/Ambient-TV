import { AppItem } from '../types/launcher';

export const SMART_CLEANUP_CONFIG_KEY = 'ambient_tv_smart_cleanup_config_v1';
export const SMART_CLEANUP_LAST_RESULT_KEY = 'ambient_tv_smart_cleanup_last_result_v1';
export const REBOOT_REMINDER_STATE_KEY = 'ambient_tv_reboot_reminder_state_v1';

export interface RebootReminderDayOption {
  value: number;
  shortLabel: string;
  label: string;
}

export const REBOOT_REMINDER_DAYS: ReadonlyArray<RebootReminderDayOption> = [
  { value: 0, shortLabel: 'Sun', label: 'Sunday' },
  { value: 1, shortLabel: 'Mon', label: 'Monday' },
  { value: 2, shortLabel: 'Tue', label: 'Tuesday' },
  { value: 3, shortLabel: 'Wed', label: 'Wednesday' },
  { value: 4, shortLabel: 'Thu', label: 'Thursday' },
  { value: 5, shortLabel: 'Fri', label: 'Friday' },
  { value: 6, shortLabel: 'Sat', label: 'Saturday' },
];

export interface SmartCleanupPresetApp {
  packageName: string;
  label: string;
}

export const SMART_CLEANUP_PRESET_APPS: ReadonlyArray<SmartCleanupPresetApp> = [
  { packageName: 'com.plexapp.android', label: 'Plex' },
  { packageName: 'com.google.android.youtube.tv', label: 'YouTube' },
  { packageName: 'com.google.android.youtube.tvmusic', label: 'YouTube Music' },
  {
    packageName: 'com.google.android.youtube.tv.recommendations',
    label: 'YouTube Recommendations',
  },
  { packageName: 'com.spotify.tv.android', label: 'Spotify' },
];

export const SMART_CLEANUP_PRESET_SET = new Set(
  SMART_CLEANUP_PRESET_APPS.map((p) => p.packageName)
);

export type SmartCleanupTrigger = 'manual' | 'nightly' | 'screen-off';
export type SmartCleanupStatus =
  | 'completed'
  | 'skipped-active'
  | 'skipped-arcade'
  | 'skipped-disabled'
  | 'skipped-busy'
  | 'error';

export interface SmartCleanupConfig {
  nightlyEnabled: boolean;
  nightlyTime: string; // HH:mm (24h local)
  screenOffEnabled: boolean;
  showStatus: boolean;
  trimLauncherCaches: boolean;
  rebootReminderEnabled: boolean;
  rebootReminderDay: number; // 0 (Sunday) .. 6 (Saturday)
  enabledPackages: string[];
  initializedPresets: string[];
}

export interface SmartCleanupResult {
  timestamp: number;
  trigger: SmartCleanupTrigger;
  status: SmartCleanupStatus;
  cleanedPackages: string[];
  skippedPackages: string[];
  trimmedCaches: boolean;
  message?: string;
}

const DEFAULT_CONFIG: SmartCleanupConfig = {
  nightlyEnabled: false,
  nightlyTime: '03:00',
  screenOffEnabled: false,
  showStatus: true,
  trimLauncherCaches: true,
  rebootReminderEnabled: true,
  rebootReminderDay: 6, // Saturday
  enabledPackages: [],
  initializedPresets: [],
};

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function isProtectedCleanupPackage(packageName: string): boolean {
  const pkg = (packageName || '').trim();
  if (!pkg) return true;
  if (pkg === 'com.ambient.tvlauncher') return true;
  if (pkg.startsWith('com.android.')) return true;
  if (
    pkg === 'com.google.android.gms' ||
    pkg === 'com.google.android.apps.tv.launcherx' ||
    pkg === 'com.google.android.tungsten.setupwraith'
  ) {
    return true;
  }
  return false;
}

export function normalizeCleanupTime(raw?: string | null): string {
  if (!raw) return '03:00';
  const match = raw.trim().match(TIME_RE);
  if (!match) return '03:00';
  const hh = Number.parseInt(match[1], 10);
  const mm = Number.parseInt(match[2], 10);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function shiftCleanupTime(timeHHmm: string, deltaMinutes: number): string {
  const normalized = normalizeCleanupTime(timeHHmm);
  const [hStr, mStr] = normalized.split(':');
  const total = Number.parseInt(hStr, 10) * 60 + Number.parseInt(mStr, 10);
  const wrapped = ((total + deltaMinutes) % 1440 + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function readSmartCleanupConfig(): SmartCleanupConfig {
  try {
    if (typeof window === 'undefined') return { ...DEFAULT_CONFIG };
    const raw = window.localStorage.getItem(SMART_CLEANUP_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<SmartCleanupConfig>;
    const enabledPackages = Array.isArray(parsed.enabledPackages)
      ? Array.from(
          new Set(
            parsed.enabledPackages
              .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
              .map((p) => p.trim())
              .filter((p) => !isProtectedCleanupPackage(p))
          )
        )
      : [];
    const initializedPresets = Array.isArray(parsed.initializedPresets)
      ? Array.from(
          new Set(
            parsed.initializedPresets
              .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
              .map((p) => p.trim())
          )
        )
      : [];
    return {
      nightlyEnabled: Boolean(parsed.nightlyEnabled),
      nightlyTime: normalizeCleanupTime(parsed.nightlyTime),
      screenOffEnabled: Boolean(parsed.screenOffEnabled),
      showStatus: parsed.showStatus !== false,
      trimLauncherCaches: parsed.trimLauncherCaches !== false,
      rebootReminderEnabled: parsed.rebootReminderEnabled !== false,
      rebootReminderDay: normalizeRebootReminderDay(parsed.rebootReminderDay),
      enabledPackages,
      initializedPresets,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function writeSmartCleanupConfig(config: SmartCleanupConfig): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(SMART_CLEANUP_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

/**
 * Pre-enables any of the 5 common heavy TV apps the first time each installed
 * preset is seen, without ever re-enabling a preset the user previously turned off.
 */
export function reconcileSmartCleanupPresets(
  config: SmartCleanupConfig,
  installedApps: AppItem[],
  isNativeAndroid: boolean
): { config: SmartCleanupConfig; changed: boolean } {
  const installedSet = new Set(installedApps.map((a) => a.packageName).filter(Boolean));
  const initialized = new Set(config.initializedPresets);
  const enabled = new Set(config.enabledPackages);
  let changed = false;

  for (const preset of SMART_CLEANUP_PRESET_APPS) {
    if (initialized.has(preset.packageName)) continue;
    // In web preview, leave preset list discoverable without falsely treating demo apps as installed
    if (!isNativeAndroid) continue;
    if (installedSet.has(preset.packageName) && !isProtectedCleanupPackage(preset.packageName)) {
      initialized.add(preset.packageName);
      enabled.add(preset.packageName);
      changed = true;
    }
  }

  if (!changed) return { config, changed: false };
  return {
    changed: true,
    config: {
      ...config,
      enabledPackages: Array.from(enabled),
      initializedPresets: Array.from(initialized),
    },
  };
}

export function readLastSmartCleanupResult(): SmartCleanupResult | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(SMART_CLEANUP_LAST_RESULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SmartCleanupResult>;
    if (!parsed || typeof parsed.timestamp !== 'number') return null;
    return normalizeSmartCleanupResult(parsed);
  } catch {
    return null;
  }
}

export function writeLastSmartCleanupResult(result: SmartCleanupResult): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(SMART_CLEANUP_LAST_RESULT_KEY, JSON.stringify(result));
  } catch {
    // Ignore storage errors
  }
}

export function normalizeSmartCleanupResult(
  raw: Partial<SmartCleanupResult> | null | undefined
): SmartCleanupResult | null {
  if (!raw || typeof raw.timestamp !== 'number' || !Number.isFinite(raw.timestamp)) {
    return null;
  }
  const trigger: SmartCleanupTrigger =
    raw.trigger === 'nightly' || raw.trigger === 'screen-off' ? raw.trigger : 'manual';
  const status: SmartCleanupStatus =
    raw.status === 'skipped-active' ||
    raw.status === 'skipped-arcade' ||
    raw.status === 'skipped-disabled' ||
    raw.status === 'skipped-busy' ||
    raw.status === 'error'
      ? raw.status
      : 'completed';
  return {
    timestamp: raw.timestamp,
    trigger,
    status,
    cleanedPackages: Array.isArray(raw.cleanedPackages)
      ? raw.cleanedPackages.filter((p): p is string => typeof p === 'string')
      : [],
    skippedPackages: Array.isArray(raw.skippedPackages)
      ? raw.skippedPackages.filter((p): p is string => typeof p === 'string')
      : [],
    trimmedCaches: Boolean(raw.trimmedCaches),
    message: typeof raw.message === 'string' ? raw.message : undefined,
  };
}

export function formatCleanupTimestamp(timestamp: number): string {
  try {
    const d = new Date(timestamp);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toLocaleTimeString();
  }
}

export function formatLastCleanupSummary(result: SmartCleanupResult | null): string {
  if (!result) {
    return 'Last cleanup: Never — freed apps: 0';
  }
  return `Last cleanup: ${formatCleanupTimestamp(result.timestamp)} — freed apps: ${result.cleanedPackages.length}`;
}

export function getSelectableCleanupApps(apps: AppItem[]): {
  presets: Array<{ packageName: string; name: string; installed: boolean }>;
  others: Array<{ packageName: string; name: string }>;
} {
  const byPkg = new Map<string, AppItem>();
  for (const app of apps) {
    if (!app.packageName || isProtectedCleanupPackage(app.packageName)) continue;
    if (!byPkg.has(app.packageName)) {
      byPkg.set(app.packageName, app);
    }
  }

  const presets = SMART_CLEANUP_PRESET_APPS.map((preset) => {
    const found = byPkg.get(preset.packageName);
    return {
      packageName: preset.packageName,
      name: found?.name || preset.label,
      installed: Boolean(found),
    };
  });

  const others = Array.from(byPkg.values())
    .filter((app) => !SMART_CLEANUP_PRESET_SET.has(app.packageName))
    .map((app) => ({
      packageName: app.packageName,
      name: app.name || app.packageName,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  return { presets, others };
}

export function normalizeRebootReminderDay(raw: unknown): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 6) {
    return raw;
  }
  return 6;
}

export function getRebootReminderDayLabel(day: number): string {
  const safeDay = normalizeRebootReminderDay(day);
  return REBOOT_REMINDER_DAYS[safeDay]?.label ?? 'Saturday';
}

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function readLastCompletedRebootReminderDate(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(REBOOT_REMINDER_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lastCompletedDate?: unknown };
    return typeof parsed?.lastCompletedDate === 'string' && parsed.lastCompletedDate.trim().length > 0
      ? parsed.lastCompletedDate.trim()
      : null;
  } catch {
    return null;
  }
}

export function writeLastCompletedRebootReminderDate(dateKey: string): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      REBOOT_REMINDER_STATE_KEY,
      JSON.stringify({ lastCompletedDate: dateKey })
    );
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function shouldShowRebootReminderBanner(
  config: Pick<SmartCleanupConfig, 'rebootReminderEnabled' | 'rebootReminderDay'>,
  lastCompletedDate: string | null,
  dismissedForWake: boolean,
  now: Date = new Date()
): boolean {
  if (!config.rebootReminderEnabled) return false;
  if (dismissedForWake) return false;
  if (now.getDay() !== normalizeRebootReminderDay(config.rebootReminderDay)) return false;
  return lastCompletedDate !== getLocalDateKey(now);
}
