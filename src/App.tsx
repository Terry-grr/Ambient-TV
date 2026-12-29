import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  RotateCcw,
  Settings,
} from 'lucide-react';
import {
  CURATED_WALLPAPERS,
  DEFAULT_APPS,
  DEFAULT_MANUAL_CITY,
  DEFAULT_SETTINGS,
  DEFAULT_SLIDESHOW_POOLS,
  DEFAULT_TV_INPUTS,
  SLIDESHOW_POOL_LABELS,
} from './data/defaults';
import {
  AnimationQuality,
  AppDrawerSortMode,
  AppItem,
  BluetoothDevice,
  CuratedCategory,
  LauncherScreen,
  LauncherSettings,
  ManualCityOption,
  ModalOverlay,
  SlideshowPoolKey,
  TvInputDevice,
  WallpaperItem,
  WallpaperSourceId,
  WeatherState,
  WeatherTag,
  WifiStatusSnapshot,
} from './types/launcher';
import {
  ArchivePullSourceId,
  getWallpaperSourceId,
  WALLPAPER_SOURCE_MAP,
} from './utils/wallpaperSource';
import { readSharpnessScanState } from './utils/imageSharpness';
import {
  clearLocalAlbumPhotos,
  deletePolyHavenCrop,
  ensurePolyHavenCropResolved,
  FolderSyncResult,
  getAlbumPoolKey,
  hydratePolyHavenCrops,
  loadLocalAlbumWallpapers,
  LocalAlbumUploadMeta,
  LocalPhotoExtraMeta,
  normalizeAlbumName,
  releaseBackgroundThumbCaches,
  releaseUnusedFullResUrls,
  removeLocalAlbumPhoto,
  resolveWallpaperDisplayUrl,
  sanitizeWallpaperText,
  saveLocalAlbumFiles,
  setFullResLruLimit,
  updateLocalAlbumMetadata,
} from './utils/albumStorage';
import { setMaxConcurrentEquirectCrops } from './utils/equirectCrop';
import { resolveScaledRuntimeProfile } from './utils/deviceTier';
import {
  getActiveDialog,
  getDialogFocusables,
  getDialogFocusedElement,
  moveDialogFocus,
  setDialogFocusedElement,
} from './utils/tvDialogFocus';
import {
  fetchFourHourForecast,
  mapWeatherToTag,
  resolveDeviceLocation,
} from './services/weatherService';
import {
  clearDeviceImageCaches,
  ensureSeedCatalogLoaded,
  filterWallpapersByWeather,
  getEffectiveWeatherTags,
  getPurgedRemoteCatalogItems,
  isBuiltinCuratedWallpaperId,
  loadMergedCuratedCatalog,
  purgeRemoteCatalogItems,
  refreshOpenArchiveCatalogWithStats,
  removePurgedRemoteCatalogItems,
  restoreSelectedRemoteCatalogItems,
  toggleItemWeatherTag,
} from './services/wallpaperCatalogService';
import {
  addAndroidSmartCleanupListener,
  getNativeBluetoothState,
  getNativeSmartCleanupStatus,
  getNativeTvInputs,
  getNativeWifiStatus,
  openAndroidBluetoothSettings,
  openAndroidInputSettings,
  openAndroidRebootOrPowerDialog,
  openAndroidSystemSettings,
  openAndroidWifiSettings,
  QrManageApplyPayload,
  requestNativeBluetoothPermission,
  requestNativeWifiPermission,
  runNativeSmartCleanupNow,
  setNativeCleanupRuntimeState,
  setNativeKeepScreenOn,
  switchNativeTvInput,
  syncNativeSmartCleanupConfig,
  toggleNativeBluetooth,
} from './services/systemSettings';
import {
  getLocalDateKey,
  getRebootReminderDayLabel,
  readLastCompletedRebootReminderDate,
  readLastSmartCleanupResult,
  readSmartCleanupConfig,
  reconcileSmartCleanupPresets,
  shouldShowRebootReminderBanner,
  SmartCleanupConfig,
  SmartCleanupResult,
  writeLastCompletedRebootReminderDate,
  writeLastSmartCleanupResult,
  writeSmartCleanupConfig,
} from './services/smartCleanup';
import {
  consumeBootTransientOverlayReset,
  getDiagnosticAlbumTab,
  recordDiagnosticEvent,
  setDiagnosticsMemoryEnabled,
  startForegroundFrameMonitor,
  syncDiagnosticsEnabledToPlatform,
} from './services/diagnosticsLog';
import { useQrManageSession } from './hooks/useQrManageSession';
import {
  activateTextInputEdit,
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  isTextInputElement,
  syncTextInputPassthrough,
  unlockTextInputOnPointerDown,
} from './utils/tvTextInput';
import {
  fetchNativeInstalledApps,
  isNativeAndroidPlatform,
  launchNativeApp,
  openNativeAppDetails,
  uninstallNativeApp,
} from './services/nativeApps';
import {
  isSafeHttpUrl,
  normalizeSafeHttpsFeedUrl,
  parseGithubRepoSlug,
  sanitizeWallpaperImageUrl,
} from './utils/urlValidation';
import {
  extractPolyHavenSlug,
  isPolyHavenCropRef,
  isPolyHavenSphereRenderUrl,
  isPolyHavenTonemappedUrl,
  makePolyHavenCropRef,
  parsePolyHavenCropSlug,
} from './utils/equirectCrop';
import {
  applyDrawerPlacement,
  clampHomeAppCount,
  computeDrawerBrowseDpadStep,
  computeDrawerEditCursorStep,
  computeMaxHomeAppsForWidth,
  DEFAULT_HOME_APP_COUNT,
  DrawerMoveBlockedReason,
  DrawerMoveTarget,
  getDrawerMiddleRowIndex,
  MAX_HOME_APP_CAP,
  MIN_HOME_APP_COUNT,
  resolveHomeRowClasses,
} from './utils/homeRowLayout';
import { BackdropCanvas } from './components/BackdropCanvas';
import { FerrofluidAura } from './components/FerrofluidAura';
import { AppTile } from './components/AppTile';
import { LauncherClock } from './components/LauncherClock';
import { WeatherWidget } from './components/WeatherWidget';
import { AmbientView } from './components/AmbientView';
import {
  QuickSettingsDrawer,
  QuickSettingsHandle,
} from './components/QuickSettingsDrawer';
import { AppsDrawer } from './components/AppsDrawer';
import { AppSortDrawer, AppSortDrawerHandle } from './components/AppSortDrawer';
import type { ArcadeOverlayHandle } from './components/ArcadeOverlay';

const LazyArcadeOverlay = React.lazy(() =>
  import('./components/ArcadeOverlay').then((m) => ({
    default: m.ArcadeOverlay,
  }))
);

const ARCADE_ENABLED_STORAGE_KEY = 'ambient_tv_arcade_enabled';
import { TouchRemote } from './components/TouchRemote';
import {
  AppColorSignature,
  getAppSortKey,
  sortInstalledApps,
  warmAppColorSignatures,
} from './utils/appDrawerSort';
import {
  AppActionHandle,
  AppActionModal,
  SystemAppInfoHandle,
  SystemAppInfoModal,
} from './components/AppActionAndInfoModals';
import {
  AlbumPickerHandle,
  AlbumPickerModal,
  QrDetailModal,
  QrManageLibraryModal,
} from './components/AlbumAndWeatherModals';
import { WeatherDrawer, WeatherDrawerFocus } from './components/WeatherDrawer';
import {
  FullSettingsHandle,
  FullSettingsModal,
} from './components/FullSettingsModal';
import {
  WifiShareQrHandle,
  WifiShareQrModal,
} from './components/WifiShareQrModal';

const STORAGE_KEYS = {
  apps: 'ambient_tv_apps_v1',
  packageOrder: 'ambient_tv_package_order_v1',
  settings: 'ambient_tv_settings_v1',
  customUrls: 'ambient_tv_custom_urls_v1',
  activeWallpaperId: 'ambient_tv_active_wallpaper_v1',
  activeWallpaperSnapshot: 'ambient_tv_active_wallpaper_snapshot_v1',
  weatherPrefs: 'ambient_tv_weather_prefs_v1',
};

function getInitialWeatherDrawerFocus(weather: {
  activeAlerts: unknown[];
  hourly24Hours: unknown[];
  daily7Days: unknown[];
}): WeatherDrawerFocus {
  if (weather.activeAlerts.length > 0) return { section: 'alert', index: 0 };
  if (weather.hourly24Hours.length > 0) return { section: 'hourly', index: 0 };
  if (weather.daily7Days.length > 0) return { section: 'daily', index: 0 };
  return { section: 'controls', index: 0 };
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function shuffleIds(ids: string[], avoidFirstId?: string): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length > 1 && avoidFirstId && arr[0] === avoidFirstId) {
    const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
    [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
  }
  return arr;
}

export default function App() {
  // Core launcher screen & focus state
  const [screen, setScreen] = useState<LauncherScreen>('default');
  const [modal, setModal] = useState<ModalOverlay>(null);
  const [homeFocusIndex, setHomeFocusIndex] = useState<number>(0); // Defaults to App 1
  const [drawerFocusIndex, setDrawerFocusIndex] = useState<number>(0);
  const [qsFocusIndex, setQsFocusIndex] = useState<number | null>(0);
  const quickSettingsRef = useRef<QuickSettingsHandle | null>(null);
  const fullSettingsRef = useRef<FullSettingsHandle | null>(null);
  const albumPickerRef = useRef<AlbumPickerHandle | null>(null);
  const appActionRef = useRef<AppActionHandle | null>(null);
  const systemAppInfoRef = useRef<SystemAppInfoHandle | null>(null);
  const wifiQrRef = useRef<WifiShareQrHandle | null>(null);
  const appSortDrawerRef = useRef<AppSortDrawerHandle | null>(null);
  const snakeArcadeRef = useRef<ArcadeOverlayHandle | null>(null);
  const [touchRemoteSuppressed, setTouchRemoteSuppressed] = useState<boolean>(false);
  const [weatherFocus, setWeatherFocus] = useState<WeatherDrawerFocus>({
    section: 'hourly',
    index: 0,
  });
  const [weatherActivateSignal, setWeatherActivateSignal] = useState<number>(0);
  const [ambientRevealSignal, setAmbientRevealSignal] = useState<number>(0);
  const [isEditingPositions, setIsEditingPositions] = useState<boolean>(false);
  const [movingAppId, setMovingAppId] = useState<string | null>(null);
  const [editCursor, setEditCursor] = useState<DrawerMoveTarget | null>(null);
  const [moveBlockedReason, setMoveBlockedReason] = useState<DrawerMoveBlockedReason>(null);
  const [sortDrawerOpen, setSortDrawerOpen] = useState<boolean>(false);
  const [snakeArcadeOpen, setSnakeArcadeOpen] = useState<boolean>(false);
  const [arcadeEnabled, setArcadeEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ARCADE_ENABLED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const handleToggleArcadeEnabled = useCallback(() => {
    setArcadeEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ARCADE_ENABLED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      if (!next) {
        setSnakeArcadeOpen(false);
      }
      return next;
    });
  }, []);
  const [cleanupConfig, setCleanupConfig] = useState<SmartCleanupConfig>(() =>
    readSmartCleanupConfig()
  );
  const [lastCleanupResult, setLastCleanupResult] = useState<SmartCleanupResult | null>(() =>
    readLastSmartCleanupResult()
  );
  const [cleanupRunning, setCleanupRunning] = useState<boolean>(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const cleanupConfigRef = useRef(cleanupConfig);
  cleanupConfigRef.current = cleanupConfig;
  const cleanupArcadeOpenRef = useRef(snakeArcadeOpen);
  cleanupArcadeOpenRef.current = snakeArcadeOpen;
  const cleanupActiveWallpaperRef = useRef<WallpaperItem | null>(null);
  const [justSavedDefault, setJustSavedDefault] = useState<boolean>(false);
  const [colorSignatures, setColorSignatures] = useState<Record<string, AppColorSignature>>({});
  const [homeRowWidth, setHomeRowWidth] = useState<number>(() =>
    typeof window !== 'undefined'
      ? Math.max(
          280,
          Math.min(1124, window.innerWidth - (window.innerWidth >= 640 ? 140 : 68))
        )
      : 1120
  );
  const [btPermissionRequired, setBtPermissionRequired] = useState<boolean>(false);
  const [btLoading, setBtLoading] = useState<boolean>(false);
  const btRefreshInFlightRef = useRef(false);
  const [nativeWifiStatus, setNativeWifiStatus] = useState<WifiStatusSnapshot | null>(null);
  const [wifiLoading, setWifiLoading] = useState<boolean>(false);
  const wifiRefreshInFlightRef = useRef(false);
  const [inputsLoading, setInputsLoading] = useState<boolean>(false);
  const inputsRefreshInFlightRef = useRef(false);

  const isNativeAndroid = isNativeAndroidPlatform();
  const [webviewVisible, setWebviewVisible] = useState<boolean>(
    () => typeof window === 'undefined' || !window.AmbientHomeGuard
  );
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const [tvInputs, setTvInputs] = useState<TvInputDevice[]>(() =>
    isNativeAndroid ? [] : DEFAULT_TV_INPUTS
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    let forcedBackground = false;
    const applyVisibleState = (visible: boolean) => {
      document.documentElement.classList.toggle('tv-backgrounded', !visible);
      setIsPageVisible(visible);
    };
    const syncVisibility = () => {
      const visible = !forcedBackground && document.visibilityState === 'visible';
      applyVisibleState(visible);
    };
    const onBackground = () => {
      forcedBackground = true;
      applyVisibleState(false);
    };
    const onForeground = () => {
      forcedBackground = false;
      syncVisibility();
    };
    const onEnterAmbientVisible = () => {
      forcedBackground = false;
      applyVisibleState(true);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pagehide', onBackground);
    window.addEventListener('pageshow', onForeground);
    window.addEventListener('tv-app-background', onBackground);
    window.addEventListener('tv-app-foreground', onForeground);
    window.addEventListener('tv-enter-ambient', onEnterAmbientVisible);
    return () => {
      document.documentElement.classList.remove('tv-backgrounded');
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pagehide', onBackground);
      window.removeEventListener('pageshow', onForeground);
      window.removeEventListener('tv-app-background', onBackground);
      window.removeEventListener('tv-app-foreground', onForeground);
      window.removeEventListener('tv-enter-ambient', onEnterAmbientVisible);
    };
  }, []);

  useEffect(() => {
    window.__notifyAmbientTvReady__?.();
    if (!window.AmbientHomeGuard) {
      setWebviewVisible(true);
      return;
    }
    const handleVisible = () => {
      document.documentElement.classList.remove('tv-launching');
      setWebviewVisible(true);
    };
    window.addEventListener('tv-webview-visible', handleVisible);
    const safetyTimer = window.setTimeout(handleVisible, 1200);
    return () => {
      window.removeEventListener('tv-webview-visible', handleVisible);
      window.clearTimeout(safetyTimer);
    };
  }, []);

  // Apps & Settings persisted locally (web preview uses DEFAULT_APPS; Android TV loads real apps)
  const [apps, setApps] = useState<AppItem[]>(() =>
    isNativeAndroid
      ? []
      : readJsonStorage<AppItem[]>(STORAGE_KEYS.apps, DEFAULT_APPS)
  );
  const [nativeAppsError, setNativeAppsError] = useState<string | null>(null);
  const [nativeAppsLoading, setNativeAppsLoading] = useState<boolean>(false);
  const nativeRefreshInFlightRef = useRef(false);
  const [settings, setSettings] = useState<LauncherSettings>(() => {
    const stored = readJsonStorage<Partial<LauncherSettings>>(STORAGE_KEYS.settings, {});
    const rawCustomAlbumPools =
      stored.customAlbumPools &&
      typeof stored.customAlbumPools === 'object' &&
      !Array.isArray(stored.customAlbumPools)
        ? stored.customAlbumPools
        : {};
    const customAlbumPools: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(rawCustomAlbumPools)) {
      const cleanKey = getAlbumPoolKey(k);
      if (cleanKey && typeof v === 'boolean') {
        customAlbumPools[cleanKey] = v;
      }
    }
    const rawSavedWifi =
      stored.savedWifiPasswords &&
      typeof stored.savedWifiPasswords === 'object' &&
      !Array.isArray(stored.savedWifiPasswords)
        ? stored.savedWifiPasswords
        : {};
    const savedWifiPasswords: Record<string, string> = {};
    for (const [ssidKey, passVal] of Object.entries(rawSavedWifi)) {
      if (ssidKey.trim() && typeof passVal === 'string') {
        savedWifiPasswords[ssidKey.trim()] = passVal;
      }
    }
    const animationQuality: AnimationQuality =
      stored.animationQuality === 'basic' ||
      stored.animationQuality === 'smooth' ||
      stored.animationQuality === 'polished' ||
      stored.animationQuality === 'fluid' ||
      stored.animationQuality === 'spotlight'
        ? stored.animationQuality
        : DEFAULT_SETTINGS.animationQuality;

    const slideshowIntervalSec =
      typeof stored.slideshowIntervalSec === 'number' &&
      Number.isFinite(stored.slideshowIntervalSec)
        ? stored.slideshowIntervalSec <= 0
          ? 0
          : Math.round(stored.slideshowIntervalSec)
        : DEFAULT_SETTINGS.slideshowIntervalSec;
    const autoStartAmbientMode =
      typeof stored.autoStartAmbientMode === 'boolean'
        ? stored.autoStartAmbientMode
        : DEFAULT_SETTINGS.autoStartAmbientMode;
    const preventStockAmbientMode =
      typeof stored.preventStockAmbientMode === 'boolean'
        ? stored.preventStockAmbientMode
        : DEFAULT_SETTINGS.preventStockAmbientMode;
    const troubleshootingLogEnabled =
      typeof stored.troubleshootingLogEnabled === 'boolean'
        ? stored.troubleshootingLogEnabled
        : DEFAULT_SETTINGS.troubleshootingLogEnabled;
    const ambientInactivitySec =
      typeof stored.ambientInactivitySec === 'number' &&
      Number.isFinite(stored.ambientInactivitySec)
        ? Math.min(86400, Math.max(10, Math.round(stored.ambientInactivitySec)))
        : DEFAULT_SETTINGS.ambientInactivitySec;
    const ambientSlideshowIntervalSec =
      typeof stored.ambientSlideshowIntervalSec === 'number' &&
      Number.isFinite(stored.ambientSlideshowIntervalSec)
        ? Math.max(0, Math.round(stored.ambientSlideshowIntervalSec))
        : DEFAULT_SETTINGS.ambientSlideshowIntervalSec;
    const ambientUiHideSec =
      typeof stored.ambientUiHideSec === 'number' &&
      Number.isFinite(stored.ambientUiHideSec)
        ? Math.min(3600, Math.max(1, Math.round(stored.ambientUiHideSec)))
        : DEFAULT_SETTINGS.ambientUiHideSec;
    const pinnedWallpaperId =
      typeof stored.pinnedWallpaperId === 'string' && stored.pinnedWallpaperId.trim()
        ? stored.pinnedWallpaperId
        : null;
    const homeAppCount = clampHomeAppCount(
      typeof stored.homeAppCount === 'number'
        ? stored.homeAppCount
        : DEFAULT_SETTINGS.homeAppCount,
      MAX_HOME_APP_CAP,
      Number.MAX_SAFE_INTEGER
    );
    const drawerSortMode: AppDrawerSortMode =
      stored.drawerSortMode === 'recent' ||
      stored.drawerSortMode === 'az' ||
      stored.drawerSortMode === 'za' ||
      stored.drawerSortMode === 'color' ||
      stored.drawerSortMode === 'default'
        ? stored.drawerSortMode
        : DEFAULT_SETTINGS.drawerSortMode;
    const rawLastUsed =
      stored.appLastUsedAt &&
      typeof stored.appLastUsedAt === 'object' &&
      !Array.isArray(stored.appLastUsedAt)
        ? stored.appLastUsedAt
        : {};
    const appLastUsedAt: Record<string, number> = {};
    for (const [appKey, ts] of Object.entries(rawLastUsed)) {
      if (appKey && typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
        appLastUsedAt[appKey] = ts;
      }
    }

    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      animationQuality,
      homeAppCount,
      drawerSortMode,
      appLastUsedAt,
      slideshowIntervalSec,
      pinnedWallpaperId,
      autoStartAmbientMode,
      preventStockAmbientMode,
      troubleshootingLogEnabled,
      ambientInactivitySec,
      ambientSlideshowIntervalSec,
      ambientUiHideSec,
      savedWifiPasswords,
      slideshowPools: {
        ...DEFAULT_SLIDESHOW_POOLS,
        ...(stored.slideshowPools ?? {}),
      },
      customAlbumPools,
      excludedSources: Array.isArray(stored.excludedSources)
        ? stored.excludedSources.filter(
            (id): id is WallpaperSourceId =>
              typeof id === 'string' &&
              Object.prototype.hasOwnProperty.call(WALLPAPER_SOURCE_MAP, id)
          )
        : [],
      wallpaperWeatherTags: stored.wallpaperWeatherTags ?? {},
      hiddenWallpaperIds: Array.isArray(stored.hiddenWallpaperIds)
        ? stored.hiddenWallpaperIds.filter((id): id is string => typeof id === 'string')
        : [],
      dismissedRestoreIds: Array.isArray(stored.dismissedRestoreIds)
        ? stored.dismissedRestoreIds.filter((id): id is string => typeof id === 'string')
        : [],
      lockedWallpaperIds: Array.isArray(stored.lockedWallpaperIds)
        ? stored.lockedWallpaperIds.filter((id): id is string => typeof id === 'string')
        : [],
      publicReleaseRepo:
        typeof stored.publicReleaseRepo === 'string' &&
        parseGithubRepoSlug(stored.publicReleaseRepo)
          ? parseGithubRepoSlug(stored.publicReleaseRepo)!
          : DEFAULT_SETTINGS.publicReleaseRepo,
      customCapFeedUrl:
        typeof stored.customCapFeedUrl === 'string' &&
        normalizeSafeHttpsFeedUrl(stored.customCapFeedUrl)
          ? normalizeSafeHttpsFeedUrl(stored.customCapFeedUrl)!
          : '',
    };
  });

  const animationQuality: AnimationQuality = settings.animationQuality ?? 'smooth';
  const useLiteMode =
    animationQuality === 'basic' ||
    (isNativeAndroid &&
      animationQuality !== 'polished' &&
      animationQuality !== 'fluid' &&
      animationQuality !== 'spotlight');

  const runtimeProfile = useMemo(
    () => resolveScaledRuntimeProfile(animationQuality, isNativeAndroid),
    [animationQuality, isNativeAndroid]
  );

  const runtimeProfileRef = useRef(runtimeProfile);
  runtimeProfileRef.current = runtimeProfile;

  useEffect(() => {
    setFullResLruLimit(runtimeProfile.fullResLruLimit);
    setMaxConcurrentEquirectCrops(runtimeProfile.maxConcurrentEquirectCrops);
  }, [runtimeProfile.fullResLruLimit, runtimeProfile.maxConcurrentEquirectCrops]);

  useEffect(() => {
    setDiagnosticsMemoryEnabled(Boolean(settings.troubleshootingLogEnabled));
    void syncDiagnosticsEnabledToPlatform(Boolean(settings.troubleshootingLogEnabled));
  }, [settings.troubleshootingLogEnabled]);

  useEffect(() => {
    const recoveredFromFreeze = consumeBootTransientOverlayReset();
    if (recoveredFromFreeze) {
      setModal(null);
      setIsEditingPositions(false);
      setMovingAppId(null);
      setEditCursor(null);
      setSortDrawerOpen(false);
      setSnakeArcadeOpen(false);
      setScreen('default');
      recordDiagnosticEvent(
        'info',
        'ui',
        'freeze_recovered_home',
        { tier: runtimeProfileRef.current.tier },
        true
      );
    } else {
      recordDiagnosticEvent('info', 'ui', 'app_mounted', {
        tier: runtimeProfileRef.current.tier,
        native: isNativeAndroid,
      });
    }
  }, [isNativeAndroid]);

  useEffect(() => {
    if (screen !== 'apps-drawer') {
      if (sortDrawerOpen) setSortDrawerOpen(false);
      if (snakeArcadeOpen) setSnakeArcadeOpen(false);
    } else if (!arcadeEnabled && snakeArcadeOpen) {
      setSnakeArcadeOpen(false);
    }
  }, [screen, sortDrawerOpen, snakeArcadeOpen, arcadeEnabled]);

  useEffect(() => {
    if (apps.length === 0) return;
    if (settings.drawerSortMode !== 'color' && !sortDrawerOpen) return;
    let cancelled = false;
    void warmAppColorSignatures(apps).then((sigs) => {
      if (!cancelled) {
        setColorSignatures(sigs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [apps, settings.drawerSortMode, sortDrawerOpen]);

  useEffect(() => {
    if (!justSavedDefault) return;
    const timer = window.setTimeout(() => setJustSavedDefault(false), 2000);
    return () => window.clearTimeout(timer);
  }, [justSavedDefault]);

  useEffect(() => {
    const interactive = Boolean(
      modal ||
        isEditingPositions ||
        movingAppId ||
        sortDrawerOpen ||
        snakeArcadeOpen ||
        screen === 'weather' ||
        screen === 'apps-drawer' ||
        screen === 'quick-settings'
    );
    const gameModalActive = Boolean(
      screen === 'apps-drawer' && snakeArcadeOpen && !modal
    );
    try {
      window.AmbientHomeGuard?.setUiActivityActive?.(isPageVisible && interactive);
      window.AmbientHomeGuard?.setGameModalActive?.(isPageVisible && gameModalActive);
    } catch {
      // Ignore native bridge call errors
    }
  }, [
    isPageVisible,
    modal,
    isEditingPositions,
    movingAppId,
    sortDrawerOpen,
    snakeArcadeOpen,
    screen,
  ]);

  const prevScreenLogRef = useRef<LauncherScreen>(screen);
  useEffect(() => {
    if (prevScreenLogRef.current === screen) return;
    prevScreenLogRef.current = screen;
    recordDiagnosticEvent('info', 'ui', 'screen_view', { screen });
  }, [screen]);

  const prevModalSigRef = useRef<string>('none');
  useEffect(() => {
    const sig = !modal
      ? 'none'
      : modal.type === 'full-settings'
      ? `full-settings:${modal.tab}`
      : modal.type;
    if (prevModalSigRef.current === sig) return;
    prevModalSigRef.current = sig;
    if (!modal) {
      recordDiagnosticEvent('info', 'ui', 'modal_close');
    } else {
      recordDiagnosticEvent('info', 'ui', 'modal_open', {
        modal: modal.type,
        ...(modal.type === 'full-settings' ? { tab: modal.tab } : {}),
      });
    }
  }, [modal]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('tv-anim-basic', animationQuality === 'basic');
    root.classList.toggle('tv-perf', useLiteMode || runtimeProfile.tier === 'constrained');
    return () => {
      root.classList.remove('tv-anim-basic');
      root.classList.remove('tv-perf');
    };
  }, [animationQuality, useLiteMode, runtimeProfile.tier]);

  useEffect(() => {
    document.documentElement.dataset.auraIntensity = settings.ferrofluidIntensity;
  }, [settings.ferrofluidIntensity]);

  // Wallpapers & Albums
  const [curatedWallpapers, setCuratedWallpapers] = useState<WallpaperItem[]>(() =>
    loadMergedCuratedCatalog()
  );
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [purgedRemoteItems, setPurgedRemoteItems] = useState<WallpaperItem[]>(() =>
    getPurgedRemoteCatalogItems()
  );
  const [localWallpapers, setLocalWallpapers] = useState<WallpaperItem[]>([]);
  const [customUrlWallpapers, setCustomUrlWallpapers] = useState<WallpaperItem[]>(() =>
    readJsonStorage<WallpaperItem[]>(STORAGE_KEYS.customUrls, []).filter((item) => {
      if (!item?.id || !item?.imageUrl) return false;
      if (isPolyHavenSphereRenderUrl(item.imageUrl)) return false;
      const safeImg = sanitizeWallpaperImageUrl(item.imageUrl);
      if (!safeImg) return false;
      item.imageUrl = safeImg;
      item.sourceUrl = isSafeHttpUrl(item.sourceUrl)
        ? item.sourceUrl
        : isSafeHttpUrl(safeImg)
        ? safeImg
        : '';
      const cleanAlbum = normalizeAlbumName(item.album);
      if (cleanAlbum) {
        item.album = cleanAlbum;
      } else {
        delete item.album;
      }
      return true;
    })
  );
  const [activeWallpaperSnapshot] = useState<WallpaperItem | null>(() => {
    const snap = readJsonStorage<WallpaperItem | null>(
      STORAGE_KEYS.activeWallpaperSnapshot,
      null
    );
    if (!snap?.id || !snap?.imageUrl) return null;
    if (isPolyHavenSphereRenderUrl(snap.imageUrl)) return null;
    return snap;
  });
  const [activeWallpaperId, setActiveWallpaperId] = useState<string>(() => {
    const stored = readJsonStorage<string | null>(STORAGE_KEYS.activeWallpaperId, null);
    if (stored) return stored;
    const randIdx = Math.floor(Math.random() * CURATED_WALLPAPERS.length);
    return CURATED_WALLPAPERS[randIdx]?.id ?? CURATED_WALLPAPERS[0].id;
  });
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});

  // Load seed catalog chunk, local album metadata/thumbs, and cropped panorama index after first paint
  useEffect(() => {
    let active = true;
    const cropAbortController = new AbortController();
    let backfillTimer: number | null = null;
    void loadLocalAlbumWallpapers((backfilledItems) => {
      if (!active || backfilledItems.length === 0) return;
      const byId = new Map(backfilledItems.map((item) => [item.id, item]));
      setLocalWallpapers((prev) => prev.map((item) => byId.get(item.id) ?? item));
    }).then((loaded) => {
      if (active) setLocalWallpapers(loaded);
    });
    void Promise.all([ensureSeedCatalogLoaded(), hydratePolyHavenCrops()]).then(
      ([mergedSeedCatalog]) => {
        if (!active) return;
        setCuratedWallpapers(mergedSeedCatalog);
        setPurgedRemoteItems(getPurgedRemoteCatalogItems());
        const missingSlugs: string[] = [];
        const seen = new Set<string>();
        for (const item of [...mergedSeedCatalog, ...customUrlWallpapers]) {
          if (
            isPolyHavenCropRef(item.imageUrl) &&
            !resolveWallpaperDisplayUrl(item.imageUrl)
          ) {
            const slug = parsePolyHavenCropSlug(item.imageUrl);
            if (slug && !seen.has(slug)) {
              seen.add(slug);
              missingSlugs.push(slug);
            }
          }
        }
        const maxStartupCrops =
          runtimeProfileRef.current.tier === 'constrained' ? 1 : 3;
        const startupSlugs = missingSlugs.slice(0, maxStartupCrops);
        if (startupSlugs.length > 0) {
          backfillTimer = window.setTimeout(() => {
            void (async () => {
              for (const slug of startupSlugs) {
                if (!active || cropAbortController.signal.aborted) break;
                await ensurePolyHavenCropResolved(
                  slug,
                  undefined,
                  cropAbortController.signal
                );
              }
            })();
          }, runtimeProfileRef.current.tier === 'constrained' ? 1800 : 500);
        }
      }
    );
    return () => {
      active = false;
      if (backfillTimer !== null) {
        window.clearTimeout(backfillTimer);
      }
      cropAbortController.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hiddenWallpaperSet = useMemo(
    () => new Set(settings.hiddenWallpaperIds),
    [settings.hiddenWallpaperIds]
  );

  const visibleCuratedWallpapers = useMemo(
    () => curatedWallpapers.filter((w) => !hiddenWallpaperSet.has(w.id)),
    [curatedWallpapers, hiddenWallpaperSet]
  );

  const allWallpapers = useMemo(
    () => [...visibleCuratedWallpapers, ...localWallpapers, ...customUrlWallpapers],
    [visibleCuratedWallpapers, localWallpapers, customUrlWallpapers]
  );

  const restorableWallpapers = useMemo(() => {
    const dismissedSet = new Set(settings.dismissedRestoreIds ?? []);
    const hiddenBuiltin = curatedWallpapers.filter(
      (w) => hiddenWallpaperSet.has(w.id) && !dismissedSet.has(w.id)
    );
    const seen = new Set(hiddenBuiltin.map((w) => w.id));
    const merged = [...hiddenBuiltin];
    for (const item of purgedRemoteItems) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [
    curatedWallpapers,
    hiddenWallpaperSet,
    settings.dismissedRestoreIds,
    purgedRemoteItems,
  ]);

  const handleRefreshCatalog = useCallback(
    async (category?: CuratedCategory, source?: ArchivePullSourceId) => {
      setRefreshingCatalog(true);
      try {
        const sharpnessLevel = readSharpnessScanState().level;
        const result = await refreshOpenArchiveCatalogWithStats(
          category,
          runtimeProfile.catalogRefreshDelayMs,
          { targetSource: source, sharpnessLevel }
        );
        setCuratedWallpapers(result.items);
        setPurgedRemoteItems(getPurgedRemoteCatalogItems());
        return {
          addedCount: result.addedCount,
          skippedBlurryCount: result.skippedBlurryCount,
          skippedDuplicateCount: result.skippedDuplicateCount,
          uncheckedCount: result.uncheckedCount,
        };
      } catch (err) {
        recordDiagnosticEvent('warn', 'wallpaper', 'catalog_error', {
          category: category ?? 'all',
          source: source ?? 'all',
          message: err instanceof Error ? err.message : 'refresh_failed',
        });
        throw err;
      } finally {
        setRefreshingCatalog(false);
      }
    },
    [runtimeProfile.catalogRefreshDelayMs]
  );

  const handleToggleImageWeatherTag = useCallback(
    (wallpaperId: string, clickedTag: WeatherTag) => {
      const item = allWallpapers.find((w) => w.id === wallpaperId);
      if (!item) return;
      setSettings((s) => {
        const current = getEffectiveWeatherTags(item, s.wallpaperWeatherTags);
        const next = toggleItemWeatherTag(current, clickedTag);
        return {
          ...s,
          wallpaperWeatherTags: {
            ...s.wallpaperWeatherTags,
            [wallpaperId]: next,
          },
        };
      });
    },
    [allWallpapers]
  );

  const curatedWallpapersRef = useRef(curatedWallpapers);
  curatedWallpapersRef.current = curatedWallpapers;
  const visibleCuratedRef = useRef(visibleCuratedWallpapers);
  visibleCuratedRef.current = visibleCuratedWallpapers;
  const localWallpapersRef = useRef(localWallpapers);
  localWallpapersRef.current = localWallpapers;
  const customUrlWallpapersRef = useRef(customUrlWallpapers);
  customUrlWallpapersRef.current = customUrlWallpapers;

  const handleApplyPhoneManageBatch = useCallback(
    async (payload: QrManageApplyPayload) => {
      const deleteSet = new Set(payload.deleteIds ?? []);
      const keepSet = new Set(
        (payload.keepIds ?? []).filter((id) => !deleteSet.has(id))
      );
      const unkeepSet = new Set(payload.unkeepIds ?? []);
      const editMap = new Map(
        (payload.edits ?? [])
          .filter((e) => e && e.id && !deleteSet.has(e.id))
          .map((e) => [e.id, e] as const)
      );

      const curVisibleCurated = visibleCuratedRef.current;
      const curAllCurated = curatedWallpapersRef.current;
      const curLocal = localWallpapersRef.current;
      const curCustom = customUrlWallpapersRef.current;

      const localDeleteIds = curLocal
        .filter((w) => deleteSet.has(w.id))
        .map((w) => w.id);
      const customDeleteIds = new Set(
        curCustom.filter((w) => deleteSet.has(w.id)).map((w) => w.id)
      );
      const curatedToDelete = curAllCurated.filter((w) => deleteSet.has(w.id));
      const builtinDeleteIds = curatedToDelete
        .filter((w) => isBuiltinCuratedWallpaperId(w.id))
        .map((w) => w.id);
      const remoteDeleteItems = curatedToDelete.filter(
        (w) => !isBuiltinCuratedWallpaperId(w.id)
      );

      if (localDeleteIds.length > 0) {
        await Promise.all(localDeleteIds.map((id) => removeLocalAlbumPhoto(id)));
      }

      const cropUrlsToCheck = curCustom
        .filter((w) => customDeleteIds.has(w.id) && w.imageUrl.startsWith('ph-crop://'))
        .map((w) => w.imageUrl);

      const nextCustomWallpapers = curCustom
        .filter((w) => !customDeleteIds.has(w.id))
        .map((w) => {
          const ed = editMap.get(w.id);
          if (!ed) return w;
          const nextTitle = ed.hasTitle
            ? sanitizeWallpaperText(ed.title, 80) || 'Custom Backdrop'
            : w.title;
          const nextCreator = ed.hasCreator
            ? sanitizeWallpaperText(ed.creator, 64) || 'Web Image'
            : w.creator;
          const nextAlbum = ed.hasAlbum ? normalizeAlbumName(ed.album) : w.album;
          const updated: WallpaperItem = {
            ...w,
            title: nextTitle,
            creator: nextCreator,
          };
          if (nextAlbum) {
            updated.album = nextAlbum;
          } else {
            delete updated.album;
          }
          return updated;
        });

      const nextLocalWallpapers = curLocal
        .filter((w) => !deleteSet.has(w.id))
        .map((w) => {
          const ed = editMap.get(w.id);
          if (!ed) return w;
          const nextTitle = ed.hasTitle
            ? sanitizeWallpaperText(ed.title, 80) || 'Local Album Photo'
            : w.title;
          const nextCreator = ed.hasCreator
            ? sanitizeWallpaperText(ed.creator, 64) || 'Device Album'
            : w.creator;
          const nextAlbum = ed.hasAlbum ? normalizeAlbumName(ed.album) : w.album;
          const extraMeta: LocalPhotoExtraMeta = {};
          let hasExtra = false;
          if (ed.hasDescription) {
            extraMeta.description = ed.description ?? '';
            hasExtra = true;
          }
          if (ed.hasLocationLabel) {
            extraMeta.locationLabel = ed.locationLabel ?? '';
            hasExtra = true;
          }
          if (ed.hasCoords) {
            extraMeta.latitude =
              typeof ed.latitude === 'number' && Number.isFinite(ed.latitude)
                ? ed.latitude
                : null;
            extraMeta.longitude =
              typeof ed.longitude === 'number' && Number.isFinite(ed.longitude)
                ? ed.longitude
                : null;
            hasExtra = true;
          }
          if (ed.hasTitle || ed.hasCreator || ed.hasAlbum || hasExtra) {
            void updateLocalAlbumMetadata(
              w.id,
              nextTitle,
              nextCreator,
              nextAlbum,
              hasExtra ? extraMeta : undefined
            );
          }
          const updated: WallpaperItem = {
            ...w,
            title: nextTitle,
            creator: nextCreator,
          };
          if (nextAlbum) {
            updated.album = nextAlbum;
          } else {
            delete updated.album;
          }
          if (ed.hasDescription) {
            const cleanDesc = sanitizeWallpaperText(ed.description, 320);
            if (cleanDesc) updated.description = cleanDesc;
            else delete updated.description;
          }
          if (ed.hasLocationLabel) {
            const cleanLoc = sanitizeWallpaperText(ed.locationLabel, 100);
            if (cleanLoc) updated.locationLabel = cleanLoc;
            else delete updated.locationLabel;
          }
          if (ed.hasCoords) {
            if (
              typeof extraMeta.latitude === 'number' &&
              typeof extraMeta.longitude === 'number'
            ) {
              updated.latitude = extraMeta.latitude;
              updated.longitude = extraMeta.longitude;
            } else {
              delete updated.latitude;
              delete updated.longitude;
            }
          }
          return updated;
        });

      let nextCuratedWallpapers = curAllCurated;
      if (remoteDeleteItems.length > 0) {
        nextCuratedWallpapers = purgeRemoteCatalogItems(remoteDeleteItems);
        setCuratedWallpapers(nextCuratedWallpapers);
        setPurgedRemoteItems(getPurgedRemoteCatalogItems());
      }

      if (cropUrlsToCheck.length > 0) {
        for (const refUrl of new Set(cropUrlsToCheck)) {
          const stillReferenced =
            nextCuratedWallpapers.some((w) => w.imageUrl === refUrl) ||
            nextCustomWallpapers.some((w) => w.imageUrl === refUrl);
          if (!stillReferenced) {
            void deletePolyHavenCrop(refUrl);
          }
        }
      }

      if (localDeleteIds.length > 0 || editMap.size > 0) {
        setLocalWallpapers(nextLocalWallpapers);
      }
      if (customDeleteIds.size > 0 || editMap.size > 0) {
        setCustomUrlWallpapers(nextCustomWallpapers);
      }

      const newlyAssignedAlbumKeys: string[] = [];
      for (const ed of editMap.values()) {
        if (ed.hasAlbum && ed.album) {
          const ak = getAlbumPoolKey(ed.album);
          if (ak) newlyAssignedAlbumKeys.push(ak);
        }
      }

      setSettings((s) => {
        const nextLocked = s.lockedWallpaperIds.filter(
          (id) => !deleteSet.has(id) && !unkeepSet.has(id)
        );
        const lockedSeen = new Set(nextLocked);
        for (const kid of keepSet) {
          if (!lockedSeen.has(kid)) {
            nextLocked.push(kid);
            lockedSeen.add(kid);
          }
        }

        const builtinSet = new Set(builtinDeleteIds);
        const nextHidden =
          builtinDeleteIds.length > 0
            ? Array.from(new Set([...s.hiddenWallpaperIds, ...builtinDeleteIds]))
            : s.hiddenWallpaperIds;
        const nextDismissed =
          builtinDeleteIds.length > 0
            ? (s.dismissedRestoreIds ?? []).filter((id) => !builtinSet.has(id))
            : s.dismissedRestoreIds;

        const nextWeatherMap = { ...s.wallpaperWeatherTags };
        for (const id of localDeleteIds) {
          delete nextWeatherMap[id];
        }
        for (const id of customDeleteIds) {
          delete nextWeatherMap[id];
        }
        for (const [id, ed] of editMap.entries()) {
          if (ed.hasWeatherTags && Array.isArray(ed.weatherTags)) {
            const cleanTags = ed.weatherTags.filter((t) => t !== 'none');
            nextWeatherMap[id] = cleanTags.length > 0 ? cleanTags : ['none'];
          }
        }

        const nextCustomAlbumPools = { ...s.customAlbumPools };
        for (const ak of newlyAssignedAlbumKeys) {
          if (nextCustomAlbumPools[ak] === undefined) {
            nextCustomAlbumPools[ak] = true;
          }
        }

        return {
          ...s,
          lockedWallpaperIds: nextLocked,
          hiddenWallpaperIds: nextHidden,
          dismissedRestoreIds: nextDismissed,
          wallpaperWeatherTags: nextWeatherMap,
          customAlbumPools: nextCustomAlbumPools,
        };
      });

      if (deleteSet.has(activeWallpaperId) || (settings.pinnedWallpaperId && deleteSet.has(settings.pinnedWallpaperId))) {
        const remainingCurated = curVisibleCurated.filter(
          (w) => !deleteSet.has(w.id)
        );
        const remaining = [
          ...remainingCurated,
          ...nextLocalWallpapers,
          ...nextCustomWallpapers,
        ];
        if (remaining[0]) {
          if (deleteSet.has(activeWallpaperId)) {
            setActiveWallpaperId(remaining[0].id);
          }
          if (settings.pinnedWallpaperId && deleteSet.has(settings.pinnedWallpaperId)) {
            setSettings((s) => ({ ...s, pinnedWallpaperId: remaining[0].id }));
          }
        }
      }

      if (deleteSet.size > 0) {
        void clearDeviceImageCaches();
      }
    },
    [activeWallpaperId, settings.pinnedWallpaperId]
  );

  const appsSignatureRef = useRef<string | null>(null);
  const refreshNativeApps = useCallback(
    async (forceFull = false) => {
      if (!isNativeAndroid || nativeRefreshInFlightRef.current) return;
      nativeRefreshInFlightRef.current = true;
      setNativeAppsLoading(true);
      setNativeAppsError(null);
      const savedOrder = readJsonStorage<string[]>(STORAGE_KEYS.packageOrder, []);
      try {
        const result = await fetchNativeInstalledApps(
          savedOrder,
          forceFull ? undefined : appsSignatureRef.current ?? undefined
        );
        if (result) {
          if (result.signature) {
            appsSignatureRef.current = result.signature;
          }
          if (!result.unchanged) {
            setApps(result.apps);
            setHomeFocusIndex((i) =>
              result.apps.length === 0
                ? 0
                : Math.min(i, Math.min(4, result.apps.length - 1))
            );
            setDrawerFocusIndex((i) =>
              result.apps.length === 0
                ? 0
                : Math.min(i, result.apps.length - 1)
            );
          }
        }
      } catch (err) {
        setNativeAppsError(
          err instanceof Error
            ? err.message
            : 'Unable to query installed Android TV packages.'
        );
      } finally {
        nativeRefreshInFlightRef.current = false;
        setNativeAppsLoading(false);
      }
    },
    [isNativeAndroid]
  );

  // Query real Android TV installed apps on mount & only when returning from another app
  const wasHiddenForAppsRef = useRef<boolean>(false);
  const lastAppsRefreshAtRef = useRef<number>(0);
  useEffect(() => {
    if (!isNativeAndroid) return;
    lastAppsRefreshAtRef.current = Date.now();
    void refreshNativeApps();

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        wasHiddenForAppsRef.current = true;
        return;
      }
      if (!wasHiddenForAppsRef.current) return;
      wasHiddenForAppsRef.current = false;
      const nowMs = Date.now();
      if (nowMs - lastAppsRefreshAtRef.current < 2000) return;
      lastAppsRefreshAtRef.current = nowMs;
      void refreshNativeApps();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isNativeAndroid, refreshNativeApps]);

  const refreshNativeBluetooth = useCallback(async () => {
    if (!isNativeAndroid || btRefreshInFlightRef.current) return;
    btRefreshInFlightRef.current = true;
    setBtLoading(true);
    try {
      const snapshot = await getNativeBluetoothState();
      if (snapshot) {
        setBtPermissionRequired(snapshot.permissionRequired);
        setSettings((s) => ({
          ...s,
          bluetoothEnabled: snapshot.enabled,
          bluetoothDevices: snapshot.permissionRequired
            ? s.bluetoothDevices
            : snapshot.devices,
        }));
      }
    } finally {
      btRefreshInFlightRef.current = false;
      setBtLoading(false);
    }
  }, [isNativeAndroid]);

  const refreshNativeTvInputs = useCallback(async () => {
    if (!isNativeAndroid || inputsRefreshInFlightRef.current) return;
    inputsRefreshInFlightRef.current = true;
    setInputsLoading(true);
    try {
      const snapshot = await getNativeTvInputs();
      if (snapshot) {
        setTvInputs(snapshot.inputs);
        if (snapshot.inputs.length > 0) {
          setSettings((s) => {
            if (snapshot.inputs.some((inp) => inp.name === s.activeInput)) {
              return s;
            }
            const preferred =
              snapshot.inputs.find((inp) => inp.state === 'connected') ?? snapshot.inputs[0];
            return preferred ? { ...s, activeInput: preferred.name } : s;
          });
        }
      }
    } finally {
      inputsRefreshInFlightRef.current = false;
      setInputsLoading(false);
    }
  }, [isNativeAndroid]);

  const refreshNativeWifi = useCallback(async () => {
    if (!isNativeAndroid || wifiRefreshInFlightRef.current) return;
    wifiRefreshInFlightRef.current = true;
    setWifiLoading(true);
    try {
      const snapshot = await getNativeWifiStatus();
      if (snapshot) {
        setNativeWifiStatus(snapshot);
        const activeSsid = snapshot.connected
          ? snapshot.network?.ssid
          : snapshot.strongestAvailable?.ssid;
        setSettings((s) => ({
          ...s,
          wifiEnabled: snapshot.wifiEnabled,
          ...(activeSsid ? { wifiNetwork: activeSsid } : {}),
        }));
      }
    } finally {
      wifiRefreshInFlightRef.current = false;
      setWifiLoading(false);
    }
  }, [isNativeAndroid]);

  useEffect(() => {
    if (!isNativeAndroid || screen !== 'quick-settings') return;
    void refreshNativeBluetooth();
    void refreshNativeTvInputs();
    void refreshNativeWifi();

    let wasHiddenInQs = false;
    const onResume = () => {
      if (document.visibilityState !== 'visible') {
        wasHiddenInQs = true;
        return;
      }
      if (!wasHiddenInQs) return;
      wasHiddenInQs = false;
      void refreshNativeBluetooth();
      void refreshNativeTvInputs();
      void refreshNativeWifi();
    };
    document.addEventListener('visibilitychange', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [
    isNativeAndroid,
    screen,
    refreshNativeBluetooth,
    refreshNativeTvInputs,
    refreshNativeWifi,
  ]);

  // Persist apps (web preview) & package order (Android TV), settings, wallpaper preferences
  const latestAppsRef = useRef(apps);
  latestAppsRef.current = apps;
  useEffect(() => {
    const writeNow = () => {
      try {
        if (isNativeAndroid) {
          if (latestAppsRef.current.length > 0) {
            localStorage.setItem(
              STORAGE_KEYS.packageOrder,
              JSON.stringify(latestAppsRef.current.map((a) => a.packageName))
            );
          }
          return;
        }
        localStorage.setItem(STORAGE_KEYS.apps, JSON.stringify(latestAppsRef.current));
      } catch {
        // Ignore storage quota errors
      }
    };
    const timer = window.setTimeout(writeNow, 180);
    window.addEventListener('pagehide', writeNow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', writeNow);
    };
  }, [apps, isNativeAndroid]);

  const latestSettingsRef = useRef(settings);
  latestSettingsRef.current = settings;
  useEffect(() => {
    const writeNow = () => {
      try {
        localStorage.setItem(
          STORAGE_KEYS.settings,
          JSON.stringify(latestSettingsRef.current)
        );
      } catch {
        // Ignore storage quota errors
      }
    };
    const timer = window.setTimeout(writeNow, 220);
    window.addEventListener('pagehide', writeNow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', writeNow);
    };
  }, [settings]);

  const latestCustomUrlsRef = useRef(customUrlWallpapers);
  latestCustomUrlsRef.current = customUrlWallpapers;
  useEffect(() => {
    const writeNow = () => {
      try {
        localStorage.setItem(
          STORAGE_KEYS.customUrls,
          JSON.stringify(latestCustomUrlsRef.current)
        );
      } catch {
        // Ignore storage quota errors
      }
    };
    const timer = window.setTimeout(writeNow, 240);
    window.addEventListener('pagehide', writeNow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', writeNow);
    };
  }, [customUrlWallpapers]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.activeWallpaperId,
      JSON.stringify(activeWallpaperId)
    );
  }, [activeWallpaperId]);

  // Weather state & live 4-hour forecast
  const [weather, setWeather] = useState<WeatherState>(() => {
    const savedWeatherPrefs = readJsonStorage<{
      enabled: boolean;
      locationMode: 'gps' | 'manual';
      manualCity: ManualCityOption;
    }>(STORAGE_KEYS.weatherPrefs, {
      enabled: true,
      locationMode: 'gps',
      manualCity: DEFAULT_MANUAL_CITY,
    });
    return {
      enabled: savedWeatherPrefs.enabled,
      locationMode: savedWeatherPrefs.locationMode,
      manualCity: savedWeatherPrefs.manualCity,
      activeLocationLabel: savedWeatherPrefs.manualCity.name,
      usingGpsFallback: false,
      loading: false,
      error: null,
      current: null,
      nextFourHours: [],
      hourly24Hours: [],
      daily7Days: [],
      activeAlerts: [],
      hasWarning: false,
      warningHeadline: null,
      extendedWarningHeadline: null,
      badWeatherChanceMax: 0,
      lastUpdated: null,
    };
  });

  const latestWeatherPrefsRef = useRef({
    enabled: weather.enabled,
    locationMode: weather.locationMode,
    manualCity: weather.manualCity,
  });
  latestWeatherPrefsRef.current = {
    enabled: weather.enabled,
    locationMode: weather.locationMode,
    manualCity: weather.manualCity,
  };
  useEffect(() => {
    const writeNow = () => {
      try {
        localStorage.setItem(
          STORAGE_KEYS.weatherPrefs,
          JSON.stringify(latestWeatherPrefsRef.current)
        );
      } catch {
        // Ignore storage quota errors
      }
    };
    const timer = window.setTimeout(writeNow, 200);
    window.addEventListener('pagehide', writeNow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', writeNow);
    };
  }, [weather.enabled, weather.locationMode, weather.manualCity]);

  const refreshWeather = useCallback(
    async (mode: 'gps' | 'manual', manualCity: ManualCityOption) => {
      setWeather((prev) => ({ ...prev, loading: true, error: null }));
      let lat = manualCity.latitude;
      let lon = manualCity.longitude;
      let label = manualCity.name;
      let regionHint = mode === 'manual' ? manualCity.region : undefined;
      let countryHint = mode === 'manual' ? manualCity.country : undefined;
      let fallbackUsed = false;

      if (mode === 'gps') {
        try {
          const loc = await resolveDeviceLocation();
          lat = loc.latitude;
          lon = loc.longitude;
          label = loc.city;
          regionHint = undefined;
          countryHint = undefined;
        } catch {
          fallbackUsed = true;
          regionHint = manualCity.region;
          countryHint = manualCity.country;
        }
      }

      try {
        const forecast = await fetchFourHourForecast(lat, lon, label, {
          regionHint,
          countryHint,
          customCapFeedUrl: settings.customCapFeedUrl,
        });
        setWeather((prev) => ({
          ...prev,
          loading: false,
          error: null,
          activeLocationLabel: label,
          usingGpsFallback: fallbackUsed,
          current: forecast.current,
          nextFourHours: forecast.nextFourHours,
          hourly24Hours: forecast.hourly24Hours,
          daily7Days: forecast.daily7Days,
          activeAlerts: forecast.activeAlerts,
          hasWarning: forecast.hasWarning,
          warningHeadline: forecast.warningHeadline,
          extendedWarningHeadline: forecast.extendedWarningHeadline,
          badWeatherChanceMax: forecast.badWeatherChanceMax,
          lastUpdated: Date.now(),
        }));
      } catch {
        setWeather((prev) => ({
          ...prev,
          loading: false,
          error: 'Could not reach forecast feed',
          activeLocationLabel: label,
          usingGpsFallback: fallbackUsed,
        }));
      }
    },
    [settings.customCapFeedUrl]
  );

  const lastWeatherFetchAtRef = useRef<number>(0);
  const lastWeatherKeyRef = useRef<string>('');
  useEffect(() => {
    if ((!weather.enabled && !settings.syncBackgroundToWeather) || !isPageVisible) {
      return;
    }
    const fetchKey = `${weather.locationMode}|${weather.manualCity.name}|${weather.manualCity.latitude}|${weather.manualCity.longitude}|${settings.customCapFeedUrl}`;
    const nowMs = Date.now();
    if (
      lastWeatherKeyRef.current !== fetchKey ||
      nowMs - lastWeatherFetchAtRef.current >= 1000 * 60 * 15
    ) {
      lastWeatherKeyRef.current = fetchKey;
      lastWeatherFetchAtRef.current = nowMs;
      void refreshWeather(weather.locationMode, weather.manualCity);
    }
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      lastWeatherFetchAtRef.current = Date.now();
      void refreshWeather(weather.locationMode, weather.manualCity);
    }, 1000 * 60 * 15);
    return () => window.clearInterval(interval);
  }, [
    weather.enabled,
    settings.syncBackgroundToWeather,
    settings.customCapFeedUrl,
    weather.locationMode,
    weather.manualCity,
    isPageVisible,
    refreshWeather,
  ]);

  const activeWeatherTag = useMemo<WeatherTag | null>(() => {
    if (!weather.current) return null;
    return mapWeatherToTag(weather.current.weatherCode, weather.current.windGustKmh);
  }, [weather.current]);

  const qrManageSession = useQrManageSession({
    curatedWallpapers: visibleCuratedWallpapers,
    localWallpapers,
    customUrlWallpapers,
    activeWallpaperId,
    lockedWallpaperIds: settings.lockedWallpaperIds,
    weatherTagsMap: settings.wallpaperWeatherTags,
    activeWeatherTag,
    onApplyBatch: handleApplyPhoneManageBatch,
  });

  const { activeSlideshowPool, usedWeatherFallback } = useMemo(() => {
    const pools = settings.slideshowPools;
    const customAlbums = settings.customAlbumPools;
    const excludedSourceSet = new Set<WallpaperSourceId>(
      settings.excludedSources ?? []
    );
    const isSourceAllowed = (item: WallpaperItem) =>
      excludedSourceSet.size === 0 ||
      !excludedSourceSet.has(getWallpaperSourceId(item));

    const curatedMatches = visibleCuratedWallpapers.filter(
      (item) => item.category && pools[item.category] && isSourceAllowed(item)
    );
    const localMatches = localWallpapers.filter((item) => {
      if (!isSourceAllowed(item)) return false;
      const albumKey = getAlbumPoolKey(item.album);
      if (albumKey) {
        return customAlbums[albumKey] !== false;
      }
      return Boolean(pools['local-album']);
    });
    const customMatches = customUrlWallpapers.filter((item) => {
      if (!isSourceAllowed(item)) return false;
      const albumKey = getAlbumPoolKey(item.album);
      if (albumKey) {
        return customAlbums[albumKey] !== false;
      }
      return Boolean(pools['custom-urls']);
    });
    const combined = [...curatedMatches, ...localMatches, ...customMatches];
    const sourceFilteredAll = allWallpapers.filter(isSourceAllowed);
    const fallbackPool =
      sourceFilteredAll.length > 0
        ? sourceFilteredAll
        : allWallpapers.length > 0
        ? allWallpapers
        : CURATED_WALLPAPERS;
    const basePool = combined.length > 0 ? combined : fallbackPool;
    const healthyPool = basePool.filter((w) => !brokenImageIds[w.id]);
    const poolToFilter = healthyPool.length > 0 ? healthyPool : fallbackPool;

    const filtered = filterWallpapersByWeather(
      poolToFilter,
      settings.syncBackgroundToWeather,
      activeWeatherTag,
      settings.wallpaperWeatherTags
    );
    return {
      activeSlideshowPool: filtered.items,
      usedWeatherFallback: filtered.usedFallback,
    };
  }, [
    settings.slideshowPools,
    settings.customAlbumPools,
    settings.excludedSources,
    settings.syncBackgroundToWeather,
    settings.wallpaperWeatherTags,
    visibleCuratedWallpapers,
    localWallpapers,
    customUrlWallpapers,
    allWallpapers,
    brokenImageIds,
    activeWeatherTag,
  ]);

  const activeWallpaper = useMemo(() => {
    return (
      allWallpapers.find((w) => w.id === activeWallpaperId) ??
      (activeWallpaperSnapshot?.id === activeWallpaperId
        ? activeWallpaperSnapshot
        : null) ??
      activeSlideshowPool[0] ??
      CURATED_WALLPAPERS[0]
    );
  }, [
    allWallpapers,
    activeSlideshowPool,
    activeWallpaperId,
    activeWallpaperSnapshot,
  ]);

  useEffect(() => {
    const resolved = allWallpapers.find((w) => w.id === activeWallpaperId);
    if (!resolved) return;
    const writeNow = () => {
      try {
        localStorage.setItem(
          STORAGE_KEYS.activeWallpaperSnapshot,
          JSON.stringify(resolved)
        );
      } catch {
        // Ignore storage quota errors
      }
    };
    const timer = window.setTimeout(writeNow, 220);
    window.addEventListener('pagehide', writeNow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', writeNow);
    };
  }, [allWallpapers, activeWallpaperId]);

  useEffect(() => {
    if (isPageVisible) return;
    const keepUrls = activeWallpaper ? [activeWallpaper.imageUrl] : [];
    const CHUNK_SIZE = 6;
    let canceled = false;
    let idleId: number | null = null;
    let timerId: number | null = null;
    let phase: 'fullres' | 'thumbs' = 'fullres';
    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const scheduleNext = (fallbackDelayMs: number) => {
      if (canceled || document.visibilityState === 'visible') return;
      if (typeof winWithIdle.requestIdleCallback === 'function') {
        idleId = winWithIdle.requestIdleCallback(runTrimSlice, { timeout: 2000 });
      } else {
        timerId = window.setTimeout(runTrimSlice, fallbackDelayMs);
      }
    };

    const runTrimSlice = () => {
      idleId = null;
      timerId = null;
      if (canceled || document.visibilityState === 'visible') return;
      if (phase === 'fullres') {
        const remaining = releaseUnusedFullResUrls(keepUrls, CHUNK_SIZE);
        if (remaining > 0) {
          scheduleNext(350);
          return;
        }
        phase = 'thumbs';
        scheduleNext(350);
        return;
      }
      const remaining = releaseBackgroundThumbCaches(keepUrls, CHUNK_SIZE);
      if (remaining > 0) {
        scheduleNext(350);
      }
    };

    timerId = window.setTimeout(() => scheduleNext(250), 1200);
    return () => {
      canceled = true;
      if (idleId !== null) {
        winWithIdle.cancelIdleCallback?.(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [isPageVisible, activeWallpaper]);

  cleanupActiveWallpaperRef.current = activeWallpaper;

  const runChunkedLauncherCacheTrim = useCallback(() => {
    if (cleanupArcadeOpenRef.current) return;
    const keepUrls = cleanupActiveWallpaperRef.current?.imageUrl
      ? [cleanupActiveWallpaperRef.current.imageUrl]
      : [];
    const CHUNK_SIZE = 4;
    let phase: 'fullres' | 'thumbs' = 'fullres';
    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    };

    const runSlice = () => {
      if (cleanupArcadeOpenRef.current) return;
      if (phase === 'fullres') {
        const remaining = releaseUnusedFullResUrls(keepUrls, CHUNK_SIZE);
        if (remaining > 0) {
          scheduleSlice();
          return;
        }
        phase = 'thumbs';
        scheduleSlice();
        return;
      }
      const remaining = releaseBackgroundThumbCaches(keepUrls, CHUNK_SIZE);
      if (remaining > 0) {
        scheduleSlice();
      }
    };

    const scheduleSlice = () => {
      if (typeof winWithIdle.requestIdleCallback === 'function') {
        winWithIdle.requestIdleCallback(runSlice, { timeout: 1500 });
      } else {
        window.setTimeout(runSlice, 80);
      }
    };

    scheduleSlice();
  }, []);

  const handleUpdateCleanupConfig = useCallback((next: SmartCleanupConfig) => {
    setCleanupConfig(next);
    writeSmartCleanupConfig(next);
    setCleanupNotice(null);
    if (isNativeAndroid) {
      void syncNativeSmartCleanupConfig(next).then((last) => {
        if (last) {
          setLastCleanupResult(last);
          writeLastSmartCleanupResult(last);
        }
      });
    }
  }, [isNativeAndroid]);

  // Pre-populate installed heavy TV app presets once without re-enabling unchecked apps
  useEffect(() => {
    if (!isNativeAndroid || apps.length === 0) return;
    const { config: nextConfig, changed } = reconcileSmartCleanupPresets(
      cleanupConfigRef.current,
      apps,
      isNativeAndroid
    );
    if (changed) {
      setCleanupConfig(nextConfig);
      writeSmartCleanupConfig(nextConfig);
      void syncNativeSmartCleanupConfig(nextConfig);
    }
  }, [apps, isNativeAndroid]);

  // Mirror initial Smart Cleanup config & fetch latest native cleanup status
  useEffect(() => {
    if (!isNativeAndroid) return;
    let active = true;
    void syncNativeSmartCleanupConfig(cleanupConfigRef.current).then((last) => {
      if (active && last) {
        setLastCleanupResult(last);
        writeLastSmartCleanupResult(last);
      }
    });
    void getNativeSmartCleanupStatus().then((last) => {
      if (active && last) {
        setLastCleanupResult(last);
        writeLastSmartCleanupResult(last);
      }
    });
    let unsub: (() => void) | null = null;
    void addAndroidSmartCleanupListener((result) => {
      if (!active) return;
      setLastCleanupResult(result);
      writeLastSmartCleanupResult(result);
      if (
        result.status === 'completed' &&
        result.trimmedCaches &&
        cleanupConfigRef.current.trimLauncherCaches &&
        !cleanupArcadeOpenRef.current
      ) {
        runChunkedLauncherCacheTrim();
      }
    }).then((remove) => {
      if (!active) {
        remove();
      } else {
        unsub = remove;
      }
    });
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [isNativeAndroid, runChunkedLauncherCacheTrim]);

  // Guard native Smart Cleanup against running during an active Arcade game
  useEffect(() => {
    if (!isNativeAndroid) return;
    void setNativeCleanupRuntimeState(snakeArcadeOpen);
  }, [isNativeAndroid, snakeArcadeOpen]);

  const handleRunCleanupNow = useCallback(() => {
    if (cleanupRunning) return;
    if (cleanupArcadeOpenRef.current) {
      setCleanupNotice('Cleanup skipped while an Arcade game is active.');
      return;
    }
    setCleanupRunning(true);
    setCleanupNotice(null);

    const runAsync = async () => {
      try {
        if (isNativeAndroid) {
          await syncNativeSmartCleanupConfig(cleanupConfigRef.current);
          const result = await runNativeSmartCleanupNow();
          if (result) {
            setLastCleanupResult(result);
            writeLastSmartCleanupResult(result);
            if (result.status === 'completed' && cleanupConfigRef.current.trimLauncherCaches) {
              runChunkedLauncherCacheTrim();
            }
            setCleanupNotice(result.message || 'Cleanup finished.');
          } else {
            setCleanupNotice('Could not complete cleanup on this TV.');
          }
          return;
        }

        // Web preview fallback: trim in-memory launcher caches safely
        const trimmed = cleanupConfigRef.current.trimLauncherCaches;
        if (trimmed) {
          runChunkedLauncherCacheTrim();
        }
        const previewResult: SmartCleanupResult = {
          timestamp: Date.now(),
          trigger: 'manual',
          status: 'completed',
          cleanedPackages: [],
          skippedPackages: [],
          trimmedCaches: trimmed,
          message: trimmed
            ? 'Preview mode: trimmed launcher image caches (background app killing runs on Android TV).'
            : 'Preview mode: no caches trimmed (background app killing runs on Android TV).',
        };
        setLastCleanupResult(previewResult);
        writeLastSmartCleanupResult(previewResult);
        setCleanupNotice(previewResult.message || null);
      } finally {
        setCleanupRunning(false);
      }
    };

    void runAsync();
  }, [cleanupRunning, isNativeAndroid, runChunkedLauncherCacheTrim]);

  const pinnedWallpaper = useMemo(() => {
    if (settings.pinnedWallpaperId) {
      const match = allWallpapers.find((w) => w.id === settings.pinnedWallpaperId);
      if (match) return match;
    }
    return activeWallpaper;
  }, [allWallpapers, settings.pinnedWallpaperId, activeWallpaper]);

  const selectMainWallpaper = useCallback((id: string) => {
    setActiveWallpaperId(id);
    setSettings((s) =>
      s.slideshowIntervalSec <= 0 ? { ...s, pinnedWallpaperId: id } : s
    );
  }, []);

  // If weather sync is active and weather shifts or sync turns on, align current background if mismatched
  // Skip automatic swaps on Home when main slideshow timing is Off (0) so pinned wallpaper stays locked.
  useEffect(() => {
    if (
      !settings.syncBackgroundToWeather ||
      (settings.slideshowIntervalSec <= 0 && screen !== 'ambient') ||
      activeSlideshowPool.length === 0
    ) {
      return;
    }
    const stillMatches = activeSlideshowPool.some((w) => w.id === activeWallpaper.id);
    if (!stillMatches) {
      setActiveWallpaperId(activeSlideshowPool[0].id);
    }
  }, [
    settings.syncBackgroundToWeather,
    settings.slideshowIntervalSec,
    screen,
    activeWeatherTag,
    activeSlideshowPool,
    activeWallpaper.id,
  ]);

  // Shuffled non-repeating slideshow queue across active pool
  const shuffledQueueRef = useRef<string[]>([]);
  const wallpaperHistoryRef = useRef<string[]>([]);
  const [nextSlideshowWallpaperId, setNextSlideshowWallpaperId] = useState<string | null>(null);
  const activePoolSignature = useMemo(
    () => activeSlideshowPool.map((w) => w.id).join('\u0000'),
    [activeSlideshowPool]
  );
  const activeWallpaperIdRef = useRef(activeWallpaperId);
  activeWallpaperIdRef.current = activeWallpaperId;
  const activePoolCountRef = useRef(activeSlideshowPool.length);
  activePoolCountRef.current = activeSlideshowPool.length;
  const movingAppIdRef = useRef(movingAppId);
  movingAppIdRef.current = movingAppId;

  useEffect(() => {
    return startForegroundFrameMonitor(() => ({
      screen: screenRef.current,
      modal: modalRef.current?.type ?? 'none',
      albumTab: getDiagnosticAlbumTab(),
      tier: runtimeProfileRef.current.tier,
      poolCount: activePoolCountRef.current,
      localPhotoCount: localWallpapersRef.current.length,
      interactiveActive: Boolean(
        modalRef.current ||
          movingAppIdRef.current ||
          screenRef.current === 'weather' ||
          screenRef.current === 'apps-drawer' ||
          screenRef.current === 'quick-settings'
      ),
    }));
  }, []);

  useEffect(() => {
    const ids = activeSlideshowPool.map((w) => w.id);
    const curId = activeWallpaperIdRef.current;
    const rest = ids.length > 1 ? ids.filter((id) => id !== curId) : ids;
    const nextQueue = shuffleIds(rest, curId);
    shuffledQueueRef.current = nextQueue;
    setNextSlideshowWallpaperId(nextQueue[0] ?? null);
    wallpaperHistoryRef.current = [];
  }, [activePoolSignature, activeSlideshowPool]);

  const handleNextWallpaper = useCallback(() => {
    if (activeSlideshowPool.length <= 1) return;
    const poolIds = activeSlideshowPool.map((w) => w.id);
    const poolSet = new Set(poolIds);
    const curId = activeWallpaper.id;

    let queue = shuffledQueueRef.current.filter(
      (id) => poolSet.has(id) && id !== curId
    );
    if (queue.length === 0) {
      const rest = poolIds.filter((id) => id !== curId);
      queue = shuffleIds(rest.length > 0 ? rest : poolIds, curId);
    }

    const [nextId, ...remaining] = queue;
    shuffledQueueRef.current = remaining;
    setNextSlideshowWallpaperId(remaining[0] ?? null);
    if (nextId) {
      wallpaperHistoryRef.current = [
        ...wallpaperHistoryRef.current.slice(-59),
        curId,
      ];
      setActiveWallpaperId(nextId);
      if (screen !== 'ambient' && settings.slideshowIntervalSec <= 0) {
        setSettings((s) =>
          s.slideshowIntervalSec <= 0 ? { ...s, pinnedWallpaperId: nextId } : s
        );
      }
    }
  }, [activeSlideshowPool, activeWallpaper.id, screen, settings.slideshowIntervalSec]);

  useEffect(() => {
    void setNativeKeepScreenOn(settings.preventStockAmbientMode);
  }, [settings.preventStockAmbientMode]);

  const handlePrevWallpaper = useCallback(() => {
    if (activeSlideshowPool.length <= 1) return;
    const poolIds = activeSlideshowPool.map((w) => w.id);
    const poolSet = new Set(poolIds);
    const curId = activeWallpaper.id;

    const history = [...wallpaperHistoryRef.current];
    let prevId: string | undefined;
    while (history.length > 0) {
      const candidate = history.pop();
      if (candidate && poolSet.has(candidate) && candidate !== curId) {
        prevId = candidate;
        break;
      }
    }
    wallpaperHistoryRef.current = history;

    if (prevId) {
      const nextQueue = [
        curId,
        ...shuffledQueueRef.current.filter((id) => id !== curId && id !== prevId),
      ];
      shuffledQueueRef.current = nextQueue;
      setNextSlideshowWallpaperId(nextQueue[0] ?? null);
      setActiveWallpaperId(prevId);
      return;
    }

    const fallbackQueue = shuffledQueueRef.current.filter(
      (id) => poolSet.has(id) && id !== curId
    );
    const candidate =
      fallbackQueue.pop() ?? poolIds.find((id) => id !== curId);
    if (candidate) {
      const nextQueue = [
        curId,
        ...fallbackQueue.filter((id) => id !== curId),
      ];
      shuffledQueueRef.current = nextQueue;
      setNextSlideshowWallpaperId(nextQueue[0] ?? null);
      setActiveWallpaperId(candidate);
    }
  }, [activeSlideshowPool, activeWallpaper.id]);

  const nextWallpaper = useMemo(() => {
    if (activeSlideshowPool.length <= 1) return null;
    if (nextSlideshowWallpaperId) {
      const queued = activeSlideshowPool.find(
        (w) => w.id === nextSlideshowWallpaperId
      );
      if (queued && queued.id !== activeWallpaper.id) return queued;
    }
    const curIdx = activeSlideshowPool.findIndex((w) => w.id === activeWallpaper.id);
    if (curIdx >= 0) {
      return activeSlideshowPool[(curIdx + 1) % activeSlideshowPool.length] ?? null;
    }
    return activeSlideshowPool.find((w) => w.id !== activeWallpaper.id) ?? null;
  }, [activeSlideshowPool, nextSlideshowWallpaperId, activeWallpaper.id]);

  const pickReplacementWallpaperId = useCallback(
    (removedId: string, preferredNextId?: string | null): string | null => {
      const remainingAll = allWallpapers.filter((w) => w.id !== removedId);
      if (remainingAll.length === 0) return null;
      const remainingSet = new Set(remainingAll.map((w) => w.id));
      if (preferredNextId && remainingSet.has(preferredNextId)) {
        return preferredNextId;
      }
      const poolRemaining = activeSlideshowPool
        .map((w) => w.id)
        .filter((id) => id !== removedId && remainingSet.has(id));
      const poolSet = new Set(poolRemaining);
      const queuedNext = shuffledQueueRef.current.find((id) => poolSet.has(id));
      if (queuedNext) return queuedNext;
      if (poolRemaining[0]) return poolRemaining[0];
      return remainingAll[0].id;
    },
    [allWallpapers, activeSlideshowPool]
  );

  const handleDeleteLocalPhoto = useCallback(
    async (id: string, preferredNextId?: string | null) => {
      await removeLocalAlbumPhoto(id);
      const nextId = pickReplacementWallpaperId(id, preferredNextId);
      setLocalWallpapers((prev) => prev.filter((p) => p.id !== id));
      if (nextId) {
        if (activeWallpaperId === id) {
          setActiveWallpaperId(nextId);
        }
        if (settings.pinnedWallpaperId === id) {
          setSettings((s) => ({ ...s, pinnedWallpaperId: nextId }));
        }
      }
    },
    [pickReplacementWallpaperId, activeWallpaperId, settings.pinnedWallpaperId]
  );

  const handleHideCuratedWallpaper = useCallback(
    (id: string, preferredNextId?: string | null) => {
      const item = curatedWallpapers.find((w) => w.id === id);
      const nextId = pickReplacementWallpaperId(id, preferredNextId);
      if (item && !isBuiltinCuratedWallpaperId(id)) {
        const updatedCatalog = purgeRemoteCatalogItems([item]);
        setCuratedWallpapers(updatedCatalog);
        setPurgedRemoteItems(getPurgedRemoteCatalogItems());
      } else {
        setSettings((s) => ({
          ...s,
          hiddenWallpaperIds: s.hiddenWallpaperIds.includes(id)
            ? s.hiddenWallpaperIds
            : [...s.hiddenWallpaperIds, id],
          dismissedRestoreIds: (s.dismissedRestoreIds ?? []).filter(
            (entryId) => entryId !== id
          ),
        }));
      }
      if (nextId) {
        if (activeWallpaperId === id) {
          setActiveWallpaperId(nextId);
        }
        if (settings.pinnedWallpaperId === id) {
          setSettings((s) => ({ ...s, pinnedWallpaperId: nextId }));
        }
      }
    },
    [
      curatedWallpapers,
      pickReplacementWallpaperId,
      activeWallpaperId,
      settings.pinnedWallpaperId,
    ]
  );

  const handleHideCuratedWallpapersBatch = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const maxRemovable = Math.max(0, allWallpapers.length - 1);
      const uniqueIds = Array.from(new Set(ids)).slice(0, maxRemovable);
      if (uniqueIds.length === 0) return;

      const idSet = new Set(uniqueIds);
      const builtinIds: string[] = [];
      const remoteItems: WallpaperItem[] = [];
      for (const id of uniqueIds) {
        const item = curatedWallpapers.find((w) => w.id === id);
        if (!item) continue;
        if (isBuiltinCuratedWallpaperId(id)) {
          builtinIds.push(id);
        } else {
          remoteItems.push(item);
        }
      }

      if (remoteItems.length > 0) {
        const updatedCatalog = purgeRemoteCatalogItems(remoteItems);
        setCuratedWallpapers(updatedCatalog);
        setPurgedRemoteItems(getPurgedRemoteCatalogItems());
      }

      const fallbackItem = allWallpapers.find((w) => !idSet.has(w.id));
      const nextActiveId = fallbackItem?.id ?? null;

      if (
        builtinIds.length > 0 ||
        (settings.pinnedWallpaperId && idSet.has(settings.pinnedWallpaperId))
      ) {
        const builtinSet = new Set(builtinIds);
        setSettings((s) => ({
          ...s,
          hiddenWallpaperIds:
            builtinIds.length > 0
              ? Array.from(new Set([...s.hiddenWallpaperIds, ...builtinIds]))
              : s.hiddenWallpaperIds,
          dismissedRestoreIds:
            builtinIds.length > 0
              ? (s.dismissedRestoreIds ?? []).filter((entryId) => !builtinSet.has(entryId))
              : s.dismissedRestoreIds,
          pinnedWallpaperId:
            s.pinnedWallpaperId && idSet.has(s.pinnedWallpaperId) && nextActiveId
              ? nextActiveId
              : s.pinnedWallpaperId,
        }));
      }

      if (idSet.has(activeWallpaperId) && nextActiveId) {
        setActiveWallpaperId(nextActiveId);
      }
      shuffledQueueRef.current = shuffledQueueRef.current.filter((id) => !idSet.has(id));
      setNextSlideshowWallpaperId(shuffledQueueRef.current[0] ?? null);
    },
    [allWallpapers, curatedWallpapers, activeWallpaperId, settings.pinnedWallpaperId]
  );

  const handleRemoveCustomUrl = useCallback(
    (id: string, preferredNextId?: string | null) => {
      const target = customUrlWallpapers.find((u) => u.id === id);
      if (target && isPolyHavenCropRef(target.imageUrl)) {
        const refUrl = target.imageUrl;
        const stillReferenced =
          curatedWallpapers.some((w) => w.imageUrl === refUrl) ||
          customUrlWallpapers.some((w) => w.id !== id && w.imageUrl === refUrl);
        if (!stillReferenced) {
          void deletePolyHavenCrop(refUrl);
        }
      }
      const nextId = pickReplacementWallpaperId(id, preferredNextId);
      setCustomUrlWallpapers((prev) => prev.filter((u) => u.id !== id));
      if (nextId) {
        if (activeWallpaperId === id) {
          setActiveWallpaperId(nextId);
        }
        if (settings.pinnedWallpaperId === id) {
          setSettings((s) => ({ ...s, pinnedWallpaperId: nextId }));
        }
      }
    },
    [
      customUrlWallpapers,
      curatedWallpapers,
      pickReplacementWallpaperId,
      activeWallpaperId,
      settings.pinnedWallpaperId,
    ]
  );

  const handleDeleteWallpaperFromQr = useCallback(
    async (item: WallpaperItem) => {
      const nextId = pickReplacementWallpaperId(item.id, nextWallpaper?.id ?? null);
      if (!nextId) return;
      const updatedQueue = shuffledQueueRef.current.filter(
        (id) => id !== item.id && id !== nextId
      );
      shuffledQueueRef.current = updatedQueue;
      setNextSlideshowWallpaperId(updatedQueue[0] ?? null);
      if (item.sourceType === 'local-album') {
        await handleDeleteLocalPhoto(item.id, nextId);
      } else if (item.sourceType === 'custom-urls') {
        handleRemoveCustomUrl(item.id, nextId);
      } else {
        handleHideCuratedWallpaper(item.id, nextId);
      }
      setModal(null);
    },
    [
      pickReplacementWallpaperId,
      nextWallpaper?.id,
      handleDeleteLocalPhoto,
      handleRemoveCustomUrl,
      handleHideCuratedWallpaper,
    ]
  );

  // Slideshow timer (independent rate when Ambient Mode is active)
  const effectiveSlideshowSec =
    screen === 'ambient'
      ? settings.ambientSlideshowIntervalSec
      : settings.slideshowIntervalSec;

  const [ambientUpPaused, setAmbientUpPaused] = useState(false);
  const ambientUpPauseTimerRef = useRef<number | null>(null);
  const clearAmbientUpPause = useCallback(() => {
    if (ambientUpPauseTimerRef.current !== null) {
      window.clearTimeout(ambientUpPauseTimerRef.current);
      ambientUpPauseTimerRef.current = null;
    }
    setAmbientUpPaused(false);
  }, []);
  const pauseAmbientForUpReveal = useCallback(() => {
    if (ambientUpPauseTimerRef.current !== null) {
      window.clearTimeout(ambientUpPauseTimerRef.current);
    }
    setAmbientUpPaused(true);
    const delayMs = Math.max(1, Math.round(settings.ambientUiHideSec)) * 1000;
    ambientUpPauseTimerRef.current = window.setTimeout(() => {
      ambientUpPauseTimerRef.current = null;
      setAmbientUpPaused(false);
    }, delayMs);
  }, [settings.ambientUiHideSec]);

  useEffect(() => {
    return () => {
      if (ambientUpPauseTimerRef.current !== null) {
        window.clearTimeout(ambientUpPauseTimerRef.current);
      }
    };
  }, []);

  const isSlideshowPaused =
    modal?.type === 'qr-detail' ||
    modal?.type === 'qr-manage' ||
    (modal?.type === 'album-picker' && Boolean(modal.returnToAmbient)) ||
    (screen === 'ambient' && ambientUpPaused);

  useEffect(() => {
    if (
      !isPageVisible ||
      isSlideshowPaused ||
      effectiveSlideshowSec <= 0 ||
      activeSlideshowPool.length <= 1
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        handleNextWallpaper();
      }
    }, effectiveSlideshowSec * 1000);
    return () => window.clearInterval(timer);
  }, [
    isPageVisible,
    isSlideshowPaused,
    effectiveSlideshowSec,
    activeSlideshowPool.length,
    handleNextWallpaper,
  ]);

  // Enter / Exit Ambient Mode (restoring pinned background if Main Auto-Advance is Off)
  const preAmbientWallpaperIdRef = useRef<string | null>(null);
  const activeWallpaperRef = useRef(activeWallpaper);
  activeWallpaperRef.current = activeWallpaper;
  const pinnedWallpaperRef = useRef(pinnedWallpaper);
  pinnedWallpaperRef.current = pinnedWallpaper;
  const slideshowIntervalSecRef = useRef(settings.slideshowIntervalSec);
  slideshowIntervalSecRef.current = settings.slideshowIntervalSec;

  const enterAmbientMode = useCallback(() => {
    if (screen === 'ambient') return;
    clearAmbientUpPause();
    const mainId =
      slideshowIntervalSecRef.current <= 0
        ? pinnedWallpaperRef.current.id
        : activeWallpaperRef.current.id;
    preAmbientWallpaperIdRef.current = mainId;
    setAmbientRevealSignal((n) => n + 1);
    setScreen('ambient');
  }, [screen, clearAmbientUpPause]);

  const enterAmbientModeRef = useRef(enterAmbientMode);
  enterAmbientModeRef.current = enterAmbientMode;

  const exitAmbientMode = useCallback(() => {
    clearAmbientUpPause();
    if (slideshowIntervalSecRef.current <= 0) {
      const restoreId =
        settings.pinnedWallpaperId ?? preAmbientWallpaperIdRef.current;
      if (restoreId && allWallpapers.some((w) => w.id === restoreId)) {
        setActiveWallpaperId(restoreId);
      }
    }
    preAmbientWallpaperIdRef.current = null;
    setScreen('default');
  }, [allWallpapers, settings.pinnedWallpaperId, clearAmbientUpPause]);
  const exitAmbientModeRef = useRef(exitAmbientMode);
  exitAmbientModeRef.current = exitAmbientMode;
  const screenRef = useRef(screen);
  screenRef.current = screen;

  // Home inactivity timer for Auto-Start Ambient Mode (main screen only, no active modal)
  const resetInactivityTimerRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (
      !settings.autoStartAmbientMode ||
      screen !== 'default' ||
      modal !== null ||
      !isPageVisible
    ) {
      return;
    }
    let timeoutId: number | null = null;
    const delayMs =
      Math.min(86400, Math.max(10, settings.ambientInactivitySec)) * 1000;
    let deadlineAt = Date.now() + delayMs;
    let triggered = false;

    const clearTimer = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const triggerIfReady = () => {
      if (triggered || document.visibilityState !== 'visible') return;
      const remaining = deadlineAt - Date.now();
      if (remaining <= 0) {
        triggered = true;
        clearTimer();
        enterAmbientModeRef.current();
        return;
      }
      timeoutId = window.setTimeout(triggerIfReady, remaining);
    };

    const schedule = () => {
      clearTimer();
      triggered = false;
      if (document.visibilityState !== 'visible') return;
      deadlineAt = Date.now() + delayMs;
      timeoutId = window.setTimeout(triggerIfReady, delayMs);
    };

    resetInactivityTimerRef.current = schedule;
    schedule();

    const onUserActivity = () => {
      schedule();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        schedule();
      } else {
        clearTimer();
      }
    };

    window.addEventListener('keydown', onUserActivity, true);
    window.addEventListener('pointerdown', onUserActivity, true);
    window.addEventListener('touchstart', onUserActivity, true);
    window.addEventListener('wheel', onUserActivity, true);
    window.addEventListener('focus', onUserActivity);
    window.addEventListener('tv-hardware-dpad', onUserActivity);
    window.addEventListener('tv-hardware-back', onUserActivity);
    window.addEventListener('tv-hardware-home', onUserActivity);
    window.addEventListener('tv-hardware-settings', onUserActivity);
    window.addEventListener('tv-hardware-ok-longpress', onUserActivity);
    window.addEventListener('pagehide', clearTimer);
    window.addEventListener('tv-app-background', clearTimer);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      resetInactivityTimerRef.current = () => {};
      clearTimer();
      window.removeEventListener('keydown', onUserActivity, true);
      window.removeEventListener('pointerdown', onUserActivity, true);
      window.removeEventListener('touchstart', onUserActivity, true);
      window.removeEventListener('wheel', onUserActivity, true);
      window.removeEventListener('focus', onUserActivity);
      window.removeEventListener('tv-hardware-dpad', onUserActivity);
      window.removeEventListener('tv-hardware-back', onUserActivity);
      window.removeEventListener('tv-hardware-home', onUserActivity);
      window.removeEventListener('tv-hardware-settings', onUserActivity);
      window.removeEventListener('tv-hardware-ok-longpress', onUserActivity);
      window.removeEventListener('pagehide', clearTimer);
      window.removeEventListener('tv-app-background', clearTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    isPageVisible,
    settings.autoStartAmbientMode,
    settings.ambientInactivitySec,
    screen,
    modal,
  ]);

  // Launch & system settings feedback toast
  const [launchToast, setLaunchToast] = useState<{ title: string; detail: string } | null>(null);
  const launchTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
    };
  }, []);
  const showStatusToast = useCallback((title: string, detail: string) => {
    setLaunchToast({ title, detail });
    if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
    launchTimerRef.current = window.setTimeout(() => {
      setLaunchToast(null);
    }, 2600);
  }, []);

  const suppressOkLaunchUntilRef = useRef<number>(0);

  const openAppActionModal = useCallback(
    (appId: string, from: 'default' | 'drawer', suppressLaunch = true) => {
      if (suppressLaunch) {
        suppressOkLaunchUntilRef.current = performance.now() + 500;
      }
      setModal({ type: 'app-action', appId, from });
    },
    []
  );

  const handleLaunchApp = useCallback(
    (app: AppItem) => {
      if (performance.now() < suppressOkLaunchUntilRef.current) {
        return;
      }
      resetInactivityTimerRef.current();
      setModal(null);
      setSortDrawerOpen(false);
      const sortKey = getAppSortKey(app);
      const nowTs = Date.now();
      setSettings((s) => ({
        ...s,
        appLastUsedAt: {
          ...s.appLastUsedAt,
          [sortKey]: nowTs,
        },
      }));
      if (isNativeAndroid) {
        void launchNativeApp(app.packageName).then((res) => {
          if (!res.launched) {
            showStatusToast(`Unable to open ${app.name}`, app.packageName);
          }
        });
        return;
      }
      showStatusToast(`Opening ${app.name}`, app.packageName);
    },
    [isNativeAndroid, showStatusToast]
  );

  const handleOpenSystemSettings = useCallback(async () => {
    const res = await openAndroidSystemSettings();
    if (!res.launched) {
      if (res.reason === 'web-preview') {
        showStatusToast(
          'Android TV System Settings',
          'Launches com.android.tv.settings (fallback: Settings.ACTION_SETTINGS) in APK'
        );
      } else {
        showStatusToast(
          'System Settings Unavailable',
          'Could not start Settings activity on this device'
        );
      }
    }
  }, [showStatusToast]);

  // Weekly Reboot Reminder banner state & wake reset
  const [lastCompletedRebootDate, setLastCompletedRebootDate] = useState<string | null>(() =>
    readLastCompletedRebootReminderDate()
  );
  const [rebootReminderDismissedForWake, setRebootReminderDismissedForWake] = useState<boolean>(false);
  const [rebootBannerFocus, setRebootBannerFocus] = useState<'now' | 'later' | null>(null);
  const [rebootCheckTick, setRebootCheckTick] = useState<number>(0);
  const lastWakeSignalAtRef = useRef<number>(0);

  useEffect(() => {
    const handleWakeOrResume = () => {
      const nowMs = Date.now();
      if (nowMs - lastWakeSignalAtRef.current < 1500) {
        return;
      }
      lastWakeSignalAtRef.current = nowMs;
      setRebootReminderDismissedForWake(false);
      setLastCompletedRebootDate(readLastCompletedRebootReminderDate());
      setRebootCheckTick((n) => n + 1);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleWakeOrResume();
      }
    };
    window.addEventListener('tv-device-wake', handleWakeOrResume);
    window.addEventListener('tv-app-foreground', handleWakeOrResume);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('tv-device-wake', handleWakeOrResume);
      window.removeEventListener('tv-app-foreground', handleWakeOrResume);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const showRebootReminderBanner = useMemo(() => {
    void rebootCheckTick;
    return (
      screen === 'default' &&
      modal === null &&
      !snakeArcadeOpen &&
      shouldShowRebootReminderBanner(
        cleanupConfig,
        lastCompletedRebootDate,
        rebootReminderDismissedForWake
      )
    );
  }, [
    cleanupConfig,
    lastCompletedRebootDate,
    modal,
    rebootCheckTick,
    rebootReminderDismissedForWake,
    screen,
    snakeArcadeOpen,
  ]);

  useEffect(() => {
    if (!showRebootReminderBanner && rebootBannerFocus !== null) {
      setRebootBannerFocus(null);
    }
  }, [showRebootReminderBanner, rebootBannerFocus]);

  const handleRebootReminderNow = useCallback(async () => {
    const todayKey = getLocalDateKey();
    writeLastCompletedRebootReminderDate(todayKey);
    setLastCompletedRebootDate(todayKey);
    setRebootBannerFocus(null);
    const res = await openAndroidRebootOrPowerDialog();
    if (res.method === 'settings') {
      showStatusToast(
        'Restart from TV Settings',
        'Opened Android TV Settings because the power menu was unavailable.'
      );
    } else if (res.method === 'web-preview') {
      showStatusToast(
        'Weekly Reboot Reminder',
        'Opens the Android TV power/restart menu (with Settings fallback) in the APK.'
      );
    } else if (!res.opened) {
      showStatusToast(
        'Unable to Open Power Menu',
        'Restart your TV using the remote power button or System Settings.'
      );
    }
  }, [showStatusToast]);

  const handleRebootReminderLater = useCallback(() => {
    setRebootReminderDismissedForWake(true);
    setRebootBannerFocus(null);
  }, []);

  const handleOpenBluetoothSettings = useCallback(async () => {
    const res = await openAndroidBluetoothSettings();
    if (!res.launched) {
      if (res.reason === 'web-preview') {
        showStatusToast(
          'Android TV Bluetooth Settings',
          'Opens Settings.ACTION_BLUETOOTH_SETTINGS to pair new devices on TV'
        );
      } else {
        showStatusToast(
          'Bluetooth Settings Unavailable',
          'Could not open Android TV Bluetooth settings'
        );
      }
    }
  }, [showStatusToast]);

  const handleToggleBluetoothRadio = useCallback(async () => {
    const targetEnable = !settings.bluetoothEnabled;
    if (!isNativeAndroid) {
      setSettings((s) => ({ ...s, bluetoothEnabled: targetEnable }));
      return;
    }

    const res = await toggleNativeBluetooth(targetEnable);
    if (res.openedSettings) {
      showStatusToast(
        'Android TV Bluetooth Settings',
        'Android 13+ toggles Bluetooth radio in system settings'
      );
      return;
    }
    if (res.changed) {
      setSettings((s) => ({ ...s, bluetoothEnabled: res.enabled }));
      void refreshNativeBluetooth();
    } else {
      void handleOpenBluetoothSettings();
    }
  }, [
    settings.bluetoothEnabled,
    isNativeAndroid,
    showStatusToast,
    refreshNativeBluetooth,
    handleOpenBluetoothSettings,
  ]);

  const handleToggleBluetoothDevice = useCallback(
    async (device: BluetoothDevice) => {
      if (!isNativeAndroid) {
        setSettings((s) => ({
          ...s,
          bluetoothDevices: s.bluetoothDevices.map((d) =>
            d.id === device.id ? { ...d, connected: !d.connected } : d
          ),
        }));
        return;
      }

      await handleOpenBluetoothSettings();
    },
    [isNativeAndroid, handleOpenBluetoothSettings]
  );

  const handleRequestBluetoothPermission = useCallback(async () => {
    await requestNativeBluetoothPermission();
    await refreshNativeBluetooth();
  }, [refreshNativeBluetooth]);

  const handleOpenWifiSettings = useCallback(async () => {
    const res = await openAndroidWifiSettings();
    if (!res.launched) {
      if (res.reason === 'web-preview') {
        if (!settings.wifiEnabled) {
          setSettings((s) => ({ ...s, wifiEnabled: true }));
        }
        showStatusToast(
          'Android TV Wi-Fi Settings',
          'Opens Settings.ACTION_WIFI_SETTINGS on TV to connect to a network'
        );
      } else {
        showStatusToast(
          'Wi-Fi Settings Unavailable',
          'Could not open Android TV Wi-Fi settings'
        );
      }
    }
  }, [settings.wifiEnabled, showStatusToast]);

  const handleRequestWifiPermission = useCallback(async () => {
    await requestNativeWifiPermission();
    await refreshNativeWifi();
  }, [refreshNativeWifi]);

  const effectiveWifiStatus = useMemo<WifiStatusSnapshot>(() => {
    if (isNativeAndroid && nativeWifiStatus) {
      return nativeWifiStatus;
    }
    if (!settings.wifiEnabled) {
      return {
        wifiEnabled: false,
        connected: false,
        permissionRequired: false,
        network: null,
        strongestAvailable: null,
      };
    }
    if (isNativeAndroid) {
      return {
        wifiEnabled: true,
        connected: false,
        permissionRequired: false,
        network: null,
        strongestAvailable: null,
      };
    }
    return {
      wifiEnabled: true,
      connected: true,
      permissionRequired: false,
      network: {
        ssid: settings.wifiNetwork || 'LivingRoom_5GHz',
        signalLabel: 'Excellent',
        rssiDbm: -48,
        secured: true,
        securityType: 'WPA',
        frequencyMhz: 5180,
        ipAddress: '192.168.1.42',
      },
      strongestAvailable: null,
    };
  }, [isNativeAndroid, nativeWifiStatus, settings.wifiEnabled, settings.wifiNetwork]);

  const handleOpenInputSettings = useCallback(async () => {
    const res = await openAndroidInputSettings();
    if (!res.launched) {
      if (res.reason === 'web-preview') {
        showStatusToast(
          'Android TV Input Settings',
          'Opens Android TV Inputs / Display settings in APK'
        );
      } else {
        showStatusToast(
          'TV Input Settings Unavailable',
          'Could not open Android TV input settings'
        );
      }
    }
  }, [showStatusToast]);

  const handleSelectTvInput = useCallback(
    async (input: TvInputDevice) => {
      setSettings((s) => ({ ...s, activeInput: input.name }));
      if (!isNativeAndroid) {
        showStatusToast(`Switched input to ${input.name}`, input.detail || 'Preview');
        return;
      }

      const res = await switchNativeTvInput(input.id);
      if (!res.switched) {
        showStatusToast(
          `Unable to switch directly to ${input.name}`,
          'Opening TV Input Settings instead'
        );
        await handleOpenInputSettings();
      }
    },
    [isNativeAndroid, showStatusToast, handleOpenInputSettings]
  );

  // Refs for Home Dock Selection Aura & row capacity measurement
  const dockRef = useRef<HTMLDivElement | null>(null);
  const dockTileRefs = useRef<Record<string, HTMLElement | null>>({});
  const getDockTileEl = useCallback(
    (key: string) => dockTileRefs.current[key] ?? null,
    []
  );

  useEffect(() => {
    if (screen !== 'default') return;
    const el = dockRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setHomeRowWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [screen]);

  useEffect(() => {
    if (!movingAppId) {
      setMoveBlockedReason(null);
    }
  }, [movingAppId]);

  useEffect(() => {
    if (!moveBlockedReason) return;
    const timer = window.setTimeout(() => setMoveBlockedReason(null), 2200);
    return () => window.clearTimeout(timer);
  }, [moveBlockedReason]);

  const maxHomeApps = useMemo(
    () => computeMaxHomeAppsForWidth(homeRowWidth),
    [homeRowWidth]
  );

  const effectiveHomeCount = useMemo(
    () =>
      apps.length > 0
        ? clampHomeAppCount(settings.homeAppCount, maxHomeApps, apps.length)
        : 0,
    [apps.length, settings.homeAppCount, maxHomeApps]
  );

  const pinnedApps = useMemo(
    () => apps.slice(0, effectiveHomeCount),
    [apps, effectiveHomeCount]
  );

  const sortedApps = useMemo(
    () =>
      sortInstalledApps({
        apps,
        homeCount: effectiveHomeCount,
        sortMode: settings.drawerSortMode,
        appLastUsedAt: settings.appLastUsedAt,
        colorSignatures,
      }),
    [
      apps,
      effectiveHomeCount,
      settings.drawerSortMode,
      settings.appLastUsedAt,
      colorSignatures,
    ]
  );

  const dockLayout = useMemo(
    () => resolveHomeRowClasses(Math.max(1, pinnedApps.length), homeRowWidth),
    [pinnedApps.length, homeRowWidth]
  );

  useEffect(() => {
    setHomeFocusIndex((i) =>
      Math.max(0, Math.min(i, Math.max(0, pinnedApps.length - 1)))
    );
  }, [pinnedApps.length]);

  useEffect(() => {
    setDrawerFocusIndex((i) =>
      Math.max(0, Math.min(i, Math.max(0, sortedApps.length - 1)))
    );
  }, [sortedApps.length]);

  // Two-phase Edit Position Mode: grab app -> move cursor slot without shuffling -> place on OK -> stay in edit mode
  const startGrabApp = useCallback(
    (appId: string, index: number) => {
      const safeIdx = Math.max(0, Math.min(Math.max(0, sortedApps.length - 1), index));
      setSortDrawerOpen(false);
      setIsEditingPositions(true);
      setMovingAppId(appId);
      setDrawerFocusIndex(safeIdx);
      setEditCursor({
        zone: safeIdx < effectiveHomeCount ? 'home' : 'installed',
        index: safeIdx,
      });
      setMoveBlockedReason(null);
    },
    [sortedApps.length, effectiveHomeCount]
  );

  const exitEditPositionMode = useCallback(() => {
    setIsEditingPositions(false);
    setMovingAppId(null);
    setEditCursor(null);
    setMoveBlockedReason(null);
  }, []);

  const commitPlacementAtTarget = useCallback(
    (target: DrawerMoveTarget) => {
      if (!movingAppId || sortedApps.length === 0) return;
      const fromIdx = sortedApps.findIndex((a) => a.id === movingAppId);
      if (fromIdx === -1) {
        setMovingAppId(null);
        setEditCursor(null);
        return;
      }

      const res = applyDrawerPlacement({
        apps: sortedApps,
        fromIndex: fromIdx,
        target,
        homeCount: effectiveHomeCount,
        maxHomeApps,
      });

      if (res.blockedReason) {
        setMoveBlockedReason(res.blockedReason);
        return;
      }

      const movedOnlyHomeRow = fromIdx < effectiveHomeCount && target.zone === 'home';
      const orderOrCountChanged =
        res.nextApps !== sortedApps || res.nextHomeCount !== effectiveHomeCount;

      if (movedOnlyHomeRow) {
        if (orderOrCountChanged) {
          setApps([
            ...res.nextApps.slice(0, effectiveHomeCount),
            ...apps.slice(effectiveHomeCount),
          ]);
        }
      } else if (orderOrCountChanged) {
        setApps(res.nextApps);
        if (
          settings.drawerSortMode !== 'default' ||
          res.nextHomeCount !== effectiveHomeCount
        ) {
          setSettings((s) => ({
            ...s,
            homeAppCount: res.nextHomeCount,
            drawerSortMode: 'default',
          }));
        }
      }

      setMovingAppId(null);
      setEditCursor(null);
      setMoveBlockedReason(null);
      setIsEditingPositions(true);
      setDrawerFocusIndex(res.placedIndex);
    },
    [
      movingAppId,
      sortedApps,
      apps,
      effectiveHomeCount,
      maxHomeApps,
      settings.drawerSortMode,
    ]
  );

  const handleMoveAcrossDivider = useCallback(
    (direction: 'to-home' | 'to-installed') => {
      if (!movingAppId || sortedApps.length === 0) return;
      const fromIdx = sortedApps.findIndex((a) => a.id === movingAppId);
      if (fromIdx === -1) return;

      if (direction === 'to-home') {
        if (fromIdx < effectiveHomeCount) return;
        commitPlacementAtTarget({ zone: 'home', index: effectiveHomeCount });
        return;
      }

      if (fromIdx >= effectiveHomeCount) return;
      commitPlacementAtTarget({ zone: 'installed', index: effectiveHomeCount });
    },
    [movingAppId, sortedApps, effectiveHomeCount, commitPlacementAtTarget]
  );

  const handleSaveCurrentOrderAsDefault = useCallback(() => {
    setApps(sortedApps);
    setSettings((s) => ({
      ...s,
      drawerSortMode: 'default',
    }));
    setJustSavedDefault(true);
  }, [sortedApps]);

  const handleUninstallApp = useCallback(
    (appId: string) => {
      if (isNativeAndroid) {
        const target = apps.find((a) => a.id === appId);
        exitEditPositionMode();
        setModal(null);
        if (target) {
          void uninstallNativeApp(target.packageName);
        }
        return;
      }
      const removedIdx = apps.findIndex((a) => a.id === appId);
      setApps((prev) => {
        if (prev.length <= MIN_HOME_APP_COUNT) return prev;
        return prev.filter((a) => a.id !== appId);
      });
      if (removedIdx !== -1 && removedIdx < effectiveHomeCount && effectiveHomeCount > MIN_HOME_APP_COUNT) {
        setSettings((s) => ({
          ...s,
          homeAppCount: Math.max(MIN_HOME_APP_COUNT, effectiveHomeCount - 1),
        }));
      }
      exitEditPositionMode();
      setModal(null);
      setHomeFocusIndex(0);
      setDrawerFocusIndex((i) => Math.max(0, i - 1));
    },
    [apps, effectiveHomeCount, exitEditPositionMode, isNativeAndroid]
  );

  const handleClearCache = useCallback((appId: string) => {
    setApps((prev) =>
      prev.map((a) => (a.id === appId ? { ...a, cacheMb: 0 } : a))
    );
  }, []);

  const activeHomeKey =
    pinnedApps[homeFocusIndex]?.id ?? pinnedApps[0]?.id ?? null;

  // Responsive grid column calculation for D-pad navigation in Apps Drawer
  const getDrawerCols = () => (window.innerWidth >= 640 ? 5 : 2);

  // Auto-focus first control & keep modal/drawer text inputs border-only until OK/tap
  useEffect(() => {
    const dialogOverlayActive = modal !== null || screen === 'weather';
    if (!dialogOverlayActive) {
      syncTextInputPassthrough(false);
      return;
    }
    let subTimer: number | null = null;
    const armIdleInputs = (dialog: HTMLElement) => {
      const inputs = dialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input, textarea'
      );
      inputs.forEach((el) => {
        if (!isTextInputElement(el)) return;
        if (
          el === document.activeElement ||
          el.dataset.tvActivating === 'true' ||
          el.dataset.tvTextEditing === 'true'
        ) {
          return;
        }
        armTextInputBorderOnly(el);
      });
    };

    const focusModalEntry = () => {
      const dialog = getActiveDialog();
      if (!dialog) return;
      armIdleInputs(dialog);
      syncTextInputPassthrough();
      if (!modal || dialog.dataset.reactFocusManaged === 'true') {
        return;
      }
      const focusables = getDialogFocusables(dialog);
      if (focusables.length === 0) return;
      const existingFocused = getDialogFocusedElement(dialog, focusables);
      if (existingFocused) {
        if (document.activeElement !== existingFocused) {
          setDialogFocusedElement(dialog, existingFocused);
        }
        return;
      }
      const preferred =
        focusables.find((el) => el.dataset.autofocus === 'true') ??
        focusables.find((el) => !el.getAttribute('aria-label')?.startsWith('Close')) ??
        focusables[0];
      if (!preferred) return;
      setDialogFocusedElement(dialog, preferred);
      preferred.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: isNativeAndroid ? 'auto' : 'smooth',
      });
    };

    const onFocusIn = (e: FocusEvent) => {
      syncTextInputPassthrough();
      if (!modal) return;
      const dialog = getActiveDialog();
      if (!dialog || !(e.target instanceof HTMLElement) || !dialog.contains(e.target)) return;
      if (dialog.dataset.reactFocusManaged === 'true') return;
      const focusables = getDialogFocusables(dialog);
      if (!focusables.includes(e.target)) return;
      dialog
        .querySelectorAll<HTMLElement>('[data-tv-focus="true"]')
        .forEach((prev) => {
          if (prev !== e.target) delete prev.dataset.tvFocus;
        });
      e.target.dataset.tvFocus = 'true';
    };

    const onPointerDown = (e: PointerEvent) => {
      const dialog = getActiveDialog();
      if (!dialog || !(e.target instanceof Node) || !dialog.contains(e.target)) return;
      if (isTextInputElement(e.target)) {
        unlockTextInputOnPointerDown(e.target);
      }
    };

    const onInputClick = (e: MouseEvent) => {
      const dialog = getActiveDialog();
      if (!dialog || !(e.target instanceof Node) || !dialog.contains(e.target)) return;
      if (isTextInputElement(e.target)) {
        activateTextInputEdit(e.target, { fromPointer: true });
      }
    };

    const onFocusOut = (e: FocusEvent) => {
      if (isTextInputElement(e.target)) {
        if (e.target.dataset.tvActivating === 'true') return;
        armTextInputBorderOnly(e.target);
      } else if (e.target instanceof HTMLElement && e.target.tagName === 'SELECT') {
        window.setTimeout(() => syncTextInputPassthrough(), 0);
      }
    };

    const rafId = window.requestAnimationFrame(focusModalEntry);
    const timer = window.setTimeout(focusModalEntry, 25);
    const nodeHasTextInput = (node: Node): boolean => {
      if (!(node instanceof HTMLElement)) return false;
      if (isTextInputElement(node)) return true;
      return node.querySelector('input, textarea') !== null;
    };
    const observer = new MutationObserver((mutations) => {
      const dialog = getActiveDialog();
      if (!dialog) return;
      if (dialog.dataset.reactFocusManaged === 'true') {
        let inputChanged = false;
        for (const m of mutations) {
          for (let i = 0; i < m.addedNodes.length; i += 1) {
            if (nodeHasTextInput(m.addedNodes[i])) {
              inputChanged = true;
              break;
            }
          }
          if (inputChanged) break;
          for (let i = 0; i < m.removedNodes.length; i += 1) {
            if (nodeHasTextInput(m.removedNodes[i])) {
              inputChanged = true;
              break;
            }
          }
          if (inputChanged) break;
        }
        if (!inputChanged) return;
      }
      if (subTimer) window.clearTimeout(subTimer);
      subTimer = window.setTimeout(focusModalEntry, 20);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('click', onInputClick, true);
    document.addEventListener('focusout', onFocusOut, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      if (subTimer) window.clearTimeout(subTimer);
      observer.disconnect();
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('click', onInputClick, true);
      document.removeEventListener('focusout', onFocusOut, true);
      syncTextInputPassthrough(false);
    };
  }, [modal, screen, isNativeAndroid]);

  // Unified D-Pad Direction Handler (Keyboard + Touch Remote + Modal Spatial Navigation)
  const handleDirection = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right', options?: { isRepeat?: boolean }) => {
      if (snakeArcadeOpen && screen === 'apps-drawer' && !modal) {
        snakeArcadeRef.current?.handleDirection(dir, options);
        return;
      }
      if (modal) {
        if (modal.type === 'full-settings' && fullSettingsRef.current?.moveFocus(dir)) {
          return;
        }
        if (modal.type === 'album-picker' && albumPickerRef.current?.moveFocus(dir)) {
          return;
        }
        if (modal.type === 'app-action' && appActionRef.current?.moveFocus(dir)) {
          return;
        }
        if (modal.type === 'app-info' && systemAppInfoRef.current?.moveFocus(dir)) {
          return;
        }
        if (modal.type === 'wifi-qr' && wifiQrRef.current?.moveFocus(dir)) {
          return;
        }
        moveDialogFocus(dir, useLiteMode);
        return;
      }

      if (screen === 'default') {
        if (showRebootReminderBanner && rebootBannerFocus !== null) {
          if (dir === 'left') {
            setRebootBannerFocus('now');
          } else if (dir === 'right') {
            setRebootBannerFocus('later');
          } else if (dir === 'down') {
            setRebootBannerFocus(null);
          } else if (dir === 'up') {
            setRebootBannerFocus(null);
            enterAmbientMode();
          }
          return;
        }
        if (dir === 'left') {
          if (homeFocusIndex > 0) {
            setHomeFocusIndex((i) => i - 1);
          } else {
            setQsFocusIndex(0);
            setScreen('quick-settings');
          }
        } else if (dir === 'right') {
          if (homeFocusIndex < pinnedApps.length - 1) {
            setHomeFocusIndex((i) => i + 1);
          } else {
            setWeatherFocus(getInitialWeatherDrawerFocus(weather));
            setScreen('weather');
          }
        } else if (dir === 'up') {
          if (showRebootReminderBanner) {
            setRebootBannerFocus('now');
          } else {
            enterAmbientMode();
          }
        } else if (dir === 'down') {
          setDrawerFocusIndex(
            getDrawerMiddleRowIndex(sortedApps.length, effectiveHomeCount, getDrawerCols())
          );
          setScreen('apps-drawer');
        }
        return;
      }

      if (screen === 'ambient') {
        if (dir === 'down') {
          exitAmbientMode();
        } else if (dir === 'up') {
          setAmbientRevealSignal((n) => n + 1);
          pauseAmbientForUpReveal();
        } else if (dir === 'right') {
          clearAmbientUpPause();
          handleNextWallpaper();
        } else if (dir === 'left') {
          clearAmbientUpPause();
          handlePrevWallpaper();
        }
        return;
      }

      if (screen === 'quick-settings') {
        const handled = quickSettingsRef.current?.moveFocus(dir) ?? false;
        if (!handled && dir === 'right') {
          setScreen('default');
        }
        return;
      }

      if (screen === 'weather') {
        const allResults = Array.from(
          document.querySelectorAll<HTMLElement>('[data-weather-result]')
        );
        const activeEl = document.activeElement as HTMLElement | null;
        if (activeEl?.hasAttribute('data-weather-result')) {
          const idx = allResults.indexOf(activeEl);
          if (dir === 'down') {
            if (idx >= 0 && idx < allResults.length - 1) {
              allResults[idx + 1].focus();
              allResults[idx + 1].scrollIntoView({ block: 'nearest' });
              return;
            }
            activeEl.blur();
            setWeatherFocus({ section: 'controls', index: 3 });
            return;
          }
          if (dir === 'up') {
            if (idx > 0) {
              allResults[idx - 1].focus();
              allResults[idx - 1].scrollIntoView({ block: 'nearest' });
              return;
            }
            activeEl.blur();
            setWeatherFocus({ section: 'controls', index: 1 });
            return;
          }
          if (dir === 'left') {
            activeEl.blur();
            setScreen('default');
            return;
          }
          return;
        }

        const hasHourly = weather.hourly24Hours.length > 0;
        const hasDaily = weather.daily7Days.length > 0;
        const hourMax = Math.max(0, weather.hourly24Hours.length - 1);
        const dayMax = Math.max(0, weather.daily7Days.length - 1);
        const hasAlerts = weather.activeAlerts.length > 0;

        if (weatherFocus.section === 'header') {
          if (dir === 'left') {
            if (weatherFocus.index > 0) {
              setWeatherFocus({ section: 'header', index: 0 });
            } else {
              setScreen('default');
            }
          } else if (dir === 'right') {
            setWeatherFocus({ section: 'header', index: 1 });
          } else if (dir === 'down') {
            setWeatherFocus(
              hasAlerts
                ? { section: 'alert', index: 0 }
                : hasHourly
                ? { section: 'hourly', index: 0 }
                : hasDaily
                ? { section: 'daily', index: 0 }
                : { section: 'controls', index: 0 }
            );
          }
          return;
        }

        if (weatherFocus.section === 'alert') {
          if (dir === 'left') {
            setScreen('default');
          } else if (dir === 'up') {
            setWeatherFocus({ section: 'header', index: 1 });
          } else if (dir === 'down') {
            setWeatherFocus(
              hasHourly
                ? { section: 'hourly', index: 0 }
                : hasDaily
                ? { section: 'daily', index: 0 }
                : { section: 'controls', index: 0 }
            );
          }
          return;
        }

        if (weatherFocus.section === 'hourly') {
          if (dir === 'left') {
            if (weatherFocus.index > 0) {
              setWeatherFocus((f) => ({ ...f, index: f.index - 1 }));
            } else {
              setScreen('default');
            }
          } else if (dir === 'right') {
            setWeatherFocus((f) => ({
              ...f,
              index: Math.min(hourMax, f.index + 1),
            }));
          } else if (dir === 'up') {
            setWeatherFocus(
              hasAlerts ? { section: 'alert', index: 0 } : { section: 'header', index: 1 }
            );
          } else if (dir === 'down') {
            setWeatherFocus(
              hasDaily
                ? { section: 'daily', index: Math.min(dayMax, weatherFocus.index % 7) }
                : { section: 'controls', index: 0 }
            );
          }
          return;
        }

        if (weatherFocus.section === 'daily') {
          if (dir === 'left') {
            if (weatherFocus.index > 0) {
              setWeatherFocus((f) => ({ ...f, index: f.index - 1 }));
            } else {
              setScreen('default');
            }
          } else if (dir === 'right') {
            setWeatherFocus((f) => ({
              ...f,
              index: Math.min(dayMax, f.index + 1),
            }));
          } else if (dir === 'up') {
            setWeatherFocus(
              hasHourly
                ? { section: 'hourly', index: Math.min(hourMax, weatherFocus.index) }
                : hasAlerts
                ? { section: 'alert', index: 0 }
                : { section: 'header', index: 1 }
            );
          } else if (dir === 'down') {
            setWeatherFocus({ section: 'controls', index: 0 });
          }
          return;
        }

        // weatherFocus.section === 'controls'
        // 0: Auto Location, 1: Search input, 2: Search button, 3: Sync Wallpaper, 4: Home Widget
        if (dir === 'left') {
          if (weatherFocus.index === 2) {
            setWeatherFocus({ section: 'controls', index: 1 });
          } else if (weatherFocus.index === 4) {
            setWeatherFocus({ section: 'controls', index: 3 });
          } else {
            setScreen('default');
          }
        } else if (dir === 'right') {
          if (weatherFocus.index === 1) {
            setWeatherFocus({ section: 'controls', index: 2 });
          } else if (weatherFocus.index === 3) {
            setWeatherFocus({ section: 'controls', index: 4 });
          }
        } else if (dir === 'down') {
          if (weatherFocus.index === 0) {
            setWeatherFocus({ section: 'controls', index: 1 });
          } else if (weatherFocus.index === 1 || weatherFocus.index === 2) {
            if (allResults.length > 0) {
              allResults[0].focus();
              allResults[0].scrollIntoView({ block: 'nearest' });
            } else {
              setWeatherFocus({ section: 'controls', index: 3 });
            }
          } else if (weatherFocus.index === 3) {
            setWeatherFocus({ section: 'controls', index: 4 });
          }
        } else if (dir === 'up') {
          if (weatherFocus.index === 0) {
            setWeatherFocus(
              hasDaily
                ? { section: 'daily', index: 0 }
                : hasHourly
                ? { section: 'hourly', index: 0 }
                : hasAlerts
                ? { section: 'alert', index: 0 }
                : { section: 'header', index: 1 }
            );
          } else if (weatherFocus.index === 1 || weatherFocus.index === 2) {
            setWeatherFocus({ section: 'controls', index: 0 });
          } else if (weatherFocus.index === 3 || weatherFocus.index === 4) {
            if (allResults.length > 0) {
              const lastResult = allResults[allResults.length - 1];
              lastResult.focus();
              lastResult.scrollIntoView({ block: 'nearest' });
            } else {
              setWeatherFocus({ section: 'controls', index: 1 });
            }
          }
        }
        return;
      }

      if (screen === 'apps-drawer') {
        if (sortDrawerOpen) {
          appSortDrawerRef.current?.moveFocus(dir);
          return;
        }

        const cols = getDrawerCols();

        if (isEditingPositions && movingAppId) {
          const movingIdx = sortedApps.findIndex((a) => a.id === movingAppId);
          if (movingIdx === -1) {
            setMovingAppId(null);
            setEditCursor(null);
            return;
          }
          const currentTarget: DrawerMoveTarget = editCursor ?? {
            zone: movingIdx < effectiveHomeCount ? 'home' : 'installed',
            index: movingIdx,
          };
          const step = computeDrawerEditCursorStep({
            dir,
            currentTarget,
            movingIndex: movingIdx,
            homeCount: effectiveHomeCount,
            totalApps: sortedApps.length,
            cols,
            maxHomeApps,
          });
          if (step.blockedReason) {
            setMoveBlockedReason(step.blockedReason);
            return;
          }
          setMoveBlockedReason(null);
          setEditCursor(step.target);
          if (step.target.index < sortedApps.length) {
            setDrawerFocusIndex(step.target.index);
          }
          return;
        }

        if (dir === 'left' && !isEditingPositions) {
          const isLeftEdge =
            drawerFocusIndex === 0 ||
            (drawerFocusIndex >= effectiveHomeCount &&
              (drawerFocusIndex - effectiveHomeCount) % cols === 0);
          if (isLeftEdge) {
            setSortDrawerOpen(true);
            return;
          }
        }

        if (dir === 'right' && !isEditingPositions && arcadeEnabled) {
          const isRightEdge =
            (drawerFocusIndex < effectiveHomeCount &&
              drawerFocusIndex === effectiveHomeCount - 1) ||
            (drawerFocusIndex >= effectiveHomeCount &&
              (drawerFocusIndex === sortedApps.length - 1 ||
                (drawerFocusIndex - effectiveHomeCount) % cols === cols - 1));
          if (isRightEdge) {
            setSortDrawerOpen(false);
            setSnakeArcadeOpen(true);
            return;
          }
        }

        const step = computeDrawerBrowseDpadStep({
          dir,
          currentIndex: drawerFocusIndex,
          homeCount: effectiveHomeCount,
          totalApps: sortedApps.length,
          cols,
          stayInDrawer: isEditingPositions,
        });

        if (step.exitToMainScreenIndex !== undefined) {
          setHomeFocusIndex(
            Math.max(
              0,
              Math.min(step.exitToMainScreenIndex, Math.max(0, pinnedApps.length - 1))
            )
          );
          setScreen('default');
          return;
        }

        setMoveBlockedReason(null);
        setDrawerFocusIndex(step.nextIndex);
      }
    },
    [
      modal,
      screen,
      sortDrawerOpen,
      snakeArcadeOpen,
      arcadeEnabled,
      homeFocusIndex,
      pinnedApps.length,
      drawerFocusIndex,
      effectiveHomeCount,
      maxHomeApps,
      sortedApps,
      isEditingPositions,
      movingAppId,
      editCursor,
      weather,
      weatherFocus,
      handleNextWallpaper,
      handlePrevWallpaper,
      enterAmbientMode,
      exitAmbientMode,
      pauseAmbientForUpReveal,
      clearAmbientUpPause,
      useLiteMode,
      showRebootReminderBanner,
      rebootBannerFocus,
    ]
  );

  const handleOkTap = useCallback(() => {
    if (snakeArcadeOpen && screen === 'apps-drawer' && !modal) {
      snakeArcadeRef.current?.handleConfirm();
      return;
    }
    if (modal) {
      if (modal.type === 'full-settings' && fullSettingsRef.current?.activateFocused()) {
        return;
      }
      if (modal.type === 'album-picker' && albumPickerRef.current?.activateFocused()) {
        return;
      }
      if (modal.type === 'app-action' && appActionRef.current?.activateFocused()) {
        return;
      }
      if (modal.type === 'app-info' && systemAppInfoRef.current?.activateFocused()) {
        return;
      }
      if (modal.type === 'wifi-qr' && wifiQrRef.current?.activateFocused()) {
        return;
      }
      const dialog = getActiveDialog();
      const focusables = dialog ? getDialogFocusables(dialog) : [];
      const target =
        (dialog ? getDialogFocusedElement(dialog, focusables) : null) ??
        focusables[0] ??
        null;
      if (target) {
        if (isTextInputElement(target)) {
          activateTextInputEdit(target);
        } else {
          target.click();
        }
      }
      return;
    }
    if (screen === 'default') {
      if (showRebootReminderBanner && rebootBannerFocus !== null) {
        if (rebootBannerFocus === 'now') {
          void handleRebootReminderNow();
        } else {
          handleRebootReminderLater();
        }
        return;
      }
      const app = pinnedApps[homeFocusIndex];
      if (app) handleLaunchApp(app);
    } else if (screen === 'ambient') {
      setModal({ type: 'qr-detail' });
    } else if (screen === 'weather') {
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.hasAttribute('data-weather-result')) {
        activeEl.click();
        return;
      }
      if (
        weatherFocus.section === 'header' ||
        weatherFocus.section === 'alert' ||
        weatherFocus.section === 'hourly' ||
        weatherFocus.section === 'daily' ||
        weatherFocus.section === 'controls'
      ) {
        setWeatherActivateSignal((n) => n + 1);
      }
    } else if (screen === 'apps-drawer') {
      if (sortDrawerOpen) {
        appSortDrawerRef.current?.activateFocused();
        return;
      }
      if (isEditingPositions) {
        if (movingAppId) {
          const target: DrawerMoveTarget = editCursor ?? {
            zone: drawerFocusIndex < effectiveHomeCount ? 'home' : 'installed',
            index: drawerFocusIndex,
          };
          commitPlacementAtTarget(target);
        } else {
          const app = sortedApps[drawerFocusIndex];
          if (app) {
            startGrabApp(app.id, drawerFocusIndex);
          }
        }
      } else {
        const app = sortedApps[drawerFocusIndex];
        if (app) {
          handleLaunchApp(app);
        }
      }
    } else if (screen === 'quick-settings') {
      quickSettingsRef.current?.activateFocused();
    }
  }, [
    modal,
    screen,
    sortDrawerOpen,
    snakeArcadeOpen,
    pinnedApps,
    homeFocusIndex,
    sortedApps,
    drawerFocusIndex,
    effectiveHomeCount,
    isEditingPositions,
    movingAppId,
    editCursor,
    commitPlacementAtTarget,
    startGrabApp,
    weatherFocus.section,
    handleLaunchApp,
    showRebootReminderBanner,
    rebootBannerFocus,
    handleRebootReminderNow,
    handleRebootReminderLater,
  ]);

  const handleOkLongPress = useCallback(() => {
    if (modal || snakeArcadeOpen) return;
    if (screen === 'default') {
      const app = pinnedApps[homeFocusIndex];
      if (app) {
        openAppActionModal(app.id, 'default', true);
        suppressOkLaunchUntilRef.current = performance.now() + 2000;
      }
    } else if (screen === 'apps-drawer') {
      if (sortDrawerOpen) return;
      const app = sortedApps[drawerFocusIndex];
      if (app) {
        openAppActionModal(app.id, 'drawer', true);
        suppressOkLaunchUntilRef.current = performance.now() + 2000;
      }
    }
  }, [
    modal,
    screen,
    sortDrawerOpen,
    snakeArcadeOpen,
    pinnedApps,
    homeFocusIndex,
    sortedApps,
    drawerFocusIndex,
    openAppActionModal,
  ]);

  const handleBack = useCallback(() => {
    if (snakeArcadeOpen && screen === 'apps-drawer' && !modal) {
      if (snakeArcadeRef.current) {
        snakeArcadeRef.current.handleBack();
      } else {
        setSnakeArcadeOpen(false);
      }
      return;
    }
    if (modal) {
      const subEvent = new CustomEvent('tv-modal-subback', { cancelable: true });
      if (!window.dispatchEvent(subEvent)) {
        return;
      }
      setModal(null);
      return;
    }
    if (sortDrawerOpen) {
      setSortDrawerOpen(false);
      return;
    }
    if (movingAppId) {
      const origIdx = sortedApps.findIndex((a) => a.id === movingAppId);
      setMovingAppId(null);
      setEditCursor(null);
      setMoveBlockedReason(null);
      if (origIdx >= 0) setDrawerFocusIndex(origIdx);
      return;
    }
    if (isEditingPositions) {
      exitEditPositionMode();
      return;
    }
    if (screen === 'weather') {
      const subEvent = new CustomEvent('tv-weather-subback', { cancelable: true });
      if (!window.dispatchEvent(subEvent)) {
        return;
      }
    }
    if (screen === 'default' && rebootBannerFocus !== null) {
      setRebootBannerFocus(null);
      return;
    }
    if (screen !== 'default') {
      if (screen === 'ambient') {
        exitAmbientMode();
      } else {
        setScreen('default');
      }
    }
  }, [
    modal,
    sortDrawerOpen,
    snakeArcadeOpen,
    movingAppId,
    isEditingPositions,
    sortedApps,
    exitEditPositionMode,
    screen,
    exitAmbientMode,
    rebootBannerFocus,
  ]);

  // Keyboard D-pad & Android TV Hardware Back / OK long-press listener
  const enterHoldTimerRef = useRef<number | null>(null);
  const enterDidHoldRef = useRef(false);
  const enterHeldActiveRef = useRef(false);
  const snakeArcadeOpenRef = useRef<boolean>(snakeArcadeOpen);
  snakeArcadeOpenRef.current = snakeArcadeOpen;

  const openArcadeIfEnabled = useCallback(() => {
    if (!arcadeEnabled) return;
    setSortDrawerOpen(false);
    setSnakeArcadeOpen(true);
  }, [arcadeEnabled]);

  const pendingModalTextEditRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const handleDirectionRef = useRef(handleDirection);
  handleDirectionRef.current = handleDirection;
  const lastDpadDispatchRef = useRef<number>(0);
  const lastDpadDirRef = useRef<'up' | 'down' | 'left' | 'right' | null>(null);
  const dispatchDirectionDebounced = useCallback(
    (
      dir: 'up' | 'down' | 'left' | 'right',
      options?: { isRepeat?: boolean }
    ) => {
      const isRepeat = Boolean(options?.isRepeat);
      const now = performance.now();
      const elapsed = now - lastDpadDispatchRef.current;
      const sameDir = dir === lastDpadDirRef.current;
      if (snakeArcadeOpenRef.current) {
        if (sameDir && elapsed < (isRepeat ? 125 : 80)) {
          return;
        }
        lastDpadDispatchRef.current = now;
        lastDpadDirRef.current = dir;
        handleDirectionRef.current(dir, { isRepeat });
        return;
      }
      if (isRepeat) {
        if (elapsed < 130) {
          return;
        }
      } else if (elapsed < 25 && sameDir) {
        return;
      }
      lastDpadDispatchRef.current = now;
      lastDpadDirRef.current = dir;
      handleDirectionRef.current(dir, { isRepeat });
    },
    []
  );
  const dispatchDirectionRef = useRef(dispatchDirectionDebounced);
  dispatchDirectionRef.current = dispatchDirectionDebounced;
  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;
  const handleGoHome = useCallback(() => {
    setTouchRemoteSuppressed(true);
    const activeEl = document.activeElement as HTMLElement | null;
    if (isTextInputElement(activeEl) && isActivelyEditingTextElement(activeEl)) {
      armTextInputBorderOnly(activeEl);
      activeEl.blur();
    }
    if (
      snakeArcadeOpenRef.current &&
      screenRef.current === 'apps-drawer' &&
      !modalRef.current &&
      snakeArcadeRef.current?.handleHome?.()
    ) {
      return;
    }
    setModal(null);
    setSortDrawerOpen(false);
    setSnakeArcadeOpen(false);
    exitEditPositionMode();
    if (screenRef.current === 'ambient') {
      exitAmbientModeRef.current();
    } else {
      setScreen('default');
    }
  }, [exitEditPositionMode]);
  const handleGoHomeRef = useRef(handleGoHome);
  handleGoHomeRef.current = handleGoHome;
  const handleRemoteSettings = useCallback(() => {
    setTouchRemoteSuppressed(true);
    const activeEl = document.activeElement as HTMLElement | null;
    if (isTextInputElement(activeEl) && isActivelyEditingTextElement(activeEl)) {
      armTextInputBorderOnly(activeEl);
      activeEl.blur();
    }
    setSortDrawerOpen(false);
    setSnakeArcadeOpen(false);
    exitEditPositionMode();
    if (screenRef.current === 'ambient') {
      exitAmbientModeRef.current();
    }
    setModal((prev) =>
      prev?.type === 'full-settings' ? null : { type: 'full-settings', tab: 'display' }
    );
  }, [exitEditPositionMode]);
  const handleRemoteSettingsRef = useRef(handleRemoteSettings);
  handleRemoteSettingsRef.current = handleRemoteSettings;
  const handleOkTapRef = useRef(handleOkTap);
  handleOkTapRef.current = handleOkTap;
  const handleOkLongPressRef = useRef(handleOkLongPress);
  handleOkLongPressRef.current = handleOkLongPress;
  const modalRef = useRef(modal);
  modalRef.current = modal;

  useEffect(() => {
    const isOkRemoteKey = (e: KeyboardEvent) =>
      e.key === 'Enter' ||
      e.key === 'NumpadEnter' ||
      e.key === 'Select' ||
      e.key === 'Accept' ||
      e.code === 'Enter' ||
      e.code === 'NumpadEnter' ||
      e.keyCode === 13 ||
      e.keyCode === 23 ||
      e.keyCode === 66 ||
      e.keyCode === 160;

    const getRemoteDirection = (
      e: KeyboardEvent
    ): 'up' | 'down' | 'left' | 'right' | null => {
      if (
        e.key === 'ArrowUp' ||
        e.key === 'Up' ||
        e.key === 'DPadUp' ||
        e.code === 'ArrowUp' ||
        e.keyCode === 19 ||
        e.keyCode === 38
      ) {
        return 'up';
      }
      if (
        e.key === 'ArrowDown' ||
        e.key === 'Down' ||
        e.key === 'DPadDown' ||
        e.code === 'ArrowDown' ||
        e.keyCode === 20 ||
        e.keyCode === 40
      ) {
        return 'down';
      }
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'Left' ||
        e.key === 'DPadLeft' ||
        e.code === 'ArrowLeft' ||
        e.keyCode === 21 ||
        e.keyCode === 37
      ) {
        return 'left';
      }
      if (
        e.key === 'ArrowRight' ||
        e.key === 'Right' ||
        e.key === 'DPadRight' ||
        e.code === 'ArrowRight' ||
        e.keyCode === 22 ||
        e.keyCode === 39
      ) {
        return 'right';
      }
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isTextInput = isTextInputElement(targetEl);
      if (
        !isNativeAndroidPlatform() &&
        isTextInput &&
        targetEl.dataset.tvTextEditing !== 'true' &&
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        targetEl.readOnly = false;
        targetEl.dataset.tvTextEditing = 'true';
      }
      const isActivelyEditingTextInput = isActivelyEditingTextElement(targetEl);
      const dir = getRemoteDirection(e);
      if (dir) {
        try {
          window.AmbientHomeGuard?.notifyDpadHandled?.();
        } catch {
          // Ignore bridge ack failures
        }
      }

      if (
        e.key === 'Escape' ||
        e.key === 'GoBack' ||
        e.key === 'BrowserBack' ||
        e.keyCode === 4 ||
        (e.key === 'Backspace' && !isActivelyEditingTextInput)
      ) {
        e.preventDefault();
        if (snakeArcadeOpenRef.current) {
          e.stopPropagation();
        }
        setTouchRemoteSuppressed(true);
        if (isActivelyEditingTextInput && isTextInput && targetEl) {
          armTextInputBorderOnly(targetEl);
          if (!modalRef.current) {
            targetEl.blur();
          }
          return;
        }
        handleBackRef.current();
        return;
      }

      if (
        !isActivelyEditingTextInput &&
        (e.key === 'Home' || e.code === 'Home' || e.keyCode === 3)
      ) {
        e.preventDefault();
        if (e.repeat) return;
        handleGoHomeRef.current();
        return;
      }

      if (
        !isActivelyEditingTextInput &&
        (e.key === 'ContextMenu' ||
          e.code === 'ContextMenu' ||
          e.key === 'Menu' ||
          e.keyCode === 82)
      ) {
        e.preventDefault();
        if (e.repeat) return;
        handleRemoteSettingsRef.current();
        return;
      }

      if (dir === 'up' || dir === 'down') {
        if (tag === 'SELECT') return;
        e.preventDefault();
        if (snakeArcadeOpenRef.current) {
          e.stopPropagation();
        }
        setTouchRemoteSuppressed(true);
        if (isActivelyEditingTextInput && isTextInput && targetEl) {
          armTextInputBorderOnly(targetEl);
          if (!modalRef.current) targetEl.blur();
        }
        dispatchDirectionRef.current(dir, { isRepeat: e.repeat });
        return;
      }

      if (isActivelyEditingTextInput && isTextInput && targetEl) {
        if (dir === 'left' || dir === 'right') {
          let selStart: number | null = null;
          let selEnd: number | null = null;
          try {
            selStart = targetEl.selectionStart;
            selEnd = targetEl.selectionEnd;
          } catch {
            selStart = null;
            selEnd = null;
          }
          const atStart = selStart === null || (selStart === 0 && selEnd === 0);
          const atEnd =
            selStart === null ||
            (selStart === targetEl.value.length && selEnd === targetEl.value.length);
          if (dir === 'left' && atStart) {
            e.preventDefault();
            setTouchRemoteSuppressed(true);
            armTextInputBorderOnly(targetEl);
            if (!modalRef.current) targetEl.blur();
            dispatchDirectionRef.current('left', { isRepeat: e.repeat });
            return;
          }
          if (dir === 'right' && atEnd) {
            e.preventDefault();
            setTouchRemoteSuppressed(true);
            armTextInputBorderOnly(targetEl);
            if (!modalRef.current) targetEl.blur();
            dispatchDirectionRef.current('right', { isRepeat: e.repeat });
            return;
          }
        }
        return;
      }

      if (dir === 'left' || dir === 'right') {
        e.preventDefault();
        if (snakeArcadeOpenRef.current) {
          e.stopPropagation();
        }
        setTouchRemoteSuppressed(true);
        dispatchDirectionRef.current(dir, { isRepeat: e.repeat });
      } else if (isOkRemoteKey(e)) {
        if (tag === 'SELECT') return;
        if (isActivelyEditingTextInput) return;
        e.preventDefault();
        if (snakeArcadeOpenRef.current) {
          e.stopPropagation();
        }
        if (e.repeat) {
          return;
        }
        setTouchRemoteSuppressed(true);
        if (snakeArcadeOpenRef.current) {
          const activeInput = isTextInputElement(targetEl)
            ? targetEl
            : isTextInputElement(document.activeElement)
            ? (document.activeElement as HTMLInputElement | HTMLTextAreaElement)
            : null;
          if (activeInput) {
            pendingModalTextEditRef.current = activeInput;
            return;
          }
          pendingModalTextEditRef.current = null;
          handleOkTapRef.current();
          return;
        }
        if (modalRef.current) {
          if (performance.now() < suppressOkLaunchUntilRef.current) {
            return;
          }
          const dialog = getActiveDialog();
          const focusables = dialog ? getDialogFocusables(dialog) : [];
          const modalTarget =
            (dialog ? getDialogFocusedElement(dialog, focusables) : null) ??
            focusables[0] ??
            null;
          if (isTextInputElement(modalTarget)) {
            pendingModalTextEditRef.current = modalTarget;
            return;
          }
          pendingModalTextEditRef.current = null;
          handleOkTapRef.current();
          return;
        }
        enterDidHoldRef.current = false;
        enterHeldActiveRef.current = true;
        if (enterHoldTimerRef.current) {
          window.clearTimeout(enterHoldTimerRef.current);
        }
        enterHoldTimerRef.current = window.setTimeout(() => {
          enterDidHoldRef.current = true;
          handleOkLongPressRef.current();
        }, 420);
      }
    };

    const onKeyPress = (e: KeyboardEvent) => {
      if (!isOkRemoteKey(e)) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isActivelyEditingTextInput = isActivelyEditingTextElement(targetEl);
      if (!isActivelyEditingTextInput && tag !== 'SELECT') {
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!isOkRemoteKey(e)) return;
      const pendingEditInput = pendingModalTextEditRef.current;
      pendingModalTextEditRef.current = null;
      if (pendingEditInput) {
        e.preventDefault();
        if (pendingEditInput.isConnected) {
          activateTextInputEdit(pendingEditInput);
        }
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isActivelyEditingTextInput = isActivelyEditingTextElement(targetEl);
      if (isActivelyEditingTextInput || tag === 'SELECT') return;

      e.preventDefault();
      if (enterHoldTimerRef.current) {
        window.clearTimeout(enterHoldTimerRef.current);
        enterHoldTimerRef.current = null;
      }

      if (enterDidHoldRef.current) {
        suppressOkLaunchUntilRef.current = performance.now() + 250;
        enterDidHoldRef.current = false;
        enterHeldActiveRef.current = false;
        return;
      }

      if (enterHeldActiveRef.current) {
        enterHeldActiveRef.current = false;
        if (!modalRef.current && performance.now() >= suppressOkLaunchUntilRef.current) {
          handleOkTapRef.current();
        }
      }
    };

    const onCaptureClick = (e: MouseEvent) => {
      if (enterDidHoldRef.current || performance.now() < suppressOkLaunchUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onCapturePointerUp = () => {
      if (suppressOkLaunchUntilRef.current > performance.now() + 220) {
        suppressOkLaunchUntilRef.current = performance.now() + 220;
      }
    };

    const onHardwareBack = () => {
      setTouchRemoteSuppressed(true);
      handleBackRef.current();
    };

    const onHardwareHome = () => {
      handleGoHomeRef.current();
    };

    const onHardwareSettings = () => {
      handleRemoteSettingsRef.current();
    };

    const onHardwareDpad = (e: Event) => {
      const raw = (
        e as CustomEvent<
          | 'up'
          | 'down'
          | 'left'
          | 'right'
          | { dir?: string; repeat?: boolean; seq?: number }
        >
      ).detail;
      const dir = typeof raw === 'string' ? raw : raw?.dir;
      const isRepeat =
        typeof raw === 'object' && raw !== null ? Boolean(raw.repeat) : false;
      if (
        dir !== 'up' &&
        dir !== 'down' &&
        dir !== 'left' &&
        dir !== 'right'
      ) {
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.tagName === 'SELECT') return;
      if (isActivelyEditingTextElement(activeEl) && isTextInputElement(activeEl)) {
        if (dir === 'up' || dir === 'down') {
          armTextInputBorderOnly(activeEl);
          if (!modalRef.current) activeEl.blur();
        } else {
          return;
        }
      }
      setTouchRemoteSuppressed(true);
      dispatchDirectionRef.current(dir, { isRepeat });
    };

    const onHardwareOkLongPress = () => {
      setTouchRemoteSuppressed(true);
      if (enterHoldTimerRef.current) {
        window.clearTimeout(enterHoldTimerRef.current);
        enterHoldTimerRef.current = null;
      }
      enterDidHoldRef.current = true;
      enterHeldActiveRef.current = false;
      suppressOkLaunchUntilRef.current = performance.now() + 2000;
      handleOkLongPressRef.current();
    };

    const onHardwareOkLongPressEnd = () => {
      if (enterHoldTimerRef.current) {
        window.clearTimeout(enterHoldTimerRef.current);
        enterHoldTimerRef.current = null;
      }
      enterDidHoldRef.current = false;
      enterHeldActiveRef.current = false;
      suppressOkLaunchUntilRef.current = performance.now() + 250;
    };

    const onSuppressTouchRemoteWake = () => {
      suppressTouchWakeUntilRef.current = performance.now() + 900;
    };

    const onEnterAmbient = () => {
      document.documentElement.classList.remove('tv-launching', 'tv-backgrounded');
      setWebviewVisible(true);
      setModal(null);
      enterAmbientModeRef.current();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keypress', onKeyPress, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('click', onCaptureClick, true);
    window.addEventListener('pointerup', onCapturePointerUp, true);
    window.addEventListener('tv-hardware-back', onHardwareBack);
    window.addEventListener('tv-hardware-home', onHardwareHome);
    window.addEventListener('tv-hardware-settings', onHardwareSettings);
    window.addEventListener('tv-hardware-dpad', onHardwareDpad);
    window.addEventListener('tv-hardware-ok-longpress', onHardwareOkLongPress);
    window.addEventListener('tv-hardware-ok-longpress-end', onHardwareOkLongPressEnd);
    window.addEventListener('tv-suppress-touch-remote-wake', onSuppressTouchRemoteWake);
    window.addEventListener('tv-enter-ambient', onEnterAmbient);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keypress', onKeyPress, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('click', onCaptureClick, true);
      window.removeEventListener('pointerup', onCapturePointerUp, true);
      window.removeEventListener('tv-hardware-back', onHardwareBack);
      window.removeEventListener('tv-hardware-home', onHardwareHome);
      window.removeEventListener('tv-hardware-settings', onHardwareSettings);
      window.removeEventListener('tv-hardware-dpad', onHardwareDpad);
      window.removeEventListener('tv-hardware-ok-longpress', onHardwareOkLongPress);
      window.removeEventListener('tv-hardware-ok-longpress-end', onHardwareOkLongPressEnd);
      window.removeEventListener('tv-suppress-touch-remote-wake', onSuppressTouchRemoteWake);
      window.removeEventListener('tv-enter-ambient', onEnterAmbient);
      if (enterHoldTimerRef.current) window.clearTimeout(enterHoldTimerRef.current);
    };
  }, []);

  // Keep mouse cursor hidden and ignore stray mouse/trackpad events on native Android TV
  // (without polling the Gamepad API outside the Arcade).
  useEffect(() => {
    if (!isNativeAndroid) return;
    let lastTouchPointerMs = -Infinity;
    document.documentElement.classList.add('tv-hide-cursor');

    const onBlockedPointerEvent = (e: Event) => {
      if (!e.isTrusted) return;
      if (e instanceof PointerEvent && e.pointerType === 'touch') {
        lastTouchPointerMs = performance.now();
        return;
      }
      if (e instanceof PointerEvent && e.pointerType !== 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
    };

    const onBlockedMouseEvent = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      if (performance.now() - lastTouchPointerMs < 600) return;
      e.preventDefault();
      e.stopPropagation();
    };

    window.addEventListener('pointermove', onBlockedPointerEvent, true);
    window.addEventListener('pointerdown', onBlockedPointerEvent, true);
    window.addEventListener('pointerup', onBlockedPointerEvent, true);
    window.addEventListener('mousemove', onBlockedMouseEvent, true);
    window.addEventListener('mousedown', onBlockedMouseEvent, true);
    window.addEventListener('mouseup', onBlockedMouseEvent, true);
    window.addEventListener('click', onBlockedMouseEvent, true);
    window.addEventListener('contextmenu', onBlockedMouseEvent, true);
    window.addEventListener('wheel', onBlockedMouseEvent, { capture: true, passive: false });
    return () => {
      document.documentElement.classList.remove('tv-hide-cursor');
      window.removeEventListener('pointermove', onBlockedPointerEvent, true);
      window.removeEventListener('pointerdown', onBlockedPointerEvent, true);
      window.removeEventListener('pointerup', onBlockedPointerEvent, true);
      window.removeEventListener('mousemove', onBlockedMouseEvent, true);
      window.removeEventListener('mousedown', onBlockedMouseEvent, true);
      window.removeEventListener('mouseup', onBlockedMouseEvent, true);
      window.removeEventListener('click', onBlockedMouseEvent, true);
      window.removeEventListener('contextmenu', onBlockedMouseEvent, true);
      window.removeEventListener('wheel', onBlockedMouseEvent, true);
    };
  }, [isNativeAndroid]);

  // Touch swipe navigation between Default / Ambient / Quick Settings / Apps Drawer
  const suppressTouchWakeUntilRef = useRef<number>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (performance.now() >= suppressTouchWakeUntilRef.current) {
      setTouchRemoteSuppressed(false);
    }
    if (modal || e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || modal) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (Math.abs(dx) < 55 && Math.abs(dy) < 55) return;

    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > 60 && screen === 'default') {
        setQsFocusIndex(0);
        setScreen('quick-settings');
      } else if (dx < -60 && screen === 'default') {
        setWeatherFocus(getInitialWeatherDrawerFocus(weather));
        setScreen('weather');
      } else if (dx < -60 && screen === 'quick-settings') {
        setScreen('default');
      } else if (dx > 60 && screen === 'weather') {
        setScreen('default');
      } else if (dx < -55 && screen === 'ambient') {
        handleNextWallpaper();
      } else if (dx > 55 && screen === 'ambient') {
        handlePrevWallpaper();
      }
    } else {
      if (dy > 65 && screen === 'default') {
        enterAmbientMode();
      } else if (dy < -65 && screen === 'default') {
        setDrawerFocusIndex(
          getDrawerMiddleRowIndex(sortedApps.length, effectiveHomeCount, getDrawerCols())
        );
        setScreen('apps-drawer');
      } else if (dy < -65 && screen === 'ambient') {
        exitAmbientMode();
      } else if (dy > 55 && screen === 'ambient') {
        setAmbientRevealSignal((n) => n + 1);
      }
    }
  };

  // Modal helpers
  const modalApp =
    modal && (modal.type === 'app-action' || modal.type === 'app-info')
      ? apps.find((a) => a.id === modal.appId) ?? null
      : null;

  const brokenImageIdsRef = useRef(brokenImageIds);
  brokenImageIdsRef.current = brokenImageIds;

  const handleBackdropImageError = useCallback(
    (failedId: string) => {
      setBrokenImageIds((prev) => {
        if (prev[failedId]) return prev;
        return { ...prev, [failedId]: true };
      });
      const fallbackNext = activeSlideshowPool.find(
        (w) => w.id !== failedId && !brokenImageIdsRef.current[w.id]
      );
      if (fallbackNext && failedId === activeWallpaper.id) {
        setActiveWallpaperId(fallbackNext.id);
      }
    },
    [activeSlideshowPool, activeWallpaper.id]
  );

  return (
    <main
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className="relative h-dvh w-screen overflow-hidden bg-[#07080A] text-white"
    >
      {/* Full-bleed Wallpaper Background Canvas with Smooth Cross-Dissolve */}
      <BackdropCanvas
        wallpaper={activeWallpaper}
        nextWallpaper={nextWallpaper}
        scrimOpacity={settings.scrimOpacity}
        isAmbient={screen === 'ambient'}
        isVisible={isPageVisible}
        animationQuality={animationQuality}
        fastTransition={useLiteMode}
        preloadDelayMs={runtimeProfile.preloadNextDelayMs}
        allowPreDecode={runtimeProfile.allowImagePreDecode}
        onImageError={handleBackdropImageError}
      />

      {/* SCREEN 1: DEFAULT HOME VIEW ("Default after on") */}
      {screen !== 'ambient' && screen !== 'apps-drawer' && (
        <div className="relative z-10 flex h-full w-full flex-col justify-between px-5 pt-5 pb-0 sm:px-14 sm:pt-10 sm:pb-0">
          {/* Top Row: Optional 12h Local Clock (left) & Weather Forecast (right) */}
          <header className="flex items-start justify-between gap-4">
            <div className="flex flex-col items-start">
              {settings.showClock && (
                <LauncherClock
                  format={settings.clockFormat}
                  isPageVisible={isPageVisible}
                  className="font-display text-3xl font-light tracking-tight text-white tabular-nums sm:text-5xl"
                />
              )}
              <button
                type="button"
                onClick={enterAmbientMode}
                aria-label="Enter Ambient artwork view"
                className={`${
                  settings.showClock ? 'mt-1.5' : ''
                } inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2 text-xs text-white/65 transition-colors hover:bg-white/10 hover:text-white/95`}
              >
                <ChevronUp size={14} aria-hidden="true" />
                <span>Ambient view</span>
              </button>
            </div>

            <WeatherWidget
              weather={weather}
              onOpenDetail={() => {
                setWeatherFocus(getInitialWeatherDrawerFocus(weather));
                setScreen('weather');
              }}
            />
          </header>

          {showRebootReminderBanner && (
            <div
              role="region"
              aria-label="Weekly reboot reminder"
              aria-live="polite"
              className="relative z-20 mt-2 flex w-full max-w-[min(36rem,calc(100vw-2.5rem))] flex-wrap items-center justify-between gap-3 self-center rounded-2xl border border-white/15 bg-[#0E1117]/88 px-4 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md transition-opacity duration-200 sm:absolute sm:top-7 sm:left-1/2 sm:mt-0 sm:w-auto sm:flex-nowrap sm:-translate-x-1/2"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <RotateCcw size={16} className="shrink-0 text-white/80" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">
                    Weekly reboot reminder
                    <span className="text-white/45"> · </span>
                    <span className="text-white/75">
                      {getRebootReminderDayLabel(cleanupConfig.rebootReminderDay)}
                    </span>
                  </div>
                  <div className="truncate text-xs text-white/55">
                    Restart your TV to keep it running smoothly.
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  data-tv-focus={rebootBannerFocus === 'now' ? 'true' : undefined}
                  onFocus={() => setRebootBannerFocus('now')}
                  onClick={() => void handleRebootReminderNow()}
                  className={`inline-flex min-h-[34px] items-center justify-center rounded-xl bg-white px-4 text-xs font-semibold whitespace-nowrap text-[#07080A] transition-transform duration-150 hover:bg-white/90 ${
                    rebootBannerFocus === 'now'
                      ? 'scale-[1.03] ring-2 ring-white ring-offset-2 ring-offset-[#0E1117]'
                      : ''
                  }`}
                >
                  Now
                </button>
                <button
                  type="button"
                  data-tv-focus={rebootBannerFocus === 'later' ? 'true' : undefined}
                  onFocus={() => setRebootBannerFocus('later')}
                  onClick={handleRebootReminderLater}
                  className={`inline-flex min-h-[34px] items-center justify-center rounded-xl border border-white/20 bg-white/10 px-4 text-xs font-medium whitespace-nowrap text-white transition-transform duration-150 hover:bg-white/20 ${
                    rebootBannerFocus === 'later'
                      ? 'scale-[1.03] ring-2 ring-white ring-offset-2 ring-offset-[#0E1117]'
                      : ''
                  }`}
                >
                  Later
                </button>
              </div>
            </div>
          )}

          {/* Bottom Dock: Centered dynamic Home Row (1 to max capacity, shrinking past 5) */}
          <footer className="flex w-full flex-col items-center">
            <div
              ref={dockRef}
              className={`relative overflow-visible ${dockLayout.containerClass}`}
            >
              {webviewVisible && isPageVisible && (
                <FerrofluidAura
                  containerRef={dockRef}
                  activeKey={activeHomeKey}
                  getElementByKey={getDockTileEl}
                  intensity={settings.ferrofluidIntensity}
                  animationQuality={animationQuality}
                  borderRadius={12}
                  variant="tile"
                  liteMode={useLiteMode}
                />
              )}

              {pinnedApps.map((app, idx) => (
                <AppTile
                  key={app.id}
                  app={app}
                  compact
                  className={dockLayout.slotClass}
                  innerWidthClass={dockLayout.innerTileWidthClass}
                  shrunkLabel={dockLayout.isShrunk}
                  isFocused={homeFocusIndex === idx}
                  onFocus={() => setHomeFocusIndex(idx)}
                  onSelect={() => handleLaunchApp(app)}
                  onLongPress={() => openAppActionModal(app.id, 'default', true)}
                  tileRef={(el) => {
                    dockTileRefs.current[app.id] = el;
                  }}
                />
              ))}
            </div>

            {/* Bottom gap: Quick Settings chevron (left) & Down chevron (center) placed inside the bottom margin */}
            <div className="grid h-10 w-full grid-cols-3 items-center sm:h-14">
              <div className="flex justify-start">
                <button
                  type="button"
                  onClick={() => {
                    setQsFocusIndex(0);
                    setScreen('quick-settings');
                  }}
                  aria-label="Open Quick Settings"
                  className="group flex h-9 items-center justify-center gap-1 rounded-full px-2 text-white/70 transition-all hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 active:scale-95 sm:h-11 sm:px-2.5"
                >
                  <ChevronLeft
                    size={16}
                    className="transition-transform group-hover:-translate-x-0.5"
                    aria-hidden="true"
                  />
                  <Settings size={19} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerFocusIndex(
                      getDrawerMiddleRowIndex(sortedApps.length, effectiveHomeCount, getDrawerCols())
                    );
                    setScreen('apps-drawer');
                  }}
                  aria-label="Open all apps drawer"
                  className="flex h-9 min-w-[76px] items-center justify-center rounded-full text-white/80 transition-all hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 active:scale-95 sm:h-11 sm:min-w-[84px]"
                >
                  <ChevronDown size={24} />
                </button>
              </div>

              <div aria-hidden="true" />
            </div>
          </footer>
        </div>
      )}

      {/* SCREEN 2: AMBIENT BACKDROP VIEW ("Dpad up from Default view") */}
      {screen === 'ambient' && (
        <div className="relative z-10 h-full w-full">
          <AmbientView
            wallpaper={activeWallpaper}
            revealSignal={ambientRevealSignal}
            uiHideDelaySec={settings.ambientUiHideSec}
            onExitAmbient={exitAmbientMode}
            onPrevWallpaper={handlePrevWallpaper}
            onNextWallpaper={handleNextWallpaper}
            onOpenQrDetail={() => setModal({ type: 'qr-detail' })}
          />
        </div>
      )}

      {/* SCREEN 3: ALL APPS DRAWER ("Dpad down from default view") */}
      {screen === 'apps-drawer' && (
        <div className="relative z-20 h-full w-full">
          <AppsDrawer
            apps={sortedApps}
            homeAppCount={effectiveHomeCount}
            maxHomeApps={maxHomeApps}
            focusedIndex={drawerFocusIndex}
            isEditingPositions={isEditingPositions}
            movingAppId={movingAppId}
            editCursor={editCursor}
            moveBlockedReason={moveBlockedReason}
            sortMode={settings.drawerSortMode}
            showClock={settings.showClock}
            clockFormat={settings.clockFormat}
            isPageVisible={isPageVisible}
            weather={weather}
            ferrofluidIntensity={settings.ferrofluidIntensity}
            animationQuality={animationQuality}
            liteMode={useLiteMode}
            onFocusIndex={setDrawerFocusIndex}
            onSelectApp={(app, idx) => {
              if (isEditingPositions) {
                startGrabApp(app.id, idx);
              } else {
                handleLaunchApp(app);
              }
            }}
            onLongPressApp={(app) => openAppActionModal(app.id, 'drawer', true)}
            onSelectTargetSlot={(target) => commitPlacementAtTarget(target)}
            onFocusTargetSlot={(target) => {
              setEditCursor(target);
              if (target.index < sortedApps.length) {
                setDrawerFocusIndex(target.index);
              }
            }}
            onMoveAcrossDivider={handleMoveAcrossDivider}
            onDoneEditing={exitEditPositionMode}
            onOpenSortDrawer={() => setSortDrawerOpen(true)}
            onOpenArcade={openArcadeIfEnabled}
            arcadeEnabled={arcadeEnabled}
            onRowWidthChange={setHomeRowWidth}
            onOpenWeatherDetail={() => {
              setSortDrawerOpen(false);
              exitEditPositionMode();
              setWeatherFocus(getInitialWeatherDrawerFocus(weather));
              setScreen('weather');
            }}
            onBackHome={() => {
              setSortDrawerOpen(false);
              exitEditPositionMode();
              setScreen('default');
            }}
          />
        </div>
      )}

      <AppSortDrawer
        ref={appSortDrawerRef}
        isOpen={screen === 'apps-drawer' && sortDrawerOpen && !modal}
        sortMode={settings.drawerSortMode}
        ferrofluidIntensity={settings.ferrofluidIntensity}
        animationQuality={animationQuality}
        liteMode={useLiteMode}
        justSavedDefault={justSavedDefault}
        onSelectSortMode={(mode) => {
          setSettings((s) => ({ ...s, drawerSortMode: mode }));
          setJustSavedDefault(false);
          setSortDrawerOpen(false);
        }}
        onSaveCurrentAsDefault={handleSaveCurrentOrderAsDefault}
        onClose={() => setSortDrawerOpen(false)}
      />

      {screen === 'apps-drawer' && arcadeEnabled && snakeArcadeOpen && !modal && (
        <React.Suspense
          fallback={
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Loading Arcade"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xl sm:p-5"
            >
              <div className="tv-surface rounded-3xl border border-white/15 bg-[#0A0D13]/95 px-6 py-5 text-sm font-medium text-white/80 shadow-2xl">
                Loading Arcade…
              </div>
            </div>
          }
        >
          <LazyArcadeOverlay
            ref={snakeArcadeRef}
            isOpen={true}
            onClose={() => setSnakeArcadeOpen(false)}
          />
        </React.Suspense>
      )}

      {/* SCREEN 4: QUICK SETTINGS SLIDE-OUT DRAWER ("Dpad left to Quick Settings") */}
      <QuickSettingsDrawer
        ref={quickSettingsRef}
        isOpen={screen === 'quick-settings'}
        hasModalOverlay={modal !== null}
        focusedIndex={qsFocusIndex}
        onFocusIndex={setQsFocusIndex}
        settings={settings}
        weather={weather}
        isNativeAndroid={isNativeAndroid}
        tvInputs={tvInputs}
        inputsLoading={inputsLoading}
        onExpandInputs={() => void refreshNativeTvInputs()}
        onSelectTvInput={(inp) => void handleSelectTvInput(inp)}
        onOpenInputSettings={() => void handleOpenInputSettings()}
        btPermissionRequired={btPermissionRequired}
        btLoading={btLoading}
        onExpandBluetooth={() => void refreshNativeBluetooth()}
        onToggleBluetoothRadio={() => void handleToggleBluetoothRadio()}
        onToggleBluetoothDevice={(device) => void handleToggleBluetoothDevice(device)}
        onOpenBluetoothSettings={() => void handleOpenBluetoothSettings()}
        onRequestBluetoothPermission={() => void handleRequestBluetoothPermission()}
        wifiStatus={effectiveWifiStatus}
        wifiLoading={wifiLoading}
        onExpandWifi={() => void refreshNativeWifi()}
        onRefreshWifi={() => void refreshNativeWifi()}
        onRequestWifiPermission={() => void handleRequestWifiPermission()}
        onConnectWifi={() => void handleOpenWifiSettings()}
        onOpenWifiQrModal={() => setModal({ type: 'wifi-qr' })}
        onUpdateSettings={(patch) => {
          if (patch.showTouchRemote) setTouchRemoteSuppressed(false);
          setSettings((s) => ({ ...s, ...patch }));
        }}
        onToggleWeather={() =>
          setWeather((w) => ({ ...w, enabled: !w.enabled }))
        }
        onOpenFullSettings={(tab = 'display') =>
          setModal({ type: 'full-settings', tab })
        }
        onOpenSystemSettings={() => void handleOpenSystemSettings()}
        onOpenAlbumPicker={() => setModal({ type: 'album-picker' })}
        onNextWallpaper={handleNextWallpaper}
        onClose={() => setScreen('default')}
        liteMode={useLiteMode}
      />

      {/* SCREEN 5: WEATHER SLIDE-OUT DRAWER ("Dpad right past last app") */}
      <WeatherDrawer
        isOpen={screen === 'weather'}
        weather={weather}
        syncBackgroundToWeather={settings.syncBackgroundToWeather}
        focus={weatherFocus}
        onFocusChange={(next) =>
          setWeatherFocus((prev) =>
            prev.section === next.section && prev.index === next.index ? prev : next
          )
        }
        activateSignal={weatherActivateSignal}
        onUseGps={() => setWeather((w) => ({ ...w, locationMode: 'gps' }))}
        onSelectManualCity={(city) =>
          setWeather((w) => ({
            ...w,
            locationMode: 'manual',
            manualCity: city,
            activeLocationLabel: city.name,
          }))
        }
        onToggleEnabled={() =>
          setWeather((w) => ({ ...w, enabled: !w.enabled }))
        }
        onToggleSyncBackground={() =>
          setSettings((s) => ({
            ...s,
            syncBackgroundToWeather: !s.syncBackgroundToWeather,
          }))
        }
        onRefresh={() =>
          void refreshWeather(weather.locationMode, weather.manualCity)
        }
        onClose={() => setScreen('default')}
        liteMode={useLiteMode}
      />

      {/* Optional On-Screen Touch D-Pad Remote (auto-hides on hardware D-pad input) */}
      <TouchRemote
        visible={settings.showTouchRemote && !touchRemoteSuppressed}
        onDirection={dispatchDirectionDebounced}
        onOkTap={handleOkTap}
        onOkLongPress={handleOkLongPress}
        onBack={handleBack}
        onHome={handleGoHome}
        onHide={() => setSettings((s) => ({ ...s, showTouchRemote: false }))}
      />

      {/* App Launch / System Settings Toast Banner */}
      {launchToast && (
        <div
          role="status"
          className="fixed top-6 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center gap-3 rounded-2xl border border-white/20 bg-[#10141E]/90 px-5 py-3 text-sm text-white shadow-2xl backdrop-blur-xl sm:text-base"
        >
          <span>{launchToast.title}</span>
          <span className="text-xs text-white/60 sm:text-sm">{launchToast.detail}</span>
        </div>
      )}

      {/* Modals */}
      {modal?.type === 'app-action' && modalApp && (
        <AppActionModal
          ref={appActionRef}
          app={modalApp}
          from={modal.from}
          canUninstall={isNativeAndroid || apps.length > MIN_HOME_APP_COUNT}
          isNativeAndroid={isNativeAndroid}
          onLaunch={handleLaunchApp}
          onOpenInfo={(appId) => setModal({ type: 'app-info', appId })}
          onStartMove={(appId) => {
            const idx = sortedApps.findIndex((a) => a.id === appId);
            startGrabApp(appId, Math.max(0, idx));
            setModal(null);
            setScreen('apps-drawer');
          }}
          onUninstall={handleUninstallApp}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'app-info' && modalApp && (
        <SystemAppInfoModal
          ref={systemAppInfoRef}
          app={modalApp}
          canUninstall={isNativeAndroid || apps.length > MIN_HOME_APP_COUNT}
          isNativeAndroid={isNativeAndroid}
          onLaunch={handleLaunchApp}
          onClearCache={handleClearCache}
          onOpenNativeDetails={
            isNativeAndroid
              ? (pkg) => {
                  setModal(null);
                  void openNativeAppDetails(pkg);
                }
              : undefined
          }
          onUninstall={handleUninstallApp}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'album-picker' && (
        <AlbumPickerModal
          ref={albumPickerRef}
          curatedWallpapers={visibleCuratedWallpapers}
          localWallpapers={localWallpapers}
          customUrlWallpapers={customUrlWallpapers}
          activeWallpaperId={activeWallpaper.id}
          activeWeatherTag={activeWeatherTag}
          weatherTagsMap={settings.wallpaperWeatherTags}
          activePoolCount={activeSlideshowPool.length}
          refreshingCatalog={refreshingCatalog}
          removedCuratedCount={restorableWallpapers.length}
          restorableWallpapers={restorableWallpapers}
          lockedWallpaperIds={settings.lockedWallpaperIds}
          isNativeAndroid={isNativeAndroid}
          onToggleLockWallpaper={(id) =>
            setSettings((s) => ({
              ...s,
              lockedWallpaperIds: s.lockedWallpaperIds.includes(id)
                ? s.lockedWallpaperIds.filter((x) => x !== id)
                : [...s.lockedWallpaperIds, id],
            }))
          }
          onPurgeOldestWallpapers={(category) => {
            const lockedSet = new Set(settings.lockedWallpaperIds);
            const candidates = visibleCuratedWallpapers.filter((w) => {
              if (w.sourceType !== 'curated') return false;
              if (w.id === activeWallpaper.id) return false;
              if (lockedSet.has(w.id)) return false;
              if (category && w.category !== category) return false;
              return true;
            });
            const toPurge = candidates.slice(0, 25);
            if (toPurge.length > 0) {
              const builtinIds = toPurge
                .filter((w) => isBuiltinCuratedWallpaperId(w.id))
                .map((w) => w.id);
              const remoteItems = toPurge.filter(
                (w) => !isBuiltinCuratedWallpaperId(w.id)
              );
              if (builtinIds.length > 0) {
                const builtinSet = new Set(builtinIds);
                setSettings((s) => ({
                  ...s,
                  hiddenWallpaperIds: Array.from(
                    new Set([...s.hiddenWallpaperIds, ...builtinIds])
                  ),
                  dismissedRestoreIds: (s.dismissedRestoreIds ?? []).filter(
                    (id) => !builtinSet.has(id)
                  ),
                }));
              }
              if (remoteItems.length > 0) {
                const updatedCatalog = purgeRemoteCatalogItems(remoteItems);
                setCuratedWallpapers(updatedCatalog);
                setPurgedRemoteItems(getPurgedRemoteCatalogItems());
              }
            }
            void clearDeviceImageCaches();
          }}
          onToggleImageWeatherTag={handleToggleImageWeatherTag}
          onRefreshCatalog={handleRefreshCatalog}
          onRestoreSelectedWallpapers={(idsToRestore) => {
            if (idsToRestore.length === 0) return;
            const restoreSet = new Set(idsToRestore);
            setSettings((s) => ({
              ...s,
              hiddenWallpaperIds: s.hiddenWallpaperIds.filter(
                (id) => !restoreSet.has(id)
              ),
              dismissedRestoreIds: (s.dismissedRestoreIds ?? []).filter(
                (id) => !restoreSet.has(id)
              ),
            }));
            const remoteIds = idsToRestore.filter(
              (id) => !isBuiltinCuratedWallpaperId(id)
            );
            if (remoteIds.length > 0) {
              const updatedCatalog = restoreSelectedRemoteCatalogItems(remoteIds);
              setCuratedWallpapers(updatedCatalog);
              setPurgedRemoteItems(getPurgedRemoteCatalogItems());
            }
          }}
          onClearUntickedRestorable={(untickedIds) => {
            if (untickedIds.length === 0) return;
            const builtinUnticked = untickedIds.filter((id) =>
              hiddenWallpaperSet.has(id)
            );
            const remoteUnticked = untickedIds.filter(
              (id) => !isBuiltinCuratedWallpaperId(id)
            );
            if (builtinUnticked.length > 0) {
              setSettings((s) => ({
                ...s,
                dismissedRestoreIds: Array.from(
                  new Set([...(s.dismissedRestoreIds ?? []), ...builtinUnticked])
                ),
              }));
            }
            if (remoteUnticked.length > 0) {
              removePurgedRemoteCatalogItems(remoteUnticked);
              setPurgedRemoteItems(getPurgedRemoteCatalogItems());
            }
          }}
          onSelectWallpaper={selectMainWallpaper}
          onUploadFiles={async (files, meta?: LocalAlbumUploadMeta): Promise<WallpaperItem[]> => {
            const added = await saveLocalAlbumFiles(files, meta);
            if (added.length > 0) {
              setLocalWallpapers((prev) => [...prev, ...added]);
              setSettings((s) => {
                const nextCustom = { ...s.customAlbumPools };
                let hasUntagged = false;
                for (const item of added) {
                  const key = getAlbumPoolKey(item.album);
                  if (key) {
                    nextCustom[key] = nextCustom[key] ?? true;
                  } else {
                    hasUntagged = true;
                  }
                }
                return {
                  ...s,
                  customAlbumPools: nextCustom,
                  slideshowPools: hasUntagged
                    ? { ...s.slideshowPools, 'local-album': true }
                    : s.slideshowPools,
                };
              });
              selectMainWallpaper(added[0].id);
            }
            return added;
          }}
          onFolderSyncComplete={(result: FolderSyncResult) => {
            if (result.addedItems.length === 0 && result.updatedItems.length === 0) {
              return;
            }
            const updatedById = new Map(result.updatedItems.map((item) => [item.id, item]));
            setLocalWallpapers((prev) => {
              const next = prev.map((item) => updatedById.get(item.id) ?? item);
              const existingIds = new Set(next.map((item) => item.id));
              for (const added of result.addedItems) {
                if (!existingIds.has(added.id)) {
                  next.push(added);
                  existingIds.add(added.id);
                }
              }
              return next;
            });
            setSettings((s) => {
              const nextCustom = { ...s.customAlbumPools };
              let hasUntagged = false;
              for (const item of [...result.addedItems, ...result.updatedItems]) {
                const key = getAlbumPoolKey(item.album);
                if (key) {
                  nextCustom[key] = nextCustom[key] ?? true;
                } else {
                  hasUntagged = true;
                }
              }
              return {
                ...s,
                customAlbumPools: nextCustom,
                slideshowPools: hasUntagged
                  ? { ...s.slideshowPools, 'local-album': true }
                  : s.slideshowPools,
              };
            });
            if (result.addedItems.length > 0) {
              selectMainWallpaper(result.addedItems[0].id);
            }
          }}
          onDeleteLocalPhoto={(id) => handleDeleteLocalPhoto(id)}
          onHideCuratedWallpaper={(id) => handleHideCuratedWallpaper(id)}
          onHideCuratedWallpapersBatch={handleHideCuratedWallpapersBatch}
          onClearLocalAlbum={async () => {
            await clearLocalAlbumPhotos();
            setLocalWallpapers([]);
          }}
          onAddCustomUrl={(url, title, creator, album) => {
            if (!isSafeHttpUrl(url) || isPolyHavenSphereRenderUrl(url)) return;
            const cleanTitle = sanitizeWallpaperText(title, 80) || 'Custom Backdrop';
            const cleanCreator = sanitizeWallpaperText(creator, 64) || 'Web Image';
            const cleanAlbum = normalizeAlbumName(album);
            const albumKey = getAlbumPoolKey(cleanAlbum);
            const item: WallpaperItem = {
              id: `url-${Date.now()}`,
              title: cleanTitle,
              creator: cleanCreator,
              ...(cleanAlbum ? { album: cleanAlbum } : {}),
              sourceUrl: url,
              imageUrl: url,
              sourceType: 'custom-urls',
              weatherTags: ['none'],
            };
            setCustomUrlWallpapers((prev) => [...prev, item]);
            setSettings((s) => ({
              ...s,
              customAlbumPools: albumKey
                ? {
                    ...s.customAlbumPools,
                    [albumKey]: s.customAlbumPools[albumKey] ?? true,
                  }
                : s.customAlbumPools,
              slideshowPools: albumKey
                ? s.slideshowPools
                : { ...s.slideshowPools, 'custom-urls': true },
            }));
            selectMainWallpaper(item.id);
          }}
          onAddCustomUrlBatch={(items, album, weatherTags) => {
            if (!Array.isArray(items) || items.length === 0) return;
            const cleanAlbum = normalizeAlbumName(album);
            const albumKey = getAlbumPoolKey(cleanAlbum);
            const specificTags = (weatherTags ?? []).filter((t) => t !== 'none');
            const finalTags: WeatherTag[] = specificTags.length > 0 ? specificTags : ['none'];
            const existingUrls = new Set(customUrlWallpapers.map((w) => w.imageUrl));
            const baseStamp = Date.now();
            const created: WallpaperItem[] = [];
            const pendingPanoramas: Array<{
              slug: string;
              rawUrl: string;
              sourceUrl: string;
              title: string;
              creator: string;
              description?: string;
              latitude?: number;
              longitude?: number;
              takenAt?: string;
              idx: number;
            }> = [];

            items.forEach((entry, idx) => {
              const rawUrl = (entry.url || '').trim();
              if (!rawUrl || isPolyHavenSphereRenderUrl(rawUrl)) return;
              const cleanTitle = sanitizeWallpaperText(entry.title, 80) || 'Custom Backdrop';
              const baseCreator = sanitizeWallpaperText(entry.creator, 64) || 'Web Image';
              const lic = sanitizeWallpaperText(entry.licenseLabel, 24);
              const creatorWithLic =
                lic && !baseCreator.toLowerCase().includes(lic.toLowerCase())
                  ? sanitizeWallpaperText(`${baseCreator} · ${lic}`, 64) || baseCreator
                  : baseCreator;
              const safeSource =
                entry.sourceUrl && isSafeHttpUrl(entry.sourceUrl)
                  ? entry.sourceUrl
                  : isSafeHttpUrl(rawUrl)
                  ? rawUrl
                  : '';
              const cleanDesc = sanitizeWallpaperText(entry.description, 320);
              const cleanTakenAt = sanitizeWallpaperText(entry.takenAt, 40);
              const hasCoords =
                typeof entry.latitude === 'number' &&
                Number.isFinite(entry.latitude) &&
                typeof entry.longitude === 'number' &&
                Number.isFinite(entry.longitude);

              if (isPolyHavenTonemappedUrl(rawUrl)) {
                const slug = extractPolyHavenSlug(rawUrl, safeSource);
                if (!slug) return;
                const cropRef = makePolyHavenCropRef(slug);
                if (existingUrls.has(cropRef)) return;
                existingUrls.add(cropRef);
                pendingPanoramas.push({
                  slug,
                  rawUrl,
                  sourceUrl: safeSource || `https://polyhaven.com/a/${encodeURIComponent(slug)}`,
                  title: cleanTitle,
                  creator: creatorWithLic,
                  ...(cleanDesc ? { description: cleanDesc } : {}),
                  ...(hasCoords ? { latitude: entry.latitude, longitude: entry.longitude } : {}),
                  ...(cleanTakenAt ? { takenAt: cleanTakenAt } : {}),
                  idx,
                });
                return;
              }

              if ((!isSafeHttpUrl(rawUrl) && !isPolyHavenCropRef(rawUrl)) || existingUrls.has(rawUrl)) {
                return;
              }
              existingUrls.add(rawUrl);
              created.push({
                id: `url-${baseStamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                title: cleanTitle,
                creator: creatorWithLic,
                ...(cleanAlbum ? { album: cleanAlbum } : {}),
                sourceUrl: safeSource,
                imageUrl: rawUrl,
                sourceType: 'custom-urls',
                weatherTags: finalTags,
                ...(cleanDesc ? { description: cleanDesc } : {}),
                ...(hasCoords ? { latitude: entry.latitude, longitude: entry.longitude } : {}),
                ...(cleanTakenAt ? { takenAt: cleanTakenAt } : {}),
              });
            });

            if (created.length > 0) {
              setCustomUrlWallpapers((prev) => [...prev, ...created]);
              setSettings((s) => {
                const nextWeatherMap = { ...s.wallpaperWeatherTags };
                if (specificTags.length > 0) {
                  for (const item of created) {
                    nextWeatherMap[item.id] = finalTags;
                  }
                }
                return {
                  ...s,
                  wallpaperWeatherTags: nextWeatherMap,
                  customAlbumPools: albumKey
                    ? {
                        ...s.customAlbumPools,
                        [albumKey]: s.customAlbumPools[albumKey] ?? true,
                      }
                    : s.customAlbumPools,
                  slideshowPools: albumKey
                    ? s.slideshowPools
                    : { ...s.slideshowPools, 'custom-urls': true },
                };
              });
              selectMainWallpaper(created[0].id);
            }

            if (pendingPanoramas.length > 0) {
              void (async () => {
                const resolvedItems: WallpaperItem[] = [];
                for (let i = 0; i < pendingPanoramas.length; i += 2) {
                  const slice = pendingPanoramas.slice(i, i + 2);
                  const batchOut = await Promise.all(
                    slice.map(async (p) => {
                      const cropRef = await ensurePolyHavenCropResolved(p.slug, p.rawUrl);
                      if (!cropRef) return null;
                      const item: WallpaperItem = {
                        id: `url-${baseStamp}-${p.idx}-${Math.random().toString(36).slice(2, 6)}`,
                        title: p.title,
                        creator: p.creator,
                        ...(cleanAlbum ? { album: cleanAlbum } : {}),
                        sourceUrl: p.sourceUrl,
                        imageUrl: cropRef,
                        sourceType: 'custom-urls',
                        weatherTags: finalTags,
                        ...(p.description ? { description: p.description } : {}),
                        ...(typeof p.latitude === 'number' && typeof p.longitude === 'number'
                          ? { latitude: p.latitude, longitude: p.longitude }
                          : {}),
                        ...(p.takenAt ? { takenAt: p.takenAt } : {}),
                      };
                      return item;
                    })
                  );
                  for (const item of batchOut) {
                    if (item) resolvedItems.push(item);
                  }
                }
                if (resolvedItems.length === 0) return;
                setCustomUrlWallpapers((prev) => {
                  const urls = new Set(prev.map((w) => w.imageUrl));
                  const fresh = resolvedItems.filter((w) => !urls.has(w.imageUrl));
                  return fresh.length > 0 ? [...prev, ...fresh] : prev;
                });
                setSettings((s) => {
                  const nextWeatherMap = { ...s.wallpaperWeatherTags };
                  if (specificTags.length > 0) {
                    for (const item of resolvedItems) {
                      nextWeatherMap[item.id] = finalTags;
                    }
                  }
                  return {
                    ...s,
                    wallpaperWeatherTags: nextWeatherMap,
                    customAlbumPools: albumKey
                      ? {
                          ...s.customAlbumPools,
                          [albumKey]: s.customAlbumPools[albumKey] ?? true,
                        }
                      : s.customAlbumPools,
                    slideshowPools: albumKey
                      ? s.slideshowPools
                      : { ...s.slideshowPools, 'custom-urls': true },
                  };
                });
                if (created.length === 0) {
                  selectMainWallpaper(resolvedItems[0].id);
                }
              })();
            }
          }}
          onRemoveCustomUrl={(id) => handleRemoveCustomUrl(id)}
          onUpdateWallpaperMeta={(id, title, creator, album, extra?: LocalPhotoExtraMeta) => {
            const cleanTitle = sanitizeWallpaperText(title, 80);
            const cleanCreator = sanitizeWallpaperText(creator, 64);
            const cleanAlbum = normalizeAlbumName(album);
            const nextAlbumKey = getAlbumPoolKey(cleanAlbum);

            setLocalWallpapers((prev) => {
              if (!prev.some((w) => w.id === id)) return prev;
              const nextTitle = cleanTitle || 'Local Album Photo';
              const nextCreator = cleanCreator || 'Device Album';
              void updateLocalAlbumMetadata(id, nextTitle, nextCreator, cleanAlbum, extra);
              return prev.map((w) => {
                if (w.id !== id) return w;
                const updated: WallpaperItem = { ...w, title: nextTitle, creator: nextCreator };
                if (cleanAlbum) {
                  updated.album = cleanAlbum;
                } else {
                  delete updated.album;
                }
                if (extra) {
                  if (extra.description !== undefined) {
                    const cleanDesc = sanitizeWallpaperText(extra.description, 320);
                    if (cleanDesc) updated.description = cleanDesc;
                    else delete updated.description;
                  }
                  if (extra.locationLabel !== undefined) {
                    const cleanLoc = sanitizeWallpaperText(extra.locationLabel, 100);
                    if (cleanLoc) updated.locationLabel = cleanLoc;
                    else delete updated.locationLabel;
                  }
                  if (extra.latitude !== undefined || extra.longitude !== undefined) {
                    if (
                      typeof extra.latitude === 'number' &&
                      Number.isFinite(extra.latitude) &&
                      typeof extra.longitude === 'number' &&
                      Number.isFinite(extra.longitude)
                    ) {
                      updated.latitude = extra.latitude;
                      updated.longitude = extra.longitude;
                    } else {
                      delete updated.latitude;
                      delete updated.longitude;
                    }
                  }
                }
                return updated;
              });
            });
            setCustomUrlWallpapers((prev) =>
              prev.some((w) => w.id === id)
                ? prev.map((w) => {
                    if (w.id !== id) return w;
                    const updated: WallpaperItem = {
                      ...w,
                      title: cleanTitle || 'Custom Backdrop',
                      creator: cleanCreator || 'Web Image',
                    };
                    if (cleanAlbum) {
                      updated.album = cleanAlbum;
                    } else {
                      delete updated.album;
                    }
                    return updated;
                  })
                : prev
            );
            if (nextAlbumKey) {
              setSettings((s) =>
                s.customAlbumPools[nextAlbumKey] === undefined
                  ? {
                      ...s,
                      customAlbumPools: {
                        ...s.customAlbumPools,
                        [nextAlbumKey]: true,
                      },
                    }
                  : s
              );
            }
          }}
          qrManageSession={qrManageSession}
          initialEditItemId={modal.initialEditItemId}
          closeAfterTagEditor={Boolean(modal.returnToAmbient)}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'qr-detail' && (
        <QrDetailModal
          wallpaper={activeWallpaper}
          canDelete={allWallpapers.length > 1}
          onEditTags={(item) =>
            setModal({
              type: 'album-picker',
              initialEditItemId: item.id,
              returnToAmbient: true,
            })
          }
          onEditByPhone={(item) =>
            setModal({ type: 'qr-manage', initialEditItemId: item.id })
          }
          onDelete={handleDeleteWallpaperFromQr}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'qr-manage' && (
        <QrManageLibraryModal
          controller={qrManageSession}
          initialCategoryFilter="all"
          initialWeatherFilter="all"
          initialEditItemId={modal.initialEditItemId}
          initialEditItemTitle={
            modal.initialEditItemId
              ? allWallpapers.find((w) => w.id === modal.initialEditItemId)?.title
              : undefined
          }
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'wifi-qr' && (
        <WifiShareQrModal
          ref={wifiQrRef}
          detectedSsid={
            (effectiveWifiStatus.connected
              ? effectiveWifiStatus.network?.ssid
              : effectiveWifiStatus.strongestAvailable?.ssid) ||
            settings.wifiNetwork ||
            ''
          }
          detectedSecurity={
            (effectiveWifiStatus.connected
              ? effectiveWifiStatus.network?.securityType
              : effectiveWifiStatus.strongestAvailable?.securityType) || 'WPA'
          }
          connected={effectiveWifiStatus.connected}
          ipAddress={effectiveWifiStatus.network?.ipAddress}
          savedPasswords={settings.savedWifiPasswords}
          isNativeAndroid={isNativeAndroid}
          onSavePassword={(ssid, password) =>
            setSettings((s) => ({
              ...s,
              savedWifiPasswords: {
                ...s.savedWifiPasswords,
                [ssid]: password,
              },
            }))
          }
          onClearPassword={(ssid) =>
            setSettings((s) => {
              const next = { ...s.savedWifiPasswords };
              delete next[ssid];
              return { ...s, savedWifiPasswords: next };
            })
          }
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'full-settings' && (
        <FullSettingsModal
          ref={fullSettingsRef}
          tab={modal.tab}
          onTabChange={(nextTab) =>
            setModal((prev) =>
              prev?.type === 'full-settings' ? { ...prev, tab: nextTab } : prev
            )
          }
          settings={settings}
          weather={weather}
          apps={apps}
          activeWallpaper={activeWallpaper}
          pinnedWallpaper={pinnedWallpaper}
          curatedWallpapers={visibleCuratedWallpapers}
          localWallpapers={localWallpapers}
          customUrlWallpapers={customUrlWallpapers}
          activeWeatherTag={activeWeatherTag}
          activePoolCount={activeSlideshowPool.length}
          usedWeatherFallback={usedWeatherFallback}
          onUpdateSettings={(patch) => {
            if (patch.showTouchRemote) setTouchRemoteSuppressed(false);
            setSettings((s) => ({ ...s, ...patch }));
          }}
          onToggleWeather={() =>
            setWeather((w) => ({ ...w, enabled: !w.enabled }))
          }
          onOpenWeatherModal={() => {
            setModal(null);
            setWeatherFocus({
              section: weather.activeAlerts.length > 0 ? 'alert' : 'hourly',
              index: 0,
            });
            setScreen('weather');
          }}
          onOpenAlbumPicker={() => setModal({ type: 'album-picker' })}
          onToggleSlideshowPool={(poolKey: SlideshowPoolKey) =>
            setSettings((s) => ({
              ...s,
              slideshowPools: {
                ...s.slideshowPools,
                [poolKey]: !s.slideshowPools[poolKey],
              },
            }))
          }
          onToggleCustomAlbumPool={(albumKey: string) =>
            setSettings((s) => ({
              ...s,
              customAlbumPools: {
                ...s.customAlbumPools,
                [albumKey]: s.customAlbumPools[albumKey] === false,
              },
            }))
          }
          onSetAllSlideshowPools={(enabled, albumKeys) =>
            setSettings((s) => {
              const nextPools = { ...s.slideshowPools };
              (Object.keys(SLIDESHOW_POOL_LABELS) as SlideshowPoolKey[]).forEach((k) => {
                nextPools[k] = enabled;
              });
              const nextCustomAlbums = { ...s.customAlbumPools };
              albumKeys.forEach((ak) => {
                nextCustomAlbums[ak] = enabled;
              });
              return {
                ...s,
                slideshowPools: nextPools,
                customAlbumPools: nextCustomAlbums,
              };
            })
          }
          onToggleExcludedSource={(sourceId: WallpaperSourceId) =>
            setSettings((s) => {
              const current = s.excludedSources ?? [];
              const next = current.includes(sourceId)
                ? current.filter((id) => id !== sourceId)
                : [...current, sourceId];
              return { ...s, excludedSources: next };
            })
          }
          onClearExcludedSources={() =>
            setSettings((s) => ({ ...s, excludedSources: [] }))
          }
          onChangeSlideshowInterval={(sec) => {
            const normalized = sec <= 0 ? 0 : sec;
            setSettings((s) => ({
              ...s,
              slideshowIntervalSec: normalized,
              ...(normalized === 0 ? { pinnedWallpaperId: activeWallpaper.id } : {}),
            }));
          }}
          onOpenAppsEditMode={() => {
            setModal(null);
            setSortDrawerOpen(false);
            exitEditPositionMode();
            setScreen('apps-drawer');
          }}
          onRestoreDefaultApps={() => {
            setApps(DEFAULT_APPS);
            setSettings((s) => ({
              ...s,
              homeAppCount: DEFAULT_HOME_APP_COUNT,
              drawerSortMode: 'default',
            }));
            setHomeFocusIndex(0);
            setDrawerFocusIndex(0);
          }}
          isNativeAndroid={isNativeAndroid}
          nativeAppsError={nativeAppsError}
          nativeAppsLoading={nativeAppsLoading}
          onRefreshNativeApps={() => void refreshNativeApps(true)}
          arcadeEnabled={arcadeEnabled}
          onToggleArcadeEnabled={handleToggleArcadeEnabled}
          cleanupConfig={cleanupConfig}
          onUpdateCleanupConfig={handleUpdateCleanupConfig}
          lastCleanupResult={lastCleanupResult}
          cleanupRunning={cleanupRunning}
          cleanupNotice={cleanupNotice}
          onRunCleanupNow={handleRunCleanupNow}
          onClose={() => setModal(null)}
        />
      )}
    </main>
  );
}
