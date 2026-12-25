import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Check, ChevronRight, MapPin, Sparkles, X } from 'lucide-react';
import { WallpaperItem } from '../types/launcher';
import {
  getAlbumPoolKey,
  LocalPhotoExtraMeta,
  normalizeAlbumName,
  resolveWallpaperThumbnailUrl,
  subscribeLocalPhotos,
} from '../utils/albumStorage';
import {
  formatCaptureDate,
  formatCoordinatePairInput,
  parseCoordinatePairInput,
  suggestPhotoTitleAndLocation,
  SuggestPhotoNameTone,
} from '../utils/photoMetadata';
import {
  activateTextInputEdit,
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  shouldUseReadOnlyNavigationGuard,
  unlockTextInputOnPointerDown,
} from '../utils/tvTextInput';

export interface ConfirmPhotoDetailsHandle {
  moveFocus: (dir: 'up' | 'down' | 'left' | 'right') => boolean;
  activateFocused: () => boolean;
}

interface ConfirmPhotoDetailsModalProps {
  items: WallpaperItem[];
  namedAlbums: Array<{ key: string; label: string; count: number }>;
  onSaveItem: (
    id: string,
    title: string,
    creator: string,
    album?: string,
    extra?: LocalPhotoExtraMeta
  ) => void;
  onFinish: (confirmedCount: number, skippedCount: number) => void;
}

export const ConfirmPhotoDetailsModal = forwardRef<
  ConfirmPhotoDetailsHandle,
  ConfirmPhotoDetailsModalProps
>(function ConfirmPhotoDetailsModal(
  { items, namedAlbums, onSaveItem, onFinish },
  ref
) {
  const [index, setIndex] = useState(0);
  const [confirmedCount, setConfirmedCount] = useState(0);
  const [, setThumbRev] = useState(0);
  const [focusedId, setFocusedId] = useState<string>('cpd-confirm');

  const currentItem = items[index] ?? null;
  const total = items.length;
  const isLast = index >= total - 1;
  const isMulti = total > 1;
  const visibleAlbumChips = useMemo(() => namedAlbums.slice(0, 8), [namedAlbums]);
  const readOnlyGuard = shouldUseReadOnlyNavigationGuard();

  const [title, setTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [album, setAlbum] = useState('');
  const [description, setDescription] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [coordsInput, setCoordsInput] = useState('');
  const [coordsError, setCoordsError] = useState<string | null>(null);
  const [suggestingName, setSuggestingName] = useState(false);
  const [suggestHint, setSuggestHint] = useState<{
    text: string;
    tone: SuggestPhotoNameTone;
  } | null>(null);

  const locationLabelRef = useRef('');
  const activeItemIdRef = useRef<string | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const focusedIdRef = useRef<string>('cpd-confirm');
  const controlRefs = useRef<Record<string, HTMLElement | null>>({});

  locationLabelRef.current = locationLabel;
  activeItemIdRef.current = currentItem?.id ?? null;

  const setControlRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) {
        controlRefs.current[id] = el;
      } else {
        delete controlRefs.current[id];
      }
    },
    []
  );

  const focusControl = useCallback((id: string, scroll = true) => {
    focusedIdRef.current = id;
    setFocusedId(id);
    const el = controlRefs.current[id];
    if (!el) return;
    if (scroll) {
      try {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {
        // Ignore scroll errors
      }
    }
    if (document.activeElement !== el) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        // Ignore focus errors
      }
    }
  }, []);

  const navigationRows = useMemo<string[][]>(() => {
    const rows: string[][] = [
      ['cpd-close'],
      ['cpd-suggest'],
      ['cpd-title', 'cpd-creator'],
      ['cpd-album'],
    ];

    if (visibleAlbumChips.length > 0) {
      const chipIds = visibleAlbumChips.map((entry) => `cpd-chip-${entry.key}`);
      for (let i = 0; i < chipIds.length; i += 4) {
        rows.push(chipIds.slice(i, i + 4));
      }
    }

    rows.push(['cpd-desc']);
    rows.push(['cpd-loc', 'cpd-gps']);
    rows.push(['cpd-cancel', ...(isMulti ? ['cpd-skip-all'] : []), 'cpd-confirm']);
    return rows;
  }, [visibleAlbumChips, isMulti]);

  useEffect(() => {
    return () => {
      suggestAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return subscribeLocalPhotos(() => {
      setThumbRev((r) => r + 1);
    });
  }, []);

  useEffect(() => {
    if (!currentItem) return;
    suggestAbortRef.current?.abort();
    suggestAbortRef.current = null;
    setSuggestingName(false);
    setSuggestHint(null);
    setTitle(currentItem.title || '');
    setCreator(currentItem.creator || '');
    setAlbum(currentItem.album || '');
    setDescription(currentItem.description || '');
    setLocationLabel(currentItem.locationLabel || '');
    setCoordsInput(formatCoordinatePairInput(currentItem.latitude, currentItem.longitude));
    setCoordsError(null);

    focusedIdRef.current = 'cpd-confirm';
    setFocusedId('cpd-confirm');
    const raf = window.requestAnimationFrame(() => {
      focusControl('cpd-confirm', true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [currentItem, focusControl]);

  useEffect(() => {
    const onSubBack = (e: Event) => {
      const active = document.activeElement;
      if (
        (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
        isActivelyEditingTextElement(active)
      ) {
        e.preventDefault();
        armTextInputBorderOnly(active);
        return;
      }
      e.preventDefault();
      onFinish(confirmedCount, Math.max(0, total - confirmedCount));
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, [confirmedCount, onFinish, total]);

  useImperativeHandle(
    ref,
    () => ({
      moveFocus: (dir) => {
        if (isActivelyEditingTextElement(document.activeElement)) {
          return false;
        }
        if (navigationRows.length === 0) return true;

        const curId = focusedIdRef.current;
        let r = -1;
        let c = -1;
        for (let rowIdx = 0; rowIdx < navigationRows.length; rowIdx++) {
          const colIdx = navigationRows[rowIdx].indexOf(curId);
          if (colIdx !== -1) {
            r = rowIdx;
            c = colIdx;
            break;
          }
        }

        if (r === -1) {
          focusControl('cpd-confirm', true);
          return true;
        }

        let nextId: string | null = null;
        if (dir === 'left') {
          if (c > 0) nextId = navigationRows[r][c - 1];
        } else if (dir === 'right') {
          if (c < navigationRows[r].length - 1) nextId = navigationRows[r][c + 1];
        } else if (dir === 'up') {
          if (r > 0) {
            const prevRow = navigationRows[r - 1];
            const ratio =
              navigationRows[r].length > 1 ? c / (navigationRows[r].length - 1) : 0;
            const targetCol =
              prevRow.length > 1 ? Math.round(ratio * (prevRow.length - 1)) : 0;
            nextId = prevRow[targetCol] ?? prevRow[0];
          }
        } else if (dir === 'down') {
          if (r < navigationRows.length - 1) {
            const nextRow = navigationRows[r + 1];
            const ratio =
              navigationRows[r].length > 1 ? c / (navigationRows[r].length - 1) : 0;
            const targetCol =
              nextRow.length > 1 ? Math.round(ratio * (nextRow.length - 1)) : 0;
            nextId = nextRow[targetCol] ?? nextRow[0];
          }
        }

        if (nextId && nextId !== curId) {
          focusControl(nextId, true);
        } else {
          focusControl(curId, true);
        }
        return true;
      },
      activateFocused: () => {
        const active = document.activeElement;
        if (isActivelyEditingTextElement(active)) {
          return false;
        }

        const el = controlRefs.current[focusedIdRef.current];
        if (!el) {
          focusControl('cpd-confirm', true);
          return true;
        }

        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          activateTextInputEdit(el);
          return true;
        }

        el.click();
        return true;
      },
    }),
    [focusControl, navigationRows]
  );

  if (!currentItem) return null;

  const previewUrl = resolveWallpaperThumbnailUrl(currentItem.imageUrl);
  const displayDate = currentItem.takenAt
    ? formatCaptureDate(currentItem.takenAt) || currentItem.takenAt
    : '';

  const handleSuggestName = async () => {
    if (suggestingName) return;
    suggestAbortRef.current?.abort();
    const controller = new AbortController();
    suggestAbortRef.current = controller;
    const reqItemId = currentItem.id;

    setSuggestingName(true);
    setSuggestHint(null);
    setCoordsError(null);

    try {
      const result = await suggestPhotoTitleAndLocation({
        locationLabel,
        coordsInput,
        takenAt: currentItem.takenAt,
        signal: controller.signal,
      });
      if (controller.signal.aborted || activeItemIdRef.current !== reqItemId) {
        return;
      }
      if (result.coordsInvalid) {
        setCoordsError(result.hint);
      } else if (result.title) {
        setTitle(result.title);
        if (result.locationLabel && !locationLabelRef.current.trim()) {
          setLocationLabel(result.locationLabel);
        }
      }
      if (result.hint) {
        setSuggestHint({ text: result.hint, tone: result.tone });
      }
    } finally {
      if (suggestAbortRef.current === controller) {
        suggestAbortRef.current = null;
        setSuggestingName(false);
      }
    }
  };

  const handleSkipAll = () => {
    onFinish(confirmedCount, Math.max(0, total - confirmedCount));
  };

  const handleConfirmCurrent = () => {
    const parsedCoords = parseCoordinatePairInput(coordsInput);
    if (parsedCoords.state === 'invalid') {
      setCoordsError(
        'Enter coordinates as "lat, lon" (for example, -41.2865, 174.7762) or leave blank.'
      );
      focusControl('cpd-gps', true);
      return;
    }

    const nextTitle = title.trim() || 'Local Album Photo';
    const nextCreator = creator.trim() || 'Device Album';
    const nextAlbum = normalizeAlbumName(album);
    const extra: LocalPhotoExtraMeta = {
      description: description.trim(),
      locationLabel: locationLabel.trim(),
      latitude: parsedCoords.state === 'valid' ? parsedCoords.latitude : null,
      longitude: parsedCoords.state === 'valid' ? parsedCoords.longitude : null,
    };

    onSaveItem(currentItem.id, nextTitle, nextCreator, nextAlbum || undefined, extra);
    const nextConfirmed = confirmedCount + 1;

    if (isLast) {
      onFinish(nextConfirmed, 0);
    } else {
      setConfirmedCount(nextConfirmed);
      setIndex((prev) => prev + 1);
    }
  };

  const handleInputKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (e.key === 'Enter' && isActivelyEditingTextElement(e.currentTarget)) {
      if (e.currentTarget instanceof HTMLInputElement || !e.shiftKey) {
        e.preventDefault();
        armTextInputBorderOnly(e.currentTarget);
      }
    }
  };

  const handleTextFieldPointerDown = (
    e: React.PointerEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    unlockTextInputOnPointerDown(e.currentTarget);
    setFocusedId(e.currentTarget.dataset.cpdId || focusedIdRef.current);
    focusedIdRef.current = e.currentTarget.dataset.cpdId || focusedIdRef.current;
  };

  const handleTextFieldClick = (
    e: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    activateTextInputEdit(e.currentTarget, { fromPointer: true });
  };

  const handleTextFieldBlur = (
    e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    armTextInputBorderOnly(e.currentTarget);
  };

  const handleControlFocus = (id: string) => {
    focusedIdRef.current = id;
    setFocusedId(id);
  };

  return (
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center bg-black/80 p-3 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Photo Details"
      data-react-focus-managed="true"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="tv-surface max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/18 bg-[#10141E]/96 p-4 shadow-2xl backdrop-blur-2xl sm:rounded-3xl sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-white/60">
              <span>Confirm Photo Details</span>
              {isMulti && (
                <span className="rounded-md border border-white/15 bg-white/8 px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                  {index + 1} of {total}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-white/55">
              Review or update info before finishing import. Already-saved photos stay in your album if cancelled.
            </p>
          </div>
          <button
            ref={setControlRef('cpd-close')}
            type="button"
            data-tv-focus={focusedId === 'cpd-close' ? 'true' : undefined}
            onFocus={() => handleControlFocus('cpd-close')}
            onClick={handleSkipAll}
            aria-label="Cancel confirm photo details"
            className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-4 sm:flex-row">
          {/* Preview Column */}
          <div className="w-full shrink-0 sm:w-[240px]">
            <div className="overflow-hidden rounded-2xl border border-white/12 bg-black/45">
              <div className="aspect-video w-full overflow-hidden bg-black/60">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={title || currentItem.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#141925] to-[#0a0d13] text-xs text-white/45">
                    Preview unavailable
                  </div>
                )}
              </div>
              <div className="space-y-1 px-3 py-2.5">
                <p className="truncate text-xs font-semibold text-white">
                  {title.trim() || currentItem.title}
                </p>
                <p className="truncate text-[11px] text-white/55">
                  {creator.trim() || currentItem.creator}
                  {album.trim() ? ` · ${album.trim()}` : ''}
                </p>
                {displayDate && (
                  <p className="text-[11px] text-white/45 tabular-nums">
                    Captured: {displayDate}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Form Column */}
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="confirm-photo-title"
                    className="block text-[11px] font-medium text-white/65"
                  >
                    Title
                  </label>
                  <button
                    ref={setControlRef('cpd-suggest')}
                    type="button"
                    data-tv-focus={focusedId === 'cpd-suggest' ? 'true' : undefined}
                    onFocus={() => handleControlFocus('cpd-suggest')}
                    onClick={handleSuggestName}
                    disabled={suggestingName}
                    className="inline-flex min-h-[26px] items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2 text-[10px] font-medium text-white/85 transition-colors hover:bg-white/15 disabled:opacity-55"
                  >
                    <Sparkles size={11} />
                    <span>{suggestingName ? 'Looking up…' : 'Suggest Name'}</span>
                  </button>
                </div>
                <input
                  ref={setControlRef('cpd-title')}
                  id="confirm-photo-title"
                  data-cpd-id="cpd-title"
                  data-tv-focus={focusedId === 'cpd-title' ? 'true' : undefined}
                  type="text"
                  readOnly={readOnlyGuard}
                  value={title}
                  onFocus={() => handleControlFocus('cpd-title')}
                  onPointerDown={handleTextFieldPointerDown}
                  onClick={handleTextFieldClick}
                  onBlur={handleTextFieldBlur}
                  onKeyDown={handleInputKeyDown}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={80}
                  placeholder="Photo title"
                  className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/45 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="confirm-photo-creator"
                  className="mb-1 block text-[11px] font-medium text-white/65 sm:mt-[6px]"
                >
                  Author
                </label>
                <input
                  ref={setControlRef('cpd-creator')}
                  id="confirm-photo-creator"
                  data-cpd-id="cpd-creator"
                  data-tv-focus={focusedId === 'cpd-creator' ? 'true' : undefined}
                  type="text"
                  readOnly={readOnlyGuard}
                  value={creator}
                  onFocus={() => handleControlFocus('cpd-creator')}
                  onPointerDown={handleTextFieldPointerDown}
                  onClick={handleTextFieldClick}
                  onBlur={handleTextFieldBlur}
                  onKeyDown={handleInputKeyDown}
                  onChange={(e) => setCreator(e.target.value)}
                  maxLength={64}
                  placeholder="Author or photographer"
                  className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/45 focus:outline-none"
                />
              </div>
            </div>

            {suggestHint && (
              <p
                className={`text-[11px] ${
                  suggestHint.tone === 'ok'
                    ? 'text-emerald-300/90'
                    : suggestHint.tone === 'warn'
                    ? 'text-amber-300'
                    : 'text-white/60'
                }`}
              >
                {suggestHint.text}
              </p>
            )}

            <div>
              <label
                htmlFor="confirm-photo-album"
                className="mb-1 block text-[11px] font-medium text-white/65"
              >
                Album (optional)
              </label>
              <input
                ref={setControlRef('cpd-album')}
                id="confirm-photo-album"
                data-cpd-id="cpd-album"
                data-tv-focus={focusedId === 'cpd-album' ? 'true' : undefined}
                type="text"
                readOnly={readOnlyGuard}
                value={album}
                onFocus={() => handleControlFocus('cpd-album')}
                onPointerDown={handleTextFieldPointerDown}
                onClick={handleTextFieldClick}
                onBlur={handleTextFieldBlur}
                onKeyDown={handleInputKeyDown}
                onChange={(e) => setAlbum(e.target.value)}
                maxLength={48}
                placeholder="e.g. Autumn, Holiday"
                className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/45 focus:outline-none"
              />
              {visibleAlbumChips.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {visibleAlbumChips.map((entry) => {
                    const active = getAlbumPoolKey(album) === entry.key;
                    const chipId = `cpd-chip-${entry.key}`;
                    return (
                      <button
                        ref={setControlRef(chipId)}
                        key={entry.key}
                        type="button"
                        data-tv-focus={focusedId === chipId ? 'true' : undefined}
                        onFocus={() => handleControlFocus(chipId)}
                        onClick={() =>
                          setAlbum((prev) =>
                            getAlbumPoolKey(prev) === entry.key ? '' : entry.label
                          )
                        }
                        className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-white font-semibold text-[#07080A]'
                            : 'border border-white/15 bg-white/5 text-white/75 hover:bg-white/12'
                        }`}
                      >
                        <span className="max-w-[120px] truncate">{entry.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="confirm-photo-desc"
                className="mb-1 block text-[11px] font-medium text-white/65"
              >
                Description (optional)
              </label>
              <textarea
                ref={setControlRef('cpd-desc')}
                id="confirm-photo-desc"
                data-cpd-id="cpd-desc"
                data-tv-focus={focusedId === 'cpd-desc' ? 'true' : undefined}
                readOnly={readOnlyGuard}
                value={description}
                onFocus={() => handleControlFocus('cpd-desc')}
                onPointerDown={handleTextFieldPointerDown}
                onClick={handleTextFieldClick}
                onBlur={handleTextFieldBlur}
                onKeyDown={handleInputKeyDown}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={320}
                rows={2}
                placeholder="Notes about this photo (shown in Artwork Details QR dialog)"
                className="w-full resize-none rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-white/45 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="confirm-photo-loc"
                  className="mb-1 block text-[11px] font-medium text-white/65"
                >
                  Location note (optional)
                </label>
                <input
                  ref={setControlRef('cpd-loc')}
                  id="confirm-photo-loc"
                  data-cpd-id="cpd-loc"
                  data-tv-focus={focusedId === 'cpd-loc' ? 'true' : undefined}
                  type="text"
                  readOnly={readOnlyGuard}
                  value={locationLabel}
                  onFocus={() => handleControlFocus('cpd-loc')}
                  onPointerDown={handleTextFieldPointerDown}
                  onClick={handleTextFieldClick}
                  onBlur={handleTextFieldBlur}
                  onKeyDown={handleInputKeyDown}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. Milford Sound, New Zealand"
                  className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/45 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="confirm-photo-gps"
                  className="mb-1 flex items-center gap-1 text-[11px] font-medium text-white/65"
                >
                  <MapPin size={11} />
                  <span>GPS coordinates (optional)</span>
                </label>
                <input
                  ref={setControlRef('cpd-gps')}
                  id="confirm-photo-gps"
                  data-cpd-id="cpd-gps"
                  data-tv-focus={focusedId === 'cpd-gps' ? 'true' : undefined}
                  type="text"
                  readOnly={readOnlyGuard}
                  value={coordsInput}
                  onFocus={() => handleControlFocus('cpd-gps')}
                  onPointerDown={handleTextFieldPointerDown}
                  onClick={handleTextFieldClick}
                  onBlur={handleTextFieldBlur}
                  onKeyDown={handleInputKeyDown}
                  onChange={(e) => {
                    setCoordsInput(e.target.value);
                    if (coordsError) setCoordsError(null);
                  }}
                  maxLength={64}
                  placeholder="-44.6414, 167.8974"
                  className={`min-h-[38px] w-full rounded-xl border bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:outline-none ${
                    coordsError
                      ? 'border-amber-400/70 focus:border-amber-300'
                      : 'border-white/15 focus:border-white/45'
                  }`}
                />
              </div>
            </div>

            {coordsError ? (
              <p className="text-[11px] text-amber-300">{coordsError}</p>
            ) : typeof currentItem.latitude === 'number' &&
              typeof currentItem.longitude === 'number' ? (
              <p className="text-[11px] text-emerald-300/85">
                {currentItem.metadataDiagnostic ||
                  'GPS location detected from photo metadata.'}
              </p>
            ) : currentItem.metadataDiagnostic ? (
              <p
                className={`text-[11px] ${
                  currentItem.metadataDiagnostic.startsWith('Place name detected')
                    ? 'text-emerald-300/85'
                    : currentItem.metadataDiagnostic.includes('strips location') ||
                      currentItem.metadataDiagnostic.includes('zeroed out')
                    ? 'text-amber-300/90'
                    : 'text-white/55'
                }`}
              >
                {currentItem.metadataDiagnostic}
              </p>
            ) : (
              <p className="text-[11px] text-white/45">
                No GPS metadata found in this photo — Android gallery/picker often strips location. Pick from Files or add a location note above.
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
          <button
            ref={setControlRef('cpd-cancel')}
            type="button"
            data-tv-focus={focusedId === 'cpd-cancel' ? 'true' : undefined}
            onFocus={() => handleControlFocus('cpd-cancel')}
            onClick={handleSkipAll}
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-white/18 bg-white/8 px-4 text-xs font-medium text-white/90 hover:bg-white/15"
          >
            Cancel
          </button>
          {isMulti && (
            <button
              ref={setControlRef('cpd-skip-all')}
              type="button"
              data-tv-focus={focusedId === 'cpd-skip-all' ? 'true' : undefined}
              onFocus={() => handleControlFocus('cpd-skip-all')}
              onClick={handleSkipAll}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-white/18 bg-white/8 px-4 text-xs font-medium text-white/90 hover:bg-white/15"
            >
              Skip Info Confirmation
            </button>
          )}
          <button
            ref={setControlRef('cpd-confirm')}
            type="button"
            data-autofocus="true"
            data-tv-focus={focusedId === 'cpd-confirm' ? 'true' : undefined}
            onFocus={() => handleControlFocus('cpd-confirm')}
            onClick={handleConfirmCurrent}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-white px-5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
          >
            {isLast ? (
              <>
                <Check size={14} strokeWidth={2.5} />
                <span>Confirm</span>
              </>
            ) : (
              <>
                <span>Next</span>
                <ChevronRight size={14} strokeWidth={2.5} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
});
