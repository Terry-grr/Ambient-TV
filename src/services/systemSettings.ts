import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import {
  AlbumBrowseFilter,
  BluetoothDevice,
  CuratedCategory,
  TvInputDevice,
  WallpaperSourceMode,
  WeatherTag,
  WifiNetworkInfo,
  WifiSecurityType,
  WifiStatusSnapshot,
} from '../types/launcher';
import { normalizeSmartCleanupResult, SmartCleanupConfig, SmartCleanupResult } from './smartCleanup';

interface NativeBluetoothDevicePayload {
  id: string;
  name: string;
  address?: string;
  type?: 'remote' | 'audio' | 'gamepad' | 'peripheral';
  connected?: boolean;
  battery?: number;
}

interface NativeTvInputPayload {
  id: string;
  name: string;
  detail?: string;
  type?: 'hdmi' | 'tuner' | 'composite' | 'component' | 'displayport' | 'other';
  state?: 'connected' | 'standby' | 'disconnected';
  isPassthrough?: boolean;
  packageName?: string;
}

interface NativeWifiNetworkPayload {
  ssid: string;
  signalLabel?: string;
  rssiDbm?: number;
  secured?: boolean;
  securityType?: WifiSecurityType;
  frequencyMhz?: number;
  linkSpeedMbps?: number;
  ipAddress?: string;
}

interface TvSystemSettingsPlugin {
  setKeepScreenOn(options: { keepOn: boolean }): Promise<void>;
  openSystemSettings(): Promise<{ target: string }>;
  openBluetoothSettings(): Promise<{ target: string }>;
  openWifiSettings(): Promise<{ target: string }>;
  openTvInputSettings(): Promise<{ target: string }>;
  openAccessibilitySettings(): Promise<{ target: string }>;
  openScreensaverSettings(): Promise<{ target: string }>;
  getHomeInterceptStatus(): Promise<HomeInterceptStatus>;
  setHomeInterceptEnabled(options: { enabled: boolean }): Promise<HomeInterceptStatus>;
  setWakeCoverEnabled(options: { enabled: boolean }): Promise<HomeInterceptStatus>;
  openOverlayPermissionSettings(): Promise<{ target: string }>;
  getTvInputs(): Promise<{
    supported: boolean;
    inputs: NativeTvInputPayload[];
  }>;
  switchTvInput(options: { inputId: string }): Promise<{
    switched: boolean;
    method: string;
  }>;
  getWifiStatus(): Promise<{
    supported?: boolean;
    wifiEnabled: boolean;
    connected: boolean;
    permissionRequired?: boolean;
    network?: NativeWifiNetworkPayload | null;
    strongestAvailable?: NativeWifiNetworkPayload | null;
  }>;
  requestWifiPermission(): Promise<{ granted: boolean }>;
  getBluetoothDevices(): Promise<{
    enabled: boolean;
    permissionRequired?: boolean;
    devices: NativeBluetoothDevicePayload[];
  }>;
  requestBluetoothPermission(): Promise<{ granted: boolean }>;
  toggleBluetooth(options: { enable: boolean }): Promise<{
    changed: boolean;
    openedSettings?: boolean;
    enabled: boolean;
  }>;
  showSoftInput(options?: {
    xRatio?: number;
    yRatio?: number;
    allowTapFallback?: boolean;
  }): Promise<void>;
  startQrPasteSession(options: {
    fieldLabel?: string;
    includeBackdropMeta?: boolean;
  }): Promise<{
    url: string;
    token: string;
    ip: string;
    port: number;
  }>;
  stopQrPasteSession(): Promise<void>;
  startQrPhotoUploadSession(options?: {
    defaultAlbum?: string;
  }): Promise<{
    url: string;
    token: string;
    ip: string;
    port: number;
  }>;
  stopQrPhotoUploadSession(): Promise<void>;
  consumeQrUploadedFile(options: { filePath: string }): Promise<void>;
  getSavedLocalFolderInfo(): Promise<{ folderName?: string }>;
  clearSavedLocalFolder(): Promise<void>;
  pickLocalFolder(): Promise<NativeLocalFolderResult>;
  syncLocalFolder(): Promise<NativeLocalFolderResult>;
  startQrImageSearchSession(options?: {
    defaultAlbum?: string;
    defaultQuery?: string;
    defaultSources?: string[];
  }): Promise<{
    url: string;
    token: string;
    ip: string;
    port: number;
  }>;
  stopQrImageSearchSession(): Promise<void>;
  startQrManageLibrarySession(options: {
    snapshotJson: string;
  }): Promise<{
    url: string;
    token: string;
    ip: string;
    port: number;
  }>;
  updateQrManageLibrarySession(options: {
    snapshotJson: string;
    ackBatchSeq?: number;
  }): Promise<void>;
  saveQrManageThumbnail(options: {
    thumbKey: string;
    dataBase64: string;
  }): Promise<void>;
  setQrManageBackgroundMode(options: {
    enabled: boolean;
  }): Promise<QrManageSessionStatus>;
  getQrManageSessionStatus(): Promise<QrManageSessionStatus>;
  stopQrManageLibrarySession(): Promise<void>;
  clearImageCache(): Promise<void>;
  analyzeImageSharpness(options: { url: string }): Promise<NativeSharpnessResult>;
  syncSmartCleanupConfig(options: {
    nightlyEnabled: boolean;
    nightlyTime: string;
    screenOffEnabled: boolean;
    trimLauncherCaches: boolean;
    enabledPackages: string[];
  }): Promise<{ ok?: boolean; lastResult?: Partial<SmartCleanupResult> }>;
  getSmartCleanupStatus(): Promise<{ lastResult?: Partial<SmartCleanupResult> }>;
  setCleanupRuntimeState(options: { arcadeActive: boolean }): Promise<void>;
  runSmartCleanupNow(): Promise<Partial<SmartCleanupResult>>;
  openRebootOrPowerDialog(): Promise<RebootActionResult>;
  getDiagnosticsStatus(): Promise<NativeDiagnosticsStatusPayload>;
  setDiagnosticsEnabled(options: { enabled: boolean }): Promise<NativeDiagnosticsStatusPayload>;
  appendDiagnosticsEvents(options: {
    events: NativeDiagnosticsAppendEventPayload[];
    flushNow?: boolean;
  }): Promise<NativeDiagnosticsStatusPayload>;
  readDiagnosticsEvents(options?: { limit?: number }): Promise<{
    status: NativeDiagnosticsStatusPayload;
    events: NativeDiagnosticsEventPayload[];
  }>;
  clearDiagnosticsLog(): Promise<NativeDiagnosticsStatusPayload>;
  addListener(
    eventName: 'qrPasteReceived',
    listenerFunc: (event: QrPasteReceivedPayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'qrPhotoUploaded',
    listenerFunc: (event: QrUploadedPhotoPayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'qrImageSearchReceived',
    listenerFunc: (event: QrImageSearchReceivedPayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'qrLibraryManageApplied',
    listenerFunc: (event: QrManageApplyPayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'qrLibraryManagePaired',
    listenerFunc: (event: QrManagePairedPayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'qrLibraryManageFinished',
    listenerFunc: (event: QrManageFinishedPayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'smartCleanupCompleted',
    listenerFunc: (event: Partial<SmartCleanupResult>) => void
  ): Promise<PluginListenerHandle>;
}

const TvSystemSettings = registerPlugin<TvSystemSettingsPlugin>('TvSystemSettings');

export interface QrPasteSessionInfo {
  url: string;
  token: string;
  ip: string;
  port: number;
}

export interface QrPasteReceivedPayload {
  token: string;
  url: string;
  title?: string;
  author?: string;
  album?: string;
}

export interface QrImageSearchPickedItem {
  url: string;
  sourceUrl?: string;
  title?: string;
  creator?: string;
  licenseLabel?: string;
}

export interface QrImageSearchReceivedPayload {
  token: string;
  mode: 'query' | 'batch';
  query?: string;
  album?: string;
  weatherTags?: WeatherTag[];
  sources?: string[];
  items?: QrImageSearchPickedItem[];
}

export interface QrManageLibrarySnapshotItem {
  id: string;
  title: string;
  creator: string;
  sourceType: WallpaperSourceMode;
  category?: CuratedCategory;
  categoryLabel: string;
  album?: string;
  description?: string;
  locationLabel?: string;
  latitude?: number;
  longitude?: number;
  takenAt?: string;
  weatherTags: WeatherTag[];
  locked: boolean;
  isActive: boolean;
  editableMeta: boolean;
  previewUrl: string;
  thumbKey?: string;
}

export interface QrManageLibrarySnapshot {
  version: number;
  ackBatchSeq: number;
  initialCategoryFilter: AlbumBrowseFilter;
  initialWeatherFilter: WeatherTag | 'all' | 'matches-now';
  initialEditItemId?: string;
  initialEditNonce?: number;
  activeWeatherTag?: WeatherTag;
  namedAlbums: Array<{ key: string; label: string; count: number }>;
  categoryOptions: Array<{ value: string; label: string; count: number }>;
  items: QrManageLibrarySnapshotItem[];
}

export interface QrManageEditEntry {
  id: string;
  hasTitle?: boolean;
  title?: string;
  hasCreator?: boolean;
  creator?: string;
  hasAlbum?: boolean;
  album?: string;
  hasDescription?: boolean;
  description?: string;
  hasLocationLabel?: boolean;
  locationLabel?: string;
  hasCoords?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  hasWeatherTags?: boolean;
  weatherTags?: WeatherTag[];
}

export interface QrManageApplyPayload {
  token: string;
  batchSeq: number;
  keepIds: string[];
  unkeepIds: string[];
  deleteIds: string[];
  edits: QrManageEditEntry[];
}

export interface QrManageSessionStatus {
  active: boolean;
  backgroundEnabled: boolean;
  paired: boolean;
  token?: string;
}

export interface QrManagePairedPayload {
  token: string;
  paired: boolean;
}

export interface QrManageFinishedPayload {
  token: string;
  reason?: 'phone-finish' | 'timeout' | string;
}

export interface NativeSharpnessResult {
  status: 'sharp' | 'blurry' | 'unchecked';
  tier: 'sharp' | 'soft' | 'very-soft' | 'upscaled' | 'unchecked';
  score: number | null;
  halfScore?: number | null;
  blurRatio?: number | null;
  width?: number;
  height?: number;
  isDarkScene?: boolean;
}

export interface SystemSettingsLaunchResult {
  launched: boolean;
  target: string;
  reason?: 'web-preview' | 'error';
}

export interface NativeBluetoothSnapshot {
  enabled: boolean;
  permissionRequired: boolean;
  devices: BluetoothDevice[];
}

export interface HomeInterceptStatus {
  supported: boolean;
  enabled: boolean;
  accessibilityServiceEnabled: boolean;
  wakeCoverEnabled: boolean;
  overlayPermissionGranted: boolean;
  stockLauncherPackage: string | null;
}

export interface NativeDiagnosticsStatusPayload {
  enabled: boolean;
  entryCount: number;
  maxEntries: number;
  sizeBytes: number;
  maxBytes: number;
  primaryPath: string;
  mirrorPath: string;
  isMirroredToDownloads: boolean;
  savePath: string;
}

export interface NativeDiagnosticsAppendEventPayload {
  ts: string;
  level: 'info' | 'warn' | 'error';
  source: string;
  event: string;
  detail?: string;
}

export interface NativeDiagnosticsEventPayload {
  ts: string;
  level: 'info' | 'warn' | 'error';
  source: string;
  event: string;
  detail: string;
}

export async function setNativeKeepScreenOn(keepOn: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.setKeepScreenOn({ keepOn });
  } catch {
    // Ignore flag update errors
  }
}

export async function openAndroidSystemSettings(): Promise<SystemSettingsLaunchResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      launched: false,
      target: 'com.android.tv.settings',
      reason: 'web-preview',
    };
  }

  try {
    const result = await TvSystemSettings.openSystemSettings();
    return {
      launched: true,
      target: result?.target || 'com.android.tv.settings',
    };
  } catch {
    return {
      launched: false,
      target: 'android.settings.SETTINGS',
      reason: 'error',
    };
  }
}

export async function openAndroidBluetoothSettings(): Promise<SystemSettingsLaunchResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      launched: false,
      target: 'android.settings.BLUETOOTH_SETTINGS',
      reason: 'web-preview',
    };
  }

  try {
    const result = await TvSystemSettings.openBluetoothSettings();
    return {
      launched: true,
      target: result?.target || 'android.settings.BLUETOOTH_SETTINGS',
    };
  } catch {
    return {
      launched: false,
      target: 'android.settings.BLUETOOTH_SETTINGS',
      reason: 'error',
    };
  }
}

export async function openAndroidInputSettings(): Promise<SystemSettingsLaunchResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      launched: false,
      target: 'com.android.tv.settings.inputs',
      reason: 'web-preview',
    };
  }

  try {
    const result = await TvSystemSettings.openTvInputSettings();
    return {
      launched: true,
      target: result?.target || 'com.android.tv.settings',
    };
  } catch {
    return {
      launched: false,
      target: 'android.settings.DISPLAY_SETTINGS',
      reason: 'error',
    };
  }
}

export async function openAndroidAccessibilitySettings(): Promise<SystemSettingsLaunchResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      launched: false,
      target: 'android.settings.ACCESSIBILITY_SETTINGS',
      reason: 'web-preview',
    };
  }

  try {
    const result = await TvSystemSettings.openAccessibilitySettings();
    return {
      launched: true,
      target: result?.target || 'android.settings.ACCESSIBILITY_SETTINGS',
    };
  } catch {
    return {
      launched: false,
      target: 'android.settings.ACCESSIBILITY_SETTINGS',
      reason: 'error',
    };
  }
}

export async function openAndroidScreensaverSettings(): Promise<SystemSettingsLaunchResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      launched: false,
      target: 'android.settings.DREAM_SETTINGS',
      reason: 'web-preview',
    };
  }

  try {
    const result = await TvSystemSettings.openScreensaverSettings();
    return {
      launched: true,
      target: result?.target || 'android.settings.DREAM_SETTINGS',
    };
  } catch {
    return {
      launched: false,
      target: 'android.settings.DREAM_SETTINGS',
      reason: 'error',
    };
  }
}

export async function getNativeHomeInterceptStatus(): Promise<HomeInterceptStatus> {
  if (!Capacitor.isNativePlatform()) {
    return {
      supported: false,
      enabled: false,
      accessibilityServiceEnabled: false,
      wakeCoverEnabled: false,
      overlayPermissionGranted: false,
      stockLauncherPackage: null,
    };
  }

  try {
    const res = await TvSystemSettings.getHomeInterceptStatus();
    return {
      supported: res?.supported !== false,
      enabled: Boolean(res?.enabled),
      accessibilityServiceEnabled: Boolean(res?.accessibilityServiceEnabled),
      wakeCoverEnabled: Boolean(res?.wakeCoverEnabled),
      overlayPermissionGranted: Boolean(res?.overlayPermissionGranted),
      stockLauncherPackage:
        typeof res?.stockLauncherPackage === 'string' && res.stockLauncherPackage.trim().length > 0
          ? res.stockLauncherPackage.trim()
          : null,
    };
  } catch {
    return {
      supported: true,
      enabled: false,
      accessibilityServiceEnabled: false,
      wakeCoverEnabled: false,
      overlayPermissionGranted: false,
      stockLauncherPackage: null,
    };
  }
}

export async function setNativeHomeInterceptEnabled(
  enabled: boolean
): Promise<HomeInterceptStatus> {
  if (!Capacitor.isNativePlatform()) {
    return {
      supported: false,
      enabled: false,
      accessibilityServiceEnabled: false,
      wakeCoverEnabled: false,
      overlayPermissionGranted: false,
      stockLauncherPackage: null,
    };
  }

  try {
    const res = await TvSystemSettings.setHomeInterceptEnabled({ enabled });
    return {
      supported: res?.supported !== false,
      enabled: Boolean(res?.enabled),
      accessibilityServiceEnabled: Boolean(res?.accessibilityServiceEnabled),
      wakeCoverEnabled: Boolean(res?.wakeCoverEnabled),
      overlayPermissionGranted: Boolean(res?.overlayPermissionGranted),
      stockLauncherPackage:
        typeof res?.stockLauncherPackage === 'string' && res.stockLauncherPackage.trim().length > 0
          ? res.stockLauncherPackage.trim()
          : null,
    };
  } catch {
    return getNativeHomeInterceptStatus();
  }
}

export async function setNativeWakeCoverEnabled(
  enabled: boolean
): Promise<HomeInterceptStatus> {
  if (!Capacitor.isNativePlatform()) {
    return {
      supported: false,
      enabled: false,
      accessibilityServiceEnabled: false,
      wakeCoverEnabled: false,
      overlayPermissionGranted: false,
      stockLauncherPackage: null,
    };
  }

  try {
    const res = await TvSystemSettings.setWakeCoverEnabled({ enabled });
    return {
      supported: res?.supported !== false,
      enabled: Boolean(res?.enabled),
      accessibilityServiceEnabled: Boolean(res?.accessibilityServiceEnabled),
      wakeCoverEnabled: Boolean(res?.wakeCoverEnabled),
      overlayPermissionGranted: Boolean(res?.overlayPermissionGranted),
      stockLauncherPackage:
        typeof res?.stockLauncherPackage === 'string' && res.stockLauncherPackage.trim().length > 0
          ? res.stockLauncherPackage.trim()
          : null,
    };
  } catch {
    return getNativeHomeInterceptStatus();
  }
}

export async function openAndroidOverlaySettings(): Promise<SystemSettingsLaunchResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      launched: false,
      target: 'android.settings.action.MANAGE_OVERLAY_PERMISSION',
      reason: 'web-preview',
    };
  }

  try {
    const result = await TvSystemSettings.openOverlayPermissionSettings();
    return {
      launched: true,
      target: result?.target || 'android.settings.action.MANAGE_OVERLAY_PERMISSION',
    };
  } catch {
    return {
      launched: false,
      target: 'android.settings.action.MANAGE_OVERLAY_PERMISSION',
      reason: 'error',
    };
  }
}

export async function getNativeTvInputs(): Promise<{
  supported: boolean;
  inputs: TvInputDevice[];
} | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  try {
    const res = await TvSystemSettings.getTvInputs();
    const raw = Array.isArray(res?.inputs) ? res.inputs : [];
    const inputs: TvInputDevice[] = raw
      .filter((item) => item && typeof item.id === 'string' && item.id.trim().length > 0)
      .map((item) => ({
        id: item.id,
        name: (item.name || 'TV Input').trim(),
        detail: (item.detail || '').trim(),
        type:
          item.type === 'hdmi' ||
          item.type === 'tuner' ||
          item.type === 'composite' ||
          item.type === 'component' ||
          item.type === 'displayport'
            ? item.type
            : 'other',
        state:
          item.state === 'connected' || item.state === 'standby'
            ? item.state
            : 'disconnected',
        isPassthrough: Boolean(item.isPassthrough),
        packageName: item.packageName,
      }));
    return {
      supported: Boolean(res?.supported),
      inputs,
    };
  } catch {
    return null;
  }
}

export async function switchNativeTvInput(
  inputId: string
): Promise<{ switched: boolean; method: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { switched: false, method: 'web-preview' };
  }
  try {
    const res = await TvSystemSettings.switchTvInput({ inputId });
    return {
      switched: Boolean(res?.switched),
      method: res?.method || 'unknown',
    };
  } catch {
    return { switched: false, method: 'error' };
  }
}

export async function getNativeBluetoothState(): Promise<NativeBluetoothSnapshot | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  try {
    const res = await TvSystemSettings.getBluetoothDevices();
    const rawDevices = Array.isArray(res?.devices) ? res.devices : [];
    const devices: BluetoothDevice[] = rawDevices
      .filter((d) => d && typeof d.name === 'string' && d.name.trim().length > 0)
      .map((d, idx) => ({
        id: d.id || d.address || `bt-native-${idx}`,
        name: d.name.trim(),
        address: d.address,
        type:
          d.type === 'remote' || d.type === 'audio' || d.type === 'gamepad'
            ? d.type
            : 'peripheral',
        connected: Boolean(d.connected),
        battery:
          typeof d.battery === 'number' && d.battery >= 0 && d.battery <= 100
            ? d.battery
            : undefined,
      }));

    return {
      enabled: Boolean(res?.enabled),
      permissionRequired: Boolean(res?.permissionRequired),
      devices,
    };
  } catch {
    return null;
  }
}

export async function requestNativeBluetoothPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await TvSystemSettings.requestBluetoothPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function toggleNativeBluetooth(
  enable: boolean
): Promise<{ changed: boolean; openedSettings: boolean; enabled: boolean }> {
  if (!Capacitor.isNativePlatform()) {
    return { changed: true, openedSettings: false, enabled: enable };
  }
  try {
    const res = await TvSystemSettings.toggleBluetooth({ enable });
    return {
      changed: Boolean(res?.changed),
      openedSettings: Boolean(res?.openedSettings),
      enabled: Boolean(res?.enabled),
    };
  } catch {
    return { changed: false, openedSettings: false, enabled: !enable };
  }
}

function mapNativeWifiNetwork(
  raw?: NativeWifiNetworkPayload | null
): WifiNetworkInfo | null {
  if (!raw || typeof raw.ssid !== 'string') return null;
  const cleanSsid = raw.ssid.trim();
  if (!cleanSsid) return null;
  const securityType: WifiSecurityType =
    raw.securityType === 'WEP' || raw.securityType === 'nopass'
      ? raw.securityType
      : raw.secured === false
      ? 'nopass'
      : 'WPA';
  return {
    ssid: cleanSsid,
    signalLabel: (raw.signalLabel || 'Good').trim(),
    rssiDbm: typeof raw.rssiDbm === 'number' ? raw.rssiDbm : undefined,
    secured: securityType !== 'nopass',
    securityType,
    frequencyMhz:
      typeof raw.frequencyMhz === 'number' && raw.frequencyMhz > 0
        ? raw.frequencyMhz
        : undefined,
    linkSpeedMbps:
      typeof raw.linkSpeedMbps === 'number' && raw.linkSpeedMbps > 0
        ? raw.linkSpeedMbps
        : undefined,
    ipAddress:
      typeof raw.ipAddress === 'string' && raw.ipAddress.trim()
        ? raw.ipAddress.trim()
        : undefined,
  };
}

export async function openAndroidWifiSettings(): Promise<SystemSettingsLaunchResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      launched: false,
      target: 'android.settings.WIFI_SETTINGS',
      reason: 'web-preview',
    };
  }

  try {
    const result = await TvSystemSettings.openWifiSettings();
    return {
      launched: true,
      target: result?.target || 'android.settings.WIFI_SETTINGS',
    };
  } catch {
    return {
      launched: false,
      target: 'android.settings.WIFI_SETTINGS',
      reason: 'error',
    };
  }
}

export async function getNativeWifiStatus(): Promise<WifiStatusSnapshot | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  try {
    const res = await TvSystemSettings.getWifiStatus();
    return {
      wifiEnabled: Boolean(res?.wifiEnabled),
      connected: Boolean(res?.connected),
      permissionRequired: Boolean(res?.permissionRequired),
      network: mapNativeWifiNetwork(res?.network),
      strongestAvailable: mapNativeWifiNetwork(res?.strongestAvailable),
    };
  } catch {
    return null;
  }
}

export async function requestNativeWifiPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await TvSystemSettings.requestWifiPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function showAndroidSoftKeyboard(
  xRatio?: number,
  yRatio?: number,
  allowTapFallback = true
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    if (
      typeof xRatio === 'number' &&
      typeof yRatio === 'number' &&
      Number.isFinite(xRatio) &&
      Number.isFinite(yRatio)
    ) {
      if (allowTapFallback) {
        window.dispatchEvent(new CustomEvent('tv-suppress-touch-remote-wake'));
      }
      await TvSystemSettings.showSoftInput({
        xRatio,
        yRatio,
        allowTapFallback,
      });
    } else {
      await TvSystemSettings.showSoftInput({ allowTapFallback });
    }
  } catch {
    // Ignore unsupported platform/IME errors
  }
}

export async function showAndroidSoftKeyboardForElement(
  el: HTMLElement | null,
  allowTapFallback = true
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (!el) {
    await showAndroidSoftKeyboard(undefined, undefined, allowTapFallback);
    return;
  }
  const rect = el.getBoundingClientRect();
  const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
  const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
  if (rect.width > 0 && rect.height > 0) {
    const xPx = Math.min(vw - 2, Math.max(2, rect.left + Math.min(rect.width * 0.5, rect.width - 8)));
    const yPx = Math.min(vh - 2, Math.max(2, rect.top + rect.height * 0.5));
    await showAndroidSoftKeyboard(xPx / vw, yPx / vh, allowTapFallback);
  } else {
    await showAndroidSoftKeyboard(undefined, undefined, allowTapFallback);
  }
}

export async function startAndroidQrPasteSession(
  fieldLabel: string,
  includeBackdropMeta = false
): Promise<QrPasteSessionInfo> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Phone QR Paste local Wi-Fi server runs in the Android TV app.');
  }
  return await TvSystemSettings.startQrPasteSession({
    fieldLabel,
    includeBackdropMeta,
  });
}

export async function stopAndroidQrPasteSession(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.stopQrPasteSession();
  } catch {
    // Ignore teardown errors
  }
}

export async function addAndroidQrPasteListener(
  onReceive: (payload: QrPasteReceivedPayload) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  try {
    const handle = await TvSystemSettings.addListener('qrPasteReceived', onReceive);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function clearNativeImageCache(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.clearImageCache();
  } catch {
    // Ignore native cache cleanup failures
  }
}


export interface QrUploadedPhotoPayload {
  token: string;
  filePath: string;
  fileName: string;
  mimeType: string;
  title?: string;
  author?: string;
  album?: string;
  description?: string;
  locationLabel?: string;
  coords?: string;
}

export async function startAndroidQrPhotoUploadSession(
  defaultAlbum?: string
): Promise<QrPasteSessionInfo> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Phone QR Photo Upload local Wi-Fi server runs in the Android TV app.');
  }
  return await TvSystemSettings.startQrPhotoUploadSession(
    defaultAlbum ? { defaultAlbum } : undefined
  );
}

export async function stopAndroidQrPhotoUploadSession(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.stopQrPhotoUploadSession();
  } catch {
    // Ignore teardown errors
  }
}

export async function consumeAndroidQrUploadedFile(filePath: string): Promise<void> {
  if (!Capacitor.isNativePlatform() || !filePath) return;
  try {
    await TvSystemSettings.consumeQrUploadedFile({ filePath });
  } catch {
    // Ignore cleanup errors
  }
}

export interface QrLocalFolderEntry {
  filePath: string;
  fileName: string;
  mimeType: string;
  relativePath: string;
}

export interface NativeLocalFolderResult {
  supported: boolean;
  cancelled: boolean;
  needsPick?: boolean;
  usedFileFallback?: boolean;
  folderName?: string;
  error?: string;
  errorCount?: number;
  entries: QrLocalFolderEntry[];
}

export async function getAndroidSavedLocalFolderInfo(): Promise<{ folderName?: string } | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await TvSystemSettings.getSavedLocalFolderInfo();
    if (res && typeof res.folderName === 'string' && res.folderName.trim().length > 0) {
      return { folderName: res.folderName.trim() };
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearAndroidSavedLocalFolder(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.clearSavedLocalFolder();
  } catch {
    // Ignore clear errors
  }
}

export async function pickAndroidLocalFolder(): Promise<NativeLocalFolderResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      supported: false,
      cancelled: false,
      error: 'Native folder picker runs in the Android TV app.',
      entries: [],
    };
  }
  try {
    const res = await TvSystemSettings.pickLocalFolder();
    return {
      supported: res?.supported !== false,
      cancelled: Boolean(res?.cancelled),
      needsPick: Boolean(res?.needsPick),
      usedFileFallback: Boolean(res?.usedFileFallback),
      folderName: typeof res?.folderName === 'string' ? res.folderName : undefined,
      error: typeof res?.error === 'string' ? res.error : undefined,
      errorCount: typeof res?.errorCount === 'number' ? res.errorCount : undefined,
      entries: Array.isArray(res?.entries) ? res.entries : [],
    };
  } catch {
    return {
      supported: false,
      cancelled: false,
      error: 'Could not open folder picker on this TV. Use Select Photos or Phone QR instead.',
      entries: [],
    };
  }
}

export async function syncAndroidLocalFolder(): Promise<NativeLocalFolderResult> {
  if (!Capacitor.isNativePlatform()) {
    return {
      supported: false,
      cancelled: false,
      entries: [],
    };
  }
  try {
    const res = await TvSystemSettings.syncLocalFolder();
    return {
      supported: res?.supported !== false,
      cancelled: Boolean(res?.cancelled),
      needsPick: Boolean(res?.needsPick),
      folderName: typeof res?.folderName === 'string' ? res.folderName : undefined,
      error: typeof res?.error === 'string' ? res.error : undefined,
      errorCount: typeof res?.errorCount === 'number' ? res.errorCount : undefined,
      entries: Array.isArray(res?.entries) ? res.entries : [],
    };
  } catch {
    return {
      supported: true,
      cancelled: false,
      needsPick: true,
      entries: [],
    };
  }
}

export async function addAndroidQrPhotoUploadListener(
  onReceive: (payload: QrUploadedPhotoPayload) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  try {
    const handle = await TvSystemSettings.addListener('qrPhotoUploaded', onReceive);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function startAndroidQrImageSearchSession(
  defaultAlbum?: string,
  defaultQuery?: string,
  defaultSources?: string[]
): Promise<QrPasteSessionInfo> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Phone QR Image Search local Wi-Fi server runs in the Android TV app.');
  }
  return await TvSystemSettings.startQrImageSearchSession({
    ...(defaultAlbum ? { defaultAlbum } : {}),
    ...(defaultQuery ? { defaultQuery } : {}),
    ...(defaultSources && defaultSources.length > 0 ? { defaultSources } : {}),
  });
}

export async function stopAndroidQrImageSearchSession(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.stopQrImageSearchSession();
  } catch {
    // Ignore teardown errors
  }
}

export async function addAndroidQrImageSearchListener(
  onReceive: (payload: QrImageSearchReceivedPayload) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  try {
    const handle = await TvSystemSettings.addListener('qrImageSearchReceived', onReceive);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function startAndroidQrManageLibrarySession(
  snapshot: QrManageLibrarySnapshot
): Promise<QrPasteSessionInfo> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Manage Library by Phone runs on the Android TV device.');
  }
  return await TvSystemSettings.startQrManageLibrarySession({
    snapshotJson: JSON.stringify(snapshot),
  });
}

export async function updateAndroidQrManageLibrarySession(
  snapshot: QrManageLibrarySnapshot,
  ackBatchSeq?: number
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.updateQrManageLibrarySession({
      snapshotJson: JSON.stringify(snapshot),
      ...(typeof ackBatchSeq === 'number' ? { ackBatchSeq } : {}),
    });
  } catch {
    // Ignore update errors when session is closing
  }
}

export async function saveAndroidQrManageThumbnail(
  thumbKey: string,
  dataBase64: string
): Promise<void> {
  if (!Capacitor.isNativePlatform() || !thumbKey || !dataBase64) return;
  try {
    await TvSystemSettings.saveQrManageThumbnail({ thumbKey, dataBase64 });
  } catch {
    // Ignore thumbnail cache errors
  }
}

export async function stopAndroidQrManageLibrarySession(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.stopQrManageLibrarySession();
  } catch {
    // Ignore teardown errors
  }
}

export async function setAndroidQrManageBackgroundMode(
  enabled: boolean
): Promise<QrManageSessionStatus | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await TvSystemSettings.setQrManageBackgroundMode({ enabled });
  } catch {
    return null;
  }
}

export async function getAndroidQrManageSessionStatus(): Promise<QrManageSessionStatus | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await TvSystemSettings.getQrManageSessionStatus();
  } catch {
    return null;
  }
}

export async function addAndroidQrManageLibraryListener(
  onApply: (payload: QrManageApplyPayload) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  try {
    const handle = await TvSystemSettings.addListener('qrLibraryManageApplied', onApply);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function addAndroidQrManagePairedListener(
  onPaired: (payload: QrManagePairedPayload) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  try {
    const handle = await TvSystemSettings.addListener('qrLibraryManagePaired', onPaired);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function addAndroidQrManageFinishedListener(
  onFinished: (payload: QrManageFinishedPayload) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  try {
    const handle = await TvSystemSettings.addListener('qrLibraryManageFinished', onFinished);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function getNativeDiagnosticsStatus(): Promise<NativeDiagnosticsStatusPayload | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await TvSystemSettings.getDiagnosticsStatus();
  } catch {
    return null;
  }
}

export async function setNativeDiagnosticsEnabled(
  enabled: boolean
): Promise<NativeDiagnosticsStatusPayload | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await TvSystemSettings.setDiagnosticsEnabled({ enabled });
  } catch {
    return null;
  }
}

export async function appendNativeDiagnosticsEvents(
  events: NativeDiagnosticsAppendEventPayload[],
  flushNow = false
): Promise<NativeDiagnosticsStatusPayload | null> {
  if (!Capacitor.isNativePlatform() || events.length === 0) return null;
  try {
    return await TvSystemSettings.appendDiagnosticsEvents({ events, flushNow });
  } catch {
    return null;
  }
}

export async function readNativeDiagnosticsEvents(
  limit?: number
): Promise<{
  status: NativeDiagnosticsStatusPayload;
  events: NativeDiagnosticsEventPayload[];
} | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await TvSystemSettings.readDiagnosticsEvents(
      typeof limit === 'number' ? { limit } : undefined
    );
  } catch {
    return null;
  }
}

export async function clearNativeDiagnosticsLog(): Promise<NativeDiagnosticsStatusPayload | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await TvSystemSettings.clearDiagnosticsLog();
  } catch {
    return null;
  }
}

export async function syncNativeSmartCleanupConfig(
  config: SmartCleanupConfig
): Promise<SmartCleanupResult | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await TvSystemSettings.syncSmartCleanupConfig({
      nightlyEnabled: config.nightlyEnabled,
      nightlyTime: config.nightlyTime,
      screenOffEnabled: config.screenOffEnabled,
      trimLauncherCaches: config.trimLauncherCaches,
      enabledPackages: config.enabledPackages,
    });
    return normalizeSmartCleanupResult(res?.lastResult);
  } catch {
    return null;
  }
}

export async function getNativeSmartCleanupStatus(): Promise<SmartCleanupResult | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await TvSystemSettings.getSmartCleanupStatus();
    return normalizeSmartCleanupResult(res?.lastResult);
  } catch {
    return null;
  }
}

export async function setNativeCleanupRuntimeState(arcadeActive: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TvSystemSettings.setCleanupRuntimeState({ arcadeActive });
  } catch {
    // Ignore runtime guard sync failures
  }
}

export async function runNativeSmartCleanupNow(): Promise<SmartCleanupResult | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await TvSystemSettings.runSmartCleanupNow();
    return normalizeSmartCleanupResult(res);
  } catch {
    return null;
  }
}

export async function addAndroidSmartCleanupListener(
  onCompleted: (result: SmartCleanupResult) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  const onWindowFallback = (ev: Event) => {
    const parsed = normalizeSmartCleanupResult(
      (ev as CustomEvent<Partial<SmartCleanupResult>>).detail
    );
    if (parsed) onCompleted(parsed);
  };
  window.addEventListener('smart-cleanup-completed', onWindowFallback);
  try {
    const handle = await TvSystemSettings.addListener('smartCleanupCompleted', (raw) => {
      const parsed = normalizeSmartCleanupResult(raw);
      if (parsed) onCompleted(parsed);
    });
    return () => {
      window.removeEventListener('smart-cleanup-completed', onWindowFallback);
      void handle.remove();
    };
  } catch {
    return () => {
      window.removeEventListener('smart-cleanup-completed', onWindowFallback);
    };
  }
}

export async function analyzeAndroidImageSharpness(
  url: string
): Promise<NativeSharpnessResult | null> {
  if (!Capacitor.isNativePlatform() || !url) return null;
  try {
    const res = await TvSystemSettings.analyzeImageSharpness({ url });
    if (!res || !res.status) return null;
    return res;
  } catch {
    return null;
  }
}

export interface RebootActionResult {
  opened: boolean;
  method: 'power-dialog' | 'settings' | 'none' | 'web-preview';
  target?: string;
}

export async function openAndroidRebootOrPowerDialog(): Promise<RebootActionResult> {
  if (!Capacitor.isNativePlatform()) {
    return { opened: false, method: 'web-preview' };
  }
  try {
    const res = await TvSystemSettings.openRebootOrPowerDialog();
    const method =
      res?.method === 'power-dialog' || res?.method === 'settings' || res?.method === 'none'
        ? res.method
        : 'none';
    return {
      opened: Boolean(res?.opened),
      method,
      target: typeof res?.target === 'string' ? res.target : undefined,
    };
  } catch {
    return { opened: false, method: 'none' };
  }
}
