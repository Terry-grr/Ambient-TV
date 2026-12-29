import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import { CURATED_CATEGORY_LABELS } from '../data/defaults';
import { BlurryWallpaperCandidate } from '../utils/imageSharpness';
import { resolveWallpaperThumbnailUrl } from '../utils/albumStorage';
import { setDialogFocusedElement } from '../utils/tvDialogFocus';

interface BlurryReviewModalProps {
  candidates: BlurryWallpaperCandidate[];
  activeWallpaperId: string;
  totalLibraryCount: number;
  onMoveSelectedToDeleted: (ids: string[]) => void;
  onClose: () => void;
}

function getSourceLabel(sourceUrl: string, creator: string): string {
  const lowerUrl = (sourceUrl || '').toLowerCase();
  if (lowerUrl.includes('wikimedia.org')) return 'Wikimedia Commons';
  if (lowerUrl.includes('nasa.gov')) return 'NASA Archive';
  if (lowerUrl.includes('clevelandart.org')) return 'Cleveland Museum';
  if (lowerUrl.includes('artic.edu')) return 'Art Institute';
  if (lowerUrl.includes('polyhaven.com')) return 'Poly Haven';
  if (lowerUrl.includes('openverse.org')) return 'Openverse';
  return creator.split('·')[0]?.trim() || 'Open Archive';
}

export const BlurryReviewModal: React.FC<BlurryReviewModalProps> = ({
  candidates,
  activeWallpaperId,
  totalLibraryCount,
  onMoveSelectedToDeleted,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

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
    const onSubBack = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, [onClose]);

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
              {candidates.length} soft {candidates.length === 1 ? 'image' : 'images'} found
              {' · '}
              {selectedIds.length} selected for Deleted
              {' · '}
              You can restore any image later from Deleted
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
              className="min-h-[38px] rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-45"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={handleKeepAll}
              disabled={selectedIds.length === 0}
              className="min-h-[38px] rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-45"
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
            {candidates.map(({ item, tier }) => {
              const selected = Boolean(selectedMap[item.id]);
              const isActive = item.id === activeWallpaperId;
              const categoryLabel = item.category
                ? CURATED_CATEGORY_LABELS[item.category]
                : 'Archive';
              const sourceLabel = getSourceLabel(item.sourceUrl, item.creator);
              const thumbUrl = resolveWallpaperThumbnailUrl(item.imageUrl);

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  aria-pressed={selected}
                  className={`group flex flex-col overflow-hidden rounded-2xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/85 ${
                    selected
                      ? 'border-rose-400/65 bg-rose-950/25'
                      : 'border-white/12 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-[#07090F]">
                    <img
                      src={thumbUrl}
                      alt={item.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className={`h-full w-full object-cover transition-opacity ${
                        selected ? 'opacity-70' : 'opacity-100'
                      }`}
                    />
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-2.5">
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
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 sm:text-sm"
          >
            Close
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={handleConfirmMove}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-rose-500 px-4 text-xs font-semibold text-white hover:bg-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
          >
            <Trash2 size={15} />
            <span className="tabular-nums">
              Move Selected to Deleted ({selectedIds.length})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
