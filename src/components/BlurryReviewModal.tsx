import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Maximize2, Trash2, X } from 'lucide-react';
import { CURATED_CATEGORY_LABELS } from '../data/defaults';
import { BlurryWallpaperCandidate, SHARPNESS_PRESET_MAP, SharpnessLevel } from '../utils/imageSharpness';
import { getWallpaperSourceLabelForItem } from '../utils/wallpaperSource';
import { resolveWallpaperThumbnailUrl } from '../utils/albumStorage';
import { setDialogFocusedElement } from '../utils/tvDialogFocus';

interface BlurryReviewModalProps {
  candidates: BlurryWallpaperCandidate[];
  activeWallpaperId: string;
  totalLibraryCount: number;
  level: SharpnessLevel;
  onMoveSelectedToDeleted: (ids: string[]) => void;
  onClose: () => void;
}

export const BlurryReviewModal: React.FC<BlurryReviewModalProps> = ({
  candidates,
  activeWallpaperId,
  totalLibraryCount,
  level,
  onMoveSelectedToDeleted,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lightboxCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  const maxRemovable = Math.max(0, totalLibraryCount - 1);

  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    let picked = 0;
    for (const c of candidates) {
      if (picked >= maxRemovable) break;
      if (c.item.id === activeWallpaperId) continue;
      initial[c.item.id] = true;
      picked++;
    }
    return initial;
  });

  const [previewCandidate, setPreviewCandidate] = useState<BlurryWallpaperCandidate | null>(null);
  const [previewImgFailed, setPreviewImgFailed] = useState<boolean>(false);

  const selectedIds = useMemo(
    () => candidates.filter((c) => selectedMap[c.item.id]).map((c) => c.item.id),
    [candidates, selectedMap]
  );

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      if (dialogRef.current && closeBtnRef.current) {
        setDialogFocusedElement(dialogRef.current, closeBtnRef.current);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!previewCandidate) return;
    setPreviewImgFailed(false);
    const raf = window.requestAnimationFrame(() => {
      lightboxCloseBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [previewCandidate]);

  useEffect(() => {
    const onSubBack = (event: Event) => {
      event.preventDefault();
      if (previewCandidate) {
        setPreviewCandidate(null);
        return;
      }
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && previewCandidate) {
        event.preventDefault();
        event.stopPropagation();
        setPreviewCandidate(null);
      }
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('tv-modal-subback', onSubBack);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, previewCandidate]);

  const toggleItem = useCallback(
    (id: string) => {
      setSelectedMap((prev) => {
        if (prev[id]) {
          const next = { ...prev };
          delete next[id];
          return next;
        }
        const curCount = Object.values(prev).filter(Boolean).length;
        if (curCount >= maxRemovable) return prev;
        return { ...prev, [id]: true };
      });
    },
    [maxRemovable]
  );

  const handleSelectAll = useCallback(() => {
    const next: Record<string, boolean> = {};
    let count = 0;
    for (const c of candidates) {
      if (count >= maxRemovable) break;
      next[c.item.id] = true;
      count++;
    }
    setSelectedMap(next);
  }, [candidates, maxRemovable]);

  const handleKeepAll = useCallback(() => {
    setSelectedMap({});
  }, []);

  const handleConfirmMove = useCallback(() => {
    if (selectedIds.length === 0) return;
    onMoveSelectedToDeleted(selectedIds);
  }, [onMoveSelectedToDeleted, selectedIds]);

  const levelLabel = SHARPNESS_PRESET_MAP[level]?.label ?? 'Balanced';

  return (
    <div
      ref={dialogRef}
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Review Blurry Images"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tv-surface flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-white/20 bg-[#10141E]/96 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-base font-semibold text-white sm:text-lg">
              Review Blurry Images
            </h3>
            <p className="mt-0.5 text-xs text-white/65 tabular-nums">
              {levelLabel} level
              {' · '}
              {candidates.length} flagged {candidates.length === 1 ? 'image' : 'images'}
              {' · '}
              {selectedIds.length} selected for Deleted
              {' · '}
              Click any image to preview larger
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            data-autofocus="true"
            onClick={onClose}
            aria-label="Close Blurry Image Review"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              disabled={maxRemovable === 0}
              className="min-h-[38px] rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium whitespace-nowrap text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-45"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={handleKeepAll}
              disabled={selectedIds.length === 0}
              className="min-h-[38px] rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium whitespace-nowrap text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-45"
            >
              Keep All
            </button>
          </div>
          <span className="text-xs text-white/55">
            Active, locked, and personal photos are protected
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {candidates.map((candidate) => {
              const { item, tier } = candidate;
              const selected = Boolean(selectedMap[item.id]);
              const isActive = item.id === activeWallpaperId;
              const categoryLabel = item.category
                ? CURATED_CATEGORY_LABELS[item.category]
                : 'Archive';
              const sourceLabel = getWallpaperSourceLabelForItem(item);
              const thumbUrl = resolveWallpaperThumbnailUrl(item.imageUrl);

              return (
                <div
                  key={item.id}
                  className={`group flex flex-col overflow-hidden rounded-2xl border text-left transition-colors ${
                    selected
                      ? 'border-rose-400/65 bg-rose-950/25'
                      : 'border-white/12 bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewCandidate(candidate)}
                    aria-label={`Preview ${item.title} larger`}
                    className="relative aspect-video w-full overflow-hidden bg-[#07090F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/90"
                  >
                    <img
                      src={thumbUrl}
                      alt={item.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className={`h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03] ${
                        selected ? 'opacity-75' : 'opacity-100'
                      }`}
                    />
                    <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[11px] font-medium text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      <Maximize2 size={11} aria-hidden="true" />
                      Preview
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    aria-pressed={selected}
                    className="flex flex-1 flex-col gap-1 p-2.5 text-left hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/85"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-1 text-xs font-semibold text-white">
                        {item.title}
                      </span>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          selected
                            ? 'border-rose-400 bg-rose-500 text-white'
                            : 'border-white/25 bg-black/30 text-transparent'
                        }`}
                        aria-hidden="true"
                      >
                        <Check size={12} />
                      </span>
                    </div>
                    <div className="line-clamp-1 text-[11px] text-white/60">
                      <span
                        className={
                          tier === 'very-soft'
                            ? 'text-rose-300'
                            : tier === 'upscaled'
                            ? 'text-orange-300'
                            : 'text-amber-300'
                        }
                      >
                        {tier === 'very-soft'
                          ? 'Very soft'
                          : tier === 'upscaled'
                          ? 'Soft upscale'
                          : 'Soft'}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{categoryLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{sourceLabel}</span>
                    </div>
                    <div className="text-[11px] font-medium text-white/50">
                      {selected
                        ? 'Will move to Deleted'
                        : isActive
                        ? 'Currently shown · Keeping'
                        : 'Keeping'}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-white/20 bg-white/10 px-4 text-xs font-semibold whitespace-nowrap text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 sm:text-sm"
          >
            Close
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={handleConfirmMove}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-rose-500 px-4 text-xs font-semibold whitespace-nowrap text-white hover:bg-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
          >
            <Trash2 size={15} />
            <span className="tabular-nums">
              Move Selected to Deleted ({selectedIds.length})
            </span>
          </button>
        </div>
      </div>

      {previewCandidate && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setPreviewCandidate(null);
          }}
          className="fixed inset-0 z-[80] flex flex-col bg-black/95 p-4 backdrop-blur-md sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewCandidate.item.title}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex shrink-0 items-center justify-between gap-3 pb-3"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white sm:text-base">
                {previewCandidate.item.title}
              </div>
              <div className="mt-0.5 truncate text-xs text-white/60 tabular-nums">
                <span
                  className={
                    previewCandidate.tier === 'very-soft'
                      ? 'text-rose-300'
                      : previewCandidate.tier === 'upscaled'
                      ? 'text-orange-300'
                      : 'text-amber-300'
                  }
                >
                  {previewCandidate.tier === 'very-soft'
                    ? 'Very soft'
                    : previewCandidate.tier === 'upscaled'
                    ? 'Soft upscale'
                    : 'Soft'}
                </span>
                {' · '}
                {getWallpaperSourceLabelForItem(previewCandidate.item)}
                {' · '}
                Score {previewCandidate.score.toFixed(1)}
                {typeof previewCandidate.blurRatio === 'number'
                  ? ` · Detail ratio ${previewCandidate.blurRatio.toFixed(2)}`
                  : ''}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => toggleItem(previewCandidate.item.id)}
                className={`min-h-[38px] rounded-xl px-4 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90 ${
                  selectedMap[previewCandidate.item.id]
                    ? 'border border-white/25 bg-white/12 text-white hover:bg-white/20'
                    : 'bg-rose-500 text-white hover:bg-rose-400'
                }`}
              >
                {selectedMap[previewCandidate.item.id] ? 'Keep Image' : 'Mark for Deleted'}
              </button>
              <button
                ref={lightboxCloseBtnRef}
                type="button"
                onClick={() => setPreviewCandidate(null)}
                aria-label="Close Preview"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-[#050505]"
          >
            <img
              src={
                previewImgFailed
                  ? resolveWallpaperThumbnailUrl(previewCandidate.item.imageUrl)
                  : previewCandidate.item.imageUrl
              }
              alt={previewCandidate.item.title}
              referrerPolicy="no-referrer"
              onError={() => setPreviewImgFailed(true)}
              className="max-h-full max-w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
