export type LauncherScreen =
  | 'default'
  | 'ambient'
  | 'quick-settings'
  | 'apps-drawer'
  | 'weather';

export type FerrofluidIntensity = 'subtle' | 'balanced' | 'vivid';
export type AnimationQuality = 'basic' | 'smooth' | 'polished' | 'fluid' | 'spotlight';
export type ClockFormat = '12h' | '24h';
export type CuratedCategory =
  | 'nature'
  | 'landscape'
  | 'seascapes'
  | 'animals'
  | 'space'
  | 'satellite'
  | 'classical-art'
  | 'abstract-art'
  | 'ink-art'
  | 'architecture'
  | 'geometric';
export type WallpaperSourceMode = 'curated' | 'local-album' | 'custom-urls';
export type SlideshowPoolKey = CuratedCategory | 'local-album' | 'custom-urls';
export type AlbumBrowseFilter = 'all' | 'deleted' | SlideshowPoolKey | `album:${string}`;
export type WallpaperSourceId =
  | 'wikimedia'
  | 'nasa'
  | 'cleveland'
  | 'artic'
  | 'openverse'
  | 'polyhaven'
  | 'local'
  | 'custom-url'
  | 'other';
export type WeatherTag =
  | 'none'
  | 'clear'
  | 'cloudy'
  | 'rainy'
  | 'stormy'
  | 'snowy'
  | 'foggy';

export interface AppItem {
  id: string;
  name: string;
  category: string;
  packageName: string;
  version: string;
  sizeMb: number;
  cacheMb: number;
  accentColor: string;
  iconKey: string;
  iconDataUrl?: string;
  iconTransparent?: boolean;
  iconIsBanner?: boolean;
  permissions: string[];
  description: string;
}

export interface WallpaperItem {
  id: string;
  title: string;
  creator: string;
  sourceUrl: string;
  imageUrl: string;
  sourceType: WallpaperSourceMode;
  category?: CuratedCategory;
  album?: string;
  weatherTags?: WeatherTag[];
  cropScale?: number;
  description?: string;
  locationLabel?: string;
  latitude?: number;
  longitude?: number;
  takenAt?: string;
  metadataDiagnostic?: string;
}

export interface WeatherHourSlice {
  timeIso: string;
  timeLabel: string;
  tempC: number;
  apparentTempC?: number;
  precipProb: number;
  precipMm?: number;
  humidityPct?: number;
  cloudCoverPct?: number;
  uvIndex?: number;
  weatherCode: number;
  conditionLabel: string;
  windSpeedKmh?: number;
  windGustKmh: number;
  windDirectionDeg?: number;
  isBadWeather: boolean;
  isSevereWarning?: boolean;
  warningColour?: 'Red' | 'Orange' | 'Yellow';
  warningHeadline?: string;
}

export interface WeatherDaySlice {
  dateIso: string;
  dayLabel: string;
  weatherCode: number;
  conditionLabel: string;
  tempMaxC: number;
  tempMinC: number;
  apparentTempMaxC?: number;
  apparentTempMinC?: number;
  precipProbMax: number;
  precipSumMm?: number;
  windSpeedMaxKmh?: number;
  windGustMaxKmh: number;
  windDirectionDeg?: number;
  uvIndexMax?: number;
  sunriseIso?: string;
  sunsetIso?: string;
  isBadWeather: boolean;
  isSevereWarning: boolean;
  warningColour?: 'Red' | 'Orange' | 'Yellow';
  warningHeadline?: string;
}

export interface ManualCityOption {
  name: string;
  region?: string;
  country: string;
  latitude: number;
  longitude: number;
}

export interface WeatherAlertItem {
  id: string;
  source: 'metservice' | 'nws' | 'meteoalarm' | 'bom' | 'canada' | 'custom' | 'forecast';
  event: string;
  headline: string;
  severity: 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';
  colourLevel?: 'Red' | 'Orange' | 'Yellow';
  areaDesc?: string;
  description?: string;
  instruction?: string;
  onsetIso?: string;
  expiresIso?: string;
  nextUpdateIso?: string;
  webUrl?: string;
}

export interface WeatherState {
  enabled: boolean;
  locationMode: 'gps' | 'manual';
  manualCity: ManualCityOption;
  activeLocationLabel: string;
  usingGpsFallback: boolean;
  loading: boolean;
  error: string | null;
  current: {
    tempC: number;
    weatherCode: number;
    conditionLabel: string;
    windKmh: number;
    windGustKmh: number;
  } | null;
  nextFourHours: WeatherHourSlice[];
  hourly24Hours: WeatherHourSlice[];
  daily7Days: WeatherDaySlice[];
  activeAlerts: WeatherAlertItem[];
  hasWarning: boolean;
  warningHeadline: string | null;
  extendedWarningHeadline: string | null;
  badWeatherChanceMax: number;
  lastUpdated: number | null;
}

export interface BluetoothDevice {
  id: string;
  name: string;
  type: 'remote' | 'audio' | 'gamepad' | 'peripheral';
  connected: boolean;
  battery?: number;
  address?: string;
}

export type WifiSecurityType = 'WPA' | 'WEP' | 'nopass';

export interface WifiNetworkInfo {
  ssid: string;
  signalLabel: string;
  rssiDbm?: number;
  secured: boolean;
  securityType: WifiSecurityType;
  frequencyMhz?: number;
  linkSpeedMbps?: number;
  ipAddress?: string;
}

export interface WifiStatusSnapshot {
  wifiEnabled: boolean;
  connected: boolean;
  permissionRequired: boolean;
  network: WifiNetworkInfo | null;
  strongestAvailable: WifiNetworkInfo | null;
}

export interface TvInputDevice {
  id: string;
  name: string;
  detail: string;
  type: 'hdmi' | 'tuner' | 'composite' | 'component' | 'displayport' | 'other';
  state: 'connected' | 'standby' | 'disconnected';
  isPassthrough: boolean;
  packageName?: string;
}

export type AppDrawerSortMode = 'default' | 'recent' | 'az' | 'za' | 'color';

export interface LauncherSettings {
  showClock: boolean;
  clockFormat: ClockFormat;
  scrimOpacity: number; // 0.35 to 0.85
  ferrofluidIntensity: FerrofluidIntensity;
  animationQuality: AnimationQuality;
  slideshowIntervalSec: number; // 0 = off (pinned), 20, 45, 90, 120, 180, 240
  pinnedWallpaperId?: string | null;
  autoStartAmbientMode: boolean;
  ambientInactivitySec: number;
  ambientSlideshowIntervalSec: number; // 0 = off, 10, 15, 20, 30, 45, 60, 90
  ambientUiHideSec: number;
  slideshowPools: Record<SlideshowPoolKey, boolean>;
  customAlbumPools: Record<string, boolean>;
  excludedSources?: WallpaperSourceId[];
  syncBackgroundToWeather: boolean;
  wallpaperWeatherTags: Record<string, WeatherTag[]>;
  hiddenWallpaperIds: string[];
  dismissedRestoreIds?: string[];
  publicReleaseRepo: string;
  activeInput: string;
  wifiEnabled: boolean;
  wifiNetwork: string;
  savedWifiPasswords: Record<string, string>;
  bluetoothEnabled: boolean;
  bluetoothDevices: BluetoothDevice[];
  showTouchRemote: boolean;
  customCapFeedUrl?: string;
  lockedWallpaperIds: string[];
  preventStockAmbientMode: boolean;
  troubleshootingLogEnabled: boolean;
  homeAppCount: number;
  drawerSortMode: AppDrawerSortMode;
  appLastUsedAt: Record<string, number>;
}

export type ModalOverlay =
  | null
  | { type: 'app-action'; appId: string; from: 'default' | 'drawer' }
  | { type: 'app-info'; appId: string }
  | {
      type: 'full-settings';
      tab: 'display' | 'weather' | 'albums' | 'slideshow' | 'apps' | 'cleanup' | 'github';
    }
  | {
      type: 'album-picker';
      initialEditItemId?: string;
      returnToAmbient?: boolean;
    }
  | { type: 'qr-detail' }
  | { type: 'qr-manage'; initialEditItemId?: string }
  | { type: 'wifi-qr' };
