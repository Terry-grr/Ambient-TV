import React, { useCallback, useEffect, useRef } from 'react';
import { CheckCircle2, Lock, RefreshCw, Smartphone, Wifi, X } from 'lucide-react';
import { QrManageSessionController } from '../hooks/useQrManageSession';
import { AlbumBrowseFilter, WeatherTag } from '../types/launcher';
import { QrCodeSvg } from './QrCodeSvg';

interface QrManageLibraryModalProps {
  controller: QrManageSessionController;
  initialCategoryFilter: AlbumBrowseFilter;
  initialWeatherFilter: WeatherTag | 'all' | 'matches-now';
  initialEditItemId?: string;
  initialEditItemTitle?: string;
  onClose: (appliedRounds: number) => void;
}

export const QrManageLibraryModal: React.FC<QrManageLibraryModalProps> = ({
  controller,
  initialCategoryFilter,
  initialWeatherFilter,
  initialEditItemId,
  initialEditItemTitle,
  onClose,
}) => {
  const {
    isNative,
    session,
    loading,
    error,
    paired,
    backgroundActive,
    appliedRounds,
    applying,
    lastSummary,
    totalItems,
    ensureStarted,
    restartSession,
    keepInBackground,
    disconnect,
  } = controller;

  const isSinglePhotoEdit = Boolean(initialEditItemId);
  const requestKey = `${initialCategoryFilter}|${initialWeatherFilter}|${initialEditItemId ?? ''}`;
  const lastRequestKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastRequestKeyRef.current === requestKey) return;
    lastRequestKeyRef.current = requestKey;
    void ensureStarted({
      initialCategoryFilter,
      initialWeatherFilter,
      initialEditItemId,
    });
  }, [ensureStarted, initialCategoryFilter, initialWeatherFilter, initialEditItemId, requestKey]);

  const handleCloseDisconnect = useCallback(() => {
    void disconnect();
    onClose(appliedRounds);
  }, [disconnect, onClose, appliedRounds]);

  const handleKeepInBackground = useCallback(() => {
    void keepInBackground();
    onClose(appliedRounds);
  }, [keepInBackground, onClose, appliedRounds]);

  const handleDismiss = useCallback(() => {
    if (backgroundActive) {
      onClose(appliedRounds);
    } else {
      void disconnect();
      onClose(appliedRounds);
    }
  }, [backgroundActive, disconnect, onClose, appliedRounds]);

  useEffect(() => {
    const onSubBack = (e: Event) => {
      e.preventDefault();
      handleDismiss();
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, [handleDismiss]);

  return (
    <div
      onClick={handleDismiss}
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isSinglePhotoEdit ? 'Edit Photo by Phone' : 'Manage Image Library by Phone'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tv-surface w-full max-w-md overflow-hidden rounded-3xl border border-white/20 bg-[#10141E]/96 p-5 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-white/60">
              <Smartphone size={14} className="shrink-0 text-white/80" />
              <span>{isSinglePhotoEdit ? 'Edit Photo by Phone' : 'Phone Library Manager'}</span>
            </div>
            <h3 className="font-display mt-1 truncate text-base font-semibold text-white">
              {isSinglePhotoEdit
                ? initialEditItemTitle || 'Edit Photo by Phone'
                : 'Manage Image Library by Phone'}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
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
              phone over home Wi-Fi where you can edit albums, descriptions, locations (including a
              map picker), and weather tags one by one or in batches — and optionally keep that one
              phone connected in the background until you tap Finish.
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
              data-autofocus="true"
              onClick={() =>
                void restartSession({
                  initialCategoryFilter,
                  initialWeatherFilter,
                  initialEditItemId,
                })
              }
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
            >
              <RefreshCw size={14} />
              <span>Generate New QR</span>
            </button>
          </div>
        ) : session ? (
          <div className="mt-4 flex flex-col items-center rounded-2xl border border-white/12 bg-white/[0.04] p-4 text-center">
            <QrCodeSvg value={session.url} size={172} />

            <div className="mt-3 flex items-center justify-center gap-2 text-xs font-medium">
              {paired ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <Lock size={13} className="shrink-0" />
                  <span>Phone paired · locked to that device</span>
                </span>
              ) : (
                <span className="text-white/65">Waiting for phone to scan…</span>
              )}
            </div>

            <p className="mt-2 text-xs leading-relaxed text-white/80">
              {isSinglePhotoEdit ? (
                <>
                  Scan on the same Wi-Fi to jump straight to editing this photo on your phone. Tap{' '}
                  <span className="font-semibold text-white">Send to TV</span> to save, or close the
                  editor to browse all{' '}
                  <span className="font-semibold text-white tabular-nums">{totalItems}</span>{' '}
                  images.
                </>
              ) : (
                <>
                  Scan on the same Wi-Fi to browse all{' '}
                  <span className="font-semibold text-white tabular-nums">{totalItems}</span> loaded
                  images. Tap <span className="font-semibold text-white">Send to TV</span> to update
                  one photo at a time, or <span className="font-semibold text-white">Finish</span> on
                  your phone when done.
                </>
              )}
            </p>
            <p className="mt-1.5 text-[11px] text-white/55">
              {backgroundActive
                ? 'Active in background (auto-closes after 30 min idle or 2 hr max).'
                : 'Closes on exit unless you choose Keep in Background.'}
            </p>
            <p className="mt-1.5 break-all text-[11px] text-white/40">{session.url}</p>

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

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {isNative && session && !loading && (
            <>
              <button
                type="button"
                onClick={() =>
                  void restartSession({
                    initialCategoryFilter,
                    initialWeatherFilter,
                    initialEditItemId,
                  })
                }
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15"
              >
                <RefreshCw size={14} />
                <span>New QR</span>
              </button>
              <button
                type="button"
                data-autofocus="true"
                onClick={handleKeepInBackground}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-400/35 bg-emerald-500/18 px-3.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/28"
              >
                <Lock size={13} />
                <span>Keep in Background</span>
              </button>
            </>
          )}
          <button
            type="button"
            data-autofocus={!isNative || !session || loading ? 'true' : undefined}
            onClick={handleCloseDisconnect}
            className="min-h-[44px] shrink-0 whitespace-nowrap rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
          >
            {isNative && session
              ? backgroundActive
                ? 'Disconnect Now'
                : 'Close & Disconnect'
              : appliedRounds > 0
              ? 'Done'
              : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
