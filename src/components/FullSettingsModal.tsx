import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CheckCircle2,
  CloudSun,
  Download,
  ExternalLink,
  FileText,
  Gamepad2,
  GitBranch,
  Image as ImageIcon,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import {
  WEATHER_TAG_LABELS,
} from '../data/defaults';
import {
  AnimationQuality,
  AppItem,
  FerrofluidIntensity,
  LauncherSettings,
  SlideshowPoolKey,
  WallpaperItem,
  WallpaperSourceId,
  WeatherState,
  WeatherTag,
} from '../types/launcher';
import { WALLPAPER_SOURCES } from '../utils/wallpaperSource';
import {
  addNativeUpdateProgressListener,
  ApkUpdateProgressEvent,
  cancelNativeUpdateDownload,
  canNativeInstallUpdates,
  downloadAndInstallNativeUpdate,
  openNativeInstallPermissionSettings,
} from '../services/nativeApps';
import {
  getNativeHomeInterceptStatus,
  HomeInterceptStatus,
  openAndroidAccessibilitySettings,
  openAndroidOverlaySettings,
  setNativeHomeInterceptEnabled,
  setNativeWakeCoverEnabled,
} from '../services/systemSettings';
import { getEffectiveWeatherTags } from '../services/wallpaperCatalogService';
import {
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  isTextInputElement,
} from '../utils/tvTextInput';
import { testCustomCapFeed } from '../services/weatherService';
import {
  isSafeGithubReleaseAssetUrl,
  isSafeHttpsUrl,
  normalizeSafeHttpsFeedUrl,
  parseGithubRepoSlug,
} from '../utils/urlValidation';
import {
  resolveWallpaperThumbnailUrl,
  subscribeLocalPhotos,
  subscribePolyHavenCrops,
} from '../utils/albumStorage';
import {
  clearDiagnosticsEvents,
  DIAGNOSTICS_MAX_BYTES,
  DIAGNOSTICS_MAX_ENTRIES,
  DiagnosticsStatusSnapshot,
  getDiagnosticsStatusSnapshot,
  syncDiagnosticsEnabledToPlatform,
} from '../services/diagnosticsLog';
import { QrPasteModal } from './QrPasteModal';
import { TroubleshootingLogModal } from './TroubleshootingLogModal';
import {
  getCleanupTabNavigationRows,
  SmartCleanupTab,
} from './SmartCleanupTab';
import {
  SmartCleanupConfig,
  SmartCleanupResult,
} from '../services/smartCleanup';

import {
  computeSlideshowPoolSummary,
  getSlideshowTabNavigationRows,
  SlideshowSettingsTab,
} from './SlideshowSettingsTab';
import { StockAmbientInfoModal } from './StockAmbientInfoModal';

export type FullSettingsTab =
  | 'display'
  | 'weather'
  | 'albums'
  | 'slideshow'
  | 'apps'
  | 'cleanup'
  | 'github';

export interface FullSettingsHandle {
  moveFocus: (dir: 'up' | 'down' | 'left' | 'right') => boolean;
  activateFocused: () => boolean;
}

interface FullSettingsModalProps {
  tab: FullSettingsTab;
  onTabChange: (tab: FullSettingsTab) => void;
  settings: LauncherSettings;
  weather: WeatherState;
  apps: AppItem[];
  activeWallpaper: WallpaperItem;
  pinnedWallpaper?: WallpaperItem | null;
  curatedWallpapers: WallpaperItem[];
  localWallpapers: WallpaperItem[];
  customUrlWallpapers: WallpaperItem[];
  activeWeatherTag: WeatherTag | null;
  activePoolCount: number;
  usedWeatherFallback: boolean;
  onUpdateSettings: (patch: Partial<LauncherSettings>) => void;
  onToggleWeather: () => void;
  onOpenWeatherModal: () => void;
  onOpenAlbumPicker: () => void;
  onToggleSlideshowPool: (poolKey: SlideshowPoolKey) => void;
  onToggleCustomAlbumPool: (albumKey: string) => void;
  onSetAllSlideshowPools: (enabled: boolean, albumKeys: string[]) => void;
  onToggleExcludedSource: (sourceId: WallpaperSourceId) => void;
  onClearExcludedSources: () => void;
  onChangeSlideshowInterval: (sec: number) => void;
  onOpenAppsEditMode: () => void;
  onRestoreDefaultApps: () => void;
  isNativeAndroid?: boolean;
  nativeAppsError?: string | null;
  nativeAppsLoading?: boolean;
  onRefreshNativeApps?: () => void;
  arcadeEnabled?: boolean;
  onToggleArcadeEnabled?: () => void;
  cleanupConfig: SmartCleanupConfig;
  onUpdateCleanupConfig: (next: SmartCleanupConfig) => void;
  lastCleanupResult: SmartCleanupResult | null;
  cleanupRunning: boolean;
  cleanupNotice: string | null;
  onRunCleanupNow: () => void;
  onClose: () => void;
}

type UpdateChannel = 'stable' | 'beta';

const UPDATE_CHANNEL_STORAGE_KEY = 'ambient_tv_update_channel';

function readStoredUpdateChannel(): UpdateChannel {
  try {
    if (typeof window === 'undefined') return 'stable';
    const raw = window.localStorage.getItem(UPDATE_CHANNEL_STORAGE_KEY);
    return raw === 'beta' ? 'beta' : 'stable';
  } catch {
    return 'stable';
  }
}

function writeStoredUpdateChannel(channel: UpdateChannel): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(UPDATE_CHANNEL_STORAGE_KEY, channel);
  } catch {
    // Ignore storage quota/privacy errors
  }
}

interface GithubReleaseInfo {
  tagName: string;
  version: string;
  title: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  apkUrl: string | null;
  apkName: string | null;
  apkSizeBytes?: number;
  isPrerelease: boolean;
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parseSemver(raw: string): {
  core: [number, number, number];
  prerelease: string[];
} {
  const withoutBuild = raw.trim().replace(/^v/i, '').split('+')[0];
  const dashIndex = withoutBuild.indexOf('-');
  const corePart = dashIndex >= 0 ? withoutBuild.slice(0, dashIndex) : withoutBuild;
  const prePart = dashIndex >= 0 ? withoutBuild.slice(dashIndex + 1) : '';
  const nums = corePart.split('.').map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  const prerelease = prePart
    ? prePart.split('.').filter((segment) => segment.length > 0)
    : [];
  return {
    core: [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0],
    prerelease,
  };
}

function compareSemver(a: string, b: string): number {
  const parsedA = parseSemver(a);
  const parsedB = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (parsedA.core[i] !== parsedB.core[i]) {
      return parsedA.core[i] - parsedB.core[i];
    }
  }
  const preA = parsedA.prerelease;
  const preB = parsedB.prerelease;
  if (preA.length === 0 && preB.length === 0) return 0;
  if (preA.length === 0) return 1;
  if (preB.length === 0) return -1;

  const maxLen = Math.max(preA.length, preB.length);
  for (let i = 0; i < maxLen; i += 1) {
    const idA = preA[i];
    const idB = preB[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    if (idA === idB) continue;
    const aIsNum = /^\d+$/.test(idA);
    const bIsNum = /^\d+$/.test(idB);
    if (aIsNum && bIsNum) {
      return Number.parseInt(idA, 10) - Number.parseInt(idB, 10);
    }
    if (aIsNum) return -1;
    if (bIsNum) return 1;
    return idA.localeCompare(idB);
  }
  return 0;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatReleaseDisplayTitle(title: string, tagName: string): string | null {
  let cleaned = title.trim();
  if (!cleaned) return null;

  const escapedTag = escapeRegExp(tagName.trim());
  const bareVer = escapeRegExp(tagName.trim().replace(/^v/i, ''));

  // Strip redundant app name + tag prefix when already shown in the status header above
  if (escapedTag) {
    cleaned = cleaned.replace(
      new RegExp(
        `^(?:Ambient TV Launcher\\s+)?(?:${escapedTag}|v?${bareVer})(?:\\s*[—–:\\-]\\s*|\\s*$)`,
        'i'
      ),
      ''
    );
  }
  cleaned = cleaned.replace(/^Ambient TV Launcher(?:\s*[—–:\-]\s*|\s*$)/i, '').trim();

  return cleaned.length > 0 ? cleaned : null;
}

function renderInlineReleaseMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white/95">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px] text-white/90"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderFormattedReleaseNotes(
  notes: string,
  stripWorkflowFooter = false
): React.ReactNode {
  let normalized = notes.replace(/\r\n/g, '\n');
  if (stripWorkflowFooter) {
    normalized = normalized
      .replace(/\n*---+\s*\n+_Ambient TV Launcher[^\n]*_\s*$/i, '')
      .trim();
  }
  const lines = normalized.split('\n');
  const nodes: React.ReactNode[] = [];

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    if (/^([-*_]){3,}$/.test(trimmed)) {
      nodes.push(
        <div key={`hr-${idx}`} className="my-2 border-t border-white/10" />
      );
      return;
    }

    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      nodes.push(
        <div
          key={`h-${idx}`}
          className="pt-1 text-[11px] font-semibold tracking-wide text-white/85 uppercase"
        >
          {renderInlineReleaseMarkdown(headingMatch[1].trim())}
        </div>
      );
      return;
    }

    const bulletMatch = rawLine.match(/^(\s*)[-*•+]\s+(.+)$/);
    if (bulletMatch) {
      const isNested = bulletMatch[1].length >= 2;
      nodes.push(
        <div
          key={`li-${idx}`}
          className={`flex items-start gap-2 text-xs leading-relaxed text-white/75 ${
            isNested ? 'pl-3' : ''
          }`}
        >
          <span
            aria-hidden="true"
            className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-white/45"
          />
          <span className="min-w-0 flex-1">
            {renderInlineReleaseMarkdown(bulletMatch[2].trim())}
          </span>
        </div>
      );
      return;
    }

    const italicMetaMatch = trimmed.match(/^(?:_(.+)_|\*([^*]+)\*)$/);
    if (italicMetaMatch) {
      const inner = (italicMetaMatch[1] || italicMetaMatch[2] || '').trim();
      nodes.push(
        <p key={`meta-${idx}`} className="text-[11px] leading-relaxed text-white/50">
          {renderInlineReleaseMarkdown(inner)}
        </p>
      );
      return;
    }

    nodes.push(
      <p key={`p-${idx}`} className="text-xs leading-relaxed text-white/75">
        {renderInlineReleaseMarkdown(trimmed)}
      </p>
    );
  });

  if (nodes.length === 0) return null;
  return <div className="mt-2 space-y-1.5">{nodes}</div>;
}

const ANIMATION_QUALITY_STEPS: ReadonlyArray<AnimationQuality> = [
  'basic',
  'smooth',
  'polished',
  'fluid',
  'spotlight',
];

const ANIMATION_QUALITY_LABELS: Record<AnimationQuality, string> = {
  basic: 'Basic',
  smooth: 'Smooth',
  polished: 'Polished',
  fluid: 'Fluid',
  spotlight: 'Spotlight',
};

export const FullSettingsModal = forwardRef<
  FullSettingsHandle,
  FullSettingsModalProps
>(
  (
    {
      tab,
      onTabChange,
      settings,
      weather,
      apps,
      activeWallpaper,
      pinnedWallpaper = null,
      curatedWallpapers,
      localWallpapers,
      customUrlWallpapers,
      activeWeatherTag,
      activePoolCount,
      usedWeatherFallback,
      onUpdateSettings,
      onToggleWeather,
      onOpenWeatherModal,
      onOpenAlbumPicker,
      onToggleSlideshowPool,
      onToggleCustomAlbumPool,
      onSetAllSlideshowPools,
      onToggleExcludedSource,
      onClearExcludedSources,
      onChangeSlideshowInterval,
      onOpenAppsEditMode,
      onRestoreDefaultApps,
      isNativeAndroid = false,
      nativeAppsError = null,
      nativeAppsLoading = false,
      onRefreshNativeApps,
      arcadeEnabled = false,
      onToggleArcadeEnabled,
      cleanupConfig,
      onUpdateCleanupConfig,
      lastCleanupResult,
      cleanupRunning,
      cleanupNotice,
      onRunCleanupNow,
      onClose,
    },
    ref
  ) => {
    const installedVersion = import.meta.env.VITE_APP_VERSION || '0.0.1';
    const [, setCropRevision] = useState(0);
    useEffect(() => {
      const unsubCrops = subscribePolyHavenCrops(() => {
        setCropRevision((n) => n + 1);
      });
      const unsubLocal = subscribeLocalPhotos(() => {
        setCropRevision((n) => n + 1);
      });
      return () => {
        unsubCrops();
        unsubLocal();
      };
    }, []);

    const [focusedId, setFocusedId] = useState<string>(() => `fs-tab-${tab}`);
    const focusedIdRef = useRef<string>(focusedId);
    focusedIdRef.current = focusedId;
    const lastScrolledFocusRef = useRef<{ tab: FullSettingsTab; id: string } | null>(null);
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const controlRefs = useRef<Record<string, HTMLElement | null>>({});
    const setControlRef = useCallback(
      (id: string) => (el: HTMLElement | null) => {
        controlRefs.current[id] = el;
      },
      []
    );

    const [repoInput, setRepoInput] = useState(settings.publicReleaseRepo);
    const [updateChannel, setUpdateChannel] = useState<UpdateChannel>(readStoredUpdateChannel);
    const [checkingUpdate, setCheckingUpdate] = useState(false);
    const [updateError, setUpdateError] = useState<string | null>(null);
    const [updateNotice, setUpdateNotice] = useState<string | null>(null);
    const [latestRelease, setLatestRelease] = useState<GithubReleaseInfo | null>(null);
    const [newerReleases, setNewerReleases] = useState<GithubReleaseInfo[]>([]);
    const [hasMoreHistoricReleases, setHasMoreHistoricReleases] = useState(false);
    const [installStage, setInstallStage] = useState<
      'idle' | 'downloading' | 'verifying' | 'permission-required' | 'installer-launched'
    >('idle');
    const [downloadProgress, setDownloadProgress] = useState<ApkUpdateProgressEvent | null>(null);
    const [cachedUpdateReady, setCachedUpdateReady] = useState(false);
    const [installPermGranted, setInstallPermGranted] = useState(true);
    const [installError, setInstallError] = useState<string | null>(null);
    const installActionBtnRef = useRef<HTMLButtonElement | null>(null);
    const [capFeedInput, setCapFeedInput] = useState(settings.customCapFeedUrl || '');
    const [capTesting, setCapTesting] = useState(false);
    const [showCapQrModal, setShowCapQrModal] = useState(false);
    const capSaveBtnRef = useRef<HTMLButtonElement | null>(null);
    const capQrBtnRef = useRef<HTMLButtonElement | null>(null);
    const [capFeedback, setCapFeedback] = useState<{
      type: 'ok' | 'error';
      message: string;
    } | null>(null);
    const [showDiagLogModal, setShowDiagLogModal] = useState(false);
    const [diagStatus, setDiagStatus] = useState<DiagnosticsStatusSnapshot | null>(null);
    const [diagBusy, setDiagBusy] = useState(false);
    const diagViewBtnRef = useRef<HTMLButtonElement | null>(null);
    const [homeInterceptStatus, setHomeInterceptStatus] = useState<HomeInterceptStatus | null>(null);
    const [homeInterceptBusy, setHomeInterceptBusy] = useState(false);
    const [homeInterceptNote, setHomeInterceptNote] = useState<string | null>(null);
    const [wakeCoverBusy, setWakeCoverBusy] = useState(false);
    const [wakeCoverNote, setWakeCoverNote] = useState<string | null>(null);
    const [showStockAmbientInfoModal, setShowStockAmbientInfoModal] = useState(false);
    const stockAmbientInfoBtnRef = useRef<HTMLButtonElement | null>(null);
    const stockAmbientInfoCloseRef = useRef<HTMLButtonElement | null>(null);
    const [slideshowGridCols, setSlideshowGridCols] = useState<number>(() =>
      typeof window !== 'undefined' && window.innerWidth >= 640 ? 3 : 2
    );

    useEffect(() => {
      const onResize = () => {
        setSlideshowGridCols(window.innerWidth >= 640 ? 3 : 2);
      };
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }, []);

    const { namedAlbums, poolCounts, sourceCounts } = useMemo(
      () =>
        computeSlideshowPoolSummary(
          curatedWallpapers,
          localWallpapers,
          customUrlWallpapers
        ),
      [curatedWallpapers, localWallpapers, customUrlWallpapers]
    );

    const excludedSources = settings.excludedSources ?? [];
    const visibleSourceIds = useMemo<WallpaperSourceId[]>(() => {
      const excludedSet = new Set<WallpaperSourceId>(excludedSources);
      return WALLPAPER_SOURCES.filter(
        (s) => (sourceCounts[s.id] ?? 0) > 0 || excludedSet.has(s.id)
      ).map((s) => s.id);
    }, [sourceCounts, excludedSources]);

    const refreshDiagnosticsStatus = useCallback(async () => {
      const snap = await getDiagnosticsStatusSnapshot();
      setDiagStatus(snap);
    }, []);

    const refreshHomeInterceptStatus = useCallback(async () => {
      const snap = await getNativeHomeInterceptStatus();
      setHomeInterceptStatus(snap);
    }, []);

    useEffect(() => {
      if (tab === 'github') {
        void refreshDiagnosticsStatus();
      }
    }, [tab, settings.troubleshootingLogEnabled, refreshDiagnosticsStatus]);

    useEffect(() => {
      if (tab !== 'apps') return;
      void refreshHomeInterceptStatus();

      let retryTimers: number[] = [];
      const clearRetryTimers = () => {
        for (const id of retryTimers) {
          window.clearTimeout(id);
        }
        retryTimers = [];
      };

      const onFocusOrVisible = () => {
        if (document.visibilityState === 'hidden') return;
        clearRetryTimers();
        void refreshHomeInterceptStatus();
        retryTimers.push(
          window.setTimeout(() => void refreshHomeInterceptStatus(), 450),
          window.setTimeout(() => void refreshHomeInterceptStatus(), 1200)
        );
      };

      window.addEventListener('focus', onFocusOrVisible);
      window.addEventListener('tv-app-foreground', onFocusOrVisible);
      document.addEventListener('visibilitychange', onFocusOrVisible);
      return () => {
        clearRetryTimers();
        window.removeEventListener('focus', onFocusOrVisible);
        window.removeEventListener('tv-app-foreground', onFocusOrVisible);
        document.removeEventListener('visibilitychange', onFocusOrVisible);
      };
    }, [tab, refreshHomeInterceptStatus]);

    const tabs: ReadonlyArray<{
      id: FullSettingsTab;
      label: string;
      icon: React.ComponentType<{ size?: number }>;
    }> = [
      { id: 'display', label: 'Display', icon: Sliders },
      { id: 'weather', label: 'Weather', icon: CloudSun },
      { id: 'albums', label: 'Background', icon: ImageIcon },
      { id: 'slideshow', label: 'Slideshow', icon: SlidersHorizontal },
      { id: 'apps', label: 'Apps', icon: Tv },
      { id: 'cleanup', label: 'Cleanup', icon: Sparkles },
      { id: 'github', label: 'GitHub', icon: GitBranch },
    ];

  useEffect(() => {
    if (!isNativeAndroid) return;
    let disposed = false;
    let unsub: (() => void) | null = null;

    void addNativeUpdateProgressListener((evt) => {
      if (disposed) return;
      setDownloadProgress(evt);
      if (evt.status === 'downloading') {
        setInstallStage('downloading');
      } else if (evt.status === 'verifying') {
        setInstallStage('verifying');
      } else if (evt.status === 'permission-required') {
        setInstallStage('permission-required');
        setCachedUpdateReady(true);
        setInstallPermGranted(false);
      } else if (evt.status === 'installer-launched') {
        setInstallStage('installer-launched');
        setCachedUpdateReady(true);
        setInstallPermGranted(true);
      } else if (evt.status === 'cancelled') {
        setInstallStage('idle');
      }
    }).then((remove) => {
      if (disposed) {
        remove();
      } else {
        unsub = remove;
      }
    });

    return () => {
      disposed = true;
      if (unsub) unsub();
    };
  }, [isNativeAndroid]);

  useEffect(() => {
    if (!isNativeAndroid || installStage !== 'permission-required') return;

    const recheckPermission = () => {
      if (document.visibilityState === 'hidden') return;
      void canNativeInstallUpdates().then((granted) => {
        setInstallPermGranted(granted);
        if (granted) {
          setInstallError(null);
          requestAnimationFrame(() =>
            installActionBtnRef.current?.focus({ preventScroll: true })
          );
        }
      });
    };

    recheckPermission();
    window.addEventListener('focus', recheckPermission);
    document.addEventListener('visibilitychange', recheckPermission);
    return () => {
      window.removeEventListener('focus', recheckPermission);
      document.removeEventListener('visibilitychange', recheckPermission);
    };
  }, [isNativeAndroid, installStage]);

  const handleToggleUpdateChannel = useCallback(() => {
    setUpdateChannel((prev) => {
      const next: UpdateChannel = prev === 'beta' ? 'stable' : 'beta';
      writeStoredUpdateChannel(next);
      return next;
    });
    setUpdateError(null);
    setUpdateNotice(null);
    setInstallError(null);
    setInstallStage('idle');
    setDownloadProgress(null);
    setCachedUpdateReady(false);
    setLatestRelease(null);
    setNewerReleases([]);
    setHasMoreHistoricReleases(false);
  }, []);

  const handleCheckUpdates = async () => {
    const slug = parseGithubRepoSlug(repoInput);
    if (!slug) {
      setUpdateError('Enter a valid public GitHub repository as owner/repo.');
      return;
    }

    setRepoInput(slug);
    onUpdateSettings({ publicReleaseRepo: slug });
    setCheckingUpdate(true);
    setUpdateError(null);
    setUpdateNotice(null);
    setInstallError(null);
    setInstallStage('idle');
    setDownloadProgress(null);
    setCachedUpdateReady(false);
    setLatestRelease(null);
    setNewerReleases([]);
    setHasMoreHistoricReleases(false);

    const mapApiRelease = (item: Record<string, unknown>): GithubReleaseInfo => {
      const assets = Array.isArray(item.assets) ? item.assets : [];
      const apkAsset = assets.find(
        (asset: { name?: string }) =>
          typeof asset?.name === 'string' && asset.name.toLowerCase().endsWith('.apk')
      ) as { name?: string; browser_download_url?: string; size?: number } | undefined;

      const rawHtmlUrl = String(item.html_url || '');
      const safeHtmlUrl = isSafeHttpsUrl(rawHtmlUrl)
        ? rawHtmlUrl
        : `https://github.com/${slug}/releases`;
      const rawApkUrl =
        typeof apkAsset?.browser_download_url === 'string'
          ? apkAsset.browser_download_url
          : '';
      const safeApkUrl = isSafeGithubReleaseAssetUrl(rawApkUrl) ? rawApkUrl : null;
      const tagName = String(item.tag_name || 'v0.0.0');

      return {
        tagName,
        version: tagName.replace(/^v/i, ''),
        title: String(item.name || tagName),
        notes: String(item.body || ''),
        publishedAt: item.published_at
          ? new Date(String(item.published_at)).toLocaleDateString()
          : '',
        htmlUrl: safeHtmlUrl,
        apkUrl: safeApkUrl,
        apkName: apkAsset?.name ?? null,
        apkSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : undefined,
        isPrerelease: Boolean(item.prerelease),
      };
    };

    try {
      if (updateChannel === 'stable') {
        const res = await fetch(
          `https://api.github.com/repos/${slug}/releases/latest`,
          {
            headers: { Accept: 'application/vnd.github+json' },
          }
        );

        if (res.status === 404) {
          setUpdateNotice(
            'No stable release published yet. Turn on "Include Beta / Pre-release builds" above to check automated pre-release builds.'
          );
          return;
        }
        if (!res.ok) {
          setUpdateError(`GitHub API returned status ${res.status}.`);
          return;
        }

        const item = (await res.json()) as Record<string, unknown>;
        if (!item || item.draft || item.prerelease) {
          setUpdateNotice(
            'No stable release published yet. Turn on "Include Beta / Pre-release builds" above to check automated pre-release builds.'
          );
          return;
        }

        const mapped = mapApiRelease(item);
        const isNewer = compareSemver(mapped.version, installedVersion) > 0;
        setLatestRelease(mapped);
        setNewerReleases(isNewer ? [mapped] : []);
        setHasMoreHistoricReleases(false);
        return;
      }

      // Beta mode: fetch recent releases including pre-releases, excluding drafts
      const res = await fetch(
        `https://api.github.com/repos/${slug}/releases?per_page=30`,
        {
          headers: { Accept: 'application/vnd.github+json' },
        }
      );

      if (res.status === 404) {
        setUpdateError('No public releases found for this repository yet.');
        return;
      }
      if (!res.ok) {
        setUpdateError(`GitHub API returned status ${res.status}.`);
        return;
      }

      const data = (await res.json()) as Array<Record<string, unknown>>;
      if (!Array.isArray(data) || data.length === 0) {
        setUpdateError('No public releases found for this repository yet.');
        return;
      }

      const published = data
        .filter((item) => !item.draft)
        .map(mapApiRelease)
        .sort((a, b) => compareSemver(b.version, a.version));

      if (published.length === 0) {
        setUpdateError('No public releases found for this repository yet.');
        return;
      }

      const newest = published[0];
      const missed = published.filter(
        (rel) => compareSemver(rel.version, installedVersion) > 0
      );

      setLatestRelease(newest);
      setNewerReleases(missed);
      setHasMoreHistoricReleases(
        data.length === 30 &&
          published.length > 0 &&
          compareSemver(published[published.length - 1].version, installedVersion) > 0
      );
    } catch {
      setUpdateError('Could not reach GitHub right now.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadAndInstall = async () => {
    if (!isNativeAndroid || !latestRelease?.apkUrl) return;
    setInstallError(null);
    setInstallStage('downloading');
    setDownloadProgress({
      status: 'downloading',
      bytesDownloaded: 0,
      totalBytes: latestRelease.apkSizeBytes ?? 0,
      percent: 0,
    });

    try {
      const result = await downloadAndInstallNativeUpdate({
        apkUrl: latestRelease.apkUrl,
        versionTag: latestRelease.tagName,
        expectedSizeBytes: latestRelease.apkSizeBytes,
      });
      if (result.status === 'permission-required') {
        setCachedUpdateReady(true);
        setInstallPermGranted(false);
        setInstallStage('permission-required');
      } else if (result.status === 'installer-launched') {
        setCachedUpdateReady(true);
        setInstallPermGranted(true);
        setInstallStage('installer-launched');
      } else if (result.status === 'cancelled') {
        setInstallStage('idle');
      }
    } catch (err) {
      setInstallStage('idle');
      setInstallError(
        err instanceof Error
          ? err.message
          : 'Could not download or launch the APK installer.'
      );
    }
  };

  const hasNewerVersion =
    latestRelease !== null &&
    compareSemver(latestRelease.version, installedVersion) > 0;

  const navigationRows = useMemo<string[][]>(() => {
    const rows: string[][] = [
      ['fs-close'],
      [
        'fs-tab-display',
        'fs-tab-weather',
        'fs-tab-albums',
        'fs-tab-slideshow',
        'fs-tab-apps',
        'fs-tab-cleanup',
        'fs-tab-github',
      ],
    ];
    if (tab === 'display') {
      rows.push(['fs-display-show-clock']);
      rows.push(['fs-display-clock-12h', 'fs-display-clock-24h']);
      rows.push([
        'fs-display-aura-subtle',
        'fs-display-aura-balanced',
        'fs-display-aura-vivid',
      ]);
      rows.push(['fs-display-anim']);
      rows.push(['fs-display-scrim']);
      rows.push(['fs-display-touch-remote']);
    } else if (tab === 'weather') {
      rows.push(['fs-weather-enabled']);
      rows.push(['fs-weather-sync']);
      rows.push(['fs-weather-configure']);
      rows.push([
        'fs-weather-cap-input',
        'fs-weather-cap-qr',
        'fs-weather-cap-save',
        ...(settings.customCapFeedUrl || capFeedInput.trim()
          ? ['fs-weather-cap-clear']
          : []),
      ]);
    } else if (tab === 'albums') {
      rows.push(['fs-albums-manage']);
      rows.push(['fs-albums-sync']);
    } else if (tab === 'slideshow') {
      rows.push(
        ...getSlideshowTabNavigationRows(
          namedAlbums,
          slideshowGridCols,
          visibleSourceIds,
          excludedSources.length > 0
        )
      );
    } else if (tab === 'apps') {
      const appsRow = ['fs-apps-drawer'];
      if (isNativeAndroid) {
        if (onRefreshNativeApps) {
          appsRow.push('fs-apps-action');
        }
      } else {
        appsRow.push('fs-apps-action');
      }
      rows.push(appsRow);
      rows.push(['fs-apps-home-intercept-toggle', 'fs-apps-accessibility-settings']);
      const wakeCoverRow = ['fs-apps-wake-cover-toggle'];
      if (
        isNativeAndroid &&
        homeInterceptStatus?.supported &&
        homeInterceptStatus.wakeCoverEnabled &&
        !homeInterceptStatus.overlayPermissionGranted
      ) {
        wakeCoverRow.push('fs-apps-overlay-settings');
      }
      rows.push(wakeCoverRow);
      rows.push(['fs-apps-arcade-toggle']);
    } else if (tab === 'cleanup') {
      rows.push(...getCleanupTabNavigationRows(apps, isNativeAndroid));
    } else if (tab === 'github') {
      rows.push(['fs-github-check']);
      rows.push(['fs-github-channel-toggle']);
      rows.push(['fs-github-repo-input', 'fs-github-repo-save']);
      if (latestRelease) {
        const releaseRow: string[] = [];
        if (hasNewerVersion && latestRelease.apkUrl) {
          if (isNativeAndroid) {
            if (installStage === 'downloading' || installStage === 'verifying') {
              if (installStage !== 'verifying') {
                releaseRow.push('fs-github-cancel');
              }
            } else if (installStage === 'permission-required') {
              if (!installPermGranted) {
                releaseRow.push('fs-github-allow');
              }
              releaseRow.push('fs-github-install');
            } else {
              releaseRow.push('fs-github-install');
            }
          } else {
            releaseRow.push('fs-github-download');
          }
        }
        releaseRow.push('fs-github-release-link');
        rows.push(releaseRow);
        if (newerReleases.length > 1) {
          newerReleases.forEach((_, idx) => {
            rows.push([`fs-github-ver-${idx}`]);
          });
        }
      }
      rows.push(['fs-github-diag-toggle']);
      rows.push(['fs-github-diag-view', 'fs-github-diag-clear']);
    }
    return rows.filter((row) => row.length > 0);
  }, [
    tab,
    settings.customCapFeedUrl,
    capFeedInput,
    isNativeAndroid,
    apps,
    namedAlbums,
    slideshowGridCols,
    visibleSourceIds,
    excludedSources.length,
    onRefreshNativeApps,
    homeInterceptStatus?.supported,
    homeInterceptStatus?.wakeCoverEnabled,
    homeInterceptStatus?.overlayPermissionGranted,
    latestRelease,
    hasNewerVersion,
    newerReleases,
    installStage,
    installPermGranted,
  ]);

  const setFocus = useCallback((nextId: string) => {
    focusedIdRef.current = nextId;
    setFocusedId(nextId);
  }, []);

  useEffect(() => {
    if (!showStockAmbientInfoModal) return;
    const onSubBack = (e: Event) => {
      if (showCapQrModal || showDiagLogModal) return;
      e.preventDefault();
      setShowStockAmbientInfoModal(false);
      setFocus('fs-slide-ambient-prevent-stock-info');
      requestAnimationFrame(() =>
        stockAmbientInfoBtnRef.current?.focus({ preventScroll: true })
      );
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, [showStockAmbientInfoModal, showCapQrModal, showDiagLogModal, setFocus]);

  useEffect(() => {
    if (showCapQrModal || showDiagLogModal || showStockAmbientInfoModal) return;
    const allIds = navigationRows.flat();
    const targetId = allIds.includes(focusedId) ? focusedId : `fs-tab-${tab}`;
    if (targetId !== focusedId) {
      focusedIdRef.current = targetId;
      setFocusedId(targetId);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      const el = controlRefs.current[targetId];
      if (!el) return;
      if (isTextInputElement(el) && el.dataset.tvTextEditing !== 'true') {
        armTextInputBorderOnly(el);
      }
      if (document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
      const prevScrolled = lastScrolledFocusRef.current;
      if (prevScrolled && prevScrolled.tab === tab && prevScrolled.id === targetId) {
        return;
      }
      lastScrolledFocusRef.current = { tab, id: targetId };
      if (targetId === 'fs-close' || targetId.startsWith('fs-tab-')) {
        bodyRef.current?.scrollTo({
          top: 0,
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      } else if (
        navigationRows.length > 2 &&
        navigationRows[navigationRows.length - 1]?.includes(targetId)
      ) {
        bodyRef.current?.scrollTo({
          top: bodyRef.current.scrollHeight,
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      } else {
        el.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusedId, tab, showCapQrModal, showDiagLogModal, showStockAmbientInfoModal, navigationRows, isNativeAndroid]);

  useImperativeHandle(
    ref,
    () => ({
      moveFocus: (dir) => {
        if (showCapQrModal || showDiagLogModal || showStockAmbientInfoModal) return false;
        const rows = navigationRows;
        const curId = focusedIdRef.current;

        if (curId === 'fs-display-anim' && (dir === 'left' || dir === 'right')) {
          const curIdx = Math.max(
            0,
            ANIMATION_QUALITY_STEPS.indexOf(settings.animationQuality ?? 'smooth')
          );
          const nextIdx =
            dir === 'left'
              ? Math.max(0, curIdx - 1)
              : Math.min(ANIMATION_QUALITY_STEPS.length - 1, curIdx + 1);
          if (nextIdx !== curIdx) {
            onUpdateSettings({
              animationQuality: ANIMATION_QUALITY_STEPS[nextIdx],
            });
          }
          return true;
        }

        if (curId === 'fs-display-scrim' && (dir === 'left' || dir === 'right')) {
          const curPct = Math.round(settings.scrimOpacity * 100);
          const nextPct =
            dir === 'left' ? Math.max(30, curPct - 5) : Math.min(85, curPct + 5);
          if (nextPct !== curPct) {
            onUpdateSettings({ scrimOpacity: nextPct / 100 });
          }
          return true;
        }

        let r = -1;
        let c = -1;
        for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
          const colIdx = rows[rowIdx].indexOf(curId);
          if (colIdx !== -1) {
            r = rowIdx;
            c = colIdx;
            break;
          }
        }
        if (r === -1) {
          const fallbackId = `fs-tab-${tab}`;
          setFocus(fallbackId);
          return true;
        }

        let nextId: string | null = null;
        if (dir === 'left') {
          if (c > 0) {
            nextId = rows[r][c - 1];
          }
        } else if (dir === 'right') {
          if (c < rows[r].length - 1) {
            nextId = rows[r][c + 1];
          }
        } else if (dir === 'down') {
          if (r === 0) {
            nextId = `fs-tab-${tab}`;
          } else if (r === 1) {
            nextId = rows[2]?.[0] ?? null;
          } else if (r < rows.length - 1) {
            const nextRow = rows[r + 1];
            nextId = nextRow[Math.min(c, nextRow.length - 1)] ?? null;
          }
        } else if (dir === 'up') {
          if (r === 1) {
            nextId = rows[0][0] ?? null;
          } else if (r === 2) {
            nextId = `fs-tab-${tab}`;
          } else if (r > 2) {
            const prevRow = rows[r - 1];
            nextId = prevRow[Math.min(c, prevRow.length - 1)] ?? null;
          }
        }

        if (nextId && nextId !== curId) {
          setFocus(nextId);
          if (nextId.startsWith('fs-tab-')) {
            const nextTab = nextId.slice('fs-tab-'.length) as FullSettingsTab;
            if (nextTab !== tab) {
              onTabChange(nextTab);
            }
          }
        }
        return true;
      },
      activateFocused: () => {
        if (showCapQrModal || showDiagLogModal || showStockAmbientInfoModal) return false;
        const el = controlRefs.current[focusedIdRef.current];
        if (!el) return false;
        if (el instanceof HTMLInputElement) {
          if (el.type === 'range') {
            el.focus({ preventScroll: true });
            return true;
          }
          return false;
        }
        el.click();
        return true;
      },
    }),
    [
      showCapQrModal,
      showDiagLogModal,
      showStockAmbientInfoModal,
      navigationRows,
      settings.animationQuality,
      settings.scrimOpacity,
      onUpdateSettings,
      tab,
      onTabChange,
      setFocus,
    ]
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-3 pt-[3.5vh] pb-[3.5vh] backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Full Launcher Settings"
      data-react-focus-managed="true"
    >
      <div className="tv-surface flex max-h-[93vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0F121A]/95 shadow-2xl backdrop-blur-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <img
              src="/ambient-tv-icon.svg"
              alt=""
              aria-hidden="true"
              className="h-7 w-7 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h2 className="font-display truncate text-base font-semibold text-white sm:text-lg">
                Launcher Settings
              </h2>
              <p className="truncate text-xs text-white/60">
                Display, weather, background, slideshow & GitHub updates
              </p>
            </div>
          </div>
          <button
            ref={setControlRef('fs-close')}
            type="button"
            data-dialog-close="true"
            data-tv-focus={focusedId === 'fs-close' ? 'true' : undefined}
            onFocus={() => setFocus('fs-close')}
            onClick={() => {
              setFocus('fs-close');
              onClose();
            }}
            aria-label="Close Launcher Settings"
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-white/10 px-4 py-2 sm:px-5">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            const controlId = `fs-tab-${t.id}`;
            return (
              <button
                ref={setControlRef(controlId)}
                key={t.id}
                type="button"
                data-tv-focus={focusedId === controlId ? 'true' : undefined}
                onClick={() => {
                  setFocus(controlId);
                  onTabChange(t.id);
                }}
                onFocus={() => {
                  setFocus(controlId);
                  if (tab !== t.id) {
                    onTabChange(t.id);
                  }
                }}
                className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm ${
                  active
                    ? 'bg-white font-semibold text-[#07080A]'
                    : 'bg-white/6 text-white/75 hover:bg-white/12 hover:text-white'
                }`}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="p-3 sm:p-3.5">
          {tab === 'display' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">Show Clock</div>
                  <div className="mt-0.5 text-xs text-white/60">
                    Display or hide the top-left time readout on Home and Apps Drawer
                  </div>
                </div>
                <button
                  ref={setControlRef('fs-display-show-clock')}
                  type="button"
                  data-tv-focus={focusedId === 'fs-display-show-clock' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-display-show-clock')}
                  onClick={() => {
                    setFocus('fs-display-show-clock');
                    onUpdateSettings({ showClock: !settings.showClock });
                  }}
                  className={`min-h-[36px] shrink-0 scroll-my-3 rounded-xl px-3.5 text-xs font-semibold ${
                    settings.showClock
                      ? 'bg-white text-[#07080A]'
                      : 'border border-white/15 bg-white/8 text-white'
                  }`}
                >
                  {settings.showClock ? 'Shown' : 'Hidden'}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">Clock Format</div>
                  <div className="mt-0.5 text-xs text-white/60">
                    Default uses 12h local time (12:00 am)
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  {(['12h', '24h'] as const).map((fmt) => {
                    const controlId = `fs-display-clock-${fmt}`;
                    return (
                      <button
                        ref={setControlRef(controlId)}
                        key={fmt}
                        type="button"
                        data-tv-focus={focusedId === controlId ? 'true' : undefined}
                        onFocus={() => setFocus(controlId)}
                        onClick={() => {
                          setFocus(controlId);
                          onUpdateSettings({ clockFormat: fmt });
                        }}
                        className={`min-h-[34px] scroll-my-3 rounded-xl px-3 text-xs font-semibold uppercase ${
                          settings.clockFormat === fmt
                            ? 'bg-white text-[#07080A]'
                            : 'border border-white/15 bg-white/5 text-white/75'
                        }`}
                      >
                        {fmt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="text-sm font-medium text-white">
                  Selection Aura
                </div>
                <div className="mt-0.5 text-xs text-white/60">
                  Border glow intensity when navigating tiles (unwraps and wraps between items)
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(['subtle', 'balanced', 'vivid'] as FerrofluidIntensity[]).map(
                    (level) => {
                      const controlId = `fs-display-aura-${level}`;
                      return (
                        <button
                          ref={setControlRef(controlId)}
                          key={level}
                          type="button"
                          data-tv-focus={focusedId === controlId ? 'true' : undefined}
                          onFocus={() => setFocus(controlId)}
                          onClick={() => {
                            setFocus(controlId);
                            onUpdateSettings({ ferrofluidIntensity: level });
                          }}
                          className={`min-h-[36px] scroll-my-3 rounded-xl text-xs font-medium capitalize ${
                            settings.ferrofluidIntensity === level
                              ? 'bg-white font-semibold text-[#07080A]'
                              : 'border border-white/15 bg-white/5 text-white/75'
                          }`}
                        >
                          {level}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-white">Animation Quality</span>
                  <span className="text-xs font-semibold text-white/85">
                    {ANIMATION_QUALITY_LABELS[settings.animationQuality ?? 'smooth']}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-white/60">
                  Basic (instant) · Smooth (balanced) · Polished (wrapping aura) · Fluid (viscous droplet transfer)
                </div>
                <input
                  ref={setControlRef('fs-display-anim')}
                  type="range"
                  min={0}
                  max={ANIMATION_QUALITY_STEPS.length - 1}
                  step={1}
                  data-tv-focus={focusedId === 'fs-display-anim' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-display-anim')}
                  value={Math.max(
                    0,
                    ANIMATION_QUALITY_STEPS.indexOf(settings.animationQuality ?? 'smooth')
                  )}
                  onChange={(e) => {
                    const idx = Math.max(
                      0,
                      Math.min(
                        ANIMATION_QUALITY_STEPS.length - 1,
                        Number(e.target.value)
                      )
                    );
                    onUpdateSettings({
                      animationQuality: ANIMATION_QUALITY_STEPS[idx],
                    });
                  }}
                  aria-label="Animation quality"
                  className="mt-2 h-2 w-full scroll-my-3 accent-white"
                />
                <div className="mt-1 flex items-center justify-between text-[11px] text-white/55">
                  {ANIMATION_QUALITY_STEPS.map((stepKey) => (
                    <span
                      key={stepKey}
                      className={
                        (settings.animationQuality ?? 'smooth') === stepKey
                          ? 'font-semibold text-white'
                          : ''
                      }
                    >
                      {ANIMATION_QUALITY_LABELS[stepKey]}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-white">
                    Backdrop Legibility Scrim
                  </span>
                  <span className="text-xs text-white/70 tabular-nums">
                    {Math.round(settings.scrimOpacity * 100)}%
                  </span>
                </div>
                <input
                  ref={setControlRef('fs-display-scrim')}
                  type="range"
                  min={30}
                  max={85}
                  data-tv-focus={focusedId === 'fs-display-scrim' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-display-scrim')}
                  value={Math.round(settings.scrimOpacity * 100)}
                  onChange={(e) =>
                    onUpdateSettings({
                      scrimOpacity: Number(e.target.value) / 100,
                    })
                  }
                  aria-label="Backdrop legibility scrim"
                  className="mt-1.5 h-2 w-full scroll-my-3 accent-white"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">
                    On-Screen Touch D-Pad Remote
                  </div>
                  <div className="mt-0.5 text-xs text-white/60">
                    For testing D-pad navigation on touchscreens
                  </div>
                </div>
                <button
                  ref={setControlRef('fs-display-touch-remote')}
                  type="button"
                  data-tv-focus={focusedId === 'fs-display-touch-remote' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-display-touch-remote')}
                  onClick={() => {
                    setFocus('fs-display-touch-remote');
                    onUpdateSettings({
                      showTouchRemote: !settings.showTouchRemote,
                    });
                  }}
                  className={`min-h-[34px] shrink-0 scroll-my-3 rounded-xl px-3.5 text-xs font-semibold ${
                    settings.showTouchRemote
                      ? 'bg-white text-[#07080A]'
                      : 'border border-white/15 bg-white/8 text-white'
                  }`}
                >
                  {settings.showTouchRemote ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          )}

          {tab === 'weather' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">
                    Top-Right Weather Forecast
                  </div>
                  <div className="mt-0.5 text-xs text-white/60">
                    Shows Celsius temperature & 4-hour bad-weather warnings on
                    Home and Apps Drawer
                  </div>
                </div>
                <button
                  ref={setControlRef('fs-weather-enabled')}
                  type="button"
                  data-tv-focus={focusedId === 'fs-weather-enabled' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-weather-enabled')}
                  onClick={() => {
                    setFocus('fs-weather-enabled');
                    onToggleWeather();
                  }}
                  className={`min-h-[34px] shrink-0 rounded-xl px-3.5 text-xs font-semibold ${
                    weather.enabled
                      ? 'bg-white text-[#07080A]'
                      : 'border border-white/15 bg-white/8 text-white'
                  }`}
                >
                  {weather.enabled ? 'On' : 'Off'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">
                    Sync Background to Weather
                  </div>
                  <div className="mt-0.5 text-xs text-white/60">
                    Filters ticked slideshow albums to images tagged with the current weather condition or None
                  </div>
                </div>
                <button
                  ref={setControlRef('fs-weather-sync')}
                  type="button"
                  data-tv-focus={focusedId === 'fs-weather-sync' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-weather-sync')}
                  onClick={() => {
                    setFocus('fs-weather-sync');
                    onUpdateSettings({
                      syncBackgroundToWeather: !settings.syncBackgroundToWeather,
                    });
                  }}
                  className={`min-h-[34px] shrink-0 rounded-xl px-3.5 text-xs font-semibold ${
                    settings.syncBackgroundToWeather
                      ? 'bg-white text-[#07080A]'
                      : 'border border-white/15 bg-white/8 text-white'
                  }`}
                >
                  {settings.syncBackgroundToWeather ? 'On' : 'Off'}
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="text-sm font-medium text-white">
                  Active Location: {weather.activeLocationLabel}
                </div>
                <p className="mt-0.5 text-xs text-white/65">
                  Uses browser GPS automatically with manual city search fallback.
                </p>
                <button
                  ref={setControlRef('fs-weather-configure')}
                  type="button"
                  data-tv-focus={focusedId === 'fs-weather-configure' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-weather-configure')}
                  onClick={() => {
                    setFocus('fs-weather-configure');
                    onOpenWeatherModal();
                  }}
                  className="mt-2 min-h-[34px] rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                >
                  Configure GPS / Manual City & View 4h Forecast
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="text-sm font-medium text-white">
                  Regional CAP Warning Feed (Optional)
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white/65">
                  New Zealand (MetService), US (NWS), Australia (BOM), Canada (Alert Ready), and
                  Europe (MeteoAlarm) are built in. For any other country or regional feed, paste an{' '}
                  <span className="text-white/85">https://</span> CAP RSS or Atom URL from WMO SWIC (
                  <span className="text-white/85">severeweather.wmo.int</span>) or your national
                  meteorological service.
                </p>

                <div className="mt-2.5 flex flex-wrap gap-2 sm:flex-nowrap">
                  <input
                    ref={setControlRef('fs-weather-cap-input')}
                    type="url"
                    value={capFeedInput}
                    data-tv-focus={focusedId === 'fs-weather-cap-input' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-weather-cap-input')}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        isActivelyEditingTextElement(e.currentTarget)
                      ) {
                        e.preventDefault();
                        armTextInputBorderOnly(e.currentTarget);
                      }
                    }}
                    onChange={(e) => {
                      setCapFeedInput(e.target.value);
                      setCapFeedback(null);
                    }}
                    placeholder="https://severeweather.wmo.int/v2/cap-alerts/.../rss.xml"
                    aria-label="Custom CAP warning RSS or Atom feed URL"
                    className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-white/15 bg-black/50 px-3 text-xs text-white placeholder-white/40 focus:border-white focus:outline-none sm:text-sm"
                  />
                  <button
                    ref={(el) => {
                      capQrBtnRef.current = el;
                      controlRefs.current['fs-weather-cap-qr'] = el;
                    }}
                    type="button"
                    data-tv-focus={focusedId === 'fs-weather-cap-qr' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-weather-cap-qr')}
                    onClick={() => {
                      setFocus('fs-weather-cap-qr');
                      setShowCapQrModal(true);
                    }}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
                  >
                    <QrCode size={14} />
                    <span>Phone QR</span>
                  </button>
                  <button
                    ref={(el) => {
                      capSaveBtnRef.current = el;
                      controlRefs.current['fs-weather-cap-save'] = el;
                    }}
                    type="button"
                    disabled={capTesting}
                    data-tv-focus={focusedId === 'fs-weather-cap-save' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-weather-cap-save')}
                    onClick={async () => {
                      setFocus('fs-weather-cap-save');
                      const trimmed = capFeedInput.trim();
                      if (!trimmed) {
                        onUpdateSettings({ customCapFeedUrl: '' });
                        setCapFeedback({
                          type: 'ok',
                          message: 'Cleared custom feed; using built-in regional alerts.',
                        });
                        return;
                      }
                      const normalized = normalizeSafeHttpsFeedUrl(trimmed);
                      if (!normalized) {
                        setCapFeedback({
                          type: 'error',
                          message: 'Enter a valid public https:// RSS, Atom, or CAP XML URL.',
                        });
                        return;
                      }
                      setCapTesting(true);
                      setCapFeedback(null);
                      const result = await testCustomCapFeed(normalized);
                      setCapTesting(false);
                      if (!result.ok) {
                        setCapFeedback({
                          type: 'error',
                          message: result.error || 'Could not verify custom CAP feed.',
                        });
                        return;
                      }
                      setCapFeedInput(normalized);
                      onUpdateSettings({ customCapFeedUrl: normalized });
                      setCapFeedback({
                        type: 'ok',
                        message: `Saved ${result.title || 'CAP feed'} (${result.entryCount} active feed entries).`,
                      });
                    }}
                    className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90 disabled:opacity-60"
                  >
                    {capTesting ? 'Verifying…' : 'Save Feed'}
                  </button>
                  {(settings.customCapFeedUrl || capFeedInput.trim()) && (
                    <button
                      ref={setControlRef('fs-weather-cap-clear')}
                      type="button"
                      data-tv-focus={focusedId === 'fs-weather-cap-clear' ? 'true' : undefined}
                      onFocus={() => setFocus('fs-weather-cap-clear')}
                      onClick={() => {
                        setFocus('fs-weather-cap-save');
                        setCapFeedInput('');
                        onUpdateSettings({ customCapFeedUrl: '' });
                        setCapFeedback({
                          type: 'ok',
                          message: 'Cleared custom feed; using built-in regional alerts.',
                        });
                      }}
                      className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {capFeedback && (
                  <p
                    className={`mt-2 text-xs ${
                      capFeedback.type === 'ok' ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {capFeedback.message}
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === 'albums' && (() => {
            const isPinnedMode = settings.slideshowIntervalSec <= 0;
            const previewWallpaper = isPinnedMode
              ? pinnedWallpaper ?? activeWallpaper
              : activeWallpaper;
            const previewDisplayUrl = resolveWallpaperThumbnailUrl(
              previewWallpaper.imageUrl
            );
            return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/12 bg-black/40 p-2.5 sm:flex-nowrap">
                <div className="aspect-video w-32 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/50 sm:w-40">
                  {previewDisplayUrl ? (
                    <img
                      src={previewDisplayUrl}
                      alt={previewWallpaper.title}
                      referrerPolicy="no-referrer"
                      style={
                        previewWallpaper.cropScale
                          ? { transform: `scale(${previewWallpaper.cropScale})` }
                          : undefined
                      }
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full bg-gradient-to-br from-[#141925] to-[#0a0d13]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-white/50">
                    {isPinnedMode ? 'Pinned Background' : 'Current Background'}
                  </div>
                  <div className="mt-0.5 truncate text-sm font-medium text-white">
                    {previewWallpaper.title}
                  </div>
                  <div className="truncate text-xs text-white/60">
                    {previewWallpaper.creator}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-white/50">
                    Weather:{' '}
                    {getEffectiveWeatherTags(
                      previewWallpaper,
                      settings.wallpaperWeatherTags
                    )
                      .map((t: WeatherTag) => WEATHER_TAG_LABELS[t])
                      .join(', ')}
                  </div>
                </div>
                <button
                  ref={setControlRef('fs-albums-manage')}
                  type="button"
                  data-tv-focus={focusedId === 'fs-albums-manage' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-albums-manage')}
                  onClick={() => {
                    setFocus('fs-albums-manage');
                    onOpenAlbumPicker();
                  }}
                  className="min-h-[34px] shrink-0 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                >
                  Manage Albums
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">
                    Sync Background to Weather
                  </div>
                  <div className="mt-0.5 text-xs text-white/60">
                    Matches ticked albums against live forecast conditions and None-tagged art
                  </div>
                </div>
                <button
                  ref={setControlRef('fs-albums-sync')}
                  type="button"
                  data-tv-focus={focusedId === 'fs-albums-sync' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-albums-sync')}
                  onClick={() => {
                    setFocus('fs-albums-sync');
                    onUpdateSettings({
                      syncBackgroundToWeather: !settings.syncBackgroundToWeather,
                    });
                  }}
                  className={`min-h-[34px] shrink-0 rounded-xl px-3.5 text-xs font-semibold ${
                    settings.syncBackgroundToWeather
                      ? 'bg-white text-[#07080A]'
                      : 'border border-white/15 bg-white/8 text-white'
                  }`}
                >
                  {settings.syncBackgroundToWeather ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          );
          })()}

          {tab === 'slideshow' && (
            <SlideshowSettingsTab
              settings={settings}
              activeWeatherTag={activeWeatherTag}
              activePoolCount={activePoolCount}
              usedWeatherFallback={usedWeatherFallback}
              namedAlbums={namedAlbums}
              poolCounts={poolCounts}
              sourceCounts={sourceCounts}
              visibleSourceIds={visibleSourceIds}
              focusedId={focusedId}
              setFocus={setFocus}
              setControlRef={setControlRef}
              controlRefs={controlRefs}
              stockAmbientInfoBtnRef={stockAmbientInfoBtnRef}
              onOpenStockAmbientInfo={() => setShowStockAmbientInfoModal(true)}
              onUpdateSettings={onUpdateSettings}
              onChangeSlideshowInterval={onChangeSlideshowInterval}
              onToggleSlideshowPool={onToggleSlideshowPool}
              onToggleCustomAlbumPool={onToggleCustomAlbumPool}
              onSetAllSlideshowPools={onSetAllSlideshowPools}
              onToggleExcludedSource={onToggleExcludedSource}
              onClearExcludedSources={onClearExcludedSources}
            />
          )}

          {tab === 'apps' && (
            <div className="space-y-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="text-sm font-medium text-white">
                  Installed Apps ({apps.length})
                </div>
                <p className="mt-0.5 text-xs text-white/65">
                  Apps above the divider line in your Apps Drawer automatically appear
                  centered on the Default Home screen. Hold OK on any app to move it
                  above or below the line, inspect, or uninstall it.
                </p>
                {isNativeAndroid && nativeAppsError && (
                  <div className="mt-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-2.5 py-1.5 text-xs text-amber-200">
                    {nativeAppsError}
                  </div>
                )}
                {isNativeAndroid && !nativeAppsError && apps.length === 0 && !nativeAppsLoading && (
                  <div className="mt-2 rounded-xl border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white/75">
                    No launchable Android TV apps returned yet. Try refreshing below.
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    ref={setControlRef('fs-apps-drawer')}
                    type="button"
                    data-tv-focus={focusedId === 'fs-apps-drawer' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-apps-drawer')}
                    onClick={() => {
                      setFocus('fs-apps-drawer');
                      onOpenAppsEditMode();
                    }}
                    className="inline-flex min-h-[34px] items-center gap-2 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                  >
                    <span>Open Apps Drawer</span>
                  </button>

                  {isNativeAndroid ? (
                    onRefreshNativeApps && (
                      <button
                        ref={setControlRef('fs-apps-action')}
                        type="button"
                        disabled={nativeAppsLoading}
                        data-tv-focus={focusedId === 'fs-apps-action' ? 'true' : undefined}
                        onFocus={() => setFocus('fs-apps-action')}
                        onClick={() => {
                          setFocus('fs-apps-action');
                          onRefreshNativeApps();
                        }}
                        className="inline-flex min-h-[34px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/18 disabled:opacity-60"
                      >
                        <RefreshCw
                          size={14}
                          className={nativeAppsLoading ? 'animate-spin' : ''}
                        />
                        <span>
                          {nativeAppsLoading
                            ? 'Scanning Installed TV Apps…'
                            : 'Refresh Installed TV Apps'}
                        </span>
                      </button>
                    )
                  ) : (
                    <button
                      ref={setControlRef('fs-apps-action')}
                      type="button"
                      data-tv-focus={focusedId === 'fs-apps-action' ? 'true' : undefined}
                      onFocus={() => setFocus('fs-apps-action')}
                      onClick={() => {
                        setFocus('fs-apps-action');
                        onRestoreDefaultApps();
                      }}
                      className="inline-flex min-h-[34px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/18"
                    >
                      <RotateCcw size={14} />
                      <span>Restore Default Apps & Order</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={15} className="text-sky-200" />
                    <span className="text-sm font-medium text-white">
                      Home Button Override (No ADB)
                    </span>
                  </div>
                  {(() => {
                    if (!isNativeAndroid || !homeInterceptStatus?.supported) {
                      return (
                        <span className="rounded-md border border-white/15 bg-white/8 px-2 py-0.5 text-[11px] font-medium text-white/65">
                          Android TV Only
                        </span>
                      );
                    }
                    if (!homeInterceptStatus.accessibilityServiceEnabled) {
                      return (
                        <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200">
                          Accessibility Off
                        </span>
                      );
                    }
                    if (homeInterceptStatus.enabled) {
                      return (
                        <span className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                          Active
                        </span>
                      );
                    }
                    return (
                      <span className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/75">
                        Paused
                      </span>
                    );
                  })()}
                </div>

                <p className="mt-1 text-xs leading-relaxed text-white/65">
                  Intercepts your remote&apos;s Home button, stock-launcher returns, and TV
                  boot/wake-from-standby via Android Accessibility so Ambient TV opens
                  without ADB. Double-press Home while on Ambient TV to open the stock
                  launcher.
                </p>

                {isNativeAndroid &&
                  homeInterceptStatus?.supported &&
                  !homeInterceptStatus.accessibilityServiceEnabled && (
                    <div className="mt-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-100/90">
                      Open <span className="font-semibold text-white">TV Settings</span> →{' '}
                      <span className="font-semibold text-white">System</span> (or{' '}
                      <span className="font-semibold text-white">Device Preferences</span>) →{' '}
                      <span className="font-semibold text-white">Accessibility</span> and turn on{' '}
                      <span className="font-semibold text-white">Ambient TV Home Button</span>.
                    </div>
                  )}

                {homeInterceptNote && (
                  <div className="mt-2 rounded-xl border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white/75">
                    {homeInterceptNote}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    ref={setControlRef('fs-apps-home-intercept-toggle')}
                    type="button"
                    disabled={homeInterceptBusy}
                    data-tv-focus={
                      focusedId === 'fs-apps-home-intercept-toggle' ? 'true' : undefined
                    }
                    onFocus={() => setFocus('fs-apps-home-intercept-toggle')}
                    onClick={async () => {
                      setFocus('fs-apps-home-intercept-toggle');
                      if (!isNativeAndroid) {
                        setHomeInterceptNote(
                          'Home button interception is available on Android TV builds.'
                        );
                        return;
                      }
                      setHomeInterceptBusy(true);
                      setHomeInterceptNote(null);
                      try {
                        const nextEnabled = !(homeInterceptStatus?.enabled ?? true);
                        const updated = await setNativeHomeInterceptEnabled(nextEnabled);
                        setHomeInterceptStatus(updated);
                        if (!updated.accessibilityServiceEnabled && nextEnabled) {
                          setHomeInterceptNote(
                            'Preference saved. Enable Ambient TV Home Button in Accessibility Settings to take effect.'
                          );
                        }
                      } finally {
                        setHomeInterceptBusy(false);
                      }
                    }}
                    className={`min-h-[34px] rounded-xl px-3.5 text-xs font-semibold disabled:opacity-60 ${
                      homeInterceptStatus?.enabled !== false
                        ? 'bg-white text-[#07080A] hover:bg-white/90'
                        : 'border border-white/15 bg-white/8 text-white hover:bg-white/15'
                    }`}
                  >
                    Home Override:{' '}
                    {homeInterceptStatus?.enabled === false ? 'Off' : 'On'}
                  </button>

                  <button
                    ref={setControlRef('fs-apps-accessibility-settings')}
                    type="button"
                    data-tv-focus={
                      focusedId === 'fs-apps-accessibility-settings' ? 'true' : undefined
                    }
                    onFocus={() => setFocus('fs-apps-accessibility-settings')}
                    onClick={async () => {
                      setFocus('fs-apps-accessibility-settings');
                      setHomeInterceptNote(null);
                      const result = await openAndroidAccessibilitySettings();
                      if (!result.launched) {
                        setHomeInterceptNote(
                          result.reason === 'web-preview'
                            ? 'Android TV Settings can only be opened on an Android TV device.'
                            : 'Could not open Android TV Settings directly on this device.'
                        );
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/18"
                  >
                    <ExternalLink size={14} />
                    <span>Open TV Settings</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Tv size={15} className="text-sky-200" />
                    <span className="text-sm font-medium text-white">
                      Fast Wake Screen Cover (Display Over Apps)
                    </span>
                  </div>
                  {(() => {
                    if (!isNativeAndroid || !homeInterceptStatus?.supported) {
                      return (
                        <span className="rounded-md border border-white/15 bg-white/8 px-2 py-0.5 text-[11px] font-medium text-white/65">
                          Android TV Only
                        </span>
                      );
                    }
                    if (!homeInterceptStatus.wakeCoverEnabled) {
                      return (
                        <span className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/75">
                          Off
                        </span>
                      );
                    }
                    if (!homeInterceptStatus.overlayPermissionGranted) {
                      return (
                        <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200">
                          Permission Required
                        </span>
                      );
                    }
                    return (
                      <span className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                        Active
                      </span>
                    );
                  })()}
                </div>

                <p className="mt-1 text-xs leading-relaxed text-white/65">
                  Masks the stock launcher briefly on TV wake while Ambient TV loads
                  (and shows the animated Ambient TV logo if loading takes over 0.5s).
                  Off by default; Android overlay permission is only requested when you
                  turn this on.
                </p>

                {isNativeAndroid &&
                  homeInterceptStatus?.supported &&
                  homeInterceptStatus.wakeCoverEnabled &&
                  !homeInterceptStatus.overlayPermissionGranted && (
                    <div className="mt-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-100/90">
                      Grant <span className="font-semibold text-white">Display over other apps</span>{' '}
                      (under App Info → Special app access) for{' '}
                      <span className="font-semibold text-white">Ambient TV Launcher</span> to
                      enable the wake cover.
                    </div>
                  )}

                {wakeCoverNote && (
                  <div className="mt-2 rounded-xl border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white/75">
                    {wakeCoverNote}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    ref={setControlRef('fs-apps-wake-cover-toggle')}
                    type="button"
                    disabled={wakeCoverBusy}
                    data-tv-focus={
                      focusedId === 'fs-apps-wake-cover-toggle' ? 'true' : undefined
                    }
                    onFocus={() => setFocus('fs-apps-wake-cover-toggle')}
                    onClick={async () => {
                      setFocus('fs-apps-wake-cover-toggle');
                      if (!isNativeAndroid) {
                        setWakeCoverNote(
                          'Wake screen cover is available on Android TV builds.'
                        );
                        return;
                      }
                      setWakeCoverBusy(true);
                      setWakeCoverNote(null);
                      try {
                        const nextEnabled = !(homeInterceptStatus?.wakeCoverEnabled ?? false);
                        const updated = await setNativeWakeCoverEnabled(nextEnabled);
                        setHomeInterceptStatus(updated);
                        if (nextEnabled && !updated.overlayPermissionGranted) {
                          const launchRes = await openAndroidOverlaySettings();
                          if (!launchRes.launched) {
                            setWakeCoverNote(
                              'Could not open Display over other apps automatically. Open TV Settings → Apps → Special app access.'
                            );
                          }
                        }
                      } finally {
                        setWakeCoverBusy(false);
                      }
                    }}
                    className={`min-h-[34px] rounded-xl px-3.5 text-xs font-semibold disabled:opacity-60 ${
                      homeInterceptStatus?.wakeCoverEnabled
                        ? 'bg-white text-[#07080A] hover:bg-white/90'
                        : 'border border-white/15 bg-white/8 text-white hover:bg-white/15'
                    }`}
                  >
                    Wake Cover:{' '}
                    {homeInterceptStatus?.wakeCoverEnabled ? 'On' : 'Off'}
                  </button>

                  {isNativeAndroid &&
                    homeInterceptStatus?.supported &&
                    homeInterceptStatus.wakeCoverEnabled &&
                    !homeInterceptStatus.overlayPermissionGranted && (
                      <button
                        ref={setControlRef('fs-apps-overlay-settings')}
                        type="button"
                        data-tv-focus={
                          focusedId === 'fs-apps-overlay-settings' ? 'true' : undefined
                        }
                        onFocus={() => setFocus('fs-apps-overlay-settings')}
                        onClick={async () => {
                          setFocus('fs-apps-overlay-settings');
                          setWakeCoverNote(null);
                          const result = await openAndroidOverlaySettings();
                          if (!result.launched) {
                            setWakeCoverNote(
                              'Could not open Display over other apps settings on this device.'
                            );
                          }
                        }}
                        className="inline-flex min-h-[34px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/18"
                      >
                        <ExternalLink size={14} />
                        <span>Overlay Settings</span>
                      </button>
                    )}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <Gamepad2 size={14} className="shrink-0 text-white/80" aria-hidden="true" />
                      <span className="text-xs font-semibold text-white">
                        Arcade
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                          arcadeEnabled
                            ? 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200'
                            : 'border-white/20 bg-white/10 text-white/75'
                        }`}
                      >
                        {arcadeEnabled ? 'On' : 'Off'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-white/60">
                      Shows the Arcade button on the Apps Drawer divider line and lets you press Right past the end of a row to open games. Turning this off keeps all saved scores, progress, and avatars safely stored.
                    </p>
                  </div>
                  <button
                    ref={setControlRef('fs-apps-arcade-toggle')}
                    type="button"
                    aria-pressed={arcadeEnabled}
                    data-tv-focus={focusedId === 'fs-apps-arcade-toggle' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-apps-arcade-toggle')}
                    onClick={() => {
                      setFocus('fs-apps-arcade-toggle');
                      onToggleArcadeEnabled?.();
                    }}
                    className={`inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                      arcadeEnabled
                        ? 'bg-white text-[#07080A] hover:bg-white/90'
                        : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <span>{arcadeEnabled ? 'Arcade: On' : 'Arcade: Off'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'cleanup' && (
            <SmartCleanupTab
              apps={apps}
              isNativeAndroid={isNativeAndroid}
              config={cleanupConfig}
              onUpdateConfig={onUpdateCleanupConfig}
              lastResult={lastCleanupResult}
              running={cleanupRunning}
              notice={cleanupNotice}
              onRunNow={onRunCleanupNow}
              focusedId={focusedId}
              setFocus={setFocus}
              setControlRef={setControlRef}
            />
          )}

          {tab === 'github' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <img
                    src="/ambient-tv-icon.svg"
                    alt=""
                    aria-hidden="true"
                    className="h-8 w-8 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-white/55">Installed Version</div>
                    <div className="font-display text-base font-semibold text-white tabular-nums sm:text-lg">
                      v{installedVersion}
                    </div>
                  </div>
                </div>
                <button
                  ref={setControlRef('fs-github-check')}
                  type="button"
                  disabled={checkingUpdate}
                  data-tv-focus={focusedId === 'fs-github-check' ? 'true' : undefined}
                  onFocus={() => setFocus('fs-github-check')}
                  onClick={() => {
                    setFocus('fs-github-check');
                    void handleCheckUpdates();
                  }}
                  className="inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#07080A] hover:bg-white/90 disabled:opacity-60"
                >
                  <RefreshCw
                    size={14}
                    className={checkingUpdate ? 'animate-spin' : ''}
                  />
                  <span>
                    {checkingUpdate ? 'Checking…' : 'Check for Updates'}
                  </span>
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-white">
                        Include Beta / Pre-release builds
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                          updateChannel === 'beta'
                            ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                            : 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200'
                        }`}
                      >
                        {updateChannel === 'beta' ? 'Beta' : 'Stable'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-white/60">
                      Beta receives every automated build and may be less stable. Stable only checks promoted releases.
                    </p>
                  </div>
                  <button
                    ref={setControlRef('fs-github-channel-toggle')}
                    type="button"
                    aria-pressed={updateChannel === 'beta'}
                    data-tv-focus={focusedId === 'fs-github-channel-toggle' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-github-channel-toggle')}
                    onClick={() => {
                      setFocus('fs-github-channel-toggle');
                      handleToggleUpdateChannel();
                    }}
                    className={`inline-flex min-h-[34px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                      updateChannel === 'beta'
                        ? 'bg-white text-[#07080A] hover:bg-white/90'
                        : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <span>
                      {updateChannel === 'beta' ? 'Beta: On' : 'Beta: Off'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
                <label
                  htmlFor="github-release-repo"
                  className="block text-xs font-semibold text-white"
                >
                  GitHub Releases Repository
                </label>
                <p className="mt-0.5 text-xs text-white/60">
                  GitHub repo (<code>owner/repo</code>) where APK releases are published (auto-configured on CI builds).
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    ref={setControlRef('fs-github-repo-input')}
                    id="github-release-repo"
                    type="text"
                    value={repoInput}
                    data-tv-focus={focusedId === 'fs-github-repo-input' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-github-repo-input')}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        isActivelyEditingTextElement(e.currentTarget)
                      ) {
                        e.preventDefault();
                        armTextInputBorderOnly(e.currentTarget);
                      }
                    }}
                    onChange={(e) => setRepoInput(e.target.value)}
                    placeholder="owner/ambient-tv-launcher"
                    className="min-h-[36px] flex-1 scroll-my-4 rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none sm:text-sm"
                  />
                  <button
                    ref={setControlRef('fs-github-repo-save')}
                    type="button"
                    data-tv-focus={focusedId === 'fs-github-repo-save' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-github-repo-save')}
                    onClick={() => {
                      setFocus('fs-github-repo-save');
                      const slug = parseGithubRepoSlug(repoInput);
                      if (!slug) {
                        setUpdateError(
                          'Enter a valid public GitHub repository as owner/repo.'
                        );
                        return;
                      }
                      setUpdateError(null);
                      setRepoInput(slug);
                      onUpdateSettings({ publicReleaseRepo: slug });
                    }}
                    className="min-h-[36px] shrink-0 scroll-my-4 rounded-xl border border-white/15 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/20"
                  >
                    Save
                  </button>
                </div>
              </div>

              {updateNotice && (
                <div className="rounded-xl border border-white/15 bg-white/[0.05] p-2.5 text-xs leading-relaxed text-white/80">
                  {updateNotice}
                </div>
              )}

              {updateError && (
                <div className="rounded-xl border border-amber-400/35 bg-amber-500/12 p-2.5 text-xs text-amber-200">
                  {updateError}
                </div>
              )}

              {latestRelease && (
                <div className="rounded-xl border border-white/15 bg-black/35 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2
                        size={16}
                        className={
                          hasNewerVersion ? 'text-amber-300' : 'text-emerald-300'
                        }
                      />
                      <span className="text-sm font-semibold text-white">
                        {hasNewerVersion
                          ? `Update available · ${latestRelease.tagName}`
                          : `Up to date · ${latestRelease.tagName}`}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                          latestRelease.isPrerelease
                            ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                            : 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200'
                        }`}
                      >
                        {latestRelease.isPrerelease ? 'Beta' : 'Stable'}
                      </span>
                      {hasNewerVersion && newerReleases.length > 1 && (
                        <span className="rounded-md border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 tabular-nums">
                          {newerReleases.length} updates since v{installedVersion}
                        </span>
                      )}
                    </div>
                    {latestRelease.publishedAt && (
                      <span className="text-xs text-white/55">
                        Published {latestRelease.publishedAt}
                      </span>
                    )}
                  </div>

                  {isNativeAndroid &&
                    (installStage === 'downloading' || installStage === 'verifying') && (
                      <div className="mt-3 rounded-xl border border-white/15 bg-white/[0.04] p-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-white/85">
                          <span>
                            {installStage === 'verifying'
                              ? 'Verifying APK package…'
                              : `Downloading update… ${downloadProgress?.percent ?? 0}%`}
                          </span>
                          {downloadProgress && downloadProgress.bytesDownloaded > 0 && (
                            <span className="text-[11px] text-white/60 tabular-nums">
                              {formatMegabytes(downloadProgress.bytesDownloaded)}
                              {downloadProgress.totalBytes > 0
                                ? ` / ${formatMegabytes(downloadProgress.totalBytes)}`
                                : ''}
                            </span>
                          )}
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/12">
                          <div
                            className="h-full rounded-full bg-white transition-all duration-150"
                            style={{
                              width: `${
                                installStage === 'verifying'
                                  ? 100
                                  : Math.max(4, downloadProgress?.percent ?? 0)
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                  {isNativeAndroid && installStage === 'permission-required' && (
                    <div className="mt-3 rounded-xl border border-amber-400/35 bg-amber-500/12 p-3 text-xs leading-relaxed text-amber-100">
                      <div className="flex items-center gap-2 font-semibold text-amber-200">
                        <ShieldCheck size={15} className="shrink-0" />
                        <span>
                          {installPermGranted
                            ? 'Install permission enabled — ready to update'
                            : 'Allow app installs on this TV (one-time setup)'}
                        </span>
                      </div>
                      <p className="mt-1 text-amber-100/85">
                        {installPermGranted
                          ? 'Your verified APK is ready in cache. Select Install Downloaded Update below to open Android’s installer.'
                          : 'Enable "Install unknown apps" for Ambient TV Launcher in Android TV Settings, then press Back to return and select Install Downloaded Update.'}
                      </p>
                    </div>
                  )}

                  {isNativeAndroid && installStage === 'installer-launched' && !installError && (
                    <p className="mt-2.5 text-xs text-emerald-300">
                      Opened Android’s installer — confirm Update on your TV screen to finish.
                    </p>
                  )}

                  {installError && (
                    <div className="mt-2.5 rounded-xl border border-amber-400/35 bg-amber-500/12 p-2.5 text-xs text-amber-200">
                      {installError}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {hasNewerVersion &&
                      latestRelease.apkUrl &&
                      (isNativeAndroid ? (
                        installStage === 'downloading' || installStage === 'verifying' ? (
                          <button
                            ref={setControlRef('fs-github-cancel')}
                            type="button"
                            disabled={installStage === 'verifying'}
                            data-tv-focus={focusedId === 'fs-github-cancel' ? 'true' : undefined}
                            onFocus={() => setFocus('fs-github-cancel')}
                            onClick={() => {
                              setFocus('fs-github-cancel');
                              void cancelNativeUpdateDownload();
                            }}
                            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-xs font-medium text-white hover:bg-white/18 disabled:opacity-50"
                          >
                            <X size={14} />
                            <span>
                              {installStage === 'verifying' ? 'Verifying…' : 'Cancel Download'}
                            </span>
                          </button>
                        ) : installStage === 'permission-required' ? (
                          <>
                            {!installPermGranted && (
                              <button
                                ref={setControlRef('fs-github-allow')}
                                type="button"
                                data-tv-focus={focusedId === 'fs-github-allow' ? 'true' : undefined}
                                onFocus={() => setFocus('fs-github-allow')}
                                onClick={() => {
                                  setFocus('fs-github-allow');
                                  void openNativeInstallPermissionSettings();
                                }}
                                className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                              >
                                <ShieldCheck size={14} />
                                <span>Allow App Installs</span>
                              </button>
                            )}
                            <button
                              ref={(el) => {
                                installActionBtnRef.current = el;
                                controlRefs.current['fs-github-install'] = el;
                              }}
                              type="button"
                              data-tv-focus={focusedId === 'fs-github-install' ? 'true' : undefined}
                              onFocus={() => setFocus('fs-github-install')}
                              onClick={() => {
                                setFocus('fs-github-install');
                                void handleDownloadAndInstall();
                              }}
                              className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl px-4 text-xs font-semibold ${
                                installPermGranted
                                  ? 'bg-white text-[#07080A] hover:bg-white/90'
                                  : 'border border-white/20 bg-white/10 text-white hover:bg-white/18'
                              }`}
                            >
                              <Download size={14} />
                              <span>Install Downloaded Update</span>
                            </button>
                          </>
                        ) : (
                          <button
                            ref={(el) => {
                              installActionBtnRef.current = el;
                              controlRefs.current['fs-github-install'] = el;
                            }}
                            type="button"
                            data-tv-focus={focusedId === 'fs-github-install' ? 'true' : undefined}
                            onFocus={() => setFocus('fs-github-install')}
                            onClick={() => {
                              setFocus('fs-github-install');
                              void handleDownloadAndInstall();
                            }}
                            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                          >
                            <Download size={14} />
                            <span>
                              {cachedUpdateReady
                                ? `Install ${latestRelease.apkName || 'Update'}`
                                : `Download & Install ${latestRelease.apkName || 'APK'}`}
                            </span>
                          </button>
                        )
                      ) : (
                        <a
                          ref={setControlRef('fs-github-download')}
                          href={latestRelease.apkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-tv-focus={focusedId === 'fs-github-download' ? 'true' : undefined}
                          onFocus={() => setFocus('fs-github-download')}
                          onClick={() => setFocus('fs-github-download')}
                          className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
                        >
                          <Download size={14} />
                          <span>
                            Download {latestRelease.apkName || 'APK'}
                          </span>
                        </a>
                      ))}
                    <a
                      ref={setControlRef('fs-github-release-link')}
                      href={latestRelease.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-tv-focus={focusedId === 'fs-github-release-link' ? 'true' : undefined}
                      onFocus={() => setFocus('fs-github-release-link')}
                      onClick={() => setFocus('fs-github-release-link')}
                      className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-white/15 bg-white/8 px-4 text-xs font-medium text-white hover:bg-white/15"
                    >
                      <span>View Release</span>
                      <ExternalLink size={14} />
                    </a>
                  </div>

                  {hasNewerVersion &&
                    (newerReleases.length > 1 ? (
                      <div className="mt-3 space-y-2.5 border-t border-white/10 pt-3">
                        <div className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">
                          Changes since v{installedVersion}
                        </div>
                        {newerReleases.map((rel, idx) => {
                          const displayTitle = formatReleaseDisplayTitle(
                            rel.title,
                            rel.tagName
                          );
                          const controlId = `fs-github-ver-${idx}`;
                          return (
                            <div
                              key={rel.tagName}
                              className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-white">
                                    {rel.tagName}
                                  </span>
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                                      rel.isPrerelease
                                        ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                                        : 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200'
                                    }`}
                                  >
                                    {rel.isPrerelease ? 'Beta' : 'Stable'}
                                  </span>
                                  {idx === 0 && (
                                    <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/90 uppercase">
                                      Latest
                                    </span>
                                  )}
                                  {rel.publishedAt && (
                                    <span className="text-[11px] text-white/50">
                                      {rel.publishedAt}
                                    </span>
                                  )}
                                </div>
                                <a
                                  ref={setControlRef(controlId)}
                                  href={rel.htmlUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  data-tv-focus={focusedId === controlId ? 'true' : undefined}
                                  onFocus={() => setFocus(controlId)}
                                  onClick={() => setFocus(controlId)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1 text-[11px] font-medium text-white/85 hover:bg-white/15"
                                >
                                  <ExternalLink size={11} />
                                  <span>Notes</span>
                                </a>
                              </div>
                              {displayTitle && (
                                <div className="mt-1.5 text-xs font-semibold leading-snug text-white/95">
                                  {displayTitle}
                                </div>
                              )}
                              {rel.notes && renderFormattedReleaseNotes(rel.notes, true)}
                            </div>
                          );
                        })}
                        {hasMoreHistoricReleases && (
                          <p className="text-[11px] text-white/50">
                            Showing the 30 most recent releases — open GitHub to browse older builds.
                          </p>
                        )}
                      </div>
                    ) : (
                      <>
                        {(() => {
                          const displayTitle = formatReleaseDisplayTitle(
                            latestRelease.title,
                            latestRelease.tagName
                          );
                          return displayTitle ? (
                            <div className="mt-3 border-t border-white/10 pt-2.5 text-sm font-semibold leading-snug text-white">
                              {displayTitle}
                            </div>
                          ) : null;
                        })()}

                        {latestRelease.notes && renderFormattedReleaseNotes(latestRelease.notes)}
                      </>
                    ))}
                </div>
              )}

              {/* Troubleshooting Event Log */}
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-white">
                        Troubleshooting Event Log
                      </span>
                      <span className="font-mono text-[11px] text-white/55 tabular-nums">
                        {settings.troubleshootingLogEnabled ? 'Recording On' : 'Recording Off'}
                        {diagStatus
                          ? ` · ${diagStatus.entryCount} / ${diagStatus.maxEntries} events · ${(
                              diagStatus.sizeBytes / 1024
                            ).toFixed(1)} KB / ${Math.round(diagStatus.maxBytes / 1024)} KB`
                          : ` · 0 / ${DIAGNOSTICS_MAX_ENTRIES} events · 0.0 KB / ${Math.round(
                              DIAGNOSTICS_MAX_BYTES / 1024
                            )} KB`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-white/60">
                      Opt-in local log for freezes (&gt;1.5s), 15s freeze restarts, WebView
                      crashes, memory trims, and anonymous navigation actions. Stores zero
                      personal data and auto-trims older entries at the cap.
                    </p>
                  </div>
                  <button
                    ref={setControlRef('fs-github-diag-toggle')}
                    type="button"
                    disabled={diagBusy}
                    data-tv-focus={focusedId === 'fs-github-diag-toggle' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-github-diag-toggle')}
                    onClick={() => {
                      setFocus('fs-github-diag-toggle');
                      const nextEnabled = !settings.troubleshootingLogEnabled;
                      setDiagBusy(true);
                      onUpdateSettings({ troubleshootingLogEnabled: nextEnabled });
                      void syncDiagnosticsEnabledToPlatform(nextEnabled)
                        .then((snap) => setDiagStatus(snap))
                        .finally(() => setDiagBusy(false));
                    }}
                    className={`inline-flex min-h-[36px] shrink-0 scroll-my-3 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      settings.troubleshootingLogEnabled
                        ? 'bg-white text-[#07080A] hover:bg-white/90'
                        : 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <span>
                      {settings.troubleshootingLogEnabled
                        ? 'Event Logging: On'
                        : 'Event Logging: Off'}
                    </span>
                  </button>
                </div>

                <div className="mt-2.5 border-t border-white/10 pt-2.5">
                  <div className="text-[11px] font-medium text-white/55">
                    Save location
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[11px] text-white/80 select-all">
                    {diagStatus?.savePath ||
                      (isNativeAndroid
                        ? 'Download/AmbientTV/ambient-tv-events-YYYY-MM-DD_HH-mm-ss.log (keeps last 5)'
                        : 'Browser localStorage (web preview)')}
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    ref={(el) => {
                      diagViewBtnRef.current = el;
                      controlRefs.current['fs-github-diag-view'] = el;
                    }}
                    type="button"
                    data-tv-focus={focusedId === 'fs-github-diag-view' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-github-diag-view')}
                    onClick={() => {
                      setFocus('fs-github-diag-view');
                      setShowDiagLogModal(true);
                    }}
                    className="inline-flex min-h-[36px] scroll-my-3 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/20"
                  >
                    <FileText size={14} />
                    <span>View Recent Events</span>
                  </button>
                  <button
                    ref={setControlRef('fs-github-diag-clear')}
                    type="button"
                    disabled={diagBusy}
                    data-tv-focus={focusedId === 'fs-github-diag-clear' ? 'true' : undefined}
                    onFocus={() => setFocus('fs-github-diag-clear')}
                    onClick={() => {
                      setFocus('fs-github-diag-clear');
                      setDiagBusy(true);
                      void clearDiagnosticsEvents()
                        .then((snap) => setDiagStatus(snap))
                        .finally(() => setDiagBusy(false));
                    }}
                    className="inline-flex min-h-[36px] scroll-my-3 items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/12 px-3.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    <span>Clear Log</span>
                  </button>
                </div>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>

      {showCapQrModal && (
        <QrPasteModal
          fieldLabel="CAP Warning Feed URL"
          requireHttpsOnly
          onReceiveUrl={(receivedUrl) => {
            setCapFeedInput(receivedUrl);
            setCapFeedback({
              type: 'ok',
              message: 'Pasted from phone — review the URL and select Save Feed to verify and apply.',
            });
          }}
          onClose={(receivedCount = 0) => {
            setShowCapQrModal(false);
            if (receivedCount > 0) {
              setFocus('fs-weather-cap-save');
              requestAnimationFrame(() => {
                if (
                  document.activeElement === document.body ||
                  !document.activeElement
                ) {
                  capSaveBtnRef.current?.focus({ preventScroll: true });
                }
              });
            } else {
              setFocus('fs-weather-cap-qr');
              requestAnimationFrame(() => {
                if (
                  document.activeElement === document.body ||
                  !document.activeElement
                ) {
                  capQrBtnRef.current?.focus({ preventScroll: true });
                }
              });
            }
          }}
        />
      )}

      {showDiagLogModal && (
        <TroubleshootingLogModal
          enabled={Boolean(settings.troubleshootingLogEnabled)}
          onStatusSynced={setDiagStatus}
          onClose={() => {
            setShowDiagLogModal(false);
            setFocus('fs-github-diag-view');
            requestAnimationFrame(() => {
              diagViewBtnRef.current?.focus({ preventScroll: true });
            });
          }}
        />
      )}

      {showStockAmbientInfoModal && (
        <StockAmbientInfoModal
          closeBtnRef={stockAmbientInfoCloseRef}
          onClose={() => {
            setShowStockAmbientInfoModal(false);
            setFocus('fs-slide-ambient-prevent-stock-info');
            requestAnimationFrame(() =>
              stockAmbientInfoBtnRef.current?.focus({ preventScroll: true })
            );
          }}
        />
      )}
    </div>
  );
  }
);

FullSettingsModal.displayName = 'FullSettingsModal';
