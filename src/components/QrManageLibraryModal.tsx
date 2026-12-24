import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, Smartphone, Wifi, X } from 'lucide-react';
import { CURATED_CATEGORY_LABELS } from '../data/defaults';
import { isNativeAndroidPlatform } from '../services/nativeApps';
import {
  addAndroidQrManageLibraryListener,
  QrManageApplyPayload,
  QrManageLibrarySnapshot,
  QrManageLibrarySnapshotItem,
  QrPasteSessionInfo,
  saveAndroidQrManageThumbnail,
  startAndroidQrManageLibrarySession,
  stopAndroidQrManageLibrarySession,
  updateAndroidQrManageLibrarySession,
} from '../services/systemSettings';
import { getEffectiveWeatherTags } from '../services/wallpaperCatalogService';
import { AlbumBrowseFilter, WallpaperItem, WeatherTag } from '../types/launcher';
import {
  resolveWallpaperThumbnailUrl,
  subscribeLocalPhotos,
} from '../utils/albumStorage';
import { isPolyHavenCropRef } from '../utils/equirectCrop';
import { isSafeHttpUrl } from '../utils/urlValidation';
import { QrCodeSvg } from './QrCodeSvg';

interface QrManageLibraryModalProps {
  wallpapers: WallpaperItem[];
  activeWallpaperId: string;
  lockedWallpaperIds: string[];
  weatherTagsMap: Record<string, WeatherTag[]>;
  namedAlbums: Array<{ key: string; label: string; count: number }>;
  categoryOptions: Array<{ value: string; label: string; count: number }>;
  initialCategoryFilter: AlbumBrowseFilter;
  initialWeatherFilter: WeatherTag | 'all' | 'matches-now';
  activeWeatherTag?: WeatherTag;
  onApplyBatch: (payload: QrManageApplyPayload) => Promise<void>;
  onClose: (appliedRounds: number) => void;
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

export const QrManageLibraryModal: React.FC<QrManageLibraryModalProps> = ({
  wallpapers,
  activeWallpaperId,
  lockedWallpaperIds,
  weatherTagsMap,
  namedAlbums,
  categoryOptions,
  initialCategoryFilter,
  initialWeatherFilter,
  activeWeatherTag,
  onApplyBatch,
  onClose,
}) => {
  const isNative = isNativeAndroidPlatform();
  const [session, setSession] = useState<QrPasteSessionInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(isNative);
  const [error, setError] = useState<string | null>(null);
  const [appliedRounds, setAppliedRounds] = useState<number>(0);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [applying, setApplying] = useState<boolean>(false);
  const [commitRev, setCommitRev] = useState<number>(0);
  const [localThumbRev, setLocalThumbRev] = useState<number>(0);

  useEffect(() => {
    return subscribeLocalPhotos(() => {
      setLocalThumbRev((r) => r + 1);
    });
  }, []);

  const activeTokenRef = useRef<string | null>(null);
  const appliedRoundsRef = useRef<number>(0);
  const versionRef = useRef<number>(1);
  const pendingAckSeqRef = useRef<number>(0);
  const uploadedThumbsRef = useRef<Set<string>>(new Set());
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const onApplyBatchRef = useRef(onApplyBatch);
  onApplyBatchRef.current = onApplyBatch;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleClose = useCallback(() => {
    onCloseRef.current(appliedRoundsRef.current);
  }, []);

  const snapshot = useMemo<QrManageLibrarySnapshot>(() => {
    const lockedSet = new Set(lockedWallpaperIds);
    const items: QrManageLibrarySnapshotItem[] = wallpapers.map((item) => {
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
      ...(activeWeatherTag ? { activeWeatherTag } : {}),
      namedAlbums,
      categoryOptions,
      items,
    };
  }, [
    wallpapers,
    activeWallpaperId,
    lockedWallpaperIds,
    weatherTagsMap,
    namedAlbums,
    categoryOptions,
    initialCategoryFilter,
    initialWeatherFilter,
    activeWeatherTag,
  ]);

  const initialSnapshotRef = useRef<QrManageLibrarySnapshot>(snapshot);
  initialSnapshotRef.current = snapshot;

  const startSession = useCallback(async () => {
    if (!isNative) return;
    setLoading(true);
    setError(null);
    activeTokenRef.current = null;
    uploadedThumbsRef.current.clear();
    pendingAckSeqRef.current = 0;
    try {
      const next = await startAndroidQrManageLibrarySession(initialSnapshotRef.current);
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
      setLoading(false);
    }
  }, [isNative]);

  useEffect(() => {
    const onSubBack = (e: Event) => {
      e.preventDefault();
      handleClose();
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, [handleClose]);

  useEffect(() => {
    if (!isNative) return;
    let disposed = false;
    let removeListener: (() => void) | null = null;

    void addAndroidQrManageLibraryListener((payload) => {
      if (disposed) return;
      if (!activeTokenRef.current || payload.token !== activeTokenRef.current) return;

      queueRef.current = queueRef.current.then(async () => {
        if (disposed) return;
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
      if (disposed) {
        unsub();
      } else {
        removeListener = unsub;
      }
    });

    void startSession();

    return () => {
      disposed = true;
      if (removeListener) removeListener();
      activeTokenRef.current = null;
      void stopAndroidQrManageLibrarySession();
    };
  }, [isNative, startSession]);

  // Push fresh library snapshot (+ any batch acknowledgment) whenever TV state updates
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

  // Pre-render & stream compact JPEG thumbnails for local photos and cropped panoramas
  useEffect(() => {
    if (!isNative || !session || activeTokenRef.current !== session.token) return;
    let cancelled = false;

    const pendingItems = wallpapers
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
            const dataB64 = await renderCompactThumbBase64(entry.sourceUrl, entry.cropScale);
            if (cancelled || !dataB64 || activeTokenRef.current !== session.token) return;
            await saveAndroidQrManageThumbnail(entry.key, dataB64);
            uploadedThumbsRef.current.add(entry.key);
          })
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isNative, session, wallpapers, localThumbRev]);

  return (
    <div
      onClick={handleClose}
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Manage Image Library by Phone"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tv-surface w-full max-w-md overflow-hidden rounded-3xl border border-white/20 bg-[#10141E]/96 p-5 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-white/60">
              <Smartphone size={14} className="shrink-0 text-white/80" />
              <span>Phone Library Manager</span>
            </div>
            <h3 className="font-display mt-1 truncate text-base font-semibold text-white">
              Manage Image Library by Phone
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Phone Library Manager"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {!isNative ? (
          <div className="mt-4 space-y-3 rounded-2xl border border-white/12 bg-white/[0.04] p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <Wifi size={16} className="shrink-0 text-sky-300" />
              <span>Available on Android TV</span>
            </div>
            <p className="text-xs leading-relaxed text-white/70">
              When running on your TV, scanning this QR code opens a mobile library manager on your
              phone over home Wi-Fi where you can filter all loaded images, tick Keep or Delete, edit
              albums, descriptions, locations, and weather tags, and apply batches directly to the
              TV while staying connected.
            </p>
            <p className="text-xs text-white/55">
              In this browser preview, use the Images grid controls directly.
            </p>
          </div>
        ) : loading ? (
          <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-white/12 bg-white/[0.04] px-4 py-10 text-center">
            <RefreshCw size={22} className="animate-spin text-white/80" />
            <p className="mt-3 text-xs text-white/70">
              Starting local Wi-Fi library manager…
            </p>
          </div>
        ) : error && !session ? (
          <div className="mt-4 space-y-3 rounded-2xl border border-amber-400/30 bg-amber-500/12 p-4">
            <p className="text-xs leading-relaxed text-amber-200">{error}</p>
            <button
              type="button"
              onClick={() => void startSession()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
            >
              <RefreshCw size={14} />
              <span>Generate New QR</span>
            </button>
          </div>
        ) : session ? (
          <div className="mt-4 flex flex-col items-center rounded-2xl border border-white/12 bg-white/[0.04] p-4 text-center">
            <QrCodeSvg value={session.url} size={184} />
            <p className="mt-3 text-xs leading-relaxed text-white/80">
              Scan with your phone&apos;s camera on the same Wi-Fi to browse all{' '}
              <span className="font-semibold text-white tabular-nums">{wallpapers.length}</span>{' '}
              loaded images, tick <span className="font-semibold text-emerald-300">Keep</span> or{' '}
              <span className="font-semibold text-red-300">Delete</span>, edit albums &amp; tags, and
              tap <span className="font-semibold text-white">Apply to TV</span>.
            </p>
            <p className="mt-1.5 text-[11px] text-white/55">
              Connection stays open until you close this dialog.
            </p>
            <p className="mt-2 break-all text-[11px] text-white/45">{session.url}</p>

            {(appliedRounds > 0 || applying || error) && (
              <div className="mt-3 w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-left text-xs">
                {applying ? (
                  <span className="text-sky-200">Applying library updates from phone…</span>
                ) : error ? (
                  <span className="text-amber-300">{error}</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <CheckCircle2 size={14} className="shrink-0" />
                    <span>
                      Update {appliedRounds}: {lastSummary}
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          {isNative && session && !loading && (
            <button
              type="button"
              onClick={() => void startSession()}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15"
            >
              <RefreshCw size={14} />
              <span>New QR</span>
            </button>
          )}
          <button
            type="button"
            data-autofocus="true"
            onClick={handleClose}
            className="min-h-[44px] shrink-0 whitespace-nowrap rounded-xl bg-white px-5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
          >
            {appliedRounds > 0 ? 'Done' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
