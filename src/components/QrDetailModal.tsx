import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, MapPin, X } from 'lucide-react';
import { WallpaperItem } from '../types/launcher';
import { isSafeHttpUrl } from '../utils/urlValidation';
import {
  buildOpenStreetMapUrl,
  formatCaptureDate,
  formatCoordinates,
  isValidCoordinates,
  PhotoMetadata,
} from '../utils/photoMetadata';
import {
  canFetchOnlineArtworkMetadata,
  fetchOnlineArtworkMetadata,
} from '../utils/artworkMetadataFetcher';
import { QrCodeSvg } from './QrCodeSvg';

interface QrDetailModalProps {
  wallpaper: WallpaperItem;
  onClose: () => void;
}

export const QrDetailModal: React.FC<QrDetailModalProps> = ({
  wallpaper,
  onClose,
}) => {
  const [liveMeta, setLiveMeta] = useState<PhotoMetadata | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);

  const isLocal = wallpaper.sourceType === 'local-album';
  const storedHasCoords = isValidCoordinates(wallpaper.latitude, wallpaper.longitude);
  const needsLiveMeta =
    !isLocal &&
    canFetchOnlineArtworkMetadata(wallpaper) &&
    (!wallpaper.description || (!storedHasCoords && /wikimedia\.org/i.test(wallpaper.sourceUrl || '')));

  useEffect(() => {
    setLiveMeta(null);
    if (!needsLiveMeta) {
      setLoadingMeta(false);
      return;
    }
    const controller = new AbortController();
    setLoadingMeta(true);
    void fetchOnlineArtworkMetadata(wallpaper, controller.signal)
      .then((fetched) => {
        if (!controller.signal.aborted && fetched) {
          setLiveMeta(fetched);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingMeta(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [wallpaper, needsLiveMeta]);

  const effectiveDescription = wallpaper.description || liveMeta?.description || '';
  const effectiveLat =
    typeof wallpaper.latitude === 'number' ? wallpaper.latitude : liveMeta?.latitude;
  const effectiveLon =
    typeof wallpaper.longitude === 'number' ? wallpaper.longitude : liveMeta?.longitude;
  const rawTakenAt = wallpaper.takenAt || liveMeta?.takenAt || '';
  const effectiveTakenAt = formatCaptureDate(rawTakenAt) || rawTakenAt;

  const hasCoords = isValidCoordinates(effectiveLat, effectiveLon);
  const mapUrl = hasCoords
    ? buildOpenStreetMapUrl(effectiveLat!, effectiveLon!)
    : null;
  const hasSourceHttp = !isLocal && isSafeHttpUrl(wallpaper.sourceUrl);
  const canToggleQr = hasSourceHttp && Boolean(mapUrl);

  const [qrMode, setQrMode] = useState<'source' | 'map'>(() =>
    isLocal && mapUrl ? 'map' : 'source'
  );

  useEffect(() => {
    setQrMode(isLocal && mapUrl ? 'map' : 'source');
  }, [wallpaper.id, isLocal, mapUrl]);

  const effectiveMode: 'source' | 'map' =
    isLocal && mapUrl
      ? 'map'
      : canToggleQr
      ? qrMode
      : 'source';

  const qrValue = effectiveMode === 'map' && mapUrl ? mapUrl : wallpaper.sourceUrl;
  const activeHttpUrl =
    effectiveMode === 'map' && mapUrl
      ? mapUrl
      : isSafeHttpUrl(wallpaper.sourceUrl)
      ? wallpaper.sourceUrl
      : null;

  const coordLabel = hasCoords
    ? formatCoordinates(effectiveLat!, effectiveLon!)
    : null;

  const effectiveLocationLabel = (wallpaper.locationLabel || '').trim();
  const showSeparateDate =
    Boolean(effectiveTakenAt) &&
    !effectiveDescription.toLowerCase().includes(effectiveTakenAt.toLowerCase());
  const showLocationRow = Boolean(effectiveLocationLabel) || Boolean(mapUrl && coordLabel);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Background Artwork Details"
    >
      <div className="tv-surface max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#10131C]/95 p-4 text-center shadow-2xl backdrop-blur-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-white/55">Artwork Details</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close artwork details"
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mx-auto mt-1.5 flex justify-center">
          <QrCodeSvg value={qrValue} size={172} />
        </div>

        {canToggleQr && (
          <div className="mt-2.5 inline-flex rounded-xl border border-white/15 bg-black/35 p-0.5">
            <button
              type="button"
              onClick={() => setQrMode('source')}
              aria-pressed={effectiveMode === 'source'}
              className={`min-h-[30px] rounded-lg px-3 text-xs font-medium transition-colors ${
                effectiveMode === 'source'
                  ? 'bg-white font-semibold text-[#07080A]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              Source Link
            </button>
            <button
              type="button"
              onClick={() => setQrMode('map')}
              aria-pressed={effectiveMode === 'map'}
              className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-3 text-xs font-medium transition-colors ${
                effectiveMode === 'map'
                  ? 'bg-white font-semibold text-[#07080A]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <MapPin size={12} />
              <span>Map Location</span>
            </button>
          </div>
        )}

        <h3 className="font-display mt-3 text-lg font-semibold text-white">
          {wallpaper.title}
        </h3>
        {(wallpaper.creator || wallpaper.album) && (
          <p className="mt-1 text-sm text-white/70">
            {wallpaper.creator}
            {wallpaper.album
              ? `${wallpaper.creator ? ' · ' : ''}Album: ${wallpaper.album}`
              : ''}
          </p>
        )}

        {(effectiveDescription || loadingMeta) && (
          <div className="mt-2.5 max-h-36 overflow-y-auto rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2.5 text-left text-xs leading-relaxed text-white/80">
            {effectiveDescription ? (
              <p>{effectiveDescription}</p>
            ) : (
              <p className="inline-flex items-center gap-2 text-white/55">
                <Loader2 size={13} className="animate-spin" />
                <span>Loading photo details…</span>
              </p>
            )}
          </div>
        )}

        {(showSeparateDate || showLocationRow) && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs">
            {showSeparateDate && (
              <span className="text-white/60">Date: {effectiveTakenAt}</span>
            )}
            {mapUrl && coordLabel ? (
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sky-300 underline decoration-sky-300/50 underline-offset-2 hover:text-sky-200"
              >
                <MapPin size={12} className="shrink-0" />
                <span>
                  {effectiveLocationLabel
                    ? `${effectiveLocationLabel} · ${coordLabel}`
                    : coordLabel}
                </span>
              </a>
            ) : effectiveLocationLabel ? (
              <span className="inline-flex items-center gap-1 text-white/70">
                <MapPin size={12} className="shrink-0 text-white/55" />
                <span>{effectiveLocationLabel}</span>
              </span>
            ) : null}
          </div>
        )}
        <p className="mt-1.5 break-all text-xs text-white/45">{qrValue}</p>
        {activeHttpUrl && (
          <a
            href={activeHttpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
          >
            <span>
              {effectiveMode === 'map' ? 'Open in OpenStreetMap' : 'Open Source Page'}
            </span>
            <ExternalLink size={14} />
          </a>
        )}
      </div>
    </div>
  );
};
