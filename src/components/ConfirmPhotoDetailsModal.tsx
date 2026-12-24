import React, { useEffect, useRef, useState } from 'react';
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
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
} from '../utils/tvTextInput';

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

export const ConfirmPhotoDetailsModal: React.FC<ConfirmPhotoDetailsModalProps> = ({
  items,
  namedAlbums,
  onSaveItem,
  onFinish,
}) => {
  const [index, setIndex] = useState(0);
  const [confirmedCount, setConfirmedCount] = useState(0);
  const [, setThumbRev] = useState(0);

  const currentItem = items[index] ?? null;
  const total = items.length;
  const isLast = index >= total - 1;
  const isMulti = total > 1;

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
  locationLabelRef.current = locationLabel;
  activeItemIdRef.current = currentItem?.id ?? null;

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
  }, [currentItem]);

  useEffect(() => {
    const onSubBack = (e: Event) => {
      e.preventDefault();
      onFinish(confirmedCount, Math.max(0, total - confirmedCount));
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, [confirmedCount, onFinish, total]);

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
      setCoordsError('Enter coordinates as "lat, lon" (for example, -41.2865, 174.7762) or leave blank.');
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

  const handleInputEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && isActivelyEditingTextElement(e.currentTarget)) {
      e.preventDefault();
      armTextInputBorderOnly(e.currentTarget);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center bg-black/80 p-3 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Photo Details"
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
              Review or update info before finishing import. Already-saved photos stay in your album if skipped.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSkipAll}
            aria-label="Close confirm photo details"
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
                    type="button"
                    onClick={handleSuggestName}
                    disabled={suggestingName}
                    className="inline-flex min-h-[26px] items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2 text-[10px] font-medium text-white/85 transition-colors hover:bg-white/15 disabled:opacity-55"
                  >
                    <Sparkles size={11} />
                    <span>{suggestingName ? 'Looking up…' : 'Suggest Name'}</span>
                  </button>
                </div>
                <input
                  id="confirm-photo-title"
                  type="text"
                  value={title}
                  onKeyDown={handleInputEnter}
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
                  id="confirm-photo-creator"
                  type="text"
                  value={creator}
                  onKeyDown={handleInputEnter}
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
                id="confirm-photo-album"
                type="text"
                value={album}
                onKeyDown={handleInputEnter}
                onChange={(e) => setAlbum(e.target.value)}
                maxLength={48}
                placeholder="e.g. Autumn, Holiday"
                className="min-h-[38px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder:text-white/40 focus:border-white/45 focus:outline-none"
              />
              {namedAlbums.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {namedAlbums.slice(0, 8).map((entry) => {
                    const active = getAlbumPoolKey(album) === entry.key;
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        onClick={() => setAlbum((prev) => (getAlbumPoolKey(prev) === entry.key ? '' : entry.label))}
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
                id="confirm-photo-desc"
                value={description}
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
                  id="confirm-photo-loc"
                  type="text"
                  value={locationLabel}
                  onKeyDown={handleInputEnter}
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
                  id="confirm-photo-gps"
                  type="text"
                  value={coordsInput}
                  onKeyDown={handleInputEnter}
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
          {isMulti && (
            <button
              type="button"
              onClick={handleSkipAll}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-white/18 bg-white/8 px-4 text-xs font-medium text-white/90 hover:bg-white/15"
            >
              Skip Info Confirmation
            </button>
          )}
          <button
            type="button"
            data-autofocus="true"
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
};
