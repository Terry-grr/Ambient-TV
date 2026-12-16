import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, Search, Smartphone, Wifi, X } from 'lucide-react';
import { SEARCH_ARCHIVE_SOURCES, SearchArchiveName } from '../services/imageSearchService';
import { WeatherTag } from '../types/launcher';
import { isNativeAndroidPlatform } from '../services/nativeApps';
import {
  addAndroidQrImageSearchListener,
  QrImageSearchPickedItem,
  QrPasteSessionInfo,
  startAndroidQrImageSearchSession,
  stopAndroidQrImageSearchSession,
} from '../services/systemSettings';
import { normalizeAlbumName, sanitizeWallpaperText } from '../utils/albumStorage';
import { isSafeHttpUrl } from '../utils/urlValidation';
import { isPolyHavenSphereRenderUrl } from '../utils/equirectCrop';
import {
  isExplicitOrUnsafeCandidate,
  isSearchQueryBlocked,
} from '../utils/contentSafetyFilter';
import { QrCodeSvg } from './QrCodeSvg';

const ALLOWED_WEATHER_TAGS = new Set<WeatherTag>([
  'none',
  'clear',
  'cloudy',
  'rainy',
  'stormy',
  'snowy',
  'foggy',
]);

const ALLOWED_SOURCE_NAMES = new Set<SearchArchiveName>(
  SEARCH_ARCHIVE_SOURCES.map((s) => s.id)
);

function normalizeReceivedWeatherTags(raw?: WeatherTag[]): WeatherTag[] {
  if (!Array.isArray(raw)) return ['none'];
  const valid = raw.filter((t): t is WeatherTag => ALLOWED_WEATHER_TAGS.has(t));
  if (valid.length === 0) return ['none'];
  if (valid.includes('none') && valid.length > 1) {
    return valid.filter((t) => t !== 'none');
  }
  return valid;
}

function normalizeReceivedSources(raw?: string[]): SearchArchiveName[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = raw.filter((s): s is SearchArchiveName =>
    ALLOWED_SOURCE_NAMES.has(s as SearchArchiveName)
  );
  return valid.length > 0 ? valid : undefined;
}

interface QrImageSearchModalProps {
  defaultAlbum?: string;
  defaultQuery?: string;
  defaultSources?: SearchArchiveName[];
  onReceiveSearchQuery: (
    query: string,
    album?: string,
    weatherTags?: WeatherTag[],
    sources?: SearchArchiveName[]
  ) => void;
  onReceiveBatchItems: (
    items: Array<{
      url: string;
      sourceUrl?: string;
      title: string;
      creator: string;
      licenseLabel?: string;
    }>,
    album?: string,
    weatherTags?: WeatherTag[]
  ) => void;
  onClose: (lastAction?: 'query' | 'batch' | null) => void;
}

export const QrImageSearchModal: React.FC<QrImageSearchModalProps> = ({
  defaultAlbum = '',
  defaultQuery = '',
  defaultSources,
  onReceiveSearchQuery,
  onReceiveBatchItems,
  onClose,
}) => {
  const isNative = isNativeAndroidPlatform();
  const normalizedAlbum = normalizeAlbumName(defaultAlbum);
  const normalizedQuery = sanitizeWallpaperText(defaultQuery, 100);
  const defaultSourcesKey =
    defaultSources && defaultSources.length > 0 ? defaultSources.join('|') : '';
  const [session, setSession] = useState<QrPasteSessionInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(isNative);
  const [error, setError] = useState<string | null>(null);
  const [receivedCount, setReceivedCount] = useState<number>(0);
  const [lastStatusText, setLastStatusText] = useState<string | null>(null);

  const activeTokenRef = useRef<string | null>(null);
  const lastActionRef = useRef<'query' | 'batch' | null>(null);
  const receivedCountRef = useRef<number>(0);
  const latestAlbumRef = useRef(normalizedAlbum);
  latestAlbumRef.current = normalizedAlbum;
  const latestQueryRef = useRef(normalizedQuery);
  latestQueryRef.current = normalizedQuery;
  const latestSourcesKeyRef = useRef(defaultSourcesKey);
  latestSourcesKeyRef.current = defaultSourcesKey;

  const onQueryRef = useRef(onReceiveSearchQuery);
  onQueryRef.current = onReceiveSearchQuery;
  const onBatchRef = useRef(onReceiveBatchItems);
  onBatchRef.current = onReceiveBatchItems;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleClose = useCallback(() => {
    onCloseRef.current(lastActionRef.current);
  }, []);

  const startSession = useCallback(async () => {
    if (!isNative) return;
    setLoading(true);
    setError(null);
    activeTokenRef.current = null;
    try {
      const sourceList = latestSourcesKeyRef.current
        ? latestSourcesKeyRef.current.split('|')
        : undefined;
      const next = await startAndroidQrImageSearchSession(
        latestAlbumRef.current,
        latestQueryRef.current,
        sourceList
      );
      activeTokenRef.current = next.token;
      setSession(next);
    } catch (err) {
      setSession(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not start the local Wi-Fi QR image search receiver on this TV.'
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

    void addAndroidQrImageSearchListener((payload) => {
      if (disposed) return;
      if (!activeTokenRef.current || payload.token !== activeTokenRef.current) return;

      const cleanAlbum = normalizeAlbumName(payload.album);
      const cleanTags = normalizeReceivedWeatherTags(payload.weatherTags);

      if (payload.mode === 'batch') {
        const rawItems: QrImageSearchPickedItem[] = Array.isArray(payload.items)
          ? payload.items
          : [];
        const validItems = rawItems
          .map((item) => {
            const url = (item?.url || '').trim();
            if (!isSafeHttpUrl(url) || isPolyHavenSphereRenderUrl(url)) return null;
            const srcUrl = (item?.sourceUrl || '').trim();
            const title = sanitizeWallpaperText(item?.title, 80) || 'Custom Backdrop';
            const creator = sanitizeWallpaperText(item?.creator, 64) || 'Web Image';
            const safeSource = isSafeHttpUrl(srcUrl) ? srcUrl : url;
            if (
              isExplicitOrUnsafeCandidate({
                title,
                url,
                sourceUrl: safeSource,
                creator,
              })
            ) {
              return null;
            }
            return {
              url,
              sourceUrl: safeSource,
              title,
              creator,
              licenseLabel: sanitizeWallpaperText(item?.licenseLabel, 24) || undefined,
            };
          })
          .filter((v): v is NonNullable<typeof v> => v !== null);

        if (validItems.length === 0) {
          setError('No valid image URLs were received. Pick different images on your phone and try again.');
          return;
        }

        setError(null);
        onBatchRef.current(validItems, cleanAlbum || undefined, cleanTags);
        lastActionRef.current = 'batch';
        receivedCountRef.current += 1;
        setReceivedCount(receivedCountRef.current);
        setLastStatusText(
          `Added ${validItems.length} ${validItems.length === 1 ? 'image' : 'images'} to TV${
            cleanAlbum ? ` (${cleanAlbum})` : ''
          }`
        );
        return;
      }

      const cleanQuery = sanitizeWallpaperText(payload.query, 100);
      if (!cleanQuery || isSearchQueryBlocked(cleanQuery)) {
        setError('No matching landscape results for that search. Try broader keywords on your phone.');
        return;
      }

      const cleanSources = normalizeReceivedSources(payload.sources);
      setError(null);
      onQueryRef.current(cleanQuery, cleanAlbum || undefined, cleanTags, cleanSources);
      lastActionRef.current = 'query';
      receivedCountRef.current += 1;
      setReceivedCount(receivedCountRef.current);
      setLastStatusText(`Searching TV for “${cleanQuery}”`);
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
      void stopAndroidQrImageSearchSession();
    };
  }, [isNative, startSession]);

  return (
    <div
      onClick={handleClose}
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Search Images via Phone QR"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tv-surface w-full max-w-md overflow-hidden rounded-3xl border border-white/20 bg-[#10141E]/96 p-5 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-white/60">
              <Smartphone size={14} className="shrink-0 text-white/80" />
              <span>Phone QR Search &amp; Picker</span>
            </div>
            <h3 className="font-display mt-1 truncate text-base font-semibold text-white">
              Search Widescreen Archives
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Phone QR Image Search"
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
              When running on your TV, scanning this QR code opens a local search form on your
              phone over home Wi-Fi. You can either send keywords to search on your TV, or browse
              filtered 16:9 HD results and tick images on your phone to import straight into your TV
              with an Album name and Weather tags. The link stays active until you close the dialog.
            </p>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/65">
              <Search size={14} className="shrink-0 text-white/70" />
              <span>In this browser preview, use the Search Images input directly.</span>
            </div>
          </div>
        ) : loading ? (
          <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-white/12 bg-white/[0.04] px-4 py-10 text-center">
            <RefreshCw size={22} className="animate-spin text-white/80" />
            <p className="mt-3 text-xs text-white/70">Starting local Wi-Fi QR search server…</p>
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
              Scan with your phone&apos;s camera on the same Wi-Fi. Tap{' '}
              <span className="font-semibold text-white">Search on TV</span> to send keywords, or{' '}
              <span className="font-semibold text-white">Search on Phone</span> to pick 16:9 HD
              images with Album &amp; Weather tags. Connection stays open until you close this dialog.
            </p>
            <p className="mt-2 break-all text-[11px] text-white/45">{session.url}</p>

            {(receivedCount > 0 || error) && (
              <div className="mt-3 w-full rounded-xl border border-white/12 bg-black/35 px-3 py-2 text-left text-xs">
                {error ? (
                  <span className="text-amber-300">{error}</span>
                ) : (
                  <span className="flex items-center gap-1.5 text-emerald-300">
                    <CheckCircle2 size={14} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{lastStatusText}</span>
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
            {receivedCount > 0 ? 'Done' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
