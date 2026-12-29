import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Maximize2, Trash2, X } from 'lucide-react';
import { WallpaperItem } from '../types/launcher';
import {
  DuplicateWallpaperGroup,
  getWallpaperSourceLabelForItem,
} from '../utils/wallpaperSource';
import { resolveWallpaperThumbnailUrl } from '../utils/albumStorage';
import { setDialogFocusedElement } from '../utils/tvDialogFocus';

interface DuplicateReviewModalProps {
  groups: DuplicateWallpaperGroup[];
  activeWallpaperId: string;
  protectedIds: Set<string>;
  totalLibraryCount: number;
  onMoveSelectedToDeleted: (ids: string[]) => void;
  onClose: () => void;
}

export const DuplicateReviewModal: React.FC<DuplicateReviewModalProps> = ({
  groups,
  activeWallpaperId,
  protectedIds,
  totalLibraryCount,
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
    for (const group of groups) {
      for (const item of group.items) {
        if (picked >= maxRemovable) break;
        if (item.id === group.keepItem.id) continue;
        if (protectedIds.has(item.id) || item.sourceType === 'local-album') continue;
        initial[item.id] = true;
        picked++;
      }
    }
    return initial;
  });

  const [previewItem, setPreviewItem] = useState<WallpaperItem | null>(null);
  const [previewImgFailed, setPreviewImgFailed] = useState<boolean>(false);

  const allItems = useMemo(
    () => groups.flatMap((g) => g.items),
    [groups]
  );

  const selectedIds = useMemo(
    () => allItems.filter((item) => selectedMap[item.id]).map((item) => item.id),
    [allItems, selectedMap]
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
    if (!previewItem) return;
    setPreviewImgFailed(false);
    const raf = window.requestAnimationFrame(() => {
      lightboxCloseBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [previewItem]);

  useEffect(() => {
    const onSubBack = (event: Event) => {
      event.preventDefault();
      if (previewItem) {
        setPreviewItem(null);
        return;
      }
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && previewItem) {
        event.preventDefault();
        event.stopPropagation();
        setPreviewItem(null);
      }
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('tv-modal-subback', onSubBack);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, previewItem]);

  const toggleItem = useCallback(
    (item: WallpaperItem) => {
      if (protectedIds.has(item.id) || item.sourceType === 'local-album') return;
      setSelectedMap((prev) => {
        if (prev[item.id]) {
          const next = { ...prev };
          delete next[item.id];
          return next;
        }
        const curCount = Object.values(prev).filter(Boolean).length;
        if (curCount >= maxRemovable) return prev;
        return { ...prev, [item.id]: true };
      });
    },
    [maxRemovable, protectedIds]
  );

  const handleSelectExtras = useCallback(() => {
    const next: Record<string, boolean> = {};
    let picked = 0;
    for (const group of groups) {
      for (const item of group.items) {
        if (picked >= maxRemovable) break;
        if (item.id === group.keepItem.id) continue;
        if (protectedIds.has(item.id) || item.sourceType === 'local-album') continue;
        next[item.id] = true;
        picked++;
      }
    }
    setSelectedMap(next);
  }, [groups, maxRemovable, protectedIds]);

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
      aria-label="Review Similar Filenames"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tv-surface flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-white/20 bg-[#10141E]/96 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-base font-semibold text-white sm:text-lg">
              Review Similar Filenames
            </h3>
            <p className="mt-0.5 text-xs text-white/65 tabular-nums">
              {groups.length} duplicate {groups.length === 1 ? 'group' : 'groups'} found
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
            aria-label="Close Duplicate Review"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectExtras}
              disabled={maxRemovable === 0}
              className="min-h-[38px] rounded-xl border border-white/15 bg-white/8 px-3.5 text-xs font-medium whitespace-nowrap text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-45"
            >
              Select Extras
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
            First copy in each series is kept by default
          </span>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {groups.map((group) => (
            <div
              key={group.key}
              className="space-y-2 border-b border-white/10 pb-4 last:border-b-0 last:pb-0"
            >
              <div className="text-xs font-medium text-white/75">
                {group.label}
                <span className="text-white/45"> · </span>
                <span className="tabular-nums text-white/55">
                  {group.items.length} matches
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {group.items.map((item) => {
                  const selected = Boolean(selectedMap[item.id]);
                  const isProtected =
                    protectedIds.has(item.id) || item.sourceType === 'local-album';
                  const isActive = item.id === activeWallpaperId;
                  const isKeep = item.id === group.keepItem.id;
                  const sourceLabel = getWallpaperSourceLabelForItem(item);
                  const thumbUrl = resolveWallpaperThumbnailUrl(item.imageUrl);

                  return (
                    <div
                      key={item.id}
                      className={`group flex flex-col overflow-hidden rounded-2xl border text-left transition-colors ${
                        selected
                          ? 'border-rose-400/65 bg-rose-950/25'
                          : isKeep
                          ? 'border-emerald-400/40 bg-emerald-950/15'
                          : 'border-white/12 bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewItem(item)}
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
                        disabled={isProtected}
                        onClick={() => toggleItem(item)}
                        aria-pressed={selected}
                        className="flex flex-1 flex-col gap-1 p-2.5 text-left hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/85 disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-1 text-xs font-semibold text-white">
                            {item.title}
                          </span>
                          {!isProtected && (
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
                          )}
                        </div>
                        <div className="line-clamp-1 text-[11px] text-white/60">
                          {sourceLabel}
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            selected
                              ? 'text-rose-200'
                              : isKeep
                              ? 'text-emerald-300'
                              : 'text-white/50'
                          }`}
                        >
                          {selected
                            ? 'Will move to Deleted'
                            : isActive
                            ? 'Currently shown · Protected'
                            : isProtected
                            ? 'Protected · Keeping'
                            : isKeep
                            ? 'Recommended keep'
                            : 'Keeping'}
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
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

      {previewItem && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setPreviewItem(null);
          }}
          className="fixed inset-0 z-[80] flex flex-col bg-black/95 p-4 backdrop-blur-md sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewItem.title}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex shrink-0 items-center justify-between gap-3 pb-3"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white sm:text-base">
                {previewItem.title}
              </div>
              <div className="mt-0.5 truncate text-xs text-white/60">
                {getWallpaperSourceLabelForItem(previewItem)}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!protectedIds.has(previewItem.id) && previewItem.sourceType !== 'local-album' && (
                <button
                  type="button"
                  onClick={() => toggleItem(previewItem)}
                  className={`min-h-[38px] rounded-xl px-4 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90 ${
                    selectedMap[previewItem.id]
                      ? 'border border-white/25 bg-white/12 text-white hover:bg-white/20'
                      : 'bg-rose-500 text-white hover:bg-rose-400'
                  }`}
                >
                  {selectedMap[previewItem.id] ? 'Keep Image' : 'Mark for Deleted'}
                </button>
              )}
              <button
                ref={lightboxCloseBtnRef}
                type="button"
                onClick={() => setPreviewItem(null)}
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
                  ? resolveWallpaperThumbnailUrl(previewItem.imageUrl)
                  : previewItem.imageUrl
              }
              alt={previewItem.title}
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
