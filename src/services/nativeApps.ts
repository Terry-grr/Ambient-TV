import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { AppItem } from '../types/launcher';
import { isSafeGithubReleaseAssetUrl } from '../utils/urlValidation';

export interface NativeInstalledAppPayload {
  name: string;
  packageName: string;
  icon: string;
  iconTransparent?: boolean;
  iconIsBanner?: boolean;
  version?: string;
  category?: string;
  isTvApp?: boolean;
}

export type ApkUpdateStage =
  | 'downloading'
  | 'verifying'
  | 'permission-required'
  | 'installer-launched'
  | 'cancelled';

export interface ApkUpdateProgressEvent {
  status: ApkUpdateStage;
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
}

export interface NativeUpdateInstallResult {
  status: 'installer-launched' | 'permission-required' | 'cancelled';
  cached: boolean;
}

export interface NativeInstalledAppsFetchResult {
  unchanged: boolean;
  signature: string;
  apps: AppItem[];
}

interface TvAppsPlugin {
  getInstalledApps(options?: {
    knownSignature?: string;
  }): Promise<{
    unchanged?: boolean;
    signature?: string;
    apps: NativeInstalledAppPayload[];
  }>;
  launchApp(options: { packageName: string }): Promise<{ launched: boolean; packageName: string }>;
  openAppDetails(options: { packageName: string }): Promise<{ opened: boolean }>;
  uninstallApp(options: { packageName: string }): Promise<{ initiated: boolean }>;
  canInstallUpdates(): Promise<{ canInstall: boolean }>;
  openInstallPermissionSettings(): Promise<{ opened: boolean }>;
  downloadAndInstallUpdate(options: {
    apkUrl: string;
    versionTag?: string;
    expectedSizeBytes?: number;
  }): Promise<NativeUpdateInstallResult>;
  cancelAppUpdateDownload(): Promise<{ cancelled: boolean }>;
  addListener(
    eventName: 'apkUpdateProgress',
    listenerFunc: (event: ApkUpdateProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const TvApps = registerPlugin<TvAppsPlugin>('TvApps');

const SAFE_PACKAGE_NAME_RE = /^[a-zA-Z0-9_.]+$/;
const SAFE_BASE64_ICON_RE =
  /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

export function isNativeAndroidPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isSafePackageName(pkg: string): boolean {
  return typeof pkg === 'string' && pkg.length > 0 && pkg.length <= 200 && SAFE_PACKAGE_NAME_RE.test(pkg);
}

export function sanitizeBase64IconDataUrl(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512_000) return undefined;
  return SAFE_BASE64_ICON_RE.test(trimmed) ? trimmed : undefined;
}

export function mergeAppsWithSavedOrder(
  apps: AppItem[],
  savedPackageOrder: string[]
): AppItem[] {
  if (!Array.isArray(savedPackageOrder) || savedPackageOrder.length === 0) {
    return apps;
  }
  const rankMap = new Map<string, number>();
  savedPackageOrder.forEach((pkg, idx) => {
    if (typeof pkg === 'string' && !rankMap.has(pkg)) {
      rankMap.set(pkg, idx);
    }
  });

  return [...apps].sort((a, b) => {
    const rankA = rankMap.get(a.packageName);
    const rankB = rankMap.get(b.packageName);
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return 0;
  });
}

export async function fetchNativeInstalledApps(
  savedPackageOrder: string[] = [],
  knownSignature?: string
): Promise<NativeInstalledAppsFetchResult | null> {
  if (!isNativeAndroidPlatform()) {
    return null;
  }

  const res = await TvApps.getInstalledApps(
    knownSignature ? { knownSignature } : undefined
  );
  const signature = typeof res?.signature === 'string' ? res.signature : '';
  if (res?.unchanged) {
    return { unchanged: true, signature, apps: [] };
  }

  const rawList = Array.isArray(res?.apps) ? res.apps : [];

  const mapped: AppItem[] = rawList
    .filter((entry) => entry && isSafePackageName(entry.packageName))
    .map((entry) => {
      const iconDataUrl = sanitizeBase64IconDataUrl(entry.icon);
      const displayName =
        typeof entry.name === 'string' && entry.name.trim().length > 0
          ? entry.name.trim()
          : entry.packageName;

      return {
        id: `pkg:${entry.packageName}`,
        name: displayName,
        category:
          typeof entry.category === 'string' && entry.category.trim().length > 0
            ? entry.category.trim()
            : entry.isTvApp
            ? 'Android TV'
            : 'Installed App',
        packageName: entry.packageName,
        version:
          typeof entry.version === 'string' && entry.version.trim().length > 0
            ? entry.version.trim()
            : '1.0',
        sizeMb: 0,
        cacheMb: 0,
        accentColor: '#1E293B',
        iconKey: 'tv-app',
        iconDataUrl,
        iconTransparent: Boolean(entry.iconTransparent),
        iconIsBanner: Boolean(entry.iconIsBanner),
        permissions: [entry.isTvApp ? 'Leanback TV Launcher Activity' : 'Standard Launcher Activity'],
        description: `Installed Android package (${entry.packageName}).`,
      };
    });

  return {
    unchanged: false,
    signature,
    apps: mergeAppsWithSavedOrder(mapped, savedPackageOrder),
  };
}

export async function launchNativeApp(
  packageName: string
): Promise<{ launched: boolean; reason: 'native' | 'web-preview' | 'error' }> {
  if (!isNativeAndroidPlatform()) {
    return { launched: false, reason: 'web-preview' };
  }
  if (!isSafePackageName(packageName)) {
    return { launched: false, reason: 'error' };
  }
  try {
    const res = await TvApps.launchApp({ packageName });
    return {
      launched: Boolean(res?.launched),
      reason: res?.launched ? 'native' : 'error',
    };
  } catch {
    return { launched: false, reason: 'error' };
  }
}

export async function openNativeAppDetails(packageName: string): Promise<boolean> {
  if (!isNativeAndroidPlatform() || !isSafePackageName(packageName)) {
    return false;
  }
  try {
    await TvApps.openAppDetails({ packageName });
    return true;
  } catch {
    return false;
  }
}

export async function uninstallNativeApp(packageName: string): Promise<boolean> {
  if (!isNativeAndroidPlatform() || !isSafePackageName(packageName)) {
    return false;
  }
  try {
    await TvApps.uninstallApp({ packageName });
    return true;
  } catch {
    return false;
  }
}

export async function canNativeInstallUpdates(): Promise<boolean> {
  if (!isNativeAndroidPlatform()) return false;
  try {
    const res = await TvApps.canInstallUpdates();
    return Boolean(res?.canInstall);
  } catch {
    return false;
  }
}

export async function openNativeInstallPermissionSettings(): Promise<boolean> {
  if (!isNativeAndroidPlatform()) return false;
  try {
    const res = await TvApps.openInstallPermissionSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function downloadAndInstallNativeUpdate(options: {
  apkUrl: string;
  versionTag?: string;
  expectedSizeBytes?: number;
}): Promise<NativeUpdateInstallResult> {
  if (!isNativeAndroidPlatform()) {
    throw new Error('In-app APK installation runs only in the Android TV app.');
  }
  if (!isSafeGithubReleaseAssetUrl(options.apkUrl)) {
    throw new Error('Update URL must be a valid HTTPS GitHub release asset.');
  }
  return await TvApps.downloadAndInstallUpdate(options);
}

export async function cancelNativeUpdateDownload(): Promise<void> {
  if (!isNativeAndroidPlatform()) return;
  try {
    await TvApps.cancelAppUpdateDownload();
  } catch {
    // Ignore cancellation race
  }
}

export async function addNativeUpdateProgressListener(
  onProgress: (event: ApkUpdateProgressEvent) => void
): Promise<() => void> {
  if (!isNativeAndroidPlatform()) {
    return () => {};
  }
  try {
    const handle = await TvApps.addListener('apkUpdateProgress', onProgress);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

