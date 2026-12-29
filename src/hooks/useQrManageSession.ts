import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CURATED_CATEGORIES, CURATED_CATEGORY_LABELS } from '../data/defaults';
import { isNativeAndroidPlatform } from '../services/nativeApps';
import {
  addAndroidQrManageFinishedListener,
  addAndroidQrManageLibraryListener,
  addAndroidQrManagePairedListener,
  QrManageApplyPayload,
  QrManageLibrarySnapshot,
  QrManageLibrarySnapshotItem,
  QrPasteSessionInfo,
  saveAndroidQrManageThumbnail,
  setAndroidQrManageBackgroundMode,
  startAndroidQrManageLibrarySession,
  stopAndroidQrManageLibrarySession,
  updateAndroidQrManageLibrarySession,
} from '../services/systemSettings';
import { getEffectiveWeatherTags } from '../services/wallpaperCatalogService';
import {
  AlbumBrowseFilter,
  CuratedCategory,
  WallpaperItem,
  WeatherTag,
} from '../types/launcher';
import {
  getAlbumPoolKey,
  normalizeAlbumName,
  resolveWallpaperThumbnailUrl,
  subscribeLocalPhotos,
} from '../utils/albumStorage';
import { isPolyHavenCropRef } from '../utils/equirectCrop';
import { isSafeHttpUrl } from '../utils/urlValidation';

export interface QrManageSessionController {
  isNative: boolean;
  session: QrPasteSessionInfo | null;
  loading: boolean;
  error: string | null;
  paired: boolean;
  backgroundActive: boolean;
  appliedRounds: number;
  applying: boolean;
  lastSummary: string | null;
  totalItems: number;
  ensureStarted: (opts?: {
    initialCategoryFilter?: AlbumBrowseFilter;
    initialWeatherFilter?: WeatherTag | 'all' | 'matches-now';
    initialEditItemId?: string;
  }) => Promise<void>;
  restartSession: (opts?: {
    initialCategoryFilter?: AlbumBrowseFilter;
    initialWeatherFilter?: WeatherTag | 'all' | 'matches-now';
    initialEditItemId?: string;
  }) => Promise<void>;
  keepInBackground: () => Promise<void>;
  disconnect: () => Promise<void>;
}

interface UseQrManageSessionOptions {
  curatedWallpapers: WallpaperItem[];
  localWallpapers: WallpaperItem[];
  customUrlWallpapers: WallpaperItem[];
  activeWallpaperId: string;
  lockedWallpaperIds: string[];
  weatherTagsMap: Record<string, WeatherTag[]>;
  activeWeatherTag: WeatherTag | null;
  onApplyBatch: (payload: QrManageApplyPayload) => Promise<void>;
}

function makeThumbKey(id: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < id.length; i++) {
    const code = id.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `t_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

async function renderCompactThumbBase64(
  sourceUrl: string,
  cropScale?: number
): Promise<string | null> {
  if (!sourceUrl || typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      if (!iw || !ih) {
        finish(null);
        return;
      }
      try {
        const outW = 320;
        const outH = 180;
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        const targetRatio = outW / outH;
        const srcRatio = iw / ih;
        let sx = 0;
        let sy = 0;
        let sw = iw;
        let sh = ih;
        if (srcRatio > targetRatio) {
          sw = ih * targetRatio;
          sx = (iw - sw) * 0.5;
        } else if (srcRatio < targetRatio) {
          sh = iw / targetRatio;
          sy = (ih - sh) * 0.5;
        }
        if (cropScale && cropScale > 1.01) {
          const nextSw = sw / cropScale;
          const nextSh = sh / cropScale;
          sx += (sw - nextSw) * 0.5;
          sy += (sh - nextSh) * 0.5;
          sw = nextSw;
          sh = nextSh;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        finish(dataUrl);
      } catch {
        finish(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    img.src = sourceUrl;
  });
}

function summarizeBatch(payload: QrManageApplyPayload): string {
  const parts: string[] = [];
  const k = payload.keepIds.length;
  const uk = payload.unkeepIds.length;
  const d = payload.deleteIds.length;
  const e = payload.edits.length;
  if (k > 0) parts.push(`${k} kept`);
  if (uk > 0) parts.push(`${uk} unkept`);
  if (d > 0) parts.push(`${d} deleted`);
  if (e > 0) parts.push(`${e} edited`);
  return parts.length > 0 ? parts.join(' · ') : 'Synced library';
}

export function useQrManageSession({
  curatedWallpapers,
  localWallpapers,
  customUrlWallpapers,
  activeWallpaperId,
  lockedWallpaperIds,
  weatherTagsMap,
  activeWeatherTag,
  onApplyBatch,
}: UseQrManageSessionOptions): QrManageSessionController {
  const isNative = isNativeAndroidPlatform();
  const [session, setSession] = useState<QrPasteSessionInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paired, setPaired] = useState(false);
  const [backgroundActive, setBackgroundActive] = useState(false);
  const [appliedRounds, setAppliedRounds] = useState(0);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [commitRev, setCommitRev] = useState(0);
  const [localThumbRev, setLocalThumbRev] = useState(0);
  const [initialCategoryFilter, setInitialCategoryFilter] =
    useState<AlbumBrowseFilter>('all');
  const [initialWeatherFilter, setInitialWeatherFilter] = useState<
    WeatherTag | 'all' | 'matches-now'
  >('all');
  const [initialEditItemId, setInitialEditItemId] = useState<string | undefined>(
    undefined
  );
  const [initialEditNonce, setInitialEditNonce] = useState<number | undefined>(
    undefined
  );

  const activeTokenRef = useRef<string | null>(null);
  const appliedRoundsRef = useRef(0);
  const versionRef = useRef(1);
  const pendingAckSeqRef = useRef(0);
  const editNonceRef = useRef(0);
  const uploadedThumbsRef = useRef<Set<string>>(new Set());
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const startInFlightRef = useRef(false);

  const onApplyBatchRef = useRef(onApplyBatch);
  onApplyBatchRef.current = onApplyBatch;

  const allCombined = useMemo(
    () => [...curatedWallpapers, ...localWallpapers, ...customUrlWallpapers],
    [curatedWallpapers, localWallpapers, customUrlWallpapers]
  );

  const { namedAlbums, categoryOptions } = useMemo(() => {
    const albumMap = new Map<string, { key: string; label: string; count: number }>();
    for (const item of [...localWallpapers, ...customUrlWallpapers]) {
      const key = getAlbumPoolKey(item.album);
      if (!key) continue;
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
    }
    const sortedAlbums = Array.from(albumMap.values()).sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    );
    const catCounts = new Map<CuratedCategory, number>();
    for (const item of curatedWallpapers) {
      if (item.category) {
        catCounts.set(item.category, (catCounts.get(item.category) ?? 0) + 1);
      }
    }
    const options: Array<{ value: AlbumBrowseFilter; label: string; count: number }> = [
      { value: 'all', label: 'All Categories', count: allCombined.length },
      ...CURATED_CATEGORIES.map((cat) => ({
        value: cat,
        label: CURATED_CATEGORY_LABELS[cat],
        count: catCounts.get(cat) ?? 0,
      })),
      { value: 'local-album', label: 'Local Photos', count: localWallpapers.length },
      { value: 'custom-urls', label: 'Custom URLs', count: customUrlWallpapers.length },
      ...sortedAlbums.map((album) => ({
        value: `album:${album.key}` as AlbumBrowseFilter,
        label: `Album: ${album.label}`,
        count: album.count,
      })),
    ];
    return { namedAlbums: sortedAlbums, categoryOptions: options };
  }, [allCombined.length, curatedWallpapers, localWallpapers, customUrlWallpapers]);

  const snapshot = useMemo<QrManageLibrarySnapshot>(() => {
    const lockedSet = new Set(lockedWallpaperIds);
    const items: QrManageLibrarySnapshotItem[] = allCombined.map((item) => {
      const categoryLabel =
        item.sourceType === 'curated' && item.category
          ? CURATED_CATEGORY_LABELS[item.category]
          : item.sourceType === 'local-album'
          ? 'Local Photo'
          : 'Custom URL';
      const resolvedUrl = resolveWallpaperThumbnailUrl(item.imageUrl);
      const needsLocalThumb =
        item.sourceType === 'local-album' ||
        isPolyHavenCropRef(item.imageUrl) ||
        !isSafeHttpUrl(resolvedUrl);

      const isLocalPhoto = item.sourceType === 'local-album';
      const hasCoords =
        typeof item.latitude === 'number' &&
        Number.isFinite(item.latitude) &&
        typeof item.longitude === 'number' &&
        Number.isFinite(item.longitude);

      return {
        id: item.id,
        title: item.title,
        creator: item.creator,
        sourceType: item.sourceType,
        ...(item.category ? { category: item.category } : {}),
        categoryLabel,
        ...(item.album ? { album: item.album } : {}),
        ...(isLocalPhoto && item.description ? { description: item.description } : {}),
        ...(isLocalPhoto && item.locationLabel ? { locationLabel: item.locationLabel } : {}),
        ...(isLocalPhoto && hasCoords
          ? { latitude: item.latitude, longitude: item.longitude }
          : {}),
        ...(isLocalPhoto && item.takenAt ? { takenAt: item.takenAt } : {}),
        weatherTags: getEffectiveWeatherTags(item, weatherTagsMap),
        locked: lockedSet.has(item.id),
        isActive: item.id === activeWallpaperId,
        editableMeta:
          item.sourceType === 'local-album' || item.sourceType === 'custom-urls',
        previewUrl: !needsLocalThumb && isSafeHttpUrl(resolvedUrl) ? resolvedUrl : '',
        ...(needsLocalThumb ? { thumbKey: makeThumbKey(item.id) } : {}),
      };
    });

    versionRef.current += 1;
    return {
      version: versionRef.current,
      ackBatchSeq: pendingAckSeqRef.current,
      initialCategoryFilter,
      initialWeatherFilter,
      ...(initialEditItemId ? { initialEditItemId, initialEditNonce } : {}),
      ...(activeWeatherTag ? { activeWeatherTag } : {}),
      namedAlbums,
      categoryOptions,
      items,
    };
  }, [
    allCombined,
    activeWallpaperId,
    lockedWallpaperIds,
    weatherTagsMap,
    namedAlbums,
    categoryOptions,
    initialCategoryFilter,
    initialWeatherFilter,
    initialEditItemId,
    initialEditNonce,
    activeWeatherTag,
  ]);

  const snapshotRef = useRef<QrManageLibrarySnapshot>(snapshot);
  snapshotRef.current = snapshot;

  // Keep native listeners mounted only while a session exists so idle launcher has zero overhead.
  const hasActiveSession = Boolean(session);

  useEffect(() => {
    if (!hasActiveSession) return;
    return subscribeLocalPhotos(() => {
      setLocalThumbRev((r) => r + 1);
    });
  }, [hasActiveSession]);

  useEffect(() => {
    if (!isNative || !hasActiveSession) return;
    let disposed = false;
    let removeApply: (() => void) | null = null;
    let removePaired: (() => void) | null = null;
    let removeFinished: (() => void) | null = null;

    void addAndroidQrManageLibraryListener((payload) => {
      if (disposed) return;
      if (!activeTokenRef.current || payload.token !== activeTokenRef.current) return;

      queueRef.current = queueRef.current.then(async () => {
        if (disposed || !activeTokenRef.current || payload.token !== activeTokenRef.current) {
          return;
        }
        setApplying(true);
        setError(null);
        try {
          await onApplyBatchRef.current(payload);
          pendingAckSeqRef.current = Math.max(
            pendingAckSeqRef.current,
            Number(payload.batchSeq) || 0
          );
          appliedRoundsRef.current += 1;
          if (!disposed) {
            setAppliedRounds(appliedRoundsRef.current);
            setLastSummary(summarizeBatch(payload));
            setCommitRev((r) => r + 1);
          }
        } catch {
          if (!disposed) {
            setError('Failed to apply one of the phone library updates.');
          }
        } finally {
          if (!disposed) {
            setApplying(false);
          }
        }
      });
    }).then((unsub) => {
      if (disposed) unsub();
      else removeApply = unsub;
    });

    void addAndroidQrManagePairedListener((evt) => {
      if (disposed) return;
      if (!activeTokenRef.current || evt.token !== activeTokenRef.current) return;
      if (evt.paired) setPaired(true);
    }).then((unsub) => {
      if (disposed) unsub();
      else removePaired = unsub;
    });

    void addAndroidQrManageFinishedListener((evt) => {
      if (disposed) return;
      if (!activeTokenRef.current || evt.token !== activeTokenRef.current) return;
      activeTokenRef.current = null;
      uploadedThumbsRef.current.clear();
      pendingAckSeqRef.current = 0;
      setSession(null);
      setPaired(false);
      setBackgroundActive(false);
      setApplying(false);
      setError(
        evt.reason === 'timeout'
          ? 'Phone session timed out after inactivity.'
          : null
      );
    }).then((unsub) => {
      if (disposed) unsub();
      else removeFinished = unsub;
    });

    return () => {
      disposed = true;
      if (removeApply) removeApply();
      if (removePaired) removePaired();
      if (removeFinished) removeFinished();
    };
  }, [isNative, hasActiveSession]);

  // Push fresh library snapshot (+ batch acknowledgment) whenever TV state updates
  useEffect(() => {
    if (!isNative || !session || activeTokenRef.current !== session.token) return;
    const ackSeq = pendingAckSeqRef.current;
    void updateAndroidQrManageLibrarySession(
      {
        ...snapshot,
        ackBatchSeq: ackSeq,
      },
      ackSeq > 0 ? ackSeq : undefined
    );
  }, [isNative, session, snapshot, commitRev]);

  // Stream compact JPEG thumbnails for local photos and cropped panoramas
  useEffect(() => {
    if (!isNative || !session || activeTokenRef.current !== session.token) return;
    let cancelled = false;

    const pendingItems = allCombined
      .map((w) => {
        const key = makeThumbKey(w.id);
        const resolvedUrl = resolveWallpaperThumbnailUrl(w.imageUrl);
        const needsLocalThumb =
          w.sourceType === 'local-album' ||
          isPolyHavenCropRef(w.imageUrl) ||
          !isSafeHttpUrl(resolvedUrl);
        if (!needsLocalThumb || !resolvedUrl || uploadedThumbsRef.current.has(key)) {
          return null;
        }
        return {
          key,
          sourceUrl: resolvedUrl,
          cropScale: w.cropScale,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    if (pendingItems.length === 0) return;

    void (async () => {
      for (let i = 0; i < pendingItems.length; i += 3) {
        if (cancelled || activeTokenRef.current !== session.token) return;
        const batch = pendingItems.slice(i, i + 3);
        await Promise.all(
          batch.map(async (entry) => {
            if (cancelled) return;
            const dataB64 = await renderCompactThumbBase64(
              entry.sourceUrl,
              entry.cropScale
            );
            if (cancelled || !dataB64 || activeTokenRef.current !== session.token) {
              return;
            }
            await saveAndroidQrManageThumbnail(entry.key, dataB64);
            uploadedThumbsRef.current.add(entry.key);
          })
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isNative, session, allCombined, localThumbRev]);

  const startInternal = useCallback(
    async (opts?: {
      initialCategoryFilter?: AlbumBrowseFilter;
      initialWeatherFilter?: WeatherTag | 'all' | 'matches-now';
      initialEditItemId?: string;
    }) => {
      if (!isNative || startInFlightRef.current) return;
      startInFlightRef.current = true;
      setLoading(true);
      setError(null);
      setPaired(false);
      setBackgroundActive(false);
      activeTokenRef.current = null;
      uploadedThumbsRef.current.clear();
      pendingAckSeqRef.current = 0;

      const nextCat = opts?.initialCategoryFilter ?? initialCategoryFilter;
      const nextW = opts?.initialWeatherFilter ?? initialWeatherFilter;
      const nextEditId = opts?.initialEditItemId?.trim() || undefined;
      const nextEditNonce = nextEditId ? ++editNonceRef.current : undefined;
      setInitialCategoryFilter(nextCat);
      setInitialWeatherFilter(nextW);
      setInitialEditItemId(nextEditId);
      setInitialEditNonce(nextEditNonce);

      try {
        const {
          initialEditItemId: _prevEditId,
          initialEditNonce: _prevEditNonce,
          ...baseSnap
        } = snapshotRef.current;
        const initSnap: QrManageLibrarySnapshot = {
          ...baseSnap,
          ackBatchSeq: 0,
          initialCategoryFilter: nextCat,
          initialWeatherFilter: nextW,
          ...(nextEditId
            ? { initialEditItemId: nextEditId, initialEditNonce: nextEditNonce }
            : {}),
        };
        const next = await startAndroidQrManageLibrarySession(initSnap);
        activeTokenRef.current = next.token;
        setSession(next);
      } catch (err) {
        setSession(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Could not start the local Wi-Fi library manager on this TV.'
        );
      } finally {
        startInFlightRef.current = false;
        setLoading(false);
      }
    },
    [isNative, initialCategoryFilter, initialWeatherFilter]
  );

  const ensureStarted = useCallback(
    async (opts?: {
      initialCategoryFilter?: AlbumBrowseFilter;
      initialWeatherFilter?: WeatherTag | 'all' | 'matches-now';
      initialEditItemId?: string;
    }) => {
      if (!isNative) return;
      if (activeTokenRef.current && session) {
        if (opts?.initialCategoryFilter) {
          setInitialCategoryFilter(opts.initialCategoryFilter);
        }
        if (opts?.initialWeatherFilter) {
          setInitialWeatherFilter(opts.initialWeatherFilter);
        }
        const nextEditId = opts?.initialEditItemId?.trim() || undefined;
        if (nextEditId) {
          setInitialEditItemId(nextEditId);
          setInitialEditNonce(++editNonceRef.current);
        } else {
          setInitialEditItemId(undefined);
          setInitialEditNonce(undefined);
        }
        return;
      }
      await startInternal(opts);
    },
    [isNative, session, startInternal]
  );

  const restartSession = useCallback(
    async (opts?: {
      initialCategoryFilter?: AlbumBrowseFilter;
      initialWeatherFilter?: WeatherTag | 'all' | 'matches-now';
      initialEditItemId?: string;
    }) => {
      appliedRoundsRef.current = 0;
      setAppliedRounds(0);
      setLastSummary(null);
      await startInternal(opts);
    },
    [startInternal]
  );

  const keepInBackground = useCallback(async () => {
    if (!isNative || !activeTokenRef.current) return;
    setBackgroundActive(true);
    await setAndroidQrManageBackgroundMode(true);
  }, [isNative]);

  const disconnect = useCallback(async () => {
    activeTokenRef.current = null;
    uploadedThumbsRef.current.clear();
    pendingAckSeqRef.current = 0;
    appliedRoundsRef.current = 0;
    setSession(null);
    setPaired(false);
    setBackgroundActive(false);
    setApplying(false);
    setAppliedRounds(0);
    setLastSummary(null);
    setError(null);
    setInitialEditItemId(undefined);
    setInitialEditNonce(undefined);
    if (isNative) {
      await stopAndroidQrManageLibrarySession();
    }
  }, [isNative]);

  // Shut down cleanly on unmount
  useEffect(() => {
    return () => {
      if (isNative && activeTokenRef.current) {
        activeTokenRef.current = null;
        void stopAndroidQrManageLibrarySession();
      }
    };
  }, [isNative]);

  return {
    isNative,
    session,
    loading,
    error,
    paired,
    backgroundActive,
    appliedRounds,
    applying,
    lastSummary,
    totalItems: allCombined.length,
    ensureStarted,
    restartSession,
    keepInBackground,
    disconnect,
  };
}
